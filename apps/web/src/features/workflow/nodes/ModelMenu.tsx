import { Check } from "lucide-react";
import { useState, type ReactNode } from "react";
import clsx from "clsx";
import type { ModelInfo } from "@ai-studio/contracts";
import { ModelOptionInfo, ModelTile } from "../../../components/ModelOption";

/**
 * 工作流参数条的模型下拉：内容与 AI 生成页的模型下拉保持一致
 * （首字母瓦片 / 名称 + 标签 / 描述 / 免费额度 / 选中勾），
 * 只把字号、瓦片与行高按参数条尺寸收窄。
 */
export function ModelMenu({
  models,
  value,
  onSelect,
  trigger,
}: {
  models: ModelInfo[];
  value: string;
  onSelect: (modelKey: string) => void;
  trigger: (open: boolean) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative shrink-0">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {trigger(open)}
      </button>
      {open ? (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} aria-hidden="true" />
          {/*
           * nowheel：面板在画布节点内，滚轮事件会冒泡到 React Flow 的缩放监听。
           * React Flow 遇到 .nowheel 会直接跳过缩放和 preventDefault，滚动交还给面板自身。
           */}
          <ul
            role="listbox"
            aria-label="选择模型"
            className="nowheel absolute top-full left-0 z-20 mt-1 max-h-[320px] w-[272px] overflow-auto overscroll-contain rounded-xl border border-[var(--line)] bg-[var(--panel-2)] p-1 shadow-2xl"
          >
            {models.map((m, i) => {
              const active = m.modelKey === value;
              return (
                <li key={m.modelKey}>
                  <button
                    role="option"
                    aria-selected={active}
                    onClick={() => {
                      onSelect(m.modelKey);
                      setOpen(false);
                    }}
                    className={clsx(
                      "flex w-full items-center gap-2 rounded-lg px-1.5 py-1.5 text-left",
                      active ? "bg-[var(--panel)]" : "hover:bg-[var(--panel)]",
                    )}
                  >
                    <ModelTile name={m.name} index={i} compact />
                    <ModelOptionInfo model={m} compact />
                    {active ? <Check size={13} className="shrink-0 text-zinc-100" /> : null}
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
