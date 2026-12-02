import { and, eq } from "drizzle-orm";
import type {
  ProviderKey,
  TaskParams,
  TaskView,
  WorkflowGraph,
  WorkflowNode,
  WorkflowNodeRunStatus,
  WorkflowNodeRunView,
  WorkflowRunStatus,
  WorkflowRunView,
} from "@ai-studio/contracts";
import type { Db } from "../../db/client.js";
import { workflowNodeRuns, workflowRuns } from "../../db/schema.js";
import type { InProcessQueue } from "../queue.js";
import { getTaskView, isTerminal } from "../runner.js";
import { cancelTask, createTask } from "../taskService.js";
import type { ProviderMap } from "../../providers/registry.js";
import { resolveNodeInputs, topoSort } from "./graph.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** 单节点任务最长等待（真实通道视频约 4 分钟，留足余量） */
const NODE_TIMEOUT_MS = 10 * 60 * 1000;
const POLL_MS = 250;

export interface WorkflowRunnerDeps {
  db: Db;
  queue: InProcessQueue;
  providers: ProviderMap;
  persist: () => void;
}

const TERMINAL_RUNS: readonly WorkflowRunStatus[] = ["succeeded", "failed", "canceled"];
export function isTerminalRun(status: WorkflowRunStatus): boolean {
  return TERMINAL_RUNS.includes(status);
}

export function getWorkflowRunView(db: Db, runId: string): WorkflowRunView | null {
  const run = db.select().from(workflowRuns).where(eq(workflowRuns.id, runId)).all()[0];
  if (!run) return null;
  const graph = JSON.parse(run.graphJson) as WorkflowGraph;
  const rows = db.select().from(workflowNodeRuns).where(eq(workflowNodeRuns.runId, runId)).all();
  const byNode = new Map(rows.map((r) => [r.nodeId, r]));
  const nodes: WorkflowNodeRunView[] = graph.nodes.map((node) => {
    const row = byNode.get(node.id);
    return {
      nodeId: node.id,
      status: (row?.status ?? "pending") as WorkflowNodeRunStatus,
      taskId: row?.taskId ?? null,
      outputs: row ? (JSON.parse(row.outputsJson) as string[]) : [],
      error: row?.error ?? null,
      updatedAt: row?.updatedAt ?? run.updatedAt,
    };
  });
  return {
    id: run.id,
    workflowId: run.workflowId,
    provider: run.provider as ProviderKey,
    status: run.status as WorkflowRunStatus,
    nodes,
    error: run.error,
    createdAt: run.createdAt,
    updatedAt: run.updatedAt,
  };
}

export function listWorkflowRuns(db: Db, workflowId: string, limit = 20): WorkflowRunView[] {
  const rows = db
    .select()
    .from(workflowRuns)
    .where(eq(workflowRuns.workflowId, workflowId))
    .all()
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, limit);
  return rows
    .map((r) => getWorkflowRunView(db, r.id))
    .filter((v): v is WorkflowRunView => v !== null);
}

export function hasActiveRun(db: Db, workflowId: string): boolean {
  return db
    .select()
    .from(workflowRuns)
    .where(eq(workflowRuns.workflowId, workflowId))
    .all()
    .some((r) => !isTerminalRun(r.status as WorkflowRunStatus));
}

function updateRun(
  deps: WorkflowRunnerDeps,
  runId: string,
  patch: { status?: WorkflowRunStatus; error?: string | null },
): void {
  deps.db
    .update(workflowRuns)
    .set({ ...patch, updatedAt: Date.now() })
    .where(eq(workflowRuns.id, runId))
    .run();
  deps.persist();
}

function updateNodeRun(
  deps: WorkflowRunnerDeps,
  runId: string,
  nodeId: string,
  patch: {
    status: WorkflowNodeRunStatus;
    taskId?: string | null;
    outputs?: string[];
    error?: string | null;
  },
): void {
  const now = Date.now();
  const existing = deps.db
    .select()
    .from(workflowNodeRuns)
    .where(and(eq(workflowNodeRuns.runId, runId), eq(workflowNodeRuns.nodeId, nodeId)))
    .all()[0];
  const values = {
    status: patch.status,
    taskId: patch.taskId ?? existing?.taskId ?? null,
    outputsJson: JSON.stringify(patch.outputs ?? (existing ? JSON.parse(existing.outputsJson) : [])),
    error: patch.error ?? null,
    updatedAt: now,
  };
  if (existing) {
    deps.db
      .update(workflowNodeRuns)
      .set(values)
      .where(and(eq(workflowNodeRuns.runId, runId), eq(workflowNodeRuns.nodeId, nodeId)))
      .run();
  } else {
    deps.db.insert(workflowNodeRuns).values({ runId, nodeId, ...values }).run();
  }
  deps.persist();
}

function runIsCanceled(deps: WorkflowRunnerDeps, runId: string): boolean {
  const row = deps.db.select().from(workflowRuns).where(eq(workflowRuns.id, runId)).all()[0];
  return !row || row.status === "canceled";
}

function skipRest(
  deps: WorkflowRunnerDeps,
  runId: string,
  order: WorkflowNode[],
  fromIndex: number,
  status: WorkflowNodeRunStatus,
  message?: string,
): void {
  for (let i = fromIndex; i < order.length; i += 1) {
    const node = order[i];
    if (!node) continue;
    updateNodeRun(deps, runId, node.id, { status, error: message ?? null });
  }
}

function taskParamsOf(node: WorkflowNode): TaskParams | null {
  const data = node.data;
  if (data.kind === "image") {
    return { size: data.params.size, ratio: data.params.ratio, count: data.params.count };
  }
  if (data.kind === "video") {
    return {
      size: data.params.size,
      ratio: data.params.ratio,
      count: data.params.count,
      duration: data.params.duration,
      audio: data.params.audio,
    };
  }
  return null;
}

type WaitResult =
  | { kind: "done"; view: TaskView }
  | { kind: "canceled" }
  | { kind: "timeout" };

async function waitTask(
  deps: WorkflowRunnerDeps,
  taskId: string,
  runId: string,
): Promise<WaitResult> {
  const deadline = Date.now() + NODE_TIMEOUT_MS;
  for (;;) {
    if (runIsCanceled(deps, runId)) {
      await cancelTask(deps, taskId);
      return { kind: "canceled" };
    }
    const view = getTaskView(deps.db, taskId);
    if (view && isTerminal(view.status)) return { kind: "done", view };
    if (Date.now() > deadline) {
      await cancelTask(deps, taskId);
      return { kind: "timeout" };
    }
    await sleep(POLL_MS);
  }
}

/** 启动执行（不进入任务队列，避免占满 worker 导致节点任务饿死） */
export function startWorkflowRun(deps: WorkflowRunnerDeps, runId: string): void {
  void runWorkflow(deps, runId).catch((e: unknown) => {
    const message = e instanceof Error ? e.message : String(e);
    updateRun(deps, runId, { status: "failed", error: message });
  });
}

async function runWorkflow(deps: WorkflowRunnerDeps, runId: string): Promise<void> {
  const run = deps.db.select().from(workflowRuns).where(eq(workflowRuns.id, runId)).all()[0];
  if (!run) return;
  const graph = JSON.parse(run.graphJson) as WorkflowGraph;
  const provider = run.provider as ProviderKey;
  const { order } = topoSort(graph);
  const outputs = new Map<string, string[]>();
  updateRun(deps, runId, { status: "running", error: null });

  for (let index = 0; index < order.length; index += 1) {
    const node = order[index];
    if (!node) continue;
    if (runIsCanceled(deps, runId)) {
      skipRest(deps, runId, order, index, "canceled");
      updateRun(deps, runId, { status: "canceled" });
      return;
    }

    // 源节点不提交任务：文本直出文本、素材直出 URL
    if (node.data.kind === "text") {
      outputs.set(node.id, [node.data.text]);
      updateNodeRun(deps, runId, node.id, { status: "succeeded", outputs: [node.data.text] });
      continue;
    }
    if (node.data.kind === "upload") {
      outputs.set(node.id, [node.data.url]);
      updateNodeRun(deps, runId, node.id, { status: "succeeded", outputs: [node.data.url] });
      continue;
    }

    const resolved = resolveNodeInputs(deps.db, node, graph, outputs);
    if (!resolved.ok) {
      updateNodeRun(deps, runId, node.id, {
        status: "failed",
        error: resolved.issue.message,
      });
      skipRest(deps, runId, order, index + 1, "skipped", "上游节点失败，已跳过");
      updateRun(deps, runId, { status: "failed", error: resolved.issue.message });
      return;
    }

    const params = taskParamsOf(node);
    if (!params) continue;
    const created = createTask(
      deps,
      {
        modelKey: node.data.modelKey,
        provider,
        prompt: resolved.inputs.prompt || undefined,
        params,
        refImages: resolved.inputs.refImages.length > 0 ? resolved.inputs.refImages : undefined,
        refMedia: resolved.inputs.refMedia.length > 0 ? resolved.inputs.refMedia : undefined,
      },
      { origin: "workflow", workflowRunId: runId },
    );
    if (!created.ok) {
      updateNodeRun(deps, runId, node.id, {
        status: "failed",
        error: created.error.message,
      });
      skipRest(deps, runId, order, index + 1, "skipped", "上游节点失败，已跳过");
      updateRun(deps, runId, { status: "failed", error: created.error.message });
      return;
    }

    updateNodeRun(deps, runId, node.id, {
      status: "running",
      taskId: created.task.id,
    });
    const waited = await waitTask(deps, created.task.id, runId);

    if (waited.kind === "canceled") {
      updateNodeRun(deps, runId, node.id, { status: "canceled", taskId: created.task.id });
      skipRest(deps, runId, order, index + 1, "canceled");
      updateRun(deps, runId, { status: "canceled" });
      return;
    }
    if (waited.kind === "timeout") {
      const message = "节点执行超时，已取消该任务";
      updateNodeRun(deps, runId, node.id, {
        status: "failed",
        taskId: created.task.id,
        error: message,
      });
      skipRest(deps, runId, order, index + 1, "skipped", "上游节点失败，已跳过");
      updateRun(deps, runId, { status: "failed", error: message });
      return;
    }

    const view = waited.view;
    if (view.status === "succeeded" && view.outputs.length > 0) {
      outputs.set(node.id, view.outputs);
      updateNodeRun(deps, runId, node.id, {
        status: "succeeded",
        taskId: view.id,
        outputs: view.outputs,
      });
      continue;
    }
    if (view.status === "canceled") {
      updateNodeRun(deps, runId, node.id, { status: "canceled", taskId: view.id });
      skipRest(deps, runId, order, index + 1, "canceled");
      updateRun(deps, runId, { status: "canceled" });
      return;
    }
    const message =
      view.status === "succeeded"
        ? "生成服务返回成功但没有产物，请调整参数后重试"
        : (view.error ?? "节点执行失败");
    updateNodeRun(deps, runId, node.id, {
      status: "failed",
      taskId: view.id,
      error: message,
    });
    skipRest(deps, runId, order, index + 1, "skipped", "上游节点失败，已跳过");
    updateRun(deps, runId, { status: "failed", error: message });
    return;
  }

  updateRun(deps, runId, { status: "succeeded", error: null });
}

/** 取消运行：先置 run canceled，再尽力取消正在跑的任务；执行器轮询到 canceled 自行收尾 */
export async function cancelWorkflowRun(
  deps: WorkflowRunnerDeps,
  runId: string,
): Promise<{ ok: true; run: WorkflowRunView } | { ok: false; status: number; message: string }> {
  const run = deps.db.select().from(workflowRuns).where(eq(workflowRuns.id, runId)).all()[0];
  if (!run) return { ok: false, status: 404, message: `运行记录不存在: ${runId}` };
  if (isTerminalRun(run.status as WorkflowRunStatus)) {
    return { ok: false, status: 409, message: `运行已处于终态(${run.status})，无法取消` };
  }
  deps.db
    .update(workflowRuns)
    .set({ status: "canceled", updatedAt: Date.now() })
    .where(eq(workflowRuns.id, runId))
    .run();
  deps.persist();
  const running = deps.db
    .select()
    .from(workflowNodeRuns)
    .where(eq(workflowNodeRuns.runId, runId))
    .all()
    .filter((r) => r.status === "running" && r.taskId);
  for (const row of running) {
    if (row.taskId) await cancelTask(deps, row.taskId);
  }
  const view = getWorkflowRunView(deps.db, runId);
  if (!view) return { ok: false, status: 500, message: "取消后读取运行失败" };
  return { ok: true, run: view };
}
