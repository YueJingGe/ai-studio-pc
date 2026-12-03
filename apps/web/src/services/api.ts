import type {
  ApiErrorEnvelope,
  AssetView,
  CreateTaskInput,
  CreateWorkflowInput,
  ModelInfo,
  ProviderKey,
  ProviderOption,
  StartWorkflowRunInput,
  TaskView,
  UpdateWorkflowInput,
  WorkflowRunView,
  WorkflowSummary,
  WorkflowTemplate,
  WorkflowView,
} from "@ai-studio/contracts";

const BASE = "/api";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      "x-request-id": crypto.randomUUID(),
      ...(init?.body ? { "content-type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as ApiErrorEnvelope | null;
    throw new Error(body?.message ?? `请求失败: ${res.status}`);
  }
  return (await res.json()) as T;
}

export const api = {
  models: (provider?: ProviderKey) =>
    request<{ models: ModelInfo[] }>(
      `/models${provider ? `?provider=${encodeURIComponent(provider)}` : ""}`,
    ),
  providers: () => request<{ providers: ProviderOption[] }>("/providers"),
  createTask: (input: CreateTaskInput) =>
    request<{ task: TaskView }>("/tasks", { method: "POST", body: JSON.stringify(input) }),
  task: (id: string) => request<{ task: TaskView }>(`/tasks/${encodeURIComponent(id)}`),
  tasks: () => request<{ tasks: TaskView[] }>("/tasks"),
  /** 全部产物（含工作流节点产物，返回项带 origin 供界面标注来源） */
  assets: (query?: { type?: string }) => {
    const qs = query?.type ? `?${new URLSearchParams({ type: query.type }).toString()}` : "";
    return request<{ assets: AssetView[] }>(`/assets${qs}`);
  },
  cancelTask: (id: string) =>
    request<{ task: TaskView }>(`/tasks/${encodeURIComponent(id)}/cancel`, { method: "POST" }),
  deleteTask: (id: string) =>
    request<{ ok: true }>(`/tasks/${encodeURIComponent(id)}`, { method: "DELETE" }),
  deleteAsset: (id: string) =>
    request<{ ok: true }>(`/assets/${encodeURIComponent(id)}`, { method: "DELETE" }),
  /**
   * 上传文件。用 XHR 而非 fetch：需要 upload.onprogress 给产物替换的中间态提供进度
   * （fetch 没有上传进度事件）。
   */
  upload: (
    file: File,
    opts?: { onProgress?: (percent: number) => void },
  ): Promise<{ url: string }> =>
    new Promise((resolve, reject) => {
      const form = new FormData();
      form.append("file", file);
      const xhr = new XMLHttpRequest();
      xhr.open("POST", `${BASE}/uploads`);
      xhr.setRequestHeader("x-request-id", crypto.randomUUID());
      xhr.upload.onprogress = (event) => {
        if (!event.lengthComputable) return;
        // 上传完成不等于服务端已落盘，留 99% 给 onload 前一步
        opts?.onProgress?.(Math.min(99, Math.round((event.loaded / event.total) * 100)));
      };
      xhr.onload = () => {
        if (xhr.status < 200 || xhr.status >= 300) {
          let message = `上传失败: ${xhr.status}`;
          try {
            const body = JSON.parse(xhr.responseText) as ApiErrorEnvelope | null;
            if (body?.message) message = body.message;
          } catch {
            /* 响应不是 JSON 错误信封时用状态码文案 */
          }
          reject(new Error(message));
          return;
        }
        try {
          resolve(JSON.parse(xhr.responseText) as { url: string });
        } catch {
          reject(new Error("上传失败: 响应解析错误"));
        }
      };
      xhr.onerror = () => reject(new Error("上传失败: 网络错误"));
      xhr.send(form);
    }),
  workflows: {
    list: () => request<{ workflows: WorkflowSummary[] }>("/workflows"),
    templates: () => request<{ templates: WorkflowTemplate[] }>("/workflows/templates"),
    create: (input: CreateWorkflowInput) =>
      request<{ workflow: WorkflowView }>("/workflows", {
        method: "POST",
        body: JSON.stringify(input),
      }),
    get: (id: string) =>
      request<{ workflow: WorkflowView }>(`/workflows/${encodeURIComponent(id)}`),
    update: (id: string, input: UpdateWorkflowInput) =>
      request<{ workflow: WorkflowView }>(`/workflows/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify(input),
      }),
    remove: (id: string) =>
      request<{ ok: true }>(`/workflows/${encodeURIComponent(id)}`, { method: "DELETE" }),
    startRun: (id: string, input: StartWorkflowRunInput = {}) =>
      request<{ run: WorkflowRunView }>(`/workflows/${encodeURIComponent(id)}/runs`, {
        method: "POST",
        body: JSON.stringify(input),
      }),
    runs: (id: string, limit = 20) =>
      request<{ runs: WorkflowRunView[] }>(
        `/workflows/${encodeURIComponent(id)}/runs?limit=${limit}`,
      ),
    /** 重开画布恢复产物：最近一次 run（已结束则跨 run 聚合每个节点的最近产物） */
    latestRun: (id: string) =>
      request<{ run: WorkflowRunView | null }>(`/workflows/${encodeURIComponent(id)}/latest-run`),
    run: (id: string, runId: string) =>
      request<{ run: WorkflowRunView }>(
        `/workflows/${encodeURIComponent(id)}/runs/${encodeURIComponent(runId)}`,
      ),
    cancelRun: (id: string, runId: string) =>
      request<{ run: WorkflowRunView }>(
        `/workflows/${encodeURIComponent(id)}/runs/${encodeURIComponent(runId)}/cancel`,
        { method: "POST" },
      ),
  },
};
