import { ChevronDown, Home, Pencil, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";

const ROW =
  "flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-[13px] text-zinc-300 hover:bg-[var(--panel)] hover:text-white";

/** 顶栏左侧项目名菜单：重命名（inline input）/ 创建工作流 / 返回工作台 */
export function ProjectMenu({
  name,
  onRename,
  onCreateWorkflow,
  onBack,
}: {
  name: string;
  onRename: (name: string) => void;
  onCreateWorkflow: () => void;
  onBack: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => setDraft(name), [name]);
  useEffect(() => {
    if (editing) inputRef.current?.select();
  }, [editing]);

  function close() {
    setOpen(false);
    setEditing(false);
  }

  function commit() {
    const next = draft.trim();
    if (next && next !== name) onRename(next);
    close();
  }

  return (
    <div
      className="relative"
      onMouseEnter={() => setOpen(true)}
      // 重命名编辑中不因鼠标移出而收起，避免输入丢失
      onMouseLeave={() => {
        if (!editing) setOpen(false);
      }}
    >
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className="flex max-w-[280px] items-center gap-1.5 rounded-lg px-2 py-1.5 text-[14px] text-zinc-100 hover:bg-white/5"
      >
        <span className="truncate">{name}</span>
        <ChevronDown size={14} className="shrink-0 text-zinc-500" />
      </button>

      {open ? (
        <>
          <div className="fixed inset-0 z-10" onClick={close} aria-hidden="true" />
          <div
            role="menu"
            className="absolute top-full left-0 z-20 mt-2 w-60 rounded-xl border border-[var(--line)] bg-[var(--panel-2)] p-1.5 shadow-2xl"
          >
            {editing ? (
              <input
                ref={inputRef}
                autoFocus
                value={draft}
                aria-label="工作流名称"
                onChange={(e) => setDraft(e.target.value)}
                onBlur={commit}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commit();
                  if (e.key === "Escape") setEditing(false);
                }}
                className="mb-1 w-full rounded-lg bg-[var(--panel)] px-2 py-1.5 text-[13px] text-white outline-none"
              />
            ) : (
              <button type="button" className={ROW} onClick={() => setEditing(true)}>
                <Pencil size={13} className="text-zinc-500" />
                重命名
              </button>
            )}
            <button
              type="button"
              className={ROW}
              onClick={() => {
                close();
                onCreateWorkflow();
              }}
            >
              <Plus size={13} className="text-zinc-500" />
              创建工作流
            </button>
            <button
              type="button"
              className={ROW}
              onClick={() => {
                close();
                onBack();
              }}
            >
              <Home size={13} className="text-zinc-500" />
              返回工作台
            </button>
          </div>
        </>
      ) : null}
    </div>
  );
}
