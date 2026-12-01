import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { eq } from "drizzle-orm";
import { MODEL_REGISTRY } from "../config/modelRegistry.js";
import { loadEnv } from "../env.js";
import { createDb, type Db } from "./client.js";
import { models, quotas } from "./schema.js";

/** 幂等灌库：模型 + 配额初始行；server 启动与独立 seed 脚本共用 */
export function seedDatabase(db: Db): void {
  for (const m of MODEL_REGISTRY) {
    const values = {
      modelKey: m.modelKey,
      name: m.name,
      type: m.type,
      desc: m.desc,
      tag: m.tag ?? null,
      price: m.price,
      capabilitiesJson: JSON.stringify(m.capabilities),
      paramsJson: JSON.stringify(m.params),
    };
    const existing = db.select().from(models).where(eq(models.modelKey, m.modelKey)).all();
    // 注册表是单一事实源：已存在的行同步展示字段与参数（否则改参数对旧库不生效）
    if (existing.length > 0) {
      db.update(models).set(values).where(eq(models.modelKey, m.modelKey)).run();
      continue;
    }
    db.insert(models).values(values).run();
    console.log("[seed] model:", m.modelKey);
  }
  for (const m of MODEL_REGISTRY) {
    if (!m.quota) continue;
    const existing = db.select().from(quotas).where(eq(quotas.modelKey, m.modelKey)).all();
    if (existing.length > 0) continue;
    db.insert(quotas).values({ modelKey: m.modelKey, remaining: m.quota.initialRemaining }).run();
    console.log("[seed] quota:", m.modelKey, m.quota.initialRemaining);
  }
}

async function main() {
  const env = loadEnv();
  fs.mkdirSync(env.DATA_DIR, { recursive: true });
  const { db, persist } = await createDb(path.join(env.DATA_DIR, "studio.db"));
  seedDatabase(db);
  persist();
  console.log("[seed] done");
}

const isMain = process.argv[1]
  ? path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
  : false;
if (isMain) void main();
