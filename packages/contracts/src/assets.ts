import { z } from "zod";

export const AssetType = z.enum(["image", "video", "audio"]);
export type AssetType = z.infer<typeof AssetType>;

/** 产物来源：direct=AI 生成页提交；workflow=工作流节点产物 */
export const AssetOrigin = z.enum(["direct", "workflow"]);
export type AssetOrigin = z.infer<typeof AssetOrigin>;

/**
 * 工作流产物的状态（四种，角标分别对应）：
 * - active：产出节点仍在当前画布上，且该产物就是节点当前展示的产物（可复现）
 * - superseded：产出节点仍在画布上，但节点已产出更新的产物，这是被替换下来的旧一版
 * - node-removed：产出节点已从画布移除（画布改版遗留）
 * - workflow-deleted：所属工作流已删除（运行记录也没了），彻底无主
 */
export const AssetWorkflowState = z.enum([
  "active",
  "superseded",
  "node-removed",
  "workflow-deleted",
]);
export type AssetWorkflowState = z.infer<typeof AssetWorkflowState>;

export const AssetWorkflowSource = z.object({
  /** 工作流名；工作流已删除时无法追溯，为 null */
  name: z.string().nullable(),
  state: AssetWorkflowState,
});
export type AssetWorkflowSource = z.infer<typeof AssetWorkflowSource>;

export const AssetView = z.object({
  id: z.string(),
  type: AssetType,
  url: z.string(),
  taskId: z.string(),
  modelKey: z.string(),
  createdAt: z.number(),
  origin: AssetOrigin,
  /** 工作流产物的来源明细；origin=direct 时缺省 */
  workflow: AssetWorkflowSource.optional(),
  /** 当前画布引用该素材的工作流名（manualOutputs / 素材块），非空时不可直接删除 */
  usedBy: z.array(z.string()),
});
export type AssetView = z.infer<typeof AssetView>;

export const AssetListQuery = z.object({ type: AssetType.optional() });
export type AssetListQuery = z.infer<typeof AssetListQuery>;
