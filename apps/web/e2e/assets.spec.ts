import { expect, test } from "@playwright/test";
import { waitServer } from "./helpers";

test("资产页：生成产物入库 → hover 面板下载/删除 → 删除后计数减一", async ({ page }) => {
  await waitServer(page);

  // 先造一个成功的任务，保证资产页至少有一条今天的数据
  await page.goto("/gen");
  const prompt = `E2E 资产链路 ${Date.now()}`;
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
});
