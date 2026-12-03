import { Loader2 } from "lucide-react";
import clsx from "clsx";

/**
 * 节点运行按钮：提示词右下角的方形「发送」键，只显示箭头。
 * 价格与数量在左侧分开展示（✦ 总价 + 数量步进器），按钮内不再重复。
 * 缺必需输入 / 提示词为空时整体置灰，title 给出原因。
 */
export function RunNodeButton({
  running,
  disabled,
  reason,
  onClick,
}: {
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
      aria-label={running ? "运行中" : "运行"}
      title={!running && disabled ? (reason ?? "缺少必需输入，先连接素材") : undefined}
      onClick={onClick}
      className={clsx(
        "grid h-7 w-7 shrink-0 place-items-center rounded-[10px] text-[13px] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-white/25",
        running
          ? "cursor-wait bg-[#d97757]/20 text-[#f0b39c]"
          : disabled
            ? "cursor-not-allowed bg-white/5 text-zinc-600"
            : "bg-white/5 text-zinc-200 hover:bg-white/10 hover:text-white",
      )}
    >
      {running ? <Loader2 size={13} className="animate-spin" /> : <span aria-hidden="true">↑</span>}
    </button>
  );
}
