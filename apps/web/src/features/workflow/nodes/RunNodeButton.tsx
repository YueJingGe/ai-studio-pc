import { Sparkles } from "lucide-react";
import clsx from "clsx";

/**
 * 节点运行按钮：✳ 单价 ×数量 ↑（价格仅展示，不参与扣费）。
 * 缺必需输入 / 提示词为空时整体置灰且不显示数量，只留箭头。
 */
export function RunNodeButton({
  price,
  count,
  running,
  disabled,
  reason,
  onClick,
}: {
  price: number;
  count: number;
  running?: boolean;
  disabled?: boolean;
  /** 置灰原因（同时作为 tooltip） */
  reason?: string | null;
  onClick: () => void;
}) {
  const blocked = Boolean(disabled) || Boolean(running);
  return (
    <button
      type="button"
      disabled={blocked}
      title={!running && disabled ? (reason ?? "缺少必需输入，先连接素材") : undefined}
      onClick={onClick}
      className={clsx(
        "flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-white/25",
        running
          ? "cursor-wait bg-[#d97757]/20 text-[#f0b39c]"
          : disabled
            ? "cursor-not-allowed bg-white/5 text-zinc-600"
            : "bg-white/5 text-zinc-200 hover:bg-white/10 hover:text-white",
      )}
    >
      <Sparkles size={12} className={disabled ? "text-zinc-600" : "text-[#d97757]"} />
      {running ? "运行中" : disabled ? null : price > 0 ? `${price} ×${count}` : `×${count}`}
      <span aria-hidden="true">↑</span>
    </button>
  );
}
