import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply } from "fastify";
import {
  CreateWorkflowInput,
  StartWorkflowRunInput,
  UpdateWorkflowInput,
  type WorkflowGraph,
  type WorkflowStatus,
  type WorkflowView,
} from "@ai-studio/contracts";
import { desc, eq } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { workflowNodeRuns, workflowRuns, workflows } from "../db/schema.js";
import type { InProcessQueue } from "../engine/queue.js";
import {
  ancestorsOf,
  validateWorkflowGraph,
  validateWorkflowStructure,
} from "../engine/workflow/graph.js";
import {
  cancelWorkflowRun,
  getWorkflowRunView,
  hasActiveRun,
  latestWorkflowRunView,
  listWorkflowRuns,
  startWorkflowRun,
} from "../engine/workflow/run.js";
import { WORKFLOW_TEMPLATES, findTemplate } from "../config/workflowTemplates.js";
import type { ProviderMap } from "../providers/registry.js";

export interface WorkflowsDeps {
  db: Db;
  queue: InProcessQueue;
  providers: ProviderMap;
  persist: () => void;
}

const DEFAULT_NAME = "未命名项目";

function rowToView(row: typeof workflows.$inferSelect): WorkflowView {
  return {
    id: row.id,
    name: row.name,
    graph: JSON.parse(row.graphJson) as WorkflowGraph,
    status: row.status as WorkflowStatus,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function errorEnvelope(
  reply: FastifyReply,
  requestId: string,
  status: number,
  code: string,
  message: string,
) {
  return reply.status(status).send({ code, message, requestId });
}

/** 子图：只保留目标节点及其上游祖先，节点单独运行用 */
function subgraphOf(graph: WorkflowGraph, nodeIds: string[]): WorkflowGraph | null {
  const known = new Set(graph.nodes.map((n) => n.id));
  if (nodeIds.some((id) => !known.has(id))) return null;
  const keep = ancestorsOf(graph, nodeIds);
  return {
    nodes: graph.nodes.filter((n) => keep.has(n.id)),
    edges: graph.edges.filter((e) => keep.has(e.source) && keep.has(e.target)),
  };
}

export function workflowsRoute(app: FastifyInstance, deps: WorkflowsDeps): void {
  app.get("/api/workflows/templates", async () => ({ templates: WORKFLOW_TEMPLATES }));

  app.get("/api/workflows", async () => {
    const rows = deps.db.select().from(workflows).orderBy(desc(workflows.updatedAt)).all();
    return {
      workflows: rows.map((row) => ({
        id: row.id,
        name: row.name,
        status: row.status as WorkflowStatus,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      })),
    };
  });

  app.post("/api/workflows", async (request, reply) => {
    const parsed = CreateWorkflowInput.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.status(400).send({
        code: "VALIDATION_ERROR",
        message: "请求体校验失败",
        requestId: request.id,
        details: parsed.error.issues,
      });
    }
    const template = parsed.data.templateKey ? findTemplate(parsed.data.templateKey) : undefined;
    if (parsed.data.templateKey && !template) {
      return errorEnvelope(
        reply,
        request.id,
        400,
        "TEMPLATE_NOT_FOUND",
        `模板不存在: ${parsed.data.templateKey}`,
      );
    }
    const now = Date.now();
    const id = randomUUID();
    deps.db
      .insert(workflows)
      .values({
        id,
        name: parsed.data.name ?? template?.name ?? DEFAULT_NAME,
        graphJson: JSON.stringify(template?.graph ?? { nodes: [], edges: [] }),
        status: "draft",
        createdAt: now,
        updatedAt: now,
      })
      .run();
    deps.persist();
    const row = deps.db.select().from(workflows).where(eq(workflows.id, id)).all()[0];
    return reply.status(201).send({ workflow: row ? rowToView(row) : null });
  });

  app.get("/api/workflows/:id", async (request, reply) => {
    const { id } = request.params as { id: string };
    const row = deps.db.select().from(workflows).where(eq(workflows.id, id)).all()[0];
    if (!row) {
      return errorEnvelope(reply, request.id, 404, "WORKFLOW_NOT_FOUND", `工作流不存在: ${id}`);
    }
    return { workflow: rowToView(row) };
  });

  app.patch("/api/workflows/:id", async (request, reply) => {
    const { id } = request.params as { id: string };
    const row = deps.db.select().from(workflows).where(eq(workflows.id, id)).all()[0];
    if (!row) {
      return errorEnvelope(reply, request.id, 404, "WORKFLOW_NOT_FOUND", `工作流不存在: ${id}`);
    }
    const parsed = UpdateWorkflowInput.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.status(400).send({
        code: "VALIDATION_ERROR",
        message: "请求体校验失败",
        requestId: request.id,
        details: parsed.error.issues,
      });
    }
    const { name, graph, status } = parsed.data;
    // 已发布工作流画布只读：普通保存（未显式传 status）不能改图，必须先取消发布。
    // 改名不影响可运行性故放行；取消发布（status=draft）与显式重新发布各自走下面的校验。
    const graphChanged = graph !== undefined && JSON.stringify(graph) !== row.graphJson;
    if (row.status === "published" && status === undefined && graphChanged) {
      return errorEnvelope(
        reply,
        request.id,
        400,
        "WORKFLOW_LOCKED",
        "工作流已发布，画布为只读；请先取消发布再编辑",
      );
    }
    // 草稿保存只校验结构（允许未连接/未配置完成的节点）；发布必须可运行
    if (graph) {
      const issue =
        status === "published"
          ? validateWorkflowGraph(deps.db, graph, { forRun: true })
          : validateWorkflowStructure(graph);
      if (issue) {
        return errorEnvelope(reply, request.id, 400, issue.code, issue.message);
      }
    }
    if (status === "published" && !graph) {
      const issue = validateWorkflowGraph(deps.db, JSON.parse(row.graphJson) as WorkflowGraph, {
        forRun: true,
      });
      if (issue) return errorEnvelope(reply, request.id, 400, issue.code, issue.message);
    }
    deps.db
      .update(workflows)
      .set({
        ...(name !== undefined ? { name } : {}),
        ...(graph !== undefined ? { graphJson: JSON.stringify(graph) } : {}),
        ...(status !== undefined ? { status } : {}),
        updatedAt: Date.now(),
      })
      .where(eq(workflows.id, id))
      .run();
    deps.persist();
    const next = deps.db.select().from(workflows).where(eq(workflows.id, id)).all()[0];
    return { workflow: next ? rowToView(next) : null };
  });

  app.delete("/api/workflows/:id", async (request, reply) => {
    const { id } = request.params as { id: string };
    const row = deps.db.select().from(workflows).where(eq(workflows.id, id)).all()[0];
    if (!row) {
      return errorEnvelope(reply, request.id, 404, "WORKFLOW_NOT_FOUND", `工作流不存在: ${id}`);
    }
    if (hasActiveRun(deps.db, id)) {
      return errorEnvelope(
        reply,
        request.id,
        409,
        "RUN_IN_PROGRESS",
        "工作流正在运行，请先取消运行",
      );
    }
    const runs = deps.db.select().from(workflowRuns).where(eq(workflowRuns.workflowId, id)).all();
    // 只清理运行历史；节点任务与产物保留在资产列表里（标注来源为工作流），
    // 需要时可在资产页删除——被画布引用的产物会先被引用检查拦下。
    for (const run of runs) {
      deps.db.delete(workflowNodeRuns).where(eq(workflowNodeRuns.runId, run.id)).run();
    }
    deps.db.delete(workflowRuns).where(eq(workflowRuns.workflowId, id)).run();
    deps.db.delete(workflows).where(eq(workflows.id, id)).run();
    deps.persist();
    return { ok: true };
  });

  app.post("/api/workflows/:id/runs", async (request, reply) => {
    const { id } = request.params as { id: string };
    const row = deps.db.select().from(workflows).where(eq(workflows.id, id)).all()[0];
    if (!row) {
      return errorEnvelope(reply, request.id, 404, "WORKFLOW_NOT_FOUND", `工作流不存在: ${id}`);
    }
    const parsed = StartWorkflowRunInput.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.status(400).send({
        code: "VALIDATION_ERROR",
        message: "请求体校验失败",
        requestId: request.id,
        details: parsed.error.issues,
      });
    }
    const provider = parsed.data.provider ?? "mock";
    if (!deps.providers.has(provider)) {
      return errorEnvelope(
        reply,
        request.id,
        400,
        "PROVIDER_UNAVAILABLE",
        provider === "dashscope"
          ? "dashscope 不可用：服务端未配置 DASHSCOPE_API_KEY"
          : `provider 不可用: ${provider}`,
      );
    }
    if (hasActiveRun(deps.db, id)) {
      return errorEnvelope(
        reply,
        request.id,
        409,
        "RUN_IN_PROGRESS",
        "已有运行中的任务，请等待完成或先取消",
      );
    }
    const graph = JSON.parse(row.graphJson) as WorkflowGraph;
    const runGraph =
      parsed.data.nodeIds && parsed.data.nodeIds.length > 0
        ? subgraphOf(graph, parsed.data.nodeIds)
        : graph;
    if (!runGraph) {
      return errorEnvelope(reply, request.id, 400, "NODE_NOT_FOUND", "指定运行的节点不存在");
    }
    const issue = validateWorkflowGraph(deps.db, runGraph, { forRun: true, provider });
    if (issue) {
      return errorEnvelope(reply, request.id, 400, issue.code, issue.message);
    }
    const now = Date.now();
    const runId = randomUUID();
    deps.db
      .insert(workflowRuns)
      .values({
        id: runId,
        workflowId: id,
        graphJson: JSON.stringify(runGraph),
        provider,
        status: "queued",
        error: null,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    for (const node of runGraph.nodes) {
      deps.db
        .insert(workflowNodeRuns)
        .values({
          runId,
          nodeId: node.id,
          status: "pending",
          taskId: null,
          outputsJson: "[]",
          error: null,
          updatedAt: now,
        })
        .run();
    }
    deps.persist();
    startWorkflowRun(deps, runId);
    const view = getWorkflowRunView(deps.db, runId);
    return reply.status(202).send({ run: view });
  });

  app.get("/api/workflows/:id/latest-run", async (request, reply) => {
    const { id } = request.params as { id: string };
    const row = deps.db.select().from(workflows).where(eq(workflows.id, id)).all()[0];
    if (!row) {
      return errorEnvelope(reply, request.id, 404, "WORKFLOW_NOT_FOUND", `工作流不存在: ${id}`);
    }
    // 重开画布恢复产物：已结束的 run 按节点跨 run 聚合最近一次产物
    return { run: latestWorkflowRunView(deps.db, id) };
  });

  app.get("/api/workflows/:id/runs", async (request, reply) => {
    const { id } = request.params as { id: string };
    const row = deps.db.select().from(workflows).where(eq(workflows.id, id)).all()[0];
    if (!row) {
      return errorEnvelope(reply, request.id, 404, "WORKFLOW_NOT_FOUND", `工作流不存在: ${id}`);
    }
    const { limit } = request.query as { limit?: string };
    const parsed = Number.parseInt(limit ?? "20", 10);
    const size = Number.isFinite(parsed) ? Math.min(Math.max(parsed, 1), 50) : 20;
    return { runs: listWorkflowRuns(deps.db, id, size) };
  });

  app.get("/api/workflows/:id/runs/:runId", async (request, reply) => {
    const { id, runId } = request.params as { id: string; runId: string };
    const view = getWorkflowRunView(deps.db, runId);
    if (!view || view.workflowId !== id) {
      return errorEnvelope(reply, request.id, 404, "RUN_NOT_FOUND", `运行记录不存在: ${runId}`);
    }
    return { run: view };
  });

  app.post("/api/workflows/:id/runs/:runId/cancel", async (request, reply) => {
    const { id, runId } = request.params as { id: string; runId: string };
    const view = getWorkflowRunView(deps.db, runId);
    if (!view || view.workflowId !== id) {
      return errorEnvelope(reply, request.id, 404, "RUN_NOT_FOUND", `运行记录不存在: ${runId}`);
    }
    const outcome = await cancelWorkflowRun(deps, runId);
    if (!outcome.ok) {
      return errorEnvelope(reply, request.id, outcome.status, "RUN_CANCEL_FAILED", outcome.message);
    }
    return { run: outcome.run };
  });
}
