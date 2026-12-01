import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";

/** 参考内容：图片（文生图/首帧）、视频与音频（万相参考素材）；svg 等矢量格式模型不接受，直接拒 */
const ALLOWED_EXT = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".bmp",
  ".mp4",
  ".mov",
  ".mp3",
  ".wav",
]);

export function uploadsRoute(app: FastifyInstance, storageDir: string): void {
  app.post("/api/uploads", async (request, reply) => {
    const file = await request.file();
    if (!file) {
      return reply
        .status(400)
        .send({ code: "NO_FILE", message: "未收到上传文件", requestId: request.id });
    }
    const ext = path.extname(file.filename || "").toLowerCase();
    if (!ALLOWED_EXT.has(ext)) {
      return reply.status(400).send({
        code: "BAD_FILE_TYPE",
        message: `不支持的文件类型 ${ext || "(无扩展名)"}：图片支持 png/jpg/webp/bmp，视频支持 mp4/mov，音频支持 mp3/wav`,
        requestId: request.id,
      });
    }
    const buf = await file.toBuffer();
    const name = `${randomUUID()}${ext}`;
    const dir = path.join(storageDir, "uploads");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, name), buf);
    return { url: `/static/uploads/${name}` };
  });
}
