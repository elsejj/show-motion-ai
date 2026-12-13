import type { ProjectMeta } from "../../shared/ir/types";
import type { AppContext } from "../app-context";
import type { BatchRow, JobRow, ProjectRow } from "../db/repositories";

export interface BatchItemInput {
  title: string;
  slug?: string;
  sourceInput: string;
  meta?: Partial<ProjectMeta>;
}

export interface SubmitBatchInput {
  name: string;
  autoRender: boolean;
  items: BatchItemInput[];
}

export interface BatchDetailItem {
  seq: number;
  project: ProjectRow | null;
  latestJob: JobRow | null;
}

export interface BatchDetail {
  batch: BatchRow;
  progress: number;
  completedCount: number;
  failedCount: number;
  items: BatchDetailItem[];
}

export async function submitBatch(
  ctx: AppContext,
  input: SubmitBatchInput,
): Promise<{
  batchId: string;
  projectIds: string[];
  jobIds: string[];
}> {
  if (!input.items || input.items.length === 0) {
    throw new Error("Batch requires at least one item");
  }

  const batchId = `batch_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const projectIds: string[] = [];
  const jobIds: string[] = [];

  for (const item of input.items) {
    const projectId = `proj_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
    const { meta } = await ctx.workspace.createProjectDir({
      id: projectId,
      title: item.title,
      slug: item.slug,
      sourceMarkdown: item.sourceInput,
      status: "draft",
    });

    ctx.projectRepo.upsert({
      id: meta.id,
      slug: meta.slug,
      dir_path: `projects/${meta.slug}`,
      title: meta.title,
      status: meta.status,
      draft_mtime_ms: null,
      validation_issues_json: "[]",
      output_video_path: null,
      output_srt_path: null,
      render_version: 0,
      error_message: null,
      created_at: meta.createdAt,
      updated_at: meta.updatedAt,
    });

    projectIds.push(meta.id);
  }

  ctx.batchRepo.create(
    {
      id: batchId,
      name: input.name,
      total_count: input.items.length,
      auto_render: input.autoRender ? 1 : 0,
      created_at: Date.now(),
    },
    projectIds,
  );

  for (let i = 0; i < input.items.length; i++) {
    const item = input.items[i]!;
    const projectId = projectIds[i]!;
    const job = await ctx.queue.enqueue({
      projectId,
      batchId,
      pool: "io",
      type: "generate",
      payload: {
        outline: item.sourceInput,
        metaOverrides: item.meta,
        autoHydrate: true,
        autoRender: input.autoRender,
      },
    });
    jobIds.push(job.id);
  }

  return { batchId, projectIds, jobIds };
}

export function getBatchDetail(
  ctx: AppContext,
  batchId: string,
): BatchDetail | null {
  const batch = ctx.batchRepo.findById(batchId);
  if (!batch) return null;

  const batchItems = ctx.batchRepo.listItems(batchId);
  const allJobs = ctx.jobRepo.listByBatch(batchId);

  const items: BatchDetailItem[] = batchItems.map((bi) => {
    const project = ctx.projectRepo.findById(bi.project_id);
    const projectJobs = allJobs.filter((j) => j.project_id === bi.project_id);
    const latestJob = projectJobs.at(-1) ?? null;
    return {
      seq: bi.seq,
      project,
      latestJob,
    };
  });

  let completedCount = 0;
  let failedCount = 0;
  let progressSum = 0;

  for (const it of items) {
    const st = it.project?.status;
    if (st === "completed" || (!batch.auto_render && st === "hydrated")) {
      completedCount += 1;
      progressSum += 100;
    } else if (st === "failed" || st === "validation_failed") {
      failedCount += 1;
      progressSum += it.latestJob?.progress ?? 0;
    } else {
      progressSum += it.latestJob?.progress ?? 0;
    }
  }

  const progress =
    items.length > 0 ? Math.round(progressSum / items.length) : 100;

  return {
    batch,
    progress,
    completedCount,
    failedCount,
    items,
  };
}
