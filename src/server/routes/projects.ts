import path from "node:path";
import { computeSceneContentHash } from "../../shared/hydration/canonical-hash";
import { estimateDeckMetrics } from "../../shared/hydration/estimate";
import { normalizeRelativeAssetPath } from "../../shared/ir/asset-path";
import { createDefaultMeta, createDefaultScene } from "../../shared/ir/defaults";
import { draftSceneSchema, projectMetaSchema } from "../../shared/ir/schemas";
import type { DraftIR, DraftScene, ProjectMeta } from "../../shared/ir/types";
import {
  analyzeDraftIR,
  collectDeckWarnings,
  validateDraftIR,
} from "../../shared/validator/validate";
import type { AppContext } from "../app-context";
import { deriveProjectCopy } from "../services/project-deriver";
import { resolveLocalPreviewMap } from "../services/scene-hydrator";
import { checkDraftSemanticConsistency } from "../services/semantic-checker";
import { extractProjectZipBundle, ZipArchiveError } from "../utils/zip";

export interface LocalAssetWarning {
  sceneId: string;
  assetId: string;
  message: string;
}

export async function collectLocalUploadWarnings(
  ctx: AppContext,
  projectSlug: string,
  draftIR: DraftIR,
): Promise<LocalAssetWarning[]> {
  const warnings: LocalAssetWarning[] = [];
  for (const scene of draftIR.scenes) {
    for (const asset of scene.assets ?? []) {
      if (asset.kind !== "local-upload") continue;
      if (asset.uploadId) {
        const upload = ctx.uploadRepo.findById(asset.uploadId);
        if (!upload) {
          warnings.push({
            sceneId: scene.id,
            assetId: asset.id,
            message: `Upload "${asset.uploadId}" not found`,
          });
          continue;
        }
        const absUpload = path.resolve(ctx.workspace.workspaceDir, upload.file_path);
        if (!(await Bun.file(absUpload).exists())) {
          warnings.push({
            sceneId: scene.id,
            assetId: asset.id,
            message: `Uploaded file missing at ${upload.file_path}`,
          });
        }
      } else if (asset.path) {
        const normalized = normalizeRelativeAssetPath(asset.path);
        if (!normalized) {
          warnings.push({
            sceneId: scene.id,
            assetId: asset.id,
            message: `Invalid relative asset path "${asset.path}"`,
          });
          continue;
        }
        try {
          const absAsset = await ctx.workspace.resolveSafeWorkspacePath(
            `projects/${projectSlug}/${normalized}`,
          );
          if (!(await Bun.file(absAsset).exists())) {
            warnings.push({
              sceneId: scene.id,
              assetId: asset.id,
              message: `Local asset file missing at ${normalized}`,
            });
          }
        } catch (err) {
          warnings.push({
            sceneId: scene.id,
            assetId: asset.id,
            message:
              err instanceof Error
                ? err.message
                : `Forbidden asset path "${normalized}"`,
          });
        }
      }
    }
  }
  return warnings;
}

async function persistDraftAndSyncMeta(
  ctx: AppContext,
  project: { id: string; slug: string; title: string },
  draftIR: DraftIR,
) {
  const validation = validateDraftIR(draftIR);
  const mtimeMs = await ctx.workspace.writeDraftIR(project.slug, draftIR);

  const sceneHashes: Record<string, string> = {};
  if (Array.isArray(draftIR.scenes)) {
    await Promise.all(
      draftIR.scenes.map(async (scene) => {
        if (scene?.id) {
          sceneHashes[scene.id] = await computeSceneContentHash(
            draftIR.meta,
            scene,
          );
        }
      }),
    );
  }

  const nextTitle = draftIR.meta?.title || project.title;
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

  const [assetWarnings, localPreviewMap] = await Promise.all([
    collectLocalUploadWarnings(ctx, project.slug, draftIR),
    resolveLocalPreviewMap(ctx, project.slug, draftIR),
  ]);

  return {
    validation,
    sceneHashes,
    status: nextStatus,
    assetWarnings,
    localPreviewMap,
  };
}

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

  const result = analyzeDraftIR(payload);
  return Response.json(result);
}

export async function handleEstimateProject(
  ctx: AppContext,
  idOrSlug: string,
): Promise<Response> {
  const project = ctx.resolveProject(idOrSlug);
  if (!project) {
    return Response.json({ error: "Project not found" }, { status: 404 });
  }

  const draftRead = await ctx.workspace.readDraftIR(project.slug);
  if (!draftRead) {
    return Response.json({ error: "draft.ir.json not found" }, { status: 404 });
  }

  const validation = validateDraftIR(draftRead.draftIR);
  const hydratedScenes = await ctx.workspace.readHydratedScenes(project.slug);
  const estimate = estimateDeckMetrics(draftRead.draftIR, hydratedScenes);
  const warnings = collectDeckWarnings(draftRead.draftIR, estimate);

  return Response.json({
    valid: validation.valid,
    issues: validation.issues,
    warnings,
    estimate,
  });
}

export async function handleSemanticValidateDraft(
  ctx: AppContext,
  req: Request,
): Promise<Response> {
  const rawBody = (await req.json().catch(() => null)) as
    | Record<string, unknown>
    | null;
  if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const draftPayload =
    "draftIR" in rawBody &&
    !("schemaVersion" in rawBody) &&
    !("meta" in rawBody) &&
    !("scenes" in rawBody)
      ? rawBody.draftIR
      : rawBody;
  const useLLM =
    typeof rawBody.useLLM === "boolean" ? rawBody.useLLM : true;

  const result = await checkDraftSemanticConsistency({
    draftIR: draftPayload,
    llm: ctx.llmProvider,
    useLLM,
  });
  return Response.json(result);
}

export async function handleSemanticCheckProject(
  ctx: AppContext,
  idOrSlug: string,
  req: Request,
): Promise<Response> {
  const project = ctx.resolveProject(idOrSlug);
  if (!project) {
    return Response.json({ error: "Project not found" }, { status: 404 });
  }
  const draftRead = await ctx.workspace.readDraftIR(project.slug);
  if (!draftRead) {
    return Response.json({ error: "draft.ir.json not found" }, { status: 404 });
  }
  const body = (await req.json().catch(() => ({}))) as { useLLM?: boolean };
  const result = await checkDraftSemanticConsistency({
    draftIR: draftRead.draftIR,
    llm: ctx.llmProvider,
    useLLM: body.useLLM ?? true,
  });
  return Response.json(result);
}

export async function handleDeriveProject(
  ctx: AppContext,
  idOrSlug: string,
  req: Request,
): Promise<Response> {
  const project = ctx.resolveProject(idOrSlug);
  if (!project) {
    return Response.json({ error: "Project not found" }, { status: 404 });
  }

  const body = (await req.json().catch(() => ({}))) as {
    mode?: "portrait" | "teaser";
    title?: string;
    targetDurationSec?: number;
    sceneIds?: string[];
    portrait?: boolean;
    useLLM?: boolean;
  };

  if (body.mode !== "portrait" && body.mode !== "teaser") {
    return Response.json(
      { error: 'mode must be "portrait" or "teaser"' },
      { status: 400 },
    );
  }

  try {
    const result = await deriveProjectCopy(ctx, project, {
      mode: body.mode,
      title: body.title,
      targetDurationSec: body.targetDurationSec,
      sceneIds: Array.isArray(body.sceneIds) ? body.sceneIds : undefined,
      portrait: body.portrait,
      useLLM: body.useLLM,
    });
    return Response.json(result, { status: 201 });
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : "Failed to derive project" },
      { status: 400 },
    );
  }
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

  if (
    slugOverride &&
    (ctx.projectRepo.findBySlug(slugOverride) ||
      (await ctx.workspace.hasProjectDir(slugOverride)))
  ) {
    return Response.json(
      {
        error: `Project slug "${slugOverride}" already exists`,
        code: "E_SLUG_CONFLICT",
      },
      { status: 409 },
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

  const assetWarnings = initialDraft
    ? await collectLocalUploadWarnings(ctx, meta.slug, initialDraft)
    : [];

  return Response.json(
    {
      project: row,
      draftIR: initialDraft ?? null,
      validation: validation ?? { valid: true, issues: [] },
      ...(importedAssets.length > 0 ? { assets: importedAssets } : {}),
      ...(assetWarnings.length > 0 ? { assetWarnings } : {}),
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

  const [sourceMarkdown, hydratedScenes, finalIR, localPreviewMap] =
    await Promise.all([
      ctx.workspace.readSourceMarkdown(project.slug),
      ctx.workspace.readHydratedScenes(project.slug),
      ctx.workspace.readFinalIR(project.slug),
      draftRead?.draftIR
        ? resolveLocalPreviewMap(ctx, project.slug, draftRead.draftIR)
        : Promise.resolve({ assets: {} }),
    ]);
  const jobs = ctx.jobRepo.listByProject(project.id);

  return Response.json({
    project,
    sourceMarkdown: sourceMarkdown ?? "",
    draftIR: draftRead?.draftIR ?? null,
    hydratedScenes,
    finalIR,
    localPreviewMap,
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

  const { validation, sceneHashes, status, assetWarnings, localPreviewMap } =
    await persistDraftAndSyncMeta(ctx, project, body.draftIR);

  return Response.json({
    draftIR: body.draftIR,
    valid: validation.valid,
    issues: validation.issues,
    sceneHashes,
    status,
    localPreviewMap,
    ...(assetWarnings.length > 0 ? { assetWarnings } : {}),
  });
}

export async function handleGetProjectScene(
  ctx: AppContext,
  idOrSlug: string,
  sceneId: string,
): Promise<Response> {
  const project = ctx.resolveProject(idOrSlug);
  if (!project) {
    return Response.json({ error: "Project not found" }, { status: 404 });
  }

  const draftRead = await ctx.workspace.readDraftIR(project.slug);
  if (!draftRead) {
    return Response.json({ error: "draft.ir.json not found" }, { status: 404 });
  }

  const sceneIndex = draftRead.draftIR.scenes.findIndex((s) => s.id === sceneId);
  if (sceneIndex < 0) {
    return Response.json({ error: `Scene "${sceneId}" not found` }, { status: 404 });
  }

  const hydratedScenes = await ctx.workspace.readHydratedScenes(project.slug);
  const validation = validateDraftIR(draftRead.draftIR);
  const sceneIssues = validation.issues.filter(
    (iss) => iss.sceneId === sceneId || iss.sceneIndex === sceneIndex,
  );
  const assetWarnings = (
    await collectLocalUploadWarnings(ctx, project.slug, draftRead.draftIR)
  ).filter((w) => w.sceneId === sceneId);

  return Response.json({
    scene: draftRead.draftIR.scenes[sceneIndex]!,
    sceneIndex,
    totalScenes: draftRead.draftIR.scenes.length,
    hydratedScene: hydratedScenes[sceneId] ?? null,
    valid: sceneIssues.length === 0,
    issues: sceneIssues,
    ...(assetWarnings.length > 0 ? { assetWarnings } : {}),
  });
}

export async function handlePatchProjectScene(
  ctx: AppContext,
  idOrSlug: string,
  sceneId: string,
  req: Request,
): Promise<Response> {
  const project = ctx.resolveProject(idOrSlug);
  if (!project) {
    return Response.json({ error: "Project not found" }, { status: 404 });
  }

  const draftRead = await ctx.workspace.readDraftIR(project.slug);
  if (!draftRead) {
    return Response.json({ error: "draft.ir.json not found" }, { status: 404 });
  }

  const sceneIndex = draftRead.draftIR.scenes.findIndex((s) => s.id === sceneId);
  if (sceneIndex < 0) {
    return Response.json({ error: `Scene "${sceneId}" not found` }, { status: 404 });
  }

  const body = (await req.json().catch(() => null)) as
    | Record<string, unknown>
    | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const existing = draftRead.draftIR.scenes[sceneIndex]!;
  let candidate: unknown;
  if ("scene" in body && body.scene !== undefined) {
    candidate = body.scene;
  } else if (
    "type" in body &&
    typeof body.type === "string" &&
    body.type !== existing.type
  ) {
    candidate = { id: existing.id, ...body };
  } else {
    const patchContent =
      body.content && typeof body.content === "object" && !Array.isArray(body.content)
        ? {
            ...existing.content,
            ...(body.content as Record<string, unknown>),
          }
        : existing.content;
    candidate = {
      ...existing,
      ...body,
      content: patchContent,
    };
  }

  const parsedScene = draftSceneSchema.safeParse(candidate);
  if (!parsedScene.success) {
    return Response.json(
      {
        error: "Scene schema validation failed",
        issues: parsedScene.error.issues.map((iss) => ({
          code: "E_SCHEMA",
          sceneIndex,
          sceneId,
          fieldPath: iss.path.join(".") || "scene",
          message: iss.message,
        })),
      },
      { status: 400 },
    );
  }

  const nextScene = parsedScene.data as DraftScene;
  const nextScenes = [...draftRead.draftIR.scenes];
  nextScenes[sceneIndex] = nextScene;
  const nextDraft: DraftIR = {
    ...draftRead.draftIR,
    scenes: nextScenes,
  };

  const { validation, sceneHashes, status, assetWarnings, localPreviewMap } =
    await persistDraftAndSyncMeta(ctx, project, nextDraft);

  return Response.json({
    scene: nextScene,
    sceneIndex,
    valid: validation.valid,
    issues: validation.issues,
    sceneHashes,
    status,
    localPreviewMap,
    ...(assetWarnings.length > 0 ? { assetWarnings } : {}),
  });
}

export async function handleCreateProjectScene(
  ctx: AppContext,
  idOrSlug: string,
  req: Request,
): Promise<Response> {
  const project = ctx.resolveProject(idOrSlug);
  if (!project) {
    return Response.json({ error: "Project not found" }, { status: 404 });
  }

  const draftRead = await ctx.workspace.readDraftIR(project.slug);
  if (!draftRead) {
    return Response.json({ error: "draft.ir.json not found" }, { status: 404 });
  }

  const body = (await req.json().catch(() => null)) as
    | Record<string, unknown>
    | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const rawScene = "scene" in body ? body.scene : body;
  const parsedScene = draftSceneSchema.safeParse(rawScene);
  if (!parsedScene.success) {
    return Response.json(
      {
        error: "Scene schema validation failed",
        issues: parsedScene.error.issues.map((iss) => ({
          code: "E_SCHEMA",
          fieldPath: iss.path.join(".") || "scene",
          message: iss.message,
        })),
      },
      { status: 400 },
    );
  }

  const newScene = parsedScene.data as DraftScene;
  const nextScenes = [...draftRead.draftIR.scenes];
  const rawIdx = typeof body.index === "number" ? Math.floor(body.index) : nextScenes.length;
  const insertIndex = Math.max(0, Math.min(nextScenes.length, rawIdx));
  nextScenes.splice(insertIndex, 0, newScene);

  const nextDraft: DraftIR = {
    ...draftRead.draftIR,
    scenes: nextScenes,
  };
  const { validation, sceneHashes, status, assetWarnings } =
    await persistDraftAndSyncMeta(ctx, project, nextDraft);

  return Response.json(
    {
      scene: newScene,
      sceneIndex: insertIndex,
      totalScenes: nextScenes.length,
      valid: validation.valid,
      issues: validation.issues,
      sceneHashes,
      status,
      ...(assetWarnings.length > 0 ? { assetWarnings } : {}),
    },
    { status: 201 },
  );
}

export async function handleDeleteProjectScene(
  ctx: AppContext,
  idOrSlug: string,
  sceneId: string,
): Promise<Response> {
  const project = ctx.resolveProject(idOrSlug);
  if (!project) {
    return Response.json({ error: "Project not found" }, { status: 404 });
  }

  const draftRead = await ctx.workspace.readDraftIR(project.slug);
  if (!draftRead) {
    return Response.json({ error: "draft.ir.json not found" }, { status: 404 });
  }

  if (draftRead.draftIR.scenes.length <= 1) {
    return Response.json(
      { error: "Cannot delete the last remaining scene in a project" },
      { status: 400 },
    );
  }

  const sceneIndex = draftRead.draftIR.scenes.findIndex((s) => s.id === sceneId);
  if (sceneIndex < 0) {
    return Response.json({ error: `Scene "${sceneId}" not found` }, { status: 404 });
  }

  const nextScenes = draftRead.draftIR.scenes.filter((_, i) => i !== sceneIndex);
  const nextDraft: DraftIR = {
    ...draftRead.draftIR,
    scenes: nextScenes,
  };

  const { validation, sceneHashes, status } = await persistDraftAndSyncMeta(
    ctx,
    project,
    nextDraft,
  );

  return Response.json({
    deletedSceneId: sceneId,
    totalScenes: nextScenes.length,
    valid: validation.valid,
    issues: validation.issues,
    sceneHashes,
    status,
  });
}

export async function handlePatchProjectMeta(
  ctx: AppContext,
  idOrSlug: string,
  req: Request,
): Promise<Response> {
  const project = ctx.resolveProject(idOrSlug);
  if (!project) {
    return Response.json({ error: "Project not found" }, { status: 404 });
  }

  const draftRead = await ctx.workspace.readDraftIR(project.slug);
  if (!draftRead) {
    return Response.json({ error: "draft.ir.json not found" }, { status: 404 });
  }

  const body = (await req.json().catch(() => null)) as
    | Record<string, unknown>
    | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const metaPatch =
    "meta" in body && body.meta && typeof body.meta === "object" && !Array.isArray(body.meta)
      ? (body.meta as Partial<ProjectMeta>)
      : (body as Partial<ProjectMeta>);

  let nextMeta: ProjectMeta = {
    ...draftRead.draftIR.meta,
    ...metaPatch,
  };

  const parsedMeta = projectMetaSchema.safeParse(nextMeta);
  if (!parsedMeta.success) {
    return Response.json(
      {
        error: "Project meta schema validation failed",
        issues: parsedMeta.error.issues.map((iss) => ({
          code: "E_SCHEMA",
          fieldPath: `meta.${iss.path.join(".")}`,
          message: iss.message,
        })),
      },
      { status: 400 },
    );
  }

  nextMeta = parsedMeta.data as ProjectMeta;
  if (metaPatch.brandKit !== undefined && nextMeta.brandKit) {
    nextMeta = {
      ...nextMeta,
      brandKit: await ctx.workspace.snapshotBrandKitForProject(
        project.slug,
        nextMeta.brandKit,
      ),
    };
  }

  const nextDraft: DraftIR = {
    ...draftRead.draftIR,
    meta: nextMeta,
  };

  const { validation, sceneHashes, status, assetWarnings, localPreviewMap } =
    await persistDraftAndSyncMeta(ctx, project, nextDraft);

  return Response.json({
    meta: nextMeta,
    valid: validation.valid,
    issues: validation.issues,
    sceneHashes,
    status,
    localPreviewMap,
    ...(assetWarnings.length > 0 ? { assetWarnings } : {}),
  });
}

export async function handleGetProjectAssets(
  ctx: AppContext,
  idOrSlug: string,
): Promise<Response> {
  const project = ctx.resolveProject(idOrSlug);
  if (!project) {
    return Response.json({ error: "Project not found" }, { status: 404 });
  }

  const draftRead = await ctx.workspace.readDraftIR(project.slug);
  if (!draftRead) {
    return Response.json({ error: "draft.ir.json not found" }, { status: 404 });
  }

  const hydratedScenes = await ctx.workspace.readHydratedScenes(project.slug);
  const warnings = await collectLocalUploadWarnings(
    ctx,
    project.slug,
    draftRead.draftIR,
  );
  const warningMap = new Map<string, string>();
  for (const w of warnings) {
    warningMap.set(`${w.sceneId}\0${w.assetId}`, w.message);
  }

  const assets = draftRead.draftIR.scenes.flatMap((scene) =>
    (scene.assets ?? []).map((asset) => {
      const resolved = hydratedScenes[scene.id]?.resolvedAssets?.[asset.id] ?? null;
      const warning = warningMap.get(`${scene.id}\0${asset.id}`) ?? null;
      return {
        sceneId: scene.id,
        asset,
        resolved,
        warning,
      };
    }),
  );

  const uploads = ctx.uploadRepo.listByProject(project.id).map((u) => ({
    uploadId: u.id,
    originalName: u.original_name,
    mimeType: u.mime_type,
    width: u.width,
    height: u.height,
    durationSec: u.duration_sec ?? null,
    sizeBytes: u.size_bytes,
    url: ctx.storage.getPublicOrProxyUrl(u.file_path),
    createdAt: u.created_at,
  }));

  return Response.json({ assets, uploads });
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
