import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { createDb } from "../src/db/client.js";
import { assets, models, tasks } from "../src/db/schema.js";
import { assetTypeOf, runTask } from "../src/engine/runner.js";
import type { ProviderAdapter } from "../src/providers/base.js";

/** 立即成功的 provider：单测只关心资产类型，不需要 mock 的人工延迟 */
const instant: ProviderAdapter = {
  name: "instant",
  submit: async (input) => ({ provider: "instant", ref: input.taskId }),
  poll: async () => ({ status: "succeeded", outputs: ["/static/generated/x.png"] }),
};

async function seed(dir: string) {
  const studio = await createDb(path.join(dir, "studio.db"));
  const rows = [
    { modelKey: "vid-x", type: "video" }, // 名字不含 wan，但类型是 video
    { modelKey: "wan-image-x", type: "image" }, // 名字以 wan 开头，但类型是 image
  ];
  for (const r of rows) {
    studio.db
      .insert(models)
      .values({
        modelKey: r.modelKey,
        name: r.modelKey,
        type: r.type,
        desc: "t",
        tag: null,
        price: 1,
        capabilitiesJson: JSON.stringify({ supportsPrompt: true, requiresInputs: [] }),
        paramsJson: JSON.stringify({ sizes: ["1K"], ratios: ["1:1"], maxCount: 1 }),
      })
      .run();
  }
  studio.persist();
  return studio;
}

async function runOne(studio: Awaited<ReturnType<typeof seed>>, id: string, modelKey: string) {
  const now = Date.now();
  studio.db
    .insert(tasks)
    .values({
      id,
      modelKey,
      status: "pending",
      prompt: "p",
      paramsJson: JSON.stringify({ size: "1K", ratio: "1:1", count: 1 }),
      refImagesJson: "[]",
      outputsJson: "[]",
      credit: 0,
      error: null,
      providerRefJson: null,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  await runTask({ ...studio, providers: new Map([["mock", instant]]) }, id, instant.name);
  return studio.db.select().from(assets).where(eq(assets.taskId, id)).all();
}

it("资产类型取自模型注册表 type，而非 modelKey 前缀", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aistudio-asset-type-"));
  const studio = await seed(dir);
  try {
    expect(assetTypeOf(studio.db, "vid-x")).toBe("video");
    expect(assetTypeOf(studio.db, "wan-image-x")).toBe("image");
    // 注册表缺失时兜底 image
    expect(assetTypeOf(studio.db, "unknown-model")).toBe("image");

    const videoAssets = await runOne(studio, "t-video", "vid-x");
    expect(videoAssets).toHaveLength(1);
    expect(videoAssets[0]?.type).toBe("video");

    const imageAssets = await runOne(studio, "t-image", "wan-image-x");
    expect(imageAssets).toHaveLength(1);
    expect(imageAssets[0]?.type).toBe("image");
  } finally {
    studio.sqlite.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
