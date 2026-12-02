import type { NodeInput } from "./useNodeInputs";
import { InputThumbs } from "./InputSlots";
import { RunNodeButton } from "./RunNodeButton";

/**
 * 生成块输入框的底部行：左侧已连素材缩略图，右侧运行按钮。
 * 图片块 / 视频块共用，保证两块的间距、置灰与 tooltip 行为一致。
 */
export function PromptFooter({
  inputs,
  price,
  count,
  running,
  disabled,
  reason,
  onRun,
}: {
  inputs: NodeInput[];
  price: number;
  count: number;
  running?: boolean;
  disabled?: boolean;
  reason?: string | null;
  onRun: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2 px-2 pt-0.5 pb-2">
      {/* 左侧占位，保证没有已连素材时运行按钮也靠右（对齐参考站） */}
      <div className="flex min-h-7 flex-1 items-center">
        <InputThumbs inputs={inputs} />
      </div>
      <RunNodeButton
        price={price}
        count={count}
        running={running}
        disabled={disabled}
        reason={reason}
        onClick={onRun}
      />
    </div>
  );
}
