import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { buildApp } from "./app.js";
import { createDb } from "./db/client.js";
import { seedDatabase } from "./db/seed.js";
import { loadEnv } from "./env.js";
import { InProcessQueue } from "./engine/queue.js";
import { buildProviders } from "./providers/registry.js";

async function main() {
  const env = loadEnv();
  fs.mkdirSync(env.DATA_DIR, { recursive: true });
  const { db, persist } = await createDb(path.join(env.DATA_DIR, "studio.db"));
  // 启动即 seed：sql.js 为内存快照+显式落盘，运行期再跑外部 seed 会被内存快照覆盖
  seedDatabase(db);
  persist();
  const app = await buildApp({
    env,
    db,
    providers: buildProviders(env),
    queue: new InProcessQueue(2),
    persist,
  });
  await app.listen({ port: env.PORT, host: env.HOST });
}

void main();
