import fs from "node:fs";
import path from "node:path";
import type { CreateTaskInput } from "@ai-studio/contracts";
import type { ProviderAdapter, ProviderPollResult, ProviderRef } from "./base.js";
import {
  MODEL_REGISTRY,
  providerModelFor,
  type ModelRegistryEntry,
} from "../config/modelRegistry.js";
import { Cassette, type CassetteMode } from "./cassette.js";
import { assertPublicMediaUrl, friendlyDashScopeError } from "./dashscopeErrors.js";

export interface DashScopeOptions {
  /** 实例名（env PROVIDER_DASHSCOPE 的值）；缺省 "dashscope" */
  name?: string;
  apiKey: string;
  storageDir: string;
  cassetteDir: string;
  cassetteMode: CassetteMode;
  /** 网关域名；控制台示例若给专属域名可覆盖 */
  baseUrl?: string;
}

interface RefPayload {
  taskId: string;
  remoteTaskId: string | null;
  /** 同步模式直接带回的输出 */
  outputs?: string[];
  /** 视频任务：轮询命中后取 output.video_url 并落成 mp4 */
  kind?: "video";
  /** 错误提示里点明模型名（如未开通时提示「Wan 3.0 Video」） */
  modelKey?: string;
  /** 本次下发的随机种子：落库后可直接核验多图任务是否用了不同 seed */
  seed?: number;
}

/** 按文件头识别图片真实格式：扩展名可能与内容不符（改过后缀/导出异常），必须以内容为准 */
export function sniffImageMime(
  buf: Buffer,
): "image/png" | "image/jpeg" | "image/webp" | "image/bmp" | null {
  if (buf.length > 8 && buf[0] === 0x89 && buf.subarray(1, 4).toString("latin1") === "PNG")
    return "image/png";
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (
    buf.length > 12 &&
    buf.subarray(0, 4).toString("latin1") === "RIFF" &&
    buf.subarray(8, 12).toString("latin1") === "WEBP"
  ) {
    return "image/webp";
  }
  if (buf.length > 2 && buf[0] === 0x42 && buf[1] === 0x4d) return "image/bmp";
  return null;
}

/** PNG 的 IHDR colorType=4/6 表示带 alpha 通道；万相图生视频明确不支持透明通道 */
export function pngHasAlpha(buf: Buffer): boolean {
  if (buf.length < 26 || sniffImageMime(buf) !== "image/png") return false;
  const colorType = buf[25];
  return colorType === 4 || colorType === 6;
}

/** size(1K/2K) × ratio → qwen-image 像素（16 的倍数，边长 ≤2048） */
const SIZE_MAP: Record<string, Record<string, string>> = {
  "1K": {
    "1:1": "1024*1024",
    "3:4": "960*1280",
    "4:3": "1280*960",
    "9:16": "720*1280",
    "16:9": "1280*720",
    原始: "1024*1024",
  },
  "2K": {
    "1:1": "2048*2048",
    "3:4": "1536*2048",
    "4:3": "2048*1536",
    "9:16": "1152*2048",
    "16:9": "2048*1152",
    原始: "2048*2048",
  },
};

/** wan2.6-t2i（万象 V2 新协议）：总像素须落在 [1280*1280, 1440*1440]；1K 取官方推荐值，2K 钳到上限档 */
const WAN26_SIZE_MAP: Record<string, Record<string, string>> = {
  "1K": {
    "1:1": "1280*1280",
    "3:4": "1104*1472",
    "4:3": "1472*1104",
    "9:16": "960*1696",
    "16:9": "1696*960",
    原始: "1280*1280",
  },
  "2K": {
    "1:1": "1440*1440",
    "3:4": "1200*1600",
    "4:3": "1600*1200",
    "9:16": "1088*1904",
    "16:9": "1904*1088",
    原始: "1440*1440",
  },
};

export function pixelsFor(size: string, ratio: string, table: "qwen" | "wan26" = "qwen"): string {
  const map = table === "wan26" ? WAN26_SIZE_MAP : SIZE_MAP;
  return map[size]?.[ratio] ?? (table === "wan26" ? "1280*1280" : "1024*1024");
}

/**
 * 任务级随机种子：同一任务重试可复现，不同任务（count 拆出来的多图）才会得到不同画面。
 * 之前所有图片任务共用确定值 seed，相同提示词下多图会产出几乎一模一样的图。
 */
export function seedForTask(taskId: string): number {
  let hash = 0;
  for (let i = 0; i < taskId.length; i += 1) {
    hash = (hash * 31 + taskId.charCodeAt(i)) % 2147483647;
  }
  return hash;
}

interface SubmitResponse {
  output?: { task_id?: string };
  code?: string;
  message?: string;
}
interface PollResponse {
  output?: {
    task_status?: string;
    choices?: { message?: { content?: { image?: string }[] } }[];
    /** 视频任务输出（MP4/H.264，链接 24 小时失效） */
    video_url?: string;
    message?: string;
    code?: string;
  };
  code?: string;
  message?: string;
}

/**
 * 百炼 qwen-image 异步任务适配器：submit(X-DashScope-Async) → poll(/tasks/{id}) → 下载落盘。
 * 密钥仅存于内存；cassette 录放保证 CI 确定性（ADR-003/004）。
 */
export class DashScopeProvider implements ProviderAdapter {
  readonly name: string;
  readonly consumesQuota = true;
  /** 真实任务多为数十秒到数分钟，250ms 空查会白打查询接口（限流 RPS 20） */
  readonly pollIntervalMs = 1500;
  private readonly cassette: Cassette;

  constructor(private readonly opts: DashScopeOptions) {
    if (!opts.apiKey) throw new Error("DashScopeProvider 需要 DASHSCOPE_API_KEY");
    this.name = opts.name ?? "dashscope";
    this.cassette = new Cassette(opts.cassetteDir, opts.cassetteMode);
  }

  private async apiJson<T>(
    method: "GET" | "POST",
    apiPath: string,
    body?: unknown,
    asyncHeader = true,
  ): Promise<{ status: number; json: T }> {
    const key = this.cassette.keyFor(method, apiPath, { body: body ?? null, asyncHeader });
    if (this.cassette.mode === "replay") {
      const entry = this.cassette.find(key);
      if (!entry || entry.response.json === undefined)
        throw new Error(`cassette miss: ${method} ${apiPath} (${key})`);
      return { status: entry.response.status, json: entry.response.json as T };
    }
    const res = await fetch(`${this.opts.baseUrl ?? "https://dashscope.aliyuncs.com"}${apiPath}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.opts.apiKey}`,
        "Content-Type": "application/json",
        ...(method === "POST" && asyncHeader ? { "X-DashScope-Async": "enable" } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = (await res.json()) as T;
    if (this.cassette.mode === "record") {
      this.cassette.save({
        key,
        request: { method, path: apiPath, body: { body: body ?? null, asyncHeader } },
        response: { status: res.status, json },
      });
    }
    return { status: res.status, json };
  }

  /** Throttling.* / 429 退避重试（wan 系列 QPS 低，异步被拒后立即补打易自限流） */
  private async apiJsonWithRetry<T>(
    method: "GET" | "POST",
    apiPath: string,
    body?: unknown,
    asyncHeader = true,
  ): Promise<{ status: number; json: T }> {
    const delays = [1500, 3000, 6000];
    let last: { status: number; json: T } | null = null;
    for (let attempt = 0; ; attempt += 1) {
      last = await this.apiJson<T>(method, apiPath, body, asyncHeader);
      const code = (last.json as { code?: string } | undefined)?.code ?? "";
      const throttled = last.status === 429 || code.startsWith("Throttling");
      if (!throttled || attempt >= delays.length) return last;
      await new Promise((r) => setTimeout(r, delays[attempt]));
    }
  }

  private extractImages(json: PollResponse): string[] {
    return (json.output?.choices ?? [])
      .map((c) => c.message?.content?.[0]?.image)
      .filter((x): x is string => Boolean(x));
  }

  private async download(url: string, destName: string): Promise<string> {
    const key = this.cassette.keyFor("GET", url, null);
    let buf: Buffer;
    if (this.cassette.mode === "replay") {
      const entry = this.cassette.find(key);
      if (!entry?.response.blob) throw new Error(`cassette blob miss: ${key}`);
      buf = Buffer.from(entry.response.blob, "base64");
    } else {
      const res = await fetch(url);
      // 生成链接常带签名且 24h 失效，下载失败直接给“重新生成”的提示
      if (!res.ok) throw new Error(friendlyDashScopeError("download", { status: res.status }));
      buf = Buffer.from(await res.arrayBuffer());
      if (this.cassette.mode === "record") {
        this.cassette.save({
          key,
          request: { method: "GET", path: url, body: null },
          response: { status: res.status, blob: buf.toString("base64") },
        });
      }
    }
    const dir = path.join(this.opts.storageDir, "generated");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, destName), buf);
    return `/static/generated/${destName}`;
  }

  /** 本地 /static/ 参考图转 base64 data URI（百炼无法回访 localhost） */
  private toDataUri(url: string, opts: { opaquePngOnly?: boolean } = {}): string {
    if (url.startsWith("data:")) return url;
    if (!url.startsWith("/static/")) return url; // 公网 URL 直传
    const ext = path.extname(url).toLowerCase();
    const file = path.join(this.opts.storageDir, url.replace("/static/", ""));
    let buf: Buffer;
    try {
      buf = fs.readFileSync(file);
    } catch {
      // 素材可能已被删除或指向不存在的文件：给可操作的提示，而不是裸 ENOENT
      throw new Error("参考素材文件不存在或已损坏：请删除后重新上传");
    }
    // 以文件头为准：扩展名与实际内容不符（改后缀、导出异常）会让官方返回 cannot identify image file
    const mime = sniffImageMime(buf);
    if (!mime)
      throw new Error(
        `参考图无法识别为 png/jpg/webp/bmp（文件 ${ext || "无扩展名"}）：请重新导出后再上传`,
      );
    if (opts.opaquePngOnly && pngHasAlpha(buf)) {
      throw new Error(
        "首帧带透明背景：万相图生视频不支持 PNG 透明通道，请先导出为白底 JPG/PNG 再上传",
      );
    }
    return `data:${mime};base64,${buf.toString("base64")}`;
  }

  /**
   * 视频请求体：
   * - wan30：全能参考协议，media[] 直传；首/尾帧与参考图走 base64（本地文件可直传），
   *   但参考视频/音频官方只收公网 URL 或 oss:// 临时地址，不支持 base64。
   * - i2v：万相 2.x 图生视频，首帧走 input.img_url，宽高比跟随首帧所以不传 ratio。
   */
  private videoBody(
    input: CreateTaskInput & { taskId: string },
    entry: ModelRegistryEntry,
    seed: number,
  ): unknown {
    if (entry.videoApi === "wan30") {
      const media = (input.refMedia ?? []).map((m) => {
        if (m.kind === "reference_video" || m.kind === "reference_audio") {
          assertPublicMediaUrl(m.kind, m.url);
          return { type: m.kind, url: m.url };
        }
        return { type: m.kind, url: this.toDataUri(m.url) };
      });
      return {
        model: providerModelFor(input.modelKey),
        input: { prompt: input.prompt, ...(media.length > 0 ? { media } : {}) },
        parameters: {
          resolution: input.params.size,
          ratio: input.params.ratio === "自适应" ? "adaptive" : input.params.ratio,
          duration: input.params.duration ?? 5,
          audio: input.params.audio ?? true,
          prompt_extend: false,
          watermark: false,
          seed,
        },
      };
    }
    const firstFrame = (input.refMedia ?? []).find((m) => m.kind === "first_frame");
    if (!firstFrame) throw new Error(`${entry.name} 需要首帧图片`);
    return {
      model: providerModelFor(input.modelKey),
      input: {
        prompt: input.prompt,
        img_url: this.toDataUri(firstFrame.url, { opaquePngOnly: true }),
      },
      parameters: {
        resolution: input.params.size,
        duration: input.params.duration ?? entry.params.durations?.[0] ?? 5,
        prompt_extend: false,
        watermark: false,
        seed,
      },
    };
  }

  private async submitVideo(
    input: CreateTaskInput & { taskId: string },
    entry: ModelRegistryEntry,
  ): Promise<ProviderRef> {
    if (!entry.videoApi) throw new Error(`${entry.name} 暂无视频调用协议`);
    const seed = seedForTask(input.taskId);
    const body = this.videoBody(input, entry, seed);
    const { status, json } = await this.apiJsonWithRetry<SubmitResponse>(
      "POST",
      "/api/v1/services/aigc/video-generation/video-synthesis",
      body,
      true,
    );
    const remoteTaskId = json.output?.task_id;
    if (status !== 200 || !remoteTaskId) {
      throw new Error(
        friendlyDashScopeError("submit", {
          status,
          code: json.code,
          message: json.message,
          modelName: entry.name,
        }),
      );
    }
    const payload: RefPayload = {
      taskId: input.taskId,
      remoteTaskId,
      kind: "video",
      modelKey: input.modelKey,
      seed,
    };
    return { provider: this.name, ref: JSON.stringify(payload) };
  }

  async submit(input: CreateTaskInput & { taskId: string }): Promise<ProviderRef> {
    const entry = MODEL_REGISTRY.find((m) => m.modelKey === input.modelKey);
    if (entry?.type === "video") return this.submitVideo(input, entry);
    const content: { text?: string; image?: string }[] = [];
    for (const u of input.refImages ?? []) content.push({ image: this.toDataUri(u) });
    if (input.prompt) content.push({ text: input.prompt });
    if (content.length === 0) throw new Error("提示词与参考图至少提供一项");
    const count = Math.max(1, input.params.count);
    // 单张任务用 taskId 派生的稳定种子（工作流逐张可复现、多图互不相同）；
    // 一次要 n>1 张时不传 seed：整批共享同一个种子会让多张图变成同一张
    const seed = count > 1 ? undefined : seedForTask(input.taskId);
    const body = {
      model: providerModelFor(input.modelKey),
      input: { messages: [{ role: "user", content }] },
      parameters: {
        size: pixelsFor(input.params.size, input.params.ratio, entry?.sizeTable ?? "qwen"),
        n: count,
        prompt_extend: false,
        ...(seed === undefined ? {} : { seed }),
      },
    };
    const path = "/api/v1/services/aigc/multimodal-generation/generation";
    const failures: string[] = [];
    const toRef = (payload: RefPayload): ProviderRef => ({
      provider: this.name,
      ref: JSON.stringify(payload),
    });
    /** 同步调用并下载输出；失败记录阶段错误返回 null */
    const trySync = async (): Promise<RefPayload | null> => {
      const { status, json } = await this.apiJsonWithRetry<PollResponse>("POST", path, body, false);
      const images = this.extractImages(json);
      if (status !== 200 || images.length === 0) {
        failures.push(
          friendlyDashScopeError("submit", {
            status,
            code: json.code,
            message: json.output?.message ?? json.message,
            modelName: entry?.name,
          }),
        );
        return null;
      }
      const outputs: string[] = [];
      for (let i = 0; i < images.length; i += 1) {
        outputs.push(await this.download(images[i] as string, `${input.taskId}-${i}.png`));
      }
      return { taskId: input.taskId, remoteTaskId: null, outputs, modelKey: input.modelKey, seed };
    };

    // wan2.6 新协议官方推荐同步；同步失败再回退异步
    if (entry?.syncFirst) {
      const synced = await trySync();
      if (synced) return toRef(synced);
      const { status, json } = await this.apiJsonWithRetry<SubmitResponse>(
        "POST",
        path,
        body,
        true,
      );
      const remoteTaskId = json.output?.task_id;
      if (status === 200 && remoteTaskId)
        return toRef({ taskId: input.taskId, remoteTaskId, modelKey: input.modelKey, seed });
      failures.push(
        friendlyDashScopeError("submit", {
          status,
          code: json.code,
          message: json.message,
          modelName: entry.name,
        }),
      );
      throw new Error(failures.join("；"));
    }

    // 其余模型异步优先；账号/模型不支持异步时回退同步（qwen-image-3.0 双通道）
    const { status, json } = await this.apiJsonWithRetry<SubmitResponse>("POST", path, body, true);
    const remoteTaskId = json.output?.task_id;
    const msg = `${json.code ?? ""} ${json.message ?? ""}`;
    const asyncDenied = status !== 200 && /asynchronous/i.test(msg);
    if (!asyncDenied && (status !== 200 || !remoteTaskId)) {
      throw new Error(
        friendlyDashScopeError("submit", {
          status,
          code: json.code,
          message: json.message,
          modelName: entry?.name,
        }),
      );
    }
    if (asyncDenied) {
      failures.push(
        friendlyDashScopeError("submit", {
          status,
          code: json.code,
          message: json.message,
          modelName: entry?.name,
        }),
      );
      const synced = await trySync();
      if (!synced) throw new Error(failures.join("；"));
      return toRef(synced);
    }
    return toRef({
      taskId: input.taskId,
      remoteTaskId: remoteTaskId as string,
      modelKey: input.modelKey,
      seed,
    });
  }

  async poll(ref: ProviderRef): Promise<ProviderPollResult> {
    const payload = JSON.parse(ref.ref) as RefPayload;
    if (payload.outputs) return { status: "succeeded", outputs: payload.outputs };
    const { taskId, remoteTaskId } = payload;
    if (!remoteTaskId) return { status: "failed", error: "缺少远程任务 ID" };
    const { json } = await this.apiJson<PollResponse>("GET", `/api/v1/tasks/${remoteTaskId}`);
    const out = json.output;
    const st = out?.task_status;
    if (st === "PENDING") return { status: "pending" };
    if (st === "RUNNING") return { status: "running" };
    if (st === "SUCCEEDED") {
      // 视频任务：产物是 output.video_url（24h 有效），必须立即下载落盘成 mp4
      if (payload.kind === "video") {
        const videoUrl = out?.video_url;
        if (!videoUrl) return { status: "failed", error: "任务已成功但未返回 video_url" };
        return { status: "succeeded", outputs: [await this.download(videoUrl, `${taskId}-0.mp4`)] };
      }
      const images = (out?.choices ?? [])
        .map((c) => c.message?.content?.[0]?.image)
        .filter((x): x is string => Boolean(x));
      const outputs: string[] = [];
      for (let i = 0; i < images.length; i += 1) {
        outputs.push(await this.download(images[i] as string, `${taskId}-${i}.png`));
      }
      return { status: "succeeded", outputs };
    }
    if (st === "FAILED" || st === "CANCELED" || st === "UNKNOWN") {
      const modelName = payload.modelKey
        ? MODEL_REGISTRY.find((m) => m.modelKey === payload.modelKey)?.name
        : undefined;
      return {
        status: "failed",
        error: friendlyDashScopeError("poll", {
          code: out?.code ?? json.code,
          message: out?.message ?? json.message,
          modelName,
        }),
      };
    }
    return { status: "running" };
  }
}
