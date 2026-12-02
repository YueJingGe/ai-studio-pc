import { Frame, ImagePlus, Upload, Video } from "lucide-react";
import { useWorkflowStore } from "../store/workflowStore";
import type { NodeInput } from "./useNodeInputs";

export interface SlotEntry {
  kind: NodeInput["mediaKind"];
  label: string;
  icon: typeof Upload;
}

/**
 * 生成块底部的素材入口：图片块两项、视频块两项（对齐参考站，不再按模型推导）。
 * 「图片上传 / 参考图生图」都是图片素材，「视频上传」为视频、「图生视频」为图片。
 */
export const SLOT_ENTRIES: Record<"image" | "video", SlotEntry[]> = {
  image: [
    { kind: "image", label: "图片上传", icon: ImagePlus },
    { kind: "image", label: "参考图生图", icon: Frame },
  ],
  video: [
    { kind: "video", label: "视频上传", icon: Upload },
    { kind: "image", label: "图生视频", icon: Video },
  ],
};

/** 卡片底部常显的素材入口：灰字，hover 只提亮 + 底色，不加下划线 */
export function InputSlots({
  blockKind,
  disabled,
  onAdd,
}: {
  blockKind: "image" | "video";
  disabled?: boolean;
  onAdd: (kind: NodeInput["mediaKind"]) => void;
}) {
  return (
    <div className="flex flex-col items-start gap-0.5 px-2.5 pb-3">
      {SLOT_ENTRIES[blockKind].map(({ kind, label, icon: Icon }) => (
        <button
          key={label}
          type="button"
          disabled={disabled}
          onClick={() => onAdd(kind)}
          className="nodrag flex items-center gap-2 rounded-md px-1.5 py-1 text-[13px] text-zinc-400 transition-colors hover:bg-white/5 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Icon size={14} className="shrink-0" />
          {label}
        </button>
      ))}
    </div>
  );
}

/** 已连接的上游素材缩略图（点击断开该输入） */
export function InputThumbs({ inputs }: { inputs: NodeInput[] }) {
  const removeEdge = useWorkflowStore((s) => s.removeEdge);
  if (inputs.length === 0) return null;
  return (
    <div className="flex items-center gap-1">
      {inputs.map((input) => (
        <button
          key={input.edgeId}
          type="button"
          title={`${input.label}（点击断开）`}
          onClick={() => removeEdge(input.edgeId)}
          className="nodrag h-7 w-7 overflow-hidden rounded-md border border-[#2a2b2f] bg-black/40 transition-colors hover:border-[#d97757]/70"
        >
          {input.mediaKind === "video" ? (
            <video src={input.url} muted playsInline className="h-full w-full object-cover" />
          ) : (
            <img
              src={input.url}
              alt={input.label}
              draggable={false}
              className="h-full w-full object-cover"
            />
          )}
        </button>
      ))}
    </div>
  );
}
