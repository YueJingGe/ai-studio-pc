import { useEffect, useMemo, useState } from "react";
import {
  Ban,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Image as ImageIcon,
  Loader2,
  XCircle,
} from "lucide-react";
import clsx from "clsx";
import type {
  ModelInfo,
  TaskStatus,
  WorkflowNodeRunStatus,
  WorkflowRunView,
} from "@ai-studio/contracts";
import { useWorkflowStore, type BlockNode } from "../store/workflowStore";
import { isActiveTaskStatus, taskStatusLabel } from "../nodes/ImageOutputs";

/** 任务列表面板的一行：一个真实生成任务（多图拆分后每张一行） */
export interface TaskItem {
  taskId: string;
  nodeId: string;
  kind: "image" | "video";
  prompt: string;
  modelName: string;
  status: TaskStatus;
  outputs: string[];
  error: string | null;
  createdAt: number;
  updatedAt: number;
}

/** 旧运行记录没有逐任务状态时，用节点状态退化出单行 */
const NODE_TO_TASK_STATUS: Record<WorkflowNodeRunStatus, TaskStatus> = {
  pending: "pending",
  running: "running",
  succeeded: "succeeded",
  failed: "failed",
  skipped: "canceled",
  canceled: "canceled",
};

/**
 * 从当前 run 聚合成任务列表：只取图片块/视频块的真实任务。
 * 新数据用 nodeRun.tasks；旧运行记录回退到 taskId + 节点状态。
 */
export function taskItemsOf(
  run: WorkflowRunView | null,
  blocks: BlockNode[],
  models: ModelInfo[],
): TaskItem[] {
  if (!run) return [];
  const blockById = new Map(blocks.map((block) => [block.id, block]));
  const modelNameByKey = new Map(models.map((model) => [model.modelKey, model.name]));
  const items: TaskItem[] = [];

  for (const nodeRun of run.nodes) {
    const data = blockById.get(nodeRun.nodeId)?.data;
    if (!data || (data.kind !== "image" && data.kind !== "video")) continue;
    const kind = data.kind;
    const tasks =
      nodeRun.tasks.length > 0
        ? nodeRun.tasks.map((task) => ({
            taskId: task.taskId,
            status: task.status,
            outputs: task.outputs,
            error: task.error,
            createdAt: task.createdAt,
            updatedAt: task.updatedAt,
          }))
        : nodeRun.taskId
          ? [
              {
                taskId: nodeRun.taskId,
                status: NODE_TO_TASK_STATUS[nodeRun.status],
                outputs: nodeRun.outputs,
                error: nodeRun.error,
                createdAt: nodeRun.updatedAt,
                updatedAt: nodeRun.updatedAt,
              },
            ]
          : [];
    for (const task of tasks) {
      items.push({
        ...task,
        nodeId: nodeRun.nodeId,
        kind,
        prompt: data.prompt,
        modelName: modelNameByKey.get(data.modelKey) ?? data.modelKey,
      });
    }
  }
  return items.sort((a, b) => a.createdAt - b.createdAt);
}

function fmtElapsed(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m${seconds % 60}s`;
}

function StatusIcon({ status }: { status: TaskStatus }) {
  if (isActiveTaskStatus(status)) return <Loader2 size={11} className="animate-spin" />;
  if (status === "succeeded") return <CheckCircle2 size={11} className="text-emerald-400" />;
  if (status === "failed") return <XCircle size={11} className="text-red-400" />;
  return <Ban size={11} className="text-zinc-500" />;
}

/**
 * 右下角任务列表：展示当前 run 的逐任务真实状态（排队中/生成中/已完成/失败），
 * 多图生成时每个任务一行，一张完成就立刻变成缩略图。
 */
export function TaskPanel({ run }: { run: WorkflowRunView | null }) {
  const blocks = useWorkflowStore((s) => s.nodes);
  const models = useWorkflowStore((s) => s.models);
  const items = useMemo(() => taskItemsOf(run, blocks, models), [run, blocks, models]);
  const [open, setOpen] = useState(true);
  const active = items.filter((item) => isActiveTaskStatus(item.status)).length;

  // 生成中每秒刷新已用时长（真实耗时，不是模拟百分比）
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (active === 0) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);

  if (items.length === 0) return null;

  return (
    <aside
      aria-label="任务列表"
      className="fixed right-5 bottom-5 z-20 w-[260px] overflow-hidden rounded-2xl border border-[#2a2b2f] bg-[#1b1b1d]/95 shadow-2xl backdrop-blur"
    >
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex w-full items-center justify-between px-3 py-2 text-left transition-colors hover:bg-white/5"
      >
        <span className="flex items-center gap-1.5 text-[12px] font-medium text-zinc-200">
          {active > 0 ? <Loader2 size={12} className="animate-spin text-[#d97757]" /> : null}
          {active > 0 ? `${active} 个任务进行中` : "任务列表"}
        </span>
        {open ? (
          <ChevronUp size={14} className="text-zinc-500" />
        ) : (
          <ChevronDown size={14} className="text-zinc-500" />
        )}
      </button>

      {open ? (
        <ul className="nowheel max-h-[240px] space-y-0.5 overflow-y-auto overscroll-contain px-1.5 pb-1.5">
          {items.map((item) => {
            const running = isActiveTaskStatus(item.status);
            const elapsed = fmtElapsed((running ? now : item.updatedAt) - item.createdAt);
            return (
              <li
                key={item.taskId}
                className="flex items-center gap-2 rounded-lg px-2 py-1.5 transition-colors hover:bg-white/5"
              >
                {item.kind === "video" ? (
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-gradient-to-br from-violet-500/40 to-[#d97757]/40 text-zinc-100">
                    <Clapperboard size={14} />
                  </span>
                ) : item.outputs[0] ? (
                  <img
                    src={item.outputs[0]}
                    alt=""
                    draggable={false}
                    className="h-8 w-8 shrink-0 rounded-md border border-[#2a2b2f] object-cover"
                  />
                ) : (
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-gradient-to-br from-[#d97757]/40 to-violet-500/40 text-zinc-100">
                    <ImageIcon size={14} />
                  </span>
                )}

                <div className="min-w-0 flex-1">
                  <p className="truncate text-[12px] text-zinc-200" title={item.prompt}>
                    {item.prompt || "（无提示词）"}
                  </p>
                  <p
                    className={clsx(
                      "mt-0.5 flex items-center gap-1 whitespace-nowrap text-[11px]",
                      item.status === "failed" ? "text-red-400" : "text-zinc-500",
                    )}
                  >
                    <span className="flex shrink-0 items-center">
                      <StatusIcon status={item.status} />
                    </span>
                    <span className="shrink-0">{taskStatusLabel(item.status)}</span>
                    <span className="shrink-0 tabular-nums">· {elapsed}</span>
                    {/* 面板收窄后模型名先压缩：状态与耗时永不断行 */}
                    <span className="min-w-0 truncate">· {item.modelName}</span>
                  </p>
                  {running ? (
                    <div className="mt-1 h-0.5 overflow-hidden rounded-full bg-white/10">
                      <div className="wf-progress-indeterminate h-full w-1/3 bg-[#d97757]" />
                    </div>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
    </aside>
  );
}
