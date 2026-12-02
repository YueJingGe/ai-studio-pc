import { beforeEach, describe, expect, it } from "vitest";
import { NodeChangeset } from "@xyflow/react";
import type { ModelInfo, WorkflowView } from "@ai-studio/contracts";
import {
  serializeGraph,
  useWorkflowStore,
  type BlockNode,
} from "../src/features/workflow/store/workflowStore";

const IMAGE_MODEL: ModelInfo = {
  modelKey: "qwen-image-test",
  name: "Qwen 图片",
  type: "image",
  desc: "测试图片模型",
  price: 1,
  capabilities: { supportsPrompt: true, requiresInputs: [] },
  params: { sizes: ["2K", "1K"], ratios: ["16:9", "1:1"], maxCount: 4 },
};

const VIDEO_MODEL: ModelInfo = {
  modelKey: "wan30-mock",
  name: "万相视频",
  type: "video",
  desc: "测试视频模型",
  price: 2,
  capabilities: { supportsPrompt: true, requiresInputs: [] },
  params: {
    sizes: ["720P"],
    ratios: ["自适应"],
    maxCount: 1,
    durations: [5, 10],
    supportsAudio: true,
  },
};

const VIEW: WorkflowView = {
  id: "w1",
  name: "测试工作流",
  graph: { nodes: [], edges: [] },
  status: "draft",
  createdAt: 0,
  updatedAt: 0,
};

function state() {
  return useWorkflowStore.getState();
}

/** tsconfig 开启了 noUncheckedIndexedAccess，测试里断言索引存在后取元素 */
function at<T>(list: readonly T[], index: number): T {
  const item = list[index];
  if (item === undefined) throw new Error(`索引 ${index} 越界`);
  return item;
}

describe("workflowStore", () => {
  beforeEach(() => {
    state().clear();
    state().setModels([IMAGE_MODEL, VIDEO_MODEL]);
  });

  it("新增节点的默认参数取自模型注册表", () => {
    state().load(VIEW);
    const imageId = state().addNode("image", { x: 10, y: 20 });
    state().addNode("video", { x: 0, y: 0 });
    const nodes = state().nodes;

    expect(nodes).toHaveLength(2);
    const [imageNode, videoNode] = [at(nodes, 0), at(nodes, 1)];
    expect(imageNode.id).toBe(imageId);
    expect(imageNode.data.kind).toBe("image");
    if (imageNode.data.kind === "image") {
      expect(imageNode.data.params).toEqual({ size: "2K", ratio: "16:9", count: 1 });
    }
    expect(videoNode.data.kind).toBe("video");
    if (videoNode.data.kind === "video") {
      expect(videoNode.data.modelKey).toBe("wan30-mock");
      expect(videoNode.data.params.duration).toBe(5);
    }
    expect(state().dirty).toBe(true);
  });

  it("连线去重，删除节点同时清理孤儿边", () => {
    state().load(VIEW);
    const textId = state().addNode("text", { x: 0, y: 0 });
    const imageId = state().addNode("image", { x: 300, y: 0 });

    state().connect({ source: textId, target: imageId, sourceHandle: null, targetHandle: null });
    // 重复连线不应重复入图
    state().connect({ source: textId, target: imageId, sourceHandle: null, targetHandle: null });
    expect(state().edges).toHaveLength(1);

    state().removeNode(textId);
    expect(state().edges).toHaveLength(0);
  });

  it("通过 NodeChangeset 删除节点后同步清理边", () => {
    state().load(VIEW);
    const textId = state().addNode("text", { x: 0, y: 0 });
    const imageId = state().addNode("image", { x: 300, y: 0 });
    state().connect({ source: textId, target: imageId, sourceHandle: null, targetHandle: null });

    const changeset = new NodeChangeset<BlockNode>([{ id: imageId, type: "remove" }]);
    state().onNodesChange(changeset);

    expect(state().nodes.map((n) => n.id)).toEqual([textId]);
    expect(state().edges).toHaveLength(0);
    expect(state().dirty).toBe(true);
  });

  it("序列化图时剥离 React Flow 运行时字段", () => {
    state().load(VIEW);
    const textId = state().addNode("text", { x: 12, y: 34 });
    const imageId = state().addNode("image", { x: 300, y: 0 });
    state().connect({ source: textId, target: imageId, sourceHandle: null, targetHandle: null });
    state().updateData(textId, (data) =>
      data.kind === "text" ? { ...data, text: "一只猫" } : data,
    );

    const graph = serializeGraph(state().nodes, state().edges);
    const node = at(graph.nodes, 0);
    expect(node).toEqual({
      id: textId,
      position: { x: 12, y: 34 },
      data: { kind: "text", text: "一只猫" },
    });
    expect(at(graph.edges, 0)).toEqual({
      id: at(state().edges, 0).id,
      source: textId,
      target: imageId,
    });
    expect(Object.keys(node)).toEqual(["id", "position", "data"]);
  });

  it("replaceGraph 载入模板并标记为待保存", () => {
    state().load(VIEW);
    state().replaceGraph({
      nodes: [
        {
          id: "u1",
          position: { x: 0, y: 0 },
          data: { kind: "upload", mediaKind: "image", url: "/static/mock/mock-1.svg" },
        },
      ],
      edges: [],
    });
    expect(state().nodes).toHaveLength(1);
    expect(at(state().nodes, 0).type).toBe("upload");
    expect(state().saveState).toBe("dirty");
  });
});
