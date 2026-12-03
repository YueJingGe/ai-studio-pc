import { eq } from "drizzle-orm";
import type {
  RefMedia,
  WorkflowBlockData,
  WorkflowGraph,
  WorkflowNode,
} from "@ai-studio/contracts";
import type { Db } from "../../db/client.js";
import { models } from "../../db/schema.js";
import { MODEL_REGISTRY, mockOnlyModelKeys } from "../../config/modelRegistry.js";

/** mock 演示专用模型：真实通道不存在，运行前直接拦下，避免前面的节点先扣额度 */
const MOCK_ONLY_MODELS = mockOnlyModelKeys();

/** 图校验与执行所需的模型信息（DB 行为准，缺失回退注册表） */
export interface WorkflowModel {
  modelKey: string;
  name: string;
  type: "image" | "video";
  capabilities: { supportsPrompt: boolean; requiresInputs: string[] };
  params: {
    sizes: string[];
    ratios: string[];
    maxCount: number;
    durations?: number[];
    supportsAudio?: boolean;
  };
}

export interface GraphIssue {
  code: string;
  message: string;
  nodeId?: string;
}

/** 生成块（会真正提交任务） */
export function isGeneratingNode(node: WorkflowNode): node is WorkflowNode & {
  data: Extract<WorkflowBlockData, { kind: "image" | "video" }>;
} {
  return node.data.kind === "image" || node.data.kind === "video";
}

/** 生成块的手工产物（「替换 → 图片上传 / 从资产选择」直接指定），空数组表示没有 */
export function manualOutputsOf(node: WorkflowNode): string[] {
  return isGeneratingNode(node) ? (node.data.manualOutputs ?? []) : [];
}

/** 模型解析：seed 后的 DB 行优先，未入库时用注册表兜底（校验失败仍会被任务接口拦下） */
export function loadWorkflowModel(db: Db, modelKey: string): WorkflowModel | null {
  const row = db.select().from(models).where(eq(models.modelKey, modelKey)).all()[0];
  if (row) {
    return {
      modelKey: row.modelKey,
      name: row.name,
      type: row.type as "image" | "video",
      capabilities: JSON.parse(row.capabilitiesJson) as WorkflowModel["capabilities"],
      params: JSON.parse(row.paramsJson) as WorkflowModel["params"],
    };
  }
  const entry = MODEL_REGISTRY.find((m) => m.modelKey === modelKey);
  if (!entry) return null;
  return {
    modelKey: entry.modelKey,
    name: entry.name,
    type: entry.type,
    capabilities: entry.capabilities,
    params: entry.params,
  };
}

/** Kahn 拓扑排序；cyclic 表示存在环（节点未全部排序） */
export function topoSort(graph: WorkflowGraph): { order: WorkflowNode[]; cyclic: boolean } {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const indegree = new Map<string, number>();
  const outs = new Map<string, string[]>();
  for (const node of graph.nodes) {
    indegree.set(node.id, 0);
    outs.set(node.id, []);
  }
  for (const edge of graph.edges) {
    if (!byId.has(edge.source) || !byId.has(edge.target)) continue;
    indegree.set(edge.target, (indegree.get(edge.target) ?? 0) + 1);
    outs.get(edge.source)?.push(edge.target);
  }
  const queue = graph.nodes.filter((n) => (indegree.get(n.id) ?? 0) === 0).map((n) => n.id);
  const order: WorkflowNode[] = [];
  while (queue.length > 0) {
    const id = queue.shift();
    if (!id) break;
    const node = byId.get(id);
    if (node) order.push(node);
    for (const next of outs.get(id) ?? []) {
      const left = (indegree.get(next) ?? 1) - 1;
      indegree.set(next, left);
      if (left === 0) queue.push(next);
    }
  }
  return { order, cyclic: order.length !== graph.nodes.length };
}

/** 取目标节点及其全部上游祖先（节点单独运行时只跑相关子图） */
export function ancestorsOf(graph: WorkflowGraph, nodeIds: string[]): Set<string> {
  const parents = new Map<string, string[]>();
  for (const edge of graph.edges) {
    const list = parents.get(edge.target) ?? [];
    list.push(edge.source);
    parents.set(edge.target, list);
  }
  const seen = new Set<string>();
  const stack = [...nodeIds];
  while (stack.length > 0) {
    const id = stack.pop();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    for (const parent of parents.get(id) ?? []) stack.push(parent);
  }
  return seen;
}

/** 上游节点能提供的输入类型 */
function upstreamKindOf(node: WorkflowNode): "text" | "image" | "video" | null {
  switch (node.data.kind) {
    case "text":
      return "text";
    case "upload":
      return node.data.mediaKind;
    case "image":
      return "image";
    case "video":
      return "video";
  }
}

/** 首帧类模型：能力只要求 image（万相图生视频 2.x / wan25 等） */
export function isFirstFrameModel(model: WorkflowModel): boolean {
  return (
    model.capabilities.requiresInputs.length > 0 &&
    model.capabilities.requiresInputs.every((kind) => kind === "image")
  );
}

/** 结构校验：只查顶点/重复/自环/环，草稿保存时用（允许未完成的节点） */
export function validateWorkflowStructure(graph: WorkflowGraph): GraphIssue | null {
  const ids = new Set<string>();
  for (const node of graph.nodes) {
    if (ids.has(node.id)) return { code: "DUPLICATE_NODE", message: `节点 id 重复: ${node.id}` };
    ids.add(node.id);
  }
  for (const edge of graph.edges) {
    if (!ids.has(edge.source) || !ids.has(edge.target)) {
      return { code: "DANGLING_EDGE", message: "连线指向不存在的节点" };
    }
    if (edge.source === edge.target) {
      return { code: "SELF_LOOP", message: "节点不能连接到自己" };
    }
  }
  const { cyclic } = topoSort(graph);
  if (cyclic) return { code: "CYCLIC_GRAPH", message: "节点连接存在循环，请检查连线" };
  return null;
}

/**
 * 图校验：结构（顶点/环）、模型与参数档位、必需输入是否由上游满足。
 * forRun=true 时额外要求至少一个生成节点（发布/运行前置条件）。
 * provider 为实际执行通道：非 mock 时提前拦截演示专用模型与演示素材，
 * 避免跑到一半才失败（前面节点已经消耗真实额度）。
 */
export function validateWorkflowGraph(
  db: Db,
  graph: WorkflowGraph,
  opts: { forRun?: boolean; provider?: string } = {},
): GraphIssue | null {
  if (opts.forRun && graph.nodes.length === 0) {
    return { code: "EMPTY_GRAPH", message: "画布还没有节点，先添加一个节点块" };
  }
  const structure = validateWorkflowStructure(graph);
  if (structure) return structure;

  const realProvider = opts.provider !== undefined && opts.provider !== "mock";
  if (realProvider) {
    // 模板预置素材来自 ./assets/mock，真实通道读不到（且多为 svg 无法转 data uri）
    for (const node of graph.nodes) {
      if (node.data.kind === "upload" && node.data.url.startsWith("/static/mock/")) {
        return {
          code: "DEMO_ASSET",
          message: `画布还在使用演示${node.data.mediaKind === "video" ? "视频" : "图片"}，真实通道请上传自己的素材`,
          nodeId: node.id,
        };
      }
    }
  }

  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const incoming = new Map<string, WorkflowNode[]>();
  for (const edge of graph.edges) {
    const target = byId.get(edge.target);
    const source = byId.get(edge.source);
    if (!target || !source) continue;
    const list = incoming.get(edge.target) ?? [];
    list.push(source);
    incoming.set(edge.target, list);
  }

  let generating = 0;
  for (const node of graph.nodes) {
    if (!isGeneratingNode(node)) continue;
    generating += 1;
    const data = node.data;
    const model = loadWorkflowModel(db, data.modelKey);
    if (!model) {
      return { code: "MODEL_NOT_FOUND", message: `模型不存在: ${data.modelKey}`, nodeId: node.id };
    }
    if (model.type !== data.kind) {
      return {
        code: "MODEL_TYPE_MISMATCH",
        message: `${model.name} 不能用于${data.kind === "image" ? "图片" : "视频"}块`,
        nodeId: node.id,
      };
    }
    if (realProvider && MOCK_ONLY_MODELS.has(data.modelKey)) {
      return {
        code: "MODEL_UNAVAILABLE",
        message: `${model.name} 仅支持演示（Mock）通道，真实通道请换用万相模型`,
        nodeId: node.id,
      };
    }
    const params = model.params;
    if (!params.sizes.includes(data.params.size)) {
      return {
        code: "PARAM_NOT_SUPPORTED",
        message: `${model.name} 分辨率仅支持 ${params.sizes.join(" / ")}`,
        nodeId: node.id,
      };
    }
    if (!params.ratios.includes(data.params.ratio)) {
      return {
        code: "PARAM_NOT_SUPPORTED",
        message: `${model.name} 画面比例仅支持 ${params.ratios.join(" / ")}`,
        nodeId: node.id,
      };
    }
    if (data.kind === "video") {
      const durations = params.durations ?? [];
      if (durations.length > 0 && !durations.includes(data.params.duration)) {
        return {
          code: "PARAM_NOT_SUPPORTED",
          message: `${model.name} 生成时长仅支持 ${durations.join(" / ")} 秒`,
          nodeId: node.id,
        };
      }
    }
    if (data.params.count > params.maxCount) {
      return {
        code: "PARAM_NOT_SUPPORTED",
        message: `${model.name} 单次最多生成 ${params.maxCount} 个`,
        nodeId: node.id,
      };
    }

    const upstream = incoming.get(node.id) ?? [];
    const kinds = new Set(upstream.map(upstreamKindOf).filter(Boolean) as string[]);
    const missing = model.capabilities.requiresInputs.filter((kind) => !kinds.has(kind));
    if (missing.length > 0) {
      const labels = missing.map((kind) =>
        kind === "video" ? "「模仿视频」" : kind === "image" ? "「图片」" : "「音频」",
      );
      const head = model.capabilities.supportsPrompt
        ? `${model.name} 缺少必需输入`
        : `${model.name} 不支持提示词输入`;
      return {
        code: "MISSING_REQUIRED_INPUT",
        message: `${head}，请连接${labels.join("和")}运行`,
        nodeId: node.id,
      };
    }
    if (data.kind === "image" && data.params.count > 1 && !model.capabilities.supportsPrompt) {
      return {
        code: "UNSUPPORTED_PARAM",
        message: `${model.name} 不支持多张生成`,
        nodeId: node.id,
      };
    }
  }
  if (opts.forRun && generating === 0) {
    return { code: "NO_GENERATING_NODE", message: "画布还没有图片块或视频块，无法运行" };
  }
  return null;
}

export interface ResolvedInputs {
  prompt: string;
  refImages: string[];
  refMedia: RefMedia[];
}

/**
 * 节点输入映射：上游 text 拼提示词；上游图片/视频产物落到参考图或参考素材位。
 * outputsByNode 为已完成节点的产物（upload 取 data.url，生成节点取任务 outputs）。
 */
export function resolveNodeInputs(
  db: Db,
  node: WorkflowNode,
  graph: WorkflowGraph,
  outputsByNode: Map<string, string[]>,
): { ok: true; inputs: ResolvedInputs } | { ok: false; issue: GraphIssue } {
  if (!isGeneratingNode(node)) {
    return { ok: true, inputs: { prompt: "", refImages: [], refMedia: [] } };
  }
  const data = node.data;
  const model = loadWorkflowModel(db, data.modelKey);
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const promptParts: string[] = [];
  if (data.prompt.trim()) promptParts.push(data.prompt.trim());
  const imageUrls: string[] = [];
  const videoUrls: string[] = [];

  for (const edge of graph.edges) {
    if (edge.target !== node.id) continue;
    const source = byId.get(edge.source);
    if (!source) continue;
    if (source.data.kind === "text") {
      if (source.data.text.trim()) promptParts.push(source.data.text.trim());
      continue;
    }
    // 素材节点即使未记录产物，也直接以其 url 作为输出（容错：单独运行下游/回放旧图）
    // 生成节点没有本地产物时回退到手工产物（替换过的产物要能喂给下游）
    const outputs =
      source.data.kind === "upload"
        ? (outputsByNode.get(source.id) ?? [source.data.url])
        : (outputsByNode.get(source.id) ?? manualOutputsOf(source));
    for (const url of outputs) {
      const kind = upstreamKindOf(source);
      if (kind === "image") imageUrls.push(url);
      else if (kind === "video") videoUrls.push(url);
    }
  }

  const prompt = promptParts.join("\n");
  if (data.kind === "image") {
    if (videoUrls.length > 0) {
      return {
        ok: false,
        issue: { code: "UNSUPPORTED_INPUT", message: "图片块不能连接视频输出", nodeId: node.id },
      };
    }
    if (imageUrls.length > 4) {
      return {
        ok: false,
        issue: { code: "TOO_MANY_INPUTS", message: "图片块最多连接 4 张参考图", nodeId: node.id },
      };
    }
    return { ok: true, inputs: { prompt, refImages: imageUrls, refMedia: [] } };
  }

  const refMedia: RefMedia[] = [];
  if (model && isFirstFrameModel(model)) {
    if (imageUrls.length === 0) {
      return {
        ok: false,
        issue: {
          code: "MISSING_REQUIRED_INPUT",
          message: `${model.name} 需要连接一张首帧图片`,
          nodeId: node.id,
        },
      };
    }
    if (imageUrls.length > 1) {
      return {
        ok: false,
        issue: {
          code: "UNSUPPORTED_INPUT",
          message: `${model.name} 仅支持一张首帧图片`,
          nodeId: node.id,
        },
      };
    }
    refMedia.push({ kind: "first_frame", url: imageUrls[0] as string });
  } else {
    for (const url of videoUrls) refMedia.push({ kind: "reference_video", url });
    for (const url of imageUrls) refMedia.push({ kind: "reference_image", url });
  }
  return { ok: true, inputs: { prompt, refImages: [], refMedia } };
}
