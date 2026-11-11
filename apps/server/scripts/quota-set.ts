import "dotenv/config";
import path from "node:path";
import { eq } from "drizzle-orm";
import { createDb } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";
import { quotas } from "../src/db/schema.js";
import { loadEnv } from "../src/env.js";

/** 校准免费额度剩余量：pnpm quota:set <modelKey> <remaining>（请先停 dev server，避免内存快照覆盖） */
async function main() {
  const [modelKey, remainingRaw] = process.argv.slice(2);
  const remaining = Number(remainingRaw);
  if (!modelKey || !Number.isInteger(remaining) || remaining < 0) {
    console.error("用法: pnpm quota:set <modelKey> <remaining>");
    process.exit(1);
  }
  const env = loadEnv();
  const { db, persist } = await createDb(path.join(env.DATA_DIR, "studio.db"));
  seedDatabase(db);
  const row = db.select().from(quotas).where(eq(quotas.modelKey, modelKey)).all()[0];
  if (!row) {
    console.error("[quota:set] 无配额行:", modelKey);
    process.exit(1);
  }
  db.update(quotas).set({ remaining }).where(eq(quotas.modelKey, modelKey)).run();
  persist();
  console.log("[quota:set]", modelKey, "->", remaining);
}

void main();
