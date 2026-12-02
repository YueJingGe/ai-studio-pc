import type { CreateTaskInput, RefMediaKind } from "@ai-studio/contracts";
import { isPublicMediaUrl } from "../providers/dashscopeErrors.js";

/** 视频素材位上限，对齐万相 media[] 规则：首/尾帧各 1、参考图 10、参考视频/音频各 5 */
const MEDIA_LIMITS: Record<RefMediaKind, number> = {
  first_frame: 1,
  last_frame: 1,
  reference_image: 10,
  reference_video: 5,
  reference_audio: 5,
};

const MEDIA_LABEL: Record<RefMediaKind, string> = {
  first_frame: "首帧",
  last_frame: "尾帧",
  reference_image: "参考图",
  reference_video: "参考视频",
  reference_audio: "参考音频",
};

export interface TaskInputIssue {
  code: string;
  message: string;
}

export interface ValidateOptions {
  /** 真实通道：参考视频/音频官方只收公网 URL（不支持 base64/本地文件），提前拦下而不是等任务失败 */
  requirePublicMediaUrls?: boolean;
}

/** 校验所需的模型字段（DB 行子集，避免与 drizzle 类型耦合） */
export interface TaskModelRow {
  type: string;
  paramsJson: string;
  capabilitiesJson: string;
}

interface ParamsShape {
  sizes: string[];
  ratios: string[];
  maxCount: number;
  durations?: number[];
}

interface CapsShape {
  requiresInputs: string[];
}

/**
 * 提交前校验：参数档位必须落在模型可选值内，素材位不得超出模型能力。
 * 前端已按能力收敛选项，这里兜底防止绕过界面直接打接口（真实通道会真扣费）。
 */
export function validateTaskInput(
  model: TaskModelRow,
  input: CreateTaskInput,
  opts?: ValidateOptions,
): TaskInputIssue | null {
  const params = JSON.parse(model.paramsJson) as ParamsShape;
  const caps = JSON.parse(model.capabilitiesJson) as CapsShape;
  const media = input.refMedia ?? [];

  if (model.type !== "video") {
    if (media.length > 0)
      return { code: "UNSUPPORTED_MEDIA", message: "图片模型不支持视频参考素材" };
    return null;
  }

  if (!params.sizes.includes(input.params.size)) {
    return { code: "PARAM_NOT_SUPPORTED", message: `分辨率仅支持 ${params.sizes.join(" / ")}` };
  }
  if (!params.ratios.includes(input.params.ratio)) {
    return { code: "PARAM_NOT_SUPPORTED", message: `画面比例仅支持 ${params.ratios.join(" / ")}` };
  }
  const durations = params.durations ?? [];
  if (
    durations.length > 0 &&
    input.params.duration !== undefined &&
    !durations.includes(input.params.duration)
  ) {
    return { code: "PARAM_NOT_SUPPORTED", message: `生成时长仅支持 ${durations.join(" / ")} 秒` };
  }
  const maxCount = params.maxCount ?? 1;
  if (input.params.count > maxCount) {
    return { code: "PARAM_NOT_SUPPORTED", message: `视频任务单次最多生成 ${maxCount} 条` };
  }

  for (const kind of Object.keys(MEDIA_LIMITS) as RefMediaKind[]) {
    const n = media.filter((m) => m.kind === kind).length;
    if (n > MEDIA_LIMITS[kind]) {
      return {
        code: "INVALID_MEDIA_COMBINATION",
        message: `${MEDIA_LABEL[kind]}最多 ${MEDIA_LIMITS[kind]} 个`,
      };
    }
  }
  if (
    !media.every(
      (m) =>
        m.url.startsWith("/static/") || m.url.startsWith("data:") || /^https?:\/\//i.test(m.url),
    )
  ) {
    return {
      code: "INVALID_MEDIA_URL",
      message: "参考素材须为本地上传地址、data URI 或 http(s) 公网地址",
    };
  }
  if (opts?.requirePublicMediaUrls) {
    const bad = media.find(
      (m) =>
        (m.kind === "reference_video" || m.kind === "reference_audio") && !isPublicMediaUrl(m.url),
    );
    if (bad) {
      const label = bad.kind === "reference_video" ? "参考视频" : "参考音频";
      return {
        code: "UNSUPPORTED_MEDIA",
        message: `${label}需公网 URL：官方不支持 base64/本地文件，请在素材区用「输入 URL」添加`,
      };
    }
  }

  // 首帧类模型（万相图生视频 2.x）：只吃 1 张首帧，宽度比跟随首帧。
  // 判定必须「仅需要 image」：动作模仿类模型同时需要 video+image，走参考素材位而不是首帧。
  const firstFrameOnly =
    caps.requiresInputs.length > 0 && caps.requiresInputs.every((kind) => kind === "image");
  if (firstFrameOnly) {
    if (media.length === 0)
      return { code: "MISSING_REQUIRED_INPUT", message: "该模型需要上传首帧图片" };
    if (media.some((m) => m.kind !== "first_frame")) {
      return { code: "UNSUPPORTED_MEDIA", message: "该模型仅支持首帧图片作为输入" };
    }
    return null;
  }

  // 多素材位模型的必需输入（如动作模仿：参考视频 + 人物图）
  const requiredKinds: Record<string, RefMediaKind[]> = {
    image: ["reference_image", "first_frame"],
    video: ["reference_video"],
    audio: ["reference_audio"],
  };
  for (const kind of caps.requiresInputs) {
    const accepted = requiredKinds[kind] ?? [];
    if (accepted.length > 0 && !media.some((m) => accepted.includes(m.kind))) {
      const label = kind === "video" ? "参考视频" : kind === "audio" ? "参考音频" : "参考图";
      return { code: "MISSING_REQUIRED_INPUT", message: `该模型需要连接${label}后运行` };
    }
  }

  // 全能参考：首/尾帧与 reference_* 互斥（万相同请求混用会直接报错）
  const frames = media.filter((m) => m.kind === "first_frame" || m.kind === "last_frame").length;
  if (frames > 0 && frames < media.length) {
    return { code: "INVALID_MEDIA_COMBINATION", message: "首帧/尾帧与参考素材不能同时使用" };
  }
  return null;
}
