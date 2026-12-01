import type { FastifyInstance } from "fastify";
import { ModelInfo } from "@ai-studio/contracts";
import { MODEL_REGISTRY, mockOnlyModelKeys } from "../config/modelRegistry.js";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { models, quotas } from "../db/schema.js";

export function modelsRoute(app: FastifyInstance, db: Db): void {
  app.get("/api/models", async (request) => {
    // ?provider= 为前端当前执行通道；不带参数返回全量（结果区按 modelKey 回显名称用）
    const { provider } = request.query as { provider?: string };
    const hidden = provider && provider !== "mock" ? mockOnlyModelKeys() : new Set<string>();
    // 注册表是唯一事实源：DB 里遗留的旧行（如已下架的 mock 占位模型）不再下发
    const registryKeys = new Set(MODEL_REGISTRY.map((m) => m.modelKey));
    const rows = db
      .select()
      .from(models)
      .all()
      .filter((r) => registryKeys.has(r.modelKey) && !hidden.has(r.modelKey));
    const list = rows.map((r) => {
      const entry = MODEL_REGISTRY.find((m) => m.modelKey === r.modelKey);
      const quotaRow = entry?.quota
        ? db.select().from(quotas).where(eq(quotas.modelKey, r.modelKey)).all()[0]
        : undefined;
      return ModelInfo.parse({
        modelKey: r.modelKey,
        name: r.name,
        type: r.type,
        desc: r.desc,
        tag: r.tag ?? undefined,
        price: r.price,
        capabilities: JSON.parse(r.capabilitiesJson),
        params: JSON.parse(r.paramsJson),
        quota: entry?.quota
          ? {
              remaining: quotaRow?.remaining ?? entry.quota.initialRemaining,
              total: entry.quota.total,
              expireAt: entry.quota.expireAt,
            }
          : undefined,
      });
    });
    return { models: list };
  });
}
