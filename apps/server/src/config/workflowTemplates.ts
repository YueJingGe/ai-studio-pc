import type { WorkflowTemplate } from "@ai-studio/contracts";

/**
 * 推荐工作流模板：空状态底部卡片一键落图。
 * 节点坐标按画布默认视口摆放（左上原点），前端载入后 fitView 居中。
 */
export const WORKFLOW_TEMPLATES: WorkflowTemplate[] = [
  {
    key: "sing-dance",
    name: "全民唱跳模板",
    desc: "上传模仿视频与人物图片，一键生成同款动作视频",
    cover: "/static/mock/mock-1.svg",
    graph: {
      nodes: [
        {
          id: "sing-dance-motion",
          position: { x: 0, y: 0 },
          data: {
            kind: "upload",
            mediaKind: "video",
            url: "/static/mock/mock-video-1.mp4",
            label: "模仿视频",
          },
        },
        {
          id: "sing-dance-portrait",
          position: { x: 0, y: 360 },
          data: {
            kind: "upload",
            mediaKind: "image",
            url: "/static/mock/mock-2.svg",
            label: "人物图片",
          },
        },
        {
          id: "sing-dance-output",
          position: { x: 460, y: 96 },
          data: {
            kind: "video",
            prompt: "",
            modelKey: "pixverse-motion-mimic",
            params: { size: "720P", ratio: "自适应", count: 1, duration: 5, audio: false },
          },
        },
      ],
      edges: [
        { id: "sing-dance-e1", source: "sing-dance-motion", target: "sing-dance-output" },
        { id: "sing-dance-e2", source: "sing-dance-portrait", target: "sing-dance-output" },
      ],
    },
  },
  {
    key: "multi-image-video",
    name: "多图生视频模板",
    desc: "两张参考图 + 提示词，合成一段人物互动视频",
    cover: "/static/mock/mock-3.svg",
    graph: {
      nodes: [
        {
          id: "multi-image-a",
          position: { x: 0, y: 0 },
          data: {
            kind: "upload",
            mediaKind: "image",
            url: "/static/mock/mock-2.svg",
            label: "参考图 1",
          },
        },
        {
          id: "multi-image-b",
          position: { x: 0, y: 340 },
          data: {
            kind: "upload",
            mediaKind: "image",
            url: "/static/mock/mock-3.svg",
            label: "参考图 2",
          },
        },
        {
          id: "multi-image-output",
          position: { x: 460, y: 96 },
          data: {
            kind: "video",
            prompt: "让画面中的两位人物自然互动，镜头缓慢推进",
            modelKey: "wan30-mock",
            params: { size: "720P", ratio: "自适应", count: 1, duration: 5, audio: true },
          },
        },
      ],
      edges: [
        { id: "multi-image-e1", source: "multi-image-a", target: "multi-image-output" },
        { id: "multi-image-e2", source: "multi-image-b", target: "multi-image-output" },
      ],
    },
  },
];

export function findTemplate(key: string): WorkflowTemplate | undefined {
  return WORKFLOW_TEMPLATES.find((t) => t.key === key);
}
