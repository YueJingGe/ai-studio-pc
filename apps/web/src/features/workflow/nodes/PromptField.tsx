import { useEffect, useRef, type ReactNode } from "react";
import clsx from "clsx";

export interface PromptFieldProps {
  nodeId: string;
  ariaLabel: string;
  value: string;
  placeholder: string;
  onChange: (next: string) => void;
  /** 缺输入等提示，渲染在文本域下方 */
  hint?: string | null;
  /** 输入框底部行（左：已连素材缩略图；右：运行按钮） */
  footer?: ReactNode;
  /** 文本域内容区最小高度，默认 88px */
  minHeightClassName?: string;
  /** 文本域的字号/行高（文本块用更大的 15px） */
  textareaClassName?: string;
  /** 生成块需要带描边的输入容器；文本块直接铺在卡片上 */
  boxed?: boolean;
  /** 已发布只读：文本可选中复制，但不能修改 */
  readOnly?: boolean;
  /** 不支持提示词的模型（如动作模仿）只保留提示文案与底部行 */
  showTextarea?: boolean;
}

/**
 * 提示词输入域：图片块 / 视频块 / 文本块共用。
 *
 * 输入域在 DOM 上是「非受控」的：React 只在外部值（模板落图、切模型等）变化时回写，
 * 用户输入期间以 DOM 为准。原因是画布节点会订阅 zustand，输入时会在事件里同步重渲染；
 * 受控 textarea 一旦在中文输入法组合进程中被回写 value，组合就会被中断，
 * 表现为「拼音字母直接上屏、汉字打不进去」。
 */
export function PromptField({
  nodeId,
  ariaLabel,
  value,
  placeholder,
  onChange,
  hint,
  footer,
  minHeightClassName = "min-h-[88px]",
  textareaClassName,
  boxed = true,
  readOnly = false,
  showTextarea = true,
}: PromptFieldProps) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const composingRef = useRef(false);

  // 外部值变化（模板/历史回放/联动清空）才回写 DOM；输入法组合期间不回写
  useEffect(() => {
    const el = ref.current;
    if (!el || composingRef.current) return;
    if (el.value !== value) el.value = value;
  }, [value]);

  const content = (
    <>
      {showTextarea ? (
        <textarea
          ref={ref}
          data-node-prompt={nodeId}
          aria-label={ariaLabel}
          aria-readonly={readOnly || undefined}
          readOnly={readOnly}
          defaultValue={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.currentTarget.value)}
          onCompositionStart={() => {
            composingRef.current = true;
          }}
          onCompositionEnd={(e) => {
            composingRef.current = false;
            onChange(e.currentTarget.value);
          }}
          className={clsx(
            "nodrag nowheel w-full resize-none bg-transparent px-3 pt-2.5 pb-1 text-[13px] leading-5 text-zinc-100 outline-none placeholder:text-zinc-600",
            readOnly && "cursor-default text-zinc-300 focus:outline-none",
            minHeightClassName,
            textareaClassName,
          )}
        />
      ) : null}
      {hint ? (
        <p
          className={clsx(
            "px-3 pb-1 text-[12px] leading-4 text-zinc-500",
            !showTextarea && "pt-2.5",
          )}
        >
          {hint}
        </p>
      ) : null}
      {footer}
    </>
  );

  if (!boxed) return content;
  // 独立的底色：比卡片 #1b1b1d 亮一档，和下方素材入口的底色区分开
  return (
    <div data-prompt-box={nodeId} className="rounded-xl border border-[#34353b] bg-[#242428]">
      {content}
    </div>
  );
}
