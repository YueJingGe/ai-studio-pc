import clsx from "clsx";
import type { ModelInfo, ModelQuota } from "@ai-studio/contracts";

/**
 * 模型下拉的公共展示碎片：AI 生成页（大号）与工作流参数条（compact 紧凑号）共用，
 * 保证两处的模型名、标签、描述、免费额度口径完全一致，只有字号/瓦片尺寸按场景缩小。
 */
export const MODEL_TILE_GRADIENTS = [
  "from-indigo-500 to-purple-500",
  "from-sky-500 to-indigo-500",
  "from-fuchsia-500 to-pink-500",
  "from-emerald-500 to-teal-500",
];

/** 视频模型额度单位为秒，图片模型按次计（无单位） */
export function quotaUnit(type: ModelInfo["type"]): string | undefined {
  return type === "video" ? "秒" : undefined;
}

/** 模型首字母瓦片：按列表序号轮换渐变，同一下拉内不重复 */
export function ModelTile({
  name,
  index,
  compact = false,
}: {
  name: string;
  index: number;
  compact?: boolean;
}) {
  return (
    <span
      className={clsx(
        "grid shrink-0 place-items-center bg-gradient-to-br font-bold text-white",
        MODEL_TILE_GRADIENTS[index % MODEL_TILE_GRADIENTS.length],
        compact ? "h-7 w-7 rounded-md text-[10px]" : "h-9 w-9 rounded-lg text-xs",
      )}
    >
      {name.slice(0, 1)}
    </span>
  );
}

/** 免费额度徽标：口径对齐百炼控制台“剩 X / 共 Y + 到期时间” */
export function QuotaBadge({
  quota,
  unit,
  compact = false,
  className,
}: {
  quota?: ModelQuota;
  unit?: string;
  compact?: boolean;
  className?: string;
}) {
  const size = compact ? "text-[9px]" : "text-[10px]";
  if (!quota) return null;
  if (quota.total <= 0) {
    return <span className={clsx("shrink-0 text-zinc-600", size, className)}>无免费额度</span>;
  }
  const exhausted = quota.remaining <= 0;
  const suffix = unit ? ` ${unit}` : "";
  return (
    <span
      className={clsx(
        "shrink-0 tabular-nums",
        exhausted ? "text-red-400" : "text-zinc-500",
        size,
        className,
      )}
    >
      {`剩 ${quota.remaining} / 共 ${quota.total}${suffix}`}
      {quota.expireAt ? ` · ${quota.expireAt} 到期` : ""}
    </span>
  );
}

/** 模型三行信息：名称 + 标签 / 描述 / 免费额度 */
export function ModelOptionInfo({
  model,
  compact = false,
  className,
}: {
  model: ModelInfo;
  compact?: boolean;
  className?: string;
}) {
  return (
    <span className={clsx("min-w-0 flex-1", className)}>
      <span
        className={clsx(
          "flex items-center gap-2 text-zinc-100",
          compact ? "text-[12px] leading-4" : "text-sm",
        )}
      >
        <span className="truncate" title={model.name}>
          {model.name}
        </span>
        {model.tag ? (
          <em
            className={clsx(
              "shrink-0 rounded bg-sky-500/20 text-sky-300 not-italic",
              compact ? "px-1 py-px text-[9px]" : "px-1.5 py-0.5 text-[10px]",
            )}
          >
            {model.tag}
          </em>
        ) : null}
      </span>
      <span
        className={clsx(
          "mt-0.5 block truncate text-left text-zinc-500",
          compact ? "text-[10px] leading-3.5" : "text-xs",
        )}
        title={model.desc}
      >
        {model.desc}
      </span>
      <QuotaBadge
        quota={model.quota}
        unit={quotaUnit(model.type)}
        compact={compact}
        className="mt-0.5 block"
      />
    </span>
  );
}
