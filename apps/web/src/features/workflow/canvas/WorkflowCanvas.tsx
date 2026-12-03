import {
  Background,
  BackgroundVariant,
  ReactFlow,
  useReactFlow,
  type EdgeTypes,
} from "@xyflow/react";
import { useEffect } from "react";
import { nodeTypes } from "../nodes";
import { useWorkflowReadOnly, useWorkflowStore } from "../store/workflowStore";
import { canConnect } from "./connection";
import { InsertEdge } from "./InsertEdge";

const edgeTypes = { insert: InsertEdge } as unknown as EdgeTypes;

const defaultEdgeOptions = { type: "insert" };

/** 工作流画布：点阵背景、贝塞尔连线、受控节点/边（状态在 zustand） */
export function WorkflowCanvas() {
  const nodes = useWorkflowStore((s) => s.nodes);
  const edges = useWorkflowStore((s) => s.edges);
  const onNodesChange = useWorkflowStore((s) => s.onNodesChange);
  const onEdgesChange = useWorkflowStore((s) => s.onEdgesChange);
  const connect = useWorkflowStore((s) => s.connect);
  const fitSignal = useWorkflowStore((s) => s.fitSignal);
  // 已发布为只读：不允许拖动/连线/删除，只保留选中与画布缩放平移
  const readOnly = useWorkflowReadOnly();
  const { fitView } = useReactFlow();

  // 载入 / 模板落图 / 历史回放后对齐视口，避免节点跑到屏幕外
  useEffect(() => {
    if (fitSignal === 0) return;
    const timer = setTimeout(() => void fitView({ padding: 0.25, maxZoom: 1, duration: 200 }), 60);
    return () => clearTimeout(timer);
  }, [fitSignal, fitView]);

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      defaultEdgeOptions={defaultEdgeOptions}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      onConnect={connect}
      isValidConnection={(connection) => canConnect(connection, nodes, edges)}
      nodesDraggable={!readOnly}
      nodesConnectable={!readOnly}
      edgesReconnectable={!readOnly}
      deleteKeyCode={readOnly ? null : ["Backspace", "Delete"]}
      minZoom={0.2}
      maxZoom={2}
      fitView
      fitViewOptions={{ padding: 0.25, maxZoom: 1 }}
      proOptions={{ hideAttribution: true }}
      className="bg-[#0e0e0f]"
    >
      <Background variant={BackgroundVariant.Dots} gap={24} size={1.2} color="#242427" />
    </ReactFlow>
  );
}
