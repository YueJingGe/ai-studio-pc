import { createContext, useContext } from "react";

export interface PickedFile {
  url: string;
  mediaKind: "image" | "video";
}

export interface WorkflowActionsValue {
  /** 运行某节点及其上游子图 */
  runNode: (nodeId: string) => void;
  /** 选择并上传文件；auto 按文件类型判定图片/视频；取消返回 null */
  pickFile: (kind: "image" | "video" | "auto") => Promise<PickedFile | null>;
  /** 上传素材后新建素材节点并连到目标节点；auto 表示图片/视频都可选 */
  addUploadAndConnect: (targetNodeId: string, kind: "image" | "video" | "auto") => void;
  /** 从资产库选择素材：按 kinds 过滤资产，选中后新建素材节点并连到目标节点 */
  pickAsset: (targetNodeId: string, kinds: ("image" | "video")[]) => void;
  /** 替换产物：上传一张图/视频，直接作为该生成块的产物（不新建素材节点） */
  replaceOutputWithFile: (nodeId: string, kind: "image" | "video") => void;
  /** 替换产物：从资产库选一项，直接作为该生成块的产物 */
  replaceOutputWithAsset: (nodeId: string, kinds: ("image" | "video")[]) => void;
  /** 素材块替换：重新上传并写回该节点 */
  replaceUpload: (nodeId: string, kind: "image" | "video") => void;
  /** 生成块聚焦提示词 */
  focusPrompt: (nodeId: string) => void;
  running: boolean;
}

export const WorkflowActionsContext = createContext<WorkflowActionsValue | null>(null);

export function useWorkflowActions(): WorkflowActionsValue {
  const value = useContext(WorkflowActionsContext);
  if (!value) throw new Error("WorkflowActionsContext 未提供");
  return value;
}
