import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import type { ModelInfo } from "@ai-studio/contracts";
import { InputSlots, SLOT_ENTRIES } from "../src/features/workflow/nodes/InputSlots";
import { RunNodeButton } from "../src/features/workflow/nodes/RunNodeButton";
import type { BlockNode } from "../src/features/workflow/store/workflowStore";
import {
  missingInputHint,
  missingInputsOf,
  resolvedPromptOf,
  runnableOf,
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
  expect(missingInputsOf([input("video")], MOTION_MODEL)).toEqual(["image"]);
  expect(missingInputsOf([input("video"), input("image")], MOTION_MODEL)).toEqual([]);
  expect(missingInputsOf([], I2V_MODEL)).toEqual(["image"]);
  // 模型缺失（如 dashscope 通道下的 mockOnly 模型）时不要求任何输入
  expect(missingInputsOf([], undefined)).toEqual([]);
});

it("缺输入提示与服务端文案一致：动作模仿不支持提示词输入", () => {
  expect(missingInputHint(MOTION_MODEL, ["video", "image"])).toBe(
    "动作模仿不支持提示词输入，请连接「模仿视频」和「图片」运行",
  );
  expect(missingInputHint(I2V_MODEL, ["image"])).toBe(
    "Wan2.5-I2V-Preview 缺少必需输入，请连接「图片」运行",
  );
});

it("素材入口固定两项：图片块只做图片上传与参考图生图，视频块只做视频上传与图生视频", () => {
  expect(SLOT_ENTRIES.image.map((e) => e.label)).toEqual(["图片上传", "参考图生图"]);
  expect(SLOT_ENTRIES.video.map((e) => e.label)).toEqual(["视频上传", "图生视频"]);
  // 「图生视频」要一张图片，「视频上传」要视频
  expect(SLOT_ENTRIES.video.map((e) => e.kind)).toEqual(["video", "image"]);

  render(<InputSlots blockKind="image" onAdd={() => undefined} />);
  const labels = screen.getAllByRole("button").map((b) => b.textContent);
  expect(labels).toEqual(["图片上传", "参考图生图"]);
  expect(screen.queryByText("风格化转绘")).toBeNull();
  expect(screen.queryByText("视频上传")).toBeNull();
});

it("运行前置条件与服务端对齐：缺输入、提示词与参考内容都为空时置灰", () => {
  // 缺必需输入优先提示
  expect(
    runnableOf({ supportsPrompt: false, prompt: "", inputs: [], missing: ["video", "image"] }),
  ).toEqual({ disabled: true, reason: "缺少必需输入，先连接素材" });
  // 提示词为空且没有参考内容（服务端 EMPTY_INPUT）
  expect(runnableOf({ supportsPrompt: true, prompt: "   ", inputs: [], missing: [] })).toEqual({
    disabled: true,
    reason: "提示词不能为空",
  });
  // 有提示词，或已接参考内容，可以运行
  expect(runnableOf({ supportsPrompt: true, prompt: "一只猫", inputs: [], missing: [] })).toEqual({
    disabled: false,
    reason: null,
  });
  expect(
    runnableOf({ supportsPrompt: true, prompt: "", inputs: [input("image")], missing: [] }),
  ).toEqual({ disabled: false, reason: null });
  // 不支持提示词的模型（动作模仿）只看必需输入
  expect(
    runnableOf({
      supportsPrompt: false,
      prompt: "",
      inputs: [input("video"), input("image")],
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

it("运行按钮缺必需输入时置灰且不出现 0 ×1", () => {
  const { rerender } = render(
    <RunNodeButton price={0} count={1} disabled onClick={() => undefined} />,
  );
  const blocked = screen.getByRole("button");
  expect(blocked.hasAttribute("disabled")).toBe(true);
  expect(blocked.textContent).toBe("↑");

  rerender(<RunNodeButton price={0} count={1} onClick={() => undefined} />);
  const ready = screen.getByRole("button");
  expect(ready.hasAttribute("disabled")).toBe(false);
  expect(ready.textContent).toBe("×1↑");

  rerender(<RunNodeButton price={2} count={3} onClick={() => undefined} />);
  expect(screen.getByRole("button").textContent).toBe("2 ×3↑");
});
