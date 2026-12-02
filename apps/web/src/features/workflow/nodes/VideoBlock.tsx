import type { NodeProps } from "@xyflow/react";
import { Clapperboard } from "lucide-react";
import clsx from "clsx";
import type { VideoBlockData } from "@ai-studio/contracts";
import { useWorkflowStore, type BlockNode } from "../store/workflowStore";
import { useWorkflowActions } from "../context";
import { BlockActions } from "./BlockActions";
import { BlockShell } from "./BlockShell";
import { InputSlots } from "./InputSlots";
import {
  missingInputHint,
  missingInputsOf,
  runnableOf,
  useNodeInputs,
  useResolvedPrompt,
} from "./useNodeInputs";
import { ParamBar } from "./ParamBar";
import { PromptField } from "./PromptField";
import { PromptFooter } from "./PromptFooter";
import { VideoSurface } from "./VideoControls";
import { useNodeRun } from "./useNodeRun";

/** 视频块：提示词 + 模型参数 + 视频产物（hover 自定义播放控件） */
export function VideoBlock({ id, data, selected }: NodeProps<BlockNode>) {
  const block = data as VideoBlockData;
  const models = useWorkflowStore((s) => s.models);
  const updateData = useWorkflowStore((s) => s.updateData);
  const { runNode, addUploadAndConnect, focusPrompt } = useWorkflowActions();
  const nodeRun = useNodeRun(id);
  const status = nodeRun?.status ?? null;
  const outputs = nodeRun?.outputs ?? [];
  const model = models.find((m) => m.modelKey === block.modelKey);
  // 不支持提示词的模型（动作模仿）不渲染输入框，避免用户以为提示词会生效
  const supportsPrompt = model?.capabilities.supportsPrompt ?? true;
  const inputs = useNodeInputs(id);
  const missing = missingInputsOf(inputs, model);
  // 提示词也可以来自上游文本块，运行判定与服务端解析保持一致
  const prompt = useResolvedPrompt(id, block.prompt);
  const runnable = runnableOf({ supportsPrompt, prompt, inputs, missing });
  // 槽位在输入框下方常显；接了素材或出过产物就不再占地方
  const showSlots = outputs.length === 0 && (inputs.length === 0 || missing.length > 0);
  const showOutput = outputs.length > 0 || status === "running" || status === "failed";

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
        <ParamBar
          kind="video"
          modelKey={block.modelKey}
          params={block.params}
          models={models}
          downloadUrl={outputs[0] ?? null}
          onChangeModel={changeModel}
          onChangeParams={patch}
        />
      }
      actions={
        // 只有产出过内容才给「替换 / 下载」胶囊；无产物时 hover 出的是输入槽
        outputs.length > 0 ? (
          <BlockActions downloadUrl={outputs[0]} onReplace={() => focusPrompt(id)} />
        ) : undefined
      }
      showInput
    >
      {/* 输入框：提示词 + 底部（左：已连素材缩略图，右：运行按钮）；
          下面没有槽位/产物时留出底部呼吸区，避免内容贴着卡片边缘 */}
      <div className={clsx("px-3", showSlots || showOutput ? "pb-1" : "pb-3")}>
        <PromptField
          nodeId={id}
          ariaLabel="视频提示词"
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
              running={status === "running"}
              disabled={runnable.disabled}
              reason={runnable.reason}
              onRun={() => runNode(id)}
            />
          }
        />
      </div>
      {showSlots ? (
        <InputSlots
          blockKind="video"
          disabled={status === "running"}
          onAdd={(kind) => addUploadAndConnect(id, kind)}
        />
      ) : null}
      {showOutput ? (
        <div className="px-3 pb-3">
          {outputs.length > 0 ? (
            <div className="space-y-1">
              {outputs.map((url) => (
                <VideoSurface
                  key={url}
                  src={url}
                  label="生成视频"
                  className="aspect-video w-full rounded-lg"
                />
              ))}
            </div>
          ) : (
            <div className="grid aspect-video place-items-center rounded-lg border border-dashed border-[#2f3035] text-[12px] text-zinc-600">
              {status === "running" ? "生成中…" : "生成失败"}
            </div>
          )}
        </div>
      ) : null}
    </BlockShell>
  );
}
