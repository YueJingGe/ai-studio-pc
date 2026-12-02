import { expect, test } from "@playwright/test";
import { deleteTasksByPrompt, deleteWorkflow, waitServer } from "./helpers";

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
