import { mockHydrate } from "../../shared/hydration/mock-hydrator";
import { draftIRSchema, draftSceneSchema } from "../../shared/ir/schemas";
import type { DraftIR, DraftScene, FinalIR } from "../../shared/ir/types";
import { validateDraftIR } from "../../shared/validator/validate";
import type { AppContext } from "../app-context";
import {
  parsePreviewFrameMode,
  PreviewArgumentError,
  type PreviewFrameMode,
  type SceneLayoutIssue,
} from "../services/render-service";
import {
  collectDegradedAssets,
  resolveLocalAssetsForPreview,
  type DegradedAssetDetail,
} from "../services/scene-hydrator";

function parseOptionalBool(val: unknown): boolean | undefined {
  if (typeof val === "boolean") return val;
  if (typeof val === "string") {
    if (val === "true" || val === "1") return true;
    if (val === "false" || val === "0") return false;
  }
  return undefined;
}

function parseOptionalInt(val: unknown): number | undefined {
  if (typeof val === "number" && Number.isFinite(val)) return Math.floor(val);
  if (typeof val === "string" && val.trim() !== "") {
    const parsed = Number.parseInt(val, 10);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function formatSinglePreviewResponse(input: {
  format: string;
  still: {
    pngBytes: Uint8Array;
    sceneId: string;
    sceneIndex: number;
    frame: number;
    durationInFrames: number;
    width: number;
    height: number;
    hydrationState: "real" | "mock";
    layoutIssues?: SceneLayoutIssue[];
  };
  valid: boolean;
  issues: unknown[];
  assetWarnings?: DegradedAssetDetail[];
}): Response {
  const { format, still, valid, issues, assetWarnings } = input;
  const layoutWarnings = still.layoutIssues ?? [];
  if (format === "json") {
    return Response.json({
      mimeType: "image/png",
      imageBase64: Buffer.from(still.pngBytes).toString("base64"),
      sceneId: still.sceneId,
      sceneIndex: still.sceneIndex,
      frame: still.frame,
      durationInFrames: still.durationInFrames,
      width: still.width,
      height: still.height,
      hydrationState: still.hydrationState,
      valid,
      issues,
      ...(assetWarnings && assetWarnings.length > 0 ? { assetWarnings } : {}),
      ...(still.layoutIssues !== undefined ? { layoutWarnings } : {}),
    });
  }

  return new Response(new Uint8Array(still.pngBytes), {
    status: 200,
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "no-store",
      "X-Scene-Id": still.sceneId,
      "X-Scene-Index": String(still.sceneIndex),
      "X-Scene-Frame": String(still.frame),
      "X-Scene-Duration-Frames": String(still.durationInFrames),
      "X-Hydration-State": still.hydrationState,
      "X-Width": String(still.width),
      "X-Height": String(still.height),
      "X-Validation-Valid": String(valid),
      "X-Validation-Issues-Count": String(issues.length),
      ...(still.layoutIssues !== undefined
        ? { "X-Layout-Overflow-Count": String(layoutWarnings.length) }
        : {}),
    },
  });
}

function formatDeckPreviewResponse(input: {
  format: string;
  finalIR: FinalIR;
  deckPreview: {
    thumbnails: Array<{
      pngBytes: Uint8Array;
      sceneId: string;
      sceneIndex: number;
      type: string;
      frame: number;
      durationInFrames: number;
      durationSec: number;
      width: number;
      height: number;
      hydrationState: "real" | "mock";
      layoutIssues?: SceneLayoutIssue[];
    }>;
    sheetPngBytes?: Uint8Array;
    sheetWidth?: number;
    sheetHeight?: number;
    columns: number;
    rows: number;
    layoutIssues?: SceneLayoutIssue[];
  };
  valid: boolean;
  issues: unknown[];
  assetWarnings?: DegradedAssetDetail[];
}): Response {
  const { format, finalIR, deckPreview, valid, issues, assetWarnings } = input;
  const totalDurationSec =
    Math.round(
      (finalIR.meta.totalDurationInFrames / Math.max(1, finalIR.meta.fps)) * 10,
    ) / 10;

  if (format === "json") {
    return Response.json({
      mimeType: "image/png",
      sceneCount: deckPreview.thumbnails.length,
      totalDurationInFrames: finalIR.meta.totalDurationInFrames,
      totalDurationSec,
      columns: deckPreview.columns,
      rows: deckPreview.rows,
      ...(deckPreview.sheetPngBytes
        ? {
            sheetImageBase64: Buffer.from(deckPreview.sheetPngBytes).toString(
              "base64",
            ),
            sheetWidth: deckPreview.sheetWidth,
            sheetHeight: deckPreview.sheetHeight,
          }
        : {}),
      scenes: deckPreview.thumbnails.map((t) => ({
        sceneId: t.sceneId,
        sceneIndex: t.sceneIndex,
        type: t.type,
        frame: t.frame,
        durationInFrames: t.durationInFrames,
        durationSec: t.durationSec,
        width: t.width,
        height: t.height,
        hydrationState: t.hydrationState,
        imageBase64: Buffer.from(t.pngBytes).toString("base64"),
        ...(t.layoutIssues !== undefined ? { layoutWarnings: t.layoutIssues } : {}),
      })),
      valid,
      issues,
      ...(assetWarnings && assetWarnings.length > 0 ? { assetWarnings } : {}),
      ...(deckPreview.layoutIssues !== undefined
        ? { layoutWarnings: deckPreview.layoutIssues }
        : {}),
    });
  }

  if (!deckPreview.sheetPngBytes) {
    return Response.json(
      { error: "Contact sheet PNG was not generated" },
      { status: 500 },
    );
  }

  return new Response(new Uint8Array(deckPreview.sheetPngBytes), {
    status: 200,
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "no-store",
      "X-Scene-Count": String(deckPreview.thumbnails.length),
      "X-Columns": String(deckPreview.columns),
      "X-Rows": String(deckPreview.rows),
      "X-Width": String(deckPreview.sheetWidth ?? 0),
      "X-Height": String(deckPreview.sheetHeight ?? 0),
      "X-Total-Duration-Sec": String(totalDurationSec),
      "X-Validation-Valid": String(valid),
      "X-Validation-Issues-Count": String(issues.length),
    },
  });
}

export async function handlePreviewDraft(
  ctx: AppContext,
  url: URL,
  req: Request,
): Promise<Response> {
  const rawBody = (await req.json().catch(() => null)) as
    | Record<string, unknown>
    | null;
  if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const candidateDraftRaw =
    "draftIR" in rawBody &&
    !("schemaVersion" in rawBody) &&
    !("scenes" in rawBody)
      ? rawBody.draftIR
      : rawBody;

  const structural = draftIRSchema.safeParse(candidateDraftRaw);
  if (!structural.success) {
    return Response.json(
      {
        error: "DraftIR structural schema validation failed",
        issues: structural.error.issues.map((iss) => ({
          code: "E_SCHEMA",
          fieldPath: iss.path.join(".") || "root",
          message: iss.message,
        })),
      },
      { status: 400 },
    );
  }

  const draftIR = structural.data as DraftIR;
  const validation = validateDraftIR(draftIR);

  let frameMode: PreviewFrameMode;
  try {
    frameMode = parsePreviewFrameMode(
      (typeof rawBody.frameMode === "string" ? rawBody.frameMode : undefined) ??
        url.searchParams.get("frameMode"),
    );
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : "Invalid frameMode" },
      { status: 400 },
    );
  }

  const all =
    parseOptionalBool(rawBody.all) ??
    parseOptionalBool(url.searchParams.get("all")) ??
    false;
  const sceneId =
    (typeof rawBody.sceneId === "string" ? rawBody.sceneId : undefined) ??
    url.searchParams.get("sceneId") ??
    undefined;
  const sceneIndex =
    parseOptionalInt(rawBody.sceneIndex) ??
    parseOptionalInt(url.searchParams.get("sceneIndex"));
  const frame =
    parseOptionalInt(rawBody.frame) ??
    parseOptionalInt(url.searchParams.get("frame"));
  const showCaptions =
    parseOptionalBool(rawBody.showCaptions) ??
    parseOptionalBool(rawBody.captions) ??
    parseOptionalBool(url.searchParams.get("showCaptions")) ??
    parseOptionalBool(url.searchParams.get("captions"));
  const thumbWidth =
    parseOptionalInt(rawBody.thumbWidth) ??
    parseOptionalInt(url.searchParams.get("thumbWidth")) ??
    480;
  const columns =
    parseOptionalInt(rawBody.columns) ??
    parseOptionalInt(url.searchParams.get("columns"));
  const format =
    (typeof rawBody.format === "string" ? rawBody.format : undefined) ??
    url.searchParams.get("format") ??
    (all ? "sheet" : "png");
  const includeSheet =
    parseOptionalBool(rawBody.includeSheet) ??
    parseOptionalBool(url.searchParams.get("includeSheet")) ??
    format !== "json";
  const checkLayoutOverflow =
    parseOptionalBool(rawBody.checkOverflow) ??
    parseOptionalBool(url.searchParams.get("checkOverflow")) ??
    format === "json";

  let finalIR = mockHydrate(draftIR);

  const optionalProjectRef =
    (typeof rawBody.projectId === "string" ? rawBody.projectId : undefined) ??
    url.searchParams.get("projectId") ??
    undefined;
  let resolvedProjectSlug: string | undefined;
  if (optionalProjectRef) {
    const project = ctx.resolveProject(optionalProjectRef);
    if (!project) {
      return Response.json({ error: "Project not found" }, { status: 404 });
    }
    resolvedProjectSlug = project.slug;
  }

  finalIR = await resolveLocalAssetsForPreview(
    {
      workspace: ctx.workspace,
      storage: ctx.storage,
      uploadRepo: ctx.uploadRepo,
    },
    resolvedProjectSlug,
    finalIR,
  );

  const assetWarnings = collectDegradedAssets(finalIR.scenes);

  try {
    if (all) {
      const deckPreview = await ctx.renderService.renderDeckPreview({
        finalIR,
        frameMode,
        frame,
        previewShowCaptions: showCaptions,
        thumbWidth,
        columns,
        includeSheet,
        checkLayoutOverflow,
      });
      return formatDeckPreviewResponse({
        format,
        finalIR,
        deckPreview,
        valid: validation.valid,
        issues: validation.issues,
        assetWarnings,
      });
    }

    const still = await ctx.renderService.renderSceneStill({
      finalIR,
      sceneId,
      sceneIndex,
      frameMode,
      frame,
      previewShowCaptions: showCaptions,
      checkLayoutOverflow,
    });
    return formatSinglePreviewResponse({
      format,
      still,
      valid: validation.valid,
      issues: validation.issues,
      assetWarnings: assetWarnings.filter((w) => w.sceneId === still.sceneId),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const status =
      err instanceof PreviewArgumentError
        ? 400
        : /not found|out of bounds/i.test(message)
          ? 404
          : 500;
    return Response.json({ error: message }, { status });
  }
}

export async function handlePreviewProjectDeck(
  ctx: AppContext,
  idOrSlug: string,
  url: URL,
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

  let body: Record<string, unknown> = {};
  if (req.method.toUpperCase() === "POST") {
    const raw = await req.text();
    if (raw.trim().length > 0) {
      try {
        const parsed = JSON.parse(raw) as unknown;
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          body = parsed as Record<string, unknown>;
        } else {
          return Response.json({ error: "Invalid JSON body" }, { status: 400 });
        }
      } catch {
        return Response.json({ error: "Invalid JSON body" }, { status: 400 });
      }
    }
  }

  let candidateDraft: DraftIR = draftRead.draftIR;
  if ("draftIR" in body && body.draftIR !== undefined) {
    const parsedDraft = draftIRSchema.safeParse(body.draftIR);
    if (!parsedDraft.success) {
      return Response.json(
        {
          error: "DraftIR structural schema validation failed",
          issues: parsedDraft.error.issues.map((iss) => ({
            code: "E_SCHEMA",
            fieldPath: iss.path.join(".") || "root",
            message: iss.message,
          })),
        },
        { status: 400 },
      );
    }
    candidateDraft = parsedDraft.data as DraftIR;
  }

  const validation = validateDraftIR(candidateDraft);

  let frameMode: PreviewFrameMode;
  try {
    frameMode = parsePreviewFrameMode(
      (typeof body.frameMode === "string" ? body.frameMode : undefined) ??
        url.searchParams.get("frameMode"),
    );
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : "Invalid frameMode" },
      { status: 400 },
    );
  }

  const frame =
    parseOptionalInt(body.frame) ??
    parseOptionalInt(url.searchParams.get("frame"));
  const showCaptions =
    parseOptionalBool(body.showCaptions) ??
    parseOptionalBool(body.captions) ??
    parseOptionalBool(url.searchParams.get("showCaptions")) ??
    parseOptionalBool(url.searchParams.get("captions"));
  const hydratedMode =
    (typeof body.hydrated === "string" ? body.hydrated : undefined) ??
    url.searchParams.get("hydrated") ??
    "auto";
  const thumbWidth =
    parseOptionalInt(body.thumbWidth) ??
    parseOptionalInt(url.searchParams.get("thumbWidth")) ??
    480;
  const columns =
    parseOptionalInt(body.columns) ??
    parseOptionalInt(url.searchParams.get("columns"));
  const format =
    (typeof body.format === "string" ? body.format : undefined) ??
    url.searchParams.get("format") ??
    "sheet";
  const includeSheet =
    parseOptionalBool(body.includeSheet) ??
    parseOptionalBool(url.searchParams.get("includeSheet")) ??
    format !== "json";
  const checkLayoutOverflow =
    parseOptionalBool(body.checkOverflow) ??
    parseOptionalBool(url.searchParams.get("checkOverflow")) ??
    format === "json";

  const hydratedScenes =
    hydratedMode === "mock"
      ? undefined
      : await ctx.workspace.readHydratedScenes(project.slug);

  let finalIR = mockHydrate(candidateDraft, hydratedScenes);
  finalIR = await resolveLocalAssetsForPreview(
    {
      workspace: ctx.workspace,
      storage: ctx.storage,
      uploadRepo: ctx.uploadRepo,
    },
    project.slug,
    finalIR,
  );

  try {
    const deckPreview = await ctx.renderService.renderDeckPreview({
      finalIR,
      frameMode,
      frame,
      previewShowCaptions: showCaptions,
      thumbWidth,
      columns,
      includeSheet,
      checkLayoutOverflow,
    });
    return formatDeckPreviewResponse({
      format,
      finalIR,
      deckPreview,
      valid: validation.valid,
      issues: validation.issues,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const status = err instanceof PreviewArgumentError ? 400 : 500;
    return Response.json({ error: message }, { status });
  }
}

export async function handlePreviewProjectScene(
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

  const draftRead = await ctx.workspace.readDraftIR(project.slug);
  if (!draftRead) {
    return Response.json({ error: "draft.ir.json not found" }, { status: 404 });
  }

  let body: Record<string, unknown> = {};
  if (req.method.toUpperCase() === "POST") {
    const raw = await req.text();
    if (raw.trim().length > 0) {
      try {
        const parsed = JSON.parse(raw) as unknown;
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          body = parsed as Record<string, unknown>;
        } else {
          return Response.json({ error: "Invalid JSON body" }, { status: 400 });
        }
      } catch {
        return Response.json({ error: "Invalid JSON body" }, { status: 400 });
      }
    }
  }

  let candidateDraft: DraftIR = draftRead.draftIR;
  if ("draftIR" in body && body.draftIR !== undefined) {
    const parsedDraft = draftIRSchema.safeParse(body.draftIR);
    if (!parsedDraft.success) {
      return Response.json(
        {
          error: "DraftIR structural schema validation failed",
          issues: parsedDraft.error.issues.map((iss) => ({
            code: "E_SCHEMA",
            fieldPath: iss.path.join(".") || "root",
            message: iss.message,
          })),
        },
        { status: 400 },
      );
    }
    candidateDraft = parsedDraft.data as DraftIR;
  } else if ("scene" in body && body.scene !== undefined) {
    const parsedScene = draftSceneSchema.safeParse(body.scene);
    if (!parsedScene.success) {
      return Response.json(
        {
          error: "Scene structural schema validation failed",
          issues: parsedScene.error.issues.map((iss) => ({
            code: "E_SCHEMA",
            fieldPath: iss.path.join(".") || "scene",
            message: iss.message,
          })),
        },
        { status: 400 },
      );
    }
    const nextScene = parsedScene.data as DraftScene;
    const idx = candidateDraft.scenes.findIndex((s) => s.id === sceneId);
    if (idx < 0) {
      return Response.json(
        { error: `Scene "${sceneId}" not found` },
        { status: 404 },
      );
    }
    const nextScenes = [...candidateDraft.scenes];
    nextScenes[idx] = nextScene;
    candidateDraft = {
      ...candidateDraft,
      scenes: nextScenes,
    };
    sceneId = nextScene.id;
  }

  const targetIndex = candidateDraft.scenes.findIndex((s) => s.id === sceneId);
  if (targetIndex < 0) {
    return Response.json(
      { error: `Scene "${sceneId}" not found` },
      { status: 404 },
    );
  }

  const validation = validateDraftIR(candidateDraft);

  let frameMode: PreviewFrameMode;
  try {
    frameMode = parsePreviewFrameMode(
      (typeof body.frameMode === "string" ? body.frameMode : undefined) ??
        url.searchParams.get("frameMode"),
    );
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : "Invalid frameMode" },
      { status: 400 },
    );
  }

  const frame =
    parseOptionalInt(body.frame) ??
    parseOptionalInt(url.searchParams.get("frame"));
  const showCaptions =
    parseOptionalBool(body.showCaptions) ??
    parseOptionalBool(body.captions) ??
    parseOptionalBool(url.searchParams.get("showCaptions")) ??
    parseOptionalBool(url.searchParams.get("captions"));
  const hydratedMode =
    (typeof body.hydrated === "string" ? body.hydrated : undefined) ??
    url.searchParams.get("hydrated") ??
    "auto";
  const format =
    (typeof body.format === "string" ? body.format : undefined) ??
    url.searchParams.get("format") ??
    "png";
  const checkLayoutOverflow =
    parseOptionalBool(body.checkOverflow) ??
    parseOptionalBool(url.searchParams.get("checkOverflow")) ??
    format === "json";

  const hydratedScenes =
    hydratedMode === "mock"
      ? undefined
      : await ctx.workspace.readHydratedScenes(project.slug);

  let finalIR = mockHydrate(candidateDraft, hydratedScenes);
  finalIR = await resolveLocalAssetsForPreview(
    {
      workspace: ctx.workspace,
      storage: ctx.storage,
      uploadRepo: ctx.uploadRepo,
    },
    project.slug,
    finalIR,
  );

  try {
    const still = await ctx.renderService.renderSceneStill({
      finalIR,
      sceneId,
      sceneIndex: targetIndex,
      frameMode,
      frame,
      previewShowCaptions: showCaptions,
      checkLayoutOverflow,
    });

    return formatSinglePreviewResponse({
      format,
      still,
      valid: validation.valid,
      issues: validation.issues,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const status = err instanceof PreviewArgumentError ? 400 : 500;
    return Response.json({ error: message }, { status });
  }
}
