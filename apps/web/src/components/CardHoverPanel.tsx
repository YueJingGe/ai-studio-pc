import type { ReactNode } from "react";

/**
 * 卡片底部 hover 操作面板：资产卡片与工作流卡片共用同一套样式与交互，
 * 依赖祖先节点的 `group` 控制显隐。
 */
export function CardHoverPanel({ children }: { children: ReactNode }) {
  return (
    <div className="pointer-events-none absolute inset-x-2 bottom-2 z-10 translate-y-2 rounded-xl border border-white/10 bg-[#202124]/97 p-1.5 opacity-0 shadow-[0_18px_44px_rgba(0,0,0,0.65)] backdrop-blur-md transition-all duration-150 group-hover:pointer-events-auto group-hover:translate-y-0 group-hover:opacity-100">
      {children}
    </div>
  );
}
