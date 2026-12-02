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
  if (data.kind === "image") return outputs[0] ? { mediaKind: "image", url: outputs[0] } : null;
  if (data.kind === "video") return outputs[0] ? { mediaKind: "video", url: outputs[0] } : null;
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

/** 节点有效提示词（含上游文本块），图片块 / 视频块共用 */
export function useResolvedPrompt(nodeId: string, own: string): string {
  const nodes = useWorkflowStore((s) => s.nodes);
  const edges = useWorkflowStore((s) => s.edges);
  return useMemo(() => resolvedPromptOf(nodeId, own, nodes, edges), [nodeId, own, nodes, edges]);
}

/** 模型必需但上游还没提供的输入类型（音频暂无上传入口，不参与槽位） */
export function missingInputsOf(
  inputs: NodeInput[],
  model: ModelInfo | undefined,
): NodeInput["mediaKind"][] {
  const required = model?.capabilities.requiresInputs ?? [];
  const provided = new Set(inputs.map((i) => i.mediaKind));
  return required.filter(
    (kind): kind is NodeInput["mediaKind"] => kind !== "audio" && !provided.has(kind),
  );
}

const INPUT_LABEL: Record<InputKind, string> = {
  video: "「模仿视频」",
  image: "「图片」",
  audio: "「音频」",
};

/** 缺输入提示：与服务端 graph.ts 的 MISSING_REQUIRED_INPUT 文案保持一致 */
export function missingInputHint(model: ModelInfo, missing: NodeInput["mediaKind"][]): string {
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
 */
export function runnableOf(options: {
  supportsPrompt: boolean;
  prompt: string;
  inputs: NodeInput[];
  missing: NodeInput["mediaKind"][];
}): RunnableState {
  if (options.missing.length > 0) {
    return { disabled: true, reason: "缺少必需输入，先连接素材" };
  }
  if (options.supportsPrompt && !options.prompt.trim() && options.inputs.length === 0) {
    return { disabled: true, reason: "提示词不能为空" };
  }
  return { disabled: false, reason: null };
}
