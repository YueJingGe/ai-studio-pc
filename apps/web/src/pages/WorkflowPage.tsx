import { useQuery } from "@tanstack/react-query";
import { ReactFlowProvider, useReactFlow } from "@xyflow/react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router";
import {
  TERMINAL_WORKFLOW_RUN_STATUSES,
  type ProviderKey,
  type WorkflowRunView,
  type WorkflowTemplate,
} from "@ai-studio/contracts";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { api } from "../services/api";
import { EmptyGuide } from "../features/workflow/canvas/EmptyGuide";
import { NodePalette } from "../features/workflow/canvas/NodePalette";
import { WorkflowCanvas } from "../features/workflow/canvas/WorkflowCanvas";
import {
  WorkflowActionsContext,
  type PickedFile,
  type WorkflowActionsValue,
} from "../features/workflow/context";
import type { AddableKind } from "../features/workflow/canvas/AddNodeMenu";
import { useWorkflowRunQuery } from "../features/workflow/hooks/useWorkflowRun";
import { serializeGraph, useWorkflowStore } from "../features/workflow/store/workflowStore";
import { RunDrawer } from "../features/workflow/topbar/RunDrawer";
import { WorkflowTopBar } from "../features/workflow/topbar/WorkflowTopBar";

export default function WorkflowPage() {
  return (
    <ReactFlowProvider>
      <WorkflowEditor />
    </ReactFlowProvider>
  );
}

function WorkflowEditor() {
  const { id: routeId } = useParams<{ id: string }>();
  const { pathname } = useLocation();
  /** /workflow/new 为空白草稿，其余为已有工作流 id */
  const isNew = routeId === "new" || pathname === "/workflow/new";
  const workflowId = isNew ? undefined : routeId;
  const navigate = useNavigate();
  const { screenToFlowPosition } = useReactFlow();

  const workflow = useWorkflowStore((s) => s.workflow);
  const nodes = useWorkflowStore((s) => s.nodes);
  const edges = useWorkflowStore((s) => s.edges);
  const dirty = useWorkflowStore((s) => s.dirty);
  const saveState = useWorkflowStore((s) => s.saveState);
  const saveError = useWorkflowStore((s) => s.saveError);
  const run = useWorkflowStore((s) => s.run);
  const runError = useWorkflowStore((s) => s.runError);

  const [provider, setProvider] = useState<ProviderKey>("mock");
  const [pendingProvider, setPendingProvider] = useState<ProviderKey | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);

  // ---- 路由引导：/workflow/new 空白草稿（首次编辑才落库）；/workflow 打开最近编辑 ----
  useEffect(() => {
    if (workflowId) return;
    if (isNew) {
      useWorkflowStore.getState().draft();
      return;
    }
    let alive = true;
    void (async () => {
      try {
        const { workflows } = await api.workflows.list();
        if (!alive) return;
        const latest = [...workflows].sort((a, b) => b.updatedAt - a.updatedAt)[0];
        navigate(latest ? `/workflow/${latest.id}` : "/workflow/new", { replace: true });
      } catch {
        if (alive) useWorkflowStore.getState().draft();
      }
    })();
    return () => {
      alive = false;
    };
  }, [workflowId, isNew, navigate]);

  const workflowQuery = useQuery({
    queryKey: ["workflow", workflowId],
    queryFn: () => api.workflows.get(workflowId!),
    enabled: Boolean(workflowId),
  });

  useEffect(() => {
    if (!workflowQuery.data) return;
    const view = workflowQuery.data.workflow;
    if (useWorkflowStore.getState().workflow?.id === view.id) return;
    useWorkflowStore.getState().load(view);
  }, [workflowQuery.data]);

  const modelsQuery = useQuery({ queryKey: ["models"], queryFn: () => api.models() });
  useEffect(() => {
    if (modelsQuery.data) useWorkflowStore.getState().setModels(modelsQuery.data.models);
  }, [modelsQuery.data]);

  const providersQuery = useQuery({ queryKey: ["providers"], queryFn: () => api.providers() });
  const providers = providersQuery.data?.providers ?? [];

  const templatesQuery = useQuery({
    queryKey: ["workflow-templates"],
    queryFn: () => api.workflows.templates(),
  });
  const templates = templatesQuery.data?.templates ?? [];

  // ---- 持久化：已有工作流直接 PATCH；草稿首次改动时先创建记录，无改动不落库 ----
  const persist = useCallback(async () => {
    const state = useWorkflowStore.getState();
    if (!state.workflow || !state.dirty) return;
    state.markSaving();
    try {
      let id = workflowId;
      if (!id) {
        const { workflow: created } = await api.workflows.create({ name: state.workflow.name });
        id = created.id;
        useWorkflowStore.setState((s) => ({
          workflow: s.workflow ? { ...s.workflow, id: created.id } : created,
        }));
        navigate(`/workflow/${created.id}`, { replace: true });
      }
      const { workflow: saved } = await api.workflows.update(id, {
        graph: serializeGraph(state.nodes, state.edges),
        name: state.workflow.name,
      });
      useWorkflowStore.getState().markSaved(saved);
    } catch (error) {
      useWorkflowStore
        .getState()
        .markSaveError(error instanceof Error ? error.message : "保存失败");
      throw error;
    }
  }, [workflowId, navigate]);

  // ---- 自动保存：图或名称变更后 1.2s 防抖 ----
  useEffect(() => {
    if (!dirty) return;
    const timer = setTimeout(() => {
      void persist().catch(() => {});
    }, 1200);
    return () => clearTimeout(timer);
  }, [dirty, nodes, edges, workflow?.name, persist]);

  // ---- 运行轮询 ----
  const runQuery = useWorkflowRunQuery(workflowId ?? null, run);
  useEffect(() => {
    if (runQuery.data) useWorkflowStore.getState().setRun(runQuery.data.run);
  }, [runQuery.data]);

  const historyQuery = useQuery({
    queryKey: ["workflow-runs", workflowId, historyOpen],
    queryFn: () => api.workflows.runs(workflowId!, 20),
    enabled: Boolean(workflowId && historyOpen),
    refetchInterval: historyOpen ? 4000 : false,
  });

  const startRun = useCallback(
    async (nodeIds?: string[]) => {
      const store = useWorkflowStore.getState();
      store.setRunError(null);
      try {
        // 运行前先落盘：服务端总是执行已保存的图
        await persist();
        const id = useWorkflowStore.getState().workflow?.id;
        if (!id) throw new Error("请先添加节点再运行");
        const { run: started } = await api.workflows.startRun(id, {
          provider,
          ...(nodeIds ? { nodeIds } : {}),
        });
        useWorkflowStore.getState().setRun(started);
      } catch (error) {
        useWorkflowStore
          .getState()
          .setRunError(error instanceof Error ? error.message : "运行失败");
      }
    },
    [provider, persist],
  );

  const cancelRun = useCallback(async () => {
    if (!workflowId || !run) return;
    try {
      const { run: next } = await api.workflows.cancelRun(workflowId, run.id);
      useWorkflowStore.getState().setRun(next);
    } catch (error) {
      useWorkflowStore.getState().setRunError(error instanceof Error ? error.message : "取消失败");
    }
  }, [workflowId, run]);

  const publish = useCallback(async () => {
    try {
      await persist();
      const id = useWorkflowStore.getState().workflow?.id;
      if (!id) throw new Error("请先添加节点再发布");
      const { workflow: saved } = await api.workflows.update(id, { status: "published" });
      useWorkflowStore.getState().markSaved(saved);
    } catch (error) {
      useWorkflowStore.getState().setRunError(error instanceof Error ? error.message : "发布失败");
    }
  }, [persist]);

  const unpublish = useCallback(async () => {
    if (!workflowId) return;
    try {
      const { workflow: saved } = await api.workflows.update(workflowId, { status: "draft" });
      useWorkflowStore.getState().markSaved(saved);
    } catch (error) {
      useWorkflowStore
        .getState()
        .setRunError(error instanceof Error ? error.message : "取消发布失败");
    }
  }, [workflowId]);

  const createWorkflow = useCallback(() => {
    // 新建只进入空白画布，首次编辑后才落库
    navigate("/workflow/new");
  }, [navigate]);

  const useTemplate = useCallback((template: WorkflowTemplate) => {
    const store = useWorkflowStore.getState();
    store.setName(template.name);
    store.replaceGraph(template.graph);
  }, []);

  const pickFile = useCallback(
    async (kind: "image" | "video" | "auto"): Promise<PickedFile | null> => {
      const file = await new Promise<File | null>((resolve) => {
        const input = document.createElement("input");
        input.type = "file";
        input.accept = kind === "auto" ? "image/*,video/*" : `${kind}/*`;
        input.onchange = () => resolve(input.files?.[0] ?? null);
        input.click();
      });
      if (!file) return null;
      const mediaKind: "image" | "video" =
        kind === "auto" ? (file.type.startsWith("video") ? "video" : "image") : kind;
      try {
        const { url } = await api.upload(file);
        return { url, mediaKind };
      } catch (error) {
        useWorkflowStore
          .getState()
          .setRunError(error instanceof Error ? error.message : "上传失败");
        return null;
      }
    },
    [],
  );

  const centerPosition = useCallback(
    () => screenToFlowPosition({ x: window.innerWidth / 2, y: window.innerHeight / 2 }),
    [screenToFlowPosition],
  );

  const addUploadNode = useCallback(
    async (position?: { x: number; y: number }, connectTo?: string) => {
      const picked = await pickFile("auto");
      if (!picked) return;
      const store = useWorkflowStore.getState();
      const target = connectTo ? store.nodes.find((n) => n.id === connectTo) : undefined;
      const at = position
        ? position
        : target
          ? { x: target.position.x - 340, y: target.position.y + 60 }
          : centerPosition();
      const inserted = store.addNode("upload", at, {
        kind: "upload",
        mediaKind: picked.mediaKind,
        url: picked.url,
        label: picked.mediaKind === "video" ? "参考视频" : "参考图",
      });
      if (connectTo) {
        store.connect({
          source: inserted,
          target: connectTo,
          sourceHandle: null,
          targetHandle: null,
        });
      }
    },
    [pickFile, centerPosition],
  );

  const handlePickKind = useCallback(
    (kind: AddableKind) => {
      if (kind === "upload") {
        void addUploadNode();
        return;
      }
      const store = useWorkflowStore.getState();
      const base = centerPosition();
      // 逐个错位，避免连续添加的块完全重叠
      const offset = (store.nodes.length % 4) * 48;
      store.addNode(kind, { x: base.x + offset, y: base.y + offset });
    },
    [addUploadNode, centerPosition],
  );

  // T/I/V/U 快捷键：焦点不在输入框时才生效
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || target?.isContentEditable) return;
      const map: Record<string, AddableKind> = { t: "text", i: "image", v: "video", u: "upload" };
      const kind = map[event.key.toLowerCase()];
      if (!kind) return;
      event.preventDefault();
      handlePickKind(kind);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handlePickKind]);

  const running = run ? !TERMINAL_WORKFLOW_RUN_STATUSES.includes(run.status) : false;

  const actions = useMemo<WorkflowActionsValue>(
    () => ({
      runNode: (nodeId) => void startRun([nodeId]),
      pickFile,
      addUploadAndConnect: (targetNodeId, kind) => {
        void (async () => {
          const picked = await pickFile(kind);
          if (!picked) return;
          const store = useWorkflowStore.getState();
          const target = store.nodes.find((n) => n.id === targetNodeId);
          const position = target
            ? { x: target.position.x - 340, y: target.position.y + 60 }
            : { x: 0, y: 0 };
          const inserted = store.addNode("upload", position, {
            kind: "upload",
            mediaKind: picked.mediaKind,
            url: picked.url,
            label: picked.mediaKind === "video" ? "参考视频" : "参考图",
          });
          store.connect({
            source: inserted,
            target: targetNodeId,
            sourceHandle: null,
            targetHandle: null,
          });
        })();
      },
      replaceUpload: (nodeId, kind) => {
        void (async () => {
          const picked = await pickFile(kind);
          if (!picked) return;
          useWorkflowStore
            .getState()
            .updateData(nodeId, (data) =>
              data.kind === "upload"
                ? { ...data, url: picked.url, mediaKind: picked.mediaKind }
                : data,
            );
        })();
      },
      focusPrompt: (nodeId) => {
        const el = document.querySelector<HTMLTextAreaElement>(`[data-node-prompt="${nodeId}"]`);
        el?.focus();
        el?.select();
      },
      running,
    }),
    [startRun, pickFile, running],
  );

  function selectHistoryRun(selected: WorkflowRunView) {
    useWorkflowStore.getState().setRun(selected);
    setHistoryOpen(false);
  }

  if (!workflow) {
    return <div className="h-screen bg-[#0e0e0f]" aria-busy="true" />;
  }

  return (
    <WorkflowActionsContext.Provider value={actions}>
      <div className="flex h-screen w-screen flex-col bg-[#0e0e0f]">
        <WorkflowTopBar
          name={workflow.name}
          status={workflow.status}
          saveState={saveState}
          saveError={saveError}
          provider={provider}
          providers={providers}
          running={running}
          onRename={(name) => useWorkflowStore.getState().setName(name)}
          onCreateWorkflow={createWorkflow}
          onBack={() => {
            void (async () => {
              try {
                // 有改动才保存；空白草稿直接离开
                await persist();
              } catch {
                return;
              }
              navigate("/");
            })();
          }}
          onChangeProvider={(next) => {
            if (next === provider) return;
            if (next === "dashscope") {
              setPendingProvider(next);
              return;
            }
            setProvider(next);
          }}
          onRun={() => void startRun()}
          onCancelRun={() => void cancelRun()}
          onPublish={() => void publish()}
          onUnpublish={() => void unpublish()}
          onOpenHistory={() => setHistoryOpen(true)}
        />

        <div className="relative min-h-0 flex-1">
          <WorkflowCanvas />
          {nodes.length === 0 ? (
            <EmptyGuide templates={templates} onPick={handlePickKind} onUseTemplate={useTemplate} />
          ) : null}
          <NodePalette onPick={handlePickKind} />
          {runError ? (
            <div className="absolute bottom-6 left-1/2 z-30 max-w-[520px] -translate-x-1/2 rounded-xl border border-red-500/40 bg-[#2a1414]/95 px-4 py-2 text-[12px] leading-5 text-red-200 shadow-2xl">
              {runError}
            </div>
          ) : null}
        </div>

        <RunDrawer
          open={historyOpen}
          runs={historyQuery.data?.runs ?? []}
          loading={historyQuery.isLoading}
          onClose={() => setHistoryOpen(false)}
          onSelectRun={selectHistoryRun}
        />

        {pendingProvider === "dashscope" ? (
          <ConfirmDialog
            title="切换到 DashScope 真实通道？"
            description="该通道会调用真实模型并消耗额度，演示模型（动作模仿）在真实通道下不可运行。建议先用 Mock 演示通道验证流程。"
            confirmText="切换并继续"
            onConfirm={() => {
              setProvider("dashscope");
              setPendingProvider(null);
            }}
            onCancel={() => setPendingProvider(null)}
          />
        ) : null}
      </div>
    </WorkflowActionsContext.Provider>
  );
}
