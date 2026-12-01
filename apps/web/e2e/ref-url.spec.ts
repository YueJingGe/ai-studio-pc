import { expect, test } from "@playwright/test";
import { waitServer } from "./helpers";

test("参考素材支持手工输入公网 URL", async ({ page }) => {
  await waitServer(page);
  await page.goto("/gen");
  await page.getByRole("tab", { name: /视频生成/ }).click();

  await page.getByRole("button", { name: "输入 URL" }).click();
  // 类型切换：视频（用 aria-pressed 区分结果区的「视频」筛选按钮）
  await page.locator("button[aria-pressed]").filter({ hasText: "视频" }).click();

  const urlInput = page.getByLabel("素材 URL");
  // 非法地址：就地提示，不写入素材
  await urlInput.fill("not-a-url");
  await page.getByRole("button", { name: "添加", exact: true }).click();
  await expect(page.getByText(/请输入以 http:\/\/ 或 https:\/\/ 开头/)).toBeVisible();

  // 合法公网直链：出现视频缩略图，可移除
  await urlInput.fill("https://cdn.example.com/a.mp4");
  await page.getByRole("button", { name: "添加", exact: true }).click();
  await expect(page.getByRole("button", { name: "在提示词中引用视频1" })).toBeVisible();

  await page.getByRole("button", { name: "移除视频1" }).click();
  await expect(page.getByRole("button", { name: "在提示词中引用视频1" })).toHaveCount(0);
});
