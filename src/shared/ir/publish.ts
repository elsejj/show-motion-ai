import { z } from "zod";
import type { ThemeId } from "./types";

export type ThumbnailAspectRatio = "16:9" | "4:3" | "3:4";

export const THUMBNAIL_DIMENSIONS: Record<
  ThumbnailAspectRatio,
  { width: number; height: number }
> = {
  "16:9": { width: 1920, height: 1080 },
  "4:3": { width: 1440, height: 1080 },
  "3:4": { width: 1080, height: 1440 },
};

export type ThumbnailStyle = "bold-contrast" | "editorial-punch" | "split-card";

export type SummaryPlatform = "bilibili" | "youtube" | "wechat" | "general";

export interface ThumbnailConfig {
  title: string;
  highlightText?: string;
  badge?: string;
  subtitle?: string;
  metricValue?: string;
  metricLabel?: string;
  theme: ThemeId;
  style: ThumbnailStyle;
  aspectRatio: ThumbnailAspectRatio;
  accentColor?: string;
  backgroundUploadId?: string;
  backgroundPath?: string;
}

export interface ThumbnailRecord {
  config: ThumbnailConfig;
  width: number;
  height: number;
  mimeType: string;
  sizeBytes: number;
  imageRelPath: string;
  source: "rendered" | "uploaded";
  updatedAt: number;
}

export interface ProjectSummaryRecord {
  summary: string;
  tags: string[];
  charCount: number;
  maxChars: number;
  platform?: SummaryPlatform;
  source: "llm" | "deterministic" | "manual";
  updatedAt: number;
}

export interface ExportFileRef {
  name: string;
  relPath: string;
  url: string;
  absoluteUrl: string;
  mimeType: string;
  sizeBytes: number;
  mtimeMs: number;
}

export interface ProjectExportManifest {
  project: {
    id: string;
    slug: string;
    title: string;
    status: string;
    renderVersion: number;
    updatedAt: number;
  };
  artifacts: {
    video:
      | (ExportFileRef & {
          width?: number;
          height?: number;
          durationSec?: number;
        })
      | null;
    srt: ExportFileRef | null;
    thumbnail:
      | (ExportFileRef & {
          width: number;
          height: number;
          source: "rendered" | "uploaded";
        })
      | null;
    summary:
      | (ExportFileRef & {
          text: string;
          tags: string[];
          charCount: number;
          maxChars: number;
        })
      | null;
    draftIR: ExportFileRef | null;
    finalIR: ExportFileRef | null;
    sourceMarkdown: ExportFileRef | null;
    digest?: ExportFileRef | null;
    handoffBundle?: ExportFileRef | null;
    pptx?: ExportFileRef[];
  };
  assets: Array<{
    sceneId: string;
    assetId: string;
    kind: "ai-image" | "mermaid" | "local-upload";
    status: string;
    url: string | null;
    absoluteUrl: string | null;
    relPath: string | null;
    sizeBytes?: number;
    mimeType?: string;
  }>;
  files: ExportFileRef[];
}

const themeEnumSchema = z.enum(["tech-dark", "clean-light", "editorial"]);
const thumbnailStyleSchema = z.enum([
  "bold-contrast",
  "editorial-punch",
  "split-card",
]);
const thumbnailAspectSchema = z.enum(["16:9", "4:3", "3:4"]);
const hexColorSchema = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, "accentColor must be a 6-digit hex color like #38BDF8");
const summaryPlatformSchema = z.enum(["bilibili", "youtube", "wechat", "general"]);

export const thumbnailPostSchema = z
  .object({
    title: z.string().trim().min(1).max(40).optional(),
    highlightText: z.string().trim().min(1).max(32).optional(),
    badge: z.string().trim().min(1).max(16).optional(),
    subtitle: z.string().trim().min(1).max(48).optional(),
    metricValue: z.string().trim().min(1).max(16).optional(),
    metricLabel: z.string().trim().min(1).max(18).optional(),
    theme: themeEnumSchema.optional(),
    style: thumbnailStyleSchema.optional(),
    aspectRatio: thumbnailAspectSchema.optional(),
    accentColor: hexColorSchema.optional(),
    backgroundUploadId: z.string().trim().min(1).optional(),
    backgroundPath: z.string().trim().min(1).optional(),
    useLLM: z.boolean().optional(),
  })
  .strict();

export const thumbnailPatchSchema = z
  .object({
    title: z.string().trim().min(1).max(40).optional(),
    highlightText: z.string().trim().min(1).max(32).nullable().optional(),
    badge: z.string().trim().min(1).max(16).nullable().optional(),
    subtitle: z.string().trim().min(1).max(48).nullable().optional(),
    metricValue: z.string().trim().min(1).max(16).nullable().optional(),
    metricLabel: z.string().trim().min(1).max(18).nullable().optional(),
    theme: themeEnumSchema.optional(),
    style: thumbnailStyleSchema.optional(),
    aspectRatio: thumbnailAspectSchema.optional(),
    accentColor: hexColorSchema.nullable().optional(),
    backgroundUploadId: z.string().trim().min(1).nullable().optional(),
    backgroundPath: z.string().trim().min(1).nullable().optional(),
  })
  .strict();

export const summaryPostSchema = z
  .object({
    maxChars: z.number().int().min(50).max(500).optional(),
    platform: summaryPlatformSchema.optional(),
    instruction: z.string().trim().min(1).max(300).optional(),
    useLLM: z.boolean().optional(),
  })
  .strict();

export const summaryPatchSchema = z
  .object({
    summary: z.string().trim().min(1).optional(),
    tags: z.array(z.string().trim().min(1).max(24)).max(10).optional(),
    maxChars: z.number().int().min(50).max(500).optional(),
    platform: summaryPlatformSchema.optional(),
  })
  .strict();

export const handoffPostSchema = z
  .object({
    includeReferencePngs: z.boolean().optional(),
    stepMode: z.enum(["final", "progressive"]).optional(),
  })
  .strict();

export type PptxExportMode = "native" | "snapshot";
export type PptxChartMode = "auto" | "native" | "visual";

export const pptxPostSchema = z
  .object({
    mode: z.enum(["native", "snapshot"]).optional(),
    stepMode: z.enum(["final", "progressive"]).optional(),
    chartMode: z.enum(["auto", "native", "visual"]).optional(),
    includeNotes: z.boolean().optional(),
    compatSplitSlides: z.boolean().optional(),
    embedSearchableText: z.boolean().optional(),
    width: z.number().int().min(640).max(1920).optional(),
  })
  .strict();

export type PptxPostOptions = z.infer<typeof pptxPostSchema>;
