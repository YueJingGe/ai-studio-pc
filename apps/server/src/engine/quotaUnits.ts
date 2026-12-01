import type { ModelRegistryEntry } from "../config/modelRegistry.js";

/**
 * 免费额度的计量单位：视频按「秒」（5s 视频扣 5 秒），图片按「张」（count）。
 * 官方免费额度本身就是按秒/按张给的，扣减与退还必须共用这一套换算，否则会出现「提交扣 1、失败退 5」的错账。
 */
export function quotaUnitsOf(
  entry: Pick<ModelRegistryEntry, "type"> | undefined,
  params: { count?: number; duration?: number },
): number {
  if (entry?.type === "video") return params.duration && params.duration > 0 ? params.duration : 5;
  return params.count && params.count > 0 ? params.count : 1;
}
