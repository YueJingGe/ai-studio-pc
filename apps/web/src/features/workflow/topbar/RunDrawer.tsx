import { X } from "lucide-react";
import clsx from "clsx";
import type { WorkflowRunStatus, WorkflowRunView } from "@ai-studio/contracts";

const STATUS: Record<WorkflowRunStatus, { label: string; className: string }> = {
  queued: { label: "排队中", className: "text-zinc-400" },
  running: { label: "运行中", className: "text-[#d97757]" },
  succeeded: { label: "已完成", className: "text-emerald-400" },
  failed: { label: "失败", className: "text-red-400" },
  canceled: { label: "已取消", className: "text-zinc-500" },
};

function timeOf(ms: number): string {
  const date = new Date(ms);
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}:${String(date.getSeconds()).padStart(2, "0")}`;
}

function durationOf(run: WorkflowRunView): string {
  const seconds = Math.max(0, Math.round((run.updatedAt - run.createdAt) / 1000));
  return seconds >= 60 ? `${Math.floor(seconds / 60)}m${seconds % 60}s` : `${seconds}s`;
}

/** 运行历史抽屉：最近 20 次 run，点击回放该次产物 */
export function RunDrawer({
  open,
  runs,
  loading,
  onClose,
  onSelectRun,
}: {
  open: boolean;
  runs: WorkflowRunView[];
  loading: boolean;
  onClose: () => void;
  onSelectRun: (run: WorkflowRunView) => void;
}) {
  return (
    <>
      {open ? (
        <div className="fixed inset-0 z-30 bg-black/40" onClick={onClose} aria-hidden="true" />
      ) : null}
      <aside
        aria-label="运行历史"
        aria-hidden={!open}
        className={clsx(
          "fixed top-16 right-0 bottom-0 z-40 w-80 border-l border-[#232326] bg-[#141416] transition-transform duration-200",
          open ? "translate-x-0" : "translate-x-full",
        )}
      >
        <div className="flex items-center justify-between border-b border-[#232326] px-4 py-3">
          <p className="text-[13px] font-medium text-zinc-100">运行历史</p>
          <button
            type="button"
            aria-label="关闭运行历史"
            onClick={onClose}
            className="grid h-7 w-7 place-items-center rounded-md text-zinc-400 hover:bg-white/5 hover:text-white"
          >
            <X size={14} />
          </button>
        </div>

        <div className="h-full overflow-auto px-2 py-2">
          {loading && runs.length === 0 ? (
            <p className="px-2 py-6 text-center text-[12px] text-zinc-500">加载中…</p>
          ) : runs.length === 0 ? (
            <p className="px-2 py-6 text-center text-[12px] text-zinc-500">还没有运行记录</p>
          ) : (
            runs.map((run) => {
              const meta = STATUS[run.status];
              const succeeded = run.nodes.filter((n) => n.status === "succeeded").length;
              return (
                <button
                  key={run.id}
                  type="button"
                  onClick={() => onSelectRun(run)}
                  className="mb-1 w-full rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-white/5"
                >
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="text-zinc-300">{timeOf(run.createdAt)}</span>
                    <span className={meta.className}>{meta.label}</span>
                  </div>
                  <div className="mt-0.5 flex items-center justify-between text-[11px] text-zinc-500">
                    <span>
                      {run.provider === "mock" ? "Mock" : "DashScope"} · {durationOf(run)}
                    </span>
                    <span>
                      {succeeded}/{run.nodes.length} 节点
                    </span>
                  </div>
                  {run.error ? (
                    <p className="mt-1 truncate text-[11px] text-red-400">{run.error}</p>
                  ) : null}
                </button>
              );
            })
          )}
        </div>
      </aside>
    </>
  );
}
