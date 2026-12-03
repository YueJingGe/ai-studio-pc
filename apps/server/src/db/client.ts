import fs from "node:fs";
import path from "node:path";
import initSqlJs, { type Database as SqlJsDatabase } from "sql.js";
import { drizzle } from "drizzle-orm/sql-js";
import * as schema from "./schema.js";
import { SCHEMA_DDL } from "./ddl.js";

/**
 * sql.js（纯 WASM SQLite）+ drizzle sql-js 驱动：零原生编译。
 * 持久化策略：启动载入快照文件，写路径显式 persist() 导出落盘（ADR-001 修订）。
 */
export interface StudioDb {
  db: ReturnType<typeof createDrizzle>;
  sqlite: SqlJsDatabase;
  persist: () => void;
}

function createDrizzle(sqlite: SqlJsDatabase) {
  return drizzle(sqlite, { schema });
}

export async function createDb(file: string): Promise<StudioDb> {
  const SQL = await initSqlJs();
  const data = fs.existsSync(file) ? new Uint8Array(fs.readFileSync(file)) : undefined;
  const sqlite = new SQL.Database(data);
  sqlite.exec(SCHEMA_DDL);
  // 增量迁移：tasks 记录创建时的执行通道（提交即扣额度/取消退回需要）；已存在列时忽略
  try {
    sqlite.exec("ALTER TABLE tasks ADD COLUMN provider TEXT NOT NULL DEFAULT 'mock'");
  } catch {
    /* column exists */
  }
  // 视频参考素材（首帧/参考图/参考视频…）；旧库补列后历史任务取空数组
  try {
    sqlite.exec("ALTER TABLE tasks ADD COLUMN ref_media_json TEXT NOT NULL DEFAULT '[]'");
  } catch {
    /* column exists */
  }
  // 任务来源与工作流归属：旧库补列后历史任务按直接生成处理
  try {
    sqlite.exec("ALTER TABLE tasks ADD COLUMN origin TEXT NOT NULL DEFAULT 'direct'");
  } catch {
    /* column exists */
  }
  try {
    sqlite.exec("ALTER TABLE tasks ADD COLUMN workflow_run_id TEXT");
  } catch {
    /* column exists */
  }
  // 工作流节点逐任务状态（多图拆分）；旧库补列后历史运行取空数组
  try {
    sqlite.exec("ALTER TABLE workflow_node_runs ADD COLUMN tasks_json TEXT NOT NULL DEFAULT '[]'");
  } catch {
    /* column exists */
  }
  const db = createDrizzle(sqlite);
  const persist = () => {
    fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
    fs.writeFileSync(file, Buffer.from(sqlite.export()));
  };
  return { db, sqlite, persist };
}

export type Db = ReturnType<typeof createDrizzle>;
