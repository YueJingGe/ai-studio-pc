import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { WorkflowRunView, WorkflowView } from "@ai-studio/contracts";
import { buildApp } from "../src/app.js";
import { createDb } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";
import { tasks } from "../src/db/schema.js";
import { InProcessQueue } from "../src/engine/queue.js";
import { MockProvider } from "../src/providers/mock.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const TERMINAL = ["succeeded", "failed", "canceled"];

let dir: string;
let app: Awaited<ReturnType<typeof buildApp>>;
let studioDb: Awaited<ReturnType<typeof createDb>>["db"];

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "aistudio-wf-"));
  const studio = await createDb(path.join(dir, "studio.db"));
  studioDb = studio.db;
  seedDatabase(studioDb);
  app = await buildApp({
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
    queue: new InProcessQueue(2),
    persist: studio.persist,
  });
});

afterAll(async () => {
  await app.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

async function waitRun(workflowId: string, runId: string): Promise<WorkflowRunView> {
  let run = (
    (await app.inject({ method: "GET", url: `/api/workflows/${workflowId}/runs/${runId}` })).json() as {
      run: WorkflowRunView;
    }
  ).run;
  for (let i = 0; i < 80 && !TERMINAL.includes(run.status); i += 1) {
    await sleep(250);
    run = (
      (await app.inject({ method: "GET", url: `/api/workflows/${workflowId}/runs/${runId}` })).json() as {
        run: WorkflowRunView;
      }
    ).run;
  }
  return run;
}

describe("workflows integration (mock provider)", () => {
  it("模板落图 → 运行 → 节点产物 → 任务隔离 → 发布", async () => {
    const created = await app.inject({
      method: "POST",
      url: "/api/workflows",
      payload: { templateKey: "multi-image-video" },
    });
    expect(created.statusCode).toBe(201);
    const wf = (created.json() as { workflow: WorkflowView }).workflow;
    expect(wf.graph.nodes).toHaveLength(3);
    expect(wf.graph.edges).toHaveLength(2);
    expect(wf.status).toBe("draft");

    const started = await app.inject({
      method: "POST",
      url: `/api/workflows/${wf.id}/runs`,
      payload: { provider: "mock" },
    });
    expect(started.statusCode).toBe(202);
    const runId = (started.json() as { run: WorkflowRunView }).run.id;

    // 同一工作流并发运行被拒
    const conflict = await app.inject({
      method: "POST",
      url: `/api/workflows/${wf.id}/runs`,
      payload: { provider: "mock" },
    });
    expect(conflict.statusCode).toBe(409);

    const run = await waitRun(wf.id, runId);
    expect(run.status).toBe("succeeded");
    const byId = new Map(run.nodes.map((n) => [n.nodeId, n]));
    expect(byId.get("multi-image-a")?.status).toBe("succeeded");
    expect(byId.get("multi-image-b")?.status).toBe("succeeded");
    const output = byId.get("multi-image-output");
    expect(output?.status).toBe("succeeded");
    expect(output?.outputs).toHaveLength(1);
    expect(output?.outputs[0]).toMatch(/\/static\/mock\/mock-video-/);
    expect(output?.taskId).toBeTruthy();

    // AI 生成页列表隔离：默认不返回工作流节点任务，?origin=all 可取全量
    const visible = await app.inject({ method: "GET", url: "/api/tasks" });
    expect((visible.json() as { tasks: unknown[] }).tasks).toHaveLength(0);
    const all = await app.inject({ method: "GET", url: "/api/tasks?origin=all" });
    expect((all.json() as { tasks: unknown[] }).tasks).toHaveLength(1);
    const taskRow = studioDb.select().from(tasks).all()[0];
    expect(taskRow?.origin).toBe("workflow");
    expect(taskRow?.workflowRunId).toBe(runId);

    // 历史列表
    const history = await app.inject({ method: "GET", url: `/api/workflows/${wf.id}/runs` });
    expect((history.json() as { runs: unknown[] }).runs).toHaveLength(1);

    // 发布：图可运行即通过
    const published = await app.inject({
      method: "PATCH",
      url: `/api/workflows/${wf.id}`,
      payload: { status: "published" },
    });
    expect(published.statusCode).toBe(200);
    expect((published.json() as { workflow: WorkflowView }).workflow.status).toBe("published");
  }, 30000);

  it("空图不可运行/发布；草稿允许保存未完成节点", async () => {
    const created = await app.inject({ method: "POST", url: "/api/workflows", payload: {} });
    const wf = (created.json() as { workflow: WorkflowView }).workflow;
    expect(wf.name).toBe("未命名项目");

    const run = await app.inject({
      method: "POST",
      url: `/api/workflows/${wf.id}/runs`,
      payload: {},
    });
    expect(run.statusCode).toBe(400);
    expect((run.json() as { code: string }).code).toBe("EMPTY_GRAPH");

    const publish = await app.inject({
      method: "PATCH",
      url: `/api/workflows/${wf.id}`,
      payload: { status: "published" },
    });
    expect(publish.statusCode).toBe(400);

    // 未连接的图片块（首帧类模型缺输入）作为草稿可以保存
    const draftGraph = {
      nodes: [
        {
          id: "img",
          position: { x: 0, y: 0 },
          data: {
            kind: "video",
            prompt: "x",
            modelKey: "wan25-i2v-preview",
            params: { size: "720P", ratio: "自适应", count: 1, duration: 5, audio: false },
          },
        },
      ],
      edges: [],
    };
    const saved = await app.inject({
      method: "PATCH",
      url: `/api/workflows/${wf.id}`,
      payload: { graph: draftGraph },
    });
    expect(saved.statusCode).toBe(200);

    // 反向：环被结构校验拦下
    const cyclic = await app.inject({
      method: "PATCH",
      url: `/api/workflows/${wf.id}`,
      payload: {
        graph: {
          nodes: [
            { id: "a", position: { x: 0, y: 0 }, data: { kind: "text", text: "" } },
            { id: "b", position: { x: 0, y: 0 }, data: { kind: "text", text: "" } },
          ],
          edges: [
            { id: "e1", source: "a", target: "b" },
            { id: "e2", source: "b", target: "a" },
          ],
        },
      },
    });
    expect(cyclic.statusCode).toBe(400);
    expect((cyclic.json() as { code: string }).code).toBe("CYCLIC_GRAPH");

    // 重命名
    const renamed = await app.inject({
      method: "PATCH",
      url: `/api/workflows/${wf.id}`,
      payload: { name: "我的项目" },
    });
    expect((renamed.json() as { workflow: WorkflowView }).workflow.name).toBe("我的项目");
  }, 20000);

  it("取消运行：run 置 canceled，重复取消 409", async () => {
    const created = await app.inject({
      method: "POST",
      url: "/api/workflows",
      payload: { templateKey: "sing-dance" },
    });
    const wf = (created.json() as { workflow: WorkflowView }).workflow;
    expect(wf.graph.nodes).toHaveLength(3);

    const started = await app.inject({
      method: "POST",
      url: `/api/workflows/${wf.id}/runs`,
      payload: { provider: "mock" },
    });
    const runId = (started.json() as { run: WorkflowRunView }).run.id;
    await sleep(250);

    const canceled = await app.inject({
      method: "POST",
      url: `/api/workflows/${wf.id}/runs/${runId}/cancel`,
    });
    expect(canceled.statusCode).toBe(200);
    const canceledRun = canceled.json() as { run: WorkflowRunView };
    expect(canceledRun.run.status).toBe("canceled");

    const again = await app.inject({
      method: "POST",
      url: `/api/workflows/${wf.id}/runs/${runId}/cancel`,
    });
    expect(again.statusCode).toBe(409);

    // 取消后可以再次运行（无残留活动 run）
    const rerun = await app.inject({
      method: "POST",
      url: `/api/workflows/${wf.id}/runs`,
      payload: { provider: "mock" },
    });
    expect(rerun.statusCode).toBe(202);
    const rerunId = (rerun.json() as { run: WorkflowRunView }).run.id;
    expect((await waitRun(wf.id, rerunId)).status).toBe("succeeded");
  }, 30000);
});
