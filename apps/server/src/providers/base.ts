import type { CreateTaskInput } from "@ai-studio/contracts";

export interface ProviderRef {
  provider: string;
  ref: string;
}

export type ProviderPollResult =
  | { status: "pending" }
  | { status: "running"; progress?: number }
  | { status: "succeeded"; outputs: string[] }
  | { status: "failed"; error: string };

export interface ProviderAdapter {
  readonly name: string;
  /** 真实计费通道：成功出图后扣减免费额度（mock 不扣） */
  readonly consumesQuota?: boolean;
  /** 轮询间隔：视频任务耗时数分钟，固定 250ms 会高频空查；缺省 250ms（mock） */
  readonly pollIntervalMs?: number;
  submit(input: CreateTaskInput & { taskId: string }): Promise<ProviderRef>;
  poll(ref: ProviderRef): Promise<ProviderPollResult>;
  cancel?(ref: ProviderRef): Promise<void>;
}
