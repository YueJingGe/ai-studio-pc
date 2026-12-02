import type { WorkflowNodeRunView } from "@ai-studio/contracts";
import { useWorkflowStore } from "../store/workflowStore";

/** 读取当前图最近一次 run 中该节点的执行状态（未运行返回 null） */
export function useNodeRun(nodeId: string): WorkflowNodeRunView | null {
  return useWorkflowStore((s) => s.run?.nodes.find((n) => n.nodeId === nodeId) ?? null);
}

/** 文本/素材块本身没有产物，交给下游的提示词或参考素材 */
export function outputsOf(run: WorkflowNodeRunView | null): string[] {
  return run?.outputs ?? [];
}
