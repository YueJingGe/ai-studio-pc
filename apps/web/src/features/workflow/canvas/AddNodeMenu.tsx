import clsx from "clsx";

export type AddableKind = "text" | "image" | "video" | "upload";

interface Entry {
  key: AddableKind | "template";
  label: string;
  shortcut: string;
  color: string;
  disabled?: boolean;
  hint?: string;
}

/** 与截图一致：T/I/V/P/U 五个入口，模板块占位禁用 */
const ENTRIES: Entry[] = [
  { key: "text", label: "文本块", shortcut: "T", color: "#22d3ee" },
  { key: "image", label: "图片块", shortcut: "I", color: "#fb923c" },
  { key: "video", label: "视频块", shortcut: "V", color: "#a78bfa" },
  { key: "template", label: "模板块", shortcut: "P", color: "#4ade80", disabled: true, hint: "即将上线" },
  { key: "upload", label: "本地上传", shortcut: "U", color: "#fafafa" },
];

/** 添加节点类型面板：左侧 + 与中央空状态按钮共用 */
export function AddNodeMenu({
  onPick,
  className,
}: {
  onPick: (kind: AddableKind) => void;
  className?: string;
}) {
  return (
    <div
      role="menu"
      aria-label="添加节点"
      className={clsx(
        "w-52 rounded-2xl border border-[#2a2b2f] bg-[#1b1b1d] p-1.5 shadow-2xl",
        className,
      )}
    >
      {ENTRIES.map((entry) => {
        const disabled = Boolean(entry.disabled);
        return (
          <button
            key={entry.key}
            type="button"
            role="menuitem"
            disabled={disabled}
            title={entry.hint}
            onClick={() => {
              if (!disabled) onPick(entry.key as AddableKind);
            }}
            className={clsx(
              "flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left text-[13px] transition-colors",
              disabled
                ? "cursor-not-allowed text-zinc-600"
                : "text-zinc-200 hover:bg-white/5 hover:text-white",
            )}
          >
            <span
              className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-[11px] font-bold text-black"
              style={{ background: disabled ? "#3f3f46" : entry.color, color: disabled ? "#a1a1aa" : "#111" }}
            >
              {entry.shortcut}
            </span>
            <span className="flex-1">{entry.label}</span>
            <span className="text-[11px] text-zinc-600">{entry.hint ?? entry.shortcut}</span>
          </button>
        );
      })}
    </div>
  );
}
