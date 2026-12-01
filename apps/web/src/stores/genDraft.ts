import type { ProviderKey, RefMedia } from "@ai-studio/contracts";
import { create } from "zustand";

export type GenMode = "image" | "video";
/** 视频生成模式：多参考（参考图/视频/音频）或首帧生成 */
export type MediaMode = "multi" | "first-frame";

interface GenDraftState {
  /** 当前生成类型：图片/视频 Tab */
  mode: GenMode;
  prompt: string;
  /** 执行通道：mock 演示 / dashscope 真实调用；默认 mock */
  provider: ProviderKey;
  modelKey: string | null;
  size: string;
  ratio: string;
  count: number;
  /** 视频时长（秒）；图片模式不提交 */
  duration: number;
  /** 视频是否输出音频 */
  audio: boolean;
  mediaMode: MediaMode;
  refImages: string[];
  refMedia: RefMedia[];
  set: (patch: Partial<Omit<GenDraftState, "set">>) => void;
}

export const useGenDraft = create<GenDraftState>((set) => ({
  mode: "image",
  prompt: "",
  provider: "mock",
  modelKey: null,
  size: "1K",
  ratio: "原始",
  count: 1,
  duration: 5,
  audio: false,
  mediaMode: "multi",
  refImages: [],
  refMedia: [],
  set: (patch) => set(patch),
}));
