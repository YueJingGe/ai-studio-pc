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

/** 视频链路（mock）：参数/媒体位落库 → mp4 产出 → 资产按 video 入库 */
describe("video task integration (mock provider)", () => {
  it("提交视频任务并按 model type 产出 video 资产", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aistudio-video-"));
    const studio = await createDb(path.join(dir, "studio.db"));
    const { db, persist } = studio;

    // modelKey 与注册表一致：MockProvider 依据注册表 type 选择 mp4 素材池
    db.insert(models)
      .values({
        modelKey: "wan30-mock",
        name: "Wan 3.0 Video（Mock）",
        type: "video",
        desc: "test",
        tag: null,
        price: 15,
        capabilitiesJson: JSON.stringify({ supportsPrompt: true, requiresInputs: [] }),
        paramsJson: JSON.stringify({
          sizes: ["720P", "480P", "1080P"],
          ratios: ["自适应", "9:16"],
          maxCount: 1,
          durations: [3, 5, 10, 15],
          supportsAudio: true,
        }),
      })
      .run();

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
      providers: new Map([["mock", new MockProvider()]]),
      queue: new InProcessQueue(2),
      persist,
    });

    const created = await app.inject({
      method: "POST",
      url: "/api/tasks",
      payload: {
        modelKey: "wan30-mock",
        prompt: "一只小猫在月光下奔跑",
        params: { size: "720P", ratio: "自适应", count: 1, duration: 5, audio: true },
        refMedia: [{ kind: "reference_image", url: "/static/uploads/a.png" }],
      },
    });
    expect(created.statusCode).toBe(202);
    const task = (
      created.json() as {
        task: { id: string; status: string; params: { duration?: number }; refMedia: unknown[] };
      }
    ).task;
    expect(task.params.duration).toBe(5);
    expect(task.refMedia).toHaveLength(1);

    let status = task.status;
    for (let i = 0; i < 40 && status !== "succeeded" && status !== "failed"; i += 1) {
      await sleep(250);
      const res = await app.inject({ method: "GET", url: `/api/tasks/${task.id}` });
      status = (res.json() as { task: { status: string } }).task.status;
    }
    expect(status).toBe("succeeded");

    const detail = (await app.inject({ method: "GET", url: `/api/tasks/${task.id}` })).json() as {
      task: { outputs: string[] };
    };
    expect(detail.task.outputs).toHaveLength(1);
    expect(detail.task.outputs[0]).toMatch(/\.mp4$/);

    const videoAssets = (
      await app.inject({ method: "GET", url: "/api/assets?type=video" })
    ).json() as { assets: unknown[] };
    expect(videoAssets.assets).toHaveLength(1);
    const imageAssets = (
      await app.inject({ method: "GET", url: "/api/assets?type=image" })
    ).json() as { assets: unknown[] };
    expect(imageAssets.assets).toHaveLength(0);

    // 仅素材输入（无 prompt）也允许提交：首帧生成的最小输入
    const firstFrameOnly = await app.inject({
      method: "POST",
      url: "/api/tasks",
      payload: {
        modelKey: "wan30-mock",
        params: { size: "720P", ratio: "自适应", count: 1, duration: 3 },
        refMedia: [{ kind: "first_frame", url: "/static/uploads/first.png" }],
      },
    });
    expect(firstFrameOnly.statusCode).toBe(202);

    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("首帧模型：缺首帧/参数越档返回 400，合法首帧 202", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aistudio-video-i2v-"));
    const studio = await createDb(path.join(dir, "studio.db"));
    const { db, persist } = studio;
    // 真实可调用的万相图生视频能力：只吃首帧、仅 720P、固定 5 秒
    db.insert(models)
      .values({
        modelKey: "wanx21-i2v-plus",
        name: "Wanx2.1-I2V-Plus",
        type: "video",
        desc: "test",
        tag: null,
        price: 0,
        capabilitiesJson: JSON.stringify({ supportsPrompt: true, requiresInputs: ["image"] }),
        paramsJson: JSON.stringify({
          sizes: ["720P"],
          ratios: ["自适应"],
          maxCount: 1,
          durations: [5],
        }),
      })
      .run();
    // 全能参考能力：首帧与参考素材互斥
    db.insert(models)
      .values({
        modelKey: "wan30-mock",
        name: "Wan 3.0 Video（Mock）",
        type: "video",
        desc: "test",
        tag: null,
        price: 0,
        capabilitiesJson: JSON.stringify({ supportsPrompt: true, requiresInputs: [] }),
        paramsJson: JSON.stringify({
          sizes: ["720P"],
          ratios: ["自适应"],
          maxCount: 1,
          durations: [3, 5, 10, 15],
        }),
      })
      .run();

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
      providers: new Map([["mock", new MockProvider()]]),
      queue: new InProcessQueue(2),
      persist,
    });

    const missingFrame = await app.inject({
      method: "POST",
      url: "/api/tasks",
      payload: {
        modelKey: "wanx21-i2v-plus",
        prompt: "小猫跑",
        params: { size: "720P", ratio: "自适应", count: 1, duration: 5 },
      },
    });
    expect(missingFrame.statusCode).toBe(400);
    expect((missingFrame.json() as { code: string }).code).toBe("MISSING_REQUIRED_INPUT");

    const badSize = await app.inject({
      method: "POST",
      url: "/api/tasks",
      payload: {
        modelKey: "wanx21-i2v-plus",
        prompt: "小猫跑",
        params: { size: "1080P", ratio: "自适应", count: 1, duration: 5 },
        refMedia: [{ kind: "first_frame", url: "/static/uploads/first.png" }],
      },
    });
    expect(badSize.statusCode).toBe(400);
    expect((badSize.json() as { code: string }).code).toBe("PARAM_NOT_SUPPORTED");

    const mixedMedia = await app.inject({
      method: "POST",
      url: "/api/tasks",
      payload: {
        modelKey: "wan30-mock",
        prompt: "小猫跑",
        params: { size: "720P", ratio: "自适应", count: 1, duration: 5 },
        refMedia: [
          { kind: "first_frame", url: "/static/uploads/first.png" },
          { kind: "reference_image", url: "/static/uploads/ref.png" },
        ],
      },
    });
    // wan30-mock 已入库：首帧 + 参考图混用应被互斥规则拦下
    expect(mixedMedia.statusCode).toBe(400);
    expect((mixedMedia.json() as { code: string }).code).toBe("INVALID_MEDIA_COMBINATION");

    const ok = await app.inject({
      method: "POST",
      url: "/api/tasks",
      payload: {
        modelKey: "wanx21-i2v-plus",
        prompt: "小猫跑",
        params: { size: "720P", ratio: "自适应", count: 1, duration: 5 },
        refMedia: [{ kind: "first_frame", url: "/static/uploads/first.png" }],
      },
    });
    expect(ok.statusCode).toBe(202);
    const taskId = (ok.json() as { task: { id: string } }).task.id;
    let status = "pending";
    for (let i = 0; i < 20 && status !== "succeeded" && status !== "failed"; i += 1) {
      await sleep(250);
      status = (
        (await app.inject({ method: "GET", url: `/api/tasks/${taskId}` })).json() as {
          task: { status: string };
        }
      ).task.status;
    }
    expect(status).toBe("succeeded");

    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
