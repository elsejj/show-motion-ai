import { z } from "zod";
import type {
  AssetRequest,
  BrandKitConfig,
  BrandKitPreset,
  CardsContent,
  ChartContent,
  ChartDataItem,
  ChartEvent,
  ChartInsight,
  ChartReferenceLine,
  ChartSeries,
  CodeContent,
  CompareContent,
  CoverContent,
  DraftIR,
  DraftScene,
  EmphasisMark,
  FinalIR,
  FinalScene,
  MediaContent,
  MetricsContent,
  ProjectMeta,
  RegionZoom,
  SpeakerVoiceConfig,
  StatementContent,
  StepsContent,
  TableColumn,
  TableContent,
  TableHighlight,
  TableRow,
  TimelineContent,
} from "./types";

export const ID_PATTERN = /^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/;

export const idSchema = z.string().regex(ID_PATTERN, {
  message: "ID must match /^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/",
});

export const sceneTypeSchema = z.enum([
  "cover",
  "statement",
  "steps",
  "compare",
  "code",
  "metrics",
  "media",
  "chart",
  "table",
  "cards",
  "timeline",
]);

export const markTypeSchema = z.enum(["highlight", "underline", "circle", "zoom"]);

export const transitionTypeSchema = z.enum([
  "none",
  "fade",
  "slide-left",
  "slide-up",
  "wipe",
  "iris",
  "clock-wipe",
]);

export const themeIdSchema = z.enum(["tech-dark", "clean-light", "editorial"]);

export const codeLanguageSchema = z.enum([
  "typescript",
  "javascript",
  "python",
  "go",
  "rust",
  "sql",
  "bash",
  "json",
  "yaml",
]);

export const assetKindSchema = z.enum(["ai-image", "mermaid", "local-upload"]);

export const assetAspectRatioSchema = z.enum(["16:9", "4:3", "1:1", "9:16"]);

export const assetFitModeSchema = z.enum(["cover", "contain"]);

export const alignmentSourceSchema = z.enum([
  "tts-native",
  "forced-aligner",
  "weighted-interpolation",
  "mock",
]);

export const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

export const hexColorSchema = z.string().regex(HEX_COLOR_PATTERN, {
  message: "Color must be a 6-digit hex string (#RRGGBB)",
});

export const brandLogoPositionSchema = z.enum([
  "top-left",
  "top-right",
  "bottom-right",
]);

export const brandFontPresetSchema = z.enum([
  "modern-sans",
  "tech-mono",
  "editorial-serif",
]);

export const financeColorSchemeSchema = z.enum(["intl", "cn"]);

export const sfxCueKindSchema = z.enum(["pop", "tick", "zoom", "impact", "none"]);

export const mediaTypeSchema = z.enum(["image", "video"]);

export const videoPlaybackModeSchema = z.enum(["loop", "freeze-end"]);

export const regionZoomSchema: z.ZodType<RegionZoom> = z.strictObject({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  width: z.number().min(0.1).max(1),
  height: z.number().min(0.1).max(1),
  durationFrames: z.number().int().min(1).max(600).optional(),
});

export const brandKitSchema: z.ZodType<BrandKitConfig> = z.strictObject({
  name: z.string().min(1).max(60).optional(),
  primaryColor: hexColorSchema.optional(),
  secondaryColor: hexColorSchema.optional(),
  canvasColor: hexColorSchema.optional(),
  logoUploadId: z.string().min(1).optional(),
  logoPath: z.string().min(1).optional(),
  logoUrl: z.string().min(1).optional(),
  logoPosition: brandLogoPositionSchema.optional(),
  logoOpacity: z.number().min(0.2).max(1.0).optional(),
  hideLogoOnCover: z.boolean().optional(),
  imageStylePrefix: z.string().max(300).optional(),
  fontPreset: brandFontPresetSchema.optional(),
  financeColorScheme: financeColorSchemeSchema.optional(),
});

export const brandKitPresetSchema: z.ZodType<BrandKitPreset> = z.strictObject({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
  name: z.string().min(1).max(60),
  theme: themeIdSchema.optional(),
  brandKit: brandKitSchema,
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
});

export const speakerVoiceConfigSchema: z.ZodType<SpeakerVoiceConfig> =
  z.strictObject({
    voice: z.string().min(1),
    name: z.string().min(1).max(20).optional(),
    speechRate: z.number().min(0.8).max(1.3).optional(),
    voiceInstructions: z.array(z.string().min(1)).optional(),
    accentColor: hexColorSchema.optional(),
  });

export const projectMetaSchema: z.ZodType<ProjectMeta> = z.strictObject({
  title: z.string().min(1),
  theme: themeIdSchema,
  fps: z.union([z.literal(30), z.literal(60)]),
  width: z.number().int().min(320).max(3840),
  height: z.number().int().min(320).max(3840),
  language: z.string().min(1),
  voice: z.string().min(1),
  voices: z.record(z.string(), speakerVoiceConfigSchema).optional(),
  speechRate: z.number().min(0.8).max(1.3).optional(),
  voiceInstructions: z.array(z.string().min(1)).optional(),
  pronunciationDict: z.array(z.string().min(1)).optional(),
  bgmTrack: z.string().optional(),
  bgmVolumeDb: z.number().min(-36).max(-6).optional(),
  sfxEnabled: z.boolean().optional(),
  sfxVolumeDb: z.number().min(-36).max(-6).optional(),
  burnCaptions: z.boolean(),
  showChapterBar: z.boolean().optional(),
  targetTotalDurationSec: z.number().min(5).max(3600).optional(),
  brandKit: brandKitSchema.optional(),
});

export const emphasisMarkSchema: z.ZodType<EmphasisMark> = z.strictObject({
  id: idSchema,
  mark: markTypeSchema,
  targetText: z.string().min(1).optional(),
  sfx: sfxCueKindSchema.optional(),
});

export const coverContentSchema: z.ZodType<CoverContent> = z.strictObject({
  title: z.string().min(1),
  titleAccent: z.string().min(1).optional(),
  subtitle: z.string().optional(),
  eyebrow: z.string().optional(),
  badge: z.string().min(1).optional(),
  author: z.string().optional(),
  event: z.string().min(1).optional(),
  date: z.string().min(1).optional(),
  highlights: z
    .array(
      z.strictObject({
        label: z.string().min(1),
        value: z.string().min(1),
      }),
    )
    .max(2)
    .optional(),
  badgeId: idSchema.optional(),
  assetId: idSchema.optional(),
  heroLayout: z.enum(["rings", "split-media", "bg-scrim"]).optional(),
});

export const statementContentSchema: z.ZodType<StatementContent> = z.strictObject({
  sectionLabel: z.string().min(1).optional(),
  eyebrow: z.string().optional(),
  variant: z.enum(["default", "section-divider"]).optional(),
  statement: z.strictObject({
    id: idSchema,
    text: z.string().min(1),
    accentText: z.string().min(1).optional(),
    emphasis: emphasisMarkSchema.optional(),
  }),
  detail: z.string().min(1).optional(),
  attribution: z.string().optional(),
});

export const stepsContentSchema: z.ZodType<StepsContent> = z.strictObject({
  badge: z.string().min(1).optional(),
  title: z.string().min(1),
  subtitle: z.string().min(1).optional(),
  summary: z
    .strictObject({
      label: z.string().min(1),
      value: z.string().min(1),
    })
    .optional(),
  layout: z.enum(["vertical", "horizontal"]).optional(),
  steps: z
    .array(
      z.strictObject({
        id: idSchema,
        label: z.string().optional(),
        tag: z.string().min(1).optional(),
        title: z.string().min(1),
        description: z.string().optional(),
        metricLabel: z.string().min(1).optional(),
        metricValue: z.string().min(1).optional(),
        highlighted: z.boolean().optional(),
        emphasis: emphasisMarkSchema.optional(),
      }),
    )
    .min(1)
    .max(5),
});

export const compareColumnSchema = z.strictObject({
  id: idSchema,
  eyebrow: z.string().min(1).optional(),
  title: z.string().min(1),
  badge: z.string().min(1).optional(),
  tone: z.enum(["neutral", "positive", "negative"]).optional(),
  items: z
    .array(
      z.strictObject({
        id: idSchema.optional(),
        text: z.string().min(1),
        value: z.string().min(1).optional(),
        valueNote: z.string().min(1).optional(),
        emphasis: emphasisMarkSchema.optional(),
      }),
    )
    .max(4),
  summary: z.string().min(1).optional(),
});

export const compareContentSchema: z.ZodType<CompareContent> = z.strictObject({
  badge: z.string().min(1).optional(),
  title: z.string().min(1),
  subtitle: z.string().min(1).optional(),
  slots: z.strictObject({
    left: compareColumnSchema,
    right: compareColumnSchema,
  }),
});

export const codePointSchema = z.strictObject({
  id: idSchema,
  badge: z.string().min(1).optional(),
  title: z.string().min(1).optional(),
  text: z.string().min(1),
  emphasis: emphasisMarkSchema.optional(),
});

export const codeContentSchema: z.ZodType<CodeContent> = z.strictObject({
  badge: z.string().min(1).optional(),
  title: z.string().min(1),
  subtitle: z.string().min(1).optional(),
  language: codeLanguageSchema,
  filename: z.string().optional(),
  code: z.string().min(1),
  highlights: z.array(
    z.strictObject({
      id: idSchema,
      lines: z.tuple([z.number().int().min(1), z.number().int().min(1)]),
      tag: z.string().min(1).optional(),
      metric: z.string().min(1).optional(),
      label: z.string().optional(),
      description: z.string().min(1).optional(),
      emphasis: emphasisMarkSchema.optional(),
    }),
  ),
  points: z.array(codePointSchema).max(5).optional(),
  footerNote: z
    .strictObject({
      label: z.string().min(1),
      value: z.string().min(1),
    })
    .optional(),
});

export const metricsContentSchema: z.ZodType<MetricsContent> = z.strictObject({
  badge: z.string().min(1).optional(),
  title: z.string().min(1),
  subtitle: z.string().min(1).optional(),
  cards: z
    .array(
      z.strictObject({
        id: idSchema,
        eyebrow: z.string().min(1).optional(),
        label: z.string().min(1),
        value: z.string().min(1),
        unit: z.string().min(1).optional(),
        delta: z.string().optional(),
        trend: z.enum(["up", "down", "flat"]).optional(),
        accent: z.enum(["primary", "secondary", "positive", "negative"]).optional(),
        highlighted: z.boolean().optional(),
        animateValue: z.boolean().optional(),
        caption: z.string().optional(),
        emphasis: emphasisMarkSchema.optional(),
      }),
    )
    .min(2)
    .max(4),
  contextItems: z
    .array(
      z.strictObject({
        label: z.string().min(1),
        value: z.string().min(1),
      }),
    )
    .max(4)
    .optional(),
});

export const mediaContentSchema: z.ZodType<MediaContent> = z.strictObject({
  badge: z.string().min(1).optional(),
  title: z.string().min(1),
  titleAccent: z.string().min(1).optional(),
  subtitle: z.string().min(1).optional(),
  layout: z.enum(["split-left-text", "split-right-text", "hero-media", "dual-media"]),
  assetId: idSchema,
  caption: z.string().optional(),
  captionTag: z.string().min(1).optional(),
  secondaryAssetId: idSchema.optional(),
  secondaryCaption: z.string().optional(),
  secondaryCaptionTag: z.string().min(1).optional(),
  points: z
    .array(
      z.strictObject({
        id: idSchema,
        badge: z.string().min(1).optional(),
        title: z.string().min(1).optional(),
        text: z.string().min(1),
        emphasis: emphasisMarkSchema.optional(),
        regionZoom: regionZoomSchema.optional(),
      }),
    )
    .max(6),
});

export const chartTypeSchema = z.enum([
  "bar",
  "line",
  "pie",
  "funnel",
  "diverging-bar",
  "combo",
]);

export const chartAxisSideSchema = z.enum(["left", "right"]);

export const chartSeriesRenderAsSchema = z.enum(["bar", "line"]);

export const chartScaleTypeSchema = z.enum(["linear", "log"]);

export const chartValueFormatSchema = z.enum([
  "auto",
  "raw",
  "compact",
  "percent",
  "wan",
  "yi",
]);

export const chartReferenceLineToneSchema = z.enum([
  "primary",
  "secondary",
  "positive",
  "negative",
]);

export const chartReferenceLineSchema: z.ZodType<ChartReferenceLine> = z.strictObject({
  value: z.number().finite(),
  label: z.string().min(1).optional(),
  tone: chartReferenceLineToneSchema.optional(),
  yAxis: chartAxisSideSchema.optional(),
});

export const chartEventSchema: z.ZodType<ChartEvent> = z.strictObject({
  id: idSchema,
  index: z.number().int().min(0),
  label: z.string().min(1),
  tone: chartReferenceLineToneSchema.optional(),
  sfx: sfxCueKindSchema.optional(),
});

export const chartSeriesToneSchema = z.enum([
  "primary",
  "secondary",
  "positive",
  "negative",
]);

export const chartSeriesSchema: z.ZodType<ChartSeries> = z.strictObject({
  id: idSchema,
  name: z.string().min(1),
  tone: chartSeriesToneSchema.optional(),
  renderAs: chartSeriesRenderAsSchema.optional(),
  yAxis: chartAxisSideSchema.optional(),
});

export const chartDataItemSchema: z.ZodType<ChartDataItem> = z.strictObject({
  id: idSchema,
  label: z.string().min(1),
  values: z.array(z.number().finite()).min(1).max(3),
  annotation: z.string().min(1).optional(),
  highlighted: z.boolean().optional(),
  emphasis: emphasisMarkSchema.optional(),
});

export const chartInsightSchema: z.ZodType<ChartInsight> = z.strictObject({
  id: idSchema,
  label: z.string().min(1),
  value: z.string().min(1),
  emphasis: emphasisMarkSchema.optional(),
});

export const chartContentSchema: z.ZodType<ChartContent> = z.strictObject({
  badge: z.string().min(1).optional(),
  title: z.string().min(1),
  subtitle: z.string().min(1).optional(),
  chartType: chartTypeSchema,
  scaleType: chartScaleTypeSchema.optional(),
  valueFormat: chartValueFormatSchema.optional(),
  secondaryScaleType: chartScaleTypeSchema.optional(),
  secondaryValueFormat: chartValueFormatSchema.optional(),
  referenceLine: chartReferenceLineSchema.optional(),
  colorBySign: z.boolean().optional(),
  drawDurationMs: z.number().int().min(300).max(30000).optional(),
  unit: z.string().min(1).optional(),
  secondaryUnit: z.string().min(1).optional(),
  sourceNote: z.string().min(1).optional(),
  series: z.array(chartSeriesSchema).min(1).max(3),
  data: z.array(chartDataItemSchema).min(2).max(250),
  events: z.array(chartEventSchema).max(8).optional(),
  insights: z.array(chartInsightSchema).max(2).optional(),
});

export const tableColumnAlignSchema = z.enum(["left", "center", "right"]);

export const tableColumnSchema: z.ZodType<TableColumn> = z.strictObject({
  id: idSchema,
  label: z.string().min(1),
  align: tableColumnAlignSchema.optional(),
});

export const tableRowSchema: z.ZodType<TableRow> = z.strictObject({
  id: idSchema,
  cells: z.array(z.string()).min(2).max(6),
});

export const tableHighlightScopeSchema = z.enum(["cell", "row", "column"]);

export const tableHighlightToneSchema = z.enum([
  "primary",
  "secondary",
  "positive",
  "negative",
]);

export const tableHighlightSchema: z.ZodType<TableHighlight> = z.strictObject({
  id: idSchema,
  scope: tableHighlightScopeSchema,
  rowId: idSchema.optional(),
  colId: idSchema.optional(),
  tone: tableHighlightToneSchema.optional(),
  tag: z.string().min(1).optional(),
  label: z.string().min(1).optional(),
  note: z.string().min(1).optional(),
  sfx: sfxCueKindSchema.optional(),
});

export const tableContentSchema: z.ZodType<TableContent> = z.strictObject({
  badge: z.string().min(1).optional(),
  title: z.string().min(1),
  subtitle: z.string().min(1).optional(),
  highlightFirstColumn: z.boolean().optional(),
  columns: z.array(tableColumnSchema).min(2).max(6),
  rows: z.array(tableRowSchema).min(2).max(8),
  highlights: z.array(tableHighlightSchema),
  sourceNote: z.string().min(1).optional(),
});

export const cardsContentSchema: z.ZodType<CardsContent> = z.strictObject({
  badge: z.string().min(1).optional(),
  title: z.string().min(1),
  subtitle: z.string().min(1).optional(),
  columns: z.union([z.literal(2), z.literal(3)]).optional(),
  cards: z
    .array(
      z.strictObject({
        id: idSchema,
        badge: z.string().min(1).optional(),
        tag: z.string().min(1).optional(),
        title: z.string().min(1),
        description: z.string().min(1),
        metric: z.string().min(1).optional(),
        tone: z.enum(["primary", "secondary", "positive", "negative"]).optional(),
        highlighted: z.boolean().optional(),
        emphasis: emphasisMarkSchema.optional(),
      }),
    )
    .min(2)
    .max(6),
  footerNote: z
    .strictObject({
      label: z.string().min(1),
      value: z.string().min(1),
    })
    .optional(),
});

export const timelineContentSchema: z.ZodType<TimelineContent> = z.strictObject({
  badge: z.string().min(1).optional(),
  title: z.string().min(1),
  subtitle: z.string().min(1).optional(),
  orientation: z.enum(["horizontal", "vertical"]).optional(),
  milestones: z
    .array(
      z.strictObject({
        id: idSchema,
        timeLabel: z.string().min(1),
        tag: z.string().min(1).optional(),
        title: z.string().min(1),
        description: z.string().optional(),
        status: z.enum(["done", "active", "upcoming"]).optional(),
        highlighted: z.boolean().optional(),
        emphasis: emphasisMarkSchema.optional(),
      }),
    )
    .min(2)
    .max(6),
  summary: z
    .strictObject({
      label: z.string().min(1),
      value: z.string().min(1),
    })
    .optional(),
});

export const assetRequestSchema: z.ZodType<AssetRequest> = z.strictObject({
  id: idSchema,
  kind: assetKindSchema,
  prompt: z.string(),
  aspectRatio: assetAspectRatioSchema.optional(),
  fit: assetFitModeSchema.optional(),
  focalPoint: z
    .strictObject({
      x: z.number().min(0).max(1),
      y: z.number().min(0).max(1),
    })
    .optional(),
  themeBlend: z.boolean().optional(),
  uploadId: z.string().min(1).optional(),
  path: z.string().min(1).optional(),
  fallbackText: z.string().optional(),
  mediaType: mediaTypeSchema.optional(),
  playbackMode: videoPlaybackModeSchema.optional(),
  trimStartSec: z.number().min(0).optional(),
  trimEndSec: z.number().positive().optional(),
  muted: z.boolean().optional(),
});

const draftSceneBaseShape = {
  id: idSchema,
  chapter: z.string().min(1).optional(),
  transition: transitionTypeSchema,
  assets: z.array(assetRequestSchema).optional(),
  narration: z.string(),
  voice: z.string().min(1).optional(),
  speechRate: z.number().min(0.8).max(1.3).optional(),
  voiceInstructions: z.array(z.string().min(1)).optional(),
  bgmTrack: z.string().min(1).optional(),
  bgmVolumeDb: z.number().min(-36).max(-6).optional(),
  holdAfterMs: z.number().int().min(0).max(15000).optional(),
  minDurationMs: z.number().int().min(500).max(30000).optional(),
  targetDurationMs: z.number().int().min(500).max(60000).optional(),
  maxDurationMs: z.number().int().min(500).max(60000).optional(),
  notes: z.string().optional(),
};

export const draftSceneSchema = z.discriminatedUnion("type", [
  z.strictObject({
    ...draftSceneBaseShape,
    type: z.literal("cover"),
    content: coverContentSchema,
  }),
  z.strictObject({
    ...draftSceneBaseShape,
    type: z.literal("statement"),
    content: statementContentSchema,
  }),
  z.strictObject({
    ...draftSceneBaseShape,
    type: z.literal("steps"),
    content: stepsContentSchema,
  }),
  z.strictObject({
    ...draftSceneBaseShape,
    type: z.literal("compare"),
    content: compareContentSchema,
  }),
  z.strictObject({
    ...draftSceneBaseShape,
    type: z.literal("code"),
    content: codeContentSchema,
  }),
  z.strictObject({
    ...draftSceneBaseShape,
    type: z.literal("metrics"),
    content: metricsContentSchema,
  }),
  z.strictObject({
    ...draftSceneBaseShape,
    type: z.literal("media"),
    content: mediaContentSchema,
  }),
  z.strictObject({
    ...draftSceneBaseShape,
    type: z.literal("chart"),
    content: chartContentSchema,
  }),
  z.strictObject({
    ...draftSceneBaseShape,
    type: z.literal("table"),
    content: tableContentSchema,
  }),
  z.strictObject({
    ...draftSceneBaseShape,
    type: z.literal("cards"),
    content: cardsContentSchema,
  }),
  z.strictObject({
    ...draftSceneBaseShape,
    type: z.literal("timeline"),
    content: timelineContentSchema,
  }),
]) as z.ZodType<DraftScene>;

export const draftIRSchema: z.ZodType<DraftIR> = z.strictObject({
  schemaVersion: z.literal("1.0"),
  meta: projectMetaSchema,
  scenes: z.array(draftSceneSchema).min(1).max(40),
});

export const resolvedAssetSchema = z.strictObject({
  id: idSchema,
  kind: assetKindSchema,
  assetHash: z.string().min(1),
  status: z.enum(["ready", "mock", "degraded"]),
  url: z.string().nullable(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  mediaType: mediaTypeSchema.optional(),
  durationSec: z.number().nonnegative().optional(),
  errorMessage: z.string().optional(),
});

export const captionSegmentSchema = z.strictObject({
  text: z.string(),
  startFrame: z.number().int().min(0),
  endFrame: z.number().int().min(1),
  speakerId: idSchema.optional(),
  speakerName: z.string().min(1).optional(),
});

export const visualCueSchema = z.strictObject({
  frame: z.number().int().min(0),
  action: z.enum(["show", "mark"]),
  targetId: idSchema,
  style: markTypeSchema.optional(),
  sfx: sfxCueKindSchema.optional(),
});

export const finalSceneAudioSchema = z.strictObject({
  audioHash: z.string().min(1),
  url: z.string().nullable(),
  durationMs: z.number().int().min(0),
  leadInFrames: z.number().int().min(0),
  tailPaddingFrames: z.number().int().min(0),
  alignmentSource: alignmentSourceSchema,
  captions: z.array(captionSegmentSchema),
});

const finalSceneExtensionShape = {
  hydrationState: z.enum(["real", "mock"]),
  contentHash: z.string().min(1),
  startFrame: z.number().int().min(0),
  durationInFrames: z.number().int().min(1),
  transitionDurationFrames: z.number().int().min(0),
  resolvedAssets: z.record(z.string(), resolvedAssetSchema),
  audio: finalSceneAudioSchema,
  cues: z.array(visualCueSchema),
};

export const finalSceneSchema = z.discriminatedUnion("type", [
  z.strictObject({
    ...draftSceneBaseShape,
    ...finalSceneExtensionShape,
    type: z.literal("cover"),
    content: coverContentSchema,
  }),
  z.strictObject({
    ...draftSceneBaseShape,
    ...finalSceneExtensionShape,
    type: z.literal("statement"),
    content: statementContentSchema,
  }),
  z.strictObject({
    ...draftSceneBaseShape,
    ...finalSceneExtensionShape,
    type: z.literal("steps"),
    content: stepsContentSchema,
  }),
  z.strictObject({
    ...draftSceneBaseShape,
    ...finalSceneExtensionShape,
    type: z.literal("compare"),
    content: compareContentSchema,
  }),
  z.strictObject({
    ...draftSceneBaseShape,
    ...finalSceneExtensionShape,
    type: z.literal("code"),
    content: codeContentSchema,
  }),
  z.strictObject({
    ...draftSceneBaseShape,
    ...finalSceneExtensionShape,
    type: z.literal("metrics"),
    content: metricsContentSchema,
  }),
  z.strictObject({
    ...draftSceneBaseShape,
    ...finalSceneExtensionShape,
    type: z.literal("media"),
    content: mediaContentSchema,
  }),
  z.strictObject({
    ...draftSceneBaseShape,
    ...finalSceneExtensionShape,
    type: z.literal("chart"),
    content: chartContentSchema,
  }),
  z.strictObject({
    ...draftSceneBaseShape,
    ...finalSceneExtensionShape,
    type: z.literal("table"),
    content: tableContentSchema,
  }),
  z.strictObject({
    ...draftSceneBaseShape,
    ...finalSceneExtensionShape,
    type: z.literal("cards"),
    content: cardsContentSchema,
  }),
  z.strictObject({
    ...draftSceneBaseShape,
    ...finalSceneExtensionShape,
    type: z.literal("timeline"),
    content: timelineContentSchema,
  }),
]) as z.ZodType<FinalScene>;

export const finalMetaSchema = z.strictObject({
  title: z.string().min(1),
  theme: themeIdSchema,
  fps: z.union([z.literal(30), z.literal(60)]),
  width: z.number().int().min(320).max(3840),
  height: z.number().int().min(320).max(3840),
  language: z.string().min(1),
  voice: z.string().min(1),
  voices: z.record(z.string(), speakerVoiceConfigSchema).optional(),
  speechRate: z.number().min(0.8).max(1.3).optional(),
  voiceInstructions: z.array(z.string().min(1)).optional(),
  pronunciationDict: z.array(z.string().min(1)).optional(),
  bgmTrack: z.string().optional(),
  bgmVolumeDb: z.number().min(-36).max(-6).optional(),
  sfxEnabled: z.boolean().optional(),
  sfxVolumeDb: z.number().min(-36).max(-6).optional(),
  burnCaptions: z.boolean(),
  showChapterBar: z.boolean().optional(),
  targetTotalDurationSec: z.number().min(5).max(3600).optional(),
  brandKit: brandKitSchema.optional(),
  totalDurationInFrames: z.number().int().min(1),
  isMock: z.boolean(),
});

export const finalIRSchema: z.ZodType<FinalIR> = z.strictObject({
  schemaVersion: z.literal("1.0"),
  meta: finalMetaSchema,
  scenes: z.array(finalSceneSchema).min(1).max(40),
});

const LLM_STRIP_SCHEMA_KEYS = new Set([
  "pattern",
  "minLength",
  "maxLength",
  "minItems",
  "maxItems",
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "$schema",
]);

function simplifySchemaNode(node: unknown): unknown {
  if (Array.isArray(node)) {
    return node.map(simplifySchemaNode);
  }
  if (node && typeof node === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(node)) {
      if (LLM_STRIP_SCHEMA_KEYS.has(key)) continue;
      if (key === "prefixItems" && Array.isArray(value)) {
        out.items = simplifySchemaNode(value[0] ?? { type: "number" });
        continue;
      }
      out[key] = simplifySchemaNode(value);
    }
    return out;
  }
  return node;
}

export function simplifyJsonSchemaForLLM(
  node: Record<string, unknown>,
): Record<string, unknown> {
  return simplifySchemaNode(node) as Record<string, unknown>;
}

export function getDraftIRJsonSchema(): Record<string, unknown> {
  return simplifyJsonSchemaForLLM(
    z.toJSONSchema(draftIRSchema) as Record<string, unknown>,
  );
}

export function getSingleSceneJsonSchema(): Record<string, unknown> {
  return simplifyJsonSchemaForLLM(
    z.toJSONSchema(draftSceneSchema) as Record<string, unknown>,
  );
}
