import { describe, expect, it } from "vitest";
import {
  assertPublicMediaUrl,
  friendlyDashScopeError,
  isPublicMediaUrl,
} from "../src/providers/dashscopeErrors.js";

describe("百炼错误友好化", () => {
  it("未开通/无权限：点明模型名并引导开通", () => {
    const msg = friendlyDashScopeError("submit", {
      status: 403,
      code: "AccessDenied",
      message: "You are not authorized to access this model",
      modelName: "Wan 3.0 Video",
    });
    expect(msg).toContain("无权调用「Wan 3.0 Video」");
    expect(msg).toContain("开通");
    expect(msg).toContain("原始信息");
  });

  it("API Key 无效：指向服务端配置", () => {
    const msg = friendlyDashScopeError("submit", { status: 401, code: "InvalidApiKey" });
    expect(msg).toContain("API Key 无效");
    expect(msg).toContain("DASHSCOPE_API_KEY");
  });

  it("限流：给出稍后重试提示", () => {
    const msg = friendlyDashScopeError("poll", { status: 429, code: "Throttling.RateQuota" });
    expect(msg).toContain("过于频繁");
  });

  it("内容审核不通过", () => {
    const msg = friendlyDashScopeError("submit", {
      code: "DataInspectionFailed",
      message: "Input data may contain inappropriate content",
    });
    expect(msg).toContain("内容安全审核");
  });

  it("欠费/额度耗尽", () => {
    const msg = friendlyDashScopeError("submit", {
      code: "Arrearage",
      message: "Access denied, please make sure your account is in good standing",
    });
    expect(msg).toContain("欠费或免费额度已用完");
  });

  it("图片无法被算法侧识别：引导换图或用 URL", () => {
    const msg = friendlyDashScopeError("poll", {
      code: "InternalError.Algo",
      message: "cannot identify image file <_io.BytesIO object at 0x7f7cd30766e80>",
    });
    expect(msg).toContain("首帧/参考图无法被生成服务识别");
    expect(msg).toContain("输入 URL");
  });

  it("官方下载图片失败：提示防盗链并引导本地上传", () => {
    const msg = friendlyDashScopeError("poll", {
      code: "InvalidParameter",
      message: "download image failed",
    });
    expect(msg).toContain("拒绝了百炼服务器的访问");
    expect(msg).toContain("下载到本地");
  });

  it("参数不合法", () => {
    const msg = friendlyDashScopeError("submit", {
      status: 400,
      code: "InvalidParameter",
      message: "resolution invalid",
    });
    expect(msg).toContain("不接受当前参数");
  });

  it("素材地址不可访问", () => {
    const msg = friendlyDashScopeError("submit", {
      code: "InvalidURL",
      message: "url is not reachable",
    });
    expect(msg).toContain("素材地址无效或无法访问");
  });

  it("下载 403 不误判为未开通，而是链接过期", () => {
    const msg = friendlyDashScopeError("download", { status: 403 });
    expect(msg).toContain("产物下载失败（HTTP 403）");
    expect(msg).toContain("重新生成");
    expect(msg).not.toContain("无权调用");
  });

  it("5xx 与未知错误兜底", () => {
    expect(friendlyDashScopeError("submit", { status: 503 })).toContain("百炼服务暂时不可用");
    expect(friendlyDashScopeError("poll", {})).toContain("生成任务失败");
    expect(friendlyDashScopeError("submit", {})).toContain("调用百炼失败");
  });
});

describe("参考素材 URL 规则", () => {
  it("只认 http(s) 直链", () => {
    expect(isPublicMediaUrl("https://cdn.example.com/a.mp4")).toBe(true);
    expect(isPublicMediaUrl("http://cdn.example.com/a.mp3")).toBe(true);
    expect(isPublicMediaUrl("/static/uploads/a.mp4")).toBe(false);
    expect(isPublicMediaUrl("oss://bucket/a.mp4")).toBe(false);
  });

  it("本地文件抛中文提示并引导输入 URL", () => {
    expect(() => assertPublicMediaUrl("reference_video", "/static/uploads/a.mp4")).toThrow(
      /参考视频需公网 URL/,
    );
    expect(() => assertPublicMediaUrl("reference_audio", "data:audio/mpeg;base64,AAA")).toThrow(
      /参考音频需公网 URL/,
    );
    expect(() =>
      assertPublicMediaUrl("reference_video", "https://cdn.example.com/a.mp4"),
    ).not.toThrow();
  });
});
