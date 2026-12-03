import type { NodeProps } from "@xyflow/react";
import { Film, Image as ImageIcon } from "lucide-react";
import type { UploadBlockData } from "@ai-studio/contracts";
import { useWorkflowReadOnly, type BlockNode } from "../store/workflowStore";
import { useWorkflowActions } from "../context";
import { BlockActions } from "./BlockActions";
import { BlockShell } from "./BlockShell";
import { VideoSurface } from "./VideoControls";

/** 本地上传块：展示原始比例的图片或带控件的视频，不参与生成 */
export function UploadBlock({ id, data, selected }: NodeProps<BlockNode>) {
  const block = data as UploadBlockData;
  const { replaceUpload } = useWorkflowActions();
  // 已发布只读：素材只能查看与下载，不能替换
  const readOnly = useWorkflowReadOnly();
  const isVideo = block.mediaKind === "video";
  return (
    <BlockShell
      selected={Boolean(selected)}
      width={260}
      title={
        <>
          {isVideo ? (
            <Film size={13} className="text-violet-400" />
          ) : (
            <ImageIcon size={13} className="text-orange-400" />
          )}
          <span className="truncate">{block.label ?? (isVideo ? "视频素材" : "图片素材")}</span>
        </>
      }
      actions={
        <BlockActions
          downloadUrl={block.url}
          {...(readOnly ? {} : { onReplace: () => replaceUpload(id, block.mediaKind) })}
        />
      }
    >
      {isVideo ? (
        <VideoSurface src={block.url} label="素材视频" className="h-[150px] w-full" />
      ) : (
        <img
          src={block.url}
          alt={block.label ?? "素材图片"}
          draggable={false}
          className="max-h-[220px] w-full bg-black/40 object-contain"
        />
      )}
    </BlockShell>
  );
}
