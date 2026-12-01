import type { CreateTaskInput } from "@ai-studio/contracts";
import { MODEL_REGISTRY } from "../config/modelRegistry.js";
import type { ProviderAdapter, ProviderPollResult, ProviderRef } from "./base.js";

const MOCK_POOL = ["/static/mock/mock-1.svg", "/static/mock/mock-2.svg", "/static/mock/mock-3.svg"];
/** 视频占位素材：3 秒内置短片，按比例覆盖竖屏/横屏/方形 */
const VIDEO_POOL = [
  "/static/mock/mock-video-1.mp4",
  "/static/mock/mock-video-2.mp4",
  "/static/mock/mock-video-3.mp4",
];

interface MockState {
  startedAt: number;
  count: number;
  video: boolean;
}

/** demo/E2E 底座：人工延迟模拟 排队→生成中→成功；taskId 以 fail 结尾时模拟失败 */
export class MockProvider implements ProviderAdapter {
  readonly name: string;
  readonly consumesQuota = false;
  private readonly state = new Map<string, MockState>();
  private readonly canceled = new Set<string>();

  constructor(name = "mock") {
    this.name = name;
  }

  async submit(input: CreateTaskInput & { taskId: string }): Promise<ProviderRef> {
    // 视频按注册表类型走 mp4 素材池，且单任务只产出一条（模型 maxCount 恒为 1）
    const video = MODEL_REGISTRY.find((m) => m.modelKey === input.modelKey)?.type === "video";
    this.state.set(input.taskId, {
      startedAt: Date.now(),
      count: video ? 1 : input.params.count,
      video,
    });
    return { provider: this.name, ref: input.taskId };
  }

  /** 取消：标记后 poll 立即返回终态（本地状态机已置 canceled，此处仅防御） */
  async cancel(ref: ProviderRef): Promise<void> {
    this.canceled.add(ref.ref);
  }

  isCanceled(ref: string): boolean {
    return this.canceled.has(ref);
  }

  async poll(ref: ProviderRef): Promise<ProviderPollResult> {
    if (this.canceled.has(ref.ref)) return { status: "failed", error: "mock canceled" };
    const s = this.state.get(ref.ref) ?? { startedAt: Date.now(), count: 1, video: false };
    const elapsed = Date.now() - s.startedAt;
    if (elapsed < 600) return { status: "pending" };
    if (elapsed < 1800)
      return { status: "running", progress: Math.min(99, Math.round((elapsed - 600) / 12)) };
    if (ref.ref.endsWith("-fail")) return { status: "failed", error: "mock induced failure" };
    const pool = s.video ? VIDEO_POOL : MOCK_POOL;
    const outputs: string[] = [];
    for (let i = 0; i < s.count; i += 1) outputs.push(pool[i % pool.length] as string);
    return { status: "succeeded", outputs };
  }
}
