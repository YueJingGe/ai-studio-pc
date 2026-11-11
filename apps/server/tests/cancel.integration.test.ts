import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createDb } from "../src/db/client.js";
import { models } from "../src/db/schema.js";
import { InProcessQueue } from "../src/engine/queue.js";
import { MockProvider } from "../src/providers/mock.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aistudio-cancel-"));
  const { db, persist, sqlite } = await createDb(path.join(dir, "studio.db"));
  db.insert(models)
    .values({
      modelKey: "qwen-image-2.1-pro",
      name: "Qwen-Image-2.1-Pro",
      type: "image",
      desc: "t",
      tag: "New",
      price: 1,
      capabilitiesJson: JSON.stringify({ supportsPrompt: true, requiresInputs: [] }),
      paramsJson: JSON.stringify({ sizes: ["1K"], ratios: ["1:1"], maxCount: 4 }),
    })
    .run();
  const provider = new MockProvider();
  const env = {
    PORT: 0,
    HOST: "127.0.0.1",
    PROVIDER: "mock",
    DATA_DIR: dir,
    STORAGE_DIR: path.join(dir, "storage"),
  } as const;
  const app = await buildApp({
    env: { ...env } as never,
    db,
    providers: new Map([["mock", provider]]),
    queue: new InProcessQueue(2),
    persist,
  });
  return { app, db, provider, sqlite, dir };
}

async function createTask(app: Awaited<ReturnType<typeof setup>>["app"], prompt: string) {
  const res = await app.inject({
    method: "POST",
    url: "/api/tasks",
    payload: {
      modelKey: "qwen-image-2.1-pro",
      prompt,
      params: { size: "1K", ratio: "1:1", count: 1 },
    },
  });
  expect(res.statusCode).toBe(202);
  return (res.json() as { task: { id: string; status: string } }).task;
}

async function statusOf(app: Awaited<ReturnType<typeof setup>>["app"], id: string) {
  const res = await app.inject({ method: "GET", url: `/api/tasks/${id}` });
  return (res.json() as { task: { status: string; outputs: string[] } }).task;
}

describe("任务取消链路", () => {
  it("运行中取消 → canceled；provider 收到 cancel；不产出资产；重复取消 409", async () => {
    const ctx = await setup();
    try {
      const task = await createTask(ctx.app, "取消我");
      const cancel = await ctx.app.inject({ method: "POST", url: `/api/tasks/${task.id}/cancel` });
      expect(cancel.statusCode).toBe(200);
      expect((cancel.json() as { task: { status: string } }).task.status).toBe("canceled");
      expect(ctx.provider.isCanceled(task.id)).toBe(true);

      const again = await ctx.app.inject({ method: "POST", url: `/api/tasks/${task.id}/cancel` });
      expect(again.statusCode).toBe(409);
      expect((again.json() as { code: string }).code).toBe("TASK_ALREADY_TERMINAL");

      // mock 本该在 ~1.8s 出图：取消后必须保持终态且零资产
      await sleep(2400);
      const after = await statusOf(ctx.app, task.id);
      expect(after.status).toBe("canceled");
      expect(after.outputs).toHaveLength(0);
      const assetsRes = await ctx.app.inject({ method: "GET", url: "/api/assets" });
      expect((assetsRes.json() as { assets: unknown[] }).assets).toHaveLength(0);
    } finally {
      await ctx.app.close();
      ctx.sqlite.close();
      fs.rmSync(ctx.dir, { recursive: true, force: true });
    }
  });

  it("已成功任务不可取消（409）；不存在的任务 404", async () => {
    const ctx = await setup();
    try {
      const task = await createTask(ctx.app, "跑完我");
      let status = task.status;
      for (let i = 0; i < 40 && status !== "succeeded" && status !== "failed"; i += 1) {
        await sleep(250);
        status = (await statusOf(ctx.app, task.id)).status;
      }
      expect(status).toBe("succeeded");

      const late = await ctx.app.inject({ method: "POST", url: `/api/tasks/${task.id}/cancel` });
      expect(late.statusCode).toBe(409);

      const missing = await ctx.app.inject({ method: "POST", url: "/api/tasks/nope/cancel" });
      expect(missing.statusCode).toBe(404);
      expect((missing.json() as { code: string }).code).toBe("TASK_NOT_FOUND");
    } finally {
      await ctx.app.close();
      ctx.sqlite.close();
      fs.rmSync(ctx.dir, { recursive: true, force: true });
    }
  });
});
