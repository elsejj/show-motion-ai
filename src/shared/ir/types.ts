export type SchemaVersion = "1.0";

export type SceneType =
  | "cover"
  | "statement"
  | "steps"
  | "compare"
  | "code"
  | "metrics"
  | "media"
  | "chart"
  | "table"
  | "cards"
  | "timeline";

export type MarkType = "highlight" | "underline" | "circle" | "zoom";

export type TransitionType =
  | "none"
  | "fade"
  | "slide-left"
  | "slide-up"
  | "wipe"
  | "iris"
  | "clock-wipe";

export type ThemeId = "tech-dark" | "clean-light" | "editorial";

export type CodeLanguage =
  | "typescript"
  | "javascript"
  | "python"
  | "go"
  | "rust"
  | "sql"
  | "bash"
  | "json"
  | "yaml";

export type AssetKind = "ai-image" | "mermaid" | "local-upload";

export type AssetAspectRatio = "16:9" | "4:3" | "1:1" | "9:16";

export type AssetFitMode = "cover" | "contain";

export type AlignmentSource =
  | "tts-native"
  | "forced-aligner"
  | "weighted-interpolation"
  | "mock";

export type BrandLogoPosition = "top-left" | "top-right" | "bottom-right";

export type BrandFontPreset = "modern-sans" | "tech-mono" | "editorial-serif";

export type FinanceColorScheme = "intl" | "cn";

export type SfxCueKind = "pop" | "tick" | "zoom" | "impact" | "none";

export type MediaType = "image" | "video";

export type VideoPlaybackMode = "loop" | "freeze-end";

export interface BrandKitConfig {
  name?: string;
  primaryColor?: string;
  secondaryColor?: string;
  canvasColor?: string;
  logoUploadId?: string;
  logoPath?: string;
  logoUrl?: string;
  logoPosition?: BrandLogoPosition;
  logoOpacity?: number;
  hideLogoOnCover?: boolean;
  imageStylePrefix?: string;
  fontPreset?: BrandFontPreset;
  financeColorScheme?: FinanceColorScheme;
}

export interface BrandKitPreset {
  id: string;
  name: string;
  theme?: ThemeId;
  brandKit: BrandKitConfig;
  createdAt: number;
  updatedAt: number;
}

export interface SpeakerVoiceConfig {
  voice: string;
  name?: string;
  speechRate?: number;
  voiceInstructions?: string[];
  accentColor?: string;
}

export interface ProjectMeta {
  title: string;
  theme: ThemeId;
  fps: 30 | 60;
  width: number;
  height: number;
  language: "zh-CN" | "en-US" | "mixed" | string;
  voice: string;
  voices?: Record<string, SpeakerVoiceConfig>;
  speechRate?: number;
  voiceInstructions?: string[];
  pronunciationDict?: string[];
  bgmTrack?: string;
  bgmVolumeDb?: number;
  sfxEnabled?: boolean;
  sfxVolumeDb?: number;
  burnCaptions: boolean;
  showChapterBar?: boolean;
  targetTotalDurationSec?: number;
  brandKit?: BrandKitConfig;
}

export interface EmphasisMark {
  id: string;
  mark: MarkType;
  targetText?: string;
  sfx?: SfxCueKind;
}

export interface CoverHighlightNode {
  label: string;
  value: string;
}

export type CoverHeroLayout = "rings" | "split-media" | "bg-scrim";

export interface CoverContent {
  title: string;
  titleAccent?: string;
  subtitle?: string;
  eyebrow?: string;
  badge?: string;
  author?: string;
  event?: string;
  date?: string;
  highlights?: CoverHighlightNode[];
  badgeId?: string;
  assetId?: string;
  heroLayout?: CoverHeroLayout;
}

export interface StatementContent {
  sectionLabel?: string;
  eyebrow?: string;
  variant?: "default" | "section-divider";
  statement: {
    id: string;
    text: string;
    accentText?: string;
    emphasis?: EmphasisMark;
  };
  detail?: string;
  attribution?: string;
}

export interface StepItem {
  id: string;
  label?: string;
  tag?: string;
  title: string;
  description?: string;
  metricLabel?: string;
  metricValue?: string;
  highlighted?: boolean;
  emphasis?: EmphasisMark;
}

export interface StepsSummary {
  label: string;
  value: string;
}

export interface StepsContent {
  badge?: string;
  title: string;
  subtitle?: string;
  summary?: StepsSummary;
  layout?: "vertical" | "horizontal";
  steps: StepItem[];
}

export interface CompareColumnItem {
  id?: string;
  text: string;
  value?: string;
  valueNote?: string;
  emphasis?: EmphasisMark;
}

export interface CompareColumn {
  id: string;
  eyebrow?: string;
  title: string;
  badge?: string;
  tone?: "neutral" | "positive" | "negative";
  items: CompareColumnItem[];
  summary?: string;
}

export interface CompareContent {
  badge?: string;
  title: string;
  subtitle?: string;
  slots: {
    left: CompareColumn;
    right: CompareColumn;
  };
}

export interface CodeHighlight {
  id: string;
  lines: [number, number];
  tag?: string;
  metric?: string;
  label?: string;
  description?: string;
  emphasis?: EmphasisMark;
}

export interface CodeFooterNote {
  label: string;
  value: string;
}

export interface CodePoint {
  id: string;
  badge?: string;
  title?: string;
  text: string;
  emphasis?: EmphasisMark;
}

export interface CodeContent {
  badge?: string;
  title: string;
  subtitle?: string;
  language: CodeLanguage;
  filename?: string;
  code: string;
  highlights: CodeHighlight[];
  points?: CodePoint[];
  footerNote?: CodeFooterNote;
}

export interface MetricCard {
  id: string;
  eyebrow?: string;
  label: string;
  value: string;
  unit?: string;
  delta?: string;
  trend?: "up" | "down" | "flat";
  accent?: "primary" | "secondary" | "positive" | "negative";
  highlighted?: boolean;
  animateValue?: boolean;
  caption?: string;
  emphasis?: EmphasisMark;
}

export interface MetricsContextItem {
  label: string;
  value: string;
}

export interface MetricsContent {
  badge?: string;
  title: string;
  subtitle?: string;
  cards: MetricCard[];
  contextItems?: MetricsContextItem[];
}

export interface RegionZoom {
  x: number;
  y: number;
  width: number;
  height: number;
  durationFrames?: number;
}

export interface MediaPoint {
  id: string;
  badge?: string;
  title?: string;
  text: string;
  emphasis?: EmphasisMark;
  regionZoom?: RegionZoom;
}

export interface MediaContent {
  badge?: string;
  title: string;
  titleAccent?: string;
  subtitle?: string;
  layout: "split-left-text" | "split-right-text" | "hero-media" | "dual-media";
  assetId: string;
  caption?: string;
  captionTag?: string;
  secondaryAssetId?: string;
  secondaryCaption?: string;
  secondaryCaptionTag?: string;
  points: MediaPoint[];
}

export type ChartType =
  | "bar"
  | "line"
  | "pie"
  | "funnel"
  | "diverging-bar"
  | "combo";

export type ChartAxisSide = "left" | "right";

export type ChartSeriesRenderAs = "bar" | "line";

export type ChartSeriesTone = "primary" | "secondary" | "positive" | "negative";

export interface ChartSeries {
  id: string;
  name: string;
  tone?: ChartSeriesTone;
  renderAs?: ChartSeriesRenderAs;
  yAxis?: ChartAxisSide;
}

export interface ChartDataItem {
  id: string;
  label: string;
  values: number[];
  annotation?: string;
  highlighted?: boolean;
  emphasis?: EmphasisMark;
}

export interface ChartInsight {
  id: string;
  label: string;
  value: string;
  emphasis?: EmphasisMark;
}

export type ChartScaleType = "linear" | "log";

export type ChartValueFormat =
  | "auto"
  | "raw"
  | "compact"
  | "percent"
  | "wan"
  | "yi";

export type ChartReferenceLineTone = "primary" | "secondary" | "positive" | "negative";

export interface ChartReferenceLine {
  value: number;
  label?: string;
  tone?: ChartReferenceLineTone;
  yAxis?: ChartAxisSide;
}

export interface ChartEvent {
  id: string;
  index: number;
  label: string;
  tone?: ChartReferenceLineTone;
  sfx?: SfxCueKind;
}

export interface ChartContent {
  badge?: string;
  title: string;
  subtitle?: string;
  chartType: ChartType;
  scaleType?: ChartScaleType;
  valueFormat?: ChartValueFormat;
  secondaryScaleType?: ChartScaleType;
  secondaryValueFormat?: ChartValueFormat;
  referenceLine?: ChartReferenceLine;
  colorBySign?: boolean;
  drawDurationMs?: number;
  unit?: string;
  secondaryUnit?: string;
  sourceNote?: string;
  series: ChartSeries[];
  data: ChartDataItem[];
  events?: ChartEvent[];
  insights?: ChartInsight[];
}

export type TableColumnAlign = "left" | "center" | "right";

export interface TableColumn {
  id: string;
  label: string;
  align?: TableColumnAlign;
}

export interface TableRow {
  id: string;
  cells: string[];
}

export type TableHighlightScope = "cell" | "row" | "column";

export type TableHighlightTone = "primary" | "secondary" | "positive" | "negative";

export interface TableHighlight {
  id: string;
  scope: TableHighlightScope;
  rowId?: string;
  colId?: string;
  tone?: TableHighlightTone;
  tag?: string;
  label?: string;
  note?: string;
  sfx?: SfxCueKind;
}

export interface TableContent {
  badge?: string;
  title: string;
  subtitle?: string;
  highlightFirstColumn?: boolean;
  columns: TableColumn[];
  rows: TableRow[];
  highlights: TableHighlight[];
  sourceNote?: string;
}

export type CardWallTone = "primary" | "secondary" | "positive" | "negative";

export interface CardWallItem {
  id: string;
  badge?: string;
  tag?: string;
  title: string;
  description: string;
  metric?: string;
  tone?: CardWallTone;
  highlighted?: boolean;
  emphasis?: EmphasisMark;
}

export interface CardsContent {
  badge?: string;
  title: string;
  subtitle?: string;
  columns?: 2 | 3;
  cards: CardWallItem[];
  footerNote?: {
    label: string;
    value: string;
  };
}

export type TimelineMilestoneStatus = "done" | "active" | "upcoming";

export interface TimelineMilestone {
  id: string;
  timeLabel: string;
  tag?: string;
  title: string;
  description?: string;
  status?: TimelineMilestoneStatus;
  highlighted?: boolean;
  emphasis?: EmphasisMark;
}

export interface TimelineContent {
  badge?: string;
  title: string;
  subtitle?: string;
  orientation?: "horizontal" | "vertical";
  milestones: TimelineMilestone[];
  summary?: {
    label: string;
    value: string;
  };
}

export type SceneContent =
  | CoverContent
  | StatementContent
  | StepsContent
  | CompareContent
  | CodeContent
  | MetricsContent
  | MediaContent
  | ChartContent
  | TableContent
  | CardsContent
  | TimelineContent;

export interface AssetFocalPoint {
  x: number;
  y: number;
}

export interface AssetRequest {
  id: string;
  kind: AssetKind;
  prompt: string;
  aspectRatio?: AssetAspectRatio;
  fit?: AssetFitMode;
  focalPoint?: AssetFocalPoint;
  themeBlend?: boolean;
  uploadId?: string;
  path?: string;
  fallbackText?: string;
  mediaType?: MediaType;
  playbackMode?: VideoPlaybackMode;
  trimStartSec?: number;
  trimEndSec?: number;
  muted?: boolean;
}

export interface DraftSceneBase {
  id: string;
  chapter?: string;
  transition: TransitionType;
  assets?: AssetRequest[];
  narration: string;
  voice?: string;
  speechRate?: number;
  voiceInstructions?: string[];
  bgmTrack?: string;
  bgmVolumeDb?: number;
  holdAfterMs?: number;
  minDurationMs?: number;
  targetDurationMs?: number;
  maxDurationMs?: number;
  notes?: string;
}

export type CoverDraftScene = DraftSceneBase & {
  type: "cover";
  content: CoverContent;
};

export type StatementDraftScene = DraftSceneBase & {
  type: "statement";
  content: StatementContent;
};

export type StepsDraftScene = DraftSceneBase & {
  type: "steps";
  content: StepsContent;
};

export type CompareDraftScene = DraftSceneBase & {
  type: "compare";
  content: CompareContent;
};

export type CodeDraftScene = DraftSceneBase & {
  type: "code";
  content: CodeContent;
};

export type MetricsDraftScene = DraftSceneBase & {
  type: "metrics";
  content: MetricsContent;
};

export type MediaDraftScene = DraftSceneBase & {
  type: "media";
  content: MediaContent;
};

export type ChartDraftScene = DraftSceneBase & {
  type: "chart";
  content: ChartContent;
};

export type TableDraftScene = DraftSceneBase & {
  type: "table";
  content: TableContent;
};

export type CardsDraftScene = DraftSceneBase & {
  type: "cards";
  content: CardsContent;
};

export type TimelineDraftScene = DraftSceneBase & {
  type: "timeline";
  content: TimelineContent;
};

export type DraftScene =
  | CoverDraftScene
  | StatementDraftScene
  | StepsDraftScene
  | CompareDraftScene
  | CodeDraftScene
  | MetricsDraftScene
  | MediaDraftScene
  | ChartDraftScene
  | TableDraftScene
  | CardsDraftScene
  | TimelineDraftScene;

export interface DraftIR {
  schemaVersion: SchemaVersion;
  meta: ProjectMeta;
  scenes: DraftScene[];
}

export interface ResolvedAsset {
  id: string;
  kind: AssetKind;
  assetHash: string;
  status: "ready" | "mock" | "degraded";
  url: string | null;
  width?: number;
  height?: number;
  mediaType?: MediaType;
  durationSec?: number;
  errorMessage?: string;
}

export interface CaptionSegment {
  text: string;
  startFrame: number;
  endFrame: number;
  speakerId?: string;
  speakerName?: string;
}

export interface VisualCue {
  frame: number;
  action: "show" | "mark";
  targetId: string;
  style?: MarkType;
  sfx?: SfxCueKind;
}

export interface FinalSceneAudio {
  audioHash: string;
  url: string | null;
  durationMs: number;
  leadInFrames: number;
  tailPaddingFrames: number;
  alignmentSource: AlignmentSource;
  captions: CaptionSegment[];
}

export type FinalScene = DraftScene & {
  hydrationState: "real" | "mock";
  contentHash: string;
  startFrame: number;
  durationInFrames: number;
  transitionDurationFrames: number;
  resolvedAssets: Record<string, ResolvedAsset>;
  audio: FinalSceneAudio;
  cues: VisualCue[];
};

export interface FinalMeta extends ProjectMeta {
  totalDurationInFrames: number;
  isMock: boolean;
}

export interface FinalIR {
  schemaVersion: SchemaVersion;
  meta: FinalMeta;
  scenes: FinalScene[];
}
