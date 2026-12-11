import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { runMigrations } from "./migrations";

export function openWorkspaceDatabase(workspaceDir: string): Database {
  const sysDir = path.join(path.resolve(workspaceDir), ".ppt2vid");
  mkdirSync(sysDir, { recursive: true });
  const dbPath = path.join(sysDir, "index.db");

  const db = new Database(dbPath, { create: true });
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec("PRAGMA busy_timeout = 5000;");
  runMigrations(db);
  return db;
}
