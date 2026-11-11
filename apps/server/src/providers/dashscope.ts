import fs from "node:fs";
import path from "node:path";
import type { CreateTaskInput } from "@ai-studio/contracts";
import type { ProviderAdapter, ProviderPollResult, ProviderRef } from "./base.js";
import { MODEL_REGISTRY, providerModelFor } from "../config/modelRegistry.js";
import { Cassette, type CassetteMode } from "./cassette.js";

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
}

/** size(1K/2K) × ratio → qwen-image 像素（16 的倍数，边长 ≤2048） */
const SIZE_MAP: Record<string, Record<string, string>> = {
  "1K": { "1:1": "1024*1024", "3:4": "960*1280", "4:3": "1280*960", "9:16": "720*1280", "16:9": "1280*720", 原始: "1024*1024" },
  "2K": { "1:1": "2048*2048", "3:4": "1536*2048", "4:3": "2048*1536", "9:16": "1152*2048", "16:9": "2048*1152", 原始: "2048*2048" },
};

/** wan2.6-t2i（万象 V2 新协议）：总像素须落在 [1280*1280, 1440*1440]；1K 取官方推荐值，2K 钳到上限档 */
const WAN26_SIZE_MAP: Record<string, Record<string, string>> = {
  "1K": { "1:1": "1280*1280", "3:4": "1104*1472", "4:3": "1472*1104", "9:16": "960*1696", "16:9": "1696*960", 原始: "1280*1280" },
  "2K": { "1:1": "1440*1440", "3:4": "1200*1600", "4:3": "1600*1200", "9:16": "1088*1904", "16:9": "1904*1088", 原始: "1440*1440" },
};

export function pixelsFor(size: string, ratio: string, table: "qwen" | "wan26" = "qwen"): string {
  const map = table === "wan26" ? WAN26_SIZE_MAP : SIZE_MAP;
  return map[size]?.[ratio] ?? (table === "wan26" ? "1280*1280" : "1024*1024");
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
  private readonly cassette: Cassette;

  constructor(private readonly opts: DashScopeOptions) {
    if (!opts.apiKey) throw new Error("DashScopeProvider 需要 DASHSCOPE_API_KEY");
    this.name = opts.name ?? "dashscope";
    this.cassette = new Cassette(opts.cassetteDir, opts.cassetteMode);
  }

  private async apiJson<T>(method: "GET" | "POST", apiPath: string, body?: unknown, asyncHeader = true): Promise<{ status: number; json: T }> {
    const key = this.cassette.keyFor(method, apiPath, { body: body ?? null, asyncHeader });
    if (this.cassette.mode === "replay") {
      const entry = this.cassette.find(key);
      if (!entry || entry.response.json === undefined) throw new Error(`cassette miss: ${method} ${apiPath} (${key})`);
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
      this.cassette.save({ key, request: { method, path: apiPath, body: { body: body ?? null, asyncHeader } }, response: { status: res.status, json } });
    }
    return { status: res.status, json };
  }

  /** Throttling.* / 429 退避重试（wan 系列 QPS 低，异步被拒后立即补打易自限流） */
  private async apiJsonWithRetry<T>(method: "GET" | "POST", apiPath: string, body?: unknown, asyncHeader = true): Promise<{ status: number; json: T }> {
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
      if (!res.ok) throw new Error(`下载生成图失败: ${res.status}`);
      buf = Buffer.from(await res.arrayBuffer());
      if (this.cassette.mode === "record") {
        this.cassette.save({ key, request: { method: "GET", path: url, body: null }, response: { status: res.status, blob: buf.toString("base64") } });
      }
    }
    const dir = path.join(this.opts.storageDir, "generated");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, destName), buf);
    return `/static/generated/${destName}`;
  }

  /** 本地 /static/ 参考图转 base64 data URI（百炼无法回访 localhost） */
  private toDataUri(url: string): string {
    if (url.startsWith("data:")) return url;
    if (!url.startsWith("/static/")) return url; // 公网 URL 直传
    const ext = path.extname(url).toLowerCase();
    const mime = ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" : null;
    if (!mime) throw new Error(`参考图仅支持 png/jpg/webp（收到 ${ext || "未知"} 格式）`);
    const file = path.join(this.opts.storageDir, url.replace("/static/", ""));
    return `data:${mime};base64,${fs.readFileSync(file).toString("base64")}`;
  }

  async submit(input: CreateTaskInput & { taskId: string }): Promise<ProviderRef> {
    const content: { text?: string; image?: string }[] = [];
    for (const u of input.refImages ?? []) content.push({ image: this.toDataUri(u) });
    if (input.prompt) content.push({ text: input.prompt });
    if (content.length === 0) throw new Error("提示词与参考图至少提供一项");
    const entry = MODEL_REGISTRY.find((m) => m.modelKey === input.modelKey);
    const body = {
      model: providerModelFor(input.modelKey),
      input: { messages: [{ role: "user", content }] },
      parameters: {
        size: pixelsFor(input.params.size, input.params.ratio, entry?.sizeTable ?? "qwen"),
        n: input.params.count,
        prompt_extend: false,
        seed: 42,
      },
    };
    const path = "/api/v1/services/aigc/multimodal-generation/generation";
    const failures: string[] = [];
    const toRef = (payload: RefPayload): ProviderRef => ({ provider: this.name, ref: JSON.stringify(payload) });
    /** 同步调用并下载输出；失败记录阶段错误返回 null */
    const trySync = async (): Promise<RefPayload | null> => {
      const { status, json } = await this.apiJsonWithRetry<PollResponse>("POST", path, body, false);
      const images = this.extractImages(json);
      if (status !== 200 || images.length === 0) {
        failures.push(`sync: ${json.code ?? status} ${json.output?.message ?? json.message ?? ""}`.trim());
        return null;
      }
      const outputs: string[] = [];
      for (let i = 0; i < images.length; i += 1) {
        outputs.push(await this.download(images[i] as string, `${input.taskId}-${i}.png`));
      }
      return { taskId: input.taskId, remoteTaskId: null, outputs };
    };

    // wan2.6 新协议官方推荐同步；同步失败再回退异步
    if (entry?.syncFirst) {
      const synced = await trySync();
      if (synced) return toRef(synced);
      const { status, json } = await this.apiJsonWithRetry<SubmitResponse>("POST", path, body, true);
      const remoteTaskId = json.output?.task_id;
      if (status === 200 && remoteTaskId) return toRef({ taskId: input.taskId, remoteTaskId });
      failures.push(`async: ${json.code ?? status} ${json.message ?? ""}`.trim());
      throw new Error(`dashscope 调用失败: ${failures.join(" | ")}`);
    }

    // 其余模型异步优先；账号/模型不支持异步时回退同步（qwen-image-3.0 双通道）
    const { status, json } = await this.apiJsonWithRetry<SubmitResponse>("POST", path, body, true);
    const remoteTaskId = json.output?.task_id;
    const msg = `${json.code ?? ""} ${json.message ?? ""}`;
    const asyncDenied = status !== 200 && /asynchronous/i.test(msg);
    if (!asyncDenied && (status !== 200 || !remoteTaskId)) {
      throw new Error(`dashscope submit 失败: ${msg}`.trim());
    }
    if (asyncDenied) {
      failures.push(`async: ${msg}`.trim());
      const synced = await trySync();
      if (!synced) throw new Error(`dashscope 调用失败: ${failures.join(" | ")}`);
      return toRef(synced);
    }
    return toRef({ taskId: input.taskId, remoteTaskId: remoteTaskId as string });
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
      return { status: "failed", error: out?.message ?? json.code ?? String(st) };
    }
    return { status: "running" };
  }
}
