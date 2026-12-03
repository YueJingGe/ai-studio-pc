import type { NodeProps } from "@xyflow/react";
import { Type } from "lucide-react";
import type { TextBlockData } from "@ai-studio/contracts";
import { useWorkflowReadOnly, useWorkflowStore, type BlockNode } from "../store/workflowStore";
import { BlockShell } from "./BlockShell";
import { PromptField } from "./PromptField";

/** 文本块：纯提示词源节点，只有输出连接点 */
export function TextBlock({ id, data, selected }: NodeProps<BlockNode>) {
  const block = data as TextBlockData;
  const updateData = useWorkflowStore((s) => s.updateData);
  // 已发布只读：文本可选中复制，但不能修改
  const readOnly = useWorkflowReadOnly();
  return (
    <BlockShell
      selected={Boolean(selected)}
      width={280}
      accent="#67e8f9"
      title={
        <>
          <Type size={13} className="text-cyan-400" />
          文本块
        </>
      }
    >
      <PromptField
        nodeId={id}
        ariaLabel="文本内容"
        readOnly={readOnly}
        value={block.text}
        placeholder="输入文本，连接到生成块作为提示词"
        onChange={(next) => updateData(id, (d) => (d.kind === "text" ? { ...d, text: next } : d))}
        boxed={false}
        minHeightClassName="min-h-[132px]"
        textareaClassName="px-3.5 pt-2 text-[15px] leading-7"
      />
      <div className="border-t border-[#2a2b2f] px-3 py-1.5 text-[11px] text-zinc-500">
        {block.text.length} / 20000
      </div>
    </BlockShell>
  );
}
