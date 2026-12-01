import { SlidersHorizontal } from "lucide-react";
import { useRef, useState } from "react";
import type { ModelInfo } from "@ai-studio/contracts";
import clsx from "clsx";
import { useGenDraft } from "../../stores/genDraft";

function RatioIcon({ ratio }: { ratio: string }) {
  if (ratio === "原始")
    return (
      <span className="grid h-4 w-4 place-items-center rounded-[3px] border border-current text-[8px]">
        原
      </span>
    );
  if (ratio === "自适应")
    return (
      <span className="grid h-4 w-4 place-items-center rounded-[3px] border border-dashed border-current text-[8px]">
        自
      </span>
    );
  const [w, h] = ratio.split(":").map(Number);
  const style = w && h ? { aspectRatio: `${w} / ${h}` } : undefined;
  return (
    <span
      className="block h-4 rounded-[3px] border border-current"
      style={{ ...style, width: w && h && w > h ? 18 : undefined, maxWidth: 18, minWidth: 10 }}
    />
  );
}

export function ParamPanel({ model }: { model?: ModelInfo }) {
  const { size, ratio, count, duration, audio, set } = useGenDraft();
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  /** fixed 定位：表单区是滚动容器，absolute 弹层会被裁切 */
  const [pos, setPos] = useState<{ left: number; bottom: number } | null>(null);
  const isVideo = model?.type === "video";
  const sizes = model?.params.sizes ?? ["1K"];
  const ratios = model?.params.ratios ?? ["原始"];
  const maxCount = model?.params.maxCount ?? 4;
  const durations = model?.params.durations;
  const supportsAudio = model?.params.supportsAudio ?? false;
  const durationIndex = durations ? Math.max(0, durations.indexOf(duration)) : 0;

  function toggle() {
    if (open) {
      setOpen(false);
      return;
    }
    const rect = btnRef.current?.getBoundingClientRect();
    if (rect) {
      const width = isVideo ? 320 : 288;
      setPos({
        left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
        bottom: window.innerHeight - rect.top + 8,
      });
    }
    setOpen(true);
  }

  return (
    <div className="relative">
      <button
        ref={btnRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={toggle}
        className="flex items-center gap-2 rounded-lg bg-[var(--panel-2)] px-3 py-2 text-xs text-zinc-200 transition-colors hover:text-white"
      >
        {isVideo ? `${size} · ${ratio} · ${duration}s` : `${size} · ${ratio} · ${count}`}
        <SlidersHorizontal size={14} className="text-zinc-400" />
      </button>
      {open ? (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} aria-hidden="true" />
          <div
            role="dialog"
            aria-label="生成参数"
            style={pos ? { left: pos.left, bottom: pos.bottom } : undefined}
            className={clsx(
              "fixed z-30 rounded-2xl border border-[var(--line)] bg-[var(--panel-2)] p-4 shadow-2xl",
              isVideo ? "w-80" : "w-72",
            )}
          >
            <p className="mb-2 text-xs text-zinc-400">分辨率</p>
            <div
              className="mb-4 grid gap-1 rounded-lg bg-[var(--panel)] p-1"
              style={{
                gridTemplateColumns: `repeat(${Math.min(sizes.length, 3)}, minmax(0, 1fr))`,
              }}
            >
              {sizes.map((s) => (
                <button
                  key={s}
                  onClick={() => set({ size: s })}
                  className={clsx(
                    "rounded-md py-1.5 text-sm",
                    size === s
                      ? "bg-[var(--panel-2)] text-white"
                      : "text-zinc-400 hover:text-zinc-100",
                  )}
                >
                  {s}
                </button>
              ))}
            </div>
            {ratios.length > 1 ? (
              <>
                <p className="mb-2 text-xs text-zinc-400">比例</p>
                <div
                  className={clsx(
                    "mb-4 grid gap-1 rounded-lg bg-[var(--panel)] p-1",
                    isVideo ? "grid-cols-6" : "grid-cols-7",
                  )}
                >
                  {ratios.map((r) => (
                    <button
                      key={r}
                      onClick={() => set({ ratio: r })}
                      className={clsx(
                        "flex flex-col items-center gap-1 rounded-md py-1.5 text-[10px]",
                        ratio === r
                          ? "bg-[var(--panel-2)] text-white"
                          : "text-zinc-400 hover:text-zinc-100",
                      )}
                    >
                      <RatioIcon ratio={r} />
                      {r}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              // 单比例模型（万相图生视频）：宽高比跟随输入图，接口无 ratio 参数
              <div className="mb-4 flex items-center justify-between rounded-lg bg-[var(--panel)] px-3 py-2">
                <span className="text-xs text-zinc-400">画面比例</span>
                <span className="text-xs text-zinc-300">{isVideo ? "跟随首帧" : ratios[0]}</span>
              </div>
            )}
            {isVideo && durations && durations.length > 1 ? (
              <>
                <div className="mb-2 flex items-center justify-between">
                  <p className="text-xs text-zinc-400">生成时长</p>
                  <span className="text-xs text-zinc-200">{duration}s</span>
                </div>
                <input
                  type="range"
                  aria-label="生成时长"
                  min={0}
                  max={durations.length - 1}
                  step={1}
                  value={durationIndex}
                  onChange={(e) =>
                    set({ duration: durations[Number(e.target.value)] ?? durations[0] ?? 5 })
                  }
                  className="mb-1 w-full accent-white"
                />
                <div className="mb-4 flex justify-between text-[10px] text-zinc-500">
                  {durations.map((d) => (
                    <span key={d} className={clsx(d === duration && "text-zinc-100")}>
                      {d}s
                    </span>
                  ))}
                </div>
              </>
            ) : isVideo && durations && durations.length === 1 ? (
              // 固定时长模型（wan2.2 / wanx2.1 固定 5 秒）：不给滑块，避免误以为可调
              <div className="mb-4 flex items-center justify-between">
                <p className="text-xs text-zinc-400">生成时长</p>
                <span className="text-xs text-zinc-300">固定 {durations[0]}s</span>
              </div>
            ) : null}
            {isVideo && supportsAudio ? (
              <div className="flex items-center justify-between">
                <p className="text-xs text-zinc-400">输出音频</p>
                <button
                  type="button"
                  role="switch"
                  aria-checked={audio}
                  aria-label="输出音频"
                  onClick={() => set({ audio: !audio })}
                  className={clsx(
                    "h-5 w-9 rounded-full p-0.5 transition-colors",
                    audio ? "bg-white" : "bg-[var(--panel)]",
                  )}
                >
                  <span
                    className={clsx(
                      "block h-4 w-4 rounded-full transition-transform",
                      audio ? "translate-x-4 bg-black" : "bg-zinc-400",
                    )}
                  />
                </button>
              </div>
            ) : null}
            {!isVideo ? (
              <>
                <p className="mb-2 text-xs text-zinc-400">生成数量</p>
                <div className="grid grid-cols-4 gap-1 rounded-lg bg-[var(--panel)] p-1">
                  {Array.from({ length: maxCount }, (_, i) => (
                    <button
                      key={i}
                      onClick={() => set({ count: i + 1 })}
                      className={clsx(
                        "rounded-md py-1.5 text-sm",
                        count === i + 1
                          ? "bg-[var(--panel-2)] text-white"
                          : "text-zinc-400 hover:text-zinc-100",
                      )}
                    >
                      {i + 1}
                    </button>
                  ))}
                </div>
              </>
            ) : null}
          </div>
        </>
      ) : null}
    </div>
  );
}
