import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { CreateTaskInput, ProviderKey, TaskStatus, TaskView } from "@ai-studio/contracts";
import type { Db } from "../db/client.js";
import { models, quotas, tasks } from "../db/schema.js";
import type { InProcessQueue } from "./queue.js";
import { getTaskView, runTask } from "./runner.js";
import { quotaUnitsOf } from "./quotaUnits.js";
import { assertTransition, isTerminal } from "./stateMachine.js";
import { MODEL_REGISTRY } from "../config/modelRegistry.js";
import { providerByName, type ProviderMap } from "../providers/registry.js";
import type { ProviderRef } from "../providers/base.js";
import { validateTaskInput } from "../modules/taskValidation.js";

export interface TaskServiceDeps {
  db: Db;
  queue: InProcessQueue;
  providers: ProviderMap;
  persist: () => void;
}

export interface TaskServiceError {
  status: number;
  code: string;
  message: string;
}

export type CreateTaskOutcome = { ok: true; task: TaskView } | { ok: false; error: TaskServiceError };
export type CancelTaskOutcome = { ok: true; task: TaskView } | { ok: false; error: TaskServiceError };

export interface CreateTaskOptions {
  /** 任务来源：界面直连（默认）或工作流节点 */
  origin?: "direct" | "workflow";
  /** 工作流节点任务归属的运行 id */
  workflowRunId?: string | null;
}

/**
 * 任务创建的唯一入口：tasks 路由与工作流执行器共用。
 * 行为与响应语义完全一致（校验 → provider → 额度 → 落库 → 入队）。
 */
export function createTask(
  deps: TaskServiceDeps,
  rawInput: CreateTaskInput,
  opts: CreateTaskOptions = {},
): CreateTaskOutcome {
  const input = { ...rawInput, prompt: rawInput.prompt ?? "" };
  if (
    !input.prompt.trim() &&
    (input.refImages?.length ?? 0) === 0 &&
    (input.refMedia?.length ?? 0) === 0
  ) {
    return {
      ok: false,
      error: { status: 400, code: "EMPTY_INPUT", message: "提示词与参考内容至少提供一项" },
    };
  }
  // 执行通道：payload.provider（缺省 mock）→ 启动时构建的实例；未构建（如 dashscope 缺 key）直接 400
  const providerKey = input.provider ?? "mock";
  const provider = deps.providers.get(providerKey);
  if (!provider) {
    return {
      ok: false,
      error: {
        status: 400,
        code: "PROVIDER_UNAVAILABLE",
        message:
          providerKey === "dashscope"
            ? "dashscope 不可用：服务端未配置 DASHSCOPE_API_KEY"
            : `provider 不可用: ${providerKey}`,
      },
    };
  }
  const entry = MODEL_REGISTRY.find((m) => m.modelKey === input.modelKey);
  // mockOnly 模型（如动作模仿）真实网关不存在：提前拦下，避免扣费后才报 Model not exist
  if (providerKey !== "mock" && entry?.mockOnly) {
    return {
      ok: false,
      error: {
        status: 400,
        code: "MODEL_UNAVAILABLE",
        message: `${entry.name} 仅支持演示通道（mock），请切换执行通道后重试`,
      },
    };
  }
  const model = deps.db.select().from(models).where(eq(models.modelKey, input.modelKey)).all()[0];
  if (!model) {
    return {
      ok: false,
      error: {
        status: 404,
        code: "MODEL_NOT_FOUND",
        message: `模型不存在: ${input.modelKey}`,
      },
    };
  }
  // 参数档位与素材位校验：绕过界面直接打接口（真实通道会真扣费）时兜底；
  // 真实通道额外要求参考视频/音频为公网 URL（官方不支持 base64）
  const issue = validateTaskInput(model, input, {
    requirePublicMediaUrls: providerKey === "dashscope",
  });
  if (issue) return { ok: false, error: { status: 400, code: issue.code, message: issue.message } };

  // 免费额度自记账：真实通道提交即扣（失败/未提交取消时退回）；视频按秒、图片按张
  if (provider.consumesQuota && entry?.quota) {
    const q = deps.db.select().from(quotas).where(eq(quotas.modelKey, input.modelKey)).all()[0];
    if (q) {
      const units = quotaUnitsOf(entry, input.params);
      deps.db
        .update(quotas)
        .set({ remaining: Math.max(0, q.remaining - units) })
        .where(eq(quotas.modelKey, input.modelKey))
        .run();
    }
  }

  const now = Date.now();
  const id = randomUUID();
  deps.db
    .insert(tasks)
    .values({
      id,
      modelKey: input.modelKey,
      provider: providerKey,
      status: "pending",
      prompt: input.prompt,
      paramsJson: JSON.stringify(input.params),
      refImagesJson: JSON.stringify(input.refImages ?? []),
      refMediaJson: JSON.stringify(input.refMedia ?? []),
      outputsJson: "[]",
      credit: 0, // 积分逻辑已按需求移除（P2 再议）
      error: null,
      providerRefJson: null,
      origin: opts.origin ?? "direct",
      workflowRunId: opts.workflowRunId ?? null,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  deps.persist();
  deps.queue.push(() =>
    runTask({ db: deps.db, providers: deps.providers, persist: deps.persist }, id, provider.name),
  );
  const view = getTaskView(deps.db, id);
  if (!view) {
    return {
      ok: false,
      error: { status: 500, code: "TASK_CREATE_FAILED", message: "任务创建后读取失败" },
    };
  }
  return { ok: true, task: view };
}

/** 取消任务：仅非终态可取消；runner 每轮轮询前会读到 canceled 并自行停手，provider.cancel 为尽力而为 */
export async function cancelTask(
  deps: TaskServiceDeps,
  id: string,
): Promise<CancelTaskOutcome> {
  const row = deps.db.select().from(tasks).where(eq(tasks.id, id)).all()[0];
  if (!row) {
    return {
      ok: false,
      error: { status: 404, code: "TASK_NOT_FOUND", message: `任务不存在: ${id}` },
    };
  }
  const status = row.status as TaskStatus;
  if (isTerminal(status)) {
    return {
      ok: false,
      error: {
        status: 409,
        code: "TASK_ALREADY_TERMINAL",
        message: `任务已处于终态(${status})，无法取消`,
      },
    };
  }
  assertTransition(status, "canceled");
  deps.db
    .update(tasks)
    .set({ status: "canceled", updatedAt: Date.now() })
    .where(eq(tasks.id, id))
    .run();
  // 尚未提交到 provider（无 ref）即取消：真实通道退回提交时扣的额度
  if (!row.providerRefJson) {
    const p = deps.providers.get(row.provider as ProviderKey);
    if (p?.consumesQuota) {
      const entry = MODEL_REGISTRY.find((m) => m.modelKey === row.modelKey);
      const q = deps.db.select().from(quotas).where(eq(quotas.modelKey, row.modelKey)).all()[0];
      if (entry?.quota && q) {
        const units = quotaUnitsOf(
          entry,
          JSON.parse(row.paramsJson) as { count?: number; duration?: number },
        );
        deps.db
          .update(quotas)
          .set({ remaining: Math.min(entry.quota.total, q.remaining + units) })
          .where(eq(quotas.modelKey, row.modelKey))
          .run();
      }
    }
  }
  deps.persist();
  if (row.providerRefJson) {
    const ref = JSON.parse(row.providerRefJson) as ProviderRef;
    const target = providerByName(deps.providers, ref.provider);
    if (target?.cancel) {
      try {
        await target.cancel(ref);
      } catch {
        /* 本地已置 canceled，provider 取消失败忽略 */
      }
    }
  }
  const view = getTaskView(deps.db, id);
  if (!view) {
    return {
      ok: false,
      error: { status: 500, code: "TASK_READ_FAILED", message: "取消后读取任务失败" },
    };
  }
  return { ok: true, task: view };
}
