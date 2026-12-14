import { mockHydrate } from "../../shared/hydration/mock-hydrator";
import { draftIRSchema, draftSceneSchema } from "../../shared/ir/schemas";
import type { DraftIR, DraftScene, FinalIR } from "../../shared/ir/types";
import { validateDraftIR } from "../../shared/validator/validate";
import type { AppContext } from "../app-context";
import {
  parsePreviewClipScope,
  parsePreviewFrameMode,
  PreviewArgumentError,
  type PreviewClipScope,
  type PreviewFrameMode,
  type SceneLayoutIssue,
} from "../services/render-service";
import {
  collectDegradedAssets,
  resolveLocalAssetsForPreview,
  type DegradedAssetDetail,
} from "../services/scene-hydrator";

type PreviewServerHandle = {
  timeout(req: Request, seconds: number): void;
};

type PreviewFormat = "png" | "sheet" | "json" | "mp4" | "gif" | "filmstrip";

const VALID_PREVIEW_FORMATS = new Set<PreviewFormat>([
  "png",
  "sheet",
  "json",
  "mp4",
  "gif",
  "filmstrip",
]);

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

function parseOptionalNumber(val: unknown): number | undefined {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string" && val.trim() !== "") {
    const parsed = Number(val);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function toAsciiHeaderSafe(raw: string): string {
  let out = "";
  for (const ch of raw) {
    const code = ch.codePointAt(0) ?? 0;
    if (ch === "\r" || ch === "\n" || ch === "\t") {
      out += " ";
    } else if (code >= 0x20 && code <= 0x7e) {
      out += ch;
    } else if (code <= 0xffff) {
      out += `\\u${code.toString(16).padStart(4, "0")}`;
    } else {
      out += `\\u{${code.toString(16)}}`;
    }
  }
  return out.replace(/\s+/g, " ").trim();
}

function truncateHeaderItems(items: string[], maxBytes = 1024): string {
  if (items.length === 0) return "";
  let joined = "";
  for (let i = 0; i < items.length; i++) {
    const part = items[i]!;
    const sep = i === 0 ? "" : "; ";
    const remaining = items.length - i;
    const suffix = remaining > 0 ? `; ...(+${remaining} more)` : "";
    const candidate = `${joined}${sep}${part}`;
    if (i > 0 && candidate.length + suffix.length > maxBytes) {
      return `${joined}${suffix}`;
    }
    if (i === 0 && candidate.length > maxBytes) {
      return `${candidate.slice(0, Math.max(32, maxBytes - 16))}...(+${items.length - 1} more)`;
    }
    joined = candidate;
  }
  return joined;
}

export function formatLayoutWarningsHeader(
  issues: SceneLayoutIssue[],
  maxBytes = 1024,
): string {
  const parts = issues.map((issue) => {
    const overH = Math.max(0, issue.scrollHeight - issue.clientHeight);
    const overW = Math.max(0, issue.scrollWidth - issue.clientWidth);
    const delta =
      issue.kind === "horizontal-overflow" ? `+${overW}w` : `+${overH}h`;
    const snippet = toAsciiHeaderSafe(issue.textSnippet).slice(0, 32);
    return `#${issue.sceneIndex + 1} ${issue.sceneId}:${issue.kind}("${snippet}")(${delta}px)`;
  });
  return truncateHeaderItems(parts, maxBytes);
}

function formatAssetWarningsHeader(
  warnings: DegradedAssetDetail[],
  maxBytes = 768,
): string {
  const parts = warnings.map((w) => {
    const msg = toAsciiHeaderSafe(w.errorMessage).slice(0, 80);
    return `${w.sceneId}/${w.assetId}:${w.kind}("${msg}")`;
  });
  return truncateHeaderItems(parts, maxBytes);
}

export function buildPlayerDeepLinkPath(input: {
  projectSlug: string;
  sceneId?: string;
  mode?: "scene" | "deck";
  frame?: number;
  captions?: boolean;
}): string {
  const params = new URLSearchParams();
  params.set("project", input.projectSlug);
  if (input.sceneId) params.set("scene", input.sceneId);
  if (input.mode) params.set("mode", input.mode);
  if (input.frame !== undefined && Number.isFinite(input.frame)) {
    params.set("frame", String(Math.max(0, Math.floor(input.frame))));
  }
  if (input.captions !== undefined) {
    params.set("captions", input.captions ? "1" : "0");
  }
  return `/?${params.toString()}`;
}

function buildQualityHeaders(input: {
  valid: boolean;
  issues: unknown[];
  layoutIssues?: SceneLayoutIssue[];
  assetWarnings?: DegradedAssetDetail[];
  playerUrl?: string;
}): Record<string, string> {
  const { valid, issues, layoutIssues, assetWarnings, playerUrl } = input;
  const headers: Record<string, string> = {
    "X-Validation-Valid": String(valid),
    "X-Validation-Issues-Count": String(issues.length),
  };

  if (layoutIssues !== undefined) {
    headers["X-Layout-Overflow-Count"] = String(layoutIssues.length);
    if (layoutIssues.length > 0) {
      headers["X-Layout-Warnings"] = formatLayoutWarningsHeader(layoutIssues);
    }
  }

  if (assetWarnings !== undefined) {
    headers["X-Asset-Warnings-Count"] = String(assetWarnings.length);
    if (assetWarnings.length > 0) {
      headers["X-Asset-Warnings"] = formatAssetWarningsHeader(assetWarnings);
    }
  }

  if (playerUrl) {
    headers["X-Player-Url"] = playerUrl;
  }

  return headers;
}

interface ParsedPreviewParams {
  frameMode: PreviewFrameMode;
  clipScope: PreviewClipScope;
  frame?: number;
  startFrame?: number;
  endFrame?: number;
  showCaptions?: boolean;
  hydratedMode: string;
  thumbWidth?: number;
  columns?: number;
  clipFps?: number;
  everyNthFrame?: number;
  crf?: number;
  filmstripFrames?: number;
  format: PreviewFormat;
  includeSheet: boolean;
  checkLayoutOverflow: boolean;
}

function parsePreviewParams(
  url: URL,
  body: Record<string, unknown>,
  defaultFormat: PreviewFormat,
): ParsedPreviewParams {
  const frameMode = parsePreviewFrameMode(
    (typeof body.frameMode === "string" ? body.frameMode : undefined) ??
      url.searchParams.get("frameMode"),
  );
  const clipScope = parsePreviewClipScope(
    (typeof body.clipScope === "string" ? body.clipScope : undefined) ??
      url.searchParams.get("clipScope"),
  );

  const rawFormat =
    (typeof body.format === "string" ? body.format : undefined) ??
    url.searchParams.get("format") ??
    defaultFormat;
  const normalizedFormat = rawFormat.trim().toLowerCase();
  if (!VALID_PREVIEW_FORMATS.has(normalizedFormat as PreviewFormat)) {
    throw new PreviewArgumentError(
      `Invalid format "${rawFormat}". Expected one of: png, sheet, json, mp4, gif, filmstrip`,
    );
  }
  const format = normalizedFormat as PreviewFormat;

  const frame =
    parseOptionalInt(body.frame) ??
    parseOptionalInt(url.searchParams.get("frame"));
  const startFrame =
    parseOptionalInt(body.startFrame) ??
    parseOptionalInt(url.searchParams.get("startFrame"));
  const endFrame =
    parseOptionalInt(body.endFrame) ??
    parseOptionalInt(url.searchParams.get("endFrame"));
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
    parseOptionalInt(body.width) ??
    parseOptionalInt(url.searchParams.get("thumbWidth")) ??
    parseOptionalInt(url.searchParams.get("width"));
  const columns =
    parseOptionalInt(body.columns) ??
    parseOptionalInt(url.searchParams.get("columns"));
  const clipFps =
    parseOptionalNumber(body.clipFps) ??
    parseOptionalNumber(body.fps) ??
    parseOptionalNumber(url.searchParams.get("clipFps")) ??
    parseOptionalNumber(url.searchParams.get("fps"));
  const everyNthFrame =
    parseOptionalInt(body.everyNthFrame) ??
    parseOptionalInt(url.searchParams.get("everyNthFrame"));
  const crf =
    parseOptionalInt(body.crf) ??
    parseOptionalInt(url.searchParams.get("crf"));
  const filmstripFrames =
    parseOptionalInt(body.filmstripFrames) ??
    parseOptionalInt(url.searchParams.get("filmstripFrames"));
  const includeSheet =
    parseOptionalBool(body.includeSheet) ??
    parseOptionalBool(url.searchParams.get("includeSheet")) ??
    format !== "json";
  // Default overflow inspection ON across all formats so PNG consumers never lose quality signals
  const checkLayoutOverflow =
    parseOptionalBool(body.checkOverflow) ??
    parseOptionalBool(url.searchParams.get("checkOverflow")) ??
    true;

  return {
    frameMode,
    clipScope,
    frame,
    startFrame,
    endFrame,
    showCaptions,
    hydratedMode,
    thumbWidth,
    columns,
    clipFps,
    everyNthFrame,
    crf,
    filmstripFrames,
    format,
    includeSheet,
    checkLayoutOverflow,
  };
}

function isDynamicPreviewFormat(
  format: PreviewFormat,
): format is "mp4" | "gif" | "filmstrip" {
  return format === "mp4" || format === "gif" || format === "filmstrip";
}

async function executeDynamicPreview(input: {
  ctx: AppContext;
  req: Request;
  server?: PreviewServerHandle;
  finalIR: FinalIR;
  sceneId?: string;
  sceneIndex?: number;
  params: ParsedPreviewParams;
  valid: boolean;
  issues: unknown[];
  assetWarnings: DegradedAssetDetail[];
  projectSlug?: string;
}): Promise<Response> {
  const {
    ctx,
    req,
    server,
    finalIR,
    sceneId,
    sceneIndex,
    params,
    valid,
    issues,
    assetWarnings,
    projectSlug,
  } = input;

  server?.timeout(req, 120);

  if (params.format === "filmstrip") {
    const strip = await ctx.renderService.renderPreviewFilmstrip({
      finalIR,
      sceneId,
      sceneIndex,
      clipScope: params.clipScope,
      startFrame: params.startFrame,
      endFrame: params.endFrame,
      previewShowCaptions: params.showCaptions,
      thumbWidth: params.thumbWidth ?? 360,
      columns: params.columns,
      filmstripFrames: params.filmstripFrames ?? 9,
      checkLayoutOverflow: params.checkLayoutOverflow,
    });

    const filteredAssetWarnings = assetWarnings.filter(
      (w) => w.sceneId === strip.sceneId,
    );
    const playerUrl = projectSlug
      ? buildPlayerDeepLinkPath({
          projectSlug,
          sceneId: strip.sceneId,
          mode: params.clipScope.startsWith("transition") ? "deck" : "scene",
          frame: strip.frameRange[0],
          captions: params.showCaptions,
        })
      : undefined;

    return new Response(new Uint8Array(strip.pngBytes), {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "no-store",
        "X-Preview-Format": "filmstrip",
        "X-Scene-Id": strip.sceneId,
        "X-Scene-Index": String(strip.sceneIndex),
        "X-Clip-Scope": strip.clipScope,
        "X-Frame-Range": `${strip.frameRange[0]}-${strip.frameRange[1]}`,
        "X-Sampled-Frames": strip.sampledFrames.join(","),
        "X-Filmstrip-Frames": String(strip.sampledFrames.length),
        "X-Columns": String(strip.columns),
        "X-Rows": String(strip.rows),
        "X-Duration-Sec": String(strip.durationSec),
        "X-Width": String(strip.width),
        "X-Height": String(strip.height),
        "X-Hydration-State": strip.hydrationState,
        ...(strip.transitionType
          ? { "X-Transition-Type": strip.transitionType }
          : {}),
        ...buildQualityHeaders({
          valid,
          issues,
          layoutIssues: strip.layoutIssues,
          assetWarnings: filteredAssetWarnings,
          playerUrl,
        }),
      },
    });
  }

  const clip = await ctx.renderService.renderPreviewClip({
    finalIR,
    sceneId,
    sceneIndex,
    clipScope: params.clipScope,
    startFrame: params.startFrame,
    endFrame: params.endFrame,
    format: params.format as "mp4" | "gif",
    previewShowCaptions: params.showCaptions,
    targetWidth: params.thumbWidth ?? 640,
    clipFps: params.clipFps,
    everyNthFrame: params.everyNthFrame,
    crf: params.crf,
    checkLayoutOverflow: params.checkLayoutOverflow,
  });

  const filteredAssetWarnings = assetWarnings.filter(
    (w) => w.sceneId === clip.sceneId,
  );
  const playerUrl = projectSlug
    ? buildPlayerDeepLinkPath({
        projectSlug,
        sceneId: clip.sceneId,
        mode: params.clipScope.startsWith("transition") ? "deck" : "scene",
        frame: clip.frameRange[0],
        captions: params.showCaptions,
      })
    : undefined;

  return new Response(new Uint8Array(clip.bytes), {
    status: 200,
    headers: {
      "Content-Type": clip.mimeType,
      "Cache-Control": "no-store",
      "X-Preview-Format": params.format,
      "X-Scene-Id": clip.sceneId,
      "X-Scene-Index": String(clip.sceneIndex),
      "X-Clip-Scope": clip.clipScope,
      "X-Frame-Range": `${clip.frameRange[0]}-${clip.frameRange[1]}`,
      "X-Clip-Fps": String(clip.clipFps),
      "X-Duration-Sec": String(clip.durationSec),
      "X-Width": String(clip.width),
      "X-Height": String(clip.height),
      "X-Hydration-State": clip.hydrationState,
      ...(clip.transitionType
        ? { "X-Transition-Type": clip.transitionType }
        : {}),
      ...buildQualityHeaders({
        valid,
        issues,
        layoutIssues: clip.layoutIssues,
        assetWarnings: filteredAssetWarnings,
        playerUrl,
      }),
    },
  });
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
  playerUrl?: string;
}): Response {
  const { format, still, valid, issues, assetWarnings, playerUrl } = input;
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
      ...(playerUrl ? { playerUrl } : {}),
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
      ...buildQualityHeaders({
        valid,
        issues,
        layoutIssues: still.layoutIssues,
        assetWarnings,
        playerUrl,
      }),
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
  playerUrl?: string;
}): Response {
  const { format, finalIR, deckPreview, valid, issues, assetWarnings, playerUrl } =
    input;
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
      ...(playerUrl ? { playerUrl } : {}),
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
      ...buildQualityHeaders({
        valid,
        issues,
        layoutIssues: deckPreview.layoutIssues,
        assetWarnings,
        playerUrl,
      }),
    },
  });
}

async function parseOptionalJsonObjectBody(
  req: Request,
): Promise<{ body: Record<string, unknown> } | { error: Response }> {
  if (req.method.toUpperCase() !== "POST") {
    return { body: {} };
  }
  const raw = await req.text();
  if (raw.trim().length === 0) {
    return { body: {} };
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return { body: parsed as Record<string, unknown> };
    }
  } catch {
    // handled below
  }
  return {
    error: Response.json({ error: "Invalid JSON body" }, { status: 400 }),
  };
}

export async function handlePreviewDraft(
  ctx: AppContext,
  url: URL,
  req: Request,
  server?: PreviewServerHandle,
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

  const all =
    parseOptionalBool(rawBody.all) ??
    parseOptionalBool(url.searchParams.get("all")) ??
    false;

  let params: ParsedPreviewParams;
  try {
    params = parsePreviewParams(url, rawBody, all ? "sheet" : "png");
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : "Invalid preview arguments" },
      { status: 400 },
    );
  }

  const sceneId =
    (typeof rawBody.sceneId === "string" ? rawBody.sceneId : undefined) ??
    url.searchParams.get("sceneId") ??
    undefined;
  const sceneIndex =
    parseOptionalInt(rawBody.sceneIndex) ??
    parseOptionalInt(url.searchParams.get("sceneIndex"));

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
    if (isDynamicPreviewFormat(params.format)) {
      return await executeDynamicPreview({
        ctx,
        req,
        server,
        finalIR,
        sceneId,
        sceneIndex,
        params,
        valid: validation.valid,
        issues: validation.issues,
        assetWarnings,
        projectSlug: resolvedProjectSlug,
      });
    }

    if (all) {
      const deckPreview = await ctx.renderService.renderDeckPreview({
        finalIR,
        frameMode: params.frameMode,
        frame: params.frame,
        previewShowCaptions: params.showCaptions,
        thumbWidth: params.thumbWidth ?? 480,
        columns: params.columns,
        includeSheet: params.includeSheet,
        checkLayoutOverflow: params.checkLayoutOverflow,
      });
      return formatDeckPreviewResponse({
        format: params.format,
        finalIR,
        deckPreview,
        valid: validation.valid,
        issues: validation.issues,
        assetWarnings,
        playerUrl: resolvedProjectSlug
          ? buildPlayerDeepLinkPath({
              projectSlug: resolvedProjectSlug,
              mode: "deck",
              captions: params.showCaptions,
            })
          : undefined,
      });
    }

    const still = await ctx.renderService.renderSceneStill({
      finalIR,
      sceneId,
      sceneIndex,
      frameMode: params.frameMode,
      frame: params.frame,
      previewShowCaptions: params.showCaptions,
      checkLayoutOverflow: params.checkLayoutOverflow,
    });
    return formatSinglePreviewResponse({
      format: params.format,
      still,
      valid: validation.valid,
      issues: validation.issues,
      assetWarnings: assetWarnings.filter((w) => w.sceneId === still.sceneId),
      playerUrl: resolvedProjectSlug
        ? buildPlayerDeepLinkPath({
            projectSlug: resolvedProjectSlug,
            sceneId: still.sceneId,
            mode: "scene",
            frame: still.frame,
            captions: params.showCaptions,
          })
        : undefined,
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
  server?: PreviewServerHandle,
): Promise<Response> {
  const project = ctx.resolveProject(idOrSlug);
  if (!project) {
    return Response.json({ error: "Project not found" }, { status: 404 });
  }

  const draftRead = await ctx.workspace.readDraftIR(project.slug);
  if (!draftRead) {
    return Response.json({ error: "draft.ir.json not found" }, { status: 404 });
  }

  const parsedBody = await parseOptionalJsonObjectBody(req);
  if ("error" in parsedBody) return parsedBody.error;
  const body = parsedBody.body;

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

  let params: ParsedPreviewParams;
  try {
    params = parsePreviewParams(url, body, "sheet");
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : "Invalid preview arguments" },
      { status: 400 },
    );
  }

  const sceneId =
    (typeof body.sceneId === "string" ? body.sceneId : undefined) ??
    url.searchParams.get("sceneId") ??
    undefined;
  const sceneIndex =
    parseOptionalInt(body.sceneIndex) ??
    parseOptionalInt(url.searchParams.get("sceneIndex"));

  const hydratedScenes =
    params.hydratedMode === "mock"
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
  const assetWarnings = collectDegradedAssets(finalIR.scenes);

  try {
    if (isDynamicPreviewFormat(params.format)) {
      return await executeDynamicPreview({
        ctx,
        req,
        server,
        finalIR,
        sceneId,
        sceneIndex,
        params,
        valid: validation.valid,
        issues: validation.issues,
        assetWarnings,
        projectSlug: project.slug,
      });
    }

    const deckPreview = await ctx.renderService.renderDeckPreview({
      finalIR,
      frameMode: params.frameMode,
      frame: params.frame,
      previewShowCaptions: params.showCaptions,
      thumbWidth: params.thumbWidth ?? 480,
      columns: params.columns,
      includeSheet: params.includeSheet,
      checkLayoutOverflow: params.checkLayoutOverflow,
    });
    return formatDeckPreviewResponse({
      format: params.format,
      finalIR,
      deckPreview,
      valid: validation.valid,
      issues: validation.issues,
      assetWarnings,
      playerUrl: buildPlayerDeepLinkPath({
        projectSlug: project.slug,
        mode: "deck",
        captions: params.showCaptions,
      }),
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

export async function handlePreviewProjectScene(
  ctx: AppContext,
  idOrSlug: string,
  sceneId: string,
  url: URL,
  req: Request,
  server?: PreviewServerHandle,
): Promise<Response> {
  const project = ctx.resolveProject(idOrSlug);
  if (!project) {
    return Response.json({ error: "Project not found" }, { status: 404 });
  }

  const draftRead = await ctx.workspace.readDraftIR(project.slug);
  if (!draftRead) {
    return Response.json({ error: "draft.ir.json not found" }, { status: 404 });
  }

  const parsedBody = await parseOptionalJsonObjectBody(req);
  if ("error" in parsedBody) return parsedBody.error;
  const body = parsedBody.body;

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

  let params: ParsedPreviewParams;
  try {
    params = parsePreviewParams(url, body, "png");
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : "Invalid preview arguments" },
      { status: 400 },
    );
  }

  const hydratedScenes =
    params.hydratedMode === "mock"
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
  const assetWarnings = collectDegradedAssets(finalIR.scenes);

  try {
    if (isDynamicPreviewFormat(params.format)) {
      return await executeDynamicPreview({
        ctx,
        req,
        server,
        finalIR,
        sceneId,
        sceneIndex: targetIndex,
        params,
        valid: validation.valid,
        issues: validation.issues,
        assetWarnings,
        projectSlug: project.slug,
      });
    }

    const still = await ctx.renderService.renderSceneStill({
      finalIR,
      sceneId,
      sceneIndex: targetIndex,
      frameMode: params.frameMode,
      frame: params.frame,
      previewShowCaptions: params.showCaptions,
      checkLayoutOverflow: params.checkLayoutOverflow,
    });

    return formatSinglePreviewResponse({
      format: params.format,
      still,
      valid: validation.valid,
      issues: validation.issues,
      assetWarnings: assetWarnings.filter((w) => w.sceneId === still.sceneId),
      playerUrl: buildPlayerDeepLinkPath({
        projectSlug: project.slug,
        sceneId: still.sceneId,
        mode: "scene",
        frame: still.frame,
        captions: params.showCaptions,
      }),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const status = err instanceof PreviewArgumentError ? 400 : 500;
    return Response.json({ error: message }, { status });
  }
}
