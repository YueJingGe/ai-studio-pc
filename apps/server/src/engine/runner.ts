import { eq } from "drizzle-orm";
import { ModelType, type AssetType, type ProviderKey, type TaskView } from "@ai-studio/contracts";
import type { Db } from "../db/client.js";
import { assets, models, quotas, tasks } from "../db/schema.js";
import type { ProviderRef } from "../providers/base.js";
import { MODEL_REGISTRY } from "../config/modelRegistry.js";
import { providerByName, type ProviderMap } from "../providers/registry.js";
import { quotaUnitsOf } from "./quotaUnits.js";
import { assertTransition, isTerminal } from "./stateMachine.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface RunnerDeps {
  db: Db;
  providers: ProviderMap;
  persist: () => void;
}

function rowToView(row: typeof tasks.$inferSelect): TaskView {
  return {
    id: row.id,
    modelKey: row.modelKey,
    status: row.status as TaskView["status"],
    prompt: row.prompt,
    params: JSON.parse(row.paramsJson) as TaskView["params"],
    refImages: JSON.parse(row.refImagesJson) as string[],
    refMedia: (row.refMediaJson ? JSON.parse(row.refMediaJson) : []) as TaskView["refMedia"],
    outputs: JSON.parse(row.outputsJson) as string[],
    credit: row.credit,
    error: row.error,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function getTaskView(db: Db, id: string): TaskView | null {
  const row = db.select().from(tasks).where(eq(tasks.id, id)).all()[0];
  return row ? rowToView(row) : null;
}

/** 免费额度退回：提交时已扣，任务终态失败时按同样单位退（视频按秒、图片按张，封顶 total） */
function refundQuota(db: Db, modelKey: string, paramsJson: string): void {
  const entry = MODEL_REGISTRY.find((m) => m.modelKey === modelKey);
  if (!entry?.quota) return;
  const q = db.select().from(quotas).where(eq(quotas.modelKey, modelKey)).all()[0];
  if (!q) return;
  const units = quotaUnitsOf(
    entry,
    JSON.parse(paramsJson) as { count?: number; duration?: number },
  );
  db.update(quotas)
    .set({ remaining: Math.min(entry.quota.total, q.remaining + units) })
    .where(eq(quotas.modelKey, modelKey))
    .run();
}

/** 资产类型取自模型注册表 type（缺失兜底 image）；不再靠 modelKey 前缀猜 */
export function assetTypeOf(db: Db, modelKey: string): AssetType {
  const modelRow = db.select().from(models).where(eq(models.modelKey, modelKey)).all()[0];
  const parsed = ModelType.safeParse(modelRow?.type);
  return parsed.success ? parsed.data : "image";
}

/** 非业务异常（断网/超时等）兜底为可读中文，避免任务卡直接晒 stack 类英文 */
function friendlyRuntimeError(message: string): string {
  if (
    /fetch failed|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|socket hang up|network/i.test(message)
  ) {
    return `网络异常，无法连接生成服务：请检查网络后重试（原始信息：${message.slice(0, 120)}）`;
  }
  return message;
}

/**
 * 任务执行：pending→running→(succeeded|failed)，成功时产出资产；任何异常都落 failed，绝不滞留 pending。
 * providerName 为路由提交时解析出的实例 name；poll 阶段按 ref.provider 回路由（历史任务不受影响）。
 */
export async function runTask(
  deps: RunnerDeps,
  taskId: string,
  providerName: string,
): Promise<void> {
  try {
    await runTaskInner(deps, taskId, providerName);
  } catch (e) {
    const { db, persist } = deps;
    const row = db.select().from(tasks).where(eq(tasks.id, taskId)).all()[0];
    if (row && !isTerminal(row.status as TaskView["status"])) {
      assertTransition(row.status as TaskView["status"], "failed");
      db.update(tasks)
        .set({
          status: "failed",
          error: friendlyRuntimeError(e instanceof Error ? e.message : String(e)),
          updatedAt: Date.now(),
        })
        .where(eq(tasks.id, taskId))
        .run();
      if (deps.providers.get(row.provider as ProviderKey)?.consumesQuota)
        refundQuota(db, row.modelKey, row.paramsJson);
      persist();
    }
  }
}

async function runTaskInner(deps: RunnerDeps, taskId: string, providerName: string): Promise<void> {
  const { db } = deps;
  const submitProvider = providerByName(deps.providers, providerName);
  if (!submitProvider) throw new Error(`provider 不可用: ${providerName}`);
  const row = db.select().from(tasks).where(eq(tasks.id, taskId)).all()[0];
  if (!row) throw new Error(`task not found: ${taskId}`);
  // 排队期间已被取消的终态任务：直接跳过，不再提交 provider
  if (isTerminal(row.status as TaskView["status"])) return;

  let ref: ProviderRef | null = row.providerRefJson
    ? (JSON.parse(row.providerRefJson) as ProviderRef)
    : null;

  if (!ref) {
    if (row.status === "pending") {
      assertTransition("pending", "running");
      db.update(tasks)
        .set({ status: "running", updatedAt: Date.now() })
        .where(eq(tasks.id, taskId))
        .run();
      deps.persist();
    }
    ref = await submitProvider.submit({
      taskId,
      modelKey: row.modelKey,
      prompt: row.prompt,
      params: JSON.parse(row.paramsJson) as TaskView["params"],
      refImages: JSON.parse(row.refImagesJson) as string[],
      refMedia: (row.refMediaJson ? JSON.parse(row.refMediaJson) : []) as TaskView["refMedia"],
    });
    db.update(tasks)
      .set({ status: "running", providerRefJson: JSON.stringify(ref), updatedAt: Date.now() })
      .where(eq(tasks.id, taskId))
      .run();
    deps.persist();
  } else if (row.status === "pending") {
    db.update(tasks)
      .set({ status: "running", updatedAt: Date.now() })
      .where(eq(tasks.id, taskId))
      .run();
    deps.persist();
  }

  // ref.provider 为 submit 时写入的实例 name；缺失（极端历史数据）回退提交通道
  const pollProvider = providerByName(deps.providers, ref.provider) ?? submitProvider;
  const pollInterval = pollProvider.pollIntervalMs ?? 250;
  for (;;) {
    // 外部取消（POST /api/tasks/:id/cancel）优先：立刻停轮询，不覆盖终态、不产出资产
    const live = db.select().from(tasks).where(eq(tasks.id, taskId)).all()[0];
    if (!live || isTerminal(live.status as TaskView["status"])) return;
    const from = (live.status === "pending" ? "running" : live.status) as TaskView["status"];
    const result = await pollProvider.poll(ref);
    if (result.status === "pending" || result.status === "running") {
      await sleep(pollInterval);
      continue;
    }
    const now = Date.now();
    if (result.status === "succeeded") {
      // 防御：某些同步接口会以 200 返回空内容，此时不能标记成功（否则卡片显示「已成功」却无产物）
      if (result.outputs.length === 0) {
        assertTransition(from, "failed");
        db.update(tasks)
          .set({
            status: "failed",
            error: "生成服务返回成功但没有产物，请调整参数后重试",
            updatedAt: now,
          })
          .where(eq(tasks.id, taskId))
          .run();
        if (deps.providers.get(row.provider as ProviderKey)?.consumesQuota)
          refundQuota(db, row.modelKey, row.paramsJson);
        deps.persist();
        return;
      }
      assertTransition(from, "succeeded");
      db.update(tasks)
        .set({
          status: "succeeded",
          outputsJson: JSON.stringify(result.outputs),
          error: null,
          updatedAt: now,
        })
        .where(eq(tasks.id, taskId))
        .run();
      const assetType = assetTypeOf(db, row.modelKey);
      result.outputs.forEach((url, i) => {
        db.insert(assets)
          .values({
            id: `${taskId}-out-${i}`,
            type: assetType,
            url,
            taskId,
            modelKey: row.modelKey,
            createdAt: now,
          })
          .run();
      });
      deps.persist();
      return;
    }
    assertTransition(from, "failed");
    db.update(tasks)
      .set({ status: "failed", error: result.error, updatedAt: now })
      .where(eq(tasks.id, taskId))
      .run();
    if (deps.providers.get(row.provider as ProviderKey)?.consumesQuota)
      refundQuota(db, row.modelKey, row.paramsJson);
    deps.persist();
    return;
  }
}

export { isTerminal };
