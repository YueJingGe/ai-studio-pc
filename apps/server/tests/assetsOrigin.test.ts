import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AssetView } from "@ai-studio/contracts";
import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createDb } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";
import { assets, tasks, workflowNodeRuns, workflowRuns, workflows } from "../src/db/schema.js";
import { InProcessQueue } from "../src/engine/queue.js";
import { MockProvider } from "../src/providers/mock.js";

const DIRECT_URL = "/static/generated/direct.png";
const WORKFLOW_URL = "/static/generated/workflow.png";
const HISTORY_URL = "/static/generated/history.png";
const ORPHAN_URL = "/static/generated/orphan.png";
/** 多图拆分后同节点的第二个任务产物 */
const SPLIT_URL = "/static/generated/split-2.png";
/** 同一节点先后两次运行的产物：后来的顶掉前一次的当前产物位置 */
const OLD_URL = "/static/generated/old-run.png";
const NEW_URL = "/static/generated/new-run.png";

async function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aistudio-assets-origin-"));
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
  return { dir, studio, app };
}

/** 插一条任务 + 一条资产，origin 决定它属于 AI 生成页还是工作流 */
function seedTaskWithAsset(
  studio: Awaited<ReturnType<typeof setup>>["studio"],
  opts: { taskId: string; origin: string; url: string; assetId: string; workflowRunId?: string },
): void {
  const now = Date.now();
  studio.db
    .insert(tasks)
    .values({
      id: opts.taskId,
      modelKey: "qwen-image-2.1-pro",
      status: "succeeded",
      prompt: `用例 ${opts.taskId}`,
      paramsJson: JSON.stringify({ size: "1K", ratio: "1:1", count: 1 }),
      refImagesJson: "[]",
      outputsJson: JSON.stringify([opts.url]),
      credit: 0,
      error: null,
      providerRefJson: null,
      origin: opts.origin,
      workflowRunId: opts.workflowRunId ?? null,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  studio.db
    .insert(assets)
    .values({
      id: opts.assetId,
      type: "image",
      url: opts.url,
      taskId: opts.taskId,
      modelKey: "qwen-image-2.1-pro",
      createdAt: now,
    })
    .run();
}

it("资产列表带来源明细：工作流产物区分可复现 / 历史 / 已删除", async () => {
  const { dir, studio, app } = await setup();
  try {
    seedTaskWithAsset(studio, {
      taskId: "task-direct",
      origin: "direct",
      url: DIRECT_URL,
      assetId: "asset-direct",
    });
    const now = Date.now();
    studio.db
      .insert(workflows)
      .values({
        id: "wf-live",
        name: "在线工作流",
        // 当前画布只剩 node-a：另一张图对应的 node-gone 已被移除
        graphJson: JSON.stringify({
          nodes: [{ id: "node-a", position: { x: 0, y: 0 }, data: { kind: "text" } }],
          edges: [],
        }),
        status: "draft",
        createdAt: now,
        updatedAt: now,
      })
      .run();
    studio.db
      .insert(workflowRuns)
      .values({
        id: "run-live",
        workflowId: "wf-live",
        graphJson: JSON.stringify({ nodes: [], edges: [] }),
        provider: "mock",
        status: "succeeded",
        error: null,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    const nodeRun = (taskId: string, nodeId: string, outputs: string[], splitTaskIds?: string[]) =>
      studio.db
        .insert(workflowNodeRuns)
        .values({
          runId: "run-live",
          nodeId,
          status: "succeeded",
          taskId,
          outputsJson: JSON.stringify(outputs),
          // 多图拆分：task_id 只记主任务，其余任务只在 tasks_json 明细里
          tasksJson: JSON.stringify((splitTaskIds ?? [taskId]).map((id) => ({ taskId: id }))),
          error: null,
          updatedAt: now,
        })
        .run();
    // active：产出节点仍在当前画布
    seedTaskWithAsset(studio, {
      taskId: "task-active",
      origin: "workflow",
      url: WORKFLOW_URL,
      assetId: "asset-active",
      workflowRunId: "run-live",
    });
    // 同节点第二张图：产物任务不是 node run 的主任务，但仍属当前节点
    seedTaskWithAsset(studio, {
      taskId: "task-split",
      origin: "workflow",
      url: SPLIT_URL,
      assetId: "asset-split",
      workflowRunId: "run-live",
    });
    nodeRun("task-active", "node-a", [WORKFLOW_URL, SPLIT_URL], ["task-active", "task-split"]);
    // node-removed：节点已从画布移除（画布改版遗留）
    seedTaskWithAsset(studio, {
      taskId: "task-history",
      origin: "workflow",
      url: HISTORY_URL,
      assetId: "asset-history",
      workflowRunId: "run-live",
    });
    nodeRun("task-history", "node-gone", [HISTORY_URL]);
    // workflow-deleted：运行记录已不存在（所属工作流被删）
    seedTaskWithAsset(studio, {
      taskId: "task-orphan",
      origin: "workflow",
      url: ORPHAN_URL,
      assetId: "asset-orphan",
      workflowRunId: "run-missing",
    });
    studio.persist();

    const res = await app.inject({ method: "GET", url: "/api/assets" });
    expect(res.statusCode).toBe(200);
    const { assets: list } = (await res.json()) as { assets: AssetView[] };
    const byUrl = new Map(list.map((a) => [a.url, a]));
    expect(byUrl.get(DIRECT_URL)?.origin).toBe("direct");
    expect(byUrl.get(DIRECT_URL)?.workflow).toBeUndefined();
    expect(byUrl.get(WORKFLOW_URL)?.workflow).toEqual({ name: "在线工作流", state: "active" });
    // 同节点拆出的第二张图同样是当前节点产物，不能因为不是主任务被标成「历史」
    expect(byUrl.get(SPLIT_URL)?.workflow).toEqual({ name: "在线工作流", state: "active" });
    expect(byUrl.get(HISTORY_URL)?.workflow).toEqual({ name: "在线工作流", state: "node-removed" });
    expect(byUrl.get(ORPHAN_URL)?.workflow).toEqual({ name: null, state: "workflow-deleted" });

    // active 是画布节点的当前产物：删除会让画布缺产物，必须拦下
    const blockedActive = await app.inject({ method: "DELETE", url: "/api/assets/asset-active" });
    expect(blockedActive.statusCode).toBe(400);
    const blockedBody = (await blockedActive.json()) as { code: string; message: string };
    expect(blockedBody.code).toBe("ASSET_IN_USE");
    expect(blockedBody.message).toContain("在线工作流");
    // 拆分任务产物同属当前节点产物，同样拦下删除
    const blockedSplit = await app.inject({ method: "DELETE", url: "/api/assets/asset-split" });
    expect(blockedSplit.statusCode).toBe(400);
    // 历史产物（产出节点已不在画布）不影响画布完整性，可直接删
    const deleteHistory = await app.inject({ method: "DELETE", url: "/api/assets/asset-history" });
    expect(deleteHistory.statusCode).toBe(200);
    // 工作流已删除的遗留产物同样可直接删
    const deleteOrphan = await app.inject({ method: "DELETE", url: "/api/assets/asset-orphan" });
    expect(deleteOrphan.statusCode).toBe(200);
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

it("被画布引用的素材不允许直接删除（手工产物/素材块），移除引用后可删", async () => {
  const { dir, studio, app } = await setup();
  try {
    seedTaskWithAsset(studio, {
      taskId: "task-direct",
      origin: "direct",
      url: DIRECT_URL,
      assetId: "asset-direct",
    });
    const now = Date.now();
    studio.db
      .insert(workflows)
      .values({
        id: "wf-use",
        name: "引用用例",
        graphJson: JSON.stringify({
          nodes: [
            {
              id: "u1",
              position: { x: 0, y: 0 },
              data: { kind: "upload", mediaKind: "image", url: DIRECT_URL },
            },
          ],
          edges: [],
        }),
        status: "draft",
        createdAt: now,
        updatedAt: now,
      })
      .run();
    studio.persist();

    // 列表提前给出引用信息：前端可直接禁用确认，而不是等删除请求被拒
    const usedByOf = async (assetId: string) => {
      const res = await app.inject({ method: "GET", url: "/api/assets" });
      const { assets: list } = (await res.json()) as { assets: AssetView[] };
      return list.find((a) => a.id === assetId)?.usedBy;
    };
    expect(await usedByOf("asset-direct")).toEqual(["引用用例"]);

    const blocked = await app.inject({ method: "DELETE", url: "/api/assets/asset-direct" });
    expect(blocked.statusCode).toBe(400);
    const body = (await blocked.json()) as { code: string; message: string };
    expect(body.code).toBe("ASSET_IN_USE");
    expect(body.message).toContain("引用用例");
    // 拦截发生在删除之前：资产行仍在
    expect(studio.db.select().from(assets).where(eq(assets.id, "asset-direct")).all()).toHaveLength(
      1,
    );

    // 画布移除引用后即可删除
    studio.db
      .update(workflows)
      .set({ graphJson: JSON.stringify({ nodes: [], edges: [] }) })
      .where(eq(workflows.id, "wf-use"))
      .run();
    expect(await usedByOf("asset-direct")).toEqual([]);
    const ok = await app.inject({ method: "DELETE", url: "/api/assets/asset-direct" });
    expect(ok.statusCode).toBe(200);

    // 演示素材不参与拦截：模板预置占位且所有 mock 任务共用同一地址
    seedTaskWithAsset(studio, {
      taskId: "task-mock",
      origin: "direct",
      url: "/static/mock/mock-1.svg",
      assetId: "asset-mock",
    });
    studio.db
      .update(workflows)
      .set({
        graphJson: JSON.stringify({
          nodes: [
            {
              id: "u2",
              position: { x: 0, y: 0 },
              data: { kind: "upload", mediaKind: "image", url: "/static/mock/mock-1.svg" },
            },
          ],
          edges: [],
        }),
      })
      .where(eq(workflows.id, "wf-use"))
      .run();
    // 列表也不标注 mock 引用（与删除放行口径一致）
    expect(await usedByOf("asset-mock")).toEqual([]);
    const mockDelete = await app.inject({ method: "DELETE", url: "/api/assets/asset-mock" });
    expect(mockDelete.statusCode).toBe(200);
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

it("产出节点已移除但素材仍挂在画布上：标历史，删除被引用拦截", async () => {
  const { dir, studio, app } = await setup();
  try {
    const now = Date.now();
    // 画布改版后旧产物被当作素材块继续使用（上传块引用它的 URL）
    studio.db
      .insert(workflows)
      .values({
        id: "wf-ref",
        name: "引用旧产物",
        graphJson: JSON.stringify({
          nodes: [
            {
              id: "u1",
              position: { x: 0, y: 0 },
              data: { kind: "upload", mediaKind: "image", url: HISTORY_URL },
            },
          ],
          edges: [],
        }),
        status: "draft",
        createdAt: now,
        updatedAt: now,
      })
      .run();
    studio.db
      .insert(workflowRuns)
      .values({
        id: "run-ref",
        workflowId: "wf-ref",
        graphJson: JSON.stringify({ nodes: [], edges: [] }),
        provider: "mock",
        status: "succeeded",
        error: null,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    seedTaskWithAsset(studio, {
      taskId: "task-ref",
      origin: "workflow",
      url: HISTORY_URL,
      assetId: "asset-ref",
      workflowRunId: "run-ref",
    });
    studio.db
      .insert(workflowNodeRuns)
      .values({
        runId: "run-ref",
        nodeId: "node-gone",
        status: "succeeded",
        taskId: "task-ref",
        outputsJson: JSON.stringify([HISTORY_URL]),
        error: null,
        updatedAt: now,
      })
      .run();
    studio.persist();

    const res = await app.inject({ method: "GET", url: "/api/assets" });
    const { assets: list } = (await res.json()) as { assets: AssetView[] };
    const asset = list.find((a) => a.id === "asset-ref");
    // 产出节点没了：仍是「历史」（被引用与否只影响能否删，不影响产出归属）
    expect(asset?.workflow).toEqual({ name: "引用旧产物", state: "node-removed" });
    expect(asset?.usedBy).toEqual(["引用旧产物"]);

    // 但素材仍被画布当素材块引用，删除依旧要拦下
    const blocked = await app.inject({ method: "DELETE", url: "/api/assets/asset-ref" });
    expect(blocked.statusCode).toBe(400);
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

it("同节点被后续运行替换的产物标为「旧产物」，不影响画布也不必拦删", async () => {
  const { dir, studio, app } = await setup();
  try {
    const now = Date.now();
    studio.db
      .insert(workflows)
      .values({
        id: "wf-super",
        name: "多次运行的工作流",
        graphJson: JSON.stringify({
          nodes: [{ id: "node-a", position: { x: 0, y: 0 }, data: { kind: "text" } }],
          edges: [],
        }),
        status: "draft",
        createdAt: now,
        updatedAt: now,
      })
      .run();
    const insertRun = (id: string, createdAt: number) =>
      studio.db
        .insert(workflowRuns)
        .values({
          id,
          workflowId: "wf-super",
          graphJson: JSON.stringify({ nodes: [], edges: [] }),
          provider: "mock",
          status: "succeeded",
          error: null,
          createdAt,
          updatedAt: createdAt,
        })
        .run();
    insertRun("run-old", now - 1000);
    insertRun("run-new", now);
    const seedNodeRun = (runId: string, taskId: string, url: string, at: number) =>
      studio.db
        .insert(workflowNodeRuns)
        .values({
          runId,
          nodeId: "node-a",
          status: "succeeded",
          taskId,
          outputsJson: JSON.stringify([url]),
          tasksJson: JSON.stringify([{ taskId }]),
          error: null,
          updatedAt: at,
        })
        .run();
    seedTaskWithAsset(studio, {
      taskId: "task-old",
      origin: "workflow",
      url: OLD_URL,
      assetId: "asset-old",
      workflowRunId: "run-old",
    });
    seedNodeRun("run-old", "task-old", OLD_URL, now - 1000);
    seedTaskWithAsset(studio, {
      taskId: "task-new",
      origin: "workflow",
      url: NEW_URL,
      assetId: "asset-new",
      workflowRunId: "run-new",
    });
    seedNodeRun("run-new", "task-new", NEW_URL, now);
    studio.persist();

    const res = await app.inject({ method: "GET", url: "/api/assets" });
    const { assets: list } = (await res.json()) as { assets: AssetView[] };
    const oldAsset = list.find((a) => a.id === "asset-old");
    const newAsset = list.find((a) => a.id === "asset-new");
    // 节点还在但已被新产物顶掉：旧产物；最新一次运行的产物才是当前产物
    expect(oldAsset?.workflow).toEqual({ name: "多次运行的工作流", state: "superseded" });
    expect(newAsset?.workflow).toEqual({ name: "多次运行的工作流", state: "active" });

    // 旧产物不影响画布当前展示，可直接删
    const deleteOld = await app.inject({ method: "DELETE", url: "/api/assets/asset-old" });
    expect(deleteOld.statusCode).toBe(200);
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

it("删除工作流只清理运行历史，节点产物保留在资产列表（来源仍为工作流）", async () => {
  const { dir, studio, app } = await setup();
  try {
    const now = Date.now();
    studio.db
      .insert(workflows)
      .values({
        id: "wf-del",
        name: "待删除工作流",
        graphJson: JSON.stringify({ nodes: [], edges: [] }),
        status: "draft",
        createdAt: now,
        updatedAt: now,
      })
      .run();
    studio.db
      .insert(workflowRuns)
      .values({
        id: "run-del",
        workflowId: "wf-del",
        graphJson: JSON.stringify({ nodes: [], edges: [] }),
        provider: "mock",
        status: "succeeded",
        error: null,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    seedTaskWithAsset(studio, {
      taskId: "task-workflow",
      origin: "workflow",
      url: WORKFLOW_URL,
      assetId: "asset-workflow",
      workflowRunId: "run-del",
    });
    studio.db
      .insert(workflowNodeRuns)
      .values({
        runId: "run-del",
        nodeId: "node-a",
        status: "succeeded",
        taskId: "task-workflow",
        outputsJson: JSON.stringify([WORKFLOW_URL]),
        error: null,
        updatedAt: now,
      })
      .run();
    // 落一份真实文件，验证按引用归零删除磁盘产物
    const file = path.join(dir, "storage", WORKFLOW_URL.replace("/static/", ""));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "png");
    studio.persist();

    const res = await app.inject({ method: "DELETE", url: "/api/workflows/wf-del" });
    expect(res.statusCode).toBe(200);

    expect(studio.db.select().from(workflows).where(eq(workflows.id, "wf-del")).all()).toHaveLength(
      0,
    );
    expect(
      studio.db.select().from(workflowRuns).where(eq(workflowRuns.id, "run-del")).all(),
    ).toHaveLength(0);
    expect(
      studio.db.select().from(workflowNodeRuns).where(eq(workflowNodeRuns.runId, "run-del")).all(),
    ).toHaveLength(0);
    // 产物保留：用户仍能在资产页看到（带来源角标）并自行删除
    expect(studio.db.select().from(tasks).where(eq(tasks.id, "task-workflow")).all()).toHaveLength(
      1,
    );
    expect(
      studio.db.select().from(assets).where(eq(assets.id, "asset-workflow")).all(),
    ).toHaveLength(1);
    expect(fs.existsSync(file)).toBe(true);

    // 运行记录已删，产物在列表里标记为「已删除的工作流」
    const after = await app.inject({ method: "GET", url: "/api/assets" });
    const { assets: listAfter } = (await after.json()) as { assets: AssetView[] };
    expect(listAfter.find((a) => a.url === WORKFLOW_URL)?.workflow).toEqual({
      name: null,
      state: "workflow-deleted",
    });

    // 工作流已删除且未被其他画布引用：产物可直接删，磁盘文件一并清理
    const deleteOrphan = await app.inject({ method: "DELETE", url: "/api/assets/asset-workflow" });
    expect(deleteOrphan.statusCode).toBe(200);
    expect(
      studio.db.select().from(assets).where(eq(assets.id, "asset-workflow")).all(),
    ).toHaveLength(0);
    expect(fs.existsSync(file)).toBe(false);
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
