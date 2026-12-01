import { expect, test } from "@playwright/test";
import { waitServer } from "./helpers";

test("任务卡提示词 hover 出一键复制", async ({ page, context }) => {
  await waitServer(page);
  await page.goto("/gen?type=video");

  // 提示词带时间戳，保证唯一，避免命中历史遗留卡片
  const prompt = `白色卡通机器人原地挥手 ${Date.now()}，手臂自然摆动两次，固定正面机位，3D 卡通质感`;
  await page.getByPlaceholder(/输入文字或上传参考内容/).fill(prompt);
  await page.getByRole("button", { name: "立即生成" }).click();

  const card = page.getByLabel(/任务 /).filter({ hasText: prompt });
  await expect(card).toHaveCount(1);
  await expect(card.getByText("已成功", { exact: true })).toBeVisible({ timeout: 15000 });

  // 默认不显示复制按钮；hover 提示词后出现
  const copyBtn = card.getByRole("button", { name: "复制提示词" });
  await expect(copyBtn).toBeHidden();
  await card.getByText(prompt).first().hover();
  await expect(copyBtn).toBeVisible();

  // 点击复制：按钮回显「已复制」，剪贴板拿到完整提示词
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await copyBtn.click();
  await expect(copyBtn).toHaveText(/已复制/);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(prompt);

  // 清理：按 aria-label 精确删除本任务，避免误删同提示词的历史卡片
  const label = await card.getAttribute("aria-label");
  await card.getByLabel("删除").click();
  await page
    .getByRole("dialog", { name: "删除该生成任务？" })
    .getByRole("button", { name: "确认删除" })
    .click();
  await expect(page.getByLabel(label ?? "")).toHaveCount(0);
});
