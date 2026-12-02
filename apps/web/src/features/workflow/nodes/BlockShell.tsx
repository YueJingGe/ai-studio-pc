import clsx from "clsx";
import { Handle, Position } from "@xyflow/react";
import { Plus } from "lucide-react";
import type { ReactNode } from "react";
import type { WorkflowNodeRunStatus } from "@ai-studio/contracts";

const STATUS_DOT: Record<WorkflowNodeRunStatus, string> = {
  pending: "bg-zinc-600",
  running: "bg-[#d97757] animate-pulse",
  succeeded: "bg-emerald-400",
  failed: "bg-red-500",
  skipped: "bg-zinc-600",
  canceled: "bg-zinc-500",
};

export const STATUS_LABEL: Record<WorkflowNodeRunStatus, string> = {
  pending: "等待运行",
  running: "运行中",
  succeeded: "已完成",
  failed: "运行失败",
  skipped: "已跳过",
  canceled: "已取消",
};

export interface BlockShellProps {
  selected: boolean;
  width: number;
  /** 节点卡标题行（图标 + 名称 + 可选元信息） */
  title?: ReactNode;
  /** 运行态：驱动边框与标题行状态点 */
  status?: WorkflowNodeRunStatus | null;
  /** 节点错误文案（失败红框下方） */
  error?: string | null;
  /** 参数条：浮在卡片上方 12px */
  paramBar?: ReactNode;
  /** hover 才出现的「替换 / 下载」胶囊 */
  actions?: ReactNode;
  /** 选中描边色（按块类型区分：文本青、图片橙、视频/素材紫） */
  accent?: string;
  /** 是否渲染左侧输入连接点（文本/素材块作为纯源节点不需要） */
  showInput?: boolean;
  showOutput?: boolean;
  children: ReactNode;
}

/** 选中描边默认色（素材块与视频块同色） */
const DEFAULT_ACCENT = "#7c6bf5";

/**
 * 四种块的通用外壳：卡片边框、选中描边（按块类型着色）、hover 操作条、左右连接点。
 * 参数条与操作条都用绝对定位浮在卡片外，不参与节点尺寸（避免连线吸附抖动）。
 */
export function BlockShell({
  selected,
  width,
  title,
  status,
  error,
  paramBar,
  actions,
  accent,
  showInput = false,
  showOutput = true,
  children,
}: BlockShellProps) {
  const failed = status === "failed";
  const accentColor = accent ?? DEFAULT_ACCENT;
  return (
    <div className="group relative" style={{ width }}>
      {paramBar ? (
        // 有 hover 胶囊时参数条上移一层，两者不重叠（胶囊占 36px）
        <div className={clsx("absolute left-0 z-20 w-max", actions ? "-top-[80px]" : "-top-12")}>
          {paramBar}
        </div>
      ) : null}
      {actions ? (
        <div className="absolute -top-9 right-0 z-30 opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100">
          {actions}
        </div>
      ) : null}

      {showInput ? (
        <Handle type="target" position={Position.Left} className="wf-handle wf-handle-left" />
      ) : null}

      <div
        className={clsx(
          "overflow-hidden rounded-2xl border-[1.5px] bg-[#1b1b1d] transition-colors",
          selected
            ? "border-transparent"
            : failed
              ? "border-red-500/70"
              : "border-[#2a2b2f] group-hover:border-[#3a3b3f]",
          !selected && status === "running" && "border-[#d97757]/60",
        )}
        style={selected ? { borderColor: accentColor } : undefined}
      >
        {title ? (
          <div className="flex items-center gap-1.5 px-3 pt-2 pb-1 text-[13px] text-zinc-300">
            {status ? (
              <span className={clsx("h-1.5 w-1.5 shrink-0 rounded-full", STATUS_DOT[status])} />
            ) : null}
            {title}
          </div>
        ) : null}
        {children}
      </div>

      {error ? <p className="mt-1.5 w-full text-[11px] leading-4 text-red-400">{error}</p> : null}

      {showOutput ? (
        <Handle
          type="source"
          position={Position.Right}
          className="wf-handle wf-handle-right flex items-center justify-center text-black"
        >
          <Plus size={10} strokeWidth={3} className="pointer-events-none" />
        </Handle>
      ) : null}
    </div>
  );
}
