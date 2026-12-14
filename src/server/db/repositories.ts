import type { Database } from "bun:sqlite";
import { rm } from "node:fs/promises";
import path from "node:path";
import { validateDraftIR } from "../../shared/validator/validate";
import type {
  WorkspaceProjectStatus,
  WorkspaceService,
} from "../services/workspace-service";

export type ProjectStatus = WorkspaceProjectStatus;

export interface ProjectRow {
  id: string;
  slug: string;
  dir_path: string;
  title: string;
  status: ProjectStatus;
  draft_mtime_ms: number | null;
  validation_issues_json: string | null;
  output_video_path: string | null;
  output_srt_path: string | null;
  render_version?: number;
  error_message: string | null;
  created_at: number;
  updated_at: number;
}

export interface BatchRow {
  id: string;
  name: string;
  total_count: number;
  auto_render: number;
  created_at: number;
}

export interface BatchItemRow {
  batch_id: string;
  project_id: string;
  seq: number;
}

export type JobPool = "io" | "render";
export type JobType = "generate" | "hydrate_all" | "hydrate_scene" | "render";
export type JobStatus = "queued" | "running" | "succeeded" | "failed" | "cancelled";

export interface JobRow {
  id: string;
  project_id: string;
  batch_id: string | null;
  pool: JobPool;
  type: JobType;
  payload_json: string;
  status: JobStatus;
  progress: number;
  stage_message: string | null;
  attempts: number;
  max_attempts: number;
  run_after: number;
  worker_id: string | null;
  heartbeat_at: number | null;
  error_message: string | null;
  details_json?: string | null;
  created_at: number;
  updated_at: number;
}

export interface TtsCacheRow {
  segment_hash: string;
  provider: string;
  voice: string;
  text: string;
  file_path: string;
  duration_ms: number;
  word_timings_json: string;
  alignment_source: string;
  size_bytes: number;
  last_accessed_at: number;
  created_at: number;
}

export interface AssetCacheRow {
  asset_hash: string;
  kind: "ai-image" | "mermaid" | "local-upload";
  mime_type: string;
  file_path: string;
  width: number | null;
  height: number | null;
  size_bytes: number;
  last_accessed_at: number;
  created_at: number;
}

export interface UploadRow {
  id: string;
  project_id: string;
  original_name: string;
  mime_type: string;
  file_path: string;
  sha256: string;
  width: number | null;
  height: number | null;
  duration_sec?: number | null;
  size_bytes: number;
  created_at: number;
}

export class ProjectRepository {
  constructor(private readonly db: Database) {}

  upsert(row: ProjectRow): void {
    this.db
      .query(
        `INSERT INTO projects (
          id, slug, dir_path, title, status, draft_mtime_ms, validation_issues_json,
          output_video_path, output_srt_path, render_version, error_message, created_at, updated_at
        ) VALUES (
          $id, $slug, $dir_path, $title, $status, $draft_mtime_ms, $validation_issues_json,
          $output_video_path, $output_srt_path, $render_version, $error_message, $created_at, $updated_at
        )
        ON CONFLICT(id) DO UPDATE SET
          slug = excluded.slug,
          dir_path = excluded.dir_path,
          title = excluded.title,
          status = excluded.status,
          draft_mtime_ms = excluded.draft_mtime_ms,
          validation_issues_json = excluded.validation_issues_json,
          output_video_path = excluded.output_video_path,
          output_srt_path = excluded.output_srt_path,
          render_version = excluded.render_version,
          error_message = excluded.error_message,
          updated_at = excluded.updated_at`,
      )
      .run({
        $id: row.id,
        $slug: row.slug,
        $dir_path: row.dir_path,
        $title: row.title,
        $status: row.status,
        $draft_mtime_ms: row.draft_mtime_ms,
        $validation_issues_json: row.validation_issues_json,
        $output_video_path: row.output_video_path,
        $output_srt_path: row.output_srt_path,
        $render_version: row.render_version ?? 0,
        $error_message: row.error_message,
        $created_at: row.created_at,
        $updated_at: row.updated_at,
      });
  }

  findById(id: string): ProjectRow | null {
    return (
      this.db
        .query("SELECT * FROM projects WHERE id = ?")
        .get(id) as ProjectRow | null
    ) ?? null;
  }

  findBySlug(slug: string): ProjectRow | null {
    return (
      this.db
        .query("SELECT * FROM projects WHERE slug = ?")
        .get(slug) as ProjectRow | null
    ) ?? null;
  }

  listAll(): ProjectRow[] {
    return this.db
      .query("SELECT * FROM projects ORDER BY updated_at DESC")
      .all() as ProjectRow[];
  }

  updateStatus(
    id: string,
    status: ProjectStatus,
    errorMessage: string | null = null,
  ): void {
    this.db
      .query(
        "UPDATE projects SET status = ?, error_message = ?, updated_at = ? WHERE id = ?",
      )
      .run(status, errorMessage, Date.now(), id);
  }

  updateOutputs(
    id: string,
    outputVideoPath: string | null,
    outputSrtPath: string | null,
    status: ProjectStatus,
    renderVersion?: number,
  ): void {
    if (renderVersion !== undefined) {
      this.db
        .query(
          `UPDATE projects
           SET output_video_path = ?, output_srt_path = ?, render_version = ?, status = ?, error_message = NULL, updated_at = ?
           WHERE id = ?`,
        )
        .run(
          outputVideoPath,
          outputSrtPath,
          renderVersion,
          status,
          Date.now(),
          id,
        );
      return;
    }

    this.db
      .query(
        `UPDATE projects
         SET output_video_path = ?, output_srt_path = ?, status = ?, error_message = NULL, updated_at = ?
         WHERE id = ?`,
      )
      .run(outputVideoPath, outputSrtPath, status, Date.now(), id);
  }

  updateDraftSync(
    id: string,
    title: string,
    draftMtimeMs: number | null,
    validationIssuesJson: string,
    status: ProjectStatus,
  ): void {
    this.db
      .query(
        `UPDATE projects
         SET title = ?, draft_mtime_ms = ?, validation_issues_json = ?, status = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(title, draftMtimeMs, validationIssuesJson, status, Date.now(), id);
  }

  deleteById(id: string): void {
    this.db.query("DELETE FROM projects WHERE id = ?").run(id);
  }

  async reindexWorkspace(workspace: WorkspaceService): Promise<{
    indexed: number;
    removed: number;
    externallyModified: string[];
  }> {
    const diskScans = await workspace.scanProjectsOnDisk();
    const seenIds = new Set<string>();
    const externallyModified: string[] = [];

    for (const scan of diskScans) {
      seenIds.add(scan.meta.id);
      const existing = this.findById(scan.meta.id);
      let status = scan.meta.status;
      let title = scan.meta.title;
      let validationIssuesJson = JSON.stringify(scan.meta.validationIssues ?? []);

      const mtimeChanged =
        scan.draftMtimeMs !== null &&
        (!existing || existing.draft_mtime_ms !== scan.draftMtimeMs);

      if (mtimeChanged) {
        const draftRead = await workspace.readDraftIR(scan.slug);
        if (draftRead) {
          const val = validateDraftIR(draftRead.draftIR);
          validationIssuesJson = JSON.stringify(val.issues);
          title = draftRead.draftIR.meta.title || title;
          if (!val.valid) {
            status = "validation_failed";
          } else if (existing) {
            status = "ready_for_review";
          }
          if (existing && existing.draft_mtime_ms !== scan.draftMtimeMs) {
            externallyModified.push(scan.slug);
          }
          await workspace.writeProjectMeta(scan.slug, {
            ...scan.meta,
            title,
            status,
            validationIssues: val.issues,
            updatedAt: Date.now(),
          });
        }
      }

      this.upsert({
        id: scan.meta.id,
        slug: scan.slug,
        dir_path: scan.dirPath,
        title,
        status,
        draft_mtime_ms: scan.draftMtimeMs,
        validation_issues_json: validationIssuesJson,
        output_video_path: scan.meta.outputVideoPath ?? null,
        output_srt_path: scan.meta.outputSrtPath ?? null,
        render_version: Math.max(
          scan.meta.renderVersion ?? 0,
          scan.maxOutputVersion,
        ),
        error_message: scan.meta.errorMessage ?? null,
        created_at: scan.meta.createdAt,
        updated_at: Date.now(),
      });
    }

    const existingRows = this.listAll();
    let removed = 0;
    for (const row of existingRows) {
      if (!seenIds.has(row.id)) {
        this.deleteById(row.id);
        removed += 1;
      }
    }

    return {
      indexed: diskScans.length,
      removed,
      externallyModified,
    };
  }
}

export class BatchRepository {
  constructor(private readonly db: Database) {}

  create(batch: BatchRow, projectIds: string[]): void {
    const tx = this.db.transaction(() => {
      this.db
        .query(
          `INSERT INTO batches (id, name, total_count, auto_render, created_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(
          batch.id,
          batch.name,
          batch.total_count,
          batch.auto_render,
          batch.created_at,
        );
      const insertItem = this.db.query(
        "INSERT INTO batch_items (batch_id, project_id, seq) VALUES (?, ?, ?)",
      );
      projectIds.forEach((projectId, seq) => {
        insertItem.run(batch.id, projectId, seq);
      });
    });
    tx();
  }

  findById(id: string): BatchRow | null {
    return (
      this.db.query("SELECT * FROM batches WHERE id = ?").get(id) as BatchRow | null
    ) ?? null;
  }

  listAll(): BatchRow[] {
    return this.db
      .query("SELECT * FROM batches ORDER BY created_at DESC")
      .all() as BatchRow[];
  }

  listItems(batchId: string): BatchItemRow[] {
    return this.db
      .query("SELECT * FROM batch_items WHERE batch_id = ? ORDER BY seq ASC")
      .all(batchId) as BatchItemRow[];
  }
}

export class JobRepository {
  constructor(private readonly db: Database) {}

  insert(job: JobRow): void {
    this.db
      .query(
        `INSERT INTO jobs (
          id, project_id, batch_id, pool, type, payload_json, status, progress,
          stage_message, attempts, max_attempts, run_after, worker_id,
          heartbeat_at, error_message, details_json, created_at, updated_at
        ) VALUES (
          $id, $project_id, $batch_id, $pool, $type, $payload_json, $status, $progress,
          $stage_message, $attempts, $max_attempts, $run_after, $worker_id,
          $heartbeat_at, $error_message, $details_json, $created_at, $updated_at
        )`,
      )
      .run({
        $id: job.id,
        $project_id: job.project_id,
        $batch_id: job.batch_id,
        $pool: job.pool,
        $type: job.type,
        $payload_json: job.payload_json,
        $status: job.status,
        $progress: job.progress,
        $stage_message: job.stage_message,
        $attempts: job.attempts,
        $max_attempts: job.max_attempts,
        $run_after: job.run_after,
        $worker_id: job.worker_id,
        $heartbeat_at: job.heartbeat_at,
        $error_message: job.error_message,
        $details_json: job.details_json ?? null,
        $created_at: job.created_at,
        $updated_at: job.updated_at,
      });
  }

  findById(id: string): JobRow | null {
    return (
      this.db.query("SELECT * FROM jobs WHERE id = ?").get(id) as JobRow | null
    ) ?? null;
  }

  listByProject(projectId: string): JobRow[] {
    return this.db
      .query("SELECT * FROM jobs WHERE project_id = ? ORDER BY created_at DESC")
      .all(projectId) as JobRow[];
  }

  listByBatch(batchId: string): JobRow[] {
    return this.db
      .query("SELECT * FROM jobs WHERE batch_id = ? ORDER BY created_at ASC")
      .all(batchId) as JobRow[];
  }

  claimNext(pool: JobPool, workerId: string, now = Date.now()): JobRow | null {
    const row = this.db
      .query(
        `UPDATE jobs
         SET status = 'running',
             worker_id = ?,
             heartbeat_at = ?,
             updated_at = ?,
             attempts = attempts + 1
         WHERE id = (
           SELECT id FROM jobs
           WHERE pool = ? AND status = 'queued' AND run_after <= ?
           ORDER BY created_at ASC
           LIMIT 1
         )
         RETURNING *`,
      )
      .get(workerId, now, now, pool, now) as JobRow | null;
    return row ?? null;
  }

  heartbeat(jobId: string, now = Date.now()): void {
    this.db
      .query("UPDATE jobs SET heartbeat_at = ?, updated_at = ? WHERE id = ? AND status = 'running'")
      .run(now, now, jobId);
  }

  updateProgress(
    jobId: string,
    progress: number,
    stageMessage: string,
    detailsJson?: string | null,
  ): void {
    const clamped = Math.max(0, Math.min(100, Math.round(progress)));
    if (detailsJson !== undefined) {
      this.db
        .query(
          "UPDATE jobs SET progress = ?, stage_message = ?, details_json = ?, updated_at = ? WHERE id = ?",
        )
        .run(clamped, stageMessage, detailsJson, Date.now(), jobId);
      return;
    }
    this.db
      .query(
        "UPDATE jobs SET progress = ?, stage_message = ?, updated_at = ? WHERE id = ?",
      )
      .run(clamped, stageMessage, Date.now(), jobId);
  }

  markSucceeded(jobId: string, stageMessage = "completed"): void {
    const now = Date.now();
    this.db
      .query(
        `UPDATE jobs
         SET status = 'succeeded', progress = 100, stage_message = ?,
             worker_id = NULL, error_message = NULL, updated_at = ?
         WHERE id = ?`,
      )
      .run(stageMessage, now, jobId);
  }

  markFailedOrRetry(
    job: JobRow,
    errorMessage: string,
    now = Date.now(),
    baseBackoffMs = 1000,
    options?: { forceFail?: boolean },
  ): JobRow {
    const canRetry = !options?.forceFail && job.attempts < job.max_attempts;
    if (canRetry) {
      const delayMs = baseBackoffMs * 2 ** Math.max(0, job.attempts - 1);
      return this.db
        .query(
          `UPDATE jobs
           SET status = 'queued',
               run_after = ?,
               worker_id = NULL,
               heartbeat_at = NULL,
               error_message = ?,
               stage_message = 'retrying',
               updated_at = ?
           WHERE id = ?
           RETURNING *`,
        )
        .get(now + delayMs, errorMessage, now, job.id) as JobRow;
    }

    return this.db
      .query(
        `UPDATE jobs
         SET status = 'failed',
             worker_id = NULL,
             error_message = ?,
             stage_message = 'failed',
             updated_at = ?
         WHERE id = ?
         RETURNING *`,
      )
      .get(errorMessage, now, job.id) as JobRow;
  }

  cancel(jobId: string): boolean {
    const row = this.db
      .query(
        `UPDATE jobs
         SET status = 'cancelled', updated_at = ?
         WHERE id = ? AND status = 'queued'
         RETURNING id`,
      )
      .get(Date.now(), jobId) as { id: string } | null;
    return row !== null;
  }

  recoverStaleRunning(
    staleBeforeMs: number,
    now = Date.now(),
  ): { requeued: JobRow[]; failed: JobRow[] } {
    const requeued = this.db
      .query(
        `UPDATE jobs
         SET status = 'queued',
             worker_id = NULL,
             heartbeat_at = NULL,
             run_after = ?,
             stage_message = 'recovered_stale',
             updated_at = ?
         WHERE status = 'running' AND COALESCE(heartbeat_at, updated_at) < ? AND attempts < max_attempts
         RETURNING *`,
      )
      .all(now, now, staleBeforeMs) as JobRow[];

    const failed = this.db
      .query(
        `UPDATE jobs
         SET status = 'failed',
             worker_id = NULL,
             error_message = 'Worker heartbeat timed out after max attempts',
             stage_message = 'stale_timeout',
             updated_at = ?
         WHERE status = 'running' AND COALESCE(heartbeat_at, updated_at) < ? AND attempts >= max_attempts
         RETURNING *`,
      )
      .all(now, staleBeforeMs) as JobRow[];

    return { requeued, failed };
  }
}

export class CacheRepository {
  constructor(private readonly db: Database) {}

  getTtsCache(segmentHash: string): TtsCacheRow | null {
    return (
      this.db
        .query("SELECT * FROM tts_cache WHERE segment_hash = ?")
        .get(segmentHash) as TtsCacheRow | null
    ) ?? null;
  }

  putTtsCache(row: TtsCacheRow): void {
    this.db
      .query(
        `INSERT INTO tts_cache (
          segment_hash, provider, voice, text, file_path, duration_ms,
          word_timings_json, alignment_source, size_bytes, last_accessed_at, created_at
        ) VALUES (
          $segment_hash, $provider, $voice, $text, $file_path, $duration_ms,
          $word_timings_json, $alignment_source, $size_bytes, $last_accessed_at, $created_at
        )
        ON CONFLICT(segment_hash) DO UPDATE SET
          file_path = excluded.file_path,
          duration_ms = excluded.duration_ms,
          word_timings_json = excluded.word_timings_json,
          alignment_source = excluded.alignment_source,
          size_bytes = excluded.size_bytes,
          last_accessed_at = excluded.last_accessed_at`,
      )
      .run({
        $segment_hash: row.segment_hash,
        $provider: row.provider,
        $voice: row.voice,
        $text: row.text,
        $file_path: row.file_path,
        $duration_ms: row.duration_ms,
        $word_timings_json: row.word_timings_json,
        $alignment_source: row.alignment_source,
        $size_bytes: row.size_bytes,
        $last_accessed_at: row.last_accessed_at,
        $created_at: row.created_at,
      });
  }

  touchTtsCache(segmentHash: string, now = Date.now()): void {
    this.db
      .query("UPDATE tts_cache SET last_accessed_at = ? WHERE segment_hash = ?")
      .run(now, segmentHash);
  }

  getAssetCache(assetHash: string): AssetCacheRow | null {
    return (
      this.db
        .query("SELECT * FROM asset_cache WHERE asset_hash = ?")
        .get(assetHash) as AssetCacheRow | null
    ) ?? null;
  }

  putAssetCache(row: AssetCacheRow): void {
    this.db
      .query(
        `INSERT INTO asset_cache (
          asset_hash, kind, mime_type, file_path, width, height,
          size_bytes, last_accessed_at, created_at
        ) VALUES (
          $asset_hash, $kind, $mime_type, $file_path, $width, $height,
          $size_bytes, $last_accessed_at, $created_at
        )
        ON CONFLICT(asset_hash) DO UPDATE SET
          mime_type = excluded.mime_type,
          file_path = excluded.file_path,
          width = excluded.width,
          height = excluded.height,
          size_bytes = excluded.size_bytes,
          last_accessed_at = excluded.last_accessed_at`,
      )
      .run({
        $asset_hash: row.asset_hash,
        $kind: row.kind,
        $mime_type: row.mime_type,
        $file_path: row.file_path,
        $width: row.width,
        $height: row.height,
        $size_bytes: row.size_bytes,
        $last_accessed_at: row.last_accessed_at,
        $created_at: row.created_at,
      });
  }

  touchAssetCache(assetHash: string, now = Date.now()): void {
    this.db
      .query("UPDATE asset_cache SET last_accessed_at = ? WHERE asset_hash = ?")
      .run(now, assetHash);
  }

  async pruneOlderThan(
    workspaceDir: string,
    days: number,
  ): Promise<{ ttsRemoved: number; assetsRemoved: number }> {
    const cutoff = Date.now() - Math.max(0, days) * 86_400_000;
    const oldTts = this.db
      .query("SELECT segment_hash, file_path FROM tts_cache WHERE last_accessed_at < ?")
      .all(cutoff) as Array<{ segment_hash: string; file_path: string }>;
    const oldAssets = this.db
      .query("SELECT asset_hash, file_path FROM asset_cache WHERE last_accessed_at < ?")
      .all(cutoff) as Array<{ asset_hash: string; file_path: string }>;

    for (const row of oldTts) {
      await rm(path.resolve(workspaceDir, row.file_path), { force: true });
      this.db
        .query("DELETE FROM tts_cache WHERE segment_hash = ?")
        .run(row.segment_hash);
    }

    for (const row of oldAssets) {
      await rm(path.resolve(workspaceDir, row.file_path), { force: true });
      this.db
        .query("DELETE FROM asset_cache WHERE asset_hash = ?")
        .run(row.asset_hash);
    }

    return {
      ttsRemoved: oldTts.length,
      assetsRemoved: oldAssets.length,
    };
  }
}

export class UploadRepository {
  constructor(private readonly db: Database) {}

  insert(row: UploadRow): void {
    this.db
      .query(
        `INSERT INTO uploads (
          id, project_id, original_name, mime_type, file_path,
          sha256, width, height, duration_sec, size_bytes, created_at
        ) VALUES (
          $id, $project_id, $original_name, $mime_type, $file_path,
          $sha256, $width, $height, $duration_sec, $size_bytes, $created_at
        )`,
      )
      .run({
        $id: row.id,
        $project_id: row.project_id,
        $original_name: row.original_name,
        $mime_type: row.mime_type,
        $file_path: row.file_path,
        $sha256: row.sha256,
        $width: row.width,
        $height: row.height,
        $duration_sec: row.duration_sec ?? null,
        $size_bytes: row.size_bytes,
        $created_at: row.created_at,
      });
  }

  findById(id: string): UploadRow | null {
    return (
      this.db.query("SELECT * FROM uploads WHERE id = ?").get(id) as UploadRow | null
    ) ?? null;
  }

  listByProject(projectId: string): UploadRow[] {
    return this.db
      .query("SELECT * FROM uploads WHERE project_id = ? ORDER BY created_at DESC")
      .all(projectId) as UploadRow[];
  }

  delete(id: string): void {
    this.db.query("DELETE FROM uploads WHERE id = ?").run(id);
  }
}
