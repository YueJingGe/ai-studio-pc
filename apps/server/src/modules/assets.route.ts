import fs from "node:fs";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import {
  AssetListQuery,
  type AssetView,
  type AssetWorkflowSource,
  type WorkflowGraph,
} from "@ai-studio/contracts";
import { and, desc, eq, inArray, like, or } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { assets, tasks, workflowNodeRuns, workflowRuns, workflows } from "../db/schema.js";
import { latestWorkflowRunView } from "../engine/workflow/run.js";

/**
 * 任务 → 节点运行行的匹配条件。一个节点一次运行会按出图张数拆成多个任务，
 * task_id 只记主任务，其余拆分任务只在 tasks_json 明细里，两处都要认。
 */
function nodeRunTaskMatch(taskId: string) {
  return or(eq(workflowNodeRuns.taskId, taskId), like(workflowNodeRuns.tasksJson, `%${taskId}%`));
}

/**
 * 每个工作流里各节点当前展示的产物（nodeId → URL 集合）。
 * 口径同画布重开恢复：取每个节点最近一次带产物的运行；节点有手工产物时以手工产物为准。
 * 用它区分「节点当前产物」与「已被后续运行替换下来的旧产物」。
 */
function currentNodeOutputs(
  db: Db,
  wfList: { id: string; graphJson: string }[],
): Map<string, Map<string, Set<string>>> {
  const index = new Map<string, Map<string, Set<string>>>();
  for (const wf of wfList) {
    const byNode = new Map<string, Set<string>>();
    for (const node of latestWorkflowRunView(db, wf.id)?.nodes ?? []) {
      if (node.outputs.length > 0) byNode.set(node.nodeId, new Set(node.outputs));
    }
    try {
      for (const node of (JSON.parse(wf.graphJson) as WorkflowGraph).nodes) {
        const manual = (node.data as { manualOutputs?: string[] }).manualOutputs ?? [];
        if (manual.length > 0) byNode.set(node.id, new Set(manual));
      }
    } catch {
      /* 图损坏时只按运行产物判断 */
    }
    index.set(wf.id, byNode);
  }
  return index;
}

/** 画布引用的素材 URL：生成块的手工产物 + 素材块地址 */
function graphUrlsOf(graph: WorkflowGraph): Set<string> {
  const urls = new Set<string>();
  for (const node of graph.nodes) {
    const data = node.data as { manualOutputs?: string[]; url?: string };
    for (const url of data.manualOutputs ?? []) urls.add(url);
    if (data.url) urls.add(data.url);
  }
  return urls;
}

/** 预加载全量画布引用表，供资产列表一次性得出 usedBy */
function loadGraphUrlIndex(db: Db): { name: string; urls: Set<string> }[] {
  return db
    .select({ name: workflows.name, graphJson: workflows.graphJson })
    .from(workflows)
    .all()
    .map((wf) => {
      try {
        return { name: wf.name, urls: graphUrlsOf(JSON.parse(wf.graphJson) as WorkflowGraph) };
      } catch {
        return { name: wf.name, urls: new Set<string>() };
      }
    });
}

/**
 * 产物仍是某个现存工作流画布上节点的「当前产物」时，返回工作流名。
 * 这类素材删掉会清空节点当前产物，画布打开后该节点就缺产物了；
 * 被后续运行替换下来的旧产物不影响画布展示，不在此限。
 */
function activeWorkflowOf(db: Db, taskId: string, url: string): string | null {
  const task = db.select().from(tasks).where(eq(tasks.id, taskId)).all()[0];
  if (!task || task.origin !== "workflow" || !task.workflowRunId) return null;
  const run = db
    .select()
    .from(workflowRuns)
    .where(eq(workflowRuns.id, task.workflowRunId))
    .all()[0];
  if (!run) return null;
  const wf = db.select().from(workflows).where(eq(workflows.id, run.workflowId)).all()[0];
  if (!wf) return null;
  const nodeIds = db
    .select({ nodeId: workflowNodeRuns.nodeId })
    .from(workflowNodeRuns)
    .where(nodeRunTaskMatch(taskId))
    .all()
    .map((r) => r.nodeId);
  try {
    const graphIds = new Set((JSON.parse(wf.graphJson) as WorkflowGraph).nodes.map((n) => n.id));
    const onCanvas = nodeIds.filter((nodeId) => graphIds.has(nodeId));
    if (onCanvas.length === 0) return null;
    const current = currentNodeOutputs(db, [wf]).get(wf.id);
    return onCanvas.some((nodeId) => current?.get(nodeId)?.has(url)) ? wf.name : null;
  } catch {
    return null;
  }
}

export function assetsRoute(
  app: FastifyInstance,
  db: Db,
  storageDir: string,
  persist: () => void,
): void {
  app.get("/api/assets", async (request, reply) => {
    const parsed = AssetListQuery.safeParse(request.query);
    if (!parsed.success) {
      return reply.status(400).send({
        code: "VALIDATION_ERROR",
        message: "query 校验失败",
        requestId: request.id,
        details: parsed.error.issues,
      });
    }
    // 工作流节点产物与 AI 生成页产物都在同一列表里，带上来源供前端标注；
    // 找不到所属任务的历史资产（任务已删但行残留）兜底按 direct 展示，保证可删除。
    const rows = db
      .select({
        id: assets.id,
        type: assets.type,
        url: assets.url,
        taskId: assets.taskId,
        modelKey: assets.modelKey,
        createdAt: assets.createdAt,
        origin: tasks.origin,
        runId: tasks.workflowRunId,
      })
      .from(assets)
      .leftJoin(tasks, eq(assets.taskId, tasks.id))
      .where(parsed.data.type ? eq(assets.type, parsed.data.type) : undefined)
      .orderBy(desc(assets.createdAt))
      .all();
    // 工作流产物来源明细：任务 → 运行 → 工作流回溯名字；产出节点是否仍在当前画布决定
    // active / node-removed，运行记录不存在（工作流已删）则为 workflow-deleted。
    const wfRows = rows.filter((r) => r.origin === "workflow");
    const runIds = [...new Set(wfRows.map((r) => r.runId).filter((id): id is string => !!id))];
    // 产物任务 → 产出节点：主任务与 tasks_json 里的拆分任务都要认，
    // 否则同节点第二张图的产物找不到产出节点，会被误标成「历史」。
    const nodeIdsByTask = new Map<string, string[]>();
    if (runIds.length > 0) {
      const nodeRows = db
        .select({
          taskId: workflowNodeRuns.taskId,
          nodeId: workflowNodeRuns.nodeId,
          tasksJson: workflowNodeRuns.tasksJson,
        })
        .from(workflowNodeRuns)
        .where(inArray(workflowNodeRuns.runId, runIds))
        .all();
      const linkTask = (taskId: string | null | undefined, nodeId: string) => {
        if (!taskId) return;
        const nodeIds = nodeIdsByTask.get(taskId) ?? [];
        if (!nodeIds.includes(nodeId)) nodeIds.push(nodeId);
        nodeIdsByTask.set(taskId, nodeIds);
      };
      for (const nodeRow of nodeRows) {
        linkTask(nodeRow.taskId, nodeRow.nodeId);
        try {
          for (const split of JSON.parse(nodeRow.tasksJson) as { taskId?: string | null }[]) {
            linkTask(split?.taskId, nodeRow.nodeId);
          }
        } catch {
          /* tasks_json 损坏时退回只按主任务认 */
        }
      }
    }
    const runToWorkflow = new Map<string, string>(
      (runIds.length > 0
        ? db
            .select({ id: workflowRuns.id, workflowId: workflowRuns.workflowId })
            .from(workflowRuns)
            .where(inArray(workflowRuns.id, runIds))
            .all()
        : []
      ).map((run) => [run.id, run.workflowId]),
    );
    const wfIds = [...new Set(runToWorkflow.values())];
    const workflowRows = new Map(
      (wfIds.length > 0
        ? db
            .select({ id: workflows.id, name: workflows.name, graphJson: workflows.graphJson })
            .from(workflows)
            .where(inArray(workflows.id, wfIds))
            .all()
        : []
      ).map((wf) => [wf.id, wf]),
    );
    // 被画布引用的素材不可直接删：预加载一份 graph 引用索引供列表展示（删除时另有服务端兜底）
    const graphUrlIndex = loadGraphUrlIndex(db);
    const usedByCache = new Map<string, string[]>();
    function usedByOf(url: string): string[] {
      // 演示素材是模板预置占位且被所有 mock 任务共用，不参与引用拦截
      if (url.startsWith("/static/mock/")) return [];
      let names = usedByCache.get(url);
      if (!names) {
        names = graphUrlIndex.filter((g) => g.urls.has(url)).map((g) => g.name);
        usedByCache.set(url, names);
      }
      return names;
    }
    const nodeIdCache = new Map<string, Set<string>>();
    const currentOutputs = currentNodeOutputs(db, [...workflowRows.values()]);
    function workflowSourceOf(r: (typeof rows)[number]): AssetWorkflowSource {
      const wfId = r.runId ? runToWorkflow.get(r.runId) : undefined;
      const wf = wfId ? workflowRows.get(wfId) : undefined;
      if (!wf) return { name: null, state: "workflow-deleted" };
      let nodeIds = nodeIdCache.get(wf.id);
      if (!nodeIds) {
        try {
          nodeIds = new Set((JSON.parse(wf.graphJson) as WorkflowGraph).nodes.map((n) => n.id));
        } catch {
          nodeIds = new Set();
        }
        nodeIdCache.set(wf.id, nodeIds);
      }
      const producedBy = nodeIdsByTask.get(r.taskId) ?? [];
      const onCanvas = producedBy.filter((nodeId) => nodeIds.has(nodeId));
      // 产出节点已不在画布：画布改版遗留的历史产物
      if (onCanvas.length === 0) return { name: wf.name, state: "node-removed" };
      // 节点还在画布，但当前展示的不是它：被后续运行 / 手工产物替换下来的旧产物
      const currentByNode = currentOutputs.get(wf.id);
      const isCurrent = onCanvas.some((nodeId) => currentByNode?.get(nodeId)?.has(r.url));
      return { name: wf.name, state: isCurrent ? "active" : "superseded" };
    }
    const list: AssetView[] = rows.map((r) => ({
      id: r.id,
      type: r.type as AssetView["type"],
      url: r.url,
      taskId: r.taskId,
      modelKey: r.modelKey,
      createdAt: r.createdAt,
      origin: (r.origin ?? "direct") as AssetView["origin"],
      ...(r.origin === "workflow" ? { workflow: workflowSourceOf(r) } : {}),
      usedBy: usedByOf(r.url),
    }));
    return { assets: list };
  });

  app.delete("/api/assets/:id", async (request, reply) => {
    const { id } = request.params as { id: string };
    const row = db.select().from(assets).where(eq(assets.id, id)).all()[0];
    if (!row) {
      return reply
        .status(404)
        .send({ code: "ASSET_NOT_FOUND", message: `资产不存在: ${id}`, requestId: request.id });
    }
    // 先查画布引用：被工作流当作手工产物或素材块使用的图不能直接从资产页删，
    // 否则画布会留裂图，下次运行读文件时直接失败。
    // 演示素材（/static/mock/）是模板预置占位，且所有 mock 任务共用同一地址，不参与拦截。
    const referencedBy = loadGraphUrlIndex(db)
      .filter((wf) => !row.url.startsWith("/static/mock/") && wf.urls.has(row.url))
      .map((wf) => `「${wf.name}」`);
    if (referencedBy.length > 0) {
      return reply.status(400).send({
        code: "ASSET_IN_USE",
        message: `该素材被工作流${referencedBy.join("")}引用（画布中的素材块或手工产物），请先在画布中移除引用后再删除`,
        requestId: request.id,
      });
    }
    // 节点的当前产物不能删：删除会清空节点当前产物，画布打开后该节点缺产物。
    // 被后续运行替换下来的旧产物、以及节点已移除的历史产物不受此限（不影响画布当前展示）。
    const activeIn = activeWorkflowOf(db, row.taskId, row.url);
    if (activeIn) {
      return reply.status(400).send({
        code: "ASSET_IN_USE",
        message: `该素材是工作流「${activeIn}」的当前节点产物，删除会让画布中该节点缺产物；请先在画布内替换或重新生成，或先删除该工作流`,
        requestId: request.id,
      });
    }
    db.delete(assets).where(eq(assets.id, id)).run();
    // 同一任务已无同 URL 的资产时，才清理任务与运行历史中的产物引用
    // （mock 产物 URL 会在多个任务间复用，不能按全局引用数判断）
    const owned = db
      .select()
      .from(assets)
      .where(and(eq(assets.taskId, row.taskId), eq(assets.url, row.url)))
      .all().length;
    if (owned === 0) {
      // 同步任务产物：AI 生成页的任务卡不再展示已删除的资产
      const task = db.select().from(tasks).where(eq(tasks.id, row.taskId)).all()[0];
      if (task) {
        const outputs = JSON.parse(task.outputsJson) as string[];
        const next = outputs.filter((u) => u !== row.url);
        if (next.length !== outputs.length) {
          db.update(tasks)
            .set({ outputsJson: JSON.stringify(next), updatedAt: Date.now() })
            .where(eq(tasks.id, task.id))
            .run();
        }
      }
      // 同步工作流节点产物：运行历史里不再展示已删除的资产
      const nodeRuns = db
        .select()
        .from(workflowNodeRuns)
        .where(
          and(nodeRunTaskMatch(row.taskId), like(workflowNodeRuns.outputsJson, `%${row.url}%`)),
        )
        .all();
      for (const nodeRun of nodeRuns) {
        const outputs = JSON.parse(nodeRun.outputsJson) as string[];
        const next = outputs.filter((u) => u !== row.url);
        if (next.length === outputs.length) continue;
        db.update(workflowNodeRuns)
          .set({ outputsJson: JSON.stringify(next), updatedAt: Date.now() })
          .where(
            and(
              eq(workflowNodeRuns.runId, nodeRun.runId),
              eq(workflowNodeRuns.nodeId, nodeRun.nodeId),
            ),
          )
          .run();
      }
    }
    const remaining = db.select().from(assets).where(eq(assets.url, row.url)).all().length;
    if (remaining === 0 && row.url.startsWith("/static/")) {
      try {
        fs.unlinkSync(path.join(storageDir, row.url.replace("/static/", "")));
      } catch {
        /* 文件不存在忽略 */
      }
    }
    persist();
    return { ok: true };
  });
}
