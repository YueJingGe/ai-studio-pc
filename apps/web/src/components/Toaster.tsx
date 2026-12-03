import { create } from "zustand";
import { CheckCircle2, X, XCircle } from "lucide-react";
import clsx from "clsx";

type ToastVariant = "error" | "success";
type ToastItem = { id: number; text: string; variant: ToastVariant };

/** 提示条自动消失时间 */
const AUTO_DISMISS_MS = 4000;

const useToastStore = create<{ toasts: ToastItem[] }>(() => ({ toasts: [] }));
let seq = 0;

function dismiss(id: number) {
  useToastStore.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
}

function push(text: string, variant: ToastVariant) {
  const id = ++seq;
  useToastStore.setState((s) => ({ toasts: [...s.toasts, { id, text, variant }] }));
  setTimeout(() => dismiss(id), AUTO_DISMISS_MS);
}

/** 错误提示：删除等操作失败时给出可感知的反馈 */
export function toastError(text: string) {
  push(text, "error");
}

/** 成功提示：删除成功等正向结果 */
export function toastSuccess(text: string) {
  push(text, "success");
}

/** 挂在应用根节点，任何页面（含全屏工作流画布）都能显示提示 */
export function Toaster() {
  const toasts = useToastStore((s) => s.toasts);
  if (toasts.length === 0) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-4 z-[100] flex flex-col items-center gap-2">
      {toasts.map((t) => {
        const success = t.variant === "success";
        const Icon = success ? CheckCircle2 : XCircle;
        return (
          <div
            key={t.id}
            role="status"
            className={clsx(
              "pointer-events-auto flex items-center gap-2.5 rounded-lg border px-3.5 py-2 text-[13px] shadow-2xl backdrop-blur",
              success
                ? "border-emerald-500/40 bg-[#0f2419]/95 text-emerald-200"
                : "border-red-500/40 bg-[#2a1414]/95 text-red-200",
            )}
          >
            <Icon size={15} className={success ? "text-emerald-400" : "text-red-400"} />
            <span className="max-w-[560px] break-words">{t.text}</span>
            <button
              type="button"
              aria-label="关闭提示"
              onClick={() => dismiss(t.id)}
              className={clsx(
                "ml-1 transition-colors",
                success
                  ? "text-emerald-300/70 hover:text-emerald-100"
                  : "text-red-300/70 hover:text-red-100",
              )}
            >
              <X size={14} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
