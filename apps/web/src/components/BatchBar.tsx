/** 多选后浮在页面底部的批量操作栏 */
export function BatchBar({
  count,
  onClear,
  onDelete,
}: {
  count: number;
  onClear: () => void;
  onDelete: () => void;
}) {
  return (
    <div
      role="toolbar"
      aria-label="批量操作"
      className="fixed bottom-6 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-2xl border border-[var(--line)] bg-[#1b1c1e]/95 px-4 py-2 shadow-2xl backdrop-blur"
    >
      <span className="text-[13px] text-zinc-300">已选 {count} 项</span>
      <button
        type="button"
        onClick={onClear}
        className="rounded-lg px-2.5 py-1 text-[13px] text-zinc-400 transition-colors hover:text-white"
      >
        取消
      </button>
      <button
        type="button"
        onClick={onDelete}
        className="rounded-lg bg-red-500/90 px-3 py-1.5 text-[13px] text-white transition-colors hover:bg-red-500"
      >
        批量删除
      </button>
    </div>
  );
}
