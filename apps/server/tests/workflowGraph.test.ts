import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { WorkflowGraph, WorkflowNode } from "@ai-studio/contracts";
import { createDb, type Db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";
import {
  ancestorsOf,
  resolveNodeInputs,
  topoSort,
  validateWorkflowGraph,
  validateWorkflowStructure,
} from "../src/engine/workflow/graph.js";

let dir: string;
let db: Db;

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "aistudio-graph-"));
  const studio = await createDb(path.join(dir, "studio.db"));
  db = studio.db;
  seedDatabase(db);
});

afterAll(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const upload = (id: string, mediaKind: "image" | "video", url: string): WorkflowNode => ({
  id,
  position: { x: 0, y: 0 },
  data: { kind: "upload", mediaKind, url },
});

const text = (id: string, value: string): WorkflowNode => ({
  id,
  position: { x: 0, y: 0 },
  data: { kind: "text", text: value },
});

const imageNode = (id: string, prompt = ""): WorkflowNode => ({
  id,
  position: { x: 0, y: 0 },
  data: {
    kind: "image",
    prompt,
    modelKey: "qwen-image-2.1-pro",
    params: { size: "1K", ratio: "1:1", count: 1 },
  },
});

const videoNode = (
  id: string,
  modelKey: string,
  params: { size: string; ratio: string; duration: number; audio?: boolean },
  prompt = "",
): WorkflowNode => ({
  id,
  position: { x: 0, y: 0 },
  data: {
    kind: "video",
    prompt,
    modelKey,
    params: { count: 1, audio: false, ...params },
  },
});

const graph = (nodes: WorkflowNode[], edges: [string, string][]): WorkflowGraph => ({
  nodes,
  edges: edges.map(([source, target]) => ({ id: `${source}->${target}`, source, target })),
});

describe("workflow graph 拓扑与结构", () => {
  it("按依赖顺序排序，并识别环", () => {
    const g = graph(
      [upload("a", "image", "/static/mock/mock-1.svg"), imageNode("b"), imageNode("c")],
      [
        ["a", "b"],
        ["b", "c"],
      ],
    );
    const { order, cyclic } = topoSort(g);
    expect(cyclic).toBe(false);
    expect(order.map((n) => n.id)).toEqual(["a", "b", "c"]);

    const cyclicGraph = graph(
      [imageNode("x"), imageNode("y")],
      [
        ["x", "y"],
        ["y", "x"],
      ],
    );
    expect(topoSort(cyclicGraph).cyclic).toBe(true);
    expect(validateWorkflowStructure(cyclicGraph)?.code).toBe("CYCLIC_GRAPH");
  });

  it("子图取目标节点及其全部上游祖先", () => {
    const g = graph(
      [upload("a", "image", "/u"), imageNode("b"), imageNode("c"), imageNode("d")],
      [
        ["a", "b"],
        ["b", "c"],
        ["a", "d"],
      ],
    );
    expect([...ancestorsOf(g, ["b"])].sort()).toEqual(["a", "b"]);
    expect([...ancestorsOf(g, ["c"])].sort()).toEqual(["a", "b", "c"]);
  });

  it("连线指向不存在节点时报 DANGLING_EDGE", () => {
    const g: WorkflowGraph = {
      nodes: [imageNode("a")],
      edges: [{ id: "e", source: "a", target: "ghost" }],
    };
    expect(validateWorkflowStructure(g)?.code).toBe("DANGLING_EDGE");
  });
});

describe("workflow 输入映射", () => {
  it("文本上游拼进提示词，图片上游落到参考图", () => {
    const g = graph(
      [text("t", "一只橘猫"), upload("img", "image", "/static/mock/mock-1.svg"), imageNode("out")],
      [
        ["t", "out"],
        ["img", "out"],
      ],
    );
    const outputs = new Map<string, string[]>([["img", ["/static/mock/mock-1.svg"]]]);
    const node = g.nodes[2] as WorkflowNode;
    const resolved = resolveNodeInputs(db, node, g, outputs);
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.inputs.prompt).toBe("一只橘猫");
    expect(resolved.inputs.refImages).toEqual(["/static/mock/mock-1.svg"]);
    expect(resolved.inputs.refMedia).toEqual([]);
  });

  it("视频上游 -> reference_video，图片上游 -> reference_image", () => {
    const g = graph(
      [
        upload("v", "video", "/static/mock/mock-video-1.mp4"),
        upload("i", "image", "/static/mock/mock-2.svg"),
        videoNode("out", "pixverse-motion-mimic", { size: "720P", ratio: "自适应", duration: 5 }),
      ],
      [
        ["v", "out"],
        ["i", "out"],
      ],
    );
    const node = g.nodes[2] as WorkflowNode;
    const resolved = resolveNodeInputs(db, node, g, new Map());
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.inputs.refMedia).toEqual([
      { kind: "reference_video", url: "/static/mock/mock-video-1.mp4" },
      { kind: "reference_image", url: "/static/mock/mock-2.svg" },
    ]);
  });

  it("上游生成块替换过产物时，手工产物优先喂给下游", () => {
    const replaced: WorkflowNode = {
      id: "gen",
      position: { x: 0, y: 0 },
      data: {
        kind: "image",
        prompt: "猫",
        modelKey: "qwen-image-2.1-pro",
        params: { size: "1K", ratio: "1:1", count: 1 },
        manualOutputs: ["/static/manual.png"],
      },
    };
    const g = graph([replaced, imageNode("out")], [["gen", "out"]]);
    // 本轮 run 未记录上游产物时回退到 data.manualOutputs
    const resolved = resolveNodeInputs(db, g.nodes[1] as WorkflowNode, g, new Map());
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.inputs.refImages).toEqual(["/static/manual.png"]);
  });

  it("首帧模型：图片落到 first_frame，多张报错", () => {
    const one = graph(
      [
        upload("i", "image", "/static/mock/mock-2.svg"),
        videoNode("out", "wan25-i2v-preview", { size: "720P", ratio: "自适应", duration: 5 }),
      ],
      [["i", "out"]],
    );
    const okResolved = resolveNodeInputs(db, one.nodes[1] as WorkflowNode, one, new Map());
    expect(okResolved.ok).toBe(true);
    if (okResolved.ok) {
      expect(okResolved.inputs.refMedia).toEqual([
        { kind: "first_frame", url: "/static/mock/mock-2.svg" },
      ]);
    }

    const two = graph(
      [
        upload("i1", "image", "/a.svg"),
        upload("i2", "image", "/b.svg"),
        videoNode("out", "wan25-i2v-preview", { size: "720P", ratio: "自适应", duration: 5 }),
      ],
      [
        ["i1", "out"],
        ["i2", "out"],
      ],
    );
    const bad = resolveNodeInputs(db, two.nodes[2] as WorkflowNode, two, new Map());
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.issue.code).toBe("UNSUPPORTED_INPUT");
  });
});

describe("workflow 图校验", () => {
  it("动作模仿缺输入时给出截图同款提示", () => {
    const g = graph(
      [
        upload("v", "video", "/v.mp4"),
        videoNode("out", "pixverse-motion-mimic", { size: "720P", ratio: "自适应", duration: 5 }),
      ],
      [["v", "out"]],
    );
    const issue = validateWorkflowGraph(db, g, { forRun: true });
    expect(issue?.code).toBe("MISSING_REQUIRED_INPUT");
    expect(issue?.message).toContain("不支持提示词输入");
  });

  it("模型缺失/类型不匹配/参数越档", () => {
    const missing = graph(
      [videoNode("out", "ghost-model", { size: "720P", ratio: "自适应", duration: 5 })],
      [],
    );
    expect(validateWorkflowGraph(db, missing)?.code).toBe("MODEL_NOT_FOUND");

    const mismatch = graph(
      [videoNode("out", "qwen-image-2.1-pro", { size: "720P", ratio: "自适应", duration: 5 })],
      [],
    );
    expect(validateWorkflowGraph(db, mismatch)?.code).toBe("MODEL_TYPE_MISMATCH");

    const badParam = graph(
      [
        upload("i", "image", "/i.svg"),
        videoNode("out", "wan25-i2v-preview", { size: "4K", ratio: "自适应", duration: 5 }),
      ],
      [["i", "out"]],
    );
    expect(validateWorkflowGraph(db, badParam)?.code).toBe("PARAM_NOT_SUPPORTED");
  });

  it("运行要求至少一个生成节点，草稿结构校验不拦截", () => {
    const empty: WorkflowGraph = { nodes: [], edges: [] };
    expect(validateWorkflowGraph(db, empty, { forRun: true })?.code).toBe("EMPTY_GRAPH");
    expect(validateWorkflowStructure(empty)).toBeNull();

    const onlyText = graph([text("t", "hi")], []);
    expect(validateWorkflowGraph(db, onlyText, { forRun: true })?.code).toBe("NO_GENERATING_NODE");
  });

  it("真实通道提前拦截 mock 专用模型与演示素材", () => {
    const mimic = graph(
      [
        upload("v", "video", "/v.mp4"),
        upload("i", "image", "/i.png"),
        videoNode("out", "pixverse-motion-mimic", { size: "720P", ratio: "自适应", duration: 5 }),
      ],
      [
        ["v", "out"],
        ["i", "out"],
      ],
    );
    expect(validateWorkflowGraph(db, mimic, { forRun: true })).toBeNull();
    const mocked = validateWorkflowGraph(db, mimic, { forRun: true, provider: "dashscope" });
    expect(mocked?.code).toBe("MODEL_UNAVAILABLE");
    expect(mocked?.nodeId).toBe("out");

    const demoAsset = graph(
      [
        upload("i", "image", "/static/mock/mock-1.svg"),
        videoNode("out", "wan25-i2v-preview", { size: "720P", ratio: "自适应", duration: 5 }),
      ],
      [["i", "out"]],
    );
    expect(validateWorkflowGraph(db, demoAsset, { forRun: true, provider: "mock" })).toBeNull();
    const demoBlocked = validateWorkflowGraph(db, demoAsset, {
      forRun: true,
      provider: "dashscope",
    });
    expect(demoBlocked?.code).toBe("DEMO_ASSET");
    expect(demoBlocked?.nodeId).toBe("i");
  });
});
