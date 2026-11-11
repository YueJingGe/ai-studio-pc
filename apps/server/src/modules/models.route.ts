import type { FastifyInstance } from "fastify";
import { ModelInfo } from "@ai-studio/contracts";
import { mockOnlyModelKeys } from "../config/modelRegistry.js";
import type { Db } from "../db/client.js";
import { models } from "../db/schema.js";

export function modelsRoute(app: FastifyInstance, db: Db): void {
  app.get("/api/models", async (request) => {
    // ?provider= 为前端当前执行通道；不带参数返回全量（结果区按 modelKey 回显名称用）
    const { provider } = request.query as { provider?: string };
    const hidden = provider && provider !== "mock" ? mockOnlyModelKeys() : new Set<string>();
    const rows = db.select().from(models).all().filter((r) => !hidden.has(r.modelKey));
    const list = rows.map((r) =>
      ModelInfo.parse({
        modelKey: r.modelKey,
        name: r.name,
        type: r.type,
        desc: r.desc,
        tag: r.tag ?? undefined,
        price: r.price,
        capabilities: JSON.parse(r.capabilitiesJson),
        params: JSON.parse(r.paramsJson),
      }),
    );
    return { models: list };
  });
}
