import { z } from "zod";

const EnvSchema = z
  .object({
    PORT: z.coerce.number().int().default(8787),
    HOST: z.string().default("127.0.0.1"),
    PROVIDER_MOCK: z.string().default("mock"),
    PROVIDER_DASHSCOPE: z.string().default("dashscope"),
    DATA_DIR: z.string().default("./data"),
    STORAGE_DIR: z.string().default("./storage"),
    DASHSCOPE_API_KEY: z.string().min(1).optional(),
    DASHSCOPE_BASE_URL: z.string().default("https://dashscope.aliyuncs.com"),
    CASSETTE_MODE: z.enum(["off", "record", "replay"]).default("off"),
    CASSETTE_DIR: z.string().default("./cassettes"),
    LANGFUSE_PUBLIC_KEY: z.string().optional(),
    LANGFUSE_SECRET_KEY: z.string().optional(),
  });

export type Env = z.infer<typeof EnvSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    console.error("[env] 配置校验失败:", JSON.stringify(parsed.error.issues, null, 2));
    process.exit(1);
  }
  return parsed.data;
}
