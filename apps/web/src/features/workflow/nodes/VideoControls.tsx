import { Maximize, Pause, Play, Volume2, VolumeX } from "lucide-react";
import { useRef, useState } from "react";
import clsx from "clsx";

function fmt(seconds: number): string {
  if (!Number.isFinite(seconds)) return "0:00";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

/**
 * 视频展示面：`muted playsInline` 自动静音，hover 才浮出自定义控件
 * （播放/暂停、时间、静音、全屏），不依赖浏览器原生 controls。
 */
export function VideoSurface({
  src,
  className,
  label = "视频预览",
}: {
  src: string;
  className?: string;
  label?: string;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);

  function toggle() {
    const el = ref.current;
    if (!el) return;
    if (el.paused) void el.play();
    else el.pause();
  }

  function toggleMute() {
    const el = ref.current;
    if (!el) return;
    el.muted = !el.muted;
    setMuted(el.muted);
  }

  return (
    <div className={clsx("group/video relative bg-black", className)}>
      <video
        ref={ref}
        src={src}
        aria-label={label}
        muted={muted}
        playsInline
        loop
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
        onClick={toggle}
        className="h-full w-full object-contain"
      />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center gap-2 bg-gradient-to-t from-black/80 to-transparent px-2 pt-4 pb-1.5 opacity-0 transition-opacity duration-150 group-hover/video:opacity-100">
        <button
          type="button"
          aria-label={playing ? "暂停" : "播放"}
          onClick={toggle}
          className="pointer-events-auto grid h-6 w-6 place-items-center rounded-full bg-white/15 text-white hover:bg-white/25"
        >
          {playing ? <Pause size={11} /> : <Play size={11} />}
        </button>
        <span className="pointer-events-auto text-[11px] tabular-nums text-white/90">
          {fmt(time)} / {fmt(duration)}
        </span>
        <span className="flex-1" />
        <button
          type="button"
          aria-label={muted ? "取消静音" : "静音"}
          onClick={toggleMute}
          className="pointer-events-auto grid h-6 w-6 place-items-center rounded-full bg-white/15 text-white hover:bg-white/25"
        >
          {muted ? <VolumeX size={11} /> : <Volume2 size={11} />}
        </button>
        <button
          type="button"
          aria-label="全屏"
          onClick={() => void ref.current?.requestFullscreen?.()}
          className="pointer-events-auto grid h-6 w-6 place-items-center rounded-full bg-white/15 text-white hover:bg-white/25"
        >
          <Maximize size={11} />
        </button>
      </div>
    </div>
  );
}
