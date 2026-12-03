import { useQuery } from "@tanstack/react-query";
import { Film, Image as ImageIcon, X } from "lucide-react";
import { useEffect } from "react";
import type { AssetView } from "@ai-studio/contracts";
import { api } from "../../../services/api";

/**
 * 从资产库挑选已有产物。两种用途由调用方（WorkflowPage）决定：
 * attach = 作为参考素材新建素材节点并连到目标块；output = 直接替换目标块的产物。
 */
export function AssetPickerDialog({
  kinds,
  mode = "attach",
  onClose,
  onSelect,
}: {
  /** 可选资产类型（图片块只选图片；视频块可同时选图片/视频） */
  kinds: ("image" | "video")[];
  /** attach：作为参考素材接线；output：替换当前块产物 */
  mode?: "attach" | "output";
  onClose: () => void;
  onSelect: (asset: AssetView) => void;
}) {
  const { data, isLoading } = useQuery({
    // 与资产页共用缓存：两边都需要全部产物（含工作流节点产物）
    queryKey: ["assets", "all"],
    queryFn: () => api.assets(),
  });
  const assets = (data?.assets ?? []).filter((asset) =>
    kinds.includes(asset.type as "image" | "video"),
  );

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="从资产选择"
      className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[80vh] w-[640px] max-w-full flex-col rounded-2xl border border-[var(--line)] bg-[var(--panel-2)] p-5 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-3 flex items-start justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-zinc-100">从资产选择</h3>
            <p className="mt-0.5 text-[11px] text-zinc-500">
              {mode === "output"
                ? "选择已有的图片或视频替换当前块的产物，不会调用模型"
                : "选择已有的图片或视频作为参考素材，选中后会自动连到当前块"}
            </p>
          </div>
          <button
            type="button"
            aria-label="关闭"
            onClick={onClose}
            className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-zinc-400 hover:bg-white/10 hover:text-white"
          >
            <X size={15} />
          </button>
        </div>

        {isLoading ? (
          <div className="grid h-40 place-items-center text-[13px] text-zinc-500">加载中…</div>
        ) : assets.length === 0 ? (
          <div className="grid h-40 place-items-center text-[13px] text-zinc-500">
            资产库还没有可用素材，先去「AI生成」页生成一张吧
          </div>
        ) : (
          <div className="min-h-0 overflow-y-auto pr-1">
            {/* 滚动交给外层包裹：grid 自身作为滚动容器时，行高会被压到容器高度导致卡片重叠 */}
            {/* 卡片高度随素材比例变化（不裁切），用分栏瀑布流排布，避免等高行留下大片空白 */}
            <div className="columns-3 gap-3">
              {assets.map((asset) => (
                <button
                  key={asset.id}
                  type="button"
                  onClick={() => onSelect(asset)}
                  aria-label={`选择资产 ${asset.modelKey}`}
                  className="group mb-3 block w-full break-inside-avoid overflow-hidden rounded-xl border border-[#2a2b2f] bg-black/30 text-left transition-colors hover:border-[#d97757]/70"
                >
                  {/*
                   * 不固定宽高比：素材按自身比例完整展示（contain），不裁切也不压扁；
                   * max-h 限制过高，避免单张竖图把整行撑得过高。
                   */}
                  <div className="relative bg-black/40">
                    {asset.type === "video" ? (
                      <video
                        src={asset.url}
                        muted
                        playsInline
                        className="block h-auto max-h-64 w-full object-contain"
                      />
                    ) : (
                      <img
                        src={asset.url}
                        alt="资产预览"
                        draggable={false}
                        className="block h-auto max-h-64 w-full object-contain"
                      />
                    )}
                    <span className="absolute top-1.5 left-1.5 flex items-center gap-1 rounded-md bg-black/60 px-1.5 py-0.5 text-[10px] text-zinc-200">
                      {asset.type === "video" ? <Film size={10} /> : <ImageIcon size={10} />}
                      {asset.type === "video" ? "视频" : "图片"}
                    </span>
                  </div>
                  <div className="truncate px-2 py-1 text-[11px] text-zinc-400">
                    {asset.modelKey}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
