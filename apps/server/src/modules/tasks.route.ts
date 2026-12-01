import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { CreateTaskInput, type ProviderKey, type TaskStatus } from "@ai-studio/contracts";
import { desc, eq } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { assets, models, quotas, tasks } from "../db/schema.js";
import type { InProcessQueue } from "../engine/queue.js";
import { getTaskView, runTask } from "../engine/runner.js";
import { quotaUnitsOf } from "../engine/quotaUnits.js";
import { assertTransition, isTerminal } from "../engine/stateMachine.js";
import type { ProviderRef } from "../providers/base.js";
import { MODEL_REGISTRY } from "../config/modelRegistry.js";
import { providerByName, type ProviderMap } from "../providers/registry.js";
import { validateTaskInput } from "./taskValidation.js";

export interface TasksDeps {
  db: Db;
  queue: InProcessQueue;
  providers: ProviderMap;
  persist: () => void;
  storageDir: string;
}

function unlinkIfUnreferenced(deps: TasksDeps, url: string): void {
  if (!url.startsWith("/static/")) return;
  const remaining = deps.db.select().from(assets).where(eq(assets.url, url)).all().length;
  if (remaining > 0) return;
  const file = path.join(deps.storageDir, url.replace("/static/", ""));
  try {
    fs.unlinkSync(file);
  } catch {
    /* 文件不存在忽略 */
  }
}

export function tasksRoute(app: FastifyInstance, deps: TasksDeps): void {
  app.post("/api/tasks", async (request, reply) => {
    const parsed = CreateTaskInput.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        code: "VALIDATION_ERROR",
        message: "请求体校验失败",
        requestId: request.id,
        details: parsed.error.issues,
      });
    }
    const input = { ...parsed.data, prompt: parsed.data.prompt ?? "" };
    if (
      !input.prompt.trim() &&
      (input.refImages?.length ?? 0) === 0 &&
      (input.refMedia?.length ?? 0) === 0
    ) {
      return reply.status(400).send({
        code: "EMPTY_INPUT",
        message: "提示词与参考内容至少提供一项",
        requestId: request.id,
      });
    }
    // 执行通道：payload.provider（缺省 mock）→ 启动时构建的实例；未构建（如 dashscope 缺 key）直接 400
    const providerKey = input.provider ?? "mock";
    const provider = deps.providers.get(providerKey);
    if (!provider) {
      return reply.status(400).send({
        code: "PROVIDER_UNAVAILABLE",
        message:
          providerKey === "dashscope"
            ? "dashscope 不可用：服务端未配置 DASHSCOPE_API_KEY"
            : `provider 不可用: ${providerKey}`,
        requestId: request.id,
      });
    }
    const model = deps.db.select().from(models).where(eq(models.modelKey, input.modelKey)).all()[0];
    if (!model) {
      return reply.status(404).send({
        code: "MODEL_NOT_FOUND",
        message: `模型不存在: ${input.modelKey}`,
        requestId: request.id,
      });
    }
    // 参数档位与素材位校验：绕过界面直接打接口（真实通道会真扣费）时兜底；
    // 真实通道额外要求参考视频/音频为公网 URL（官方不支持 base64）
    const issue = validateTaskInput(model, input, {
      requirePublicMediaUrls: providerKey === "dashscope",
    });
    if (issue) {
      return reply
        .status(400)
        .send({ code: issue.code, message: issue.message, requestId: request.id });
    }
    // 免费额度自记账：真实通道提交即扣（失败/未提交取消时退回）；视频按秒、图片按张
    const quotaEntry = MODEL_REGISTRY.find((m) => m.modelKey === input.modelKey);
    if (provider.consumesQuota && quotaEntry?.quota) {
      const q = deps.db.select().from(quotas).where(eq(quotas.modelKey, input.modelKey)).all()[0];
      if (q) {
        const units = quotaUnitsOf(quotaEntry, input.params);
        deps.db
          .update(quotas)
          .set({ remaining: Math.max(0, q.remaining - units) })
          .where(eq(quotas.modelKey, input.modelKey))
          .run();
      }
    }
    const now = Date.now();
    const id = randomUUID();
    const credit = 0; // 积分逻辑已按需求移除（P2 再议）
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
        credit,
        error: null,
        providerRefJson: null,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    deps.persist();
    deps.queue.push(() =>
      runTask({ db: deps.db, providers: deps.providers, persist: deps.persist }, id, provider.name),
    );
    const view = getTaskView(deps.db, id);
    return reply.status(202).send({ task: view });
  });

  app.get("/api/tasks", async () => {
    const rows = deps.db.select().from(tasks).orderBy(desc(tasks.createdAt)).all();
    return {
      tasks: rows
        .map((r) => getTaskView(deps.db, r.id))
        .filter((v): v is NonNullable<typeof v> => v !== null),
    };
  });

  app.delete("/api/tasks/:id", async (request, reply) => {
    const { id } = request.params as { id: string };
    const row = deps.db.select().from(tasks).where(eq(tasks.id, id)).all()[0];
    if (!row) {
      return reply
        .status(404)
        .send({ code: "TASK_NOT_FOUND", message: `任务不存在: ${id}`, requestId: request.id });
    }
    const assetRows = deps.db.select().from(assets).where(eq(assets.taskId, id)).all();
    deps.db.delete(assets).where(eq(assets.taskId, id)).run();
    deps.db.delete(tasks).where(eq(tasks.id, id)).run();
    for (const a of assetRows) unlinkIfUnreferenced(deps, a.url);
    deps.persist();
    return { ok: true };
  });

  /** 取消任务：仅非终态可取消；runner 每轮轮询前会读到 canceled 并自行停手，provider.cancel 为尽力而为 */
  app.post("/api/tasks/:id/cancel", async (request, reply) => {
    const { id } = request.params as { id: string };
    const row = deps.db.select().from(tasks).where(eq(tasks.id, id)).all()[0];
    if (!row) {
      return reply
        .status(404)
        .send({ code: "TASK_NOT_FOUND", message: `任务不存在: ${id}`, requestId: request.id });
    }
    const status = row.status as TaskStatus;
    if (isTerminal(status)) {
      return reply
        .status(409)
        .send({
          code: "TASK_ALREADY_TERMINAL",
          message: `任务已处于终态(${status})，无法取消`,
          requestId: request.id,
        });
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
        } catch (e) {
          request.log.warn({ err: e }, "provider cancel 失败（本地已置 canceled，忽略）");
        }
      }
    }
    return { task: getTaskView(deps.db, id) };
  });

  app.get("/api/tasks/:id", async (request, reply) => {
    const { id } = request.params as { id: string };
    const view = getTaskView(deps.db, id);
    if (!view) {
      return reply
        .status(404)
        .send({ code: "TASK_NOT_FOUND", message: `任务不存在: ${id}`, requestId: request.id });
    }
    return { task: view };
  });
}
