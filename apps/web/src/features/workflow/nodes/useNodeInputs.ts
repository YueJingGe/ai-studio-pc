import { useMemo } from "react";
import type { InputKind, ModelInfo } from "@ai-studio/contracts";
import { useWorkflowStore, type BlockNode } from "../store/workflowStore";

/** 上游喂给当前节点的媒体输入（文本块只喂提示词，不算媒体输入） */
export interface NodeInput {
  edgeId: string;
  nodeId: string;
  mediaKind: "image" | "video";
  url: string;
  label: string;
}

function mediaOf(
  node: BlockNode,
  outputs: string[],
): { mediaKind: "image" | "video"; url: string } | null {
  const data = node.data;
  if (data.kind === "upload") return { mediaKind: data.mediaKind, url: data.url };
  if (data.kind === "image" || data.kind === "video") {
    // 与 server resolveNodeInputs 一致：替换过的产物优先喂给下游
    const url = data.manualOutputs?.[0] ?? outputs[0];
    return url ? { mediaKind: data.kind, url } : null;
  }
  return null;
}

/**
 * 当前节点的上游媒体输入：素材块直接取 url，生成块取最近一次 run 的产物。
 * 与 server 的 upstreamKindOf 同构，只用于前端 UI（缩略图 / 缺口提示）。
 */
export function useNodeInputs(nodeId: string): NodeInput[] {
  const nodes = useWorkflowStore((s) => s.nodes);
  const edges = useWorkflowStore((s) => s.edges);
  const run = useWorkflowStore((s) => s.run);

  return useMemo(() => {
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const list: NodeInput[] = [];
    for (const edge of edges) {
      if (edge.target !== nodeId) continue;
      const source = byId.get(edge.source);
      if (!source) continue;
      const outputs = run?.nodes.find((n) => n.nodeId === source.id)?.outputs ?? [];
      const media = mediaOf(source, outputs);
      if (!media) continue;
      const label =
        source.data.kind === "upload"
          ? (source.data.label ?? (media.mediaKind === "video" ? "视频素材" : "图片素材"))
          : source.data.kind === "image"
            ? "图片块"
            : "视频块";
      list.push({ edgeId: edge.id, nodeId: source.id, label, ...media });
    }
    return list;
  }, [nodes, edges, run, nodeId]);
}

/**
 * 节点的有效提示词：本节点自己的提示词 + 上游文本块内容（换行拼接）。
 * 与 server resolveNodeInputs 同构，运行判定不能只看本节点 prompt，
 * 否则「提示词只来自上游文本块」的画布会被误判为空而无法运行。
 */
export function resolvedPromptOf(
  nodeId: string,
  own: string,
  nodes: BlockNode[],
  edges: { source: string; target: string }[],
): string {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const parts: string[] = [];
  if (own.trim()) parts.push(own.trim());
  for (const edge of edges) {
    if (edge.target !== nodeId) continue;
    const source = byId.get(edge.source);
    if (source?.data.kind !== "text") continue;
    if (source.data.text.trim()) parts.push(source.data.text.trim());
  }
  return parts.join("\n");
}

/** 是否有上游文本块提供了非空文本（其内容会拼在本节点提示词前面） */
export function useHasUpstreamText(nodeId: string): boolean {
  const nodes = useWorkflowStore((s) => s.nodes);
  const edges = useWorkflowStore((s) => s.edges);
  return useMemo(() => {
    const byId = new Map(nodes.map((n) => [n.id, n]));
    return edges.some((edge) => {
      if (edge.target !== nodeId) return false;
      const source = byId.get(edge.source);
      return source?.data.kind === "text" && Boolean(source.data.text.trim());
    });
  }, [nodes, edges, nodeId]);
}

/** 节点有效提示词（含上游文本块），图片块 / 视频块共用 */
export function useResolvedPrompt(nodeId: string, own: string): string {
  const nodes = useWorkflowStore((s) => s.nodes);
  const edges = useWorkflowStore((s) => s.edges);
  return useMemo(() => resolvedPromptOf(nodeId, own, nodes, edges), [nodeId, own, nodes, edges]);
}

/**
 * 上游连线提供的媒体类型：只看连线与上游块类型，不看上游是否已经产出。
 * 与 server graph.ts 的 upstreamKindOf / validateWorkflowGraph 同构——缺输入
 * 判定必须以连线为准，否则「已连线但上游还没跑过」会被误判成缺输入。
 */
export function upstreamInputKindsOf(
  nodeId: string,
  nodes: BlockNode[],
  edges: { source: string; target: string }[],
): InputKind[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const kinds: InputKind[] = [];
  for (const edge of edges) {
    if (edge.target !== nodeId) continue;
    const source = byId.get(edge.source);
    if (!source) continue;
    const data = source.data;
    const kind: InputKind | null =
      data.kind === "upload"
        ? data.mediaKind
        : data.kind === "image" || data.kind === "video"
          ? data.kind
          : null;
    if (kind) kinds.push(kind);
  }
  return kinds;
}

/** 当前节点上游连线的媒体类型（与服务端缺输入校验同一个口径） */
export function useUpstreamInputKinds(nodeId: string): InputKind[] {
  const nodes = useWorkflowStore((s) => s.nodes);
  const edges = useWorkflowStore((s) => s.edges);
  return useMemo(() => upstreamInputKindsOf(nodeId, nodes, edges), [nodes, edges, nodeId]);
}

/** 模型必需但上游连线还没提供的输入类型（音频暂无上传入口，不参与槽位） */
export function missingInputsOf(
  providedKinds: InputKind[],
  model: ModelInfo | undefined,
): InputKind[] {
  const required = model?.capabilities.requiresInputs ?? [];
  const provided = new Set(providedKinds);
  return required.filter((kind) => kind !== "audio" && !provided.has(kind));
}

const INPUT_LABEL: Record<InputKind, string> = {
  video: "「模仿视频」",
  image: "「图片」",
  audio: "「音频」",
};

/** 缺输入提示：与服务端 graph.ts 的 MISSING_REQUIRED_INPUT 文案保持一致 */
export function missingInputHint(model: ModelInfo, missing: InputKind[]): string {
  const labels = missing.map((kind) => INPUT_LABEL[kind]);
  const head = model.capabilities.supportsPrompt
    ? `${model.name} 缺少必需输入`
    : `${model.tag ?? model.name}不支持提示词输入`;
  return `${head}，请连接${labels.join("和")}运行`;
}

export interface RunnableState {
  disabled: boolean;
  /** 置灰原因，同时作为运行按钮的 title 提示 */
  reason: string | null;
}

/**
 * 节点能否运行：与服务端 createTask 的前置条件对齐
 * （必需输入齐备；且有效提示词与参考内容至少提供一项）。
 * inputKinds 用连线口径：上游生成块还没产出时，单节点运行会先把上游子图跑完。
 */
export function runnableOf(options: {
  supportsPrompt: boolean;
  prompt: string;
  inputKinds: InputKind[];
  missing: InputKind[];
}): RunnableState {
  if (options.missing.length > 0) {
    return { disabled: true, reason: "缺少必需输入，先连接素材" };
  }
  if (options.supportsPrompt && !options.prompt.trim() && options.inputKinds.length === 0) {
    return { disabled: true, reason: "提示词不能为空" };
  }
  return { disabled: false, reason: null };
}
