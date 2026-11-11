import type { ProviderKey } from "@ai-studio/contracts";
import { create } from "zustand";

interface GenDraftState {
  prompt: string;
  /** 执行通道：mock 演示 / dashscope 真实调用；默认 mock */
  provider: ProviderKey;
  modelKey: string | null;
  size: string;
  ratio: string;
  count: number;
  refImages: string[];
  set: (patch: Partial<Omit<GenDraftState, "set">>) => void;
}

export const useGenDraft = create<GenDraftState>((set) => ({
  prompt: "",
  provider: "mock",
  modelKey: null,
  size: "1K",
  ratio: "原始",
  count: 1,
  refImages: [],
  set: (patch) => set(patch),
}));
