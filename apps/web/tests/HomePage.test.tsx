import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { expect, it } from "vitest";
import HomePage from "../src/pages/HomePage";

it("首页渲染三个入口，且链接名不与左侧导航重名", () => {
  render(
    <MemoryRouter>
      <HomePage />
    </MemoryRouter>,
  );
  expect(screen.getByRole("heading", { name: "AI 创作工作台" })).toBeTruthy();
  const links = screen.getAllByRole("link").map((a) => a.textContent);
  expect(links).toEqual(["开始创作", "节点编排", "我的作品"]);
  // 导航项名称（AI生成/工作流/资产）不得出现在首页链接的可访问名里，避免 E2E 严格模式冲突
  for (const nav of ["AI生成", "工作流", "资产", "首页"]) {
    expect(screen.queryByRole("link", { name: nav })).toBeNull();
  }
});
