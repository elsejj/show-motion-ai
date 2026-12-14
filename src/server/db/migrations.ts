import type { Database } from "bun:sqlite";

const MIGRATION_SQL = `
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  dir_path TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN (
    'draft', 'generating', 'validation_failed', 'ready_for_review',
    'hydrating', 'hydrated', 'rendering', 'completed', 'failed'
  )),
  draft_mtime_ms INTEGER,
  validation_issues_json TEXT,
  output_video_path TEXT,
  output_srt_path TEXT,
  render_version INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS batches (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  total_count INTEGER NOT NULL,
  auto_render INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS batch_items (
  batch_id TEXT NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  PRIMARY KEY (batch_id, project_id)
);

CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  batch_id TEXT REFERENCES batches(id) ON DELETE SET NULL,
  pool TEXT NOT NULL CHECK(pool IN ('io', 'render')),
  type TEXT NOT NULL CHECK(type IN ('generate', 'hydrate_all', 'hydrate_scene', 'render')),
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
  progress INTEGER NOT NULL DEFAULT 0,
  stage_message TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  run_after INTEGER NOT NULL,
  worker_id TEXT,
  heartbeat_at INTEGER,
  error_message TEXT,
  details_json TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_jobs_dequeue ON jobs(pool, status, run_after, created_at);
CREATE INDEX IF NOT EXISTS idx_jobs_project ON jobs(project_id, created_at DESC);

CREATE TABLE IF NOT EXISTS tts_cache (
  segment_hash TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  voice TEXT NOT NULL,
  text TEXT NOT NULL,
  file_path TEXT NOT NULL,
  duration_ms INTEGER NOT NULL,
  word_timings_json TEXT NOT NULL,
  alignment_source TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  last_accessed_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS asset_cache (
  asset_hash TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK(kind IN ('ai-image', 'mermaid', 'local-upload')),
  mime_type TEXT NOT NULL,
  file_path TEXT NOT NULL,
  width INTEGER,
  height INTEGER,
  size_bytes INTEGER NOT NULL,
  last_accessed_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS uploads (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  original_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_path TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  width INTEGER,
  height INTEGER,
  duration_sec REAL,
  size_bytes INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
`;

export function runMigrations(db: Database): void {
  db.exec(MIGRATION_SQL);
  const cols = db.query("PRAGMA table_info(projects)").all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === "render_version")) {
    db.exec("ALTER TABLE projects ADD COLUMN render_version INTEGER NOT NULL DEFAULT 0;");
  }
  const uploadCols = db.query("PRAGMA table_info(uploads)").all() as Array<{ name: string }>;
  if (!uploadCols.some((c) => c.name === "duration_sec")) {
    db.exec("ALTER TABLE uploads ADD COLUMN duration_sec REAL;");
  }
  const jobCols = db.query("PRAGMA table_info(jobs)").all() as Array<{ name: string }>;
  if (!jobCols.some((c) => c.name === "details_json")) {
    db.exec("ALTER TABLE jobs ADD COLUMN details_json TEXT;");
  }
}
