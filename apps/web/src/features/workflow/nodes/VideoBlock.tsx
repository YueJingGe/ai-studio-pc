import type { NodeProps } from "@xyflow/react";
import { Clapperboard } from "lucide-react";
import clsx from "clsx";
import type { VideoBlockData } from "@ai-studio/contracts";
import { useWorkflowReadOnly, useWorkflowStore, type BlockNode } from "../store/workflowStore";
import { useWorkflowActions } from "../context";
import { BlockShell } from "./BlockShell";
import { InputSlots } from "./InputSlots";
import {
  missingInputHint,
  missingInputsOf,
  runnableOf,
  useNodeInputs,
  useResolvedPrompt,
  useUpstreamInputKinds,
} from "./useNodeInputs";
import { ParamBar } from "./ParamBar";
import { OutputProgress } from "./OutputProgress";
import { PromptField } from "./PromptField";
import { PromptFooter } from "./PromptFooter";
import { VideoSurface } from "./VideoControls";
import { useNodeRun } from "./useNodeRun";

/** 视频块：提示词、参数与素材入口常驻，生成结果展示在同一张卡片的下方 */
export function VideoBlock({ id, data, selected }: NodeProps<BlockNode>) {
  const block = data as VideoBlockData;
  const models = useWorkflowStore((s) => s.models);
  const updateData = useWorkflowStore((s) => s.updateData);
  // 已发布只读：提示词/参数/数量/运行与素材入口全部关闭，产物仍可查看下载
  const readOnly = useWorkflowReadOnly();
  const { runNode, addUploadAndConnect, pickAsset, replaceOutputWithFile, replaceOutputWithAsset } =
    useWorkflowActions();
  const nodeRun = useNodeRun(id);
  const status = nodeRun?.status ?? null;
  // 产物替换的中间态：本地上传中百分比（不写入产物，仅占位显示进度）
  const uploadPercent = useWorkflowStore((s) => s.outputProgress[id] ?? null);
  // 替换过产物时以手工产物为准（服务端运行也会直接透传它），否则取最近一次生成结果
  const manualOutputs = block.manualOutputs ?? [];
  const outputs = manualOutputs.length > 0 ? manualOutputs : (nodeRun?.outputs ?? []);
  const hasOutputs = outputs.length > 0;
  const model = models.find((m) => m.modelKey === block.modelKey);
  // 不支持提示词的模型（动作模仿）不渲染输入框，避免用户以为提示词会生效
  const supportsPrompt = model?.capabilities.supportsPrompt ?? true;
  const inputs = useNodeInputs(id);
  // 缺输入按连线类型判定（与 server validateWorkflowGraph 一致），缩略图仍按已有产物
  const inputKinds = useUpstreamInputKinds(id);
  const missing = missingInputsOf(inputKinds, model);
  // 提示词也可以来自上游文本块，运行判定与服务端解析保持一致
  const prompt = useResolvedPrompt(id, block.prompt);
  const runnable = runnableOf({ supportsPrompt, prompt, inputKinds, missing });
  // 槽位在输入框下方常显；缺项补齐且没有产物时收起，出过产物则重新露出（上传/资产选择兼作替换产物入口）
  const showSlots = inputs.length === 0 || missing.length > 0 || hasOutputs;

  function patch(patchData: Partial<VideoBlockData["params"]>) {
    updateData(id, (d) =>
      d.kind === "video" ? { ...d, params: { ...d.params, ...patchData } } : d,
    );
  }

  function changeModel(modelKey: string) {
    const next = models.find((m) => m.modelKey === modelKey);
    updateData(id, (d) =>
      d.kind === "video"
        ? {
            ...d,
            modelKey,
            params: {
              size: next?.params.sizes[0] ?? d.params.size,
              ratio: next?.params.ratios[0] ?? d.params.ratio,
              count: d.params.count,
              duration: next?.params.durations?.[0] ?? d.params.duration,
              audio: next?.params.supportsAudio ? d.params.audio : false,
            },
          }
        : d,
    );
  }

  return (
    <BlockShell
      selected={Boolean(selected)}
      width={320}
      status={status}
      error={nodeRun?.status === "failed" ? nodeRun.error : null}
      title={
        <>
          <Clapperboard size={13} className="text-violet-400" />
          视频块
          {model ? <span className="text-zinc-500">· {model.tag ?? model.name}</span> : null}
        </>
      }
      paramBar={
        uploadPercent === null ? (
          <ParamBar
            kind="video"
            modelKey={block.modelKey}
            params={block.params}
            models={models}
            readOnly={readOnly}
            downloadUrls={outputs}
            onChangeModel={changeModel}
            onChangeParams={patch}
          />
        ) : undefined
      }
      showInput
    >
      {uploadPercent !== null ? (
        <OutputProgress kind="video" percent={uploadPercent} />
      ) : (
        <>
          {/* 输入区常驻：提示词 + 底部（左：已连素材缩略图，右：运行按钮） */}
          <div className={clsx("px-3", showSlots ? "pb-1" : "pb-3")}>
            <PromptField
              nodeId={id}
              ariaLabel="视频提示词"
              readOnly={readOnly}
              value={block.prompt}
              placeholder="描述你想生成的视频"
              showTextarea={supportsPrompt}
              onChange={(next) =>
                updateData(id, (d) => (d.kind === "video" ? { ...d, prompt: next } : d))
              }
              hint={missing.length > 0 && model ? missingInputHint(model, missing) : null}
              footer={
                <PromptFooter
                  inputs={inputs}
                  price={model?.price ?? 0}
                  count={block.params.count}
                  countMax={model?.params.maxCount ?? 1}
                  running={status === "running"}
                  disabled={runnable.disabled}
                  reason={runnable.reason}
                  readOnly={readOnly}
                  onChangeCount={(next) => patch({ count: next })}
                  onRun={() => runNode(id)}
                />
              }
            />
          </div>
          {showSlots ? (
            <InputSlots
              blockKind="video"
              disabled={status === "running"}
              readOnly={readOnly}
              // 「视频上传」「从资产选择」直接作为产物，「图生视频」新建参考素材节点
              onAdd={(kind, asOutput) =>
                asOutput ? replaceOutputWithFile(id, kind) : addUploadAndConnect(id, kind)
              }
              onPickAsset={(kinds, asOutput) =>
                asOutput ? replaceOutputWithAsset(id, kinds) : pickAsset(id, kinds)
              }
            />
          ) : null}
          {hasOutputs ? (
            // 产物常驻输入区下方，与提示词/素材入口同卡，不再另维护一套产物态
            <div className="space-y-1 px-3 pb-3">
              {outputs.map((url) => (
                <VideoSurface
                  key={url}
                  src={url}
                  label="生成视频"
                  className="aspect-video w-full rounded-lg"
                />
              ))}
            </div>
          ) : status === "running" || status === "failed" ? (
            <div className="px-3 pb-3">
              <div className="grid aspect-video place-items-center rounded-lg border border-dashed border-[#2f3035] text-[12px] text-zinc-600">
                {status === "running" ? "生成中…" : "生成失败"}
              </div>
            </div>
          ) : null}
        </>
      )}
    </BlockShell>
  );
}
