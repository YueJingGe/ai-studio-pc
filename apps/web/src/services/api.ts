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
  assets: (type?: string) =>
    request<{ assets: AssetView[] }>(`/assets${type ? `?type=${encodeURIComponent(type)}` : ""}`),
  cancelTask: (id: string) =>
    request<{ task: TaskView }>(`/tasks/${encodeURIComponent(id)}/cancel`, { method: "POST" }),
  deleteTask: (id: string) =>
    request<{ ok: true }>(`/tasks/${encodeURIComponent(id)}`, { method: "DELETE" }),
  deleteAsset: (id: string) =>
    request<{ ok: true }>(`/assets/${encodeURIComponent(id)}`, { method: "DELETE" }),
  upload: async (file: File): Promise<{ url: string }> => {
    const form = new FormData();
    form.append("file", file);
    const res = await fetch(`${BASE}/uploads`, {
      method: "POST",
      body: form,
      headers: { "x-request-id": crypto.randomUUID() },
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as ApiErrorEnvelope | null;
      throw new Error(body?.message ?? `上传失败: ${res.status}`);
    }
    return (await res.json()) as { url: string };
  },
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
