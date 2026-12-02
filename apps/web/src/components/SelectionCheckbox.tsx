import clsx from "clsx";
import { Check } from "lucide-react";

/** 卡片左上角选择框与右上角删除按钮共用的尺寸，保证两者宽高一致 */
export const CARD_CORNER_ACTION =
  "absolute top-2 z-10 grid h-5 w-5 place-items-center rounded-md border";

/**
 * 卡片左上角的批量选择框。
 * 只在批量操作模式渲染，是否出现完全由「批量操作」按钮控制，hover 不显形。
 * 作为卡片按钮的兄弟节点绝对定位，避免 button 嵌套 button。
 */
export function SelectionCheckbox({
  checked,
  label,
  onToggle,
}: {
  checked: boolean;
  /** 无障碍名称，例如「选择资产 xxx」 */
  label: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={checked}
      onClick={onToggle}
      className={clsx(
        CARD_CORNER_ACTION,
        "left-2 transition-colors",
        checked
          ? "border-white bg-white text-black"
          : "border-white/70 bg-black/30 text-transparent hover:border-white",
      )}
    >
      <Check size={12} strokeWidth={3} />
    </button>
  );
}
