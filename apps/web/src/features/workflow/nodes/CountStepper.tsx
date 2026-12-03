import { Minus, Plus } from "lucide-react";

/**
 * 生成数量步进器：提示词右下角、价格与发送按钮之间。
 * 上限取模型 maxCount（当前视频模型也是 1），到了边界就禁用对应按钮。
 * 多张会拆成多个任务执行。
 */
export function CountStepper({
  value,
  max,
  disabled,
  onChange,
}: {
  value: number;
  max: number;
  disabled?: boolean;
  onChange: (next: number) => void;
}) {
  const limit = Math.max(1, max);
  const clamp = (n: number) => Math.min(limit, Math.max(1, n));
  return (
    <div
      role="group"
      aria-label="生成数量"
      className="nodrag flex shrink-0 items-center rounded-full bg-white/5 text-[12px] text-zinc-300"
    >
      <button
        type="button"
        aria-label="减少生成数量"
        disabled={disabled || value <= 1}
        onClick={() => onChange(clamp(value - 1))}
        className="grid h-7 w-6 place-items-center rounded-l-full transition-colors hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:text-zinc-600 disabled:hover:bg-transparent"
      >
        <Minus size={12} />
      </button>
      <span className="w-5 text-center tabular-nums" aria-live="polite">
        {value}
      </span>
      <button
        type="button"
        aria-label="增加生成数量"
        disabled={disabled || value >= limit}
        onClick={() => onChange(clamp(value + 1))}
        className="grid h-7 w-6 place-items-center rounded-r-full transition-colors hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:text-zinc-600 disabled:hover:bg-transparent"
      >
        <Plus size={12} />
      </button>
    </div>
  );
}
