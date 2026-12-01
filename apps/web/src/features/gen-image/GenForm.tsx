import { Check, ChevronDown } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import clsx from "clsx";
import { api } from "../../services/api";
import { useGenDraft } from "../../stores/genDraft";
import { ModelSelect } from "./ModelSelect";
import { ProviderSelect } from "./ProviderSelect";
import { ParamPanel } from "./ParamPanel";
import { RefImageUpload } from "./RefImageUpload";
import { RefMediaUpload } from "./RefMediaUpload";

const IMAGE_PLACEHOLDER = "输入你的要求，AI生成图片";
const VIDEO_PLACEHOLDER =
  "输入文字或上传参考内容，可使用 @ 引用参考内容。例如：让@图片1的人物 在 @图片2的场景中跳舞";

const MEDIA_MODES = [
  { key: "multi", label: "多参考生成" },
  { key: "first-frame", label: "首帧生成" },
] as const;

export function GenForm({ onCreated }: { onCreated: (taskId: string) => void }) {
  const draft = useGenDraft();
  const { data } = useQuery({
    queryKey: ["models", draft.provider],
    queryFn: () => api.models(draft.provider),
  });
  const queryClient = useQueryClient();
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mediaMenu, setMediaMenu] = useState(false);

  const isVideo = draft.mode === "video";
  const model = (data?.models ?? []).find(
    (m) => m.modelKey === draft.modelKey && m.type === draft.mode,
  );
  /** 模型能力要求必传首帧（万相图生视频 2.x）：只允许首帧模式，且必须传图 */
  const requiresFirstFrame = model?.capabilities.requiresInputs.includes("image") ?? false;
  const hasFirstFrame = draft.refMedia.some((m) => m.kind === "first_frame");
  const hasRef = isVideo ? draft.refMedia.length > 0 : draft.refImages.length > 0;
  const canSubmit =
    !!model &&
    (draft.prompt.trim().length > 0 || hasRef) &&
    (!requiresFirstFrame || hasFirstFrame) &&
    !submitting;

  /** 点击素材缩略图：在提示词光标处插入 @图片1 这类引用 token */
  function insertRef(label: string) {
    const el = promptRef.current;
    const value = useGenDraft.getState().prompt;
    const token = `@${label} `;
    if (!el) {
      draft.set({ prompt: `${value}${token}` });
      return;
    }
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? start;
    draft.set({ prompt: value.slice(0, start) + token + value.slice(end) });
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + token.length;
      el.setSelectionRange(pos, pos);
    });
  }

  async function submit() {
    if (!canSubmit || !model) return;
    setSubmitting(true);
    setError(null);
    try {
      const { task } = await api.createTask({
        modelKey: model.modelKey,
        provider: draft.provider,
        prompt: draft.prompt.trim() || undefined,
        params: isVideo
          ? {
              size: draft.size,
              ratio: draft.ratio,
              count: 1,
              duration: draft.duration,
              audio: draft.audio,
            }
          : { size: draft.size, ratio: draft.ratio, count: draft.count },
        refMedia: isVideo && draft.refMedia.length > 0 ? draft.refMedia : undefined,
        refImages: !isVideo && draft.refImages.length > 0 ? draft.refImages : undefined,
      });
      onCreated(task.id);
      await queryClient.invalidateQueries({ queryKey: ["tasks"] });
      await queryClient.invalidateQueries({ queryKey: ["models"] }); // 提交即扣额度，徽标同步
      draft.set(isVideo ? { prompt: "", refMedia: [] } : { prompt: "", refImages: [] });
    } catch (e) {
      setError(e instanceof Error ? e.message : "提交失败");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex flex-1 flex-col gap-4 overflow-auto p-4">
      <ModelSelect />
      <ProviderSelect />
      {isVideo ? <RefMediaUpload onInsertRef={insertRef} /> : <RefImageUpload />}
      <textarea
        ref={promptRef}
        value={draft.prompt}
        onChange={(e) => draft.set({ prompt: e.target.value })}
        placeholder={isVideo ? VIDEO_PLACEHOLDER : IMAGE_PLACEHOLDER}
        aria-label="生成提示词"
        className="min-h-40 flex-1 resize-none bg-transparent p-1 text-sm text-zinc-100 outline-none placeholder:text-zinc-600"
      />
      {error ? <p className="text-xs text-red-400">{error}</p> : null}
      <div className="mt-auto flex items-center gap-2">
        {isVideo ? (
          <div className="relative">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={mediaMenu}
              onClick={() => setMediaMenu((v) => !v)}
              className={clsx(
                "flex items-center gap-1 rounded-lg px-3 py-2 text-xs transition-colors",
                mediaMenu
                  ? "bg-sky-500/15 text-sky-200"
                  : "bg-sky-500/10 text-sky-300 hover:bg-sky-500/15",
              )}
            >
              {MEDIA_MODES.find((m) => m.key === draft.mediaMode)?.label ?? "多参考生成"}
              <ChevronDown
                size={13}
                className={clsx("text-current transition-transform", mediaMenu && "rotate-180")}
              />
            </button>
            {mediaMenu ? (
              <>
                <div
                  className="fixed inset-0 z-10"
                  onClick={() => setMediaMenu(false)}
                  aria-hidden="true"
                />
                <div
                  role="menu"
                  className="absolute bottom-full z-20 mb-2 w-44 rounded-2xl border border-[var(--line)] bg-[var(--panel-2)] p-1.5 shadow-2xl"
                >
                  {MEDIA_MODES.map((m) => {
                    const active = draft.mediaMode === m.key;
                    const disabled = requiresFirstFrame && m.key === "multi";
                    return (
                      <button
                        key={m.key}
                        role="menuitemradio"
                        aria-checked={active}
                        disabled={disabled}
                        onClick={() => {
                          // 模式切换后素材位语义不同（多参考 vs 首帧），清空避免错配
                          draft.set({ mediaMode: m.key, refMedia: [] });
                          setMediaMenu(false);
                        }}
                        className={clsx(
                          "flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left text-sm transition-colors",
                          active
                            ? "bg-[var(--panel)] text-white"
                            : "text-zinc-300 hover:bg-[var(--panel)] hover:text-white",
                          disabled &&
                            "cursor-not-allowed opacity-40 hover:bg-transparent hover:text-zinc-300",
                        )}
                      >
                        {m.label}
                        {active ? <Check size={14} className="shrink-0 text-white" /> : null}
                      </button>
                    );
                  })}
                  {requiresFirstFrame ? (
                    <p className="px-2 pb-1 pt-2 text-[11px] leading-relaxed text-zinc-500">
                      当前模型需首帧图片，仅支持首帧生成
                    </p>
                  ) : null}
                </div>
              </>
            ) : null}
          </div>
        ) : null}
        <ParamPanel model={model} />
      </div>
      <button
        onClick={() => void submit()}
        disabled={!canSubmit}
        className="rounded-xl bg-white py-3 text-sm font-medium text-black transition-opacity hover:opacity-90 disabled:bg-[var(--panel-2)] disabled:text-zinc-500 disabled:opacity-100"
      >
        {submitting ? "提交中…" : "立即生成"}
      </button>
    </div>
  );
}
