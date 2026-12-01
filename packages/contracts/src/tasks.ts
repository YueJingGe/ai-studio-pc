import { z } from "zod";

export const TaskStatus = z.enum(["pending", "running", "succeeded", "failed", "canceled"]);
export type TaskStatus = z.infer<typeof TaskStatus>;

export const TERMINAL_STATUSES: readonly TaskStatus[] = ["succeeded", "failed", "canceled"];

export const TaskParams = z.object({
  /** 质量档位：图片 1K/2K；视频 480P/720P/1080P */
  size: z.string(),
  /** 画面比例；视频额外支持 adaptive（自适应） */
  ratio: z.string(),
  count: z.number().int().min(1).max(4),
  /** 视频时长（秒）：2-30 的整数；-1 为智能时长；图片任务缺省 */
  duration: z.number().int().min(-1).max(30).optional(),
  /** 视频是否输出音频；缺省由模型默认 */
  audio: z.boolean().optional(),
});
export type TaskParams = z.infer<typeof TaskParams>;

/** 视频参考素材位（对齐万相 3.0 media[] 语义） */
export const RefMediaKind = z.enum([
  "first_frame",
  "last_frame",
  "reference_image",
  "reference_video",
  "reference_audio",
]);
export type RefMediaKind = z.infer<typeof RefMediaKind>;

export const RefMedia = z.object({
  kind: RefMediaKind,
  url: z.string().min(1),
});
export type RefMedia = z.infer<typeof RefMedia>;

export const CreateTaskInput = z.object({
  modelKey: z.string().min(1),
  /** 提示词；与参考图/参考素材至少提供一项（支持仅素材输入） */
  prompt: z.string().max(20000).optional(),
  params: TaskParams,
  /** 图片通道的参考图（文生图/图生图） */
  refImages: z.array(z.string()).max(4).optional(),
  /** 视频通道的参考素材（首帧/尾帧/参考图/参考视频/参考音频） */
  refMedia: z.array(RefMedia).max(10).optional(),
  /** 执行通道：mock 演示 / dashscope 真实调用；缺省 mock */
  provider: z.enum(["mock", "dashscope"]).optional(),
});
export type CreateTaskInput = z.infer<typeof CreateTaskInput>;

export const TaskView = z.object({
  id: z.string(),
  modelKey: z.string(),
  status: TaskStatus,
  prompt: z.string(),
  params: TaskParams,
  refImages: z.array(z.string()),
  refMedia: z.array(RefMedia).default([]),
  outputs: z.array(z.string()),
  credit: z.number(),
  error: z.string().nullable(),
  createdAt: z.number(),
  updatedAt: z.number(),
});
export type TaskView = z.infer<typeof TaskView>;
