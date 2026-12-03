import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import type { ModelInfo } from "@ai-studio/contracts";
import { InputSlots, InputThumbs, SLOT_ENTRIES } from "../src/features/workflow/nodes/InputSlots";
import { PromptField } from "../src/features/workflow/nodes/PromptField";
import { PromptFooter } from "../src/features/workflow/nodes/PromptFooter";
import { RunNodeButton } from "../src/features/workflow/nodes/RunNodeButton";
import type { BlockNode } from "../src/features/workflow/store/workflowStore";
import {
  missingInputHint,
  missingInputsOf,
  resolvedPromptOf,
  runnableOf,
  upstreamInputKindsOf,
  type NodeInput,
} from "../src/features/workflow/nodes/useNodeInputs";

const MOTION_MODEL: ModelInfo = {
  modelKey: "pixverse-motion-mimic",
  name: "PixVerse 动作模仿",
  type: "video",
  desc: "",
  tag: "动作模仿",
  price: 0,
  capabilities: { supportsPrompt: false, requiresInputs: ["video", "image"] },
  params: {
    sizes: ["720P", "1080P"],
    ratios: ["自适应"],
    maxCount: 1,
    durations: [5, 10],
    supportsAudio: false,
  },
};

const I2V_MODEL: ModelInfo = {
  ...MOTION_MODEL,
  modelKey: "wan25-i2v-preview",
  name: "Wan2.5-I2V-Preview",
  tag: undefined,
  capabilities: { supportsPrompt: true, requiresInputs: ["image"] },
};

function input(mediaKind: "image" | "video"): NodeInput {
  return {
    edgeId: `edge-${mediaKind}`,
    nodeId: `node-${mediaKind}`,
    mediaKind,
    url: `/static/mock/mock-${mediaKind}.svg`,
    label: mediaKind === "video" ? "模仿视频" : "人物图片",
  };
}

it("缺输入按模型能力计算，音频不参与槽位", () => {
  expect(missingInputsOf([], MOTION_MODEL)).toEqual(["video", "image"]);
  expect(missingInputsOf(["video"], MOTION_MODEL)).toEqual(["image"]);
  expect(missingInputsOf(["video", "image"], MOTION_MODEL)).toEqual([]);
  expect(missingInputsOf([], I2V_MODEL)).toEqual(["image"]);
  // 模型缺失（如 dashscope 通道下的 mockOnly 模型）时不要求任何输入
  expect(missingInputsOf([], undefined)).toEqual([]);
});

it("缺输入按连线类型判定：上游生成块还没产出也算已连接", () => {
  const imageNode: BlockNode = {
    id: "i1",
    type: "image",
    position: { x: 0, y: 0 },
    data: {
      kind: "image",
      modelKey: "qwen-image-2.1-pro",
      prompt: "一只猫",
      params: { size: "1K", ratio: "3:4", count: 1 },
    },
  };
  const textNode: BlockNode = {
    id: "t1",
    type: "text",
    position: { x: 0, y: 0 },
    data: { kind: "text", text: "一只猫" },
  };
  // 图片块还没跑过，任何 run 里都没有它的产物，但连线已存在
  expect(upstreamInputKindsOf("v1", [imageNode], [{ source: "i1", target: "v1" }])).toEqual([
    "image",
  ]);
  const kinds = upstreamInputKindsOf("v1", [imageNode], [{ source: "i1", target: "v1" }]);
  const missing = missingInputsOf(kinds, I2V_MODEL);
  expect(missing).toEqual([]);
  // 已连线 + 有提示词：单节点运行会先跑上游子图，运行键不能置灰
  expect(
    runnableOf({ supportsPrompt: true, prompt: "镜头推近", inputKinds: kinds, missing }),
  ).toEqual({
    disabled: false,
    reason: null,
  });
  // 文本块只贡献提示词，不算媒体输入
  expect(upstreamInputKindsOf("v1", [textNode], [{ source: "t1", target: "v1" }])).toEqual([]);
});

it("缺输入提示与服务端文案一致：动作模仿不支持提示词输入", () => {
  expect(missingInputHint(MOTION_MODEL, ["video", "image"])).toBe(
    "动作模仿不支持提示词输入，请连接「模仿视频」和「图片」运行",
  );
  expect(missingInputHint(I2V_MODEL, ["image"])).toBe(
    "Wan2.5-I2V-Preview 缺少必需输入，请连接「图片」运行",
  );
});

it("素材入口：上传与资产选择直接作为产物，中间项接参考输入", () => {
  expect(SLOT_ENTRIES.image.map((e) => e.label)).toEqual(["图片上传", "参考图生图", "从资产选择"]);
  expect(SLOT_ENTRIES.video.map((e) => e.label)).toEqual(["视频上传", "图生视频", "从资产选择"]);
  // 「图生视频」要一张图片，「视频上传」要视频
  expect(SLOT_ENTRIES.video.map((e) => e.kind)).toEqual(["video", "image", "video"]);
  // 上传/资产选择直接作为产物；「参考图生图」「图生视频」仍接线成参考输入
  expect(SLOT_ENTRIES.image.map((e) => Boolean(e.asOutput))).toEqual([true, false, true]);
  expect(SLOT_ENTRIES.video.map((e) => Boolean(e.asOutput))).toEqual([true, false, true]);
  // 产物类型必须与块类型一致：图片块只选图片，视频块只选视频
  expect(SLOT_ENTRIES.image[2]?.assetKinds).toEqual(["image"]);
  expect(SLOT_ENTRIES.video[2]?.assetKinds).toEqual(["video"]);

  render(<InputSlots blockKind="image" onAdd={() => undefined} />);
  const labels = screen.getAllByRole("button").map((b) => b.textContent);
  expect(labels).toEqual(["图片上传", "参考图生图", "从资产选择"]);
  expect(screen.queryByText("风格化转绘")).toBeNull();
  expect(screen.queryByText("视频上传")).toBeNull();
});

it("运行前置条件与服务端对齐：缺输入、提示词与参考内容都为空时置灰", () => {
  // 缺必需输入优先提示
  expect(
    runnableOf({ supportsPrompt: false, prompt: "", inputKinds: [], missing: ["video", "image"] }),
  ).toEqual({ disabled: true, reason: "缺少必需输入，先连接素材" });
  // 提示词为空且没有参考内容（服务端 EMPTY_INPUT）
  expect(runnableOf({ supportsPrompt: true, prompt: "   ", inputKinds: [], missing: [] })).toEqual({
    disabled: true,
    reason: "提示词不能为空",
  });
  // 有提示词，或已接参考内容，可以运行
  expect(
    runnableOf({ supportsPrompt: true, prompt: "一只猫", inputKinds: [], missing: [] }),
  ).toEqual({
    disabled: false,
    reason: null,
  });
  expect(
    runnableOf({ supportsPrompt: true, prompt: "", inputKinds: ["image"], missing: [] }),
  ).toEqual({ disabled: false, reason: null });
  // 不支持提示词的模型（动作模仿）只看必需输入
  expect(
    runnableOf({
      supportsPrompt: false,
      prompt: "",
      inputKinds: ["video", "image"],
      missing: [],
    }),
  ).toEqual({ disabled: false, reason: null });
});

it("有效提示词包含上游文本块，与服务端 resolveNodeInputs 同构", () => {
  const textNode = (id: string, text: string): BlockNode => ({
    id,
    type: "text",
    position: { x: 0, y: 0 },
    data: { kind: "text", text },
  });
  const nodes = [textNode("t1", " 一只橘猫 "), textNode("t2", "   ")];
  const edges = [
    { id: "e1", source: "t1", target: "img" },
    { id: "e2", source: "t2", target: "img" },
    { id: "e3", source: "t1", target: "other" },
  ];

  // 只连了文本块、自己没填提示词：仍然算有提示词，运行按钮不能置灰
  expect(resolvedPromptOf("img", "", nodes, edges)).toBe("一只橘猫");
  // 自己的提示词在前，上游文本块随后（与服务端拼接顺序一致）
  expect(resolvedPromptOf("img", "窗台上", nodes, edges)).toBe("窗台上\n一只橘猫");
  // 空白文本不贡献提示词，整图仍视为空
  expect(resolvedPromptOf("img", "  ", [textNode("t2", " ")], [edges[1]!])).toBe("");
  expect(resolvedPromptOf("other", "", nodes, edges)).toBe("一只橘猫");
});

it("运行按钮只保留发送箭头，缺必需输入时置灰并给出原因", () => {
  const { rerender } = render(<RunNodeButton disabled onClick={() => undefined} />);
  const blocked = screen.getByRole("button", { name: "运行" });
  expect(blocked.hasAttribute("disabled")).toBe(true);
  expect(blocked.textContent).toBe("↑");

  rerender(<RunNodeButton onClick={() => undefined} />);
  const ready = screen.getByRole("button", { name: "运行" });
  expect(ready.hasAttribute("disabled")).toBe(false);
  expect(ready.textContent).toBe("↑");
  // 价格与数量已从按钮里拆到左侧，按钮不再包含任何数字
  expect(ready.textContent).not.toContain("×");

  rerender(<RunNodeButton running onClick={() => undefined} />);
  const running = screen.getByRole("button", { name: "运行中" });
  expect(running.hasAttribute("disabled")).toBe(true);
  expect(running.textContent).toBe("");
});

it("已发布只读：素材入口、参考缩略图与运行按钮都不提供编辑动作", () => {
  const { container } = render(<InputSlots blockKind="image" readOnly onAdd={() => undefined} />);
  expect(container).toBeEmptyDOMElement();

  render(<InputThumbs inputs={[input("image")]} readOnly />);
  // 参考缩略图仅展示，不能再点击断开
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.getByTitle("人物图片")).toBeTruthy();

  render(
    <PromptField
      nodeId="n1"
      ariaLabel="图片提示词"
      value="一只猫"
      placeholder="描述"
      readOnly
      onChange={() => undefined}
    />,
  );
  const field = screen.getByLabelText("图片提示词");
  expect(field).toHaveAttribute("readonly");
  expect(field).toHaveAttribute("aria-readonly", "true");

  render(
    <PromptFooter
      inputs={[]}
      price={2}
      count={2}
      readOnly
      onChangeCount={() => undefined}
      onRun={() => undefined}
    />,
  );
  expect(screen.queryByRole("button", { name: "运行" })).toBeNull();
  expect(screen.queryByRole("group", { name: "生成数量" })).toBeNull();
});
