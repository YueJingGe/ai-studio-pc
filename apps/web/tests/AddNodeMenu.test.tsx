import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { AddNodeMenu } from "../src/features/workflow/canvas/AddNodeMenu";
import { NodePalette } from "../src/features/workflow/canvas/NodePalette";

it("类型面板提供 T/I/V/P/U 五个入口，模板块禁用", () => {
  const onPick = vi.fn();
  render(<AddNodeMenu onPick={onPick} />);

  const items = screen.getAllByRole("menuitem");
  expect(items).toHaveLength(5);
  for (const label of ["文本块", "图片块", "视频块", "模板块", "本地上传"]) {
    expect(screen.getByRole("menuitem", { name: new RegExp(label) })).toBeTruthy();
  }

  const template = screen.getByRole("menuitem", { name: /模板块/ });
  expect(template).toBeDisabled();
  fireEvent.click(template);
  expect(onPick).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("menuitem", { name: /图片块/ }));
  expect(onPick).toHaveBeenCalledWith("image");
});

it("鼠标从 + 移向面板的途中不立即收起面板（空隙留宽限期）", () => {
  vi.useFakeTimers();
  render(<NodePalette onPick={() => undefined} />);

  const trigger = screen.getByRole("button", { name: "添加节点" });
  const hoverArea = trigger.parentElement;
  if (!hoverArea) throw new Error("缺少 hover 区域");

  fireEvent.mouseEnter(hoverArea);
  expect(screen.getByRole("menu", { name: "添加节点" })).toBeTruthy();

  // 经过 + 与面板之间的 12px 空隙：宽限期内面板保持可见，鼠标可以移到面板上
  fireEvent.mouseLeave(hoverArea);
  act(() => vi.advanceTimersByTime(120));
  expect(screen.getByRole("menu", { name: "添加节点" })).toBeTruthy();

  // 真正移开后才收起
  act(() => vi.advanceTimersByTime(60));
  expect(screen.queryByRole("menu", { name: "添加节点" })).toBeNull();
  vi.useRealTimers();
});
