import {
  Ban,
  Check,
  Copy,
  Download,
  Film,
  ImagePlus,
  Music,
  PencilLine,
  RefreshCw,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { useEffect, useState } from "react";
import type { ModelInfo, RefMediaKind, TaskView } from "@ai-studio/contracts";
import clsx from "clsx";
import { ImageLightbox } from "../../components/ImageLightbox";

const STATUS_LABEL: Record<TaskView["status"], string> = {
  pending: "排队中",
  running: "生成中",
  succeeded: "已成功",
  failed: "失败",
  canceled: "已取消",
};

/** 可取消状态（也是未终态）：排队中与生成中 */
const CANCELABLE: TaskView["status"][] = ["pending", "running"];

const REF_KIND_LABEL: Record<RefMediaKind, string> = {
  first_frame: "首帧",
  last_frame: "尾帧",
  reference_image: "参考图",
  reference_video: "参考视频",
  reference_audio: "参考音频",
};

/** 头部「参考内容」入口：图片类素材可直接展示原图，视频/音频只有类型标识 */
type RefThumb = { url: string; label: string; media: "image" | "video" | "audio" };

/** 头部最多平铺的参考缩略图数量，超出部分折叠为 +N，避免挤压模型名 */
const MAX_REF_THUMBS = 4;

function fmtDate(ts: number): string {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** 生成中百分比：服务端未给进度时按预期耗时模拟（图片 15s / 视频 5min 到 99%） */
function useSimulatedPercent(active: boolean, createdAt: number, expectedMs: number): number {
  const [p, setP] = useState(5);
  useEffect(() => {
    if (!active) return;
    const span = Math.max(1, expectedMs / 100);
    const tick = () => setP(Math.min(99, 5 + Math.round((Date.now() - createdAt) / span)));
    tick();
    const t = setInterval(tick, 400);
    return () => clearInterval(t);
  }, [active, createdAt, expectedMs]);
  return p;
}

/** 耗时：运行中按本地时钟实时跳动；终态取服务端 createdAt→updatedAt 差值（不依赖轮询到达时刻） */
function useElapsedMs(status: TaskView["status"], createdAt: number, updatedAt: number): number {
  const active = CANCELABLE.includes(status);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return Math.max(0, (active ? now : updatedAt) - createdAt);
}

/** 秒/分展示：<60s 只给秒，超过给「X 分 Y 秒」 */
function fmtElapsed(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  if (total < 60) return `${total} 秒`;
  const m = Math.floor(total / 60);
  const s = total % 60;
  return s > 0 ? `${m} 分 ${s} 秒` : `${m} 分`;
}

export interface TaskCardProps {
  task: TaskView;
  model?: ModelInfo;
  onRegenerate?: (task: TaskView) => void;
  onEdit?: (task: TaskView) => void;
  onDelete?: (task: TaskView) => void;
  onCancel?: (task: TaskView) => void;
}

export function TaskCard({ task, model, onRegenerate, onEdit, onDelete, onCancel }: TaskCardProps) {
  // 模型列表尚未加载时用 duration 字段兜底判定视频任务
  const isVideo = model?.type === "video" || task.params.duration !== undefined;
  const percent = useSimulatedPercent(
    task.status === "running",
    task.createdAt,
    isVideo ? 300_000 : 15_000,
  );
  const elapsedMs = useElapsedMs(task.status, task.createdAt, task.updatedAt);
  const elapsedActive = CANCELABLE.includes(task.status);
  // 提示词过长时 hover 出一键复制（受控渲染，不依赖 group 变体，也不改变卡片高度）
  const [hovering, setHovering] = useState(false);
  const [copied, setCopied] = useState(false);
  // 点击结果图打开全屏预览：点哪张看哪张
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);
  // 参考内容原图预览：与结果图分开，标题/元信息按参考素材展示
  const [previewRef, setPreviewRef] = useState<RefThumb | null>(null);

  // 参考素材：视频任务取 refMedia，图片任务取 refImages；封面优先选有原图的图片类素材
  const refThumbs: RefThumb[] = isVideo
    ? (task.refMedia ?? []).map((m) => ({
        url: m.url,
        label: REF_KIND_LABEL[m.kind],
        media:
          m.kind === "reference_video" ? "video" : m.kind === "reference_audio" ? "audio" : "image",
      }))
    : (task.refImages ?? []).map((url) => ({ url, label: "参考图", media: "image" as const }));

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(task.prompt);
    } catch {
      // 非安全上下文或未授权时降级为临时 textarea + execCommand
      const el = document.createElement("textarea");
      el.value = task.prompt;
      el.setAttribute("readonly", "");
      el.style.position = "fixed";
      el.style.opacity = "0";
      document.body.appendChild(el);
      el.select();
      document.execCommand("copy");
      el.remove();
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  }
  return (
    <article
      aria-label={`任务 ${task.id.slice(0, 8)}`}
      className="rounded-2xl bg-[var(--panel)] p-4"
    >
      {/* 两行头：第一行标题 + 提示词（长提示词只挤压自己）；第二行放模型/参数/状态/时间，避免标题被压成竖排 */}
      <header className="mb-3 space-y-1.5">
        <div className="flex items-center gap-2 text-sm">
          <span className="flex shrink-0 items-center gap-1.5 whitespace-nowrap text-zinc-100">
            {isVideo ? (
              <Film size={16} className="text-zinc-400" />
            ) : (
              <ImagePlus size={16} className="text-zinc-400" />
            )}
            <span className="font-medium">{isVideo ? "AI生视频" : "AI生图"}</span>
          </span>
          {/* 提示词默认单行截断；hover 在行尾出一键复制，点一下拿到全文 */}
          <span
            className="relative min-w-0 flex-1"
            onMouseEnter={() => setHovering(true)}
            onMouseLeave={() => setHovering(false)}
          >
            <span className={clsx("block truncate text-zinc-200", hovering && "pr-14")}>
              {task.prompt}
            </span>
            {task.prompt && hovering ? (
              <button
                type="button"
                onClick={() => void copyPrompt()}
                aria-label="复制提示词"
                className={clsx(
                  "absolute right-0 top-1/2 flex -translate-y-1/2 items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] transition-colors",
                  copied
                    ? "bg-emerald-500/20 text-emerald-300"
                    : "bg-[var(--panel-2)] text-zinc-400 hover:text-zinc-100",
                )}
              >
                {copied ? <Check size={12} /> : <Copy size={12} />}
                {copied ? "已复制" : "复制"}
              </button>
            ) : null}
          </span>
        </div>
        {/* 第二行固定单行不换行：模型名可截断，其余元信息 shrink-0，时间靠右对齐 */}
        <div className="flex items-center gap-x-2 text-xs text-zinc-500">
          <span className="min-w-0 truncate" title={model?.name ?? task.modelKey}>
            {model?.name ?? task.modelKey}
          </span>
          {/* 多参考素材平铺展示：图片给原图缩略图，视频/音频给类型图标，超出上限折叠为 +N */}
          {refThumbs.length > 0 ? (
            <span
              className="flex shrink-0 items-center gap-1.5 text-[11px] text-zinc-400"
              title={`${refThumbs.length} 项参考素材：${refThumbs.map((r) => r.label).join("、")}`}
            >
              {refThumbs.slice(0, MAX_REF_THUMBS).map((r, i) => {
                // 同类素材可出现多张（如多张参考图），带序号避免无障碍名称重复
                const name = `参考内容：${r.label}${refThumbs.length > 1 ? ` ${i + 1}` : ""}`;
                return r.media === "image" ? (
                  <button
                    key={`${r.url}-${i}`}
                    type="button"
                    onClick={() => setPreviewRef(r)}
                    aria-label={`查看参考内容原图：${r.label}${refThumbs.length > 1 ? ` ${i + 1}` : ""}`}
                    title="查看参考原图"
                    className="cursor-zoom-in rounded transition-opacity hover:opacity-80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/70"
                  >
                    <img src={r.url} alt={name} className="h-6 w-6 rounded object-cover" />
                  </button>
                ) : (
                  <span
                    key={`${r.url}-${i}`}
                    title={name}
                    className="grid h-6 w-6 place-items-center rounded bg-[var(--panel-2)]"
                  >
                    {r.media === "video" ? <Film size={12} /> : <Music size={12} />}
                  </span>
                );
              })}
              {refThumbs.length > MAX_REF_THUMBS ? (
                <span className="whitespace-nowrap">+{refThumbs.length - MAX_REF_THUMBS}</span>
              ) : null}
              <span className="whitespace-nowrap">参考内容</span>
            </span>
          ) : null}
          <span className="shrink-0">{task.params.ratio}</span>
          <span className="shrink-0">{task.params.size}</span>
          {isVideo && task.params.duration !== undefined ? (
            <span className="shrink-0">
              {task.params.duration > 0 ? `${task.params.duration}s` : "智能时长"}
            </span>
          ) : null}
          <span
            className={clsx(
              "shrink-0 rounded px-2 py-0.5",
              task.status === "succeeded"
                ? "bg-emerald-500/20 text-emerald-300"
                : task.status === "failed"
                  ? "bg-red-500/20 text-red-300"
                  : "bg-zinc-500/20 text-zinc-300",
            )}
          >
            {STATUS_LABEL[task.status]}
          </span>
          {/* 耗时：生成中实时跳动（已用），终态显示提交→完成的服务器耗时（用时） */}
          <span
            className="shrink-0 tabular-nums"
            title="从提交到完成的服务端耗时，生成中为实时已用时间"
          >
            {elapsedActive ? `已用 ${fmtElapsed(elapsedMs)}` : `用时 ${fmtElapsed(elapsedMs)}`}
          </span>
          <span className="ml-auto shrink-0 whitespace-nowrap">{fmtDate(task.createdAt)}</span>
        </div>
      </header>

      {task.status === "pending" ? (
        <div
          aria-label="排队中"
          className="grid h-56 place-items-center rounded-xl bg-[var(--panel-2)]"
        >
          <span className="flex items-center gap-2 text-sm text-zinc-400">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-zinc-500 border-t-transparent" />
            排队中…
          </span>
        </div>
      ) : null}

      {task.status === "running" ? (
        <div
          aria-label="生成中"
          className="relative grid h-72 w-64 place-items-end overflow-hidden rounded-xl bg-[var(--panel-2)] p-5"
        >
          <div className="absolute inset-0 animate-pulse bg-[radial-gradient(60%_60%_at_30%_30%,rgba(99,102,241,.55),transparent),radial-gradient(50%_50%_at_70%_60%,rgba(236,72,153,.45),transparent),radial-gradient(40%_40%_at_50%_80%,rgba(245,158,11,.35),transparent)] blur-2xl" />
          <div className="relative">
            <p className="font-serif text-5xl font-bold italic tracking-tight text-white">
              {percent}%
            </p>
            <p className="mt-1 text-sm text-zinc-200">
              {isVideo ? "AI加速生成视频中..." : "AI加速绘图中..."}
            </p>
          </div>
        </div>
      ) : null}

      {task.status === "succeeded" && task.outputs.length === 0 ? (
        <div
          aria-label="产物已删除"
          className="flex items-center gap-2 rounded-xl bg-[var(--panel-2)] px-4 py-3 text-sm text-zinc-500"
        >
          <Trash2 size={15} /> 产物已删除
        </div>
      ) : null}

      {task.status === "succeeded" && task.outputs.length > 0 ? (
        <div className="flex flex-wrap gap-3">
          {task.outputs.map((u, i) =>
            isVideo ? (
              <video
                key={`${u}-${i}`}
                src={u}
                controls
                playsInline
                preload="metadata"
                aria-label={`${task.prompt} 视频结果${i + 1}`}
                className="max-h-[420px] w-auto rounded-xl bg-black"
              />
            ) : (
              // 不写死比例：按图片自身宽高比展示，仅限制最大高度与最大宽度，避免裁切掉画面内容
              <button
                key={`${u}-${i}`}
                type="button"
                onClick={() => setPreviewSrc(u)}
                aria-label={`放大查看结果${i + 1}`}
                className="max-w-full cursor-zoom-in rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/70"
              >
                <img
                  src={u}
                  alt={`${task.prompt} 结果${i + 1}`}
                  loading="lazy"
                  className="max-h-[420px] max-w-full w-auto rounded-xl object-contain"
                />
              </button>
            ),
          )}
        </div>
      ) : null}

      {task.status === "canceled" ? (
        <div className="flex items-center gap-2 rounded-xl bg-[var(--panel-2)] px-4 py-3 text-sm text-zinc-400">
          <Ban size={15} /> 已取消，未产出资产
        </div>
      ) : null}

      {task.status === "failed" ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl bg-red-500/10 px-4 py-3 text-sm text-red-300"
        >
          <TriangleAlert size={15} className="mt-0.5 shrink-0" />
          <div className="min-w-0 space-y-1">
            <p className="whitespace-pre-wrap break-words">
              {task.error ?? "生成失败，请稍后重试"}
            </p>
            <p className="text-[11px] text-red-300/70">
              可点击下方「再次生成」重试；若提示账号/模型问题，请先到百炼控制台处理
            </p>
          </div>
        </div>
      ) : null}

      {previewSrc ? (
        <ImageLightbox
          src={previewSrc}
          alt={`${task.prompt} 结果`}
          title={task.prompt}
          meta={[model?.name ?? task.modelKey, task.params.ratio, task.params.size]}
          onClose={() => setPreviewSrc(null)}
        />
      ) : null}

      {previewRef ? (
        <ImageLightbox
          src={previewRef.url}
          alt={`参考内容：${previewRef.label}`}
          title="参考内容"
          meta={
            refThumbs.length > 1
              ? [previewRef.label, `共 ${refThumbs.length} 项`]
              : [previewRef.label]
          }
          onClose={() => setPreviewRef(null)}
        />
      ) : null}

      <div className="mt-3 flex items-center gap-2">
        {onCancel && CANCELABLE.includes(task.status) ? (
          <button
            onClick={() => onCancel(task)}
            aria-label="取消生成"
            className="flex items-center gap-1.5 rounded-lg bg-[var(--panel-2)] px-3 py-2 text-sm text-zinc-300 hover:text-white"
          >
            <Ban size={14} /> 取消生成
          </button>
        ) : null}
        {onRegenerate ? (
          <button
            onClick={() => onRegenerate(task)}
            className="flex items-center gap-1.5 rounded-lg bg-[var(--panel-2)] px-3 py-2 text-sm text-zinc-200 hover:text-white"
          >
            <RefreshCw size={14} /> 再次生成
          </button>
        ) : null}
        {onEdit ? (
          <button
            onClick={() => onEdit(task)}
            className="flex items-center gap-1.5 rounded-lg bg-[var(--panel-2)] px-3 py-2 text-sm text-zinc-200 hover:text-white"
          >
            <PencilLine size={14} /> 重新编辑
          </button>
        ) : null}
        {task.status === "succeeded" ? (
          <a
            href={task.outputs[0]}
            download
            aria-label="下载"
            className="grid h-9 w-9 place-items-center rounded-lg bg-[var(--panel-2)] text-zinc-200 hover:text-white"
          >
            <Download size={15} />
          </a>
        ) : null}
        {onDelete ? (
          <button
            onClick={() => onDelete(task)}
            aria-label="删除"
            className="grid h-9 w-9 place-items-center rounded-lg bg-[var(--panel-2)] text-zinc-400 hover:text-white"
          >
            <Trash2 size={15} />
          </button>
        ) : null}
      </div>
    </article>
  );
}
