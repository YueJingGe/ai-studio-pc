import { z } from "zod";
import { ProviderKey } from "./common.js";
import { TaskStatus } from "./tasks.js";

/** 画布块类型：文本/图片/视频/本地上传（模板块 M4 里程碑再扩） */
export const WorkflowNodeKind = z.enum(["text", "image", "video", "upload"]);
export type WorkflowNodeKind = z.infer<typeof WorkflowNodeKind>;

export const ImageBlockParams = z.object({
  size: z.string(),
  ratio: z.string(),
  count: z.number().int().min(1).max(4),
});
export type ImageBlockParams = z.infer<typeof ImageBlockParams>;

export const VideoBlockParams = z.object({
  size: z.string(),
  ratio: z.string(),
  count: z.number().int().min(1).max(4),
  duration: z.number().int().min(-1).max(30),
  audio: z.boolean(),
});
export type VideoBlockParams = z.infer<typeof VideoBlockParams>;

export const TextBlockData = z.object({
  kind: z.literal("text"),
  text: z.string().max(20000),
});
export type TextBlockData = z.infer<typeof TextBlockData>;
export const ImageBlockData = z.object({
  kind: z.literal("image"),
  prompt: z.string().max(20000),
  modelKey: z.string().min(1),
  params: ImageBlockParams,
  /**
   * 手工产物：用「替换 → 图片上传 / 从资产选择」直接指定的图片。
   * 存在时优先展示并作为下游输入，运行时跳过模型调用（不扣额度）。
   */
  manualOutputs: z.array(z.string()).optional(),
});
export type ImageBlockData = z.infer<typeof ImageBlockData>;
export const VideoBlockData = z.object({
  kind: z.literal("video"),
  prompt: z.string().max(20000),
  modelKey: z.string().min(1),
  params: VideoBlockParams,
  /** 手工产物：用「替换 → 视频上传 / 从资产选择」直接指定的视频，语义同图片块 */
  manualOutputs: z.array(z.string()).optional(),
});
export type VideoBlockData = z.infer<typeof VideoBlockData>;
export const UploadBlockData = z.object({
  kind: z.literal("upload"),
  mediaKind: z.enum(["image", "video"]),
  url: z.string().min(1),
  label: z.string().optional(),
});
export type UploadBlockData = z.infer<typeof UploadBlockData>;

/** 块数据自包含 kind：React Flow 的 node.type 由 data.kind 派生，存储层不重复 */
export const WorkflowBlockData = z.discriminatedUnion("kind", [
  TextBlockData,
  ImageBlockData,
  VideoBlockData,
  UploadBlockData,
]);
export type WorkflowBlockData = z.infer<typeof WorkflowBlockData>;

export const WorkflowNode = z.object({
  id: z.string().min(1),
  position: z.object({ x: z.number(), y: z.number() }),
  data: WorkflowBlockData,
});
export type WorkflowNode = z.infer<typeof WorkflowNode>;

export const WorkflowEdge = z.object({
  id: z.string().min(1),
  source: z.string().min(1),
  target: z.string().min(1),
});
export type WorkflowEdge = z.infer<typeof WorkflowEdge>;

export const WorkflowGraph = z.object({
  nodes: z.array(WorkflowNode).max(100),
  edges: z.array(WorkflowEdge).max(200),
});
export type WorkflowGraph = z.infer<typeof WorkflowGraph>;

export const WorkflowStatus = z.enum(["draft", "published"]);
export type WorkflowStatus = z.infer<typeof WorkflowStatus>;

export const WorkflowView = z.object({
  id: z.string(),
  name: z.string(),
  graph: WorkflowGraph,
  status: WorkflowStatus,
  createdAt: z.number(),
  updatedAt: z.number(),
});
export type WorkflowView = z.infer<typeof WorkflowView>;

/** 工作流列表项：不含节点图，列表页/最近编辑选择用 */
export const WorkflowSummary = WorkflowView.omit({ graph: true });
export type WorkflowSummary = z.infer<typeof WorkflowSummary>;

export const WorkflowTemplate = z.object({
  key: z.string(),
  name: z.string(),
  desc: z.string(),
  /** 模板封面（作者素材，前端只读展示） */
  cover: z.string(),
  graph: WorkflowGraph,
});
export type WorkflowTemplate = z.infer<typeof WorkflowTemplate>;

export const WorkflowRunStatus = z.enum(["queued", "running", "succeeded", "failed", "canceled"]);
export type WorkflowRunStatus = z.infer<typeof WorkflowRunStatus>;

export const TERMINAL_WORKFLOW_RUN_STATUSES: readonly WorkflowRunStatus[] = [
  "succeeded",
  "failed",
  "canceled",
];

export const WorkflowNodeRunStatus = z.enum([
  "pending",
  "running",
  "succeeded",
  "failed",
  "skipped",
  "canceled",
]);
export type WorkflowNodeRunStatus = z.infer<typeof WorkflowNodeRunStatus>;

/**
 * 节点内单个生成任务：多图/多条按任务拆分后，前端可逐张展示真实状态。
 * outputs 为该任务自己的产物（当前每个任务只产出一张图/一条视频）。
 */
export const WorkflowNodeTaskView = z.object({
  taskId: z.string(),
  status: TaskStatus,
  outputs: z.array(z.string()),
  error: z.string().nullable(),
  createdAt: z.number(),
  updatedAt: z.number(),
});
export type WorkflowNodeTaskView = z.infer<typeof WorkflowNodeTaskView>;

export const WorkflowNodeRunView = z.object({
  nodeId: z.string(),
  status: WorkflowNodeRunStatus,
  /** 兼容字段：第一个任务 id（多任务时用于历史行/旧前端） */
  taskId: z.string().nullable(),
  outputs: z.array(z.string()),
  /** 逐任务状态；旧运行记录缺该字段时为空数组 */
  tasks: z.array(WorkflowNodeTaskView).default([]),
  error: z.string().nullable(),
  updatedAt: z.number(),
});
export type WorkflowNodeRunView = z.infer<typeof WorkflowNodeRunView>;

export const WorkflowRunView = z.object({
  id: z.string(),
  workflowId: z.string(),
  provider: ProviderKey,
  status: WorkflowRunStatus,
  nodes: z.array(WorkflowNodeRunView),
  error: z.string().nullable(),
  createdAt: z.number(),
  updatedAt: z.number(),
});
export type WorkflowRunView = z.infer<typeof WorkflowRunView>;

export const CreateWorkflowInput = z.object({
  name: z.string().min(1).max(80).optional(),
  /** 套用推荐模板创建（模板 key 见 /api/workflows/templates） */
  templateKey: z.string().optional(),
});
export type CreateWorkflowInput = z.infer<typeof CreateWorkflowInput>;

export const UpdateWorkflowInput = z.object({
  name: z.string().min(1).max(80).optional(),
  graph: WorkflowGraph.optional(),
  status: WorkflowStatus.optional(),
});
export type UpdateWorkflowInput = z.infer<typeof UpdateWorkflowInput>;

export const StartWorkflowRunInput = z.object({
  /** 执行通道；缺省 mock（真实通道需显式指定，避免误扣额度） */
  provider: ProviderKey.optional(),
  /** 只运行指定节点及其上游子图；缺省运行全图 */
  nodeIds: z.array(z.string()).max(100).optional(),
});
export type StartWorkflowRunInput = z.infer<typeof StartWorkflowRunInput>;
