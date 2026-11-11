import { expect, test } from "@playwright/test";
import { waitServer } from "./helpers";

/**
 * 取消链路：mock provider 有 ~1.8s 的可取消窗口（<600ms 排队、<1800ms 生成中），
 * 因此提交后立即点击取消。服务端取消语义的确定性覆盖在 apps/server/tests/cancel.integration.test.ts。
 */
test("生成中取消任务 → 已取消终态，不产出资产", async ({ page }) => {
  await waitServer(page);
  await page.goto("/gen");

  const prompt = `E2E 取消链路 ${Date.now()}`;
  await page.getByPlaceholder("输入你的要求，AI生成图片").fill(prompt);
  await page.getByRole("button", { name: "立即生成" }).click();

  const card = page.getByLabel(/任务 /).filter({ hasText: prompt });
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: /取消生成/ }).click();

  await expect(card.getByText("已取消", { exact: true })).toBeVisible({ timeout: 10000 });
  await expect(card.getByText(/未产出资产/)).toBeVisible();
  await expect(card.getByRole("button", { name: /取消生成/ })).toHaveCount(0);

  // 终态稳定：等过 mock 本该出图的时间点，仍保持已取消
  await page.waitForTimeout(2500);
  await expect(card.getByText("已取消", { exact: true })).toBeVisible();

  await card.getByLabel("删除").click();
  await page
    .getByRole("dialog", { name: "删除该生成任务？" })
    .getByRole("button", { name: "确认删除" })
    .click();
  await expect(card).toHaveCount(0);
});
