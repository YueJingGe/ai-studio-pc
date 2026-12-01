import { fireEvent, render, screen } from "@testing-library/react";
import type { TaskView } from "@ai-studio/contracts";
import { describe, expect, it, vi } from "vitest";
import { TaskCard } from "../src/features/gen-image/TaskCard";

const base: TaskView = {
  id: "abcdef12-3456",
  modelKey: "qwen-image-2.1-pro",
  status: "succeeded",
  prompt: "一只猫",
  params: { size: "1K", ratio: "1:1", count: 2 },
  refImages: [],
  refMedia: [],
  outputs: ["/static/mock/mock-1.svg", "/static/mock/mock-2.svg"],
  credit: 0,
  error: null,
  createdAt: 0,
  updatedAt: 0,
};

describe("TaskCard 状态机渲染", () => {
  it("成功态渲染结果图/头部信息行/下载按钮", () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(<TaskCard task={base} />);
    expect(screen.getByText("已成功")).toBeTruthy();
    const promptText = screen.getByText("一只猫");
    expect(promptText).toBeTruthy();
    // 提示词 hover 出「复制」按钮，点击后写入剪贴板并回显已复制
    // （React 的 enter/leave 由 over/out 派生，用 mouseOver/mouseOut 触发）
    expect(screen.queryByRole("button", { name: "复制提示词" })).toBeNull();
    fireEvent.mouseOver(promptText);
    const copyBtn = screen.getByRole("button", { name: "复制提示词" });
    fireEvent.click(copyBtn);
    expect(writeText).toHaveBeenCalledWith("一只猫");
    fireEvent.mouseOut(promptText);
    expect(screen.queryByRole("button", { name: "复制提示词" })).toBeNull();
    expect(screen.getByText("1:1")).toBeTruthy();
    expect(screen.getByText("用时 0 秒")).toBeTruthy();
    expect(screen.getAllByRole("img")).toHaveLength(2);
    expect(screen.getByLabelText("下载")).toBeTruthy();
  });

  it("失败态显示错误与再次生成", () => {
    const onRegenerate = vi.fn();
    render(
      <TaskCard
        task={{ ...base, status: "failed", error: "boom", outputs: [] }}
        onRegenerate={onRegenerate}
      />,
    );
    expect(screen.getByText("失败")).toBeTruthy();
    expect(screen.getByText("boom")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /再次生成/ }));
    expect(onRegenerate).toHaveBeenCalledTimes(1);
  });

  it("排队态有 loading，生成中态有百分比文案", () => {
    const { unmount } = render(<TaskCard task={{ ...base, status: "pending", outputs: [] }} />);
    expect(screen.getByLabelText("排队中")).toBeTruthy();
    expect(screen.getByText(/已用 /)).toBeTruthy();
    unmount();
    render(<TaskCard task={{ ...base, status: "running", outputs: [] }} />);
    expect(screen.getByLabelText("生成中")).toBeTruthy();
    expect(screen.getByText("AI加速绘图中...")).toBeTruthy();
    expect(screen.getByText(/已用 /)).toBeTruthy();
  });

  it("终态耗时按 createdAt→updatedAt 展示秒/分钟", () => {
    // 38 秒：只给秒
    const { unmount } = render(
      <TaskCard task={{ ...base, createdAt: 1_000_000, updatedAt: 1_038_000 }} />,
    );
    expect(screen.getByText("用时 38 秒")).toBeTruthy();
    unmount();
    // 83 秒：转分钟
    render(<TaskCard task={{ ...base, createdAt: 1_000_000, updatedAt: 1_083_000 }} />);
    expect(screen.getByText("用时 1 分 23 秒")).toBeTruthy();
  });

  it("生成中可取消；已取消态渲染终态面板且无取消按钮", () => {
    const onCancel = vi.fn();
    const running: TaskView = { ...base, status: "running", outputs: [] };
    const { unmount } = render(<TaskCard task={running} onCancel={onCancel} />);
    fireEvent.click(screen.getByRole("button", { name: /取消生成/ }));
    expect(onCancel).toHaveBeenCalledWith(running);
    unmount();

    render(<TaskCard task={{ ...base, status: "canceled", outputs: [] }} onCancel={onCancel} />);
    expect(screen.queryByRole("button", { name: /取消生成/ })).toBeNull();
    expect(screen.getByText("已取消")).toBeTruthy();
    expect(screen.getByText(/未产出资产/)).toBeTruthy();
  });

  it("视频任务渲染 video 播放器与时长元信息", () => {
    const videoTask: TaskView = {
      ...base,
      modelKey: "wan30-mock",
      params: { size: "720P", ratio: "自适应", count: 1, duration: 5, audio: true },
      outputs: ["/static/mock/mock-video-1.mp4"],
      refMedia: [{ kind: "first_frame", url: "/static/uploads/first.png" }],
    };
    const { container } = render(<TaskCard task={videoTask} />);
    expect(screen.getByText("AI生视频")).toBeTruthy();
    expect(screen.getByText("5s")).toBeTruthy();
    expect(container.querySelector("video")?.getAttribute("src")).toBe(
      "/static/mock/mock-video-1.mp4",
    );
    // 首帧参考内容用原图缩略图展示（视频结果本身不是 img）
    expect(screen.getAllByRole("img")).toHaveLength(1);
    expect(screen.getByRole("img", { name: "参考内容：首帧" }).getAttribute("src")).toBe(
      "/static/uploads/first.png",
    );
  });

  it("多张参考内容并排展示缩略图，点击任意一张放大对应原图", () => {
    const withRefs: TaskView = {
      ...base,
      refImages: ["/static/uploads/a.png", "/static/uploads/b.png"],
    };
    render(<TaskCard task={withRefs} />);
    expect(screen.getByRole("img", { name: "参考内容：参考图 1" }).getAttribute("src")).toBe(
      "/static/uploads/a.png",
    );
    expect(screen.getByRole("img", { name: "参考内容：参考图 2" }).getAttribute("src")).toBe(
      "/static/uploads/b.png",
    );
    fireEvent.click(screen.getByRole("button", { name: "查看参考内容原图：参考图 2" }));
    expect(
      screen.getByRole("dialog", { name: "图片预览" }).querySelector("img")?.getAttribute("src"),
    ).toBe("/static/uploads/b.png");
  });

  it("参考内容超过四张时折叠为 +N", () => {
    const many: TaskView = {
      ...base,
      refImages: ["a.png", "b.png", "c.png", "d.png", "e.png", "f.png"].map(
        (n) => `/static/uploads/${n}`,
      ),
    };
    const { container } = render(<TaskCard task={many} />);
    expect(container.querySelectorAll("header img")).toHaveLength(4);
    expect(screen.getByText("+2")).toBeTruthy();
  });

  it("视频/音频参考素材只给类型图标不带原图", () => {
    const videoTask: TaskView = {
      ...base,
      modelKey: "wan30-mock",
      params: { size: "720P", ratio: "自适应", count: 1, duration: 5 },
      outputs: [],
      status: "running",
      refMedia: [
        { kind: "reference_video", url: "https://cdn.test/ref.mp4" },
        { kind: "reference_audio", url: "https://cdn.test/ref.mp3" },
      ],
    };
    const { container } = render(<TaskCard task={videoTask} />);
    // 视频/音频不给 img，只有两个图标方块
    expect(container.querySelectorAll("header img")).toHaveLength(0);
    expect(container.querySelectorAll("header svg").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("参考内容")).toBeTruthy();
  });

  it("无参考素材时不渲染参考内容入口", () => {
    render(<TaskCard task={base} />);
    expect(screen.queryByText(/参考内容/)).toBeNull();
  });

  it("重新编辑回显回调", () => {
    const onEdit = vi.fn();
    render(<TaskCard task={base} onEdit={onEdit} />);
    fireEvent.click(screen.getByRole("button", { name: /重新编辑/ }));
    expect(onEdit).toHaveBeenCalledWith(base);
  });
});
