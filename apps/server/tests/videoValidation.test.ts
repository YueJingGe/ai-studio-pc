import { describe, expect, it } from "vitest";
import type { CreateTaskInput } from "@ai-studio/contracts";
import { MODEL_REGISTRY } from "../src/config/modelRegistry.js";
import { validateTaskInput, type TaskModelRow } from "../src/modules/taskValidation.js";

/** 取注册表里的真实模型参数做校验输入，避免测试与注册表脱节 */
function modelRow(modelKey: string): TaskModelRow {
  const entry = MODEL_REGISTRY.find((m) => m.modelKey === modelKey);
  if (!entry) throw new Error(`注册表缺少模型: ${modelKey}`);
  return {
    type: entry.type,
    paramsJson: JSON.stringify(entry.params),
    capabilitiesJson: JSON.stringify(entry.capabilities),
  };
}

function input(patch: Partial<CreateTaskInput> = {}): CreateTaskInput {
  return {
    modelKey: "wan25-i2v-preview",
    prompt: "小猫在月光下奔跑",
    params: { size: "720P", ratio: "自适应", count: 1, duration: 5 },
    ...patch,
  };
}

const firstFrame = { kind: "first_frame" as const, url: "/static/uploads/first.png" };

describe("视频任务提交校验", () => {
  it("首帧模型：合法首帧 + 档位内参数通过", () => {
    expect(
      validateTaskInput(modelRow("wan25-i2v-preview"), input({ refMedia: [firstFrame] })),
    ).toBeNull();
  });

  it("首帧模型：缺首帧直接拦下", () => {
    const issue = validateTaskInput(modelRow("wan25-i2v-preview"), input());
    expect(issue?.code).toBe("MISSING_REQUIRED_INPUT");
  });

  it("首帧模型：多参考素材不被接受", () => {
    const issue = validateTaskInput(
      modelRow("wan25-i2v-preview"),
      input({ refMedia: [{ kind: "reference_image", url: "/static/uploads/a.png" }] }),
    );
    expect(issue?.code).toBe("UNSUPPORTED_MEDIA");
  });

  it("分辨率越档：wanx2.1 只支持 720P", () => {
    const issue = validateTaskInput(
      modelRow("wanx21-i2v-plus"),
      input({
        modelKey: "wanx21-i2v-plus",
        params: { size: "1080P", ratio: "自适应", count: 1, duration: 5 },
        refMedia: [firstFrame],
      }),
    );
    expect(issue?.code).toBe("PARAM_NOT_SUPPORTED");
  });

  it("时长越档：wan2.2 固定 5 秒", () => {
    const issue = validateTaskInput(
      modelRow("wan22-i2v-plus"),
      input({
        modelKey: "wan22-i2v-plus",
        params: { size: "1080P", ratio: "自适应", count: 1, duration: 10 },
        refMedia: [firstFrame],
      }),
    );
    expect(issue?.code).toBe("PARAM_NOT_SUPPORTED");
  });

  it("全能参考模型：首帧与参考素材互斥", () => {
    const issue = validateTaskInput(
      modelRow("wan30-mock"),
      input({
        modelKey: "wan30-mock",
        refMedia: [firstFrame, { kind: "reference_image", url: "/static/uploads/a.png" }],
      }),
    );
    expect(issue?.code).toBe("INVALID_MEDIA_COMBINATION");
  });

  it("素材数量上限：参考图最多 10 张", () => {
    const issue = validateTaskInput(
      modelRow("wan30-mock"),
      input({
        modelKey: "wan30-mock",
        refMedia: Array.from({ length: 11 }, () => ({
          kind: "reference_image" as const,
          url: "/static/uploads/a.png",
        })),
      }),
    );
    expect(issue?.code).toBe("INVALID_MEDIA_COMBINATION");
  });

  it("图片模型不接受视频参考素材", () => {
    const issue = validateTaskInput(
      modelRow("qwen-image-2.1-pro"),
      input({
        modelKey: "qwen-image-2.1-pro",
        params: { size: "1K", ratio: "原始", count: 1 },
        refMedia: [firstFrame],
      }),
    );
    expect(issue?.code).toBe("UNSUPPORTED_MEDIA");
  });

  it("素材地址非法：拒绝任意外部协议", () => {
    const issue = validateTaskInput(
      modelRow("wan25-i2v-preview"),
      input({ refMedia: [{ kind: "first_frame", url: "javascript:alert(1)" }] }),
    );
    expect(issue?.code).toBe("INVALID_MEDIA_URL");
  });

  it("本地参考视频：mock 通道允许（占位生成），真实通道拦下并引导用 URL", () => {
    const payload = input({
      modelKey: "wan30-mock",
      refMedia: [{ kind: "reference_video", url: "/static/uploads/a.mp4" }],
    });
    expect(validateTaskInput(modelRow("wan30-mock"), payload)).toBeNull();
    const issue = validateTaskInput(modelRow("wan30-mock"), payload, {
      requirePublicMediaUrls: true,
    });
    expect(issue?.code).toBe("UNSUPPORTED_MEDIA");
    expect(issue?.message).toContain("公网 URL");
  });

  it("公网 URL 参考视频：真实通道通过素材校验", () => {
    const issue = validateTaskInput(
      modelRow("wan30-mock"),
      input({
        modelKey: "wan30-mock",
        refMedia: [{ kind: "reference_video", url: "https://cdn.example.com/a.mp4" }],
      }),
      { requirePublicMediaUrls: true },
    );
    expect(issue).toBeNull();
  });
});
