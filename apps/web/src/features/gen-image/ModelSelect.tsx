import { useQuery } from "@tanstack/react-query";
import { Check, ChevronDown } from "lucide-react";
import { useEffect, useState } from "react";
import clsx from "clsx";
import type { ModelInfo, ModelQuota } from "@ai-studio/contracts";
import { api } from "../../services/api";
import { useGenDraft } from "../../stores/genDraft";

/** 免费额度徽标：口径对齐百炼控制台“剩 X / 共 Y + 到期时间”；视频模型额度单位为秒 */
function QuotaBadge({
  quota,
  unit,
  className,
}: {
  quota?: ModelQuota;
  unit?: string;
  className?: string;
}) {
  if (!quota) return null;
  if (quota.total <= 0)
    return (
      <span className={clsx("shrink-0 text-[10px] text-zinc-600", className)}>无免费额度</span>
    );
  const exhausted = quota.remaining <= 0;
  const suffix = unit ? ` ${unit}` : "";
  return (
    <span
      className={clsx(
        "shrink-0 text-[10px] tabular-nums",
        exhausted ? "text-red-400" : "text-zinc-500",
        className,
      )}
    >
      {`剩 ${quota.remaining} / 共 ${quota.total}${suffix}`}
      {quota.expireAt ? ` · ${quota.expireAt} 到期` : ""}
    </span>
  );
}

const TILE_GRADIENTS = [
  "from-indigo-500 to-purple-500",
  "from-sky-500 to-indigo-500",
  "from-fuchsia-500 to-pink-500",
  "from-emerald-500 to-teal-500",
];

export function ModelSelect() {
  const { provider, mode, modelKey, refMedia, set } = useGenDraft();
  const { data } = useQuery({
    queryKey: ["models", provider],
    queryFn: () => api.models(provider),
  });
  // 模型列表按当前 Tab 类型过滤：图片 Tab 只列 image，视频 Tab 只列 video
  const models = (data?.models ?? []).filter((m) => m.type === mode);
  const [open, setOpen] = useState(false);

  /** 切换模型时的参数复位：分辨率/比例取模型首项，时长优先 5s；需首帧的模型强制首帧模式 */
  const pick = (m: ModelInfo) => {
    const nextMode = m.capabilities.requiresInputs.includes("image")
      ? ("first-frame" as const)
      : ("multi" as const);
    // 素材尽量保留（提示词本就保留），避免换个模型就要重传：
    // - 目标为多参考模型：原样保留（wan3.0 同时接受首帧/尾帧/参考图）
    // - 目标为首帧模型：只留首帧 1 张，其余类型它不接受，留着还会占住添加入口
    const nextMedia =
      nextMode === "first-frame"
        ? refMedia.filter((x) => x.kind === "first_frame").slice(0, 1)
        : refMedia;
    return {
      modelKey: m.modelKey,
      size: m.params.sizes[0] ?? (mode === "video" ? "720P" : "1K"),
      ratio: m.params.ratios[0] ?? (mode === "video" ? "自适应" : "原始"),
      duration: m.params.durations?.includes(5) ? 5 : (m.params.durations?.[0] ?? 5),
      count: 1,
      audio: false,
      mediaMode: nextMode,
      refMedia: nextMedia,
    };
  };

  useEffect(() => {
    // 首次进入/切换 Tab/切换执行通道后当前模型不在新列表（如 Mock 项在 dashscope 下被隐藏）：重置为第一个
    if (models.length === 0) return;
    if (!modelKey || !models.some((m) => m.modelKey === modelKey)) {
      const first = models[0];
      if (first) set(pick(first));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 不跟 mediaMode/refMedia：用户手切模式不应被重置，pick 仅在换模型/换通道时跑
  }, [models, modelKey, mode, set]);

  const current = models.find((m) => m.modelKey === modelKey) ?? models[0];

  if (!current) {
    return (
      <div className="rounded-xl bg-[var(--panel)] px-3 py-3 text-sm text-zinc-500">
        当前通道暂无{mode === "video" ? "视频" : "图片"}模型，请在下方切换执行通道
      </div>
    );
  }

  return (
    <div className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-3 rounded-xl bg-[var(--panel)] px-3 py-2.5 text-left transition-colors hover:bg-[var(--panel-2)]"
      >
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-indigo-500 to-purple-500 text-sm font-bold">
          {(current?.name ?? "M").slice(0, 1)}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2 text-sm text-zinc-100">
            <span className="truncate" title={current?.name}>
              {current?.name ?? "加载中…"}
            </span>
            {current?.tag ? (
              <em className="not-italic shrink-0 rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] text-sky-300">
                {current.tag}
              </em>
            ) : null}
          </span>
          <span className="mt-0.5 flex items-center gap-2 text-xs text-zinc-500">
            <span className="truncate" title={current?.desc}>
              {current?.desc ?? ""}
            </span>
            <QuotaBadge
              quota={current?.quota}
              unit={current?.type === "video" ? "秒" : undefined}
            />
          </span>
        </span>
        <ChevronDown
          size={16}
          className={clsx("shrink-0 text-zinc-500 transition-transform", open && "rotate-180")}
        />
      </button>
      {open ? (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} aria-hidden="true" />
          <ul
            role="listbox"
            className="absolute z-20 mt-2 max-h-96 w-full overflow-auto rounded-xl border border-[var(--line)] bg-[var(--panel-2)] p-1.5 shadow-2xl"
          >
            {models.map((m, i) => (
              <li key={m.modelKey}>
                <button
                  role="option"
                  aria-selected={m.modelKey === current?.modelKey}
                  onClick={() => {
                    set(pick(m));
                    setOpen(false);
                  }}
                  className={clsx(
                    "flex w-full items-center gap-3 rounded-lg px-2.5 py-2.5 text-left",
                    m.modelKey === current?.modelKey
                      ? "bg-[var(--panel)]"
                      : "hover:bg-[var(--panel)]",
                  )}
                >
                  <span
                    className={clsx(
                      "grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-gradient-to-br text-xs font-bold",
                      TILE_GRADIENTS[i % TILE_GRADIENTS.length],
                    )}
                  >
                    {m.name.slice(0, 1)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2 text-sm text-zinc-100">
                      <span className="truncate" title={m.name}>
                        {m.name}
                      </span>
                      {m.tag ? (
                        <em className="not-italic shrink-0 rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] text-sky-300">
                          {m.tag}
                        </em>
                      ) : null}
                    </span>
                    <span
                      className="mt-0.5 block truncate text-left text-xs text-zinc-500"
                      title={m.desc}
                    >
                      {m.desc}
                    </span>
                    <QuotaBadge
                      quota={m.quota}
                      unit={m.type === "video" ? "秒" : undefined}
                      className="mt-0.5 block"
                    />
                  </span>
                  {m.modelKey === current?.modelKey ? (
                    <Check size={16} className="shrink-0 text-zinc-100" />
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}
