import { Frame, ImagePlus, Images, Upload, Video } from "lucide-react";
import { useWorkflowStore } from "../store/workflowStore";
import type { NodeInput } from "./useNodeInputs";

export interface SlotEntry {
  kind: NodeInput["mediaKind"];
  label: string;
  icon: typeof Upload;
  /** 有此字段表示打开资产库挑选，而不是本地文件选择；值为可选资产类型 */
  assetKinds?: NodeInput["mediaKind"][];
  /** true = 选中后直接作为当前块的产物；缺省 = 作为参考输入接线 */
  asOutput?: boolean;
}

/**
 * 生成块底部的素材入口：图片块三项、视频块三项（对齐参考站），
 * 其中「X上传」「从资产选择」直接作为当前块产物，中间一项接参考输入。
 */
export const SLOT_ENTRIES: Record<"image" | "video", SlotEntry[]> = {
  image: [
    { kind: "image", label: "图片上传", icon: ImagePlus, asOutput: true },
    { kind: "image", label: "参考图生图", icon: Frame },
    { kind: "image", label: "从资产选择", icon: Images, assetKinds: ["image"], asOutput: true },
  ],
  video: [
    { kind: "video", label: "视频上传", icon: Upload, asOutput: true },
    { kind: "image", label: "图生视频", icon: Video },
    { kind: "video", label: "从资产选择", icon: Images, assetKinds: ["video"], asOutput: true },
  ],
};

/** 卡片底部常显的素材入口：灰字，hover 只提亮 + 底色，不加下划线 */
export function InputSlots({
  blockKind,
  disabled,
  readOnly,
  onAdd,
  onPickAsset,
}: {
  blockKind: "image" | "video";
  disabled?: boolean;
  /** 已发布只读：不提供上传/接参考/资产选择入口 */
  readOnly?: boolean;
  /** asOutput=true 时作为当前块产物，否则新建素材节点接线 */
  onAdd: (kind: NodeInput["mediaKind"], asOutput: boolean) => void;
  onPickAsset?: (kinds: NodeInput["mediaKind"][], asOutput: boolean) => void;
}) {
  if (readOnly) return null;
  return (
    <div className="flex flex-col items-start gap-0.5 px-2.5 pb-3">
      {SLOT_ENTRIES[blockKind].map(({ kind, label, icon: Icon, assetKinds, asOutput }) => (
        <button
          key={label}
          type="button"
          disabled={disabled}
          onClick={() =>
            assetKinds
              ? onPickAsset?.(assetKinds, Boolean(asOutput))
              : onAdd(kind, Boolean(asOutput))
          }
          className="nodrag flex items-center gap-2 rounded-md px-1.5 py-1 text-[13px] text-zinc-400 transition-colors hover:bg-white/5 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Icon size={14} className="shrink-0" />
          {label}
        </button>
      ))}
    </div>
  );
}

/** 已连接的上游素材缩略图（点击断开该输入；只读时仅展示） */
export function InputThumbs({ inputs, readOnly }: { inputs: NodeInput[]; readOnly?: boolean }) {
  const removeEdge = useWorkflowStore((s) => s.removeEdge);
  if (inputs.length === 0) return null;
  return (
    <div className="flex items-center gap-1">
      {inputs.map((input) => {
        const media =
          input.mediaKind === "video" ? (
            <video src={input.url} muted playsInline className="h-full w-full object-cover" />
          ) : (
            <img
              src={input.url}
              alt={input.label}
              draggable={false}
              className="h-full w-full object-cover"
            />
          );
        const box = "h-7 w-7 overflow-hidden rounded-md border border-[#2a2b2f] bg-black/40";
        return readOnly ? (
          <div key={input.edgeId} title={input.label} className={box}>
            {media}
          </div>
        ) : (
          <button
            key={input.edgeId}
            type="button"
            title={`${input.label}（点击断开）`}
            onClick={() => removeEdge(input.edgeId)}
            className={`nodrag ${box} transition-colors hover:border-[#d97757]/70`}
          >
            {media}
          </button>
        );
      })}
    </div>
  );
}
