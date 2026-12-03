import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { DashScopeProvider, seedForTask } from "../src/providers/dashscope.js";

interface CapturedBody {
  input?: unknown;
  parameters?: { seed?: number; n?: number };
}

it("多图任务的 seed 互不相同，同一任务重试保持稳定", () => {
  const first = "591d32be-db03-4b95-804d-6405299fea5d";
  const second = "7fb7d4b1-20ec-4706-ba47-4e1fa8796d0c";
  // 同一任务重试必须复现同一结果（runner 重试不换图）
  expect(seedForTask(first)).toBe(seedForTask(first));
  // count 拆出来的不同任务必须拿到不同 seed，否则多图会是同一张
  expect(seedForTask(first)).not.toBe(seedForTask(second));
  // 官方 seed 取值范围 [0, 2147483647)
  for (const id of [first, second, "a", "b", ""]) {
    const value = seedForTask(id);
    expect(Number.isInteger(value)).toBe(true);
    expect(value).toBeGreaterThanOrEqual(0);
    expect(value).toBeLessThan(2147483647);
  }
});

/** 1x1 PNG（colorType=2 无 alpha）：既能当下载产物，也能当 i2v 首帧 */
const PNG_RGB = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC",
  "base64",
);

it("测试用 PNG 不带透明通道", () => {
  // colorType 位于 IHDR 第 25 字节；i2v 首帧要求 2/0，否则会被 opaquePngOnly 拦下
  expect(PNG_RGB[25]).toBe(2);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** 离线 stub：只记录请求体，不访问 DashScope（不消耗真实额度） */
function stubDashScope(bodies: CapturedBody[]): void {
  vi.stubGlobal("fetch", async (_url: string, init?: { method?: string; body?: string }) => {
    if (init?.method === "POST") {
      bodies.push(JSON.parse(init.body ?? "{}") as CapturedBody);
      return new Response(
        JSON.stringify({
          output: {
            task_id: "remote-task",
            choices: [{ message: { content: [{ image: "https://example.com/out.png" }] } }],
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    return new Response(PNG_RGB, { status: 200 });
  });
}

function makeProvider(): { dir: string; provider: DashScopeProvider } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dashscope-seed-"));
  const provider = new DashScopeProvider({
    apiKey: "sk-test",
    storageDir: dir,
    cassetteDir: dir,
    cassetteMode: "off",
  });
  return { dir, provider };
}

it("同一提示词的两个任务下发不同 seed（多图不会出同一张）", async () => {
  const bodies: CapturedBody[] = [];
  stubDashScope(bodies);
  const { dir, provider } = makeProvider();
  const base = {
    modelKey: "wan2.6-t2i",
    prompt: "同一只猫的两种不同姿态\n一只橘色小猫坐在木窗台上",
    params: { size: "1K", ratio: "原始", count: 1 },
  };
  const a = await provider.submit({ ...base, taskId: "task-a" });
  const b = await provider.submit({ ...base, taskId: "task-b" });

  expect(bodies).toHaveLength(2);
  // 提示词完全一致，只有 seed 不同——否则模型会确定性返回同一张图
  expect(bodies[0]?.input).toEqual(bodies[1]?.input);
  expect(bodies[0]?.parameters?.seed).toBe(seedForTask("task-a"));
  expect(bodies[0]?.parameters?.seed).not.toBe(bodies[1]?.parameters?.seed);
  // 种子随 providerRef 落库，运行后可从此处核验两个任务确实不同
  expect((JSON.parse(a.ref) as { seed?: number }).seed).toBe(seedForTask("task-a"));
  expect((JSON.parse(b.ref) as { seed?: number }).seed).toBe(seedForTask("task-b"));

  fs.rmSync(dir, { recursive: true, force: true });
});

it("一次要多张时不传固定 seed，交给服务端随机采样", async () => {
  const bodies: CapturedBody[] = [];
  stubDashScope(bodies);
  const { dir, provider } = makeProvider();
  await provider.submit({
    modelKey: "wan2.6-t2i",
    prompt: "同一只猫",
    params: { size: "1K", ratio: "原始", count: 2 },
    taskId: "multi-a",
  });

  expect(bodies).toHaveLength(1);
  expect(bodies[0]?.parameters?.n).toBe(2);
  // 整批共享一个固定种子会让 n 张图变成同一张
  expect(bodies[0]?.parameters?.seed).toBeUndefined();

  fs.rmSync(dir, { recursive: true, force: true });
});

it("视频任务同样按任务下发不同 seed（多视频不会出同一段）", async () => {
  const bodies: CapturedBody[] = [];
  stubDashScope(bodies);
  const { dir, provider } = makeProvider();
  const framePath = path.join(dir, "frame.png");
  fs.writeFileSync(framePath, PNG_RGB);
  const i2v = {
    modelKey: "wan22-i2v-flash",
    prompt: "镜头缓慢推近",
    params: { size: "720P", ratio: "自适应", count: 1, duration: 5, audio: false },
    refMedia: [{ kind: "first_frame" as const, url: framePath }],
  };
  const a = await provider.submit({ ...i2v, taskId: "video-a" });
  await provider.submit({ ...i2v, taskId: "video-b" });

  expect(bodies).toHaveLength(2);
  expect(bodies[0]?.parameters?.seed).toBe(seedForTask("video-a"));
  expect(bodies[0]?.parameters?.seed).not.toBe(bodies[1]?.parameters?.seed);
  expect((JSON.parse(a.ref) as { seed?: number }).seed).toBe(seedForTask("video-a"));

  // wan30 全能参考协议同样带 seed（官方范围 [-1, 2147483647]）
  bodies.length = 0;
  await provider.submit({
    modelKey: "wan30-mock",
    prompt: "参考视频的运镜风格",
    params: { size: "720P", ratio: "自适应", count: 1, duration: 5, audio: false },
    taskId: "wan30-a",
  });
  expect(bodies[0]?.parameters?.seed).toBe(seedForTask("wan30-a"));

  fs.rmSync(dir, { recursive: true, force: true });
});
