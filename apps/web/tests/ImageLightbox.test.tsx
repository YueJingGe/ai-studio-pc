import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ImageLightbox } from "../src/components/ImageLightbox";

const SRC = "/static/mock/mock-1.svg";

describe("ImageLightbox 图片放大查看", () => {
  it("渲染单张预览、标题与次级信息，并提供下载入口", () => {
    render(
      <ImageLightbox
        src={SRC}
        title="把背景换成雪山"
        meta={["Wan 2.7-Image Pro", "自适应", "1K"]}
        onClose={() => undefined}
      />,
    );
    expect(screen.getByRole("dialog", { name: "图片预览" })).toBeTruthy();
    expect(screen.getByText("把背景换成雪山")).toBeTruthy();
    expect(screen.getByText("Wan 2.7-Image Pro · 自适应 · 1K")).toBeTruthy();
    expect(screen.getByRole("img").getAttribute("src")).toBe(SRC);
    // 不提供左右切换
    expect(screen.queryByRole("button", { name: "上一张" })).toBeNull();
    expect(screen.queryByRole("button", { name: "下一张" })).toBeNull();
    expect(screen.getByRole("link", { name: "下载" }).getAttribute("href")).toBe(SRC);
  });

  it("Esc、关闭按钮与点击空白处都能关闭", () => {
    const onClose = vi.fn();
    render(<ImageLightbox src={SRC} onClose={onClose} />);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "关闭预览" }));
    expect(onClose).toHaveBeenCalledTimes(2);

    // 点击弹层背景（dialog 本身）关闭；点图片不关闭
    fireEvent.click(screen.getByRole("dialog", { name: "图片预览" }));
    expect(onClose).toHaveBeenCalledTimes(3);
    fireEvent.click(screen.getByRole("img"));
    expect(onClose).toHaveBeenCalledTimes(3);
  });
});
