import { Sparkles } from "lucide-react";
import type { NodeInput } from "./useNodeInputs";
import { CountStepper } from "./CountStepper";
import { InputThumbs } from "./InputSlots";
import { RunNodeButton } from "./RunNodeButton";

/**
 * 生成块输入框的底部行：左侧已连素材缩略图，右侧「✦ 总价 · 数量步进器 · 发送按钮」。
 * 三者分开展示（对齐参考站）：价格只读、数量可调、按钮只负责提交。
 * 图片块 / 视频块共用，保证两块的间距、置灰与 tooltip 行为一致。
 */
export function PromptFooter({
  inputs,
  price,
  count,
  countMax,
  running,
  disabled,
  reason,
  readOnly,
  onChangeCount,
  onRun,
}: {
  inputs: NodeInput[];
  price: number;
  count: number;
  /** 模型允许的单次数量上限；≤1 时不渲染步进器 */
  countMax?: number;
  running?: boolean;
  disabled?: boolean;
  reason?: string | null;
  /** 已发布只读：隐藏数量步进器与运行按钮，保留价格与已连素材 */
  readOnly?: boolean;
  onChangeCount?: (next: number) => void;
  onRun: () => void;
}) {
  // 数量按提交后的实际产出计：多张/多条会拆成 count 个任务，每个任务各扣一份额度
  const units = Math.max(1, count);
  const total = price * units;
  return (
    <div className="flex items-center justify-between gap-2 px-2 pt-0.5 pb-2">
      {/* 左侧占位，保证没有已连素材时运行按钮也靠右（对齐参考站） */}
      <div className="flex min-h-7 flex-1 items-center">
        <InputThumbs inputs={inputs} readOnly={readOnly} />
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {/* 总价：单价 × 数量，与「按张/按条扣额度」的真实口径一致；免费模型（price 0）不占位 */}
        {price > 0 ? (
          <span
            title={`单价 ${price} / 次 × ${units} = ${total}`}
            className="flex items-center gap-1 pr-0.5 text-[12px] text-zinc-400 tabular-nums"
          >
            <Sparkles size={12} className="text-[#d97757]" />
            {total}
          </span>
        ) : null}
        {!readOnly && onChangeCount ? (
          <CountStepper
            value={count}
            max={countMax ?? 1}
            // 运行中不允许改数量：本次拆分已按提交时的数量固定
            disabled={running}
            onChange={onChangeCount}
          />
        ) : null}
        {readOnly ? null : (
          <RunNodeButton running={running} disabled={disabled} reason={reason} onClick={onRun} />
        )}
      </div>
    </div>
  );
}
