import { ChevronDown, Download } from "lucide-react";
import clsx from "clsx";
import type { ImageBlockParams, ModelInfo, VideoBlockParams } from "@ai-studio/contracts";
import { Menu } from "../../../components/Menu";

type BlockParams = ImageBlockParams | VideoBlockParams;

/** 参数条里的可点击碎片：白字 + hover 提亮，与截图一致的 13px 紧凑排布 */
function Chip({
  children,
  active,
  onClick,
  title,
}: {
  children: React.ReactNode;
  active?: boolean;
  onClick?: () => void;
  title?: string;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={clsx(
        "flex shrink-0 items-center gap-0.5 rounded-md px-1.5 py-1 text-[12px] transition-colors",
        active ? "text-white" : "text-zinc-300 hover:bg-white/10 hover:text-white",
      )}
    >
      {children}
    </button>
  );
}

/** Menu 的 trigger 本身就是一个 button：内部只能用 span，否则产生嵌套 button */
function ChipLabel({ children }: { children: React.ReactNode }) {
  return (
    <span className="flex shrink-0 items-center gap-0.5 rounded-md px-1.5 py-1 text-[12px] text-zinc-300 hover:bg-white/10 hover:text-white">
      {children}
    </span>
  );
}

export interface ParamBarProps {
  kind: "image" | "video";
  modelKey: string;
  params: BlockParams;
  models: ModelInfo[];
  disabled?: boolean;
  downloadUrl?: string | null;
  onChangeModel: (modelKey: string) => void;
  onChangeParams: (patch: Partial<VideoBlockParams>) => void;
}

/**
 * 生成块参数条：按模型注册表能力渲染（模型 / 分辨率 / 比例 / 时长 / 音频 / 下载）。
 * 模型不在当前通道列表里（如 mockOnly 模型）时退化为只读展示 modelKey，避免 UI 崩。
 */
export function ParamBar({
  kind,
  modelKey,
  params,
  models,
  disabled,
  downloadUrl,
  onChangeModel,
  onChangeParams,
}: ParamBarProps) {
  const candidates = models.filter((m) => m.type === kind);
  const model = candidates.find((m) => m.modelKey === modelKey);
  const size = params.size;
  const ratio = params.ratio;
  const sizes = model?.params.sizes ?? [size];
  const ratios = model?.params.ratios ?? [ratio];
  const durations = kind === "video" ? (model?.params.durations ?? []) : [];
  const supportsAudio = kind === "video" ? (model?.params.supportsAudio ?? false) : false;
  const duration = kind === "video" ? ((params as VideoBlockParams).duration ?? 5) : 0;

  return (
    <div
      className={clsx(
        // 不折行：宽度随内容撑开（可超出卡片），避免模型名/「自适应」被挤成竖排
        "flex h-10 w-max items-center gap-0.5 whitespace-nowrap rounded-[14px] border border-[#2a2b2f] bg-[#221f1e] px-2 shadow-lg",
        disabled && "pointer-events-none opacity-60",
      )}
    >
      <Menu
        width={200}
        value={modelKey}
        items={candidates.map((m) => ({ key: m.modelKey, label: m.name }))}
        onSelect={onChangeModel}
        trigger={() => (
          <span className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-1 text-[13px] font-medium text-white hover:bg-white/10">
            {model?.name ?? modelKey}
            <ChevronDown size={13} className="shrink-0 text-zinc-400" />
          </span>
        )}
      />

      <span className="mx-0.5 h-4 w-px shrink-0 bg-[#3a3b3f]" />

      {sizes.length > 1 ? (
        <Menu
          value={size}
          items={sizes.map((s) => ({ key: s, label: s }))}
          onSelect={(key) => onChangeParams({ size: key })}
          trigger={() => (
            <ChipLabel>
              {size}
              <ChevronDown size={12} className="text-zinc-500" />
            </ChipLabel>
          )}
        />
      ) : (
        <span className="shrink-0 whitespace-nowrap px-1.5 text-[12px] text-zinc-300">{size}</span>
      )}

      {ratios.length > 1 ? (
        <Menu
          value={ratio}
          items={ratios.map((r) => ({ key: r, label: r }))}
          onSelect={(key) => onChangeParams({ ratio: key })}
          trigger={() => (
            <ChipLabel>
              {ratio}
              <ChevronDown size={12} className="text-zinc-500" />
            </ChipLabel>
          )}
        />
      ) : (
        <span className="shrink-0 whitespace-nowrap px-1.5 text-[12px] text-zinc-400">{ratio}</span>
      )}

      {durations.length > 1 ? (
        <Menu
          value={String(duration)}
          items={durations.map((d) => ({ key: String(d), label: `${d}s` }))}
          onSelect={(key) => onChangeParams({ duration: Number(key) })}
          trigger={() => (
            <ChipLabel>
              {duration}s
              <ChevronDown size={12} className="text-zinc-500" />
            </ChipLabel>
          )}
        />
      ) : durations.length === 1 ? (
        <span className="shrink-0 whitespace-nowrap px-1.5 text-[12px] text-zinc-400">
          {durations[0]}s
        </span>
      ) : null}

      {supportsAudio ? (
        <Chip
          title="输出音频"
          active={Boolean((params as VideoBlockParams).audio)}
          onClick={() => onChangeParams({ audio: !Boolean((params as VideoBlockParams).audio) })}
        >
          <span className="flex items-center gap-1">
            <span
              className={clsx(
                "grid h-3.5 w-3.5 place-items-center rounded-full border text-[8px]",
                (params as VideoBlockParams).audio
                  ? "border-[#d97757] bg-[#d97757] text-black"
                  : "border-zinc-500 text-transparent",
              )}
            >
              ♪
            </span>
            音频
          </span>
        </Chip>
      ) : null}

      <span className="flex-1" />

      {/* 下载固定在参数条右端：无产物时置灰占位，避免图标忽隐忽现 */}
      {downloadUrl ? (
        <a
          href={downloadUrl}
          download
          title="下载产物"
          className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-zinc-400 hover:bg-white/10 hover:text-white"
        >
          <Download size={14} />
        </a>
      ) : (
        <span
          aria-disabled="true"
          title="暂无产物可下载"
          className="grid h-7 w-7 shrink-0 cursor-not-allowed place-items-center rounded-md text-zinc-600"
        >
          <Download size={14} />
        </span>
      )}
    </div>
  );
}
