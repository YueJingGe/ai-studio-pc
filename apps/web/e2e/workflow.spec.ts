import { expect, test, type Page } from "@playwright/test";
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
  // 初始态：两个必需输入槽 + 参考站同款提示文案
  await expect(node.getByRole("button", { name: "视频上传" })).toBeVisible();
  await expect(node.getByRole("button", { name: "图生视频" })).toBeVisible();
  // 视频块只做这两项，不混入图片块的入口
  await expect(node.getByRole("button", { name: "参考图生图" })).toHaveCount(0);
  await expect(node.getByRole("button", { name: "图片上传" })).toHaveCount(0);
  await expect(
    node.getByText("动作模仿不支持提示词输入，请连接「模仿视频」和「图片」运行"),
  ).toBeVisible();
  // 缺输入时运行按钮置灰（无障碍名来自 title），且不出现「0 ×1」
  const runButton = node.locator('button[title="缺少必需输入，先连接素材"]');
  await expect(runButton).toBeDisabled();
  await expect(node.getByText("0 ×1")).toHaveCount(0);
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
  // 图片块底部只留「图片上传 / 参考图生图」两项
  await expect(imageNode.getByRole("button", { name: "图片上传" })).toBeVisible();
  await expect(imageNode.getByRole("button", { name: "参考图生图" })).toBeVisible();
  await expect(imageNode.getByRole("button", { name: "风格化转绘" })).toHaveCount(0);
  await expect(imageNode.getByRole("button", { name: "视频上传" })).toHaveCount(0);

  // 空提示词且无参考内容：运行按钮置灰不可点，tooltip 说明原因（对齐参考站）
  const emptyRun = imageNode.locator('button[title="提示词不能为空"]');
  await expect(emptyRun).toBeDisabled();
  await expect(imageNode.getByText(/×1/)).toHaveCount(0);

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

  await imageNode.getByRole("button", { name: /×1/ }).click();
  await expect(imageNode.getByAltText("生成结果").first()).toBeVisible({ timeout: 30000 });
  // 有产物后 hover 才出「替换 / 下载」胶囊，素材入口槽位自动收起
  await expect(imageNode.getByRole("button", { name: "替换" })).toHaveCount(1);
  await expect(imageNode.getByRole("button", { name: "图片上传" })).toHaveCount(0);
  await expect(imageNode.getByRole("button", { name: "参考图生图" })).toHaveCount(0);
  // 出现胶囊时参数条上移一层（-80px），两者不重叠
  await expect(imageNode.locator(".z-20.w-max")).toHaveCSS("top", "-80px");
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
  // 两个必需输入都接上：槽位与产物都不显示，卡片只剩标题 + 输入框
  await expect(node.locator("[data-prompt-box]")).toBeVisible();
  await expect(node.getByRole("button", { name: "视频上传" })).toHaveCount(0);
  await expect(node.getByRole("button", { name: "图生视频" })).toHaveCount(0);
  // 输入齐备后不再提示缺输入（提示只在缺输入时占位）
  await expect(node.getByText("动作模仿不支持提示词输入")).toHaveCount(0);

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
