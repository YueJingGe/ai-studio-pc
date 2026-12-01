import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import type { TaskView } from "@ai-studio/contracts";
import { Tabs } from "../components/Tabs";
import { GenForm } from "../features/gen-image/GenForm";
import { ResultsArea } from "../features/gen-image/ResultsArea";
import { useGenDraft } from "../stores/genDraft";

const TABS = [
  { key: "image", label: "图片生成" },
  { key: "video", label: "视频生成" },
  { key: "image-edit", label: "图片编辑", disabled: true },
  { key: "video-edit", label: "视频编辑", disabled: true },
];

type GenTab = "image" | "video";

function isGenTab(key: string): key is GenTab {
  return key === "image" || key === "video";
}

export default function GenPage() {
  // Tab 写进 URL（/gen?type=video）：刷新、分享、前进后退都能停在同一个 Tab
  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTab] = useState<GenTab>(() => {
    const fromUrl = searchParams.get("type") ?? "";
    return isGenTab(fromUrl) ? fromUrl : "image";
  });
  const draft = useGenDraft();

  useEffect(() => {
    // 刷新/直达带 ?type=video 时 store 是初始值：对齐 mode，否则表单仍按图片模式渲染
    if (useGenDraft.getState().mode !== tab) useGenDraft.setState({ mode: tab, modelKey: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 只在进入页面时对齐一次
  }, []);

  function applyTab(next: GenTab) {
    setTab(next);
    setSearchParams(next === "video" ? { type: "video" } : {}, { replace: true });
  }

  function changeTab(next: string) {
    if (!isGenTab(next) || next === tab) return;
    applyTab(next);
    // 切换生成类型：清空输入与素材，并让模型下拉按新类型重新选择第一个可用模型
    draft.set({ mode: next, modelKey: null, prompt: "", count: 1, refImages: [], refMedia: [] });
  }

  function editTask(t: TaskView) {
    // 视频任务必带 duration（含智能时长 -1），据此回填对应 Tab 与参数
    const mode: GenTab = t.params.duration !== undefined ? "video" : "image";
    applyTab(mode);
    draft.set({
      mode,
      prompt: t.prompt,
      modelKey: t.modelKey,
      size: t.params.size,
      ratio: t.params.ratio,
      count: t.params.count,
      duration: t.params.duration ?? 5,
      audio: t.params.audio ?? false,
      refImages: t.refImages,
      refMedia: t.refMedia ?? [],
    });
  }

  return (
    <div className="flex h-full">
      <section
        aria-label="生成表单"
        className="flex w-[340px] shrink-0 flex-col border-r border-[var(--line)] xl:w-[360px]"
      >
        <Tabs items={TABS} value={tab} onChange={changeTab} />
        <GenForm onCreated={() => undefined} />
      </section>
      <ResultsArea mode={tab} onEdit={editTask} />
    </div>
  );
}
