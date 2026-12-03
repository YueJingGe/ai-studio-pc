import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { AssetPickerDialog } from "../src/features/workflow/nodes/AssetPickerDialog";

function renderDialog(kinds: ("image" | "video")[], onSelect = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AssetPickerDialog kinds={kinds} onClose={() => undefined} onSelect={onSelect} />
    </QueryClientProvider>,
  );
  return onSelect;
}

it("图片块只列出图片资产，不混入视频/音频", async () => {
  renderDialog(["image"]);
  expect(await screen.findByRole("button", { name: "选择资产 qwen-image-2.1-pro" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /wan30-mock/ })).toBeNull();
  expect(screen.queryByRole("button", { name: /music-gen/ })).toBeNull();
});

it("视频块可同时选择图片与视频资产", async () => {
  renderDialog(["image", "video"]);
  expect(await screen.findByRole("button", { name: "选择资产 qwen-image-2.1-pro" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "选择资产 wan30-mock" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /music-gen/ })).toBeNull();
});
