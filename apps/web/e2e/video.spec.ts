import { expect, test } from "@playwright/test";
import { waitServer } from "./helpers";

test("视频生成全链路（mock provider）", async ({ page }) => {
  await waitServer(page);
  await page.goto("/gen");

  // 切到视频 Tab：模型下拉只剩视频模型，结果区默认筛选「视频」
  await page.getByRole("tab", { name: /视频生成/ }).click();
  await expect(page.getByText("Wan 3.0 Video", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "视频", exact: true })).toBeVisible();

  // 默认参数条与参考图一致：720P · 自适应 · 5s
  await expect(page.getByRole("button", { name: /720P · 自适应 · 5s/ })).toBeVisible();

  const submitBtn = page.getByRole("button", { name: "立即生成" });
  await expect(submitBtn).toBeDisabled();

  const prompt = `E2E 小猫奔跑 ${Date.now()}`;
  await page.getByPlaceholder(/输入文字或上传参考内容/).fill(prompt);
  await expect(submitBtn).toBeEnabled();
  await submitBtn.click();

  // 任务卡出现 → 成功 → 渲染 video 播放器（而非 img）
  const card = page.getByLabel(/任务 /).filter({ hasText: prompt });
  await expect(card).toBeVisible();
  await expect(card.getByText("已成功", { exact: true })).toBeVisible({ timeout: 15000 });
  await expect(card.locator("video")).toBeVisible();
  await expect(card.getByText("AI生视频")).toBeVisible();
  await expect(card.getByRole("link", { name: "下载" })).toBeVisible();

  // 资产页：视频分类能查到该产物
  await page.goto("/assets");
  await page.getByRole("button", { name: "视频", exact: true }).click();
  await expect(page.locator('video[aria-label^="视频资产 "]').first()).toBeVisible({
    timeout: 10000,
  });

  // 清理：删除任务，任务与资产一并移除，避免影响其它用例
  await page.goto("/gen");
  await page.getByRole("tab", { name: /视频生成/ }).click();
  const cardAgain = page.getByLabel(/任务 /).filter({ hasText: prompt });
  await cardAgain.getByLabel("删除").click();
  await page
    .getByRole("dialog", { name: "删除该生成任务？" })
    .getByRole("button", { name: "确认删除" })
    .click();
  await expect(cardAgain).toHaveCount(0);
});
