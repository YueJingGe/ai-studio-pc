import fs from "node:fs";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { AssetListQuery, type AssetView } from "@ai-studio/contracts";
import { and, desc, eq, like } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { assets, tasks, workflowNodeRuns } from "../db/schema.js";

export function assetsRoute(
  app: FastifyInstance,
  db: Db,
  storageDir: string,
  persist: () => void,
): void {
  app.get("/api/assets", async (request, reply) => {
    const parsed = AssetListQuery.safeParse(request.query);
    if (!parsed.success) {
      return reply.status(400).send({
        code: "VALIDATION_ERROR",
        message: "query 校验失败",
        requestId: request.id,
        details: parsed.error.issues,
      });
    }
    const rows = parsed.data.type
      ? db
          .select()
          .from(assets)
          .where(eq(assets.type, parsed.data.type))
          .orderBy(desc(assets.createdAt))
          .all()
      : db.select().from(assets).orderBy(desc(assets.createdAt)).all();
    const list: AssetView[] = rows.map((r) => ({
      id: r.id,
      type: r.type as AssetView["type"],
      url: r.url,
      taskId: r.taskId,
      modelKey: r.modelKey,
      createdAt: r.createdAt,
    }));
    return { assets: list };
  });

  app.delete("/api/assets/:id", async (request, reply) => {
    const { id } = request.params as { id: string };
    const row = db.select().from(assets).where(eq(assets.id, id)).all()[0];
    if (!row) {
      return reply
        .status(404)
        .send({ code: "ASSET_NOT_FOUND", message: `资产不存在: ${id}`, requestId: request.id });
    }
    db.delete(assets).where(eq(assets.id, id)).run();
    // 同一任务已无同 URL 的资产时，才清理任务与运行历史中的产物引用
    // （mock 产物 URL 会在多个任务间复用，不能按全局引用数判断）
    const owned = db
      .select()
      .from(assets)
      .where(and(eq(assets.taskId, row.taskId), eq(assets.url, row.url)))
      .all().length;
    if (owned === 0) {
      // 同步任务产物：AI 生成页的任务卡不再展示已删除的资产
      const task = db.select().from(tasks).where(eq(tasks.id, row.taskId)).all()[0];
      if (task) {
        const outputs = JSON.parse(task.outputsJson) as string[];
        const next = outputs.filter((u) => u !== row.url);
        if (next.length !== outputs.length) {
          db.update(tasks)
            .set({ outputsJson: JSON.stringify(next), updatedAt: Date.now() })
            .where(eq(tasks.id, task.id))
            .run();
        }
      }
      // 同步工作流节点产物：运行历史里不再展示已删除的资产
      const nodeRuns = db
        .select()
        .from(workflowNodeRuns)
        .where(
          and(
            eq(workflowNodeRuns.taskId, row.taskId),
            like(workflowNodeRuns.outputsJson, `%${row.url}%`),
          ),
        )
        .all();
      for (const nodeRun of nodeRuns) {
        const outputs = JSON.parse(nodeRun.outputsJson) as string[];
        const next = outputs.filter((u) => u !== row.url);
        if (next.length === outputs.length) continue;
        db.update(workflowNodeRuns)
          .set({ outputsJson: JSON.stringify(next), updatedAt: Date.now() })
          .where(
            and(
              eq(workflowNodeRuns.runId, nodeRun.runId),
              eq(workflowNodeRuns.nodeId, nodeRun.nodeId),
            ),
          )
          .run();
      }
    }
    const remaining = db.select().from(assets).where(eq(assets.url, row.url)).all().length;
    if (remaining === 0 && row.url.startsWith("/static/")) {
      try {
        fs.unlinkSync(path.join(storageDir, row.url.replace("/static/", "")));
      } catch {
        /* 文件不存在忽略 */
      }
    }
    persist();
    return { ok: true };
  });
}
