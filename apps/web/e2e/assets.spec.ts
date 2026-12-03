import { expect, test } from "@playwright/test";
import { deleteTasksByPrompt, deleteWorkflow, waitServer } from "./helpers";

const API = "http://127.0.0.1:8787";

/** 测试造的工作流/任务统一在用例结束后清理，避免污染开发库 */
const createdWorkflowIds: string[] = [];
const createdTaskPrompts: string[] = [];

test.afterEach(async ({ page }) => {
  for (const prompt of createdTaskPrompts.splice(0)) {
    await deleteTasksByPrompt(page, prompt);
  }
  for (const id of createdWorkflowIds.splice(0)) {
    await deleteWorkflow(page, id);
  }
});

test("资产页：生成产物入库 → hover 面板下载/删除 → 删除后计数减一", async ({ page }) => {
  await waitServer(page);

  // 先造一个成功的任务，保证资产页至少有一条今天的数据
  await page.goto("/gen");
  const prompt = `E2E 资产链路 ${Date.now()}`;
  createdTaskPrompts.push(prompt);
  await page.getByPlaceholder("输入你的要求，AI生成图片").fill(prompt);
  await page.getByRole("button", { name: "立即生成" }).click();
  const card = page.getByLabel(/任务 /).filter({ hasText: prompt });
  await expect(card.getByText("已成功", { exact: true })).toBeVisible({ timeout: 15000 });

  await page.goto("/assets");
  const tiles = page.locator('img[alt^="资产 "]');
  await expect(tiles.first()).toBeVisible({ timeout: 10000 });
  const before = await tiles.count();

  // 资产按 createdAt 倒序，最新产物在第一格
  await tiles.first().hover();
  await expect(page.getByRole("link", { name: "下载" }).first()).toBeVisible();

  await page.getByRole("button", { name: "删除" }).first().click();
  await page
    .getByRole("dialog", { name: "删除该资产？" })
    .getByRole("button", { name: "确认删除" })
    .click();
  await expect(tiles).toHaveCount(before - 1, { timeout: 10000 });
  await expect(page.getByText("删除成功")).toBeVisible();

  // 删除资产后，AI 生成页对应任务卡不再展示该产物
  await page.goto("/gen");
  const taskCard = page.getByLabel(/任务 /).filter({ hasText: prompt });
  await expect(taskCard.getByText("产物已删除", { exact: true })).toBeVisible({
    timeout: 10000,
  });
  await expect(taskCard.getByRole("button", { name: /放大查看结果/ })).toHaveCount(0);

  // tab 状态写进 URL：刷新后仍停留在当前二级筛选
  await page.goto("/assets");
  await page.getByRole("button", { name: "视频" }).click();
  await expect(page).toHaveURL(/filter=video/);
  await page.reload();
  await expect(page.getByRole("button", { name: "视频" })).toHaveAttribute("aria-pressed", "true");
});

test("资产页：工作流 tab 列出创建过的工作流，点击进入编辑器", async ({ page }) => {
  await waitServer(page);
  const name = `E2E 工作流 ${Date.now()}`;
  const created = await page.request.post("http://127.0.0.1:8787/api/workflows", {
    data: { name },
  });
  expect(created.ok()).toBeTruthy();
  const { workflow } = (await created.json()) as { workflow: { id: string } };
  createdWorkflowIds.push(workflow.id);

  await page.goto("/assets");
  // 一级 tab：AI生成 / 工作流；AI 生成下再分图片/视频/音乐二级 tab
  await expect(page.getByRole("button", { name: "AI生成" })).toBeVisible();
  await expect(page.getByRole("button", { name: "图片" })).toBeVisible();
  await expect(page.getByRole("button", { name: "视频" })).toBeVisible();
  await expect(page.getByRole("button", { name: "音乐" })).toBeVisible();

  await page.getByRole("button", { name: "工作流", exact: true }).click();
  await expect(page).toHaveURL(/tab=workflow/);
  // 刷新后仍停留在工作流 tab
  await page.reload();
  await expect(page.getByRole("button", { name: "工作流", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  // 切到工作流后二级 tab 收起，新建入口常驻，创建过的所有工作流以卡片列出
  await expect(page.getByRole("button", { name: "图片" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "新建工作流" })).toBeVisible();
  const card = page.getByRole("button", { name, exact: true });
  await expect(card).toBeVisible();

  // 新建入口与工作流卡片等宽等高
  const createTile = page.getByRole("button", { name: "新建工作流" });
  const cardWrap = page.locator("div.group").filter({ has: card });
  const tileBox = await createTile.boundingBox();
  const cardBox = await cardWrap.boundingBox();
  expect(tileBox?.width).toBe(cardBox?.width);
  expect(tileBox?.height).toBe(cardBox?.height);

  await card.click();
  await expect(page).toHaveURL(new RegExp(`/workflow/${workflow.id}$`));
  await expect(page.getByText(name)).toBeVisible({ timeout: 10000 });
});

test("资产页：工作流删除二次确认 + 勾选后批量删除", async ({ page }) => {
  await waitServer(page);
  const stamp = Date.now();
  const names = [1, 2, 3, 4].map((i) => `E2E 删除 ${stamp}-${i}`);
  for (const name of names) {
    const res = await page.request.post("http://127.0.0.1:8787/api/workflows", {
      data: { name },
    });
    expect(res.ok()).toBeTruthy();
    const body = (await res.json()) as { workflow: { id: string } };
    createdWorkflowIds.push(body.workflow.id);
  }

  await page.goto("/assets");
  await page.getByRole("button", { name: "工作流" }).click();
  const [single, ...batch] = names;

  // 单条删除：先弹确认，取消不删，确认才删；hover 操作收在同一面板（打开/删除）
  const singleCard = page.getByRole("button", { name: single, exact: true });
  await expect(singleCard).toBeVisible();
  await singleCard.hover();
  const singlePanel = page
    .getByRole("button", { name: `删除工作流 ${single}` })
    .locator("xpath=..");
  await expect
    .poll(async () => singlePanel.evaluate((el) => getComputedStyle(el).opacity))
    .toBe("1");
  await expect(page.getByRole("button", { name: `打开工作流 ${single}` })).toBeVisible();
  await page.getByRole("button", { name: `删除工作流 ${single}` }).click();
  const dialog = page.getByRole("dialog", { name: "确认删除该工作流吗？" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "取消" }).click();
  await expect(singleCard).toBeVisible();

  await singleCard.hover();
  await page.getByRole("button", { name: `删除工作流 ${single}` }).click();
  await page
    .getByRole("dialog", { name: "确认删除该工作流吗？" })
    .getByRole("button", { name: "确认删除" })
    .click();
  await expect(singleCard).toHaveCount(0, { timeout: 10000 });
  await expect(page.getByText("删除成功")).toBeVisible();

  // 批量删除：先进入批量模式（选择框只由该按钮控制）→ 逐个勾选 → 底部操作栏 → 二次确认
  await page.getByRole("button", { name: "批量操作" }).click();
  for (const name of batch) {
    await page.getByRole("button", { name: `选择工作流 ${name}` }).click();
  }
  const bar = page.getByRole("toolbar", { name: "批量操作" });
  await expect(bar.getByText("已选 3 项")).toBeVisible();
  await bar.getByRole("button", { name: "批量删除" }).click();
  const batchDialog = page.getByRole("dialog", { name: "确认删除所选 3 项吗？" });
  await expect(batchDialog).toBeVisible();
  await batchDialog.getByRole("button", { name: "取消" }).click();
  // 取消后选择保留，可再次确认
  await expect(bar.getByText("已选 3 项")).toBeVisible();

  await bar.getByRole("button", { name: "批量删除" }).click();
  await page
    .getByRole("dialog", { name: "确认删除所选 3 项吗？" })
    .getByRole("button", { name: "确认删除" })
    .click();
  for (const name of batch) {
    await expect(page.getByRole("button", { name, exact: true })).toHaveCount(0, {
      timeout: 10000,
    });
  }
  await expect(bar).toHaveCount(0);
  await expect(page.getByText("已删除 3 项")).toBeVisible();
  await expect(page.getByRole("button", { name: "新建工作流" })).toBeVisible();
  await expect(page.getByRole("button", { name: "批量操作" })).toBeVisible();
});

test("资产页：批量操作按钮控制选择框出现，退出即清空", async ({ page }) => {
  await waitServer(page);
  const name = `E2E 批量模式 ${Date.now()}`;
  const created = await page.request.post("http://127.0.0.1:8787/api/workflows", {
    data: { name },
  });
  expect(created.ok()).toBeTruthy();
  const { workflow } = (await created.json()) as { workflow: { id: string } };
  createdWorkflowIds.push(workflow.id);

  await page.goto("/assets");
  await page.getByRole("button", { name: "工作流" }).click();
  const card = page.getByRole("button", { name, exact: true });
  const checkbox = page.getByRole("button", { name: `选择工作流 ${name}` });
  await expect(card).toBeVisible();
  // 未进入批量模式：hover 也不出现选择框
  await card.hover();
  await expect(checkbox).toHaveCount(0);

  await page.getByRole("button", { name: "批量操作" }).click();
  await expect(checkbox).toBeVisible();

  // 批量模式下卡片操作面板收起，点击卡片只会选中
  await card.click();
  await expect(page).toHaveURL(/\/assets(\?.*)?$/);
  const bar = page.getByRole("toolbar", { name: "批量操作" });
  await expect(bar.getByText("已选 1 项")).toBeVisible();

  // 退出批量：选择框消失、选择清空、底部操作栏收起
  await page.getByRole("button", { name: "退出批量" }).click();
  await expect(bar).toHaveCount(0);
  await expect(checkbox).toHaveCount(0);
  await expect(page.getByRole("button", { name: "批量操作" })).toBeVisible();

  await page.request.delete(`http://127.0.0.1:8787/api/workflows/${workflow.id}`);
});

test("资产页：删除失败时 toast 提示并保留选中项", async ({ page }) => {
  await waitServer(page);
  const name = `E2E 删除失败 ${Date.now()}`;
  const created = await page.request.post("http://127.0.0.1:8787/api/workflows", {
    data: { name },
  });
  expect(created.ok()).toBeTruthy();
  const { workflow } = (await created.json()) as { workflow: { id: string } };
  createdWorkflowIds.push(workflow.id);

  await page.goto("/assets");
  await page.getByRole("button", { name: "工作流" }).click();
  await page.getByRole("button", { name: "批量操作" }).click();
  await page.getByRole("button", { name: `选择工作流 ${name}` }).click();
  const bar = page.getByRole("toolbar", { name: "批量操作" });
  await expect(bar.getByText("已选 1 项")).toBeVisible();

  // 拦截删除请求，模拟接口失败
  await page.route("**/api/workflows/**", (route) =>
    route.request().method() === "DELETE" ? route.abort() : route.continue(),
  );
  await bar.getByRole("button", { name: "批量删除" }).click();
  await page
    .getByRole("dialog", { name: "确认删除该工作流吗？" })
    .getByRole("button", { name: "确认删除" })
    .click();

  const toast = page.getByRole("status");
  await expect(toast).toContainText("删除失败");
  // 失败项保留勾选，可直接重试
  await expect(bar.getByText("已选 1 项")).toBeVisible();
  await toast.getByRole("button", { name: "关闭提示" }).click();
  await expect(toast).toHaveCount(0);

  await page.unroute("**/api/workflows/**");
  await page.request.delete(`http://127.0.0.1:8787/api/workflows/${workflow.id}`);
});

test("资产页：新建工作流不落库，首次编辑后才创建记录", async ({ page }) => {
  await waitServer(page);
  const listCount = async () => {
    const res = await page.request.get("http://127.0.0.1:8787/api/workflows");
    const body = (await res.json()) as { workflows: unknown[] };
    return body.workflows.length;
  };
  const before = await listCount();

  await page.goto("/assets");
  await page.getByRole("button", { name: "工作流" }).click();
  await page.getByRole("button", { name: "新建工作流" }).click();
  await expect(page).toHaveURL(/\/workflow\/new$/);

  // 不做任何修改直接返回：不产生新记录
  await page.getByRole("button", { name: "未命名工作流", exact: true }).click();
  await page.getByRole("button", { name: "返回工作台" }).click();
  await expect(page).toHaveURL(/\/$/);
  expect(await listCount()).toBe(before);

  // 有改动后才自动落库，并切换到真实地址
  await page.goto("/assets");
  await page.getByRole("button", { name: "工作流" }).click();
  await page.getByRole("button", { name: "新建工作流" }).click();
  await expect(page).toHaveURL(/\/workflow\/new$/);
  // 等画布就绪再按快捷键新增文本块
  await expect(page.getByText("今天要创作些什么？")).toBeVisible();
  await page.keyboard.press("t");
  await expect(page).toHaveURL(/\/workflow\/[0-9a-f-]{8,}$/, { timeout: 10000 });
  expect(await listCount()).toBe(before + 1);

  const createdId = page.url().split("/").pop() ?? "";
  createdWorkflowIds.push(createdId);
  await page.request.delete(`http://127.0.0.1:8787/api/workflows/${createdId}`);
});

test("资产页：工作流产物同样展示，带「工作流」来源角标且画布内可查看", async ({ page }) => {
  await waitServer(page);
  const workflowName = `E2E 产物隔离 ${Date.now()}`;
  const created = await page.request.post(`${API}/api/workflows`, {
    data: { name: workflowName },
  });
  const workflowId = ((await created.json()) as { workflow: { id: string } }).workflow.id;
  createdWorkflowIds.push(workflowId);
  await page.request.patch(`${API}/api/workflows/${workflowId}`, {
    data: {
      graph: {
        nodes: [
          {
            id: "img",
            position: { x: 1, y: 1 },
            data: {
              kind: "image",
              prompt: "E2E 工作流产物隔离",
              modelKey: "qwen-image-2.1-pro",
              params: { size: "1K", ratio: "1:1", count: 1 },
            },
          },
        ],
        edges: [],
      },
    },
  });
  const started = await page.request.post(`${API}/api/workflows/${workflowId}/runs`, {
    data: { provider: "mock" },
  });
  const runId = ((await started.json()) as { run: { id: string } }).run.id;
  await expect
    .poll(
      async () => {
        const res = await page.request.get(`${API}/api/workflows/${workflowId}/runs/${runId}`);
        return ((await res.json()) as { run: { status: string } }).run.status;
      },
      { timeout: 30000 },
    )
    .toBe("succeeded");

  // 列表同时包含两种来源：全部图片数量 = direct + workflow
  const allAssets = (await (await page.request.get(`${API}/api/assets`)).json()) as {
    assets: {
      id: string;
      type: string;
      origin: string;
      workflow?: { name: string | null; state: string };
    }[];
  };
  const images = allAssets.assets.filter((a) => a.type === "image");
  const workflowImages = images.filter((a) => a.origin === "workflow");
  expect(workflowImages.length).toBeGreaterThan(0);
  // 本次运行产出对应节点仍在画布，状态为 active
  const mine = images.find((a) => a.workflow?.name === workflowName);
  expect(mine?.workflow?.state).toBe("active");

  // 资产页渲染全部图片；角标按状态区分，这里统一用前缀统计
  await page.goto("/assets");
  await expect(page.locator('img[alt^="资产 "]')).toHaveCount(images.length);
  await expect(page.locator('span[aria-label^="来源：工作流"]')).toHaveCount(workflowImages.length);
  // 可复现产物：角标仅为「工作流」，悬停说明带来源工作流名
  await expect(
    page.locator(`span[aria-label="来源：工作流"][title*="来自工作流「${workflowName}」"]`),
  ).toHaveCount(1);

  // active 产物是画布节点的当前输出：删除会被拦下，避免画布缺产物
  const mineId = mine?.id ?? "";
  const mineTile = page.locator(`div.group:has(img[alt="资产 ${mineId.slice(0, 8)}"])`);
  await mineTile.hover();
  await mineTile.getByRole("button", { name: "删除" }).click();
  const blocked = page.getByRole("dialog", { name: "该素材仍在使用，无法删除" });
  await expect(blocked).toBeVisible();
  await expect(blocked.getByText(/当前节点产物/)).toBeVisible();
  await expect(blocked.getByRole("button", { name: "确认删除" })).toBeDisabled();
  await blocked.getByRole("button", { name: "取消" }).click();

  // 产物在工作流画布内仍可见（节点卡片内查看/下载）
  await page.goto(`/workflow/${workflowId}`);
  const imageNode = page.locator(".react-flow__node").filter({ hasText: "图片块" });
  await expect(imageNode.getByAltText("生成结果").first()).toBeVisible({ timeout: 15000 });

  // 清理：先把产出节点移除（产物转为历史，不影响画布），再从资产页删除
  await page.request.patch(`${API}/api/workflows/${workflowId}`, {
    data: { graph: { nodes: [], edges: [] } },
  });
  if (mine) await page.request.delete(`${API}/api/assets/${mine.id}`);
});

test("资产页：产出节点被移除后，产物角标变为「工作流 · 历史」", async ({ page }) => {
  await waitServer(page);
  const workflowName = `E2E 历史产物 ${Date.now()}`;
  const created = await page.request.post(`${API}/api/workflows`, {
    data: { name: workflowName },
  });
  const workflowId = ((await created.json()) as { workflow: { id: string } }).workflow.id;
  createdWorkflowIds.push(workflowId);
  await page.request.patch(`${API}/api/workflows/${workflowId}`, {
    data: {
      graph: {
        nodes: [
          {
            id: "img",
            position: { x: 1, y: 1 },
            data: {
              kind: "image",
              prompt: "E2E 历史产物",
              modelKey: "qwen-image-2.1-pro",
              params: { size: "1K", ratio: "1:1", count: 1 },
            },
          },
        ],
        edges: [],
      },
    },
  });
  const started = await page.request.post(`${API}/api/workflows/${workflowId}/runs`, {
    data: { provider: "mock" },
  });
  const runId = ((await started.json()) as { run: { id: string } }).run.id;
  await expect
    .poll(
      async () => {
        const res = await page.request.get(`${API}/api/workflows/${workflowId}/runs/${runId}`);
        return ((await res.json()) as { run: { status: string } }).run.status;
      },
      { timeout: 30000 },
    )
    .toBe("succeeded");

  // 画布改版：把产出节点移除
  await page.request.patch(`${API}/api/workflows/${workflowId}`, {
    data: { graph: { nodes: [], edges: [] } },
  });

  const allAssets = (await (await page.request.get(`${API}/api/assets`)).json()) as {
    assets: {
      id: string;
      type: string;
      origin: string;
      workflow?: { name: string | null; state: string };
    }[];
  };
  const mine = allAssets.assets.find((a) => a.workflow?.name === workflowName);
  expect(mine?.workflow?.state).toBe("node-removed");

  await page.goto("/assets");
  const badge = page.locator(`span[aria-label="来源：工作流 · 历史"][title*="${workflowName}"]`);
  await expect(badge).toBeVisible();
  await expect(badge).toHaveText("工作流 · 历史");

  // 清理本次产物（画布节点已移除，无引用）
  if (mine) await page.request.delete(`${API}/api/assets/${mine.id}`);
});

test("资产页：工作流删除后未被引用的产物可直接删除", async ({ page }) => {
  await waitServer(page);
  const workflowName = `E2E 孤儿产物 ${Date.now()}`;
  const created = await page.request.post(`${API}/api/workflows`, {
    data: { name: workflowName },
  });
  const workflowId = ((await created.json()) as { workflow: { id: string } }).workflow.id;
  createdWorkflowIds.push(workflowId);
  await page.request.patch(`${API}/api/workflows/${workflowId}`, {
    data: {
      graph: {
        nodes: [
          {
            id: "img",
            position: { x: 1, y: 1 },
            data: {
              kind: "image",
              prompt: "E2E 孤儿产物",
              modelKey: "qwen-image-2.1-pro",
              params: { size: "1K", ratio: "1:1", count: 1 },
            },
          },
        ],
        edges: [],
      },
    },
  });
  const started = await page.request.post(`${API}/api/workflows/${workflowId}/runs`, {
    data: { provider: "mock" },
  });
  const runId = ((await started.json()) as { run: { id: string } }).run.id;
  await expect
    .poll(
      async () => {
        const res = await page.request.get(`${API}/api/workflows/${workflowId}/runs/${runId}`);
        return ((await res.json()) as { run: { status: string } }).run.status;
      },
      { timeout: 30000 },
    )
    .toBe("succeeded");

  type AssetRow = {
    id: string;
    type: string;
    origin: string;
    workflow?: { name: string | null; state: string };
  };
  const listBefore = (await (await page.request.get(`${API}/api/assets`)).json()) as {
    assets: AssetRow[];
  };
  const mine = listBefore.assets.find((a) => a.workflow?.name === workflowName);
  expect(mine?.workflow?.state).toBe("active");

  // 删除整个工作流：运行历史清掉，产物保留并变为「已删除的工作流」
  const del = await page.request.delete(`${API}/api/workflows/${workflowId}`);
  expect(del.status()).toBe(200);
  const listAfter = (await (await page.request.get(`${API}/api/assets`)).json()) as {
    assets: AssetRow[];
  };
  expect(listAfter.assets.find((a) => a.id === mine?.id)?.workflow).toEqual({
    name: null,
    state: "workflow-deleted",
  });

  // 资产页：角标为「工作流 · 已删除」，未被引用所以可直接删
  await page.goto("/assets");
  const shortId = (mine?.id ?? "").slice(0, 8);
  const tile = page.locator(`div.group:has(img[alt="资产 ${shortId}"])`);
  await expect(tile).toBeVisible({ timeout: 10000 });
  await expect(tile.locator('span[aria-label="来源：工作流 · 已删除"]')).toBeVisible();

  await tile.hover();
  await tile.getByRole("button", { name: "删除" }).click();
  const dialog = page.getByRole("dialog", { name: "删除该资产？" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "确认删除" }).click();
  await expect(page.locator(`img[alt="资产 ${shortId}"]`)).toHaveCount(0);
});

test("资产页：被引用的素材在删除前就提示来源并禁用确认", async ({ page }) => {
  await waitServer(page);
  // 造一张 direct 产物（资产页最新第一格）
  const prompt = `E2E 引用拦截 ${Date.now()}`;
  createdTaskPrompts.push(prompt);
  const createdTask = await page.request.post(`${API}/api/tasks`, {
    data: {
      modelKey: "qwen-image-2.1-pro",
      provider: "mock",
      prompt,
      params: { size: "1K", ratio: "1:1", count: 1 },
    },
  });
  const taskId = ((await createdTask.json()) as { task: { id: string } }).task.id;
  await expect
    .poll(
      async () => {
        const res = await page.request.get(`${API}/api/tasks/${taskId}`);
        return ((await res.json()) as { task: { status: string } }).task.status;
      },
      { timeout: 30000 },
    )
    .toBe("succeeded");

  // 真实引用拦截规则由 server 单测覆盖；mock 产物地址固定且被模板画布共用，
  // e2e 无法造出可被真实引用的非 mock 素材，这里注入 usedBy 验证前置拦截与文案
  await page.route("**/api/assets", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await route.fetch();
    const body = (await response.json()) as { assets: { usedBy?: string[] }[] };
    body.assets = body.assets.map((asset, i) =>
      i === 0 ? { ...asset, usedBy: ["E2E 引用来源"] } : asset,
    );
    await route.fulfill({ response, json: body });
  });

  await page.goto("/assets");
  const tiles = page.locator('img[alt^="资产 "]');
  await expect(tiles.first()).toBeVisible({ timeout: 10000 });
  const before = await tiles.count();

  await tiles.first().hover();
  await page.getByRole("button", { name: "删除" }).first().click();
  const dialog = page.getByRole("dialog", { name: "该素材仍在使用，无法删除" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(/正被工作流「E2E 引用来源」引用/)).toBeVisible();
  await expect(dialog.getByRole("button", { name: "确认删除" })).toBeDisabled();

  // 取消关闭后资产仍在
  await dialog.getByRole("button", { name: "取消" }).click();
  await expect(tiles).toHaveCount(before);
  await page.unroute("**/api/assets");
});
