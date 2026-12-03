import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { AssetView, AssetWorkflowSource, AssetWorkflowState } from "@ai-studio/contracts";
import { ArrowUpRight, Download, ListChecks, Plus, Trash2, Waypoints } from "lucide-react";
import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import clsx from "clsx";
import { BatchBar } from "../components/BatchBar";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { EmptyState } from "../components/EmptyState";
import { ImageLightbox } from "../components/ImageLightbox";
import { SelectionCheckbox } from "../components/SelectionCheckbox";
import { CardHoverPanel } from "../components/CardHoverPanel";
import { toastError, toastSuccess } from "../components/Toaster";
import { api } from "../services/api";

type PrimaryTab = "ai" | "workflow";
type AssetFilter = "image" | "video" | "audio";
/** 待删除项：单张卡片与批量删除共用一套确认流程 */
type PendingDelete = { kind: "asset" | "workflow"; ids: string[] };

/** 一级 tab：AI 生成产物 / 工作流画布 */
const PRIMARY_TABS: [PrimaryTab, string][] = [
  ["ai", "AI生成"],
  ["workflow", "工作流"],
];

/** AI 生成下的二级 tab */
const ASSET_FILTERS: [AssetFilter, string][] = [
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

/**
 * 工作流产物角标：区分「节点当前产物 / 被替换的旧产物 / 节点已移除 / 工作流已删除」，
 * 名字与说明收进 title。角标只是辅助标识，统一用中性灰并压暗，避免成排卡片上出现彩色块；
 * 状态差异交给文字本身，鼠标悬停卡片时才恢复清晰。
 */
const WORKFLOW_BADGE: Record<AssetWorkflowState, string> = {
  active: "工作流",
  superseded: "工作流 · 旧产物",
  "node-removed": "工作流 · 历史",
  "workflow-deleted": "工作流 · 已删除",
};

function workflowBadgeTitle(source: AssetWorkflowSource | undefined): string {
  if (!source) return "工作流运行产出的素材";
  const from = source.name ? `来自工作流「${source.name}」` : "来自已删除的工作流";
  if (source.state === "active") return from;
  if (source.state === "superseded") return `${from}，节点已产出更新的产物，这是被替换的旧一版`;
  if (source.state === "node-removed") return `${from}，产出节点已从画布移除`;
  return source.name ? `${from}，该工作流已删除` : from;
}

function WorkflowSourceBadge({ source }: { source?: AssetWorkflowSource }) {
  const label = WORKFLOW_BADGE[source?.state ?? "active"];
  return (
    <span
      aria-label={`来源：${label}`}
      title={workflowBadgeTitle(source)}
      className="pointer-events-none absolute right-2 top-2 z-[6] rounded-md border border-white/10 bg-black/35 px-1.5 py-0.5 text-[10px] font-medium text-zinc-300/80 opacity-70 backdrop-blur-sm transition-opacity duration-200 group-hover:opacity-100"
    >
      {label}
    </span>
  );
}

export default function AssetsPage() {
  // tab 状态写进 URL：刷新/回退后仍停留在上次的一级 tab 与二级筛选
  const [searchParams, setSearchParams] = useSearchParams();
  const primary: PrimaryTab = searchParams.get("tab") === "workflow" ? "workflow" : "ai";
  const filterParam = searchParams.get("filter");
  const filter: AssetFilter =
    filterParam === "video" ? "video" : filterParam === "audio" ? "audio" : "image";
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
  // 批量选择：tab 或二级筛选切换时清空，避免跨列表删除
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // 批量操作模式：卡片上常显选择框，点卡片本体即选中而不进入详情
  const [batchMode, setBatchMode] = useState(false);
  // 点击图片资产放大查看：点哪张看哪张
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  // 资产页展示全部产物（含工作流节点产物）；来源角标区分「工作流」产物
  const { data } = useQuery({
    queryKey: ["assets", "all"],
    queryFn: () => api.assets(),
  });
  // 工作流 tab：按 updatedAt 倒序列出创建过的所有工作流
  const workflowsQuery = useQuery({
    queryKey: ["workflows"],
    queryFn: () => api.workflows.list(),
    enabled: primary === "workflow",
  });

  const assets = (data?.assets ?? []).filter((a) => a.type === filter);
  const workflows = workflowsQuery.data?.workflows ?? [];
  const selectable = primary === "workflow" ? "workflow" : "asset";
  const groups: [string, AssetView[]][] = [];
  for (const a of assets) {
    const key = dayLabel(a.createdAt);
    const g = groups.find(([k]) => k === key);
    if (g) g[1].push(a);
    else groups.push([key, [a]]);
  }

  function toggleSelected(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function exitBatchMode() {
    setBatchMode(false);
    setSelected(new Set());
  }

  /** 切换一级 tab：同步 URL（默认 AI生成不写参数，保持地址干净） */
  function selectPrimary(next: PrimaryTab) {
    setPreviewUrl(null);
    exitBatchMode();
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev);
        if (next === "ai") params.delete("tab");
        else params.set("tab", next);
        return params;
      },
      { replace: true },
    );
  }

  /** 切换 AI生成下的二级筛选：同步 URL */
  function selectFilter(next: AssetFilter) {
    setPreviewUrl(null);
    exitBatchMode();
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev);
        if (next === "image") params.delete("filter");
        else params.set("filter", next);
        return params;
      },
      { replace: true },
    );
  }

  async function confirmDelete() {
    const pending = pendingDelete;
    if (!pending) return;
    setPendingDelete(null);
    const remove =
      pending.kind === "workflow"
        ? (id: string) => api.workflows.remove(id)
        : (id: string) => api.deleteAsset(id);
    const results = await Promise.allSettled(pending.ids.map((id) => remove(id)));
    const failedIds = pending.ids.filter((_, i) => results[i]?.status === "rejected");
    if (failedIds.length > 0) {
      // 失败项保留勾选（并回到批量模式），用户可直接重试；单项失败时把服务端原因透出来
      setSelected(new Set(failedIds));
      setBatchMode(true);
      const firstFailure = results.find((r) => r.status === "rejected");
      const raw =
        firstFailure?.status === "rejected" && firstFailure.reason instanceof Error
          ? firstFailure.reason.message
          : "";
      // 服务端业务原因（中文）原样透出；网络层错误（Failed to fetch 等）用通用文案
      const reason = /[\u4e00-\u9fa5]/.test(raw) ? raw : "删除失败，请稍后重试";
      toastError(
        failedIds.length === pending.ids.length
          ? reason
          : `${failedIds.length} 项删除失败，已保留选中`,
      );
    } else {
      setSelected(new Set());
      setBatchMode(false);
      toastSuccess(pending.ids.length > 1 ? `已删除 ${pending.ids.length} 项` : "删除成功");
    }
    await queryClient.invalidateQueries({ queryKey: ["assets"] });
    await queryClient.invalidateQueries({ queryKey: ["tasks"] });
    await queryClient.invalidateQueries({ queryKey: ["workflows"] });
  }

  function createWorkflow() {
    // 新建只进入空白画布，首次编辑后才真正落库
    navigate("/workflow/new");
  }

  // 删除确认：仍被画布使用（被引用，或仍是画布节点的当前产物）时直接说明原因并禁用确认；
  // 服务端也会兜底拦截，避免删除后画布节点缺产物。
  const pendingAssets =
    pendingDelete?.kind === "asset"
      ? (data?.assets ?? []).filter((a) => pendingDelete.ids.includes(a.id))
      : [];
  const blockedAssets = pendingAssets.filter(
    (a) => a.usedBy.length > 0 || a.workflow?.state === "active",
  );
  const singleBlocked =
    pendingDelete?.kind === "asset" && pendingDelete.ids.length === 1 && blockedAssets.length === 1;
  const blockedReason = (asset: AssetView): string =>
    asset.usedBy.length > 0
      ? `该素材正被工作流${asset.usedBy.map((n) => `「${n}」`).join("")}引用（画布中的素材块或手工产物），需先在画布中移除引用后才能删除。`
      : `该素材是工作流「${asset.workflow?.name ?? ""}」的当前节点产物，删除会让画布中该节点缺产物；请先在画布内替换或重新生成，或先删除该工作流。`;

  return (
    <div className="h-full overflow-auto">
      <div className="flex items-center justify-between border-b border-[var(--line)] px-6 pt-4">
        <div className="flex gap-6">
          {PRIMARY_TABS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={primary === key}
              onClick={() => selectPrimary(key)}
              className={clsx(
                "relative -mb-px pb-2.5 text-[15px] transition-colors",
                primary === key ? "text-white" : "text-zinc-400 hover:text-zinc-100",
              )}
            >
              {label}
              {primary === key ? (
                <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-white/80" />
              ) : null}
            </button>
          ))}
        </div>
        <button
          type="button"
          aria-pressed={batchMode}
          onClick={() => (batchMode ? exitBatchMode() : setBatchMode(true))}
          className={clsx(
            "mb-1.5 flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[13px] transition-colors",
            batchMode ? "bg-[var(--panel-2)] text-white" : "text-zinc-400 hover:text-zinc-100",
          )}
        >
          <ListChecks size={15} />
          {batchMode ? "退出批量" : "批量操作"}
        </button>
      </div>
      {primary === "ai" ? (
        <div className="flex gap-2 px-6 py-3 text-[13px]">
          {ASSET_FILTERS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={filter === key}
              onClick={() => selectFilter(key)}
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
      ) : null}
      {primary === "workflow" ? (
        <div className="px-6 pt-4 pb-8">
          <div className="grid grid-cols-4 gap-4 xl:grid-cols-6">
            <button
              type="button"
              aria-label="新建工作流"
              onClick={() => createWorkflow()}
              className="relative flex flex-col overflow-hidden rounded-xl border border-dashed border-[var(--line)] text-[12px] text-zinc-500 transition-colors hover:border-[#3a3b3f] hover:text-zinc-200"
            >
              {/* 与工作流卡片同构：16/9 预览区 + 底部信息行占位，保证整体尺寸一致 */}
              <span className="aspect-[16/9]" aria-hidden="true" />
              <span
                aria-hidden="true"
                className="border-t border-transparent px-3 py-2.5 text-[13px] leading-normal"
              >
                &nbsp;
              </span>
              {/* 内容在整块高度内垂直居中 */}
              <span className="absolute inset-0 flex flex-col items-center justify-center gap-1.5">
                <Plus size={22} />
                新建工作流
              </span>
            </button>
            {workflows.map((w) => {
              const isSelected = selected.has(w.id);
              const name = w.name || "未命名工作流";
              return (
                <div
                  key={w.id}
                  className="group relative overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)] transition-colors hover:border-[#3a3b3f]"
                >
                  <div className="relative">
                    <button
                      type="button"
                      aria-label={name}
                      onClick={() =>
                        batchMode ? toggleSelected(w.id) : navigate(`/workflow/${w.id}`)
                      }
                      className="block w-full text-left"
                    >
                      {/* 无封面图：用点阵底 + 节点图标占位，保持与参考站一致的卡片形制 */}
                      <div className="relative grid aspect-[16/9] place-items-center bg-[radial-gradient(circle_at_50%_0%,#26272b,#17181a_75%)]">
                        <Waypoints
                          size={22}
                          className="text-zinc-600 transition-colors group-hover:text-zinc-300"
                        />
                        {w.status === "published" ? (
                          <span className="absolute top-2 right-2 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] text-emerald-300">
                            已发布
                          </span>
                        ) : null}
                      </div>
                    </button>
                    {batchMode ? (
                      <SelectionCheckbox
                        checked={isSelected}
                        label={isSelected ? `取消选择工作流 ${name}` : `选择工作流 ${name}`}
                        onToggle={() => toggleSelected(w.id)}
                      />
                    ) : null}
                  </div>
                  <div className="flex items-center justify-between gap-2 border-t border-[var(--line)] px-3 py-2.5">
                    <span className="truncate text-[13px] text-zinc-100">{name}</span>
                    <span className="shrink-0 text-[11px] text-zinc-500">
                      {dayLabel(w.updatedAt)}
                    </span>
                  </div>
                  {/* 与资产卡片一致：操作面板贴卡片底部；批量模式下让位给选择 */}
                  {batchMode ? null : (
                    <CardHoverPanel>
                      <button
                        type="button"
                        aria-label={`打开工作流 ${name}`}
                        onClick={() => navigate(`/workflow/${w.id}`)}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-zinc-200 hover:bg-white/10"
                      >
                        <ArrowUpRight size={15} /> 打开
                      </button>
                      <button
                        type="button"
                        aria-label={`删除工作流 ${name}`}
                        onClick={() => setPendingDelete({ kind: "workflow", ids: [w.id] })}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-red-400 hover:bg-red-500/15"
                      >
                        <Trash2 size={15} /> 删除
                      </button>
                    </CardHoverPanel>
                  )}
                </div>
              );
            })}
          </div>
          {workflows.length === 0 ? (
            <p className="mt-4 text-center text-xs text-zinc-600">
              还没有工作流，点上面的「新建工作流」开始
            </p>
          ) : null}
        </div>
      ) : assets.length === 0 ? (
        <EmptyState text="暂无相关资产" />
      ) : (
        <div className="px-6 pb-8">
          {groups.map(([day, list]) => (
            <section key={day} className="mb-8">
              <h2 className="mb-3 text-base font-semibold text-zinc-100">{day}</h2>
              <div className="grid grid-cols-4 gap-4 xl:grid-cols-6">
                {list.map((a) => {
                  const isSelected = selected.has(a.id);
                  const shortId = a.id.slice(0, 8);
                  return (
                    <div
                      key={a.id}
                      className="group relative overflow-hidden rounded-xl bg-[var(--panel)]"
                    >
                      {batchMode ? (
                        <SelectionCheckbox
                          checked={isSelected}
                          label={isSelected ? `取消选择资产 ${shortId}` : `选择资产 ${shortId}`}
                          onToggle={() => toggleSelected(a.id)}
                        />
                      ) : null}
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
                          onClick={() => (batchMode ? toggleSelected(a.id) : setPreviewUrl(a.url))}
                          aria-label={`放大查看资产 ${shortId}`}
                          className={clsx(
                            "block w-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/70",
                            batchMode ? "cursor-pointer" : "cursor-zoom-in",
                          )}
                        >
                          <img
                            src={a.url}
                            alt={`资产 ${shortId}`}
                            loading="lazy"
                            className="aspect-square w-full object-cover"
                          />
                        </button>
                      )}
                      {a.type === "video" && batchMode ? (
                        <button
                          type="button"
                          aria-label={`选中视频资产 ${shortId}`}
                          onClick={() => toggleSelected(a.id)}
                          className="absolute inset-0 z-[5] cursor-pointer"
                        />
                      ) : null}
                      {a.origin === "workflow" ? <WorkflowSourceBadge source={a.workflow} /> : null}
                      {batchMode ? null : (
                        <CardHoverPanel>
                          <a
                            href={a.url}
                            download
                            className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-zinc-200 hover:bg-[var(--panel-2)]"
                          >
                            <Download size={15} /> 下载
                          </a>
                          <button
                            type="button"
                            onClick={() => setPendingDelete({ kind: "asset", ids: [a.id] })}
                            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-red-400 hover:bg-red-500/10"
                          >
                            <Trash2 size={15} /> 删除
                          </button>
                        </CardHoverPanel>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
          <p className="py-4 text-center text-xs text-zinc-600">—— 没有更多数据了 ——</p>
        </div>
      )}
      {previewUrl ? (
        <ImageLightbox src={previewUrl} alt="资产图片" onClose={() => setPreviewUrl(null)} />
      ) : null}
      {selected.size > 0 ? (
        <BatchBar
          count={selected.size}
          onClear={() => setSelected(new Set())}
          onDelete={() => setPendingDelete({ kind: selectable, ids: [...selected] })}
        />
      ) : null}
      {pendingDelete ? (
        <ConfirmDialog
          title={
            singleBlocked
              ? "该素材仍在使用，无法删除"
              : pendingDelete.ids.length > 1
                ? `确认删除所选 ${pendingDelete.ids.length} 项吗？`
                : pendingDelete.kind === "workflow"
                  ? "确认删除该工作流吗？"
                  : "删除该资产？"
          }
          description={
            pendingDelete.kind === "workflow"
              ? "删除后不可恢复，运行历史将一并清除；已产出的素材会保留在资产列表。"
              : singleBlocked && pendingAssets[0]
                ? blockedReason(pendingAssets[0])
                : blockedAssets.length > 0
                  ? `所选素材中有 ${blockedAssets.length} 项仍被工作流使用（引用或节点产物），将被拦下；其余项删除后不可恢复。`
                  : pendingDelete.ids.length > 1
                    ? `删除所选 ${pendingDelete.ids.length} 项后不可恢复；无其他记录使用的文件将一并清理。`
                    : "删除后不可恢复；若该文件无其他记录使用，将一并清理。"
          }
          confirmDisabled={singleBlocked}
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => void confirmDelete()}
        />
      ) : null}
    </div>
  );
}
