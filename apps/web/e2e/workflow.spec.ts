import { expect, test, type Page } from "@playwright/test";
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

/** 造一张已完成任务的图片资产（mock 通道），供「从资产选择」用例使用 */
async function seedImageAsset(page: Page, prompt: string): Promise<void> {
  const created = await page.request.post(`${API}/api/tasks`, {
    data: {
      modelKey: "qwen-image-2.1-pro",
      provider: "mock",
      prompt,
      params: { size: "1K", ratio: "1:1", count: 1 },
    },
  });
  expect(created.ok()).toBeTruthy();
  const taskId = ((await created.json()) as { task: { id: string } }).task.id;
  await expect
    .poll(
      async () => {
        const res = await page.request.get(`${API}/api/tasks/${taskId}`);
        return ((await res.json()) as { task: { status: string } }).task.status;
      },
      { timeout: 30000 },
    )
    .toBe("succeeded");
}

/** 每个用例独立建工作流，避免与「最近编辑」的其他数据互相干扰 */
async function createWorkflow(page: Page): Promise<string> {
  const res = await page.request.post("http://127.0.0.1:8787/api/workflows", {
    data: { name: `E2E 工作流 ${Date.now()}` },
  });
  expect(res.ok()).toBeTruthy();
  const body = (await res.json()) as { workflow: { id: string } };
  createdWorkflowIds.push(body.workflow.id);
  return body.workflow.id;
}

async function connectNodes(page: Page, sourceText: string, targetText: string): Promise<void> {
  const sourceNode = page.locator(".react-flow__node").filter({ hasText: sourceText });
  const targetNode = page.locator(".react-flow__node").filter({ hasText: targetText });
  await expect(sourceNode).toHaveCount(1);
  await expect(targetNode).toHaveCount(1);
  // 节点刚插入时布局/尺寸可能还没稳定，取坐标前先等一下
  await page.waitForTimeout(200);
  const from = await sourceNode.locator(".react-flow__handle-right").boundingBox();
  const to = await targetNode.locator(".react-flow__handle-left").boundingBox();
  if (!from || !to) throw new Error("未找到连接点");
  const start = { x: from.x + from.width / 2, y: from.y + from.height / 2 };
  const end = { x: to.x + to.width / 2, y: to.y + to.height / 2 };
  // 先 hover 到源连接点（手柄默认 opacity 0，hover 后才可见），再拖到目标
  await page.mouse.move(start.x, start.y);
  await page.waitForTimeout(50);
  await page.mouse.down();
  await page.mouse.move(start.x + 20, start.y, { steps: 4 });
  await page.mouse.move(end.x, end.y, { steps: 20 });
  await page.mouse.up();
}

test("工作流画布：模板落图并自动保存", async ({ page }) => {
  await waitServer(page);
  const id = await createWorkflow(page);
  await page.goto(`/workflow/${id}`);

  await expect(page.getByText("今天要创作些什么？")).toBeVisible();
  await page.getByRole("button", { name: /全民唱跳模板/ }).click();

  // 模板三节点：两个素材块 + 一个动作模仿视频块（参数条展示注册表模型名）
  await expect(page.getByText("模仿视频")).toBeVisible();
  await expect(page.getByText("人物图片")).toBeVisible();
  await expect(page.getByText("PixVerse 动作模仿")).toBeVisible();
  await expect(page.getByText("已保存")).toBeVisible({ timeout: 15000 });

  // 刷新后图与名称都已持久化
  await page.reload();
  await expect(page.getByText("模仿视频")).toBeVisible();
  await expect(page.getByRole("button", { name: /全民唱跳模板/ })).toBeVisible();
});

test("工作流画布：动作模仿块无连接时给出输入槽与置灰运行按钮", async ({ page }) => {
  await waitServer(page);
  const id = await createWorkflow(page);
  const patched = await page.request.patch(`http://127.0.0.1:8787/api/workflows/${id}`, {
    data: {
      graph: {
        nodes: [
          {
            id: "motion",
            position: { x: 120, y: 120 },
            data: {
              kind: "video",
              prompt: "",
              modelKey: "pixverse-motion-mimic",
              params: { size: "720P", ratio: "自适应", count: 1, duration: 5, audio: false },
            },
          },
        ],
        edges: [],
      },
    },
  });
  expect(patched.ok()).toBeTruthy();
  await page.goto(`/workflow/${id}`);

  const node = page.locator(".react-flow__node");
  // 初始态：两个必需输入槽 + 从资产选择入口 + 参考站同款提示文案
  await expect(node.getByRole("button", { name: "视频上传" })).toBeVisible();
  await expect(node.getByRole("button", { name: "图生视频" })).toBeVisible();
  await expect(node.getByRole("button", { name: "从资产选择" })).toBeVisible();
  // 视频块不混入图片块的专属入口
  await expect(node.getByRole("button", { name: "参考图生图" })).toHaveCount(0);
  await expect(node.getByRole("button", { name: "图片上传" })).toHaveCount(0);
  await expect(
    node.getByText("动作模仿不支持提示词输入，请连接「模仿视频」和「图片」运行"),
  ).toBeVisible();
  // 缺输入时运行按钮置灰（无障碍名来自 title），且免费模型不展示价格
  const runButton = node.locator('button[title="缺少必需输入，先连接素材"]');
  await expect(runButton).toBeDisabled();
  await expect(runButton).toHaveText("↑");
  await expect(node.getByTitle(/单价/)).toHaveCount(0);
  // 无产物时参数条紧贴卡片上方（-48px）
  await expect(node.locator(".z-20.w-max")).toHaveCSS("top", "-48px");
  // 下载常驻参数条右端，无产物时置灰占位
  await expect(node.locator('[title="暂无产物可下载"]')).toBeVisible();
  // 无产物时 hover 不出「替换 / 下载」胶囊
  await expect(node.getByRole("button", { name: "替换" })).toHaveCount(0);
  // 点击（选中）态为紫色描边
  await node.getByText("视频块").click();
  await expect(node.locator(".rounded-2xl").first()).toHaveCSS(
    "border-color",
    "rgb(124, 107, 245)",
  );
});

test("工作流画布：添加节点、连线并运行到成功产物", async ({ page }) => {
  await waitServer(page);
  const id = await createWorkflow(page);
  await page.goto(`/workflow/${id}`);

  // 文本块 → 提示词
  await page.getByRole("button", { name: "添加一个节点块" }).click();
  await page.getByRole("menuitem", { name: /文本块/ }).click();
  const textNode = page.locator(".react-flow__node").filter({ hasText: "文本块" });
  await expect(textNode).toBeVisible();
  await textNode.getByRole("textbox").fill("一只橘猫在窗台上打哈欠");
  createdTaskPrompts.push("一只橘猫在窗台上打哈欠");

  // 把文本块拖到左侧，给图片块腾出位置
  const textBox = await textNode.boundingBox();
  if (!textBox) throw new Error("文本块未渲染");
  await page.mouse.move(textBox.x + 40, textBox.y + 12);
  await page.mouse.down();
  await page.mouse.move(textBox.x - 320, textBox.y + 12, { steps: 8 });
  await page.mouse.up();

  // 图片块（左侧浮动栏 +）：真实鼠标从 + 移向面板，途中经过空隙也不能收起
  const addButton = page.getByRole("button", { name: "添加节点" });
  await addButton.hover();
  const addMenu = page.getByRole("menu", { name: "添加节点" });
  await expect(addMenu).toBeVisible();
  const plusBox = await addButton.boundingBox();
  const menuBox = await addMenu.boundingBox();
  if (!plusBox || !menuBox) throw new Error("添加节点面板未渲染");
  await page.mouse.move(plusBox.x + plusBox.width, plusBox.y + plusBox.height / 2);
  await page.mouse.move(menuBox.x + 30, menuBox.y + menuBox.height / 2, { steps: 12 });
  await expect(addMenu).toBeVisible();
  await addMenu.getByRole("menuitem", { name: /图片块/ }).click();
  const imageNode = page.locator(".react-flow__node").filter({ hasText: "图片块" });
  await expect(imageNode).toBeVisible();
  // 图片块底部：图片上传 / 参考图生图 / 从资产选择
  await expect(imageNode.getByRole("button", { name: "图片上传" })).toBeVisible();
  await expect(imageNode.getByRole("button", { name: "参考图生图" })).toBeVisible();
  await expect(imageNode.getByRole("button", { name: "从资产选择" })).toBeVisible();
  await expect(imageNode.getByRole("button", { name: "风格化转绘" })).toHaveCount(0);
  await expect(imageNode.getByRole("button", { name: "视频上传" })).toHaveCount(0);

  // 空提示词且无参考内容：运行按钮置灰不可点，tooltip 说明原因（对齐参考站）
  const emptyRun = imageNode.locator('button[title="提示词不能为空"]');
  await expect(emptyRun).toBeDisabled();
  // 价格、数量、发送按钮三段分开展示
  await expect(imageNode.getByTitle(/单价/)).toBeVisible();
  await expect(imageNode.getByRole("group", { name: "生成数量" })).toBeVisible();
  await expect(emptyRun).toHaveText("↑");

  // 输入框有独立底色，与卡片/素材入口的底色区分开
  const promptBox = imageNode.locator("[data-prompt-box]");
  await expect(promptBox).toHaveCSS("background-color", "rgb(36, 36, 40)");
  await expect(imageNode.locator(".rounded-2xl").first()).toHaveCSS(
    "background-color",
    "rgb(27, 27, 29)",
  );

  // 选中描边按块类型着色：图片块橙、文本块青（视频块紫见上一个用例）
  await imageNode.locator(".rounded-2xl").first().click();
  await expect(imageNode.locator(".rounded-2xl").first()).toHaveCSS(
    "border-color",
    "rgb(217, 119, 87)",
  );
  await textNode.locator(".rounded-2xl").first().click();
  await expect(textNode.locator(".rounded-2xl").first()).toHaveCSS(
    "border-color",
    "rgb(103, 232, 249)",
  );

  await connectNodes(page, "文本块", "图片块");
  await expect(page.locator(".react-flow__edge")).toHaveCount(1);

  // 自动保存后再运行（页面内 startRun 会先落盘）
  await expect(page.getByText("已保存")).toBeVisible({ timeout: 15000 });

  await imageNode.getByRole("button", { name: "运行" }).click();
  await expect(imageNode.getByAltText("生成结果").first()).toBeVisible({ timeout: 30000 });
  // 产物常驻编辑区下方：提示词、参数条、素材入口都保留，生成块不再出现「替换」胶囊
  await expect(promptBox).toBeVisible();
  await expect(imageNode.locator(".z-20.w-max")).toBeVisible();
  await expect(imageNode.getByRole("button", { name: "图片上传" })).toBeVisible();
  await expect(imageNode.getByRole("button", { name: "参考图生图" })).toBeVisible();
  await expect(imageNode.getByRole("button", { name: /^替换/ })).toHaveCount(0);
  // 几何关系：产物在输入框下方
  const promptAfter = await promptBox.boundingBox();
  const resultAfter = await imageNode.getByAltText("生成结果").first().boundingBox();
  if (!promptAfter || !resultAfter) throw new Error("产物或输入框未渲染");
  expect(resultAfter.y).toBeGreaterThanOrEqual(promptAfter.y + promptAfter.height);
});

test("工作流画布：运行后自动重新拉取模型额度，不用整页刷新", async ({ page }) => {
  await waitServer(page);
  const id = await createWorkflow(page);
  const prompt = `E2E 额度刷新 ${Date.now()}`;
  createdTaskPrompts.push(prompt);
  // 预置单节点图：省掉添加/连线交互，本用例只关心额度刷新时机
  const patched = await page.request.patch(`${API}/api/workflows/${id}`, {
    data: {
      graph: {
        nodes: [
          {
            id: "node-quota",
            position: { x: 160, y: 160 },
            data: {
              kind: "image",
              prompt,
              modelKey: "qwen-image-2.1-pro",
              params: { size: "1K", ratio: "1:1", count: 1 },
            },
          },
        ],
        edges: [],
      },
    },
  });
  expect(patched.ok()).toBeTruthy();

  let modelsCalls = 0;
  page.on("request", (r) => {
    if (r.url().includes("/api/models")) modelsCalls += 1;
  });

  await page.goto(`/workflow/${id}`);
  const node = page.locator(".react-flow__node").first();
  await expect(node.locator('button[aria-haspopup="listbox"]')).toBeVisible();
  await page.waitForTimeout(500);
  const baseline = modelsCalls;
  expect(baseline).toBeGreaterThan(0);

  await node.getByRole("button", { name: "运行" }).click();
  await expect(node.getByAltText("生成结果").first()).toBeVisible({ timeout: 30000 });
  // 额度在服务端建任务时扣、失败时退回：运行推进与结束都要重新拉模型列表
  await expect.poll(() => modelsCalls).toBeGreaterThan(baseline);
});

test("工作流画布：从资产列表重进时恢复已生成产物", async ({ page }) => {
  await waitServer(page);
  const prompt = `E2E 恢复产物 ${Date.now()}`;
  createdTaskPrompts.push(prompt);
  const name = `E2E 恢复工作流 ${Date.now()}`;
  const created = await page.request.post(`${API}/api/workflows`, { data: { name } });
  expect(created.ok()).toBeTruthy();
  const id = ((await created.json()) as { workflow: { id: string } }).workflow.id;
  createdWorkflowIds.push(id);
  const patched = await page.request.patch(`${API}/api/workflows/${id}`, {
    data: {
      graph: {
        nodes: [
          {
            id: "img",
            position: { x: 160, y: 140 },
            data: {
              kind: "image",
              prompt,
              modelKey: "qwen-image-2.1-pro",
              params: { size: "1K", ratio: "1:1", count: 1 },
            },
          },
        ],
        edges: [],
      },
    },
  });
  expect(patched.ok()).toBeTruthy();

  await page.goto(`/workflow/${id}`);
  const node = page.locator(".react-flow__node").filter({ hasText: "图片块" });
  await node.getByRole("button", { name: "运行" }).click();
  await expect(node.getByAltText("生成结果").first()).toBeVisible({ timeout: 30000 });

  // 整页离开（内存 store 清空），从资产页工作流列表重新进入
  await page.goto("/assets?tab=workflow");
  await page.getByRole("button", { name, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/workflow/${id}$`));
  const reopened = page.locator(".react-flow__node").filter({ hasText: "图片块" });
  await expect(reopened.getByAltText("生成结果").first()).toBeVisible({ timeout: 15000 });
  // 编辑区与参数条常驻，产物仍在输入区下方
  await expect(reopened.locator("[data-prompt-box]")).toBeVisible();
  await expect(reopened.locator(".z-20.w-max")).toBeVisible();
});

test("工作流画布：参数条宽度随内容撑开且不折行", async ({ page }) => {
  await waitServer(page);
  const id = await createWorkflow(page);
  // Wan 3.0 Video 模型名较长 + 「自适应」比例，历史上会被挤成两行/竖排
  const patched = await page.request.patch(`http://127.0.0.1:8787/api/workflows/${id}`, {
    data: {
      graph: {
        nodes: [
          {
            id: "video",
            position: { x: 120, y: 160 },
            data: {
              kind: "video",
              prompt: "让画面中的两位人物自然互动，镜头缓慢推进",
              modelKey: "wan30-mock",
              params: { size: "720P", ratio: "自适应", count: 1, duration: 5, audio: true },
            },
          },
        ],
        edges: [],
      },
    },
  });
  expect(patched.ok()).toBeTruthy();
  await page.goto(`/workflow/${id}`);

  const node = page.locator(".react-flow__node");
  const bar = node.locator(".z-20.w-max");
  const card = node.locator(".rounded-2xl").first();
  await expect(bar).toBeVisible();

  // 参数条里的模型下拉与 AI 生成页一致：瓦片 / 名称 / 标签 / 描述 / 额度
  await node.getByRole("button", { name: /Wan 3.0 Video/ }).click();
  const listbox = node.getByRole("listbox", { name: "选择模型" });
  await expect(listbox).toBeVisible();
  await expect(listbox.getByRole("option", { name: /Wan2.2-I2V-Flash/ })).toBeVisible();
  await expect(listbox.getByText("首帧生视频，更快更省")).toBeVisible();
  await expect(listbox.getByText(/剩 \d+ \/ 共 \d+ 秒/).first()).toBeVisible();
  // 再点一次触发器收起下拉，避免遮住后续几何断言
  await node.getByRole("button", { name: /Wan 3.0 Video/ }).click();
  await expect(listbox).toHaveCount(0);

  const barBox = await bar.boundingBox();
  const cardBox = await card.boundingBox();
  if (!barBox || !cardBox) throw new Error("参数条未渲染");
  // 允许比卡片宽：宽度随内容变长（不再被卡片宽度挤成折行）
  expect(barBox.width).toBeGreaterThan(cardBox.width);
  // 单行：参数条高 40，模型名与「自适应」都是单行文本（折行会超过 30px）
  expect(Math.round(barBox.height)).toBe(40);
  for (const label of ["Wan 3.0 Video", "自适应"]) {
    const box = await node.getByText(label, { exact: true }).boundingBox();
    if (!box) throw new Error(`参数 ${label} 未渲染`);
    expect(box.height).toBeLessThan(30);
  }
});

test("工作流画布：模型下拉可用滚轮滚动，不会缩放画布", async ({ page }) => {
  await waitServer(page);
  const id = await createWorkflow(page);
  const patched = await page.request.patch(`${API}/api/workflows/${id}`, {
    data: {
      graph: {
        nodes: [
          {
            id: "video",
            position: { x: 120, y: 160 },
            data: {
              kind: "video",
              prompt: "让画面中的两位人物自然互动，镜头缓慢推进",
              modelKey: "wan30-mock",
              params: { size: "720P", ratio: "自适应", count: 1, duration: 5, audio: true },
            },
          },
        ],
        edges: [],
      },
    },
  });
  expect(patched.ok()).toBeTruthy();
  await page.goto(`/workflow/${id}`);

  const node = page.locator(".react-flow__node");
  await node.getByRole("button", { name: /Wan 3.0 Video/ }).click();
  const listbox = node.getByRole("listbox", { name: "选择模型" });
  await expect(listbox).toBeVisible();
  // 列表内容超出面板高度，才有可滚动的空间
  expect(await listbox.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(0);

  const viewportTransform = () =>
    page.locator(".react-flow__viewport").evaluate((el) => (el as HTMLElement).style.transform);
  const before = await viewportTransform();

  const box = await listbox.boundingBox();
  if (!box) throw new Error("模型下拉未渲染");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 240);

  // 滚轮滚动的是面板自身（nowheel），不是画布缩放
  await expect.poll(async () => listbox.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await expect.poll(viewportTransform).toBe(before);
});

test("工作流：侧栏入口进入空白草稿，不复用上次编辑", async ({ page }) => {
  await waitServer(page);
  // 先造一条已有工作流：入口不应再自动打开它
  await createWorkflow(page);

  await page.goto("/");
  await page.getByRole("link", { name: "工作流", exact: true }).click();
  await expect(page).toHaveURL(/\/workflow\/new$/);
  await expect(page.getByText("今天要创作些什么？")).toBeVisible();
  await expect(page.getByRole("button", { name: "未命名工作流", exact: true })).toBeVisible();
});

test("工作流画布：从资产选择直接作为当前块产物", async ({ page }) => {
  await waitServer(page);
  const prompt = `E2E 资产选择 ${Date.now()}`;
  createdTaskPrompts.push(prompt);
  await seedImageAsset(page, prompt);

  const id = await createWorkflow(page);
  await page.goto(`/workflow/${id}`);
  await page.getByRole("button", { name: "添加一个节点块" }).click();
  await page.getByRole("menuitem", { name: /图片块/ }).click();
  const imageNode = page.locator(".react-flow__node").filter({ hasText: "图片块" });
  await expect(imageNode).toBeVisible();

  await imageNode.getByRole("button", { name: "从资产选择" }).click();
  const dialog = page.getByRole("dialog", { name: "从资产选择" });
  await expect(dialog).toBeVisible();
  const assetButton = dialog.getByRole("button", { name: /选择资产/ }).first();
  await expect(assetButton).toBeVisible();
  // 资产预览按素材自身比例完整展示（不裁切/不压扁）
  await expect(dialog.locator("img[alt='资产预览']").first()).toHaveCSS("object-fit", "contain");
  await assetButton.click();
  await expect(dialog).toHaveCount(0);

  // 选中后直接成为该块产物：不新建参考素材节点、不连参考线；编辑区常驻，产物在下方
  await expect(imageNode.getByAltText("生成结果")).toBeVisible();
  await expect(imageNode.locator("[data-prompt-box]")).toBeVisible();
  await expect(page.getByText("参考图", { exact: true })).toHaveCount(0);
  await expect(page.locator(".react-flow__edge")).toHaveCount(0);
});

test("工作流画布：手工产物常驻输入区下方，不再出现替换胶囊", async ({ page }) => {
  await waitServer(page);
  const id = await createWorkflow(page);
  const manualUrl = "/static/mock/mock-2.svg";
  // 直接造一个带手工产物的图片块（图片上传 / 从资产选择后的持久化形态）
  await page.request.patch(`${API}/api/workflows/${id}`, {
    data: {
      graph: {
        nodes: [
          {
            id: "img",
            position: { x: 40, y: 80 },
            data: {
              kind: "image",
              prompt: "一只橘猫在草地上奔跑，电影感，浅景深",
              modelKey: "qwen-image-2.1-pro",
              params: { size: "1K", ratio: "1:1", count: 1 },
              manualOutputs: [manualUrl],
            },
          },
        ],
        edges: [],
      },
    },
  });
  await page.goto(`/workflow/${id}`);
  const imageNode = page.locator(".react-flow__node").filter({ hasText: "图片块" });

  // 编辑区与素材入口常驻，产物在输入区下方；生成块没有 hover「替换」胶囊
  await expect(imageNode.getByAltText("生成结果")).toHaveAttribute("src", manualUrl);
  await expect(imageNode.locator("[data-prompt-box]")).toBeVisible();
  await expect(imageNode.getByRole("button", { name: "图片上传" })).toBeVisible();
  await expect(imageNode.getByRole("button", { name: "从资产选择" })).toBeVisible();
  await expect(imageNode.getByRole("button", { name: /^替换/ })).toHaveCount(0);

  // 下载入口在参数条右端，指向当前产物
  await expect(imageNode.locator('a[title="下载产物"]')).toHaveAttribute("href", manualUrl);

  const prompt = await imageNode.locator("[data-prompt-box]").boundingBox();
  const result = await imageNode.getByAltText("生成结果").boundingBox();
  if (!prompt || !result) throw new Error("产物或输入框未渲染");
  expect(result.y).toBeGreaterThanOrEqual(prompt.y + prompt.height);
});

test("工作流画布：上游图片块连线未运行时，视频块不再误报缺首帧", async ({ page }) => {
  await waitServer(page);
  const id = await createWorkflow(page);
  const patched = await page.request.patch(`http://127.0.0.1:8787/api/workflows/${id}`, {
    data: {
      graph: {
        nodes: [
          {
            id: "i1",
            position: { x: -340, y: 120 },
            data: {
              kind: "image",
              prompt: "一只橘猫在窗台上",
              modelKey: "z-image-turbo",
              params: { size: "1K", ratio: "3:4", count: 1 },
            },
          },
          {
            id: "v1",
            position: { x: 140, y: 120 },
            data: {
              kind: "video",
              prompt: "镜头缓慢推近",
              modelKey: "wan22-i2v-flash",
              params: { size: "720P", ratio: "自适应", count: 1, duration: 5, audio: false },
            },
          },
        ],
        edges: [{ id: "e1", source: "i1", target: "v1" }],
      },
    },
  });
  expect(patched.ok()).toBeTruthy();
  await page.goto(`/workflow/${id}`);

  const videoNode = page.locator(".react-flow__node").filter({ hasText: "视频块" });
  // 上游图片块还没有产物，但连线已存在：首帧已算连接，不能提示缺输入
  await expect(videoNode.getByText(/缺少必需输入/)).toHaveCount(0);
  await expect(videoNode.getByRole("button", { name: "运行" })).toBeEnabled();
  // 图片块有提示词也可直接运行，不需要先跑一次才能点亮视频块
  const imageNode = page.locator(".react-flow__node").filter({ hasText: "图片块" });
  await expect(imageNode.getByRole("button", { name: "运行" })).toBeEnabled();
});

test("工作流画布：视频块输入齐备后，输入框下方留出呼吸区", async ({ page }) => {
  await waitServer(page);
  const id = await createWorkflow(page);
  const patched = await page.request.patch(`http://127.0.0.1:8787/api/workflows/${id}`, {
    data: {
      graph: {
        nodes: [
          {
            id: "v",
            position: { x: 140, y: 160 },
            data: {
              kind: "video",
              prompt: "",
              modelKey: "pixverse-motion-mimic",
              params: { size: "720P", ratio: "自适应", count: 1, duration: 5, audio: false },
            },
          },
          {
            id: "u1",
            position: { x: -340, y: 80 },
            data: {
              kind: "upload",
              mediaKind: "video",
              url: "/static/mock/mock-video-1.mp4",
              label: "参考视频",
            },
          },
          {
            id: "u2",
            position: { x: -340, y: 280 },
            data: {
              kind: "upload",
              mediaKind: "image",
              url: "/static/mock/mock-1.svg",
              label: "参考图",
            },
          },
        ],
        edges: [
          { id: "e1", source: "u1", target: "v" },
          { id: "e2", source: "u2", target: "v" },
        ],
      },
    },
  });
  expect(patched.ok()).toBeTruthy();
  await page.goto(`/workflow/${id}`);

  const node = page.locator(".react-flow__node").filter({ hasText: "视频块" });
  // 两个必需输入都接上且没有产物：槽位收起，卡片只剩标题 + 输入框
  await expect(node.locator("[data-prompt-box]")).toBeVisible();
  await expect(node.getByRole("button", { name: "视频上传" })).toHaveCount(0);
  await expect(node.getByRole("button", { name: "图生视频" })).toHaveCount(0);
  // 输入齐备后不再提示缺输入（提示只在缺输入时占位）
  await expect(node.getByText("动作模仿不支持提示词输入")).toHaveCount(0);

  // 参考素材块保留 hover「替换 / 下载」胶囊（只保留在这类节点上）
  const refNode = page.locator(".react-flow__node").filter({ hasText: "参考图" });
  await refNode.locator(".rounded-2xl").first().hover();
  await expect(refNode.getByRole("button", { name: "替换" })).toBeVisible();
  await expect(refNode.getByRole("link", { name: "下载" })).toBeVisible();

  // 输入框下沿到卡片下沿至少 10px：内容不贴着卡片边缘，看着不压迫
  // 画布 fitView 有缩放动画，轮询到动画结束再断言几何，避免缩放中途把间距量小
  await expect
    .poll(async () => {
      const box = await node.locator("[data-prompt-box]").boundingBox();
      const card = await node.locator(".rounded-2xl").first().boundingBox();
      if (!box || !card) return 0;
      return Math.round(card.y + card.height - (box.y + box.height));
    })
    .toBeGreaterThanOrEqual(10);
});

test("工作流：发布成功后跳转到资产-工作流列表", async ({ page }) => {
  await waitServer(page);
  const id = await createWorkflow(page);
  const detail = await page.request.get(`${API}/api/workflows/${id}`);
  const { workflow } = (await detail.json()) as { workflow: { name: string } };
  await page.request.patch(`${API}/api/workflows/${id}`, {
    data: {
      graph: {
        nodes: [
          {
            id: "img",
            position: { x: 140, y: 160 },
            data: {
              kind: "image",
              prompt: "发布跳转用例",
              modelKey: "qwen-image-2.1-pro",
              params: { size: "1K", ratio: "1:1", count: 1 },
            },
          },
        ],
        edges: [],
      },
    },
  });

  await page.goto(`/workflow/${id}`);
  await page.getByRole("button", { name: "发布", exact: true }).click();

  // 发布即离开编辑器，落在资产页的工作流 tab
  await expect(page).toHaveURL(/\/assets\?tab=workflow/);
  await expect(page.getByRole("button", { name: "工作流", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  // 列表里能看到刚发布的条目，并且带着已发布徽标
  const card = page.getByRole("button", { name: workflow.name, exact: true });
  await expect(card).toBeVisible();
  await expect(page.getByText("已发布").first()).toBeVisible();
});

test("工作流：已发布画布只读，取消发布后恢复编辑", async ({ page }) => {
  await waitServer(page);
  const id = await createWorkflow(page);
  const graphOf = (prompt: string) => ({
    nodes: [
      {
        id: "img",
        position: { x: 140, y: 160 },
        data: {
          kind: "image",
          prompt,
          modelKey: "qwen-image-2.1-pro",
          params: { size: "1K", ratio: "1:1", count: 1 },
        },
      },
    ],
    edges: [],
  });
  const saved = await page.request.patch(`${API}/api/workflows/${id}`, {
    data: { graph: graphOf("发布前的提示词") },
  });
  expect(saved.ok()).toBeTruthy();
  const published = await page.request.patch(`${API}/api/workflows/${id}`, {
    data: { status: "published" },
  });
  expect(published.ok()).toBeTruthy();

  // 服务端硬拦：已发布时普通保存不能改图
  const blocked = await page.request.patch(`${API}/api/workflows/${id}`, {
    data: { graph: graphOf("偷偷改掉") },
  });
  expect(blocked.status()).toBe(400);
  expect(((await blocked.json()) as { code: string }).code).toBe("WORKFLOW_LOCKED");

  await page.goto(`/workflow/${id}`);
  const node = page.locator(".react-flow__node").filter({ hasText: "图片块" });
  const prompt = node.locator("[data-node-prompt]");
  await expect(prompt).toHaveAttribute("readonly", "");
  // 编辑入口全部隐藏：节点运行、素材入口、左侧添加节点
  await expect(node.getByRole("button", { name: "运行" })).toHaveCount(0);
  await expect(node.getByRole("button", { name: "图片上传" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "添加节点" })).toHaveCount(0);
  // 只读只限制编辑，不限制执行：整图运行仍可用
  await expect(page.getByRole("button", { name: "运行工作流" })).toBeVisible();

  // 取消发布后恢复编辑
  await page.getByText("已发布", { exact: true }).click();
  await page.getByRole("menuitem", { name: "取消发布并编辑" }).click();
  await expect(prompt).not.toHaveAttribute("readonly", "");
  await prompt.fill("取消发布后的新提示词");
  await expect
    .poll(async () => {
      const res = await page.request.get(`${API}/api/workflows/${id}`);
      const body = (await res.json()) as {
        workflow: { graph: { nodes: { data: { prompt?: string } }[] } };
      };
      return body.workflow.graph.nodes[0]?.data.prompt;
    })
    .toBe("取消发布后的新提示词");
});
