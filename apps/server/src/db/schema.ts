import { integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const models = sqliteTable("models", {
  modelKey: text("model_key").primaryKey(),
  name: text("name").notNull(),
  type: text("type").notNull(),
  desc: text("desc").notNull(),
  tag: text("tag"),
  price: integer("price").notNull(),
  capabilitiesJson: text("capabilities_json").notNull(),
  paramsJson: text("params_json").notNull(),
});

export const tasks = sqliteTable("tasks", {
  id: text("id").primaryKey(),
  modelKey: text("model_key").notNull(),
  /** 创建时的执行通道（逻辑名）；额度扣减/退回依据，不下发前端 */
  provider: text("provider").notNull().default("mock"),
  status: text("status").notNull(),
  prompt: text("prompt").notNull(),
  paramsJson: text("params_json").notNull(),
  refImagesJson: text("ref_images_json").notNull(),
  /** 视频参考素材 [{kind,url}]；历史行缺列时由增量迁移补 [] */
  refMediaJson: text("ref_media_json").notNull().default("[]"),
  outputsJson: text("outputs_json").notNull(),
  credit: integer("credit").notNull(),
  error: text("error"),
  providerRefJson: text("provider_ref_json"),
  /** 任务来源：direct=界面直接生成；workflow=工作流节点任务（默认不出现在 AI 生成页） */
  origin: text("origin").notNull().default("direct"),
  /** 工作流节点任务归属的运行 id；直接生成时为 null */
  workflowRunId: text("workflow_run_id"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const assets = sqliteTable("assets", {
  id: text("id").primaryKey(),
  type: text("type").notNull(),
  url: text("url").notNull(),
  taskId: text("task_id").notNull(),
  modelKey: text("model_key").notNull(),
  createdAt: integer("created_at").notNull(),
});

/** 免费额度自记账：仅存运行期可变的 remaining；total/expireAt 写死在注册表 */
export const quotas = sqliteTable("quotas", {
  modelKey: text("model_key").primaryKey(),
  remaining: integer("remaining").notNull(),
});

/** 工作流项目：graph 为节点图 JSON（见 contracts.WorkflowGraph） */
export const workflows = sqliteTable("workflows", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  graphJson: text("graph_json").notNull(),
  status: text("status").notNull(),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

/** 一次运行：graph_json 为触发时快照，运行期编辑不影响本次 */
export const workflowRuns = sqliteTable("workflow_runs", {
  id: text("id").primaryKey(),
  workflowId: text("workflow_id").notNull(),
  graphJson: text("graph_json").notNull(),
  provider: text("provider").notNull(),
  status: text("status").notNull(),
  error: text("error"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

/** 运行内逐节点状态：task_id 指向节点生成的普通任务行 */
export const workflowNodeRuns = sqliteTable(
  "workflow_node_runs",
  {
    runId: text("run_id").notNull(),
    nodeId: text("node_id").notNull(),
    status: text("status").notNull(),
    taskId: text("task_id"),
    outputsJson: text("outputs_json").notNull().default("[]"),
    /** 逐任务状态 JSON（多图拆分后每张一个任务）；旧行缺列时补 [] */
    tasksJson: text("tasks_json").notNull().default("[]"),
    error: text("error"),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.runId, t.nodeId] })],
);
