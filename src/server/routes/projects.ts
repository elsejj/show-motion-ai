import { computeSceneContentHash } from "../../shared/hydration/canonical-hash";
import { createDefaultMeta, createDefaultScene } from "../../shared/ir/defaults";
import type { DraftIR, ProjectMeta } from "../../shared/ir/types";
import { validateDraftIR } from "../../shared/validator/validate";
import type { AppContext } from "../app-context";

export async function handleListProjects(
  ctx: AppContext,
  url: URL,
): Promise<Response> {
  const statusFilter = url.searchParams.get("status");
  const limit = Math.max(
    1,
    Math.min(200, Number(url.searchParams.get("limit") ?? 50) || 50),
  );
  const offset = Math.max(
    0,
    Number(url.searchParams.get("offset") ?? 0) || 0,
  );

  let rows = ctx.projectRepo.listAll();
  if (statusFilter) {
    rows = rows.filter((r) => r.status === statusFilter);
  }

  const total = rows.length;
  const paged = rows.slice(offset, offset + limit);
  return Response.json({
    projects: paged,
    total,
    limit,
    offset,
  });
}

export async function handleValidateDraftIR(req: Request): Promise<Response> {
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const payload =
    rawBody &&
    typeof rawBody === "object" &&
    !Array.isArray(rawBody) &&
    "draftIR" in rawBody &&
    !("schemaVersion" in rawBody) &&
    !("meta" in rawBody) &&
    !("scenes" in rawBody)
      ? (rawBody as { draftIR: unknown }).draftIR
      : rawBody;

  const result = validateDraftIR(payload);
  return Response.json(result);
}

export async function handleCreateProject(
  ctx: AppContext,
  req: Request,
): Promise<Response> {
  const rawBody = (await req.json().catch(() => null)) as
    | Record<string, unknown>
    | null;
  if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const isRawDraftIR =
    !("draftIR" in rawBody) &&
    ("schemaVersion" in rawBody || "scenes" in rawBody);

  const body = isRawDraftIR
    ? ({ draftIR: rawBody as unknown as DraftIR } as {
        title?: string;
        slug?: string;
        sourceInput?: string;
        meta?: Partial<ProjectMeta>;
        draftIR?: DraftIR;
      })
    : (rawBody as {
        title?: string;
        slug?: string;
        sourceInput?: string;
        meta?: Partial<ProjectMeta>;
        draftIR?: DraftIR;
      });

  const draftMetaTitle =
    body.draftIR &&
    typeof body.draftIR === "object" &&
    body.draftIR.meta &&
    typeof body.draftIR.meta === "object" &&
    typeof body.draftIR.meta.title === "string"
      ? body.draftIR.meta.title.trim()
      : "";

  const title = body.title?.trim() || draftMetaTitle;
  if (!title) {
    return Response.json(
      { error: "title is required (or provide draftIR.meta.title)" },
      { status: 400 },
    );
  }

  const sourceMarkdown = body.sourceInput ?? `# ${title}\n`;
  let initialDraft = body.draftIR;
  if (!initialDraft && body.meta) {
    initialDraft = {
      schemaVersion: "1.0",
      meta: createDefaultMeta({ title, ...body.meta }),
      scenes: [createDefaultScene("cover", "s1_cover")],
    };
  }

  const validation = initialDraft ? validateDraftIR(initialDraft) : null;
  const status = initialDraft
    ? validation?.valid
      ? "ready_for_review"
      : "validation_failed"
    : "draft";

  const id = `proj_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const { meta, draftMtimeMs } = await ctx.workspace.createProjectDir({
    id,
    title,
    slug: body.slug,
    sourceMarkdown,
    draftIR: initialDraft,
    status,
  });

  if (validation && !validation.valid) {
    await ctx.workspace.writeProjectMeta(meta.slug, {
      ...meta,
      validationIssues: validation.issues,
    });
  }

  const row = {
    id: meta.id,
    slug: meta.slug,
    dir_path: `projects/${meta.slug}`,
    title: meta.title,
    status: meta.status,
    draft_mtime_ms: draftMtimeMs,
    validation_issues_json: JSON.stringify(validation?.issues ?? []),
    output_video_path: null,
    output_srt_path: null,
    render_version: 0,
    error_message: null,
    created_at: meta.createdAt,
    updated_at: meta.updatedAt,
  };
  ctx.projectRepo.upsert(row);

  return Response.json(
    {
      project: row,
      draftIR: initialDraft ?? null,
      validation: validation ?? { valid: true, issues: [] },
    },
    { status: 201 },
  );
}

export async function handleGetProject(
  ctx: AppContext,
  idOrSlug: string,
): Promise<Response> {
  let project = ctx.resolveProject(idOrSlug);
  if (!project) {
    return Response.json({ error: "Project not found" }, { status: 404 });
  }

  const draftRead = await ctx.workspace.readDraftIR(project.slug);
  let validationIssues = project.validation_issues_json
    ? JSON.parse(project.validation_issues_json)
    : [];

  // Detect external edits via mtimeMs
  if (draftRead && draftRead.mtimeMs !== project.draft_mtime_ms) {
    const val = validateDraftIR(draftRead.draftIR);
    validationIssues = val.issues;
    const nextStatus = val.valid ? "ready_for_review" : "validation_failed";
    const nextTitle = draftRead.draftIR.meta.title || project.title;
    ctx.projectRepo.updateDraftSync(
      project.id,
      nextTitle,
      draftRead.mtimeMs,
      JSON.stringify(val.issues),
      nextStatus,
    );
    const diskMeta = await ctx.workspace.readProjectMeta(project.slug);
    if (diskMeta) {
      await ctx.workspace.writeProjectMeta(project.slug, {
        ...diskMeta,
        title: nextTitle,
        status: nextStatus,
        validationIssues: val.issues,
        updatedAt: Date.now(),
      });
    }
    project = ctx.projectRepo.findById(project.id) ?? project;
  }

  const [sourceMarkdown, hydratedScenes, finalIR] = await Promise.all([
    ctx.workspace.readSourceMarkdown(project.slug),
    ctx.workspace.readHydratedScenes(project.slug),
    ctx.workspace.readFinalIR(project.slug),
  ]);
  const jobs = ctx.jobRepo.listByProject(project.id);

  return Response.json({
    project,
    sourceMarkdown: sourceMarkdown ?? "",
    draftIR: draftRead?.draftIR ?? null,
    hydratedScenes,
    finalIR,
    jobs,
    validationIssues,
  });
}

export async function handleGetProjectFiles(
  ctx: AppContext,
  idOrSlug: string,
): Promise<Response> {
  const project = ctx.resolveProject(idOrSlug);
  if (!project) {
    return Response.json({ error: "Project not found" }, { status: 404 });
  }

  const files = await ctx.workspace.listProjectFiles(project.slug);
  return Response.json(files);
}

export async function handlePatchProjectDraft(
  ctx: AppContext,
  idOrSlug: string,
  req: Request,
): Promise<Response> {
  const project = ctx.resolveProject(idOrSlug);
  if (!project) {
    return Response.json({ error: "Project not found" }, { status: 404 });
  }

  const body = (await req.json().catch(() => ({}))) as {
    draftIR?: DraftIR;
  };
  if (!body.draftIR) {
    return Response.json({ error: "draftIR is required" }, { status: 400 });
  }

  const validation = validateDraftIR(body.draftIR);
  const mtimeMs = await ctx.workspace.writeDraftIR(project.slug, body.draftIR);

  const sceneHashes: Record<string, string> = {};
  if (Array.isArray(body.draftIR.scenes)) {
    await Promise.all(
      body.draftIR.scenes.map(async (scene) => {
        if (scene?.id) {
          sceneHashes[scene.id] = await computeSceneContentHash(
            body.draftIR!.meta,
            scene,
          );
        }
      }),
    );
  }

  const nextTitle = body.draftIR.meta?.title || project.title;
  const nextStatus = validation.valid ? "ready_for_review" : "validation_failed";

  ctx.projectRepo.updateDraftSync(
    project.id,
    nextTitle,
    mtimeMs,
    JSON.stringify(validation.issues),
    nextStatus,
  );

  const diskMeta = await ctx.workspace.readProjectMeta(project.slug);
  if (diskMeta) {
    await ctx.workspace.writeProjectMeta(project.slug, {
      ...diskMeta,
      title: nextTitle,
      status: nextStatus,
      validationIssues: validation.issues,
      updatedAt: Date.now(),
    });
  }

  return Response.json({
    draftIR: body.draftIR,
    valid: validation.valid,
    issues: validation.issues,
    sceneHashes,
    status: nextStatus,
  });
}

export async function handleDeleteProject(
  ctx: AppContext,
  idOrSlug: string,
): Promise<Response> {
  const project = ctx.resolveProject(idOrSlug);
  if (!project) {
    return Response.json({ error: "Project not found" }, { status: 404 });
  }

  await ctx.workspace.deleteProjectDir(project.slug);
  ctx.projectRepo.deleteById(project.id);
  return new Response(null, { status: 204 });
}
