import { expect, test } from "@playwright/test";
import { waitServer } from "./helpers";

test("切换模型保留提示词与首帧；刷新后仍停在当前 Tab", async ({ page }) => {
  await waitServer(page);
  await page.goto("/gen");
  await page.getByRole("tab", { name: /视频生成/ }).click();
  // Tab 写进 URL，刷新/分享都能回到同一 Tab
  await expect(page).toHaveURL(/type=video/);

  // 换成首帧模型：出现「首帧生成」模式按钮
  await page
    .getByRole("button", { name: /Wan 3\.0 Video/ })
    .first()
    .click();
  await page.getByRole("option", { name: /Wan2\.5-I2V-Preview/ }).click();
  await expect(page.getByRole("button", { name: /首帧生成/ })).toBeVisible();

  // 首帧用 URL 添加（免文件上传），再写提示词
  await page.getByRole("button", { name: "输入 URL" }).click();
  await page.getByLabel("素材 URL").fill("https://cdn.example.com/robot.png");
  await page.getByRole("button", { name: "添加", exact: true }).click();
  await expect(page.getByRole("button", { name: "在提示词中引用首帧" })).toBeVisible();

  const prompt = "机器人挥手转圈演示";
  const promptBox = page.getByPlaceholder(/输入文字或上传参考内容/);
  await promptBox.fill(prompt);

  // 换到另一个首帧模型：提示词与首帧都不应被清空
  await page
    .getByRole("button", { name: /Wan2\.5-I2V-Preview/ })
    .first()
    .click();
  await page.getByRole("option", { name: /Wan2\.2-I2V-Plus/ }).click();
  await expect(promptBox).toHaveValue(prompt);
  await expect(page.getByRole("button", { name: "在提示词中引用首帧" })).toBeVisible();

  // 刷新：仍停在视频 Tab（草稿会重置，但 Tab 不丢）
  await page.reload();
  await expect(page.getByRole("tab", { name: /视频生成/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByPlaceholder(/输入文字或上传参考内容/)).toBeVisible();
});
