import { Download, RefreshCw } from "lucide-react";

/**
 * hover 时浮在素材块右上角的「替换 / 下载」胶囊。
 * 只用于参考素材块（图生视频、参考图生图的参考图/视频）；生成块的产物与操作都在卡内，不再使用胶囊。
 */
export function BlockActions({
  onReplace,
  downloadUrl,
}: {
  /** 不传时只保留下载（已发布只读） */
  onReplace?: () => void;
  downloadUrl?: string | null;
}) {
  return (
    <div className="nodrag flex items-center gap-0.5 rounded-full border border-[#3a3b3f] bg-[#161618]/95 px-1 py-1 text-[12px] text-zinc-300 shadow-xl backdrop-blur">
      {onReplace ? (
        <button
          type="button"
          onClick={onReplace}
          className="flex items-center gap-1 rounded-full px-2 py-0.5 hover:bg-white/10 hover:text-white"
        >
          <RefreshCw size={12} />
          替换
        </button>
      ) : null}
      {downloadUrl ? (
        <a
          href={downloadUrl}
          download
          className="flex items-center gap-1 rounded-full px-2 py-0.5 hover:bg-white/10 hover:text-white"
        >
          <Download size={12} />
          下载
        </a>
      ) : (
        <span className="flex cursor-not-allowed items-center gap-1 rounded-full px-2 py-0.5 text-zinc-500">
          <Download size={12} />
          下载
        </span>
      )}
    </div>
  );
}
