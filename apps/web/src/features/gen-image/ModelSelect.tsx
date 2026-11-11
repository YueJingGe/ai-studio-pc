import { useQuery } from "@tanstack/react-query";
import { Check, ChevronDown } from "lucide-react";
import { useEffect, useState } from "react";
import clsx from "clsx";
import type { ModelQuota } from "@ai-studio/contracts";
import { api } from "../../services/api";
import { useGenDraft } from "../../stores/genDraft";

/** 免费额度徽标：无额度灰、用完红、其余灰白；到期时间写死自注册表 */
function QuotaBadge({ quota }: { quota?: ModelQuota }) {
  if (!quota) return null;
  if (quota.total <= 0) return <span className="shrink-0 text-[10px] text-zinc-600">无免费额度</span>;
  const exhausted = quota.remaining <= 0;
  return (
    <span className={clsx("shrink-0 text-[10px]", exhausted ? "text-red-400" : "text-zinc-500")}>
      {`免费额度 ${quota.remaining}/${quota.total}`}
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
  const { provider, modelKey, set } = useGenDraft();
  const { data } = useQuery({ queryKey: ["models", provider], queryFn: () => api.models(provider) });
  const models = (data?.models ?? []).filter((m) => m.type === "image");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    // 首次进入或切换执行通道后当前模型不在新列表（如 mock→dashscope 的 Mock 项）：重置为第一个
    if (models.length === 0) return;
    if (!modelKey || !models.some((m) => m.modelKey === modelKey)) {
      const first = models[0];
      if (first) set({ modelKey: first.modelKey, size: first.params.sizes[0] ?? "1K", ratio: first.params.ratios[0] ?? "原始" });
    }
  }, [models, modelKey, set]);

  const current = models.find((m) => m.modelKey === modelKey) ?? models[0];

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
            <span className="truncate">{current?.name ?? "加载中…"}</span>
            {current?.tag ? <em className="not-italic rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] text-sky-300">{current.tag}</em> : null}
          </span>
          <span className="flex items-center gap-2 text-xs text-zinc-500">
            <span className="truncate">{current?.desc ?? ""}</span>
            <QuotaBadge quota={current?.quota} />
          </span>
        </span>
        <ChevronDown size={16} className={clsx("shrink-0 text-zinc-500 transition-transform", open && "rotate-180")} />
      </button>
      {open ? (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} aria-hidden="true" />
          <ul role="listbox" className="absolute z-20 mt-2 max-h-80 w-full overflow-auto rounded-xl border border-[var(--line)] bg-[var(--panel-2)] p-1.5 shadow-2xl">
            {models.map((m, i) => (
              <li key={m.modelKey}>
                <button
                  role="option"
                  aria-selected={m.modelKey === current?.modelKey}
                  onClick={() => {
                    set({ modelKey: m.modelKey, size: m.params.sizes[0] ?? "1K", ratio: m.params.ratios[0] ?? "原始" });
                    setOpen(false);
                  }}
                  className={clsx(
                    "flex w-full items-center gap-3 rounded-lg px-2.5 py-2.5 text-left",
                    m.modelKey === current?.modelKey ? "bg-[var(--panel)]" : "hover:bg-[var(--panel)]",
                  )}
                >
                  <span className={clsx("grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-gradient-to-br text-xs font-bold", TILE_GRADIENTS[i % TILE_GRADIENTS.length])}>
                    {m.name.slice(0, 1)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2 text-sm text-zinc-100">
                      <span className="truncate">{m.name}</span>
                      {m.tag ? <em className="not-italic rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] text-sky-300">{m.tag}</em> : null}
                    </span>
                    <span className="flex items-center gap-2 text-xs text-zinc-500">
                      <span className="truncate">{m.desc}</span>
                      <QuotaBadge quota={m.quota} />
                    </span>
                  </span>
                  {m.modelKey === current?.modelKey ? <Check size={16} className="shrink-0 text-zinc-100" /> : null}
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}
