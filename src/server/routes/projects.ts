import { computeSceneContentHash } from "../../shared/hydration/canonical-hash";
import { createDefaultMeta, createDefaultScene } from "../../shared/ir/defaults";
import type { DraftIR, ProjectMeta } from "../../shared/ir/types";
import { validateDraftIR } from "../../shared/validator/validate";
import type { AppContext } from "../app-context";
import { extractProjectZipBundle, ZipArchiveError } from "../utils/zip";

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

interface ParsedCreateProjectInput {
  title?: string;
  slug?: string;
  sourceInput?: string;
  meta?: Partial<ProjectMeta>;
  brandKitId?: string;
  draftIR?: DraftIR;
  assets?: Array<{ relPath: string; bytes: Uint8Array }>;
}

function extractDraftMetaTitle(draftIR: unknown): string {
  if (!draftIR || typeof draftIR !== "object" || Array.isArray(draftIR)) {
    return "";
  }
  const meta = (draftIR as { meta?: unknown }).meta;
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) {
    return "";
  }
  const title = (meta as { title?: unknown }).title;
  return typeof title === "string" ? title.trim() : "";
}

function sanitizeOptionalSlug(rawSlug: string | undefined): string | undefined {
  const trimmed = rawSlug?.trim();
  if (!trimmed) return undefined;
  if (
    trimmed.includes("/") ||
    trimmed.includes("\\") ||
    trimmed.includes("..") ||
    trimmed.includes("\0")
  ) {
    throw new Error("Invalid project slug");
  }
  return trimmed;
}

async function parseCreateProjectInput(
  req: Request,
): Promise<ParsedCreateProjectInput | Response> {
  const contentType = (req.headers.get("content-type") ?? "").toLowerCase();

  if (contentType.includes("multipart/form-data")) {
    let formData: FormData;
    try {
      formData = await req.formData();
    } catch {
      return Response.json({ error: "Invalid multipart/form-data" }, { status: 400 });
    }

    const candidateFile =
      formData.get("file") ?? formData.get("zip") ?? formData.get("archive");
    let zipFile: File | null = candidateFile instanceof File ? candidateFile : null;
    if (!zipFile) {
      for (const value of formData.values() as Iterable<unknown>) {
        if (value instanceof File) {
          zipFile = value;
          break;
        }
      }
    }

    if (!zipFile) {
      return Response.json(
        { error: "Missing ZIP file field ('file' / 'zip' / 'archive')" },
        { status: 400 },
      );
    }

    const bytes = new Uint8Array(await zipFile.arrayBuffer());
    const bundle = extractProjectZipBundle(bytes);
    const titleField = formData.get("title");
    const slugField = formData.get("slug");
    const sourceField = formData.get("sourceInput");

    return {
      title: typeof titleField === "string" ? titleField : undefined,
      slug: typeof slugField === "string" ? slugField : undefined,
      sourceInput:
        typeof sourceField === "string" ? sourceField : bundle.sourceMarkdown,
      draftIR: bundle.draftIR,
      assets: bundle.assets,
    };
  }

  if (
    contentType.includes("application/zip") ||
    contentType.includes("application/x-zip-compressed") ||
    contentType.includes("application/octet-stream")
  ) {
    const bytes = new Uint8Array(await req.arrayBuffer());
    const bundle = extractProjectZipBundle(bytes);
    const url = new URL(req.url);
    return {
      title: url.searchParams.get("title") ?? undefined,
      slug: url.searchParams.get("slug") ?? undefined,
      sourceInput: url.searchParams.get("sourceInput") ?? bundle.sourceMarkdown,
      draftIR: bundle.draftIR,
      assets: bundle.assets,
    };
  }

  const rawBody = (await req.json().catch(() => null)) as
    | Record<string, unknown>
    | null;
  if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const isRawDraftIR =
    !("draftIR" in rawBody) &&
    ("schemaVersion" in rawBody || "scenes" in rawBody);

  return isRawDraftIR
    ? { draftIR: rawBody as unknown as DraftIR }
    : (rawBody as ParsedCreateProjectInput);
}

export async function handleCreateProject(
  ctx: AppContext,
  req: Request,
): Promise<Response> {
  let body: ParsedCreateProjectInput;
  try {
    const parsed = await parseCreateProjectInput(req);
    if (parsed instanceof Response) return parsed;
    body = parsed;
  } catch (err) {
    if (err instanceof ZipArchiveError) {
      return Response.json({ error: err.message }, { status: 400 });
    }
    throw err;
  }

  let slugOverride: string | undefined;
  try {
    slugOverride = sanitizeOptionalSlug(body.slug);
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : "Invalid slug" },
      { status: 400 },
    );
  }

  const title = body.title?.trim() || extractDraftMetaTitle(body.draftIR);
  if (!title) {
    return Response.json(
      { error: "title is required (or provide draftIR.meta.title)" },
      { status: 400 },
    );
  }

  const sourceMarkdown = body.sourceInput ?? `# ${title}\n`;

  let presetTheme: ProjectMeta["theme"] | undefined;
  let presetBrandKit: ProjectMeta["brandKit"] | undefined;
  if (body.brandKitId) {
    let preset;
    try {
      preset = await ctx.workspace.getBrandKit(body.brandKitId);
    } catch (err) {
      return Response.json(
        { error: err instanceof Error ? err.message : "Invalid brandKitId" },
        { status: 400 },
      );
    }
    if (!preset) {
      return Response.json(
        { error: `Brand kit "${body.brandKitId}" not found` },
        { status: 404 },
      );
    }
    presetTheme = preset.theme;
    presetBrandKit = structuredClone(preset.brandKit);
  }

  let initialDraft = body.draftIR;
  if (!initialDraft && (body.meta || presetBrandKit || presetTheme)) {
    const mergedBrandKit =
      body.meta?.brandKit ??
      (presetBrandKit ? structuredClone(presetBrandKit) : undefined);
    initialDraft = {
      schemaVersion: "1.0",
      meta: createDefaultMeta({
        title,
        ...(presetTheme ? { theme: presetTheme } : {}),
        ...body.meta,
        ...(mergedBrandKit ? { brandKit: mergedBrandKit } : {}),
      }),
      scenes: [createDefaultScene("cover", "s1_cover")],
    };
  } else if (initialDraft && presetBrandKit && !initialDraft.meta.brandKit) {
    initialDraft = {
      ...initialDraft,
      meta: {
        ...initialDraft.meta,
        brandKit: structuredClone(presetBrandKit),
      },
    };
  }

  const validation = initialDraft ? validateDraftIR(initialDraft) : null;
  const status = initialDraft
    ? validation?.valid
      ? "ready_for_review"
      : "validation_failed"
    : "draft";

  const id = `proj_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const { meta, draftMtimeMs: initialMtimeMs } = await ctx.workspace.createProjectDir({
    id,
    title,
    slug: slugOverride,
    sourceMarkdown,
    draftIR: initialDraft,
    status,
  });
  let draftMtimeMs = initialMtimeMs;

  if (initialDraft?.meta.brandKit) {
    const snapshottedBrandKit = await ctx.workspace.snapshotBrandKitForProject(
      meta.slug,
      initialDraft.meta.brandKit,
    );
    initialDraft = {
      ...initialDraft,
      meta: {
        ...initialDraft.meta,
        brandKit: snapshottedBrandKit,
      },
    };
    draftMtimeMs = await ctx.workspace.writeDraftIR(meta.slug, initialDraft);
  }

  const importedAssets: string[] = [];
  if (body.assets && body.assets.length > 0) {
    try {
      for (const asset of body.assets) {
        const targetAbs = await ctx.workspace.resolveSafeWorkspacePath(
          `projects/${meta.slug}/${asset.relPath}`,
        );
        await ctx.workspace.atomicWriteBytes(targetAbs, asset.bytes);
        importedAssets.push(asset.relPath);
      }
    } catch (err) {
      await ctx.workspace.deleteProjectDir(meta.slug);
      return Response.json(
        {
          error:
            err instanceof Error ? err.message : "Failed to write project assets",
        },
        { status: 400 },
      );
    }
  }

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
      ...(importedAssets.length > 0 ? { assets: importedAssets } : {}),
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
