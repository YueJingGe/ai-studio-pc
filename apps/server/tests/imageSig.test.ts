import { describe, expect, it } from "vitest";
import { pngHasAlpha, sniffImageMime } from "../src/providers/dashscope.js";

/** 构造只带文件头的最小 PNG（IHDR colorType 在 offset 25） */
function pngBuf(colorType: number): Buffer {
  const buf = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.write("IHDR", 12, "latin1");
  buf[25] = colorType;
  return buf;
}

describe("图片文件头识别", () => {
  it("按内容识别 png / jpeg / webp / bmp", () => {
    expect(sniffImageMime(pngBuf(2))).toBe("image/png");
    expect(sniffImageMime(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]))).toBe("image/jpeg");
    const webp = Buffer.alloc(14);
    webp.write("RIFF", 0, "latin1");
    webp.write("WEBP", 8, "latin1");
    expect(sniffImageMime(webp)).toBe("image/webp");
    expect(sniffImageMime(Buffer.from([0x42, 0x4d, 0x00, 0x00]))).toBe("image/bmp");
    expect(sniffImageMime(Buffer.from("not an image"))).toBeNull();
  });

  it("扩展名伪装（内容是文本）识别为 null", () => {
    // 常见于把网页/文本另存为 .png：不能让官方替你发现
    expect(sniffImageMime(Buffer.from("<!doctype html><html>"))).toBeNull();
  });

  it("PNG 透明通道：colorType 4/6 判为带 alpha，2 为不透明", () => {
    expect(pngHasAlpha(pngBuf(6))).toBe(true);
    expect(pngHasAlpha(pngBuf(4))).toBe(true);
    expect(pngHasAlpha(pngBuf(2))).toBe(false);
    expect(pngHasAlpha(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe(false);
  });
});
