import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import clsx from "clsx";
import type { TaskStatus, WorkflowNodeRunStatus, WorkflowNodeTaskView } from "@ai-studio/contracts";
import { ImageLightbox } from "../../../components/ImageLightbox";

/** 图片块产物位：多张时是一组槽位，单张时只有一张 */
export interface ImageSlot {
  key: string;
  status: TaskStatus;
  url: string | null;
  error: string | null;
}

const ACTIVE_TASK_STATUSES: TaskStatus[] = ["pending", "running"];

export function isActiveTaskStatus(status: TaskStatus): boolean {
  return ACTIVE_TASK_STATUSES.includes(status);
}

export function taskStatusLabel(status: TaskStatus): string {
  switch (status) {
    case "pending":
      return "排队中";
    case "running":
      return "生成中";
    case "succeeded":
      return "已完成";
    case "failed":
      return "生成失败";
    case "canceled":
      return "已取消";
  }
}

/**
 * 逐张槽位：
 * 1. 手工产物（图片上传/从资产选择）一律视为已完成；
 * 2. 多图按任务拆分后优先用任务级状态（每张一个任务）；
 * 3. 旧运行记录没有任务状态时回退到聚合产物；
 * 4. 刚开始运行、任务列表尚未回传时按数量铺占位。
 */
export function imageSlotsOf({
  outputs,
  tasks,
  count,
  status,
  manual,
}: {
  outputs: string[];
  tasks: WorkflowNodeTaskView[];
  count: number;
  status: WorkflowNodeRunStatus | null;
  manual: boolean;
}): ImageSlot[] {
  if (manual) {
    return outputs.map((url) => ({ key: url, status: "succeeded", url, error: null }));
  }
  if (tasks.length > 0) {
    return tasks.map((task) => ({
      key: task.taskId,
      status: task.status,
      url: task.outputs[0] ?? null,
      error: task.error,
    }));
  }
  if (outputs.length > 0) {
    return outputs.map((url, index) => ({
      key: `out-${index}-${url}`,
      status: "succeeded",
      url,
      error: null,
    }));
  }
  if (status === "running") {
    return Array.from({ length: Math.max(1, count) }, (_, index) => ({
      key: `slot-${index}`,
      status: "running",
      url: null,
      error: null,
    }));
  }
  return [];
}

/**
 * 图片块产物展示：主图 + 底部缩略图翻页（‹ 缩略图 ›），逐张显示真实任务状态。
 * 生成中完成一张就能看到一张；主图可点击全屏放大。
 */
export function ImageOutputs({
  status,
  count,
  outputs,
  tasks,
  manual,
}: {
  status: WorkflowNodeRunStatus | null;
  count: number;
  outputs: string[];
  tasks: WorkflowNodeTaskView[];
  manual: boolean;
}) {
  const slots = useMemo(
    () => imageSlotsOf({ outputs, tasks, count, status, manual }),
    [outputs, tasks, count, status, manual],
  );
  const [active, setActive] = useState(0);
  const [preview, setPreview] = useState<string | null>(null);

  // 当前槽位还没出图、但已有别的槽位完成时，自动切到最近完成的一张。
  // 只在「槽位状态/产物变化」时抢一次焦点，用户手动翻页后不再被拉回。
  const latestSucceeded = slots.reduce((acc, slot, index) => (slot.url ? index : acc), -1);
  const slotsKey = useMemo(
    () => slots.map((slot) => `${slot.key}|${slot.url ?? ""}`).join(","),
    [slots],
  );
  const autoKey = useRef<string | null>(null);
  useEffect(() => {
    if (slots.length === 0) {
      setActive(0);
      autoKey.current = null;
      return;
    }
    if (active >= slots.length) {
      setActive(0);
      return;
    }
    if (autoKey.current === slotsKey) return;
    autoKey.current = slotsKey;
    if (!slots[active]?.url && latestSucceeded >= 0) setActive(latestSucceeded);
  }, [slotsKey, slots, active, latestSucceeded]);

  if (slots.length === 0) {
    if (status !== "failed") return null;
    return (
      <div className="px-3 pb-3">
        <div className="grid aspect-square place-items-center rounded-xl border border-dashed border-red-500/30 text-[12px] text-red-300/80">
          生成失败
        </div>
      </div>
    );
  }

  const index = Math.min(active, slots.length - 1);
  const current = slots[index] as ImageSlot;
  const showPager = slots.length > 1;

  return (
    <div className="px-3 pb-2">
      {current.url ? (
        <button
          type="button"
          onClick={() => setPreview(current.url)}
          aria-label={`放大查看第 ${index + 1} 张生成结果`}
          className="nodrag block w-full cursor-zoom-in"
        >
          <img
            src={current.url}
            alt={showPager ? `生成结果 ${index + 1}` : "生成结果"}
            draggable={false}
            className="max-h-[320px] w-full rounded-xl bg-black/40 object-contain"
          />
        </button>
      ) : (
        <div
          aria-label={`${taskStatusLabel(current.status)}：第 ${index + 1} 张`}
          className={clsx(
            "relative grid aspect-square w-full place-items-center overflow-hidden rounded-xl bg-[#242428]",
            current.status === "failed" && "border border-red-500/30",
          )}
        >
          <div className="flex flex-col items-center gap-2 text-zinc-400">
            {isActiveTaskStatus(current.status) ? (
              <Loader2 size={18} className="animate-spin" />
            ) : null}
            <span className="text-[12px]">
              {taskStatusLabel(current.status)}
              {showPager ? ` · 第 ${index + 1}/${slots.length} 张` : ""}
            </span>
          </div>
          {isActiveTaskStatus(current.status) ? (
            <div className="absolute inset-x-0 bottom-0 h-0.5 overflow-hidden bg-white/10">
              <div className="wf-progress-indeterminate h-full w-1/3 bg-[#d97757]" />
            </div>
          ) : null}
        </div>
      )}

      {showPager ? (
        <div className="nodrag mt-1.5 flex items-center justify-center gap-1">
          <button
            type="button"
            aria-label="上一张结果"
            disabled={index === 0}
            onClick={() => setActive(index - 1)}
            className="grid h-7 w-6 place-items-center rounded-md text-zinc-400 transition-colors hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:text-zinc-700 disabled:hover:bg-transparent"
          >
            <ChevronLeft size={14} />
          </button>
          <div className="flex items-center gap-1.5" role="group" aria-label="生成结果列表">
            {slots.map((slot, slotIndex) => (
              <button
                key={slot.key}
                type="button"
                onClick={() => setActive(slotIndex)}
                aria-pressed={slotIndex === index}
                aria-label={
                  slot.url
                    ? `查看第 ${slotIndex + 1} 张结果`
                    : `第 ${slotIndex + 1} 张（${taskStatusLabel(slot.status)}）`
                }
                className={clsx(
                  "h-9 w-9 overflow-hidden rounded-md border transition-colors",
                  slotIndex === index
                    ? "border-[#d97757]"
                    : "border-[#2a2b2f] hover:border-[#3a3b3f]",
                )}
              >
                {slot.url ? (
                  <img
                    src={slot.url}
                    alt={`结果缩略图 ${slotIndex + 1}`}
                    draggable={false}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span className="grid h-full w-full place-items-center bg-white/5 text-[11px] text-zinc-400">
                    {isActiveTaskStatus(slot.status) ? (
                      <Loader2 size={12} className="animate-spin" />
                    ) : (
                      slotIndex + 1
                    )}
                  </span>
                )}
              </button>
            ))}
          </div>
          <button
            type="button"
            aria-label="下一张结果"
            disabled={index === slots.length - 1}
            onClick={() => setActive(index + 1)}
            className="grid h-7 w-6 place-items-center rounded-md text-zinc-400 transition-colors hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:text-zinc-700 disabled:hover:bg-transparent"
          >
            <ChevronRight size={14} />
          </button>
        </div>
      ) : null}

      {preview ? (
        <ImageLightbox
          src={preview}
          alt={`生成结果 ${index + 1}`}
          title={`生成结果 ${index + 1} / ${slots.length}`}
          onClose={() => setPreview(null)}
        />
      ) : null}
    </div>
  );
}
