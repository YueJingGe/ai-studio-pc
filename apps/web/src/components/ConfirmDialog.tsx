export function ConfirmDialog({
  title,
  description,
  confirmText = "确认删除",
  confirmDisabled = false,
  onConfirm,
  onCancel,
}: {
  title: string;
  description: string;
  /** 确认按钮文案（默认用于删除场景） */
  confirmText?: string;
  /** 禁用确认按钮：用于前置拦截（如素材被画布引用）的说明弹窗 */
  confirmDisabled?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4"
    >
      <div className="w-80 rounded-2xl border border-[var(--line)] bg-[var(--panel-2)] p-5 shadow-2xl">
        <h3 className="mb-2 text-sm font-semibold text-zinc-100">{title}</h3>
        <p className="mb-4 text-xs leading-5 text-zinc-400">{description}</p>
        <div className="flex justify-end gap-2">
          <button
            onClick={onCancel}
            className="rounded-lg bg-[var(--panel)] px-3 py-1.5 text-sm text-zinc-300 hover:text-white"
          >
            取消
          </button>
          <button
            onClick={onConfirm}
            disabled={confirmDisabled}
            className="rounded-lg bg-red-500/90 px-3 py-1.5 text-sm text-white hover:bg-red-500 disabled:cursor-not-allowed disabled:bg-red-500/30 disabled:text-white/50 disabled:hover:bg-red-500/30"
          >
            {confirmText}
          </button>
        </div>
      </div>
    </div>
  );
}
