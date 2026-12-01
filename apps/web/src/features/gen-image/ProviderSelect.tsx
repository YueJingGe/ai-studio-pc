import type { ProviderKey } from "@ai-studio/contracts";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronDown } from "lucide-react";
import { useState } from "react";
import clsx from "clsx";
import { api } from "../../services/api";
import { useGenDraft } from "../../stores/genDraft";

const META: Record<ProviderKey, { label: string; desc: string }> = {
  mock: { label: "Mock 演示", desc: "本地占位生成，不调用模型" },
  dashscope: { label: "DashScope 真实调用", desc: "百炼网关真实生成（消耗额度）" },
};

/** 执行通道下拉：选项与可用性来自 /api/providers；选中值随任务提交，服务端映射 PROVIDER_MOCK / PROVIDER_DASHSCOPE */
export function ProviderSelect() {
  const { data } = useQuery({ queryKey: ["providers"], queryFn: () => api.providers() });
  const options = data?.providers ?? [];
  const { provider, set } = useGenDraft();
  const [open, setOpen] = useState(false);

  return (
    <div className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2 rounded-xl bg-[var(--panel)] px-3 py-2 text-left transition-colors hover:bg-[var(--panel-2)]"
      >
        <span className="shrink-0 text-xs text-zinc-500">执行通道</span>
        <span className="min-w-0 flex-1 truncate text-sm text-zinc-100">
          {META[provider].label}
        </span>
        <ChevronDown
          size={14}
          className={clsx("shrink-0 text-zinc-500 transition-transform", open && "rotate-180")}
        />
      </button>
      {open ? (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} aria-hidden="true" />
          <ul
            role="listbox"
            className="absolute z-20 mt-2 w-full overflow-auto rounded-xl border border-[var(--line)] bg-[var(--panel-2)] p-1.5 shadow-2xl"
          >
            {(Object.keys(META) as ProviderKey[]).map((key) => {
              const opt = options.find((o) => o.key === key);
              const available = opt?.available ?? true;
              return (
                <li key={key}>
                  <button
                    role="option"
                    aria-selected={key === provider}
                    disabled={!available}
                    onClick={() => {
                      set({ provider: key });
                      setOpen(false);
                    }}
                    className={clsx(
                      "flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left",
                      key === provider ? "bg-[var(--panel)]" : "hover:bg-[var(--panel)]",
                      !available && "cursor-not-allowed opacity-50 hover:bg-transparent",
                    )}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-zinc-100">
                        {META[key].label}
                      </span>
                      <span className="block truncate text-xs text-zinc-500">
                        {available ? META[key].desc : "未配置 DASHSCOPE_API_KEY，不可用"}
                      </span>
                    </span>
                    {key === provider ? (
                      <Check size={14} className="shrink-0 text-zinc-100" />
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      ) : null}
    </div>
  );
}
