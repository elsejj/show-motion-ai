export type SchemaVersion = "1.0";

export type SceneType =
  | "cover"
  | "statement"
  | "steps"
  | "compare"
  | "code"
  | "metrics"
  | "media";

export type MarkType = "highlight" | "underline" | "circle" | "zoom";

export type TransitionType = "none" | "fade" | "slide-left" | "wipe";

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

export type AlignmentSource =
  | "tts-native"
  | "forced-aligner"
  | "weighted-interpolation"
  | "mock";

export interface ProjectMeta {
  title: string;
  theme: ThemeId;
  fps: 30 | 60;
  width: number;
  height: number;
  language: "zh-CN" | "en-US" | "mixed" | string;
  voice: string;
  speechRate?: number;
  voiceInstructions?: string[];
  pronunciationDict?: string[];
  bgmTrack?: string;
  bgmVolumeDb?: number;
  burnCaptions: boolean;
}

export interface EmphasisMark {
  id: string;
  mark: MarkType;
  targetText?: string;
}

export interface CoverContent {
  title: string;
  subtitle?: string;
  eyebrow?: string;
  author?: string;
  badgeId?: string;
}

export interface StatementContent {
  eyebrow?: string;
  statement: {
    id: string;
    text: string;
    emphasis?: EmphasisMark;
  };
  attribution?: string;
}

export interface StepItem {
  id: string;
  label?: string;
  title: string;
  description?: string;
  emphasis?: EmphasisMark;
}

export interface StepsContent {
  title: string;
  layout?: "vertical" | "horizontal";
  steps: StepItem[];
}

export interface CompareColumnItem {
  id?: string;
  text: string;
  emphasis?: EmphasisMark;
}

export interface CompareColumn {
  id: string;
  title: string;
  tone?: "neutral" | "positive" | "negative";
  items: CompareColumnItem[];
}

export interface CompareContent {
  title: string;
  slots: {
    left: CompareColumn;
    right: CompareColumn;
  };
}

export interface CodeHighlight {
  id: string;
  lines: [number, number];
  label?: string;
  emphasis?: EmphasisMark;
}

export interface CodeContent {
  title: string;
  language: CodeLanguage;
  filename?: string;
  code: string;
  highlights: CodeHighlight[];
}

export interface MetricCard {
  id: string;
  label: string;
  value: string;
  delta?: string;
  trend?: "up" | "down" | "flat";
  caption?: string;
  emphasis?: EmphasisMark;
}

export interface MetricsContent {
  title: string;
  cards: MetricCard[];
}

export interface MediaPoint {
  id: string;
  text: string;
  emphasis?: EmphasisMark;
}

export interface MediaContent {
  title: string;
  layout: "split-left-text" | "split-right-text" | "hero-media";
  assetId: string;
  caption?: string;
  points: MediaPoint[];
}

export type SceneContent =
  | CoverContent
  | StatementContent
  | StepsContent
  | CompareContent
  | CodeContent
  | MetricsContent
  | MediaContent;

export interface AssetRequest {
  id: string;
  kind: AssetKind;
  prompt: string;
  aspectRatio?: AssetAspectRatio;
  uploadId?: string;
  fallbackText?: string;
}

export interface DraftSceneBase {
  id: string;
  transition: TransitionType;
  assets?: AssetRequest[];
  narration: string;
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

export type DraftScene =
  | CoverDraftScene
  | StatementDraftScene
  | StepsDraftScene
  | CompareDraftScene
  | CodeDraftScene
  | MetricsDraftScene
  | MediaDraftScene;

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
  errorMessage?: string;
}

export interface CaptionSegment {
  text: string;
  startFrame: number;
  endFrame: number;
}

export interface VisualCue {
  frame: number;
  action: "show" | "mark";
  targetId: string;
  style?: MarkType;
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
