import { readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { buildDeckDigestMarkdown } from "../../shared/export/digest-builder";
import { normalizeRelativeAssetPath } from "../../shared/ir/asset-path";
import {
  THUMBNAIL_DIMENSIONS,
  type ExportFileRef,
  type ProjectExportManifest,
  type ProjectSummaryRecord,
  type SummaryPlatform,
  type ThumbnailAspectRatio,
  type ThumbnailConfig,
  type ThumbnailRecord,
  type ThumbnailStyle,
} from "../../shared/ir/publish";
import type { DraftIR, ThemeId } from "../../shared/ir/types";
import { parseNarration } from "../../shared/narration/parser";
import type { AppContext } from "../app-context";
import type { ProjectRow } from "../db/repositories";
import {
  mimeToExt,
  probeImageDimensions,
  type SupportedImageMime,
} from "../utils/image-probe";
import { resolveLocalPreviewMap } from "./scene-hydrator";
import { sanitizeOutputProjectName } from "./workspace-service";

const MAX_THUMBNAIL_UPLOAD_BYTES = 10 * 1024 * 1024;
const THUMBNAIL_EXTS = ["png", "jpg", "webp"] as const;

export class PublishValidationError extends Error {
  readonly details?: Record<string, unknown>;

  constructor(message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "PublishValidationError";
    this.details = details;
  }
}

export function toEncodedMediaPath(workspaceRelPath: string): string {
  const segments = workspaceRelPath
    .replace(/\\/g, "/")
    .split("/")
    .filter((s) => s.length > 0);
  return `/api/media/${segments.map((s) => encodeURIComponent(s)).join("/")}`;
}

export function toAbsoluteUrl(relUrl: string, origin: string): string {
  const cleanOrigin = origin.replace(/\/+$/, "");
  if (!cleanOrigin) return relUrl;
  return relUrl.startsWith("/") ? `${cleanOrigin}${relUrl}` : `${cleanOrigin}/${relUrl}`;
}

export function guessExportMimeType(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith(".mp4")) return "video/mp4";
  if (lower.endsWith(".webm")) return "video/webm";
  if (lower.endsWith(".srt")) return "text/plain; charset=utf-8";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".svg")) return "image/svg+xml";
  if (lower.endsWith(".json")) return "application/json; charset=utf-8";
  if (lower.endsWith(".md")) return "text/markdown; charset=utf-8";
  if (lower.endsWith(".mmd")) return "text/plain; charset=utf-8";
  if (lower.endsWith(".zip")) return "application/zip";
  if (lower.endsWith(".pptx")) {
    return "application/vnd.openxmlformats-officedocument.presentationml.presentation";
  }
  return "application/octet-stream";
}

function stripJsonNullsAndUndefined<T extends Record<string, unknown>>(obj: T): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined && v !== null) {
      out[k] = v;
    }
  }
  return out as Partial<T>;
}

export function deriveDefaultThumbnailConfig(
  project: ProjectRow,
  draftIR: DraftIR | null,
): ThumbnailConfig {
  const coverScene = draftIR?.scenes.find((s) => s.type === "cover");
  const metricsScene = draftIR?.scenes.find((s) => s.type === "metrics");
  const coverContent = coverScene?.type === "cover" ? coverScene.content : undefined;
  const firstMetric =
    metricsScene?.type === "metrics" ? metricsScene.content.cards[0] : undefined;

  const title = (coverContent?.title || project.title || "演示视频").trim().slice(0, 40);
  const highlightText = coverContent?.titleAccent?.trim().slice(0, 32);
  const badge = coverContent?.badge?.trim().slice(0, 16);
  const subtitle = coverContent?.subtitle?.trim().slice(0, 48);
  const metricValue = firstMetric
    ? `${firstMetric.value}${firstMetric.unit ? ` ${firstMetric.unit}` : ""}`.trim().slice(0, 16)
    : undefined;
  const metricLabel = firstMetric?.label?.trim().slice(0, 18);

  const width = draftIR?.meta.width ?? 1920;
  const height = draftIR?.meta.height ?? 1080;
  const aspectRatio: ThumbnailAspectRatio =
    height > width ? "3:4" : width / Math.max(1, height) < 1.5 ? "4:3" : "16:9";

  return {
    title,
    ...(highlightText ? { highlightText } : {}),
    ...(badge ? { badge } : {}),
    ...(subtitle ? { subtitle } : {}),
    ...(metricValue ? { metricValue } : {}),
    ...(metricLabel ? { metricLabel } : {}),
    theme: draftIR?.meta.theme ?? "tech-dark",
    style: "bold-contrast",
    aspectRatio,
  };
}

async function resolveThumbnailBackgroundUrl(
  ctx: AppContext,
  projectSlug: string,
  config: ThumbnailConfig,
): Promise<string | null> {
  if (config.backgroundUploadId) {
    const upload = ctx.uploadRepo.findById(config.backgroundUploadId);
    if (!upload) {
      throw new PublishValidationError(
        `Upload "${config.backgroundUploadId}" not found`,
      );
    }
    const abs = await ctx.workspace.resolveSafeWorkspacePath(upload.file_path);
    if (!(await Bun.file(abs).exists())) {
      throw new PublishValidationError(
        `Uploaded background file missing at "${upload.file_path}"`,
      );
    }
    return toEncodedMediaPath(upload.file_path);
  }

  if (config.backgroundPath) {
    const normalized = normalizeRelativeAssetPath(config.backgroundPath);
    if (!normalized) {
      throw new PublishValidationError(
        `Invalid relative backgroundPath "${config.backgroundPath}" (must stay within assets/)`,
      );
    }
    const rel = `projects/${projectSlug}/${normalized}`;
    const abs = await ctx.workspace.resolveSafeWorkspacePath(rel);
    if (!(await Bun.file(abs).exists())) {
      throw new PublishValidationError(
        `Background asset file not found at "${normalized}"`,
      );
    }
    return toEncodedMediaPath(rel);
  }

  return null;
}

async function resolveProjectBrandKit(
  ctx: AppContext,
  projectSlug: string,
  draftIR: DraftIR | null,
) {
  const brandKit = draftIR?.meta.brandKit;
  if (!brandKit || !draftIR) return undefined;
  if (brandKit.logoUrl) return brandKit;

  const localMap = await resolveLocalPreviewMap(ctx, projectSlug, draftIR);
  const logoKey = brandKit.logoUploadId
    ? `upload:${brandKit.logoUploadId}`
    : brandKit.logoPath
      ? (() => {
          const norm = normalizeRelativeAssetPath(brandKit.logoPath);
          return norm ? `path:${norm}` : null;
        })()
      : null;
  const resolvedLogo = logoKey ? localMap.brandKitLogos?.[logoKey] : undefined;
  return resolvedLogo ? { ...brandKit, logoUrl: resolvedLogo } : brandKit;
}

async function removeStaleThumbnailFiles(
  outputDir: string,
  keepFilename: string,
): Promise<void> {
  for (const ext of THUMBNAIL_EXTS) {
    const name = `thumbnail.${ext}`;
    if (name === keepFilename) continue;
    await rm(path.join(outputDir, name), { force: true }).catch(() => undefined);
  }
}

export function formatThumbnailResponse(
  record: ThumbnailRecord,
  origin: string,
) {
  const url = toEncodedMediaPath(record.imageRelPath);
  return {
    thumbnail: {
      ...record,
      url,
      absoluteUrl: toAbsoluteUrl(url, origin),
    },
  };
}

async function renderAndSaveThumbnail(
  ctx: AppContext,
  project: ProjectRow,
  draftIR: DraftIR | null,
  config: ThumbnailConfig,
  origin: string,
): Promise<{
  record: ThumbnailRecord;
  pngBytes: Uint8Array;
  payload: ReturnType<typeof formatThumbnailResponse>;
}> {
  const [backgroundImageUrl, brandKit] = await Promise.all([
    resolveThumbnailBackgroundUrl(ctx, project.slug, config),
    resolveProjectBrandKit(ctx, project.slug, draftIR),
  ]);

  const rendered = await ctx.renderService.renderThumbnailStill({
    config,
    brandKit,
    backgroundImageUrl,
  });

  const subPaths = ctx.workspace.getProjectSubPaths(project.slug);
  await removeStaleThumbnailFiles(subPaths.outputDir, "thumbnail.png");
  await ctx.workspace.atomicWriteBytes(subPaths.thumbnailPng, rendered.pngBytes);

  const imageRelPath = ctx.workspace.toWorkspaceRelativePath(subPaths.thumbnailPng);
  const record: ThumbnailRecord = {
    config,
    width: rendered.width,
    height: rendered.height,
    mimeType: "image/png",
    sizeBytes: rendered.pngBytes.byteLength,
    imageRelPath,
    source: "rendered",
    updatedAt: Date.now(),
  };
  await ctx.workspace.writeThumbnailRecord(project.slug, record);

  return {
    record,
    pngBytes: rendered.pngBytes,
    payload: formatThumbnailResponse(record, origin),
  };
}

export async function generateThumbnail(
  ctx: AppContext,
  project: ProjectRow,
  input: {
    title?: string;
    highlightText?: string;
    badge?: string;
    subtitle?: string;
    metricValue?: string;
    metricLabel?: string;
    theme?: ThemeId;
    style?: ThumbnailStyle;
    aspectRatio?: ThumbnailAspectRatio;
    accentColor?: string;
    backgroundUploadId?: string;
    backgroundPath?: string;
    useLLM?: boolean;
  },
  origin: string,
) {
  const [draftRead, sourceMd] = await Promise.all([
    ctx.workspace.readDraftIR(project.slug),
    ctx.workspace.readSourceMarkdown(project.slug),
  ]);
  const draftIR = draftRead?.draftIR ?? null;
  let config = deriveDefaultThumbnailConfig(project, draftIR);

  if (
    input.useLLM !== false &&
    ctx.llmProvider.name !== "mock" &&
    !input.title
  ) {
    try {
      const llmRes = await ctx.llmProvider.generateStructured<{
        title: string;
        highlightText?: string;
        badge?: string;
        metricValue?: string;
        metricLabel?: string;
      }>({
        systemPrompt:
          "You design high-contrast video feed thumbnails (Bilibili / YouTube). Distill a punchy 6-16 character headline, an optional short highlight phrase, and an optional key metric from the video script.",
        userPrompt: `Project title: ${project.title}\nSource:\n${(sourceMd ?? "").slice(0, 1500)}\nSlides:\n${JSON.stringify(
          (draftIR?.scenes ?? []).map((s) => ({
            type: s.type,
            narration: parseNarration(s.narration).cleanText,
          })),
        ).slice(0, 2000)}`,
        schemaName: "ThumbnailCopy",
        jsonSchema: {
          type: "object",
          properties: {
            title: { type: "string" },
            highlightText: { type: "string" },
            badge: { type: "string" },
            metricValue: { type: "string" },
            metricLabel: { type: "string" },
          },
          required: ["title"],
          additionalProperties: false,
        },
      });
      if (llmRes.data.title?.trim()) {
        config = {
          ...config,
          title: llmRes.data.title.trim().slice(0, 40),
          ...(llmRes.data.highlightText?.trim()
            ? { highlightText: llmRes.data.highlightText.trim().slice(0, 32) }
            : {}),
          ...(llmRes.data.badge?.trim()
            ? { badge: llmRes.data.badge.trim().slice(0, 16) }
            : {}),
          ...(llmRes.data.metricValue?.trim()
            ? { metricValue: llmRes.data.metricValue.trim().slice(0, 16) }
            : {}),
          ...(llmRes.data.metricLabel?.trim()
            ? { metricLabel: llmRes.data.metricLabel.trim().slice(0, 18) }
            : {}),
        };
      }
    } catch {
      // Fall back to deterministic cover/metrics extraction
    }
  }

  config = {
    ...config,
    ...stripJsonNullsAndUndefined(input),
  };

  return renderAndSaveThumbnail(ctx, project, draftIR, config, origin);
}

export async function patchThumbnailConfig(
  ctx: AppContext,
  project: ProjectRow,
  patch: {
    title?: string;
    highlightText?: string | null;
    badge?: string | null;
    subtitle?: string | null;
    metricValue?: string | null;
    metricLabel?: string | null;
    theme?: ThemeId;
    style?: ThumbnailStyle;
    aspectRatio?: ThumbnailAspectRatio;
    accentColor?: string | null;
    backgroundUploadId?: string | null;
    backgroundPath?: string | null;
  },
  origin: string,
) {
  const [draftRead, existing] = await Promise.all([
    ctx.workspace.readDraftIR(project.slug),
    ctx.workspace.readThumbnailRecord(project.slug),
  ]);
  const draftIR = draftRead?.draftIR ?? null;
  const baseConfig: ThumbnailConfig =
    existing?.config ?? deriveDefaultThumbnailConfig(project, draftIR);

  const nextConfig: ThumbnailConfig = { ...baseConfig };
  const mutable = nextConfig as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    if (value === null) {
      delete mutable[key];
    } else {
      mutable[key] = value;
    }
  }

  return renderAndSaveThumbnail(ctx, project, draftIR, nextConfig, origin);
}

function detectSupportedImageMime(
  bytes: Uint8Array,
  declaredMime: string,
  filename: string,
): SupportedImageMime | null {
  if (
    bytes.byteLength >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return "image/png";
  }
  if (bytes.byteLength >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.byteLength >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }

  const lowerMime = declaredMime.toLowerCase().trim();
  const ext = path.extname(filename).toLowerCase();
  if (lowerMime === "image/png" || ext === ".png") return "image/png";
  if (lowerMime === "image/jpeg" || lowerMime === "image/jpg" || ext === ".jpg" || ext === ".jpeg") {
    return "image/jpeg";
  }
  if (lowerMime === "image/webp" || ext === ".webp") return "image/webp";
  return null;
}

export async function uploadCustomThumbnail(
  ctx: AppContext,
  project: ProjectRow,
  file: File,
  origin: string,
) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_THUMBNAIL_UPLOAD_BYTES) {
    throw new PublishValidationError(
      `Thumbnail file size (${bytes.byteLength} bytes) must be within 1B..10MB`,
    );
  }

  const mime = detectSupportedImageMime(bytes, file.type, file.name || "thumbnail.png");
  if (!mime) {
    throw new PublishValidationError(
      "Unsupported thumbnail image format. Allowed: PNG, JPEG, WebP",
    );
  }

  const dims = probeImageDimensions(bytes, mime);
  if (!dims.width || !dims.height) {
    throw new PublishValidationError(
      "Could not decode valid image dimensions from uploaded thumbnail",
    );
  }

  const ext = mimeToExt(mime);
  const filename = `thumbnail.${ext}`;
  const subPaths = ctx.workspace.getProjectSubPaths(project.slug);
  const targetAbs = path.join(subPaths.outputDir, filename);

  await removeStaleThumbnailFiles(subPaths.outputDir, filename);
  await ctx.workspace.atomicWriteBytes(targetAbs, bytes);

  const [existing, draftRead] = await Promise.all([
    ctx.workspace.readThumbnailRecord(project.slug),
    ctx.workspace.readDraftIR(project.slug),
  ]);
  const fallbackConfig = deriveDefaultThumbnailConfig(
    project,
    draftRead?.draftIR ?? null,
  );
  const imageRelPath = ctx.workspace.toWorkspaceRelativePath(targetAbs);

  const record: ThumbnailRecord = {
    config: existing?.config ?? fallbackConfig,
    width: dims.width,
    height: dims.height,
    mimeType: mime,
    sizeBytes: bytes.byteLength,
    imageRelPath,
    source: "uploaded",
    updatedAt: Date.now(),
  };
  await ctx.workspace.writeThumbnailRecord(project.slug, record);

  return {
    record,
    payload: formatThumbnailResponse(record, origin),
  };
}

export async function getThumbnail(
  ctx: AppContext,
  project: ProjectRow,
  origin: string,
) {
  const record = await ctx.workspace.readThumbnailRecord(project.slug);
  if (!record) return null;

  let absImagePath: string;
  try {
    absImagePath = await ctx.workspace.resolveSafeWorkspacePath(record.imageRelPath);
  } catch {
    return null;
  }
  if (!(await Bun.file(absImagePath).exists())) {
    return null;
  }

  return {
    record,
    absImagePath,
    payload: formatThumbnailResponse(record, origin),
  };
}

export function clampSummaryText(text: string, maxChars: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  const chars = Array.from(clean);
  if (chars.length <= maxChars) return clean;
  if (maxChars <= 1) return chars.slice(0, Math.max(0, maxChars)).join("");

  const window = chars.slice(0, maxChars).join("");
  const boundaryChars = ["。", "！", "？", ".", "!", "?", "；", ";", "，", ","];
  let bestCut = -1;
  for (const ch of boundaryChars) {
    const idx = window.lastIndexOf(ch);
    if (idx > Math.floor(window.length * 0.45) && idx > bestCut) {
      bestCut = idx;
    }
  }

  if (bestCut >= 0) {
    const sliced = window.slice(0, bestCut + 1).trim();
    if (Array.from(sliced).length <= maxChars) {
      return sliced.endsWith("。") || sliced.endsWith("！") || sliced.endsWith("？") || sliced.endsWith(".")
        ? sliced
        : `${sliced.slice(0, -1)}。`;
    }
  }

  return `${chars.slice(0, maxChars - 1).join("").trimEnd()}…`;
}

function extractTagsFromProject(
  project: ProjectRow,
  draftIR: DraftIR | null,
): string[] {
  const candidates: string[] = [];
  if (draftIR) {
    for (const scene of draftIR.scenes) {
      const c = scene.content as unknown as Record<string, unknown>;
      if (typeof c.badge === "string") candidates.push(c.badge);
      if (typeof c.eyebrow === "string") candidates.push(c.eyebrow);
      if (typeof c.title === "string") candidates.push(c.title);
    }
  }
  if (candidates.length === 0) {
    candidates.push(project.title);
  }

  const unique: string[] = [];
  const seen = new Set<string>();
  for (const raw of candidates) {
    const clean = raw
      .replace(/^#/, "")
      .replace(/[·•｜|/]/g, " ")
      .trim()
      .slice(0, 16);
    if (!clean || clean.length < 2 || seen.has(clean.toLowerCase())) continue;
    seen.add(clean.toLowerCase());
    unique.push(clean);
    if (unique.length >= 5) break;
  }
  return unique;
}

export function buildDeterministicSummary(
  project: ProjectRow,
  draftIR: DraftIR | null,
  sourceMarkdown: string | null,
  maxChars: number,
): { summary: string; tags: string[] } {
  const parts: string[] = [];
  const coverScene = draftIR?.scenes.find((s) => s.type === "cover");
  const coverSubtitle =
    coverScene?.type === "cover" ? coverScene.content.subtitle : undefined;
  const titleLine = coverSubtitle
    ? `本期视频围绕「${project.title}」展开，${coverSubtitle}。`
    : `本期视频为您带来「${project.title}」的核心解析。`;
  parts.push(titleLine);

  if (draftIR) {
    const keyTopics: string[] = [];
    for (const scene of draftIR.scenes) {
      if (scene.type === "cover") continue;
      if (scene.type === "statement") {
        keyTopics.push(scene.content.statement.text);
      } else if ("title" in scene.content && typeof scene.content.title === "string") {
        keyTopics.push(scene.content.title);
      }
      if (keyTopics.length >= 3) break;
    }
    if (keyTopics.length > 0) {
      parts.push(`重点涵盖${keyTopics.join("、")}等核心内容。`);
    }

    const spokenSnippets = draftIR.scenes
      .slice(0, 4)
      .map((s) => parseNarration(s.narration).cleanText.trim())
      .filter((t) => t.length > 0);
    if (spokenSnippets.length > 0) {
      parts.push(spokenSnippets.join(" "));
    }
  } else if (sourceMarkdown) {
    const plainMd = sourceMarkdown
      .replace(/^#+\s+/gm, "")
      .replace(/[*_`>\[\]()-]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (plainMd) parts.push(plainMd);
  }

  return {
    summary: clampSummaryText(parts.join(" "), maxChars),
    tags: extractTagsFromProject(project, draftIR),
  };
}

function normalizeTags(rawTags: string[] | undefined): string[] {
  if (!rawTags) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const tag of rawTags) {
    const cleaned = tag.trim().replace(/^#+/, "").slice(0, 24);
    if (!cleaned || seen.has(cleaned.toLowerCase())) continue;
    seen.add(cleaned.toLowerCase());
    out.push(cleaned);
    if (out.length >= 10) break;
  }
  return out;
}

export function formatSummaryResponse(
  record: ProjectSummaryRecord,
  relPath: string,
  origin: string,
) {
  const url = toEncodedMediaPath(relPath);
  return {
    ...record,
    relPath,
    url,
    absoluteUrl: toAbsoluteUrl(url, origin),
  };
}

export async function generateProjectSummary(
  ctx: AppContext,
  project: ProjectRow,
  input: {
    maxChars?: number;
    platform?: SummaryPlatform;
    instruction?: string;
    useLLM?: boolean;
  },
  origin: string,
) {
  const maxChars = input.maxChars ?? 200;
  const [draftRead, sourceMd] = await Promise.all([
    ctx.workspace.readDraftIR(project.slug),
    ctx.workspace.readSourceMarkdown(project.slug),
  ]);
  const draftIR = draftRead?.draftIR ?? null;

  let summaryText = "";
  let tags: string[] = [];
  let source: ProjectSummaryRecord["source"] = "deterministic";

  if (input.useLLM !== false && ctx.llmProvider.name !== "mock") {
    try {
      const sceneContext = (draftIR?.scenes ?? []).map((s, idx) => ({
        index: idx + 1,
        type: s.type,
        title: "title" in s.content ? s.content.title : undefined,
        narration: parseNarration(s.narration).cleanText,
      }));
      const res = await ctx.llmProvider.generateStructured<{
        summary: string;
        tags: string[];
      }>({
        systemPrompt: `You write concise, engaging video descriptions for ${input.platform ?? "video platforms"}. Keep the summary strictly <= ${maxChars} characters and return 3 to 5 concise topic tags without # prefixes.`,
        userPrompt: `Title: ${project.title}\n${input.instruction ? `Author instruction: ${input.instruction}\n` : ""}Outline:\n${(sourceMd ?? "").slice(0, 1500)}\nScenes:\n${JSON.stringify(sceneContext).slice(0, 2500)}`,
        schemaName: "ProjectPublishSummary",
        jsonSchema: {
          type: "object",
          properties: {
            summary: { type: "string" },
            tags: { type: "array", items: { type: "string" } },
          },
          required: ["summary", "tags"],
          additionalProperties: false,
        },
      });
      if (res.data.summary?.trim()) {
        summaryText = clampSummaryText(res.data.summary, maxChars);
        tags = normalizeTags(res.data.tags);
        source = "llm";
      }
    } catch {
      // Fall back to deterministic summary below
    }
  }

  if (!summaryText) {
    const det = buildDeterministicSummary(project, draftIR, sourceMd, maxChars);
    summaryText = det.summary;
    tags = det.tags;
    source = "deterministic";
  }

  const record: ProjectSummaryRecord = {
    summary: summaryText,
    tags: tags.length > 0 ? tags : extractTagsFromProject(project, draftIR),
    charCount: Array.from(summaryText).length,
    maxChars,
    ...(input.platform ? { platform: input.platform } : {}),
    source,
    updatedAt: Date.now(),
  };

  await ctx.workspace.writeSummaryRecord(project.slug, record);
  const relPath = ctx.workspace.toWorkspaceRelativePath(
    ctx.workspace.getProjectSubPaths(project.slug).summaryJson,
  );
  return formatSummaryResponse(record, relPath, origin);
}

export async function getProjectSummary(
  ctx: AppContext,
  project: ProjectRow,
  origin: string,
) {
  const record = await ctx.workspace.readSummaryRecord(project.slug);
  if (!record) return null;
  const relPath = ctx.workspace.toWorkspaceRelativePath(
    ctx.workspace.getProjectSubPaths(project.slug).summaryJson,
  );
  return formatSummaryResponse(record, relPath, origin);
}

export async function patchProjectSummary(
  ctx: AppContext,
  project: ProjectRow,
  patch: {
    summary?: string;
    tags?: string[];
    maxChars?: number;
    platform?: SummaryPlatform;
  },
  origin: string,
) {
  const existing = await ctx.workspace.readSummaryRecord(project.slug);
  const maxChars = patch.maxChars ?? existing?.maxChars ?? 200;
  const nextSummary =
    patch.summary !== undefined ? patch.summary.trim() : existing?.summary;

  if (!nextSummary) {
    throw new PublishValidationError(
      "summary is required (no existing summary found to patch)",
    );
  }

  const charCount = Array.from(nextSummary).length;
  if (charCount > maxChars) {
    throw new PublishValidationError(
      `Summary length (${charCount}) exceeds maxChars (${maxChars})`,
      { charCount, maxChars },
    );
  }

  const nextTags =
    patch.tags !== undefined
      ? normalizeTags(patch.tags)
      : existing?.tags ?? [];
  const nextPlatform = patch.platform ?? existing?.platform;

  const record: ProjectSummaryRecord = {
    summary: nextSummary,
    tags: nextTags,
    charCount,
    maxChars,
    ...(nextPlatform ? { platform: nextPlatform } : {}),
    source: "manual",
    updatedAt: Date.now(),
  };

  await ctx.workspace.writeSummaryRecord(project.slug, record);
  const relPath = ctx.workspace.toWorkspaceRelativePath(
    ctx.workspace.getProjectSubPaths(project.slug).summaryJson,
  );
  return formatSummaryResponse(record, relPath, origin);
}

async function resolveExportFileRef(
  ctx: AppContext,
  relPath: string | null | undefined,
  origin: string,
): Promise<ExportFileRef | null> {
  if (!relPath) return null;
  let absPath: string;
  try {
    absPath = await ctx.workspace.resolveSafeWorkspacePath(relPath);
  } catch {
    return null;
  }

  try {
    const st = await stat(absPath);
    if (!st.isFile()) return null;
    const normalizedRel = ctx.workspace.toWorkspaceRelativePath(absPath);
    const url = toEncodedMediaPath(normalizedRel);
    return {
      name: path.basename(absPath),
      relPath: normalizedRel,
      url,
      absoluteUrl: toAbsoluteUrl(url, origin),
      mimeType: guessExportMimeType(absPath),
      sizeBytes: st.size,
      mtimeMs: Math.round(st.mtimeMs),
    };
  } catch {
    return null;
  }
}

export async function buildProjectExportManifest(
  ctx: AppContext,
  project: ProjectRow,
  origin: string,
): Promise<ProjectExportManifest> {
  const subPaths = ctx.workspace.getProjectSubPaths(project.slug);
  const [draftRead, finalIR, hydratedScenes, thumbnailRec, summaryRec] =
    await Promise.all([
      ctx.workspace.readDraftIR(project.slug),
      ctx.workspace.readFinalIR(project.slug),
      ctx.workspace.readHydratedScenes(project.slug),
      ctx.workspace.readThumbnailRecord(project.slug),
      ctx.workspace.readSummaryRecord(project.slug),
    ]);

  const draftIR = draftRead?.draftIR ?? null;
  const safeTitle = sanitizeOutputProjectName(
    finalIR?.meta.title || draftIR?.meta.title || project.title || project.slug,
  );
  const titledDigestPath = path.join(subPaths.outputDir, `${safeTitle}.md`);
  const titledHandoffPath = path.join(subPaths.outputDir, `${safeTitle}.zip`);

  const [
    videoRef,
    srtRef,
    thumbnailRef,
    summaryRef,
    draftIRRef,
    finalIRRef,
    sourceMdRef,
    titledDigestRef,
    legacyDigestRef,
    titledHandoffRef,
    legacyHandoffRef,
  ] = await Promise.all([
    resolveExportFileRef(ctx, project.output_video_path, origin),
    resolveExportFileRef(ctx, project.output_srt_path, origin),
    resolveExportFileRef(ctx, thumbnailRec?.imageRelPath, origin),
    resolveExportFileRef(
      ctx,
      summaryRec ? ctx.workspace.toWorkspaceRelativePath(subPaths.summaryJson) : null,
      origin,
    ),
    resolveExportFileRef(
      ctx,
      ctx.workspace.toWorkspaceRelativePath(subPaths.draftIrJson),
      origin,
    ),
    resolveExportFileRef(
      ctx,
      ctx.workspace.toWorkspaceRelativePath(subPaths.finalIrJson),
      origin,
    ),
    resolveExportFileRef(
      ctx,
      ctx.workspace.toWorkspaceRelativePath(subPaths.sourceMd),
      origin,
    ),
    resolveExportFileRef(
      ctx,
      ctx.workspace.toWorkspaceRelativePath(titledDigestPath),
      origin,
    ),
    resolveExportFileRef(
      ctx,
      ctx.workspace.toWorkspaceRelativePath(subPaths.digestMd),
      origin,
    ),
    resolveExportFileRef(
      ctx,
      ctx.workspace.toWorkspaceRelativePath(titledHandoffPath),
      origin,
    ),
    resolveExportFileRef(
      ctx,
      ctx.workspace.toWorkspaceRelativePath(subPaths.handoffZip),
      origin,
    ),
  ]);
  const digestRef = titledDigestRef ?? legacyDigestRef;
  const handoffRef = titledHandoffRef ?? legacyHandoffRef;

  const pptxRefs: ExportFileRef[] = [];
  try {
    const outEntries = await readdir(subPaths.outputDir, { withFileTypes: true });
    const pptxNames = outEntries
      .filter((e) => e.isFile() && e.name.toLowerCase().endsWith(".pptx"))
      .map((e) => e.name)
      .sort();
    for (const name of pptxNames) {
      const rel = ctx.workspace.toWorkspaceRelativePath(
        path.join(subPaths.outputDir, name),
      );
      const ref = await resolveExportFileRef(ctx, rel, origin);
      if (ref) pptxRefs.push(ref);
    }
  } catch {
    // output directory may not exist yet
  }

  const localPreviewMap = draftIR
    ? await resolveLocalPreviewMap(ctx, project.slug, draftIR)
    : { assets: {} };

  const assets: ProjectExportManifest["assets"] = [];
  const assetFileRefs: ExportFileRef[] = [];

  if (draftIR) {
    for (const scene of draftIR.scenes) {
      for (const asset of scene.assets ?? []) {
        const resolved = hydratedScenes[scene.id]?.resolvedAssets?.[asset.id];
        let rawUrl = resolved?.url ?? null;
        let status = resolved?.status ?? "pending";

        if (!rawUrl && asset.kind === "local-upload") {
          const locatorKey = asset.uploadId
            ? `upload:${asset.uploadId}`
            : asset.path
              ? (() => {
                  const norm = normalizeRelativeAssetPath(asset.path);
                  return norm ? `path:${norm}` : null;
                })()
              : null;
          const localInfo = locatorKey ? localPreviewMap.assets[locatorKey] : undefined;
          if (localInfo) {
            rawUrl = localInfo.url;
            status = localInfo.status;
          }
        }

        let relPath: string | null = null;
        let fileRef: ExportFileRef | null = null;
        if (rawUrl && rawUrl.startsWith("/api/media/")) {
          const candidateRel = decodeURIComponent(rawUrl.slice("/api/media/".length));
          fileRef = await resolveExportFileRef(ctx, candidateRel, origin);
          if (fileRef) {
            relPath = fileRef.relPath;
            assetFileRefs.push(fileRef);
          }
        }

        const encodedUrl = fileRef
          ? fileRef.url
          : rawUrl && rawUrl.startsWith("/")
            ? rawUrl
            : rawUrl;

        assets.push({
          sceneId: scene.id,
          assetId: asset.id,
          kind: asset.kind,
          status,
          url: encodedUrl,
          absoluteUrl:
            encodedUrl && encodedUrl.startsWith("/")
              ? toAbsoluteUrl(encodedUrl, origin)
              : encodedUrl,
          relPath,
          ...(fileRef ? { sizeBytes: fileRef.sizeBytes, mimeType: fileRef.mimeType } : {}),
        });
      }
    }
  }

  const videoDurationSec =
    finalIR && finalIR.meta.fps > 0
      ? Math.round((finalIR.meta.totalDurationInFrames / finalIR.meta.fps) * 10) / 10
      : undefined;

  const artifacts: ProjectExportManifest["artifacts"] = {
    video: videoRef
      ? {
          ...videoRef,
          ...(finalIR
            ? {
                width: finalIR.meta.width,
                height: finalIR.meta.height,
                durationSec: videoDurationSec,
              }
            : {}),
        }
      : null,
    srt: srtRef,
    thumbnail:
      thumbnailRef && thumbnailRec
        ? {
            ...thumbnailRef,
            width: thumbnailRec.width,
            height: thumbnailRec.height,
            source: thumbnailRec.source,
          }
        : null,
    summary:
      summaryRef && summaryRec
        ? {
            ...summaryRef,
            text: summaryRec.summary,
            tags: summaryRec.tags,
            charCount: summaryRec.charCount,
            maxChars: summaryRec.maxChars,
          }
        : null,
    draftIR: draftIRRef,
    finalIR: finalIRRef,
    sourceMarkdown: sourceMdRef,
    digest: digestRef,
    handoffBundle: handoffRef,
    pptx: pptxRefs,
  };

  const files: ExportFileRef[] = [];
  const seenRelPaths = new Set<string>();
  const addFileRef = (ref: ExportFileRef | null) => {
    if (!ref || seenRelPaths.has(ref.relPath)) return;
    seenRelPaths.add(ref.relPath);
    files.push(ref);
  };

  addFileRef(videoRef);
  addFileRef(srtRef);
  addFileRef(digestRef);
  addFileRef(handoffRef);
  for (const pptxRef of pptxRefs) {
    addFileRef(pptxRef);
  }
  addFileRef(thumbnailRef);
  addFileRef(summaryRef);
  addFileRef(draftIRRef);
  addFileRef(finalIRRef);
  addFileRef(sourceMdRef);
  for (const ref of assetFileRefs) {
    addFileRef(ref);
  }

  return {
    project: {
      id: project.id,
      slug: project.slug,
      title: project.title,
      status: project.status,
      renderVersion: project.render_version ?? 0,
      updatedAt: project.updated_at,
    },
    artifacts,
    assets,
    files,
  };
}

export async function generateProjectDigest(
  ctx: AppContext,
  project: ProjectRow,
  origin: string,
): Promise<{
  markdown: string;
  charCount: number;
  sceneCount: number;
  file: ExportFileRef;
}> {
  const subPaths = ctx.workspace.getProjectSubPaths(project.slug);
  const [draftRead, finalIR] = await Promise.all([
    ctx.workspace.readDraftIR(project.slug),
    ctx.workspace.readFinalIR(project.slug),
  ]);

  const sourceIR = finalIR ?? draftRead?.draftIR;
  if (!sourceIR) {
    throw new PublishValidationError("draft.ir.json not found for project");
  }

  const markdown = buildDeckDigestMarkdown(sourceIR);
  const safeTitle = sanitizeOutputProjectName(
    sourceIR.meta.title || project.title || project.slug,
  );
  const filename = `${safeTitle}.md`;
  const absPath = path.join(subPaths.outputDir, filename);
  await ctx.workspace.atomicWriteText(absPath, markdown);

  const relPath = ctx.workspace.toWorkspaceRelativePath(absPath);
  const url = toEncodedMediaPath(relPath);
  const st = await stat(absPath);

  return {
    markdown,
    charCount: markdown.length,
    sceneCount: sourceIR.scenes.length,
    file: {
      name: filename,
      relPath,
      url,
      absoluteUrl: toAbsoluteUrl(url, origin),
      mimeType: guessExportMimeType(absPath),
      sizeBytes: st.size,
      mtimeMs: Math.round(st.mtimeMs),
    },
  };
}
