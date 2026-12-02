import { useQuery, useQueryClient } from "@tanstack/react-query";
import { TERMINAL_STATUSES, type TaskView } from "@ai-studio/contracts";
import { useEffect, useRef, useState } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { toastError, toastSuccess } from "../../components/Toaster";
import clsx from "clsx";
import { EmptyState } from "../../components/EmptyState";
import { backoffInterval } from "../../hooks/useTaskQuery";
import { api } from "../../services/api";
import { useGenDraft } from "../../stores/genDraft";
import { TaskCard } from "./TaskCard";

type Filter = "all" | "video" | "image";

export function ResultsArea({
  mode,
  onEdit,
}: {
  mode: "image" | "video";
  onEdit: (task: TaskView) => void;
}) {
  const [filter, setFilter] = useState<Filter>(mode);
  const [pendingDelete, setPendingDelete] = useState<TaskView | null>(null);
  const queryClient = useQueryClient();

  // 切换生成 Tab 时结果区默认筛选同类型（用户仍可手动切回全部）
  useEffect(() => setFilter(mode), [mode]);

  const { data: modelsData } = useQuery({ queryKey: ["models"], queryFn: () => api.models() });
  const { data } = useQuery({
    queryKey: ["tasks"],
    queryFn: () => api.tasks(),
    refetchInterval: (q) => {
      const tasks = q.state.data?.tasks ?? [];
      const active = tasks.some(
        (t) => !(TERMINAL_STATUSES as readonly string[]).includes(t.status),
      );
      if (!active) return false;
      return backoffInterval("running", q.state.dataUpdateCount);
    },
  });

  // 任务新进入终态（失败/取消会退回额度）→ 刷新模型额度徽标，免手动刷新页面
  const statusesRef = useRef<Record<string, string>>({});
  useEffect(() => {
    const prev = statusesRef.current;
    const next: Record<string, string> = {};
    let newlyTerminal = false;
    for (const t of data?.tasks ?? []) {
      next[t.id] = t.status;
      const was = prev[t.id];
      if (was && was !== t.status && (TERMINAL_STATUSES as readonly string[]).includes(t.status))
        newlyTerminal = true;
    }
    statusesRef.current = next;
    if (newlyTerminal) void queryClient.invalidateQueries({ queryKey: ["models"] });
  }, [data, queryClient]);

  const modelOf = (t: TaskView) => modelsData?.models.find((m) => m.modelKey === t.modelKey);
  const typeOf = (t: TaskView) => modelOf(t)?.type ?? "image";
  const tasks = (data?.tasks ?? []).filter((t) => (filter === "all" ? true : typeOf(t) === filter));

  async function removeTask(task: TaskView) {
    try {
      await api.deleteTask(task.id);
    } catch {
      toastError("删除任务失败，请稍后重试");
      return;
    }
    toastSuccess("删除成功");
    await queryClient.invalidateQueries({ queryKey: ["tasks"] });
    await queryClient.invalidateQueries({ queryKey: ["assets"] });
  }

  /** 取消为尽力而为：终态冲突(409)交给下一次轮询纠正，不打断用户 */
  async function cancelTask(task: TaskView) {
    try {
      await api.cancelTask(task.id);
    } catch {
      /* 已终态或网络抖动：轮询会同步真实状态 */
    }
    await queryClient.invalidateQueries({ queryKey: ["tasks"] });
  }

  /** 再次生成：优先用当前表单中同类型的模型与参数；跨类型时回退原任务配置 */
  async function resubmit(task: TaskView) {
    const draft = useGenDraft.getState();
    const taskType = typeOf(task);
    const draftModel = modelsData?.models.find((m) => m.modelKey === draft.modelKey);
    const useDraft = draftModel?.type === taskType;
    const params = useDraft
      ? {
          size: draft.size,
          ratio: draft.ratio,
          count: taskType === "video" ? 1 : draft.count,
          ...(taskType === "video" ? { duration: draft.duration, audio: draft.audio } : {}),
        }
      : task.params;
    await api.createTask({
      modelKey: useDraft && draft.modelKey ? draft.modelKey : task.modelKey,
      provider: draft.provider,
      prompt: task.prompt,
      params,
      refImages:
        taskType === "image"
          ? useDraft && draft.refImages.length > 0
            ? draft.refImages
            : task.refImages
          : undefined,
      refMedia:
        taskType === "video"
          ? useDraft && draft.refMedia.length > 0
            ? draft.refMedia
            : task.refMedia
          : undefined,
    });
    await queryClient.invalidateQueries({ queryKey: ["tasks"] });
  }

  return (
    <section aria-label="生成结果" className="flex-1 overflow-auto">
      <div className="flex gap-2 px-6 py-4 text-sm">
        {(
          [
            ["all", "全部"],
            ["video", "视频"],
            ["image", "图片"],
          ] as [Filter, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            onClick={() => setFilter(key)}
            className={clsx(
              "rounded-lg px-3 py-1.5",
              filter === key
                ? "bg-[var(--panel-2)] text-white"
                : "text-zinc-400 hover:text-zinc-100",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      {tasks.length === 0 ? (
        <EmptyState text="快去开启你的创作之旅吧～" />
      ) : (
        <div className="space-y-4 px-6 pb-8">
          {tasks.map((t) => (
            <TaskCard
              key={t.id}
              task={t}
              model={modelOf(t)}
              onRegenerate={(x) => void resubmit(x)}
              onEdit={onEdit}
              onDelete={(x) => setPendingDelete(x)}
              onCancel={(x) => void cancelTask(x)}
            />
          ))}
        </div>
      )}
      {pendingDelete ? (
        <ConfirmDialog
          title="删除该生成任务？"
          description="删除后任务与其产出的资产将一并移除，且不可恢复。"
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => {
            const t = pendingDelete;
            setPendingDelete(null);
            void removeTask(t);
          }}
        />
      ) : null}
    </section>
  );
}
