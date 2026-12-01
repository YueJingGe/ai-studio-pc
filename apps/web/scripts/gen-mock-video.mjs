/**
 * 生成 mock 视频占位素材（离线、无额外依赖）：本机 Chromium canvas + MediaRecorder 录 3 秒。
 * 用法：node scripts/gen-mock-video.mjs
 * 输出：apps/server/assets/mock/mock-video-{1,2,3}.{mp4|webm}
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const OUT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../server/assets/mock",
);

const SPECS = [
  { name: "mock-video-1", w: 720, h: 1280, hue: 258 },
  { name: "mock-video-2", w: 1280, h: 720, hue: 196 },
  { name: "mock-video-3", w: 720, h: 720, hue: 318 },
];

const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent("<canvas id='c'></canvas>");

const mime = await page.evaluate(() =>
  ["video/mp4;codecs=avc1.42E01E", "video/mp4", "video/webm;codecs=vp9", "video/webm"].find((m) =>
    MediaRecorder.isTypeSupported(m),
  ),
);
if (!mime) throw new Error("当前 Chromium 不支持 MediaRecorder 录制视频");
const ext = mime.startsWith("video/mp4") ? "mp4" : "webm";
console.log("[mock-video] mime:", mime, "ext:", ext);

for (const spec of SPECS) {
  const b64 = await page.evaluate(
    async ({ w, h, hue, mime }) => {
      const canvas = document.getElementById("c");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      const stream = canvas.captureStream(24);
      const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 900_000 });
      const chunks = [];
      rec.ondataavailable = (e) => chunks.push(e.data);
      const stopped = new Promise((r) => (rec.onstop = r));
      rec.start();
      const t0 = performance.now();
      await new Promise((resolve) => {
        const frame = () => {
          const t = (performance.now() - t0) / 1000;
          const g = ctx.createLinearGradient(0, 0, w, h);
          g.addColorStop(0, `hsl(${hue + t * 40} 55% 18%)`);
          g.addColorStop(1, `hsl(${hue + 70 + t * 40} 70% 44%)`);
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, w, h);
          for (let i = 0; i < 6; i += 1) {
            const x = w / 2 + Math.cos(t * 1.4 + i * 1.05) * w * 0.3;
            const y = h / 2 + Math.sin(t * 1.1 + i * 1.7) * h * 0.24;
            ctx.beginPath();
            ctx.arc(x, y, Math.min(w, h) * 0.085, 0, Math.PI * 2);
            ctx.fillStyle = `hsla(${hue + i * 32 + t * 24} 85% 68% / 0.5)`;
            ctx.fill();
          }
          ctx.fillStyle = "rgba(255,255,255,0.92)";
          ctx.textAlign = "center";
          ctx.font = `600 ${Math.round(Math.min(w, h) * 0.06)}px -apple-system, "PingFang SC", sans-serif`;
          ctx.fillText("MOCK VIDEO", w / 2, h * 0.5);
          ctx.font = `400 ${Math.round(Math.min(w, h) * 0.032)}px -apple-system, "PingFang SC", sans-serif`;
          ctx.fillText(`${w} × ${h} · ${t.toFixed(1)}s`, w / 2, h * 0.56);
          if (t < 3) requestAnimationFrame(frame);
          else resolve(undefined);
        };
        frame();
      });
      rec.stop();
      await stopped;
      const blob = new Blob(chunks, { type: mime });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let bin = "";
      for (const b of bytes) bin += String.fromCharCode(b);
      return btoa(bin);
    },
    { ...spec, mime },
  );
  const file = path.join(OUT_DIR, `${spec.name}.${ext}`);
  fs.writeFileSync(file, Buffer.from(b64, "base64"));
  console.log(
    "[mock-video]",
    path.basename(file),
    `${Math.round(fs.statSync(file).size / 1024)}KB`,
  );
}

await browser.close();
