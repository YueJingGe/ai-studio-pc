import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { MODEL_REGISTRY } from "../config/modelRegistry.js";
import { loadEnv } from "../env.js";
import { createDb } from "./client.js";
import { models } from "./schema.js";

async function main() {
  const env = loadEnv();
  fs.mkdirSync(env.DATA_DIR, { recursive: true });
  const { db, persist } = await createDb(path.join(env.DATA_DIR, "studio.db"));
  for (const m of MODEL_REGISTRY) {
    const existing = db.select().from(models).where(eq(models.modelKey, m.modelKey)).all();
    if (existing.length > 0) continue;
    db.insert(models)
      .values({
        modelKey: m.modelKey,
        name: m.name,
        type: m.type,
        desc: m.desc,
        tag: m.tag ?? null,
        price: m.price,
        capabilitiesJson: JSON.stringify(m.capabilities),
        paramsJson: JSON.stringify(m.params),
      })
      .run();
    console.log("[seed] model:", m.modelKey);
  }
  persist();
  console.log("[seed] done");
}

void main();
