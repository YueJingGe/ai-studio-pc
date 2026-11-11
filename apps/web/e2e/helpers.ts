import { expect, type Page } from "@playwright/test";

/** 冷启动竞态防护：先等 server 就绪再进页面 */
export async function waitServer(page: Page): Promise<void> {
  await expect
    .poll(
      async () => {
        try {
          return (await page.request.get("http://127.0.0.1:8787/api/health")).ok();
        } catch {
          return false;
        }
      },
      { timeout: 30000 },
    )
    .toBe(true);
}
