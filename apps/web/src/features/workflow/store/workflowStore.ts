import { create } from "zustand";
import {
  addEdge,
  type Connection,
  type Edge,
  type EdgeChangeset,
  type Node,
  type NodeChangeset,
} from "@xyflow/react";
import type {
  ModelInfo,
  WorkflowBlockData,
  WorkflowGraph,
  WorkflowRunView,
  WorkflowStatus,
  WorkflowView,
} from "@ai-studio/contracts";

export type BlockNode = Node<WorkflowBlockData, WorkflowBlockData["kind"]>;
export type BuildableKind = WorkflowBlockData["kind"];

export type SaveState = "idle" | "dirty" | "saving" | "saved" | "error";

const IMAGE_FALLBACK = "qwen-image-2.1-pro";
const VIDEO_FALLBACK = "wan30-mock";

/** 新增块的默认数据：参数档位取自模型注册表，避免硬编码出非法组合 */
export function defaultData(kind: BuildableKind, models: ModelInfo[]): WorkflowBlockData {
  if (kind === "text") return { kind: "text", text: "" };
  if (kind === "image") {
    const model = models.find((m) => m.type === "image");
    return {
      kind: "image",
      prompt: "",
      modelKey: model?.modelKey ?? IMAGE_FALLBACK,
      params: {
        size: model?.params.sizes[0] ?? "1K",
        ratio: model?.params.ratios[0] ?? "1:1",
        count: 1,
      },
    };
  }
  const model =
    models.find((m) => m.modelKey === VIDEO_FALLBACK) ?? models.find((m) => m.type === "video");
  if (kind === "video") {
    return {
      kind: "video",
      prompt: "",
      modelKey: model?.modelKey ?? VIDEO_FALLBACK,
      params: {
        size: model?.params.sizes[0] ?? "720P",
        ratio: model?.params.ratios[0] ?? "自适应",
        count: 1,
        duration: model?.params.durations?.[0] ?? 5,
        audio: false,
      },
    };
  }
  // 上传块必须带文件：调用方负责传 data，不能回退到占位 url
  throw new Error("上传块需要传入文件，不能使用默认数据");
}

export function serializeGraph(nodes: BlockNode[], edges: Edge[]): WorkflowGraph {
  return {
    nodes: nodes.map((n) => ({
      id: n.id,
      position: { x: n.position.x, y: n.position.y },
      data: n.data,
    })),
    edges: edges.map((e) => ({ id: e.id, source: e.source, target: e.target })),
  };
}

function graphToCanvas(graph: WorkflowGraph): { nodes: BlockNode[]; edges: Edge[] } {
  return {
    nodes: graph.nodes.map((n) => ({
      id: n.id,
      type: n.data.kind,
      position: n.position,
      data: n.data,
    })),
    edges: graph.edges.map((e) => ({ id: e.id, source: e.source, target: e.target })),
  };
}

interface WorkflowState {
  workflow: WorkflowView | null;
  nodes: BlockNode[];
  edges: Edge[];
  models: ModelInfo[];
  dirty: boolean;
  saveState: SaveState;
  saveError: string | null;
  run: WorkflowRunView | null;
  runError: string | null;
  /** 每次整图替换（载入/模板/回放）自增，画布据此 fitView */
  fitSignal: number;
  load: (view: WorkflowView) => void;
  /** 新建空白草稿：不落库，首次编辑后才创建记录 */
  draft: () => void;
  clear: () => void;
  setModels: (models: ModelInfo[]) => void;
  markDirty: () => void;
  markSaving: () => void;
  markSaved: (view?: WorkflowView) => void;
  markSaveError: (message: string) => void;
  onNodesChange: (changes: NodeChangeset<BlockNode>) => void;
  onEdgesChange: (changes: EdgeChangeset) => void;
  connect: (connection: Connection) => void;
  addNode: (
    kind: BuildableKind,
    position: { x: number; y: number },
    data?: WorkflowBlockData,
  ) => string;
  updateData: (id: string, updater: (data: WorkflowBlockData) => WorkflowBlockData) => void;
  removeNode: (id: string) => void;
  removeEdge: (id: string) => void;
  /** 模板落图/历史回放：整图替换（保留 workflow 元信息） */
  replaceGraph: (graph: WorkflowGraph) => void;
  setRun: (run: WorkflowRunView | null) => void;
  setRunError: (message: string | null) => void;
  setName: (name: string) => void;
  setStatus: (status: WorkflowStatus) => void;
}

export const useWorkflowStore = create<WorkflowState>((set, get) => ({
  workflow: null,
  nodes: [],
  edges: [],
  models: [],
  dirty: false,
  saveState: "idle",
  saveError: null,
  run: null,
  runError: null,
  fitSignal: 0,

  load: (view) => {
    const canvas = graphToCanvas(view.graph);
    set((state) => ({
      workflow: view,
      nodes: canvas.nodes,
      edges: canvas.edges,
      dirty: false,
      saveState: "saved",
      saveError: null,
      run: null,
      runError: null,
      fitSignal: state.fitSignal + 1,
    }));
  },
  draft: () =>
    set((state) => {
      const now = Date.now();
      return {
        workflow: {
          id: "",
          name: "未命名工作流",
          graph: { nodes: [], edges: [] },
          status: "draft" as const,
          createdAt: now,
          updatedAt: now,
        },
        nodes: [],
        edges: [],
        dirty: false,
        saveState: "idle" as const,
        saveError: null,
        run: null,
        runError: null,
        fitSignal: state.fitSignal + 1,
      };
    }),
  clear: () =>
    set({
      workflow: null,
      nodes: [],
      edges: [],
      dirty: false,
      saveState: "idle",
      saveError: null,
      run: null,
      runError: null,
    }),
  setModels: (models) => set({ models }),
  markDirty: () => set({ dirty: true, saveState: "dirty" }),
  markSaving: () => set({ saveState: "saving", saveError: null }),
  markSaved: (view) =>
    set((state) => ({
      dirty: false,
      saveState: "saved",
      saveError: null,
      workflow: view ?? state.workflow,
    })),
  markSaveError: (message) => set({ saveState: "error", saveError: message }),

  onNodesChange: (changes) => {
    // v13 用 Changeset 批量描述变更：toArray 判脏，applyTo 得到新数组
    const list = changes.toArray();
    const next = changes.applyTo(get().nodes);
    const ids = new Set(next.map((n) => n.id));
    // 删除节点时清理孤儿连线（受控模式下边不会自动删除）
    const edges = get().edges.filter((e) => ids.has(e.source) && ids.has(e.target));
    const touched = list.some((c) => c.type !== "select" && c.type !== "dimensions");
    set({ nodes: next, edges, ...(touched ? { dirty: true, saveState: "dirty" as const } : {}) });
  },
  onEdgesChange: (changes) => {
    const list = changes.toArray();
    const edges = changes.applyTo(get().edges) as Edge[];
    const touched = list.some((c) => c.type !== "select");
    set({ edges, ...(touched ? { dirty: true, saveState: "dirty" as const } : {}) });
  },
  connect: (connection) => {
    if (!connection.source || !connection.target) return;
    if (connection.source === connection.target) return;
    const exists = get().edges.some(
      (e) => e.source === connection.source && e.target === connection.target,
    );
    if (exists) return;
    const edge: Edge = { ...connection, id: `edge-${crypto.randomUUID()}` };
    set({ edges: addEdge(edge, get().edges), dirty: true, saveState: "dirty" });
  },
  addNode: (kind, position, data) => {
    const id = `node-${crypto.randomUUID()}`;
    const node: BlockNode = {
      id,
      type: kind,
      position,
      data: data ?? defaultData(kind, get().models),
    };
    set({ nodes: [...get().nodes, node], dirty: true, saveState: "dirty" });
    return id;
  },
  updateData: (id, updater) =>
    set({
      nodes: get().nodes.map((n) => (n.id === id ? { ...n, data: updater(n.data) } : n)),
      dirty: true,
      saveState: "dirty",
    }),
  removeNode: (id) =>
    set({
      nodes: get().nodes.filter((n) => n.id !== id),
      edges: get().edges.filter((e) => e.source !== id && e.target !== id),
      dirty: true,
      saveState: "dirty",
    }),
  removeEdge: (id) =>
    set({
      edges: get().edges.filter((e) => e.id !== id),
      dirty: true,
      saveState: "dirty",
    }),
  replaceGraph: (graph) => {
    const canvas = graphToCanvas(graph);
    set((state) => ({
      nodes: canvas.nodes,
      edges: canvas.edges,
      dirty: true,
      saveState: "dirty",
      fitSignal: state.fitSignal + 1,
    }));
  },
  setRun: (run) => set({ run }),
  setRunError: (message) => set({ runError: message }),
  setName: (name) =>
    set((state) => ({
      workflow: state.workflow ? { ...state.workflow, name } : null,
      dirty: true,
      saveState: "dirty",
    })),
  setStatus: (status) =>
    set((state) => ({
      workflow: state.workflow ? { ...state.workflow, status } : null,
      dirty: true,
      saveState: "dirty",
    })),
}));
