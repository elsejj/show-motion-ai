import type { AppContext } from "../app-context";
import {
  type BatchItemInput,
  getBatchDetail,
  submitBatch,
} from "../services/batch-service";

export async function handleCreateBatch(
  ctx: AppContext,
  req: Request,
): Promise<Response> {
  const body = (await req.json().catch(() => ({}))) as {
    name?: string;
    autoRender?: boolean;
    items?: BatchItemInput[];
  };

  if (!Array.isArray(body.items) || body.items.length === 0) {
    return Response.json(
      { error: "items array is required and must be non-empty" },
      { status: 400 },
    );
  }

  for (const item of body.items) {
    if (!item.title?.trim() || !item.sourceInput?.trim()) {
      return Response.json(
        { error: "Each batch item requires title and sourceInput" },
        { status: 400 },
      );
    }
  }

  const res = await submitBatch(ctx, {
    name: body.name?.trim() || `Batch ${new Date().toISOString().slice(0, 16)}`,
    autoRender: body.autoRender ?? true,
    items: body.items,
  });

  return Response.json(res, { status: 202 });
}

export async function handleListBatches(ctx: AppContext): Promise<Response> {
  const batches = ctx.batchRepo
    .listAll()
    .map((b) => getBatchDetail(ctx, b.id))
    .filter(Boolean);
  return Response.json({ batches });
}

export async function handleGetBatch(
  ctx: AppContext,
  batchId: string,
): Promise<Response> {
  const detail = getBatchDetail(ctx, batchId);
  if (!detail) {
    return Response.json({ error: "Batch not found" }, { status: 404 });
  }
  return Response.json(detail);
}

export async function handleGetJob(
  ctx: AppContext,
  jobId: string,
): Promise<Response> {
  const job = ctx.jobRepo.findById(jobId);
  if (!job) {
    return Response.json({ error: "Job not found" }, { status: 404 });
  }
  let details: Record<string, unknown> | null = null;
  if (job.details_json) {
    try {
      details = JSON.parse(job.details_json) as Record<string, unknown>;
    } catch {}
  }
  return Response.json({
    ...job,
    ...(details ? { details } : {}),
  });
}

export async function handleCancelJob(
  ctx: AppContext,
  jobId: string,
): Promise<Response> {
  const cancelled = await ctx.queue.cancel(jobId);
  if (!cancelled) {
    const existing = ctx.jobRepo.findById(jobId);
    if (!existing) {
      return Response.json({ error: "Job not found" }, { status: 404 });
    }
    return Response.json(
      { cancelled: false, status: existing.status },
      { status: 409 },
    );
  }
  return Response.json({ cancelled: true });
}
