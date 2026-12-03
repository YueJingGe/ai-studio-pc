import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { ModelInfo } from "@ai-studio/contracts";
import { ParamBar } from "../src/features/workflow/nodes/ParamBar";

const IMAGE_MODEL: ModelInfo = {
  modelKey: "qwen-image-test",
  name: "Qwen 图片",
  type: "image",
  desc: "",
  price: 1,
  capabilities: { supportsPrompt: true, requiresInputs: [] },
  params: { sizes: ["2K", "1K"], ratios: ["16:9", "1:1"], maxCount: 4 },
};

const VIDEO_MODEL: ModelInfo = {
  modelKey: "wan30-mock",
  name: "万相视频",
  type: "video",
  desc: "",
  price: 2,
  capabilities: { supportsPrompt: true, requiresInputs: [] },
  params: {
    sizes: ["720P", "1080P"],
    ratios: ["自适应"],
    maxCount: 1,
    durations: [5, 10],
    supportsAudio: true,
  },
};

const NOOP = () => undefined;

it("图片参数条按模型能力渲染分辨率/比例，不渲染时长与音频", () => {
  render(
    <ParamBar
      kind="image"
      modelKey="qwen-image-test"
      params={{ size: "2K", ratio: "16:9", count: 1 }}
      models={[IMAGE_MODEL, VIDEO_MODEL]}
      onChangeModel={NOOP}
      onChangeParams={NOOP}
    />,
  );
  expect(screen.getByText("Qwen 图片")).toBeTruthy();
  expect(screen.getByText("2K")).toBeTruthy();
  expect(screen.getByText("16:9")).toBeTruthy();
  expect(screen.queryByText("5s")).toBeNull();
  expect(screen.queryByText("音频")).toBeNull();
});

it("视频参数条渲染时长与音频开关，模型缺省时回退展示 modelKey", () => {
  const { rerender } = render(
    <ParamBar
      kind="video"
      modelKey="wan30-mock"
      params={{ size: "720P", ratio: "自适应", count: 1, duration: 10, audio: true }}
      models={[IMAGE_MODEL, VIDEO_MODEL]}
      onChangeModel={NOOP}
      onChangeParams={NOOP}
    />,
  );
  expect(screen.getByText("万相视频")).toBeTruthy();
  expect(screen.getByText("10s")).toBeTruthy();
  expect(screen.getByText("音频")).toBeTruthy();

  // 模型不在当前通道列表（如 dashscope 下的 mockOnly 模型）时不崩，退化为 modelKey 文本
  rerender(
    <ParamBar
      kind="video"
      modelKey="pixverse-motion-mimic"
      params={{ size: "720P", ratio: "自适应", count: 1, duration: 5, audio: false }}
      models={[]}
      onChangeModel={vi.fn()}
      onChangeParams={vi.fn()}
    />,
  );
  expect(screen.getByText("pixverse-motion-mimic")).toBeTruthy();
});

it("模型下拉内容与 AI 生成页一致：标签 / 描述 / 免费额度 / 选中态", () => {
  const model: ModelInfo = {
    ...VIDEO_MODEL,
    tag: "真实",
    desc: "首帧生视频，更快更省",
    quota: { remaining: 47, total: 50, expireAt: "2027/01/27" },
  };
  render(
    <ParamBar
      kind="video"
      modelKey="wan30-mock"
      params={{ size: "720P", ratio: "自适应", count: 1, duration: 5, audio: false }}
      models={[model]}
      onChangeModel={NOOP}
      onChangeParams={NOOP}
    />,
  );

  fireEvent.click(screen.getByRole("button", { name: /万相视频/ }));
  const listbox = screen.getByRole("listbox", { name: "选择模型" });
  const option = screen.getByRole("option", { name: /万相视频/ });
  expect(listbox.contains(option)).toBe(true);
  expect(option.getAttribute("aria-selected")).toBe("true");
  // 与 AI 生成页下拉同口径：标签、描述、额度（视频按秒）
  expect(screen.getByText("真实")).toBeTruthy();
  expect(screen.getByText("首帧生视频，更快更省")).toBeTruthy();
  expect(screen.getByText("剩 47 / 共 50 秒 · 2027/01/27 到期")).toBeTruthy();
});

it("下载固定在参数条右端：无产物时置灰占位，有产物时变成下载链接", () => {
  const { rerender } = render(
    <ParamBar
      kind="video"
      modelKey="wan30-mock"
      params={{ size: "720P", ratio: "自适应", count: 1, duration: 5, audio: false }}
      models={[VIDEO_MODEL]}
      onChangeModel={NOOP}
      onChangeParams={NOOP}
    />,
  );
  const placeholder = screen.getByTitle("暂无产物可下载");
  expect(placeholder.getAttribute("aria-disabled")).toBe("true");
  expect(screen.queryByTitle("下载产物")).toBeNull();

  rerender(
    <ParamBar
      kind="video"
      modelKey="wan30-mock"
      params={{ size: "720P", ratio: "自适应", count: 1, duration: 5, audio: false }}
      models={[VIDEO_MODEL]}
      downloadUrls={["/static/mock/mock-video-1.mp4"]}
      onChangeModel={NOOP}
      onChangeParams={NOOP}
    />,
  );
  expect(screen.getByTitle("下载产物").getAttribute("href")).toBe("/static/mock/mock-video-1.mp4");
});

it("多张产物时一次点击逐张下载全部", () => {
  vi.useFakeTimers();
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

  render(
    <ParamBar
      kind="image"
      modelKey="qwen-image-test"
      params={{ size: "1K", ratio: "1:1", count: 2 }}
      models={[IMAGE_MODEL]}
      downloadUrls={["/uploads/a.png", "/uploads/b.png"]}
      onChangeModel={NOOP}
      onChangeParams={NOOP}
    />,
  );

  // 多张时不再渲染单张下载链接，而是「下载全部 N 项」按钮
  expect(screen.queryByTitle("下载产物")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "下载全部 2 项产物" }));
  expect(click).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(200);
  expect(click).toHaveBeenCalledTimes(2);

  vi.restoreAllMocks();
  vi.useRealTimers();
});
