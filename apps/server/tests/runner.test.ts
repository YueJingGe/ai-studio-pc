import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { createDb } from "../src/db/client.js";
import { tasks } from "../src/db/schema.js";
import { getTaskView, runTask } from "../src/engine/runner.js";
import type { ProviderAdapter, ProviderRef } from "../src/providers/base.js";
import type { ProviderMap } from "../src/providers/registry.js";

it("模型提交尚未返回时，任务已经显示生成中并持久化", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aistudio-submit-"));
  const file = path.join(dir, "studio.db");
  const studio = await createDb(file);
  const now = Date.now();
  studio.db
    .insert(tasks)
    .values({
      id: "slow-submit",
      modelKey: "test-image",
      status: "pending",
      prompt: "一只猫",
      paramsJson: JSON.stringify({ size: "1K", ratio: "1:1", count: 1 }),
      refImagesJson: "[]",
      outputsJson: "[]",
      credit: 0,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  let release!: (ref: ProviderRef) => void;
  const submitted = new Promise<ProviderRef>((resolve) => {
    release = resolve;
  });
  const provider: ProviderAdapter = {
    name: "test",
    submit: () => submitted,
    poll: async () => ({ status: "succeeded", outputs: [] }),
  };
  const providers: ProviderMap = new Map([["mock", provider]]);
  const execution = runTask({ ...studio, providers }, "slow-submit", provider.name);
  try {
    expect(getTaskView(studio.db, "slow-submit")?.status).toBe("running");
    const snapshot = await createDb(file);
    try {
      expect(getTaskView(snapshot.db, "slow-submit")?.status).toBe("running");
    } finally {
      snapshot.sqlite.close();
    }
  } finally {
    release({ provider: "test", ref: "test-ref" });
    await execution;
    studio.sqlite.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
