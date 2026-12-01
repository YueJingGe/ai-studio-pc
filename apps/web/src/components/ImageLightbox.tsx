import { Download, X } from "lucide-react";
import { useEffect } from "react";
import { createPortal } from "react-dom";

export interface ImageLightboxProps {
  src: string;
  alt?: string;
  /** 顶部标题（一般是提示词） */
  title?: string;
  /** 标题下的次要信息，按 · 拼接为一行（模型、比例、分辨率等） */
  meta?: string[];
  onClose: () => void;
}

/** 图片放大查看：单张全屏预览，点击空白处或 Esc、右上角按钮关闭，底部只保留下载 */
export function ImageLightbox({
  src,
  alt = "图片预览",
  title,
  meta = [],
  onClose,
}: ImageLightboxProps) {
  // 打开期间锁背景滚动，关闭还原原值，避免覆盖其他弹层已有的设置
  useEffect(() => {
    const original = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = original;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="图片预览"
      onClick={onClose}
      className="fixed inset-0 z-[100] flex flex-col bg-black/90 backdrop-blur-sm"
    >
      <header
        className="flex shrink-0 items-start gap-4 px-6 py-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0 flex-1">
          {title ? (
            <h2 className="truncate text-[15px] font-medium text-zinc-100">{title}</h2>
          ) : null}
          {meta.length > 0 ? (
            <p className="mt-1 truncate text-xs text-zinc-500">{meta.join(" · ")}</p>
          ) : null}
        </div>
        <button
          type="button"
          aria-label="关闭预览"
          onClick={onClose}
          className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-zinc-300 transition-colors hover:bg-white/10 hover:text-white"
        >
          <X size={18} />
        </button>
      </header>

      <div
        className="flex min-h-0 flex-1 items-center justify-center px-6"
        onClick={(e) => e.stopPropagation()}
      >
        <img
          src={src}
          alt={alt}
          className="max-h-full max-w-full select-none rounded-lg object-contain"
        />
      </div>

      <footer className="flex shrink-0 justify-end px-6 py-4" onClick={(e) => e.stopPropagation()}>
        <a
          href={src}
          download
          className="flex items-center gap-1.5 rounded-xl bg-white/10 px-4 py-2 text-sm text-zinc-100 transition-colors hover:bg-white/20"
        >
          <Download size={15} /> 下载
        </a>
      </footer>
    </div>,
    document.body,
  );
}
