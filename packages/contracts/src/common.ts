import { z } from "zod";

export const ApiErrorEnvelope = z.object({
  code: z.string(),
  message: z.string(),
  requestId: z.string(),
  details: z.unknown().optional(),
});
export type ApiErrorEnvelope = z.infer<typeof ApiErrorEnvelope>;

/** 执行通道逻辑名：前端下拉取值；服务端映射到 PROVIDER_MOCK / PROVIDER_DASHSCOPE 的 env 值 */
export const ProviderKey = z.enum(["mock", "dashscope"]);
export type ProviderKey = z.infer<typeof ProviderKey>;

export const ProviderOption = z.object({
  key: ProviderKey,
  /** 实例名（env PROVIDER_MOCK / PROVIDER_DASHSCOPE 的值） */
  name: z.string(),
  available: z.boolean(),
});
export type ProviderOption = z.infer<typeof ProviderOption>;
