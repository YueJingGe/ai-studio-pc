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
  /**
   * 视频调用协议：wan30 = 全能参考（input.media[] + resolution/ratio/duration/audio）；
   * i2v = 万相图生视频 2.x（input.img_url 首帧必填，比例跟随首帧）。
   */
  videoApi?: "wan30" | "i2v";
  /** 免费额度（百炼控制台读数写死）：remaining 为初始剩余，运行期扣减落库；total=0 表示无免费额度 */
  quota?: { initialRemaining: number; total: number; expireAt: string | null };
}

const IMAGE_PARAMS: ModelParams = {
  sizes: ["1K", "2K"],
  ratios: ["原始", "1:1", "3:4", "4:3", "9:16", "16:9"],
  maxCount: 4,
};
/** 视频参数对齐万相 3.0：分辨率三档、含自适应比例、时长按秒、音频开关 */
const VIDEO_PARAMS: ModelParams = {
  sizes: ["720P", "480P", "1080P"],
  ratios: ["自适应", "9:16", "4:3", "1:1", "3:4", "16:9"],
  maxCount: 1,
  durations: [3, 5, 10, 15],
  supportsAudio: true,
};
/**
 * 万相 2.x 图生视频（旧协议）：宽高比必须跟随首帧，接口无 ratio 参数，故只给「自适应」。
 * 分辨率/时长档位按各模型官方可选值收窄，越档提交会被服务端校验拦下。
 */
const I2V_PARAMS_25: ModelParams = {
  sizes: ["720P", "480P", "1080P"],
  ratios: ["自适应"],
  maxCount: 1,
  durations: [5, 10],
};
const I2V_PARAMS_22: ModelParams = {
  sizes: ["1080P", "480P"],
  ratios: ["自适应"],
  maxCount: 1,
  durations: [5],
};
const I2V_PARAMS_FLASH: ModelParams = {
  sizes: ["1080P", "720P", "480P"],
  ratios: ["自适应"],
  maxCount: 1,
  durations: [5],
};
const I2V_PARAMS_21: ModelParams = {
  sizes: ["720P"],
  ratios: ["自适应"],
  maxCount: 1,
  durations: [5],
};
const BASIC_CAPS: ModelCapabilities = { supportsPrompt: true, requiresInputs: [] };

/**
 * 模型统一维护列表：下拉选项（/api/models）与 dashscope 实际调用模型 ID 均出自此处，不再从 .env 读取。
 * 增删模型只需改这里；seed 会增量写入 DB，providerModel 供 provider 提交时解析。
 */
export const MODEL_REGISTRY: ModelRegistryEntry[] = [
  {
    // modelKey 沿用 wan30-mock 以兼容已入库的历史任务；"mock" 只是早期占位标记
    modelKey: "wan30-mock",
    name: "Wan 3.0 Video",
    type: "video",
    desc: "全能参考视频，最长 30 秒",
    tag: "全能参考",
    price: 0,
    capabilities: { supportsPrompt: true, requiresInputs: [] },
    params: VIDEO_PARAMS,
    providerModel: "wan3.0-video",
    videoApi: "wan30",
  },
  {
    // 工作流「动作模仿」模板专用：参考视频 + 人物图片，不支持提示词。
    // 真实网关无此模型，mockOnly 仅演示通道可用，避免误提交扣费/报 Model not exist。
    modelKey: "pixverse-motion-mimic",
    name: "PixVerse 动作模仿",
    type: "video",
    desc: "上传模仿视频与人物图片，生成同款动作视频（演示通道）",
    tag: "动作模仿",
    price: 0,
    capabilities: { supportsPrompt: false, requiresInputs: ["video", "image"] },
    params: {
      sizes: ["720P", "1080P"],
      ratios: ["自适应"],
      maxCount: 1,
      durations: [5, 10],
      supportsAudio: false,
    },
    providerModel: "pixverse-motion-mimic",
    videoApi: "wan30",
    mockOnly: true,
  },
  // 以下为真实可调用的万相图生视频模型（首帧必填）；额度只展示不扣减（本项目不做计费）
  {
    modelKey: "wan25-i2v-preview",
    name: "Wan2.5-I2V-Preview",
    type: "video",
    desc: "首帧生视频，自动配音，支持 5/10 秒",
    tag: "真实",
    price: 0,
    capabilities: { supportsPrompt: true, requiresInputs: ["image"] },
    params: I2V_PARAMS_25,
    providerModel: "wan2.5-i2v-preview",
    videoApi: "i2v",
    quota: { initialRemaining: 50, total: 50, expireAt: "2027/01/27" },
  },
  {
    modelKey: "wan22-i2v-plus",
    name: "Wan2.2-I2V-Plus",
    type: "video",
    desc: "首帧生视频，固定 5 秒，无音轨",
    tag: "真实",
    price: 0,
    capabilities: { supportsPrompt: true, requiresInputs: ["image"] },
    params: I2V_PARAMS_22,
    providerModel: "wan2.2-i2v-plus",
    videoApi: "i2v",
    quota: { initialRemaining: 50, total: 50, expireAt: "2027/01/27" },
  },
  {
    modelKey: "wan22-i2v-flash",
    name: "Wan2.2-I2V-Flash",
    type: "video",
    desc: "首帧生视频，更快更省",
    tag: "真实",
    price: 0,
    capabilities: { supportsPrompt: true, requiresInputs: ["image"] },
    params: I2V_PARAMS_FLASH,
    providerModel: "wan2.2-i2v-flash",
    videoApi: "i2v",
    quota: { initialRemaining: 50, total: 50, expireAt: "2027/01/27" },
  },
  {
    modelKey: "wanx21-i2v-plus",
    name: "Wanx2.1-I2V-Plus",
    type: "video",
    desc: "首帧生视频，固定 720P / 5 秒",
    tag: "真实",
    price: 0,
    capabilities: { supportsPrompt: true, requiresInputs: ["image"] },
    params: I2V_PARAMS_21,
    providerModel: "wanx2.1-i2v-plus",
    videoApi: "i2v",
    quota: { initialRemaining: 200, total: 200, expireAt: "2027/01/27" },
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
