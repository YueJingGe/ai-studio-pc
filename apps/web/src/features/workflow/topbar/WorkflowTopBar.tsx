import { Check, ChevronDown, History, Lock, Play, Square } from "lucide-react";
import type { ProviderKey, ProviderOption, WorkflowStatus } from "@ai-studio/contracts";
import { Menu } from "../../../components/Menu";
import type { SaveState } from "../store/workflowStore";
import { ProjectMenu } from "./ProjectMenu";

const PROVIDER_LABEL: Record<ProviderKey, string> = {
  mock: "Mock 演示",
  dashscope: "DashScope",
};

function SaveHint({ state, error }: { state: SaveState; error: string | null }) {
  if (state === "saving") return <span className="text-[12px] text-zinc-500">保存中…</span>;
  if (state === "error")
    return (
      <span className="text-[12px] text-red-400" title={error ?? "保存失败"}>
        保存失败
      </span>
    );
  if (state === "saved")
    return (
      <span className="flex items-center gap-1 text-[12px] text-zinc-500">
        <Check size={12} />
        已保存
      </span>
    );
  return <span className="text-[12px] text-zinc-600">未保存</span>;
}

export interface WorkflowTopBarProps {
  name: string;
  status: WorkflowStatus;
  saveState: SaveState;
  saveError: string | null;
  provider: ProviderKey;
  providers: ProviderOption[];
  running: boolean;
  onRename: (name: string) => void;
  onCreateWorkflow: () => void;
  onBack: () => void;
  onChangeProvider: (provider: ProviderKey) => void;
  onRun: () => void;
  onCancelRun: () => void;
  onPublish: () => void;
  onUnpublish: () => void;
  onOpenHistory: () => void;
}

/** 全屏编辑器顶栏：左项目名菜单，右历史 / 运行通道 / 运行 / 发布 */
export function WorkflowTopBar({
  name,
  status,
  saveState,
  saveError,
  provider,
  providers,
  running,
  onRename,
  onCreateWorkflow,
  onBack,
  onChangeProvider,
  onRun,
  onCancelRun,
  onPublish,
  onUnpublish,
  onOpenHistory,
}: WorkflowTopBarProps) {
  return (
    <header className="flex h-16 shrink-0 items-center justify-between border-b border-[#1d1d20] bg-[#0e0e0f] px-6">
      <div className="flex min-w-0 items-center gap-3">
        <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-indigo-500 to-pink-500 text-[12px] font-bold">
          AI
        </div>
        <ProjectMenu
          name={name}
          onRename={onRename}
          onCreateWorkflow={onCreateWorkflow}
          onBack={onBack}
        />
        <SaveHint state={saveState} error={saveError} />
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onOpenHistory}
          className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[13px] text-zinc-400 transition-colors hover:bg-white/5 hover:text-white"
        >
          <History size={14} />
          历史
        </button>

        <Menu
          width={190}
          value={provider}
          items={providers.map((p) => ({
            key: p.key,
            label: p.available ? PROVIDER_LABEL[p.key] : `${PROVIDER_LABEL[p.key]}（未配置）`,
            disabled: !p.available,
          }))}
          onSelect={(key) => onChangeProvider(key as ProviderKey)}
          trigger={() => (
            <span className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-[12px] text-zinc-400 hover:bg-white/5 hover:text-white">
              {PROVIDER_LABEL[provider]}
              <ChevronDown size={12} />
            </span>
          )}
        />

        <button
          type="button"
          aria-label={running ? "取消运行" : "运行工作流"}
          onClick={running ? onCancelRun : onRun}
          className="grid h-9 w-9 place-items-center rounded-full bg-[#1f1f22] text-zinc-100 transition-colors hover:bg-[#2a2a2e]"
        >
          {running ? (
            <Square size={13} className="fill-current" />
          ) : (
            <Play size={14} className="ml-0.5 fill-current" />
          )}
        </button>

        {status === "published" ? (
          <Menu
            width={150}
            items={[{ key: "unpublish", label: "取消发布并编辑" }]}
            onSelect={onUnpublish}
            trigger={() => (
              <span
                title="已发布工作流为只读，取消发布后才能编辑画布"
                className="flex items-center gap-1 rounded-full bg-white px-3 py-1.5 text-[13px] font-medium text-black"
              >
                <Lock size={12} />
                已发布
              </span>
            )}
          />
        ) : (
          <button
            type="button"
            onClick={onPublish}
            className="rounded-full bg-white px-3.5 py-1.5 text-[13px] font-medium text-black transition-colors hover:bg-zinc-200"
          >
            发布
          </button>
        )}
      </div>
    </header>
  );
}
