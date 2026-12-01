import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { AssetView } from "@ai-studio/contracts";
import { Download, Trash2 } from "lucide-react";
import { useState } from "react";
import clsx from "clsx";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { EmptyState } from "../components/EmptyState";
import { ImageLightbox } from "../components/ImageLightbox";
import { api } from "../services/api";

type Filter = "image" | "video" | "audio";

const FILTERS: [Filter, string][] = [
  ["image", "图片"],
  ["video", "视频"],
  ["audio", "音乐"],
];

function dayLabel(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  if (same(d, now)) return "今天";
  const yest = new Date(now);
  yest.setDate(now.getDate() - 1);
  if (same(d, yest)) return "昨天";
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}

export default function AssetsPage() {
  const [filter, setFilter] = useState<Filter>("image");
  const [pendingDelete, setPendingDelete] = useState<AssetView | null>(null);
  // 点击图片资产放大查看：点哪张看哪张
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: ["assets"], queryFn: () => api.assets() });

  const assets = (data?.assets ?? []).filter((a) => a.type === filter);
  const groups: [string, AssetView[]][] = [];
  for (const a of assets) {
    const key = dayLabel(a.createdAt);
    const g = groups.find(([k]) => k === key);
    if (g) g[1].push(a);
    else groups.push([key, [a]]);
  }

  async function remove(a: AssetView) {
    await api.deleteAsset(a.id);
    await queryClient.invalidateQueries({ queryKey: ["assets"] });
    await queryClient.invalidateQueries({ queryKey: ["tasks"] });
  }

  return (
    <div className="h-full overflow-auto">
      <div className="flex gap-2 px-6 py-4 text-sm">
        {FILTERS.map(([key, label]) => (
          <button
            key={key}
            onClick={() => {
              setFilter(key);
              setPreviewUrl(null);
            }}
            className={clsx(
              "rounded-lg px-3 py-1.5",
              filter === key
                ? "bg-[var(--panel-2)] text-white"
                : "text-zinc-400 hover:text-zinc-100",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      {assets.length === 0 ? (
        <EmptyState text="暂无相关资产" />
      ) : (
        <div className="px-6 pb-8">
          {groups.map(([day, list]) => (
            <section key={day} className="mb-8">
              <h2 className="mb-3 text-base font-semibold text-zinc-100">{day}</h2>
              <div className="grid grid-cols-4 gap-4 xl:grid-cols-6">
                {list.map((a) => (
                  <div
                    key={a.id}
                    className="group relative overflow-hidden rounded-xl bg-[var(--panel)]"
                  >
                    {a.type === "video" ? (
                      <video
                        src={a.url}
                        muted
                        loop
                        playsInline
                        preload="metadata"
                        aria-label={`视频资产 ${a.id.slice(0, 8)}`}
                        onMouseEnter={(e) => void e.currentTarget.play().catch(() => undefined)}
                        onMouseLeave={(e) => {
                          e.currentTarget.pause();
                          e.currentTarget.currentTime = 0;
                        }}
                        className="aspect-square w-full object-cover"
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => setPreviewUrl(a.url)}
                        aria-label={`放大查看资产 ${a.id.slice(0, 8)}`}
                        className="block w-full cursor-zoom-in focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/70"
                      >
                        <img
                          src={a.url}
                          alt={`资产 ${a.id.slice(0, 8)}`}
                          loading="lazy"
                          className="aspect-square w-full object-cover"
                        />
                      </button>
                    )}
                    <div className="absolute inset-x-2 bottom-2 translate-y-2 rounded-xl border border-[var(--line)] bg-[#1b1c1e]/95 p-1.5 opacity-0 shadow-2xl backdrop-blur transition-all duration-150 group-hover:translate-y-0 group-hover:opacity-100">
                      <a
                        href={a.url}
                        download
                        className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-zinc-200 hover:bg-[var(--panel-2)]"
                      >
                        <Download size={15} /> 下载
                      </a>
                      <button
                        onClick={() => setPendingDelete(a)}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-red-400 hover:bg-red-500/10"
                      >
                        <Trash2 size={15} /> 删除
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
          <p className="py-4 text-center text-xs text-zinc-600">—— 没有更多数据了 ——</p>
        </div>
      )}
      {previewUrl ? (
        <ImageLightbox src={previewUrl} alt="资产图片" onClose={() => setPreviewUrl(null)} />
      ) : null}
      {pendingDelete ? (
        <ConfirmDialog
          title="删除该资产？"
          description="删除后不可恢复；若该文件无其他引用将一并清理。"
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => {
            const a = pendingDelete;
            setPendingDelete(null);
            void remove(a);
          }}
        />
      ) : null}
    </div>
  );
}
