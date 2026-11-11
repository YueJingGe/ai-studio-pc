import type { ModelCapabilities, ModelParams, ModelType } from "@ai-studio/contracts";

export interface ModelRegistryEntry {
  modelKey: string;
  name: string;
  type: ModelType;
  desc: string;
  tag?: string;
  price: number;
  capabilities: ModelCapabilities;
  params: ModelParams;
  /** dashscope 网关实际调用的模型 ID；缺省回退 modelKey */
  providerModel?: string;
  /** 仅 mock provider 下展示（demo/E2E 底座，真实网关不存在该模型） */
  mockOnly?: boolean;
  /** 尺寸像素表：qwen（默认）/ wan26（万象 V2 新协议，总像素 [1280*1280, 1440*1440]） */
  sizeTable?: "qwen" | "wan26";
  /** 同步调用优先：wan2.6 新协议官方推荐同步，避免异步被拒后立即补打触发限流 */
  syncFirst?: boolean;
  /** 免费额度（百炼控制台读数写死）：remaining 为初始剩余，运行期扣减落库；total=0 表示无免费额度 */
  quota?: { initialRemaining: number; total: number; expireAt: string | null };
}

const IMAGE_PARAMS: ModelParams = { sizes: ["1K", "2K"], ratios: ["原始", "1:1", "3:4", "4:3", "9:16", "16:9"], maxCount: 4 };
const BASIC_CAPS: ModelCapabilities = { supportsPrompt: true, requiresInputs: [] };

/**
 * 模型统一维护列表：下拉选项（/api/models）与 dashscope 实际调用模型 ID 均出自此处，不再从 .env 读取。
 * 增删模型只需改这里；seed 会增量写入 DB，providerModel 供 provider 提交时解析。
 */
export const MODEL_REGISTRY: ModelRegistryEntry[] = [
  {
    modelKey: "wan30-mock",
    name: "Wan 3.0（Mock·预留）",
    type: "video",
    desc: "30秒一镜到底（P3 视频链路预留）",
    price: 15,
    capabilities: BASIC_CAPS,
    params: { sizes: ["720p", "1080p"], ratios: ["16:9", "9:16"], maxCount: 1 },
    mockOnly: true,
  },
  {
    modelKey: "qwen-image-2.1-pro",
    name: "Qwen-Image-2.1-Pro",
    type: "image",
    desc: "旗舰 Pro 图像生成，细节与质感表现领先",
    price: 1,
    capabilities: BASIC_CAPS,
    params: IMAGE_PARAMS,
    providerModel: "qwen-image-2.1-pro",
    quota: { initialRemaining: 8, total: 10, expireAt: "2027-01-01" },
  },
  {
    modelKey: "qwen-image-3.0",
    name: "qwen-image-3.0",
    type: "image",
    desc: "新一代图像模型，画面更自然（异步/同步双通道）",
    tag: "New",
    price: 1,
    capabilities: BASIC_CAPS,
    params: IMAGE_PARAMS,
    providerModel: "qwen-image-3.0",
    quota: { initialRemaining: 0, total: 0, expireAt: null },
  },
  {
    modelKey: "qwen-image-2.0-pro",
    name: "Qwen-Image-2.0-Pro",
    type: "image",
    desc: "上一代 Pro 模型，质量稳定、性价比更高",
    price: 1,
    capabilities: BASIC_CAPS,
    params: IMAGE_PARAMS,
    providerModel: "qwen-image-2.0-pro",
    quota: { initialRemaining: 99, total: 100, expireAt: "2027-01-27" },
  },
  {
    modelKey: "wan2.7-image",
    name: "Wan2.7-Image",
    type: "image",
    desc: "万象图像生成，语义与构图理解强",
    price: 1,
    capabilities: BASIC_CAPS,
    params: IMAGE_PARAMS,
    providerModel: "wan2.7-image",
    quota: { initialRemaining: 49, total: 50, expireAt: "2027-01-27" },
  },
  {
    modelKey: "z-image-turbo",
    name: "Z-Image-Turbo",
    type: "image",
    desc: "Turbo 加速出图，响应最快",
    price: 1,
    capabilities: BASIC_CAPS,
    params: IMAGE_PARAMS,
    providerModel: "z-image-turbo",
    quota: { initialRemaining: 96, total: 100, expireAt: "2027-01-27" },
  },
  {
    modelKey: "wan2.6-t2i",
    name: "Wan2.6-T2I",
    type: "image",
    desc: "万象文生图基础版，满足通用生成需求",
    price: 1,
    capabilities: BASIC_CAPS,
    params: IMAGE_PARAMS,
    providerModel: "wan2.6-t2i",
    sizeTable: "wan26",
    syncFirst: true,
    quota: { initialRemaining: 48, total: 50, expireAt: "2027-01-27" },
  },
];

/** modelKey → dashscope 实际模型 ID；未登记时回退 modelKey 本身 */
export function providerModelFor(modelKey: string): string {
  return MODEL_REGISTRY.find((m) => m.modelKey === modelKey)?.providerModel ?? modelKey;
}

/** 非 mock provider 下需要隐藏的模型（mock 专用 demo 项） */
export function mockOnlyModelKeys(): Set<string> {
  return new Set(MODEL_REGISTRY.filter((m) => m.mockOnly).map((m) => m.modelKey));
}
