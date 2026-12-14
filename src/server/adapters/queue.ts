import type { Database } from "bun:sqlite";
import {
  JobRepository,
  type JobPool,
  type JobRow,
  type JobStatus,
  type JobType,
} from "../db/repositories";
import { isNonRetryableError } from "../utils/errors";
import { logger } from "../utils/logger";

export interface EnqueueJobInput {
  id?: string;
  projectId: string;
  batchId?: string | null;
  pool: JobPool;
  type: JobType;
  payload: Record<string, unknown>;
  maxAttempts?: number;
  runAfter?: number;
}

export interface JobEvent {
  type: "job:queued" | "job:started" | "job:progress" | "job:succeeded" | "job:failed" | "job:cancelled";
  jobId: string;
  projectId: string;
  batchId: string | null;
  pool: JobPool;
  jobType: JobType;
  status: JobStatus;
  progress: number;
  stageMessage: string | null;
  errorMessage: string | null;
  details?: Record<string, unknown> | null;
  timestamp: number;
}

export interface JobExecutionContext {
  job: JobRow;
  reportProgress: (
    progress: number,
    stageMessage: string,
    details?: Record<string, unknown>,
  ) => void;
}

export type JobHandler = (ctx: JobExecutionContext) => Promise<void>;

export interface JobQueueAdapter {
  enqueue(input: EnqueueJobInput): Promise<JobRow>;
  cancel(jobId: string): Promise<boolean>;
  getJob(jobId: string): Promise<JobRow | null>;
  subscribe(listener: (event: JobEvent) => void): () => void;
}

export interface SqliteJobQueueOptions {
  ioConcurrency?: number;
  renderConcurrency?: number;
  pollIntervalMs?: number;
  heartbeatIntervalMs?: number;
  staleTimeoutMs?: number;
  baseBackoffMs?: number;
}

export class SqliteJobQueue implements JobQueueAdapter {
  private readonly repo: JobRepository;
  private readonly handlers = new Map<JobType, JobHandler>();
  private readonly listeners = new Set<(event: JobEvent) => void>();
  private readonly activeWorkers = new Set<Promise<void>>();

  private readonly ioConcurrency: number;
  private readonly renderConcurrency: number;
  private readonly pollIntervalMs: number;
  private readonly heartbeatIntervalMs: number;
  private readonly staleTimeoutMs: number;
  private readonly baseBackoffMs: number;

  private running = false;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private staleTimer: ReturnType<typeof setInterval> | null = null;
  private activeIo = 0;
  private activeRender = 0;

  constructor(db: Database, options: SqliteJobQueueOptions = {}) {
    this.repo = new JobRepository(db);
    this.ioConcurrency = Math.max(1, options.ioConcurrency ?? 3);
    this.renderConcurrency = Math.max(1, options.renderConcurrency ?? 1);
    this.pollIntervalMs = Math.max(20, options.pollIntervalMs ?? 250);
    this.heartbeatIntervalMs = Math.max(100, options.heartbeatIntervalMs ?? 5_000);
    this.staleTimeoutMs = Math.max(200, options.staleTimeoutMs ?? 120_000);
    this.baseBackoffMs = Math.max(10, options.baseBackoffMs ?? 1_000);
  }

  registerHandler(type: JobType, handler: JobHandler): void {
    this.handlers.set(type, handler);
  }

  subscribe(listener: (event: JobEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(type: JobEvent["type"], job: JobRow): void {
    let details: Record<string, unknown> | null = null;
    if (job.details_json) {
      try {
        details = JSON.parse(job.details_json) as Record<string, unknown>;
      } catch {}
    }
    const event: JobEvent = {
      type,
      jobId: job.id,
      projectId: job.project_id,
      batchId: job.batch_id,
      pool: job.pool,
      jobType: job.type,
      status: job.status,
      progress: job.progress,
      stageMessage: job.stage_message,
      errorMessage: job.error_message,
      ...(details ? { details } : {}),
      timestamp: Date.now(),
    };
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch (err) {
        logger.error("Job event listener failed", {
          jobId: job.id,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }

  async enqueue(input: EnqueueJobInput): Promise<JobRow> {
    const now = Date.now();
    const job: JobRow = {
      id: input.id ?? `job_${crypto.randomUUID()}`,
      project_id: input.projectId,
      batch_id: input.batchId ?? null,
      pool: input.pool,
      type: input.type,
      payload_json: JSON.stringify(input.payload),
      status: "queued",
      progress: 0,
      stage_message: "queued",
      attempts: 0,
      max_attempts: input.maxAttempts ?? 3,
      run_after: input.runAfter ?? now,
      worker_id: null,
      heartbeat_at: null,
      error_message: null,
      created_at: now,
      updated_at: now,
    };
    this.repo.insert(job);
    logger.info("Job enqueued", {
      jobId: job.id,
      projectId: job.project_id,
      pool: job.pool,
      jobType: job.type,
    });
    this.emit("job:queued", job);
    if (this.running) {
      this.pump();
    }
    return job;
  }

  async cancel(jobId: string): Promise<boolean> {
    const ok = this.repo.cancel(jobId);
    if (ok) {
      const updated = this.repo.findById(jobId);
      if (updated) this.emit("job:cancelled", updated);
    }
    return ok;
  }

  async getJob(jobId: string): Promise<JobRow | null> {
    return this.repo.findById(jobId);
  }

  recoverStaleJobs(now = Date.now()): { requeued: JobRow[]; failed: JobRow[] } {
    const result = this.repo.recoverStaleRunning(now - this.staleTimeoutMs, now);
    for (const job of result.requeued) {
      this.emit("job:queued", job);
    }
    for (const job of result.failed) {
      this.emit("job:failed", job);
    }
    return result;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.recoverStaleJobs();
    this.pump();

    this.pollTimer = setInterval(() => {
      this.pump();
    }, this.pollIntervalMs);

    this.staleTimer = setInterval(() => {
      this.recoverStaleJobs();
    }, Math.min(30_000, this.staleTimeoutMs));
  }

  async stop(): Promise<void> {
    this.running = false;
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.staleTimer) {
      clearInterval(this.staleTimer);
      this.staleTimer = null;
    }
    await Promise.allSettled(Array.from(this.activeWorkers));
  }

  pump(): void {
    if (!this.running) return;

    while (this.activeIo < this.ioConcurrency) {
      const workerId = `io-${crypto.randomUUID().slice(0, 8)}`;
      const job = this.repo.claimNext("io", workerId);
      if (!job) break;
      this.activeIo += 1;
      const p = this.runJob(job).finally(() => {
        this.activeIo -= 1;
        this.activeWorkers.delete(p);
        if (this.running) this.pump();
      });
      this.activeWorkers.add(p);
    }

    while (this.activeRender < this.renderConcurrency) {
      const workerId = `render-${crypto.randomUUID().slice(0, 8)}`;
      const job = this.repo.claimNext("render", workerId);
      if (!job) break;
      this.activeRender += 1;
      const p = this.runJob(job).finally(() => {
        this.activeRender -= 1;
        this.activeWorkers.delete(p);
        if (this.running) this.pump();
      });
      this.activeWorkers.add(p);
    }
  }

  private async runJob(job: JobRow): Promise<void> {
    const startedAt = Date.now();
    logger.info("Job started", {
      jobId: job.id,
      projectId: job.project_id,
      pool: job.pool,
      jobType: job.type,
      attempt: job.attempts,
      maxAttempts: job.max_attempts,
    });
    this.emit("job:started", job);
    const handler = this.handlers.get(job.type);
    if (!handler) {
      const updated = this.repo.markFailedOrRetry(
        job,
        `No handler registered for job type "${job.type}"`,
        Date.now(),
        this.baseBackoffMs,
      );
      this.emit(updated.status === "queued" ? "job:queued" : "job:failed", updated);
      return;
    }

    const hbTimer = setInterval(() => {
      this.repo.heartbeat(job.id);
    }, this.heartbeatIntervalMs);

    let lastLoggedProgress = -1;
    let lastLoggedStagePrefix = "";

    try {
      await handler({
        job,
        reportProgress: (progress, stageMessage, details) => {
          const detailsJson = details !== undefined ? JSON.stringify(details) : undefined;
          this.repo.updateProgress(job.id, progress, stageMessage, detailsJson);
          const refreshed = this.repo.findById(job.id);
          if (refreshed) {
            this.emit("job:progress", refreshed);
          }

          const stagePrefix = stageMessage.split(":")[0] ?? stageMessage;
          if (
            stagePrefix !== lastLoggedStagePrefix ||
            progress - lastLoggedProgress >= 5 ||
            progress >= 100
          ) {
            lastLoggedProgress = progress;
            lastLoggedStagePrefix = stagePrefix;
            logger.info("Job progress", {
              jobId: job.id,
              projectId: job.project_id,
              pool: job.pool,
              jobType: job.type,
              progress,
              stage: stageMessage,
            });
          }
        },
      });
      this.repo.markSucceeded(job.id);
      logger.info("Job succeeded", {
        jobId: job.id,
        projectId: job.project_id,
        pool: job.pool,
        jobType: job.type,
        durationMs: Date.now() - startedAt,
      });
      const finished = this.repo.findById(job.id);
      if (finished) this.emit("job:succeeded", finished);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const nonRetryable = isNonRetryableError(err);
      const updated = this.repo.markFailedOrRetry(
        job,
        msg,
        Date.now(),
        this.baseBackoffMs,
        { forceFail: nonRetryable },
      );
      if (updated.status === "queued") {
        logger.warn("Job failed, scheduling retry", {
          jobId: job.id,
          projectId: job.project_id,
          pool: job.pool,
          jobType: job.type,
          attempt: job.attempts,
          maxAttempts: job.max_attempts,
          error: msg,
        });
      } else {
        logger.error("Job failed", {
          jobId: job.id,
          projectId: job.project_id,
          pool: job.pool,
          jobType: job.type,
          attempt: job.attempts,
          maxAttempts: job.max_attempts,
          nonRetryable,
          error: msg,
        });
      }
      this.emit(updated.status === "queued" ? "job:queued" : "job:failed", updated);
    } finally {
      clearInterval(hbTimer);
    }
  }
}
