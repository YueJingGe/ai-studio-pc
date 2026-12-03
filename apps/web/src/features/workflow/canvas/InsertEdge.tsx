import { BaseEdge, EdgeLabelRenderer, getBezierPath, type EdgeProps } from "@xyflow/react";
import { Plus } from "lucide-react";
import { useState } from "react";
import { useWorkflowActions } from "../context";
import { useWorkflowReadOnly, useWorkflowStore } from "../store/workflowStore";
import { AddNodeMenu, type AddableKind } from "./AddNodeMenu";

/**
 * 自定义贝塞尔连线：hover 显示中点「+」，点击选类型后在两节点之间插入并自动改接。
 * 旧边删除、新边创建，插入的节点默认落在两端的中点。
 */
export function InsertEdge({
  id,
  source,
  target,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
  style,
  selected,
}: EdgeProps) {
  const [open, setOpen] = useState(false);
  const { pickFile } = useWorkflowActions();
  // 已发布只读：不提供连线中间的「+ 插入节点」入口
  const readOnly = useWorkflowReadOnly();
  const [path, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  async function insert(kind: AddableKind) {
    const store = useWorkflowStore.getState();
    const from = store.nodes.find((n) => n.id === source);
    const to = store.nodes.find((n) => n.id === target);
    const position = {
      x: ((from?.position.x ?? 0) + (to?.position.x ?? 0)) / 2,
      y: ((from?.position.y ?? 0) + (to?.position.y ?? 0)) / 2,
    };
    let data: Parameters<typeof store.addNode>[2];
    if (kind === "upload") {
      const picked = await pickFile("image");
      if (!picked) return;
      data = { kind: "upload", mediaKind: picked.mediaKind, url: picked.url, label: "参考图" };
    }
    const inserted = store.addNode(kind, position, data);
    store.removeEdge(id);
    store.connect({ source, target: inserted, sourceHandle: null, targetHandle: null });
    store.connect({ source: inserted, target, sourceHandle: null, targetHandle: null });
    setOpen(false);
  }

  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        style={{ ...style, stroke: selected ? "#d97757" : "#4b4b52", strokeWidth: 1.5 }}
      />
      <EdgeLabelRenderer>
        {readOnly ? null : (
          <div
            className="nodrag nopan absolute"
            style={{
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
              pointerEvents: "all",
            }}
          >
            <button
              type="button"
              aria-label="插入节点"
              data-open={open}
              onClick={() => setOpen((v) => !v)}
              className="wf-edge-plus grid place-items-center"
            >
              <Plus size={11} />
            </button>
            {open ? (
              <div className="absolute top-6 left-1/2 z-30 -translate-x-1/2">
                <AddNodeMenu onPick={(kind) => void insert(kind)} />
              </div>
            ) : null}
          </div>
        )}
      </EdgeLabelRenderer>
    </>
  );
}
