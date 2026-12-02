import { Download, RefreshCw } from "lucide-react";

/** hover 时浮在节点右上角的操作胶囊 */
export function BlockActions({
  onReplace,
  downloadUrl,
  replaceLabel = "替换",
}: {
  onReplace?: () => void;
  downloadUrl?: string | null;
  replaceLabel?: string;
}) {
  return (
    <div className="flex items-center gap-0.5 rounded-full border border-[#3a3b3f] bg-[#161618]/95 px-1 py-1 text-[12px] text-zinc-300 shadow-xl backdrop-blur">
      {onReplace ? (
        <button
          type="button"
          onClick={onReplace}
          className="flex items-center gap-1 rounded-full px-2 py-0.5 hover:bg-white/10 hover:text-white"
        >
          <RefreshCw size={12} />
          {replaceLabel}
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
