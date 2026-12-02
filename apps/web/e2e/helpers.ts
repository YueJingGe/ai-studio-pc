import { expect, type Page } from "@playwright/test";

const API = "http://127.0.0.1:8787";

/** 删除测试创建的工作流（套用模板会被改名，必须按 id 清理） */
export async function deleteWorkflow(page: Page, id: string): Promise<void> {
  try {
    await page.request.delete(`${API}/api/workflows/${id}`);
  } catch {
    /* 测试失败时 server 可能已退出，清理由下一次运行兜底 */
  }
}

/** 按提示词删除测试造的任务及其产物资产，避免污染开发库 */
export async function deleteTasksByPrompt(page: Page, prompt: string): Promise<void> {
  try {
    const tasksRes = await page.request.get(`${API}/api/tasks?origin=all`);
    if (!tasksRes.ok()) return;
    const { tasks } = (await tasksRes.json()) as {
      tasks: Array<{ id: string; prompt: string }>;
    };
    const ids = tasks.filter((t) => t.prompt === prompt).map((t) => t.id);
    if (ids.length === 0) return;
    const assetsRes = await page.request.get(`${API}/api/assets`);
    const { assets } = (await assetsRes.json()) as {
      assets: Array<{ id: string; taskId: string }>;
    };
    for (const asset of assets.filter((a) => ids.includes(a.taskId))) {
      await page.request.delete(`${API}/api/assets/${asset.id}`);
    }
    for (const id of ids) await page.request.delete(`${API}/api/tasks/${id}`);
  } catch {
    /* 测试失败时 server 可能已退出，清理由下一次运行兜底 */
  }
}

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
