import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createDb } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";
import { assets, tasks, workflowNodeRuns } from "../src/db/schema.js";
import { InProcessQueue } from "../src/engine/queue.js";
import { MockProvider } from "../src/providers/mock.js";

const URL_A = "/static/generated/sync-a.png";
const URL_KEEP = "/static/generated/keep.png";
const URL_OTHER = "/static/generated/other.png";

it("删除资产同步清理任务产物与工作流节点产物", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aistudio-assets-"));
  const studio = await createDb(path.join(dir, "studio.db"));
  seedDatabase(studio.db);
  const app = await buildApp({
    env: {
      PORT: 0,
      HOST: "127.0.0.1",
      PROVIDER_MOCK: "mock",
      PROVIDER_DASHSCOPE: "dashscope",
      DATA_DIR: dir,
      STORAGE_DIR: path.join(dir, "storage"),
      DASHSCOPE_BASE_URL: "https://dashscope.aliyuncs.com",
      CASSETTE_MODE: "off",
      CASSETTE_DIR: path.join(dir, "cassettes"),
    } as never,
    db: studio.db,
    providers: new Map([["mock", new MockProvider()]]),
    queue: new InProcessQueue(1),
    persist: studio.persist,
  });

  try {
    const now = Date.now();
    studio.db
      .insert(tasks)
      .values({
        id: "task-sync",
        modelKey: "qwen-image-2.1-pro",
        status: "succeeded",
        prompt: "同步用例",
        paramsJson: JSON.stringify({ size: "1K", ratio: "1:1", count: 1 }),
        refImagesJson: "[]",
        outputsJson: JSON.stringify([URL_A, URL_KEEP]),
        credit: 0,
        error: null,
        providerRefJson: null,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    studio.db
      .insert(assets)
      .values({
        id: "asset-a",
        type: "image",
        url: URL_A,
        taskId: "task-sync",
        modelKey: "qwen-image-2.1-pro",
        createdAt: now,
      })
      .run();
    studio.db
      .insert(workflowNodeRuns)
      .values([
        {
          runId: "run-1",
          nodeId: "node-a",
          status: "succeeded",
          taskId: "task-sync",
          outputsJson: JSON.stringify([URL_A]),
          error: null,
          updatedAt: now,
        },
        {
          runId: "run-1",
          nodeId: "node-b",
          status: "succeeded",
          taskId: null,
          outputsJson: JSON.stringify([URL_OTHER]),
          error: null,
          updatedAt: now,
        },
      ])
      .run();
    studio.persist();

    const res = await app.inject({ method: "DELETE", url: "/api/assets/asset-a" });
    expect(res.statusCode).toBe(200);

    const task = studio.db.select().from(tasks).where(eq(tasks.id, "task-sync")).all()[0];
    expect(JSON.parse(task!.outputsJson)).toEqual([URL_KEEP]);

    const nodeA = studio.db
      .select()
      .from(workflowNodeRuns)
      .where(and(eq(workflowNodeRuns.runId, "run-1"), eq(workflowNodeRuns.nodeId, "node-a")))
      .all()[0];
    expect(JSON.parse(nodeA!.outputsJson)).toEqual([]);

    const nodeB = studio.db
      .select()
      .from(workflowNodeRuns)
      .where(and(eq(workflowNodeRuns.runId, "run-1"), eq(workflowNodeRuns.nodeId, "node-b")))
      .all()[0];
    expect(JSON.parse(nodeB!.outputsJson)).toEqual([URL_OTHER]);
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
