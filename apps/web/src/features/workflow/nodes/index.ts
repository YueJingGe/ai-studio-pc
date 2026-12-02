import type { NodeTypes } from "@xyflow/react";
import { ImageBlock } from "./ImageBlock";
import { TextBlock } from "./TextBlock";
import { UploadBlock } from "./UploadBlock";
import { VideoBlock } from "./VideoBlock";

/** React Flow 的 node.type 与 data.kind 同名：文字/图片/视频/素材 */
export const nodeTypes = {
  text: TextBlock,
  image: ImageBlock,
  video: VideoBlock,
  upload: UploadBlock,
} as unknown as NodeTypes;
