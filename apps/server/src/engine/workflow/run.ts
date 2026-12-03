import { and, eq } from "drizzle-orm";
import type {
  ProviderKey,
  TaskParams,
  TaskStatus,
  WorkflowGraph,
  WorkflowNode,
  WorkflowNodeRunStatus,
  WorkflowNodeRunView,
  WorkflowNodeTaskView,
  WorkflowRunStatus,
  WorkflowRunView,
} from "@ai-studio/contracts";
import type { Db } from "../../db/client.js";
import { workflowNodeRuns, workflowRuns, workflows } from "../../db/schema.js";
import type { InProcessQueue } from "../queue.js";
import { getTaskView, isTerminal } from "../runner.js";
import { cancelTask, createTask } from "../taskService.js";
import type { ProviderMap } from "../../providers/registry.js";
import { manualOutputsOf, resolveNodeInputs, topoSort } from "./graph.js";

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
      tasks: row?.tasksJson ? (JSON.parse(row.tasksJson) as WorkflowNodeTaskView[]) : [],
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

/**
 * 画布重开时恢复产物：未结束的最近一次 run 直接返回（继续轮询）；
 * 已结束则按「每个节点最近一次带产物的执行」跨 run 聚合，
 * 避免单节点运行过之后，之前其他节点的产物在重开时消失。
 * 只恢复当前画布仍存在的节点，已删节点的孤儿产物不展示。
 */
export function latestWorkflowRunView(db: Db, workflowId: string): WorkflowRunView | null {
  const rows = db
    .select()
    .from(workflowRuns)
    .where(eq(workflowRuns.workflowId, workflowId))
    .all()
    .sort((a, b) => b.createdAt - a.createdAt);
  const latest = rows[0];
  if (!latest) return null;
  const latestView = getWorkflowRunView(db, latest.id);
  if (!latestView) return null;
  if (!isTerminalRun(latest.status as WorkflowRunStatus)) return latestView;

  const workflow = db.select().from(workflows).where(eq(workflows.id, workflowId)).all()[0];
  if (!workflow) return latestView;
  const graph = JSON.parse(workflow.graphJson) as WorkflowGraph;
  const currentNodeIds = new Set(graph.nodes.map((n) => n.id));

  const restored = new Map<string, WorkflowNodeRunView>();
  for (const row of rows) {
    const nodeRows = db
      .select()
      .from(workflowNodeRuns)
      .where(eq(workflowNodeRuns.runId, row.id))
      .all();
    for (const nodeRow of nodeRows) {
      if (restored.has(nodeRow.nodeId) || !currentNodeIds.has(nodeRow.nodeId)) continue;
      const outputs = JSON.parse(nodeRow.outputsJson) as string[];
      if (outputs.length === 0) continue;
      restored.set(nodeRow.nodeId, {
        nodeId: nodeRow.nodeId,
        status: "succeeded",
        taskId: nodeRow.taskId,
        outputs,
        tasks: nodeRow.tasksJson ? (JSON.parse(nodeRow.tasksJson) as WorkflowNodeTaskView[]) : [],
        error: null,
        updatedAt: nodeRow.updatedAt,
      });
    }
  }
  return { ...latestView, nodes: [...restored.values()] };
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
    tasks?: WorkflowNodeTaskView[];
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
    outputsJson: JSON.stringify(
      patch.outputs ?? (existing ? JSON.parse(existing.outputsJson) : []),
    ),
    tasksJson: JSON.stringify(
      patch.tasks ?? (existing?.tasksJson ? JSON.parse(existing.tasksJson) : []),
    ),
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
    deps.db
      .insert(workflowNodeRuns)
      .values({ runId, nodeId, ...values })
      .run();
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

/** 节点内单个任务的本地跟踪态（每张图/每条视频一个任务） */
interface NodeTaskSlot {
  taskId: string;
  status: TaskStatus;
  outputs: string[];
  error: string | null;
  createdAt: number;
  updatedAt: number;
}

function taskViewsOf(slots: NodeTaskSlot[]): WorkflowNodeTaskView[] {
  return slots.map((s) => ({
    taskId: s.taskId,
    status: s.status,
    outputs: s.outputs,
    error: s.error,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
  }));
}

function outputsOfSlots(slots: NodeTaskSlot[]): string[] {
  return slots.flatMap((s) => s.outputs);
}

type NodeTasksOutcome = { kind: "done" } | { kind: "canceled" } | { kind: "timeout" };

/**
 * 等待节点内全部任务到终态：任务一有变化就把逐任务状态与已有产物写回节点行，
 * 前端据此逐张展示真实进度（未完成的任务不再显示为整块「生成中」）。
 */
async function waitNodeTasks(
  deps: WorkflowRunnerDeps,
  runId: string,
  nodeId: string,
  slots: NodeTaskSlot[],
): Promise<NodeTasksOutcome> {
  const deadline = Date.now() + NODE_TIMEOUT_MS;
  for (;;) {
    if (runIsCanceled(deps, runId)) {
      for (const slot of slots) if (!isTerminal(slot.status)) await cancelTask(deps, slot.taskId);
      return { kind: "canceled" };
    }
    let changed = false;
    for (const slot of slots) {
      if (isTerminal(slot.status)) continue;
      const view = getTaskView(deps.db, slot.taskId);
      if (!view) continue;
      if (view.status !== slot.status) {
        slot.status = view.status;
        changed = true;
      }
      if (
        view.outputs.length !== slot.outputs.length ||
        view.outputs.some((u, i) => u !== slot.outputs[i])
      ) {
        slot.outputs = view.outputs;
        changed = true;
      }
      if (view.error !== slot.error) {
        slot.error = view.error;
        changed = true;
      }
      slot.updatedAt = view.updatedAt;
    }
    if (changed) {
      updateNodeRun(deps, runId, nodeId, {
        status: "running",
        outputs: outputsOfSlots(slots),
        tasks: taskViewsOf(slots),
      });
    }
    if (slots.every((s) => isTerminal(s.status))) return { kind: "done" };
    if (Date.now() > deadline) {
      for (const slot of slots) if (!isTerminal(slot.status)) await cancelTask(deps, slot.taskId);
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

    // 手工产物（替换过）：直接透传，不调模型也不扣额度；单节点重新生成时前端会先清掉它
    const manual = manualOutputsOf(node);
    if (manual.length > 0) {
      outputs.set(node.id, manual);
      updateNodeRun(deps, runId, node.id, { status: "succeeded", outputs: manual });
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
    // 多张图/多条视频拆成单产出任务：每张一个任务，前端可逐张展示真实状态与产物
    const count = Math.max(1, params.count);
    const slots: NodeTaskSlot[] = [];
    let createError: string | null = null;
    for (let i = 0; i < count; i += 1) {
      const created = createTask(
        deps,
        {
          modelKey: node.data.modelKey,
          provider,
          prompt: resolved.inputs.prompt || undefined,
          params: { ...params, count: 1 },
          refImages: resolved.inputs.refImages.length > 0 ? resolved.inputs.refImages : undefined,
          refMedia: resolved.inputs.refMedia.length > 0 ? resolved.inputs.refMedia : undefined,
        },
        { origin: "workflow", workflowRunId: runId },
      );
      if (!created.ok) {
        createError = created.error.message;
        break;
      }
      const task = created.task;
      slots.push({
        taskId: task.id,
        status: task.status,
        outputs: task.outputs,
        error: task.error,
        createdAt: task.createdAt,
        updatedAt: task.updatedAt,
      });
    }
    if (createError) {
      // 已创建的任务取消掉，避免留下孤儿任务继续占队列/额度
      for (const slot of slots) if (!isTerminal(slot.status)) await cancelTask(deps, slot.taskId);
      updateNodeRun(deps, runId, node.id, {
        status: "failed",
        tasks: taskViewsOf(slots),
        error: createError,
      });
      skipRest(deps, runId, order, index + 1, "skipped", "上游节点失败，已跳过");
      updateRun(deps, runId, { status: "failed", error: createError });
      return;
    }

    updateNodeRun(deps, runId, node.id, {
      status: "running",
      taskId: slots[0]?.taskId ?? null,
      tasks: taskViewsOf(slots),
    });
    const waited = await waitNodeTasks(deps, runId, node.id, slots);

    if (waited.kind === "canceled") {
      updateNodeRun(deps, runId, node.id, { status: "canceled", tasks: taskViewsOf(slots) });
      skipRest(deps, runId, order, index + 1, "canceled");
      updateRun(deps, runId, { status: "canceled" });
      return;
    }
    if (waited.kind === "timeout") {
      const message = "节点执行超时，已取消该任务";
      updateNodeRun(deps, runId, node.id, {
        status: "failed",
        outputs: outputsOfSlots(slots),
        tasks: taskViewsOf(slots),
        error: message,
      });
      skipRest(deps, runId, order, index + 1, "skipped", "上游节点失败，已跳过");
      updateRun(deps, runId, { status: "failed", error: message });
      return;
    }

    const finalOutputs = outputsOfSlots(slots);
    const failedSlot = slots.find((s) => s.status === "failed");
    const canceledSlot = slots.find((s) => s.status === "canceled");
    if (failedSlot) {
      const message = failedSlot.error ?? "节点执行失败";
      updateNodeRun(deps, runId, node.id, {
        status: "failed",
        outputs: finalOutputs,
        tasks: taskViewsOf(slots),
        error: message,
      });
      skipRest(deps, runId, order, index + 1, "skipped", "上游节点失败，已跳过");
      updateRun(deps, runId, { status: "failed", error: message });
      return;
    }
    if (canceledSlot) {
      updateNodeRun(deps, runId, node.id, {
        status: "canceled",
        outputs: finalOutputs,
        tasks: taskViewsOf(slots),
      });
      skipRest(deps, runId, order, index + 1, "canceled");
      updateRun(deps, runId, { status: "canceled" });
      return;
    }
    if (finalOutputs.length === 0) {
      const message = "生成服务返回成功但没有产物，请调整参数后重试";
      updateNodeRun(deps, runId, node.id, {
        status: "failed",
        tasks: taskViewsOf(slots),
        error: message,
      });
      skipRest(deps, runId, order, index + 1, "skipped", "上游节点失败，已跳过");
      updateRun(deps, runId, { status: "failed", error: message });
      return;
    }
    outputs.set(node.id, finalOutputs);
    updateNodeRun(deps, runId, node.id, {
      status: "succeeded",
      taskId: slots[0]?.taskId ?? null,
      outputs: finalOutputs,
      tasks: taskViewsOf(slots),
      error: null,
    });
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
