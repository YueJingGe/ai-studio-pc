/**
 * 百炼（DashScope）错误友好化：把官方英文 code/message 映射成可操作的中文提示，
 * 同时保留一小段原始信息便于排查（截断到 120 字符，避免刷满任务卡）。
 */

export type DashScopeStage = "submit" | "poll" | "download";

export interface DashScopeErrorInfo {
  /** HTTP 状态码；cassette 回放或任务态失败时可能没有 */
  status?: number;
  code?: string;
  message?: string;
  /** 用于提示里点明具体模型（如「Wan 3.0 Video」未开通） */
  modelName?: string;
}

function tail(info: DashScopeErrorInfo): string {
  const raw = [info.code, info.message].filter(Boolean).join(": ").slice(0, 120);
  return raw ? `（原始信息：${raw}）` : "";
}

function classify(stage: DashScopeStage, info: DashScopeErrorInfo): string | null {
  // 产物下载只看 HTTP 状态，不能按「403 = 模型未开通」解释（链接签名过期也是 403）
  if (stage === "download") return null;
  const all = `${info.code ?? ""} ${info.message ?? ""}`;
  const status = info.status ?? 0;
  const model = info.modelName ? `「${info.modelName}」` : "该模型";

  if (/InvalidApiKey|Unauthorized|InvalidAuthentication/i.test(all) || status === 401) {
    return "API Key 无效或未授权：请检查服务端 .env 里的 DASHSCOPE_API_KEY，并确认与控制台所在地域一致";
  }
  // 欠费/账户异常会以 AccessDenied 形式返回，必须先于「未开通」判断
  if (
    /Arrearage|InsufficientBalance|FreeQuota|QuotaExhausted|Overdue|InvalidAccount|good standing|arrear/i.test(
      all,
    )
  ) {
    return "账户欠费或免费额度已用完：请充值，或在百炼控制台确认该模型的剩余额度";
  }
  if (
    /AccessDenied|ModelNotActivated|ModelNotOpen|Forbidden|not activated|not open/i.test(all) ||
    status === 403
  ) {
    return `当前账号无权调用${model}：请到百炼控制台「模型广场 / 免费额度」开通该模型，并确认额度未过期`;
  }
  if (/DataInspection|SensitiveContent|content.*risk|prohibited/i.test(all)) {
    return "输入内容未通过内容安全审核：请修改提示词或更换参考素材后重试";
  }
  if (/Throttling|RateQuota|TooManyRequests|RequestLimit/i.test(all) || status === 429) {
    return "调用过于频繁（已自动退避重试仍未成功）：请稍后重试，或降低提交频率";
  }
  if (/ModelNotFound|ModelNotExist|UnsupportedModel|ModelUnavailable/i.test(all)) {
    return `模型不存在或未开通${info.modelName ? `（${info.modelName}）` : ""}：请确认模型 ID 与控制台开通状态`;
  }
  // 图片能上传但算法侧解不开（典型：cannot identify image file <_io.BytesIO ...>）
  if (/cannot identify image file|unidentifiedimage|image.*(decode|corrupt|invalid)/i.test(all)) {
    return "首帧/参考图无法被生成服务识别：请把图片重新导出为标准 png 或 jpg（不要用动图、透明底或改过扩展名的文件），或改用公网图片直链（素材区「输入 URL」）";
  }
  // 官方去下载首帧失败：链接本身在本机可能能打开，但百炼服务器被拒（防盗链 / 仅允许浏览器 UA / 地域限制）
  if (/download image (failed|error)|failed to download image/i.test(all)) {
    return "首帧/参考图地址下载失败：该链接拒绝了百炼服务器的访问（常见于图床防盗链或仅允许浏览器访问）。请把图片下载到本地后在素材区上传，或换一个可被第三方直接下载的直链";
  }
  if (
    /InvalidURL|InvalidUrl|CannotDownload|download.*fail|fetch.*url|url.*(invalid|unreachable|illegal)/i.test(
      all,
    )
  ) {
    return "素材地址无效或无法访问：请确认是无防盗链、可公网访问的直链 URL（不要填网页地址，视频/音频不支持 base64）";
  }
  if (
    /InvalidParameter|InvalidValue|BadRequest|UnsupportedParameter/i.test(all) ||
    status === 400
  ) {
    return "模型不接受当前参数：请调整分辨率 / 时长 / 素材组合后再试";
  }
  if (/InternalError\.Algo/i.test(all)) {
    return "生成服务内部处理失败：多为素材格式或参数组合不被该模型接受，请换一张首帧图或调低分辨率后重试";
  }
  if (status >= 500) return `百炼服务暂时不可用（HTTP ${status}）：请稍后重试`;
  return null;
}

/** 生成最终中文提示；未命中任何规则时按阶段给兜底文案 */
export function friendlyDashScopeError(stage: DashScopeStage, info: DashScopeErrorInfo): string {
  const base = classify(stage, info);
  if (base) return `${base}${tail(info)}`;
  if (stage === "download") {
    return `产物下载失败${info.status ? `（HTTP ${info.status}）` : ""}：生成链接可能已过期，请重新生成${tail(info)}`;
  }
  if (stage === "poll") {
    return `生成任务失败，请调整提示词或参数后重试${tail(info)}`;
  }
  return `调用百炼失败，请稍后重试${tail(info)}`;
}

/**
 * 参考视频/音频：官方只收公网 URL（oss:// 还需额外的 X-DashScope-OssResourceResolve 头，暂不支持），
 * 不接受 base64/本地文件；图片素材则可 base64。
 */
export function isPublicMediaUrl(url: string): boolean {
  return /^https?:\/\/\S+$/i.test(url);
}

/** 校验不通过时抛出可直接展示的中文错误 */
export function assertPublicMediaUrl(
  kind: "reference_video" | "reference_audio",
  url: string,
): void {
  if (isPublicMediaUrl(url)) return;
  const label = kind === "reference_video" ? "参考视频" : "参考音频";
  throw new Error(`${label}需公网 URL：官方不支持 base64/本地文件，请在素材区用「输入 URL」添加`);
}
