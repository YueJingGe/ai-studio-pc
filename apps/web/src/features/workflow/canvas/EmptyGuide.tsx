import { Plus } from "lucide-react";
import { useState } from "react";
import clsx from "clsx";
import type { WorkflowTemplate } from "@ai-studio/contracts";
import { AddNodeMenu, type AddableKind } from "./AddNodeMenu";

/**
 * 空画布引导：问候语 + 添加节点按钮 + 两张微倾斜的推荐模板卡。
 * 整层 pointer-events-none，只有可点区域恢复，避免挡住画布平移。
 */
export function EmptyGuide({
  templates,
  onPick,
  onUseTemplate,
}: {
  templates: WorkflowTemplate[];
  onPick: (kind: AddableKind) => void;
  onUseTemplate: (template: WorkflowTemplate) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-12 px-6">
      <div className="flex flex-col items-center gap-4">
        <p className="text-xl text-[#a1a1aa]">今天要创作些什么？</p>
        <div className="relative">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-haspopup="menu"
            aria-expanded={open}
            className="pointer-events-auto flex items-center gap-2 rounded-full bg-[#26262a] px-4 py-2 text-[13px] text-zinc-200 transition-colors hover:bg-[#303035] hover:text-white"
          >
            <Plus size={14} />
            添加一个节点块
          </button>
          {open ? (
            <div className="pointer-events-auto absolute top-full left-1/2 z-30 mt-2 -translate-x-1/2">
              <AddNodeMenu
                onPick={(kind) => {
                  onPick(kind);
                  setOpen(false);
                }}
              />
            </div>
          ) : null}
        </div>
      </div>

      {templates.length > 0 ? (
        <div className="flex flex-col items-center gap-3">
          <div className="flex items-center gap-2 text-[12px] text-zinc-500">
            <svg width="58" height="26" viewBox="0 0 58 26" fill="none" aria-hidden="true">
              <path
                d="M1 1c14 2 22 9 25 22"
                stroke="#4b4b52"
                strokeWidth="1.2"
                strokeLinecap="round"
                strokeDasharray="3 4"
              />
              <path d="M22 20l4 4 5-3" stroke="#4b4b52" strokeWidth="1.2" strokeLinecap="round" />
            </svg>
            使用推荐工作流
            <span className="text-zinc-400">/ 快速创建!</span>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-10">
            {templates.map((template, index) => (
              <button
                key={template.key}
                type="button"
                onClick={() => onUseTemplate(template)}
                className={clsx(
                  "pointer-events-auto relative h-[180px] w-[280px] overflow-hidden rounded-2xl border border-[#2a2b2f] text-left shadow-2xl transition-all duration-200 hover:-translate-y-1 hover:border-[#3a3b3f]",
                  index % 2 === 0 ? "rotate-[-6deg]" : "rotate-[6deg]",
                )}
              >
                <img src={template.cover} alt={template.name} className="h-full w-full object-cover" />
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/50 to-transparent px-4 pt-12 pb-3">
                  <p className="text-[14px] font-medium text-white">{template.name}</p>
                  <p className="mt-0.5 truncate text-[11px] text-zinc-400">{template.desc}</p>
                </div>
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
