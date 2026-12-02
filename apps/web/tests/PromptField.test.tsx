import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { PromptField } from "../src/features/workflow/nodes/PromptField";

const base = {
  nodeId: "node-1",
  ariaLabel: "图片提示词",
  placeholder: "描述你想生成的图片内容",
};

it("输入即回调，DOM 以用户输入为准（不靠受控回写，避免打断输入法）", () => {
  const onChange = vi.fn();
  render(<PromptField {...base} value="" onChange={onChange} />);
  const textarea = screen.getByRole("textbox") as HTMLTextAreaElement;

  fireEvent.change(textarea, { target: { value: "一只橘猫" } });
  expect(onChange).toHaveBeenCalledWith("一只橘猫");
  expect(textarea.value).toBe("一只橘猫");

  // 父级拿到的还是旧值也不算冲突：输入期间 React 不回写 DOM
  fireEvent.change(textarea, { target: { value: "一只橘猫在窗台上" } });
  expect(onChange).toHaveBeenLastCalledWith("一只橘猫在窗台上");
  expect(textarea.value).toBe("一只橘猫在窗台上");
});

it("外部值变化（模板落图 / 历史回放）才回写到输入域", () => {
  const { rerender } = render(<PromptField {...base} value="初始值" onChange={() => undefined} />);
  const textarea = screen.getByRole("textbox") as HTMLTextAreaElement;
  expect(textarea.value).toBe("初始值");

  rerender(<PromptField {...base} value="模板提示词" onChange={() => undefined} />);
  expect(textarea.value).toBe("模板提示词");
});

it("提示文案与底部行按插槽渲染：动作模仿这类模型不显示文本域", () => {
  render(
    <PromptField
      {...base}
      value=""
      onChange={() => undefined}
      showTextarea={false}
      hint="动作模仿不支持提示词输入，请连接「模仿视频」和「图片」运行"
      footer={<button type="button">运行</button>}
    />,
  );
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(
    screen.getByText("动作模仿不支持提示词输入，请连接「模仿视频」和「图片」运行"),
  ).toBeTruthy();
  expect(screen.getByRole("button", { name: "运行" })).toBeTruthy();
});
