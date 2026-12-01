import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createDb } from "../src/db/client.js";
import { models, quotas, tasks } from "../src/db/schema.js";
import { InProcessQueue } from "../src/engine/queue.js";
import { runTask } from "../src/engine/runner.js";
import type { ProviderAdapter } from "../src/providers/base.js";
import { MockProvider } from "../src/providers/mock.js";

async function setup(remaining = 8) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aistudio-quota-"));
  quotaEnv.STORAGE_DIR = path.join(dir, "storage");
  quotaEnv.DATA_DIR = dir;
  const { db, persist } = await createDb(path.join(dir, "studio.db"));
  db.insert(models)
    .values({
      modelKey: "qwen-image-2.1-pro",
      name: "Qwen-Image-2.1-Pro",
      type: "image",
      desc: "t",
      tag: null,
      price: 1,
      capabilitiesJson: JSON.stringify({ supportsPrompt: true, requiresInputs: [] }),
      paramsJson: JSON.stringify({ sizes: ["1K"], ratios: ["1:1"], maxCount: 4 }),
    })
    .run();
  db.insert(quotas).values({ modelKey: "qwen-image-2.1-pro", remaining }).run();
  return { dir, db, persist };
}

const quotaEnv: Record<string, string | number> = { PORT: 0, HOST: "127.0.0.1" };

/** 视频模型：额度单位是秒，用于验证按 duration 而不是按 count 扣减 */
async function setupVideo(remaining = 50) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aistudio-quota-video-"));
  quotaEnv.STORAGE_DIR = path.join(dir, "storage");
  quotaEnv.DATA_DIR = dir;
  const { db, persist } = await createDb(path.join(dir, "studio.db"));
  db.insert(models)
    .values({
      modelKey: "wan22-i2v-flash",
      name: "Wan2.2-I2V-Flash",
      type: "video",
      desc: "t",
      tag: null,
      price: 0,
      capabilitiesJson: JSON.stringify({ supportsPrompt: true, requiresInputs: ["image"] }),
      paramsJson: JSON.stringify({
        sizes: ["480P"],
        ratios: ["自适应"],
        maxCount: 1,
        durations: [5],
      }),
    })
    .run();
  db.insert(quotas).values({ modelKey: "wan22-i2v-flash", remaining }).run();
  return { dir, db, persist };
}

describe("免费额度自记账", () => {
  it("真实通道提交即按 count 扣减", async () => {
    const { dir, db, persist } = await setup(8);
    const provider: ProviderAdapter = {
      name: "dashscope",
      consumesQuota: true,
      submit: async () => ({ provider: "dashscope", ref: "r" }),
      poll: async () => ({ status: "pending" }),
    };
    const app = await buildApp({
      env: { ...quotaEnv } as never,
      db,
      providers: new Map([["dashscope", provider]]),
      queue: new InProcessQueue(2),
      persist,
    });
    const res = await app.inject({
      method: "POST",
      url: "/api/tasks",
      payload: {
        modelKey: "qwen-image-2.1-pro",
        prompt: "p",
        params: { size: "1K", ratio: "1:1", count: 2 },
        provider: "dashscope",
      },
    });
    expect(res.statusCode).toBe(202);
    expect(db.select().from(quotas).all()[0]?.remaining).toBe(6);
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("mock 通道提交不扣减", async () => {
    const { dir, db, persist } = await setup(8);
    const app = await buildApp({
      env: { ...quotaEnv } as never,
      db,
      providers: new Map([["mock", new MockProvider()]]),
      queue: new InProcessQueue(2),
      persist,
    });
    const res = await app.inject({
      method: "POST",
      url: "/api/tasks",
      payload: {
        modelKey: "qwen-image-2.1-pro",
        prompt: "p",
        params: { size: "1K", ratio: "1:1", count: 2 },
        provider: "mock",
      },
    });
    expect(res.statusCode).toBe(202);
    expect(db.select().from(quotas).all()[0]?.remaining).toBe(8);
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("真实通道任务失败退回额度", async () => {
    const { dir, db, persist } = await setup(6); // 模拟提交时已扣到 6
    const provider: ProviderAdapter = {
      name: "dashscope",
      consumesQuota: true,
      submit: async () => {
        throw new Error("boom");
      },
      poll: async () => ({ status: "pending" }),
    };
    const now = Date.now();
    db.insert(tasks)
      .values({
        id: "fail1",
        modelKey: "qwen-image-2.1-pro",
        provider: "dashscope",
        status: "pending",
        prompt: "p",
        paramsJson: JSON.stringify({ size: "1K", ratio: "1:1", count: 2 }),
        refImagesJson: "[]",
        outputsJson: "[]",
        credit: 0,
        error: null,
        providerRefJson: null,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    await runTask(
      { db, providers: new Map([["dashscope", provider]]), persist },
      "fail1",
      "dashscope",
    );
    expect(db.select().from(tasks).all()[0]?.status).toBe("failed");
    expect(db.select().from(quotas).all()[0]?.remaining).toBe(8);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("视频按秒扣减：5s 扣 5 秒额度", async () => {
    const { dir, db, persist } = await setupVideo(50);
    const provider: ProviderAdapter = {
      name: "dashscope",
      consumesQuota: true,
      submit: async () => ({ provider: "dashscope", ref: "r" }),
      poll: async () => ({ status: "pending" }),
    };
    const app = await buildApp({
      env: { ...quotaEnv } as never,
      db,
      providers: new Map([["dashscope", provider]]),
      queue: new InProcessQueue(2),
      persist,
    });
    const res = await app.inject({
      method: "POST",
      url: "/api/tasks",
      payload: {
        modelKey: "wan22-i2v-flash",
        prompt: "p",
        params: { size: "480P", ratio: "自适应", count: 1, duration: 5 },
        refMedia: [{ kind: "first_frame", url: "/static/uploads/a.png" }],
        provider: "dashscope",
      },
    });
    expect(res.statusCode).toBe(202);
    expect(db.select().from(quotas).all()[0]?.remaining).toBe(45);
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("视频失败按秒退回：5s 失败退回 5 秒", async () => {
    const { dir, db, persist } = await setupVideo(45);
    const provider: ProviderAdapter = {
      name: "dashscope",
      consumesQuota: true,
      submit: async () => {
        throw new Error("boom");
      },
      poll: async () => ({ status: "pending" }),
    };
    const now = Date.now();
    db.insert(tasks)
      .values({
        id: "failv1",
        modelKey: "wan22-i2v-flash",
        provider: "dashscope",
        status: "pending",
        prompt: "p",
        paramsJson: JSON.stringify({ size: "480P", ratio: "自适应", count: 1, duration: 5 }),
        refImagesJson: "[]",
        outputsJson: "[]",
        credit: 0,
        error: null,
        providerRefJson: null,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    await runTask(
      { db, providers: new Map([["dashscope", provider]]), persist },
      "failv1",
      "dashscope",
    );
    expect(db.select().from(tasks).all()[0]?.status).toBe("failed");
    expect(db.select().from(quotas).all()[0]?.remaining).toBe(50);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
