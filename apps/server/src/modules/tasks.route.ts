import fs from "node:fs";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { CreateTaskInput } from "@ai-studio/contracts";
import { desc, eq } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { assets, tasks } from "../db/schema.js";
import type { InProcessQueue } from "../engine/queue.js";
import { getTaskView } from "../engine/runner.js";
import { cancelTask, createTask } from "../engine/taskService.js";
import type { ProviderMap } from "../providers/registry.js";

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
    const outcome = createTask(deps, parsed.data);
    if (!outcome.ok) {
      return reply.status(outcome.error.status).send({
        code: outcome.error.code,
        message: outcome.error.message,
        requestId: request.id,
      });
    }
    return reply.status(202).send({ task: outcome.task });
  });

  app.get("/api/tasks", async (request) => {
    // 默认只下发展示用任务：工作流节点任务（origin=workflow）不污染 AI 生成页；?origin=all 可取全量
    const { origin } = request.query as { origin?: string };
    const rows =
      origin === "all"
        ? deps.db.select().from(tasks).orderBy(desc(tasks.createdAt)).all()
        : deps.db
            .select()
            .from(tasks)
            .where(eq(tasks.origin, "direct"))
            .orderBy(desc(tasks.createdAt))
            .all();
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

  app.post("/api/tasks/:id/cancel", async (request, reply) => {
    const { id } = request.params as { id: string };
    const outcome = await cancelTask(deps, id);
    if (!outcome.ok) {
      return reply.status(outcome.error.status).send({
        code: outcome.error.code,
        message: outcome.error.message,
        requestId: request.id,
      });
    }
    request.log.info({ taskId: id }, "task canceled");
    return { task: outcome.task };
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
