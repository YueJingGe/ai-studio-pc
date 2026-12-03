import clsx from "clsx";
import { Loader2 } from "lucide-react";

/**
 * 产物替换的中间态：本地上传期间占住产物位置并显示进度。
 * 直接沿用产物态的圆角/底色，避免「旧产物 → 空白 → 新产物」的跳变。
 */
export function OutputProgress({ kind, percent }: { kind: "image" | "video"; percent: number }) {
  return (
    <div className="p-1.5">
      <div
        data-output-progress
        className={clsx(
          "relative grid w-full place-items-center overflow-hidden rounded-xl bg-[#242428]",
          kind === "video" ? "aspect-video" : "aspect-square",
        )}
      >
        <div className="flex flex-col items-center gap-2 text-zinc-400">
          <Loader2 size={18} className="animate-spin" />
          <span className="text-[12px] tabular-nums">上传中 {percent}%</span>
        </div>
        <div className="absolute inset-x-0 bottom-0 h-0.5 bg-white/10">
          <div
            className="h-full bg-[#d97757] transition-[width] duration-150"
            style={{ width: `${percent}%` }}
          />
        </div>
      </div>
    </div>
  );
}
