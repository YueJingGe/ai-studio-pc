import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { ModelInfo, WorkflowRunView } from "@ai-studio/contracts";
import { CountStepper } from "../src/features/workflow/nodes/CountStepper";
import { ImageOutputs, imageSlotsOf } from "../src/features/workflow/nodes/ImageOutputs";
import { PromptFooter } from "../src/features/workflow/nodes/PromptFooter";
import { TaskPanel, taskItemsOf } from "../src/features/workflow/topbar/TaskPanel";
import type { BlockNode } from "../src/features/workflow/store/workflowStore";
import { useWorkflowStore } from "../src/features/workflow/store/workflowStore";

const IMAGE_MODEL: ModelInfo = {
  modelKey: "qwen-image-2.1-pro",
  name: "Qwen-Image 2.1 Pro",
  type: "image",
  desc: "",
  price: 2,
  capabilities: { supportsPrompt: true, requiresInputs: [] },
  params: { sizes: ["1K", "2K"], ratios: ["1:1"], maxCount: 4 },
};

const VIDEO_MODEL: ModelInfo = {
  ...IMAGE_MODEL,
  modelKey: "wan30-mock",
  name: "Wan 3.0 Mock",
  type: "video",
  price: 0,
  params: {
    sizes: ["720P"],
    ratios: ["自适应"],
    maxCount: 1,
    durations: [5],
    supportsAudio: false,
  },
};

function task(
  taskId: string,
  status: "pending" | "running" | "succeeded" | "failed",
  outputs: string[] = [],
  at = 0,
) {
  return { taskId, status, outputs, error: null, createdAt: at, updatedAt: at + 5 };
}

function imageBlock(id: string, modelKey = IMAGE_MODEL.modelKey): BlockNode {
  return {
    id,
    type: "image",
    position: { x: 0, y: 0 },
    data: {
      kind: "image",
      prompt: `提示词-${id}`,
      modelKey,
      params: { size: "1K", ratio: "1:1", count: 2 },
    },
  };
}

it("数量步进器：上限为 1 时两边都禁用，点击递增递减并夹在 1..max", () => {
  const onChange = vi.fn();
  const { rerender } = render(<CountStepper value={1} max={1} onChange={onChange} />);
  // 视频模型上限为 1：步进器仍然展示，保证与图片块同构的布局
  expect(screen.getByRole("group", { name: "生成数量" }).textContent).toBe("1");
  expect(screen.getByRole("button", { name: "减少生成数量" }).hasAttribute("disabled")).toBe(true);
  expect(screen.getByRole("button", { name: "增加生成数量" }).hasAttribute("disabled")).toBe(true);

  rerender(<CountStepper value={1} max={4} onChange={onChange} />);
  // 已达下限，减号禁用
  expect(screen.getByRole("button", { name: "减少生成数量" }).hasAttribute("disabled")).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "增加生成数量" }));
  expect(onChange).toHaveBeenLastCalledWith(2);

  rerender(<CountStepper value={4} max={4} onChange={onChange} />);
  expect(screen.getByRole("button", { name: "增加生成数量" }).hasAttribute("disabled")).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "减少生成数量" }));
  expect(onChange).toHaveBeenLastCalledWith(3);
});

it("数量步进器：运行中禁用两个按钮", () => {
  render(<CountStepper value={2} max={4} disabled onChange={() => undefined} />);
  expect(screen.getByRole("button", { name: "减少生成数量" }).hasAttribute("disabled")).toBe(true);
  expect(screen.getByRole("button", { name: "增加生成数量" }).hasAttribute("disabled")).toBe(true);
});

it("底部行：价格、数量步进器、发送按钮三段分离", () => {
  const { rerender } = render(
    <PromptFooter
      inputs={[]}
      price={5}
      count={2}
      countMax={4}
      onChangeCount={() => undefined}
      onRun={() => undefined}
    />,
  );
  // 价格随数量递增：单价 5 × 2 张 = 10
  expect(screen.getByTitle("单价 5 / 次 × 2 = 10").textContent).toContain("10");
  expect(screen.getByRole("group", { name: "生成数量" }).textContent).toBe("2");
  const run = screen.getByRole("button", { name: "运行" });
  expect(run.textContent).toBe("↑");

  rerender(
    <PromptFooter
      inputs={[]}
      price={5}
      count={3}
      countMax={4}
      onChangeCount={() => undefined}
      onRun={() => undefined}
    />,
  );
  expect(screen.getByTitle("单价 5 / 次 × 3 = 15").textContent).toContain("15");

  // 免费模型不显示价格占位；运行中按钮换成 spinner
  rerender(
    <PromptFooter
      inputs={[]}
      price={0}
      count={1}
      countMax={1}
      running
      onChangeCount={() => undefined}
      onRun={() => undefined}
    />,
  );
  expect(screen.queryByTitle(/单价/)).toBeNull();
  expect(screen.getByRole("button", { name: "运行中" }).hasAttribute("disabled")).toBe(true);
});

it("图片槽位：手工产物/逐任务/旧产物/运行占位四种来源", () => {
  // 手工产物一律视为已完成
  expect(
    imageSlotsOf({
      outputs: ["/a.png"],
      tasks: [task("t1", "succeeded", ["/x.png"])],
      count: 2,
      status: "succeeded",
      manual: true,
    }),
  ).toEqual([{ key: "/a.png", status: "succeeded", url: "/a.png", error: null }]);

  // 逐任务优先：一张完成、一张还在跑
  const slots = imageSlotsOf({
    outputs: [],
    tasks: [task("t1", "succeeded", ["/1.png"], 1), task("t2", "running", [], 2)],
    count: 2,
    status: "running",
    manual: false,
  });
  expect(slots.map((s) => [s.key, s.status, s.url])).toEqual([
    ["t1", "succeeded", "/1.png"],
    ["t2", "running", null],
  ]);

  // 旧运行记录没有任务状态：回退到聚合产物
  expect(
    imageSlotsOf({
      outputs: ["/a.png", "/b.png"],
      tasks: [],
      count: 2,
      status: "succeeded",
      manual: false,
    }).length,
  ).toBe(2);

  // 刚开始运行、任务尚未回传：按数量铺占位
  expect(
    imageSlotsOf({ outputs: [], tasks: [], count: 3, status: "running", manual: false }).map(
      (s) => s.status,
    ),
  ).toEqual(["running", "running", "running"]);

  // 未运行且无产物：不渲染任何槽位
  expect(imageSlotsOf({ outputs: [], tasks: [], count: 2, status: null, manual: false })).toEqual(
    [],
  );
});

it("多图产物：主图 + 缩略图翻页，出图后主图自动切到已完成的一张", () => {
  const { rerender } = render(
    <ImageOutputs
      status="running"
      count={2}
      outputs={[]}
      tasks={[task("t1", "running"), task("t2", "running")]}
      manual={false}
    />,
  );
  expect(screen.getByLabelText("生成中：第 1 张")).toBeTruthy();
  expect(screen.getByRole("group", { name: "生成结果列表" })).toBeTruthy();

  // 第二张先完成：主图自动切到它
  rerender(
    <ImageOutputs
      status="running"
      count={2}
      outputs={[]}
      tasks={[task("t1", "running"), task("t2", "succeeded", ["/2.png"])]}
      manual={false}
    />,
  );
  expect(screen.getByAltText("生成结果 2")).toBeTruthy();

  // 点上一张回到仍在生成的槽位；缩略图按钮带状态文案
  fireEvent.click(screen.getByRole("button", { name: "上一张结果" }));
  expect(screen.getByLabelText("生成中：第 1 张")).toBeTruthy();
  expect(
    screen.getByRole("button", { name: "第 1 张（生成中）" }).getAttribute("aria-pressed"),
  ).toBe("true");
});

it("单张产物保持 alt=生成结果，方便既有断言与交互", () => {
  render(
    <ImageOutputs
      status="succeeded"
      count={1}
      outputs={["/only.png"]}
      tasks={[task("t1", "succeeded", ["/only.png"])]}
      manual={false}
    />,
  );
  expect(screen.getByAltText("生成结果")).toBeTruthy();
  expect(screen.queryByRole("group", { name: "生成结果列表" })).toBeNull();
});

it("失败且没有产物时显示失败占位", () => {
  render(<ImageOutputs status="failed" count={2} outputs={[]} tasks={[]} manual={false} />);
  expect(screen.getByText("生成失败")).toBeTruthy();
});

it("任务列表聚合：多图拆成多行，按创建时间排序并带真实状态", () => {
  const videoBlockNode: BlockNode = {
    id: "vid-1",
    type: "video",
    position: { x: 0, y: 0 },
    data: {
      kind: "video",
      prompt: "视频提示词",
      modelKey: VIDEO_MODEL.modelKey,
      params: { size: "720P", ratio: "自适应", count: 1, duration: 5, audio: false },
    },
  };
  const blocks: BlockNode[] = [imageBlock("img-1"), videoBlockNode];
  const run: WorkflowRunView = {
    id: "run-1",
    workflowId: "wf-1",
    provider: "mock",
    status: "running",
    error: null,
    createdAt: 0,
    updatedAt: 20,
    nodes: [
      {
        nodeId: "img-1",
        status: "running",
        taskId: "t2",
        outputs: ["/2.png"],
        tasks: [task("t2", "succeeded", ["/2.png"], 20), task("t1", "running", [], 10)],
        error: null,
        updatedAt: 20,
      },
      {
        nodeId: "vid-1",
        status: "succeeded",
        taskId: "t3",
        outputs: ["/3.mp4"],
        tasks: [task("t3", "succeeded", ["/3.mp4"], 30)],
        error: null,
        updatedAt: 40,
      },
    ],
  };

  const items = taskItemsOf(run, blocks, [IMAGE_MODEL, VIDEO_MODEL]);
  expect(items.map((item) => [item.taskId, item.kind, item.prompt])).toEqual([
    ["t1", "image", "提示词-img-1"],
    ["t2", "image", "提示词-img-1"],
    ["t3", "video", "视频提示词"],
  ]);
  expect(items[2]?.modelName).toBe("Wan 3.0 Mock");

  // 旧运行记录没有逐任务状态：用节点状态与 taskId 回退成一行
  const legacy = taskItemsOf(
    {
      ...run,
      nodes: [
        {
          nodeId: "img-1",
          status: "succeeded",
          taskId: "old",
          outputs: ["/old.png"],
          tasks: [],
          error: null,
          updatedAt: 7,
        },
      ],
    },
    blocks,
    [IMAGE_MODEL, VIDEO_MODEL],
  );
  expect(legacy.map((item) => [item.taskId, item.status])).toEqual([["old", "succeeded"]]);
});

it("任务面板展示进行中数量与行状态；无任务时不渲染", () => {
  useWorkflowStore.setState({
    nodes: [imageBlock("img-1")],
    models: [IMAGE_MODEL, VIDEO_MODEL],
    run: null,
  });
  const { container, rerender } = render(<TaskPanel run={null} />);
  expect(container.innerHTML).toBe("");

  const run: WorkflowRunView = {
    id: "run-1",
    workflowId: "wf-1",
    provider: "mock",
    status: "running",
    error: null,
    createdAt: 0,
    updatedAt: 20,
    nodes: [
      {
        nodeId: "img-1",
        status: "running",
        taskId: "t1",
        outputs: [],
        tasks: [task("t1", "running", [], 0), task("t2", "pending", [], 0)],
        error: null,
        updatedAt: 20,
      },
    ],
  };
  rerender(<TaskPanel run={run} />);
  expect(screen.getByRole("complementary", { name: "任务列表" })).toBeTruthy();
  expect(screen.getByText("2 个任务进行中")).toBeTruthy();
  expect(screen.getByText("排队中")).toBeTruthy();
  expect(screen.getAllByText("生成中").length).toBeGreaterThan(0);

  // 全部终态后标题变回「任务列表」
  rerender(
    <TaskPanel
      run={{
        ...run,
        nodes: [
          {
            nodeId: "img-1",
            status: "succeeded",
            taskId: "t1",
            outputs: ["/1.png"],
            tasks: [task("t1", "succeeded", ["/1.png"], 0)],
            error: null,
            updatedAt: 20,
          },
        ],
      }}
    />,
  );
  expect(screen.getByText("任务列表")).toBeTruthy();
  expect(screen.queryByText(/个任务进行中/)).toBeNull();
});
