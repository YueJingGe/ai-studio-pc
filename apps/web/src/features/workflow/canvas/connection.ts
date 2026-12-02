import type { BlockNode } from "../store/workflowStore";

function reaches(
  edges: { source: string; target: string }[],
  from: string,
  goal: string,
): boolean {
  const stack = [from];
  const seen = new Set<string>();
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current === goal) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    for (const edge of edges) {
      if (edge.source === current) stack.push(edge.target);
    }
  }
  return false;
}

/**
 * 连线合法性：与服务端图校验同构，不让用户画出必然失败的图。
 * - 文本/素材块没有输入口
 * - 图片块只接受文本与图片来源（视频不能当参考图）
 * - 不允许自连、重复连线、成环
 */
export function canConnect(
  connection: { source?: string | null; target?: string | null },
  nodes: BlockNode[],
  edges: { source: string; target: string }[],
): boolean {
  const { source, target } = connection;
  if (!source || !target || source === target) return false;
  const sourceNode = nodes.find((n) => n.id === source);
  const targetNode = nodes.find((n) => n.id === target);
  if (!sourceNode || !targetNode) return false;
  if (targetNode.data.kind === "text" || targetNode.data.kind === "upload") return false;
  if (targetNode.data.kind === "image" && sourceNode.data.kind === "video") return false;
  if (edges.some((e) => e.source === source && e.target === target)) return false;
  // 新增 source→target 会成环，当且仅当 target 已能走到 source
  return !reaches(edges, target, source);
}
