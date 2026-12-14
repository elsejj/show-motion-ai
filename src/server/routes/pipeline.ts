import { mkdir } from "node:fs/promises";
import path from "node:path";
import type { ProjectMeta, SceneType } from "../../shared/ir/types";
import type { AppContext } from "../app-context";
import { hydrateSingleScene } from "../services/scene-hydrator";
import {
  rewriteScene,
  type GenerateTextMaterial,
  type GenerateUploadedAsset,
} from "../services/script-generator";

function sanitizeMaterialFilename(rawName: string, index: number): string {
  const base = path.basename(rawName.trim() || `material_${index + 1}.txt`);
  const safe = base.replace(/[/\\:*?"<>|\x00-\x1f]/g, "_").replace(/^\.+/, "");
  return safe || `material_${index + 1}.txt`;
}

export async function handleGenerateProject(
  ctx: AppContext,
  idOrSlug: string,
  req: Request,
): Promise<Response> {
  const project = ctx.resolveProject(idOrSlug);
  if (!project) {
    return Response.json({ error: "Project not found" }, { status: 404 });
  }

  const body = (await req.json().catch(() => ({}))) as {
    outline?: string;
    meta?: Partial<ProjectMeta>;
    materials?: GenerateTextMaterial[];
    uploadedAssets?: GenerateUploadedAsset[];
    autoHydrate?: boolean;
    autoRender?: boolean;
  };

  if (body.outline !== undefined) {
    await ctx.workspace.writeSourceMarkdown(project.slug, body.outline);
  }

  const materials = Array.isArray(body.materials)
    ? body.materials.filter(
        (m): m is GenerateTextMaterial =>
          Boolean(m) && typeof m.name === "string" && typeof m.content === "string",
      )
    : undefined;

  if (materials && materials.length > 0) {
    const materialsDir = path.join(
      ctx.workspace.getProjectSubPaths(project.slug).dir,
      "materials",
    );
    await mkdir(materialsDir, { recursive: true });
    for (let i = 0; i < materials.length; i++) {
      const m = materials[i]!;
      const safeName = sanitizeMaterialFilename(m.name, i);
      await ctx.workspace.atomicWriteText(
        path.join(materialsDir, safeName),
        m.content,
      );
    }
  }

  const uploadedAssets = Array.isArray(body.uploadedAssets)
    ? body.uploadedAssets.filter(
        (a): a is GenerateUploadedAsset =>
          Boolean(a) &&
          typeof a.uploadId === "string" &&
          typeof a.originalName === "string",
      )
    : undefined;

  const job = await ctx.queue.enqueue({
    projectId: project.id,
    pool: "io",
    type: "generate",
    payload: {
      outline: body.outline,
      metaOverrides: body.meta,
      materials,
      uploadedAssets,
      autoHydrate: body.autoHydrate ?? false,
      autoRender: body.autoRender ?? false,
    },
  });

  return Response.json({ jobId: job.id }, { status: 202 });
}

export async function handleRewriteScene(
  ctx: AppContext,
  idOrSlug: string,
  sceneId: string,
  req: Request,
): Promise<Response> {
  const project = ctx.resolveProject(idOrSlug);
  if (!project) {
    return Response.json({ error: "Project not found" }, { status: 404 });
  }

  const body = (await req.json().catch(() => ({}))) as {
    instruction?: string;
    targetType?: SceneType;
  };
  if (!body.instruction?.trim()) {
    return Response.json(
      { error: "instruction is required" },
      { status: 400 },
    );
  }

  const draftRead = await ctx.workspace.readDraftIR(project.slug);
  if (!draftRead) {
    return Response.json(
      { error: "draft.ir.json not found" },
      { status: 404 },
    );
  }

  const sceneIndex = draftRead.draftIR.scenes.findIndex(
    (s) => s.id === sceneId,
  );
  if (sceneIndex < 0) {
    return Response.json(
      { error: `Scene "${sceneId}" not found` },
      { status: 404 },
    );
  }

  const result = await rewriteScene({
    draftIR: draftRead.draftIR,
    sceneIndex,
    instruction: body.instruction.trim(),
    targetType: body.targetType,
    llm: ctx.llmProvider,
  });

  return Response.json({
    scene: result.scene,
    valid: result.validation.valid,
    issues: result.validation.issues,
    healAttempts: result.healAttempts,
  });
}

export async function handleHydrateScene(
  ctx: AppContext,
  idOrSlug: string,
  sceneId: string,
  url: URL,
  req: Request,
): Promise<Response> {
  const project = ctx.resolveProject(idOrSlug);
  if (!project) {
    return Response.json({ error: "Project not found" }, { status: 404 });
  }

  const body = (await req.json().catch(() => ({}))) as {
    force?: boolean;
    sync?: boolean;
  };
  const isSync = url.searchParams.get("sync") === "true" || body.sync === true;

  if (isSync) {
    const draftRead = await ctx.workspace.readDraftIR(project.slug);
    if (!draftRead) {
      return Response.json(
        { error: "draft.ir.json not found" },
        { status: 404 },
      );
    }
    const sceneIndex = draftRead.draftIR.scenes.findIndex(
      (s) => s.id === sceneId,
    );
    if (sceneIndex < 0) {
      return Response.json(
        { error: `Scene "${sceneId}" not found` },
        { status: 404 },
      );
    }

    const res = await hydrateSingleScene(
      {
        config: ctx.config,
        workspace: ctx.workspace,
        storage: ctx.storage,
        cacheRepo: ctx.cacheRepo,
        uploadRepo: ctx.uploadRepo,
        ttsProvider: ctx.ttsProvider,
        aligner: ctx.aligner,
        imageProvider: ctx.imageProvider,
      },
      {
        projectId: project.id,
        projectSlug: project.slug,
        draftIR: draftRead.draftIR,
        sceneIndex,
        force: body.force ?? false,
      },
    );

    return Response.json(res, { status: 200 });
  }

  const job = await ctx.queue.enqueue({
    projectId: project.id,
    pool: "io",
    type: "hydrate_scene",
    payload: { sceneId, force: body.force ?? false },
  });

  return Response.json({ jobId: job.id }, { status: 202 });
}

export async function handleHydrateProject(
  ctx: AppContext,
  idOrSlug: string,
  req: Request,
): Promise<Response> {
  const project = ctx.resolveProject(idOrSlug);
  if (!project) {
    return Response.json({ error: "Project not found" }, { status: 404 });
  }

  const body = (await req.json().catch(() => ({}))) as {
    forceRefresh?: boolean;
    onlyFailed?: boolean;
    sceneIds?: string[];
    autoRender?: boolean;
    allowDegraded?: boolean;
  };

  const sceneIds = Array.isArray(body.sceneIds)
    ? body.sceneIds.filter((s): s is string => typeof s === "string" && s.length > 0)
    : undefined;

  const job = await ctx.queue.enqueue({
    projectId: project.id,
    pool: "io",
    type: "hydrate_all",
    payload: {
      forceRefresh: body.forceRefresh ?? false,
      onlyFailed: body.onlyFailed ?? false,
      ...(sceneIds && sceneIds.length > 0 ? { sceneIds } : {}),
      autoRender: body.autoRender ?? false,
      allowDegraded: body.allowDegraded ?? false,
    },
  });

  return Response.json({ jobId: job.id }, { status: 202 });
}

export async function handleRenderProject(
  ctx: AppContext,
  idOrSlug: string,
  req?: Request,
): Promise<Response> {
  const project = ctx.resolveProject(idOrSlug);
  if (!project) {
    return Response.json({ error: "Project not found" }, { status: 404 });
  }

  const body = req
    ? ((await req.json().catch(() => ({}))) as { allowDegraded?: boolean })
    : {};

  const job = await ctx.queue.enqueue({
    projectId: project.id,
    pool: "render",
    type: "render",
    payload: {
      allowDegraded: Boolean(body.allowDegraded),
    },
  });

  return Response.json({ jobId: job.id }, { status: 202 });
}

export async function handleRetryProject(
  ctx: AppContext,
  idOrSlug: string,
): Promise<Response> {
  const project = ctx.resolveProject(idOrSlug);
  if (!project) {
    return Response.json({ error: "Project not found" }, { status: 404 });
  }

  const jobs = ctx.jobRepo.listByProject(project.id);
  const active = jobs.find(
    (j) => j.status === "queued" || j.status === "running",
  );
  if (active) {
    return Response.json(
      { error: "A job is already active for this project", jobId: active.id },
      { status: 409 },
    );
  }

  const targetJob =
    jobs.find((j) => j.status === "failed" || j.status === "cancelled") ??
    jobs[0];

  let job;
  if (targetJob) {
    let payload: Record<string, unknown> = {};
    try {
      const parsed = JSON.parse(targetJob.payload_json) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        payload = parsed as Record<string, unknown>;
      }
    } catch {
      payload = {};
    }

    job = await ctx.queue.enqueue({
      projectId: project.id,
      batchId: targetJob.batch_id,
      pool: targetJob.pool,
      type: targetJob.type,
      payload,
    });
  } else {
    const draftRead = await ctx.workspace.readDraftIR(project.slug);
    job = await ctx.queue.enqueue(
      draftRead
        ? {
            projectId: project.id,
            pool: "render",
            type: "render",
            payload: {},
          }
        : {
            projectId: project.id,
            pool: "io",
            type: "generate",
            payload: { autoHydrate: false, autoRender: false },
          },
    );
  }

  return Response.json(
    { jobId: job.id, jobType: job.type, pool: job.pool },
    { status: 202 },
  );
}
