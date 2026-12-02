import { useQuery } from "@tanstack/react-query";
import { TERMINAL_WORKFLOW_RUN_STATUSES, type WorkflowRunView } from "@ai-studio/contracts";
import { api } from "../../../services/api";

/** 轮询 run 进度：1s→2s→4s→8s 退避，终态自停（与任务轮询同一策略） */
export function useWorkflowRunQuery(workflowId: string | null, run: WorkflowRunView | null) {
  const runId = run?.id ?? null;
  const active = run ? !TERMINAL_WORKFLOW_RUN_STATUSES.includes(run.status) : false;
  return useQuery({
    queryKey: ["workflow-run", workflowId, runId],
    queryFn: () => api.workflows.run(workflowId!, runId!),
    enabled: Boolean(workflowId && runId && active),
    refetchInterval: (query) => {
      const status = query.state.data?.run.status ?? run?.status ?? "queued";
      if (TERMINAL_WORKFLOW_RUN_STATUSES.includes(status)) return false;
      const attempts = Math.min(Math.max(query.state.dataUpdateCount - 1, 0), 3);
      return Math.min(8000, 1000 * 2 ** attempts);
    },
  });
}
