import { Film, Link2, Music, Plus, X } from "lucide-react";
import type { RefMedia } from "@ai-studio/contracts";
import { useRef, useState } from "react";
import clsx from "clsx";
import { api } from "../../services/api";
import { useGenDraft } from "../../stores/genDraft";

/** 万相首帧图仅接受 png/jpg/webp/bmp（不支持 svg 与透明通道） */
const IMAGE_ACCEPT = "image/png,image/jpeg,image/webp,image/bmp";
const VIDEO_ACCEPT = "video/mp4,video/quicktime";
const AUDIO_ACCEPT = "audio/mpeg,audio/wav";

/** 素材位上限对齐万相 3.0 media[]：参考图 10、参考视频/音频各 5 */
const LIMITS: Record<RefMedia["kind"], number> = {
  first_frame: 1,
  last_frame: 1,
  reference_image: 10,
  reference_video: 5,
  reference_audio: 5,
};

function kindOf(file: File): RefMedia["kind"] | null {
  if (file.type.startsWith("image/")) return "reference_image";
  if (file.type.startsWith("video/")) return "reference_video";
  if (file.type.startsWith("audio/")) return "reference_audio";
  return null;
}

/**
 * 官方图生视频不接受带透明通道的 PNG（会报 cannot identify image file）：
 * 上传前把透明像素铺成白底并转 JPEG；不透明图保持原文件，不做有损重编码。
 */
async function flattenToOpaque(file: File): Promise<File> {
  try {
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    let hasAlpha = false;
    for (let i = 3; i < data.length; i += 4) {
      if ((data[i] ?? 255) < 250) {
        hasAlpha = true;
        break;
      }
    }
    if (!hasAlpha) return file;
    // 白底重绘后再导出，避免透明区域在模型侧变成黑块
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.92));
    if (!blob) return file;
    return new File([blob], `${file.name.replace(/\.[^.]+$/, "") || "ref"}.jpg`, {
      type: "image/jpeg",
    });
  } catch {
    return file; // 浏览器解不开的格式（如部分 bmp）按原文件上传，由服务端兜底提示
  }
}

function baseLabel(kind: RefMedia["kind"]): string {
  if (kind === "first_frame") return "首帧";
  if (kind === "last_frame") return "尾帧";
  return kind === "reference_image" ? "图片" : kind === "reference_video" ? "视频" : "音频";
}

/** 同一类型按出现顺序编号（图片1、图片2、视频1…），@ 引用与缩略图标签共用 */
function labelOf(index: number, all: RefMedia[]): string {
  const media = all[index];
  if (!media) return "参考";
  if (media.kind === "first_frame" || media.kind === "last_frame") return baseLabel(media.kind);
  const n = all.slice(0, index + 1).filter((m) => m.kind === media.kind).length;
  return `${baseLabel(media.kind)}${n}`;
}

/** 视频/音频素材缩略图：图片直接预览，视频取首帧，音频用图标 */
function MediaThumb({ media }: { media: RefMedia }) {
  if (media.kind === "reference_audio") {
    return (
      <div className="grid h-full w-full place-items-center bg-[var(--panel-2)] text-zinc-400">
        <Music size={20} />
      </div>
    );
  }
  if (media.kind === "reference_video") {
    return (
      <video src={media.url} muted preload="metadata" className="h-full w-full object-cover" />
    );
  }
  return <img src={media.url} alt="" className="h-full w-full object-cover" />;
}

/** 手工输入 URL 的素材类型（首帧模式下固定首帧，无需选择） */
const URL_KINDS = [
  { key: "reference_image", label: "图片" },
  { key: "reference_video", label: "视频" },
  { key: "reference_audio", label: "音频" },
] as const;

export function RefMediaUpload({ onInsertRef }: { onInsertRef?: (label: string) => void }) {
  const { mediaMode, provider, refMedia, set } = useGenDraft();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [urlOpen, setUrlOpen] = useState(false);
  const [urlValue, setUrlValue] = useState("");
  const [urlKind, setUrlKind] = useState<(typeof URL_KINDS)[number]["key"]>("reference_image");

  const firstFrame = mediaMode === "first-frame";
  const accept = firstFrame ? IMAGE_ACCEPT : `${IMAGE_ACCEPT},${VIDEO_ACCEPT},${AUDIO_ACCEPT}`;
  const canAdd = firstFrame ? refMedia.length === 0 : true;

  async function onFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setUploading(true);
    setError(null);
    try {
      const next = [...useGenDraft.getState().refMedia];
      for (const file of Array.from(files)) {
        const kind = firstFrame ? "first_frame" : kindOf(file);
        if (!kind) throw new Error(`不支持的素材类型: ${file.name}`);
        // 真实通道：参考视频/音频官方只收公网 URL（不支持 base64），引导用「输入 URL」
        if (
          provider === "dashscope" &&
          (kind === "reference_video" || kind === "reference_audio")
        ) {
          throw new Error(
            `${baseLabel(kind)}走真实通道需公网 URL（官方不支持本地文件），请用下方「输入 URL」添加`,
          );
        }
        if (next.filter((m) => m.kind === kind).length >= LIMITS[kind]) {
          throw new Error(`${baseLabel(kind)}最多 ${LIMITS[kind]} 个`);
        }
        const res = await api.upload(
          kind === "reference_video" || kind === "reference_audio"
            ? file
            : await flattenToOpaque(file),
        );
        next.push({ kind, url: res.url });
      }
      set({ refMedia: next });
    } catch (e) {
      setError(e instanceof Error ? e.message : "上传失败");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  function remove(index: number) {
    set({ refMedia: refMedia.filter((_, i) => i !== index) });
  }

  /** 手工粘贴公网直链：视频/音频必须走这里（官方不支持 base64） */
  function addUrl() {
    const url = urlValue.trim();
    if (!/^https?:\/\/\S+$/i.test(url)) {
      setError("请输入以 http:// 或 https:// 开头的公网直链，不要填网页地址");
      return;
    }
    const kind = firstFrame ? "first_frame" : urlKind;
    if (refMedia.filter((m) => m.kind === kind).length >= LIMITS[kind]) {
      setError(`${baseLabel(kind)}最多 ${LIMITS[kind]} 个`);
      return;
    }
    set({ refMedia: [...refMedia, { kind, url }] });
    setUrlValue("");
    setError(null);
  }

  return (
    <div className="rounded-xl bg-[var(--panel)] p-2">
      {refMedia.length === 0 ? (
        <label
          htmlFor="ref-media-input"
          className="grid h-28 w-full cursor-pointer place-items-center rounded-lg border border-dashed border-[var(--line)] text-zinc-500 transition-colors hover:border-zinc-500 hover:text-zinc-200"
        >
          <span className="flex flex-col items-center gap-2 text-sm">
            <Plus size={18} />
            {uploading ? "上传中…" : "上传参考内容"}
          </span>
        </label>
      ) : (
        <div className="flex flex-wrap gap-2">
          {refMedia.map((media, i) => (
            <div
              key={`${media.url}-${i}`}
              className="group relative h-20 w-20 overflow-hidden rounded-lg border border-[var(--line)]"
            >
              <button
                type="button"
                aria-label={`在提示词中引用${labelOf(i, refMedia)}`}
                onClick={() => onInsertRef?.(labelOf(i, refMedia))}
                className="h-full w-full"
              >
                <MediaThumb media={media} />
              </button>
              <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-black/55 px-1.5 py-0.5 text-[10px] text-zinc-100">
                {labelOf(i, refMedia)}
              </span>
              {media.kind === "reference_video" ? (
                <span className="pointer-events-none absolute left-1 top-1 grid h-5 w-5 place-items-center rounded bg-black/55 text-zinc-100">
                  <Film size={11} />
                </span>
              ) : null}
              <button
                type="button"
                aria-label={`移除${labelOf(i, refMedia)}`}
                onClick={() => remove(i)}
                className="absolute right-1 top-1 grid h-5 w-5 place-items-center rounded-full bg-black/60 text-zinc-200 hover:bg-black/80"
              >
                <X size={12} />
              </button>
            </div>
          ))}
          {canAdd ? (
            <label
              htmlFor="ref-media-input"
              aria-label="添加参考内容"
              className="grid h-20 w-20 cursor-pointer place-items-center rounded-lg bg-[var(--panel-2)] text-zinc-400 transition-colors hover:text-white"
            >
              <Plus size={18} />
            </label>
          ) : null}
        </div>
      )}
      <button
        type="button"
        aria-expanded={urlOpen}
        onClick={() => {
          setUrlOpen((v) => !v);
          setError(null);
        }}
        className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-[var(--line)] py-1.5 text-[11px] text-zinc-400 transition-colors hover:border-zinc-500 hover:text-zinc-200"
      >
        <Link2 size={12} /> 输入 URL
      </button>
      {urlOpen ? (
        <div className="mt-2 space-y-1.5">
          {firstFrame ? null : (
            <div className="flex gap-1">
              {URL_KINDS.map((k) => (
                <button
                  key={k.key}
                  type="button"
                  aria-pressed={urlKind === k.key}
                  onClick={() => {
                    setUrlKind(k.key);
                    setError(null);
                  }}
                  className={clsx(
                    "rounded-md px-2 py-1 text-[11px] transition-colors",
                    urlKind === k.key
                      ? "bg-sky-500/15 text-sky-200"
                      : "bg-[var(--panel-2)] text-zinc-400 hover:text-zinc-200",
                  )}
                >
                  {k.label}
                </button>
              ))}
            </div>
          )}
          <div className="flex gap-1.5">
            <input
              value={urlValue}
              onChange={(e) => setUrlValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addUrl();
                }
              }}
              placeholder="粘贴公网直链 https://…"
              aria-label="素材 URL"
              className="min-w-0 flex-1 rounded-lg bg-[var(--panel-2)] px-2.5 py-1.5 text-xs text-zinc-100 outline-none placeholder:text-zinc-600"
            />
            <button
              type="button"
              onClick={addUrl}
              className="shrink-0 rounded-lg bg-sky-500/15 px-3 py-1.5 text-xs text-sky-200 transition-colors hover:bg-sky-500/25"
            >
              添加
            </button>
          </div>
          <p className="px-1 text-[11px] leading-relaxed text-zinc-500">
            {firstFrame
              ? "首帧只收图片直链（png/jpg/webp/bmp）；图床防盗链会导致官方下载失败，建议下载到本地上传"
              : "图片可用直链（也可本地上传）；视频/音频只能填公网直链，官方不支持 base64"}
          </p>
        </div>
      ) : null}
      <p className="mt-2 px-1 text-[11px] leading-relaxed text-zinc-500">
        {firstFrame
          ? "上传一张首帧图片，或粘贴图片 URL；视频将从该画面开始生成（透明背景会自动铺白底）"
          : "支持图片、视频、音频作为参考素材，点击缩略图可插入 @ 引用；参考视频/音频走真实通道需公网 URL"}
      </p>
      <input
        id="ref-media-input"
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={!firstFrame}
        className="sr-only"
        onChange={(e) => void onFiles(e.target.files)}
      />
      {uploading && refMedia.length > 0 ? (
        <p className="mt-1 px-1 text-xs text-zinc-500">上传中…</p>
      ) : null}
      {error ? <p className="mt-1 px-1 text-xs text-red-400">{error}</p> : null}
    </div>
  );
}
