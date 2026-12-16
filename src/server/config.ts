import os from "node:os";
import path from "node:path";

export const DEFAULT_PORT = 23230;
export const DEFAULT_PORT_MAX = 23240;

export type LLMProviderName = "openai-compatible" | "mock";
export type TTSProviderName = "volcengine" | "gemini" | "cosyvoice" | "mock";
export type AlignerProviderName = "none" | "gemini-transcribe" | "whisperx";
export type ImageProviderName =
  | "gemini-interactions"
  | "openai-compatible"
  | "dashscope-wanx"
  | "mock";

export const X264_PRESETS = [
  "ultrafast",
  "superfast",
  "veryfast",
  "faster",
  "fast",
  "medium",
  "slow",
  "slower",
  "veryslow",
  "placebo",
] as const;
export type X264Preset = (typeof X264_PRESETS)[number];

export function computeDefaultRenderFrameConcurrency(
  cpuCount = os.availableParallelism(),
): number {
  const safeCpus = Math.max(1, Math.floor(cpuCount));
  return Math.max(
    1,
    Math.min(safeCpus, Math.min(12, Math.max(2, Math.floor(safeCpus / 2)))),
  );
}

export function computeDefaultRenderChunkCount(
  cpuCount = os.availableParallelism(),
): number {
  const safeCpus = Math.max(1, Math.floor(cpuCount));
  if (safeCpus < 8) return 1;
  if (safeCpus < 16) return 2;
  if (safeCpus < 24) return 3;
  return 4;
}

export interface AppConfig {
  port: number;
  workspaceDir: string;
  apiAuthToken: string;

  llmProvider: LLMProviderName;
  llmBaseUrl: string;
  llmApiKey: string;
  llmModel: string;

  ttsProvider: TTSProviderName;
  ttsBaseUrl: string;
  ttsModelId: string;
  ttsApiKey: string;
  ttsUseSessionId: boolean;

  alignerProvider: AlignerProviderName;
  alignerEndpoint: string;

  geminiApiKey: string;
  imageProvider: ImageProviderName;
  imageModel: string;
  imageSize: "1K" | "2K" | "4K";
  imageThinkingLevel: string;
  imageEnableSearch: boolean;
  imageTimeoutMs: number;
  imageBaseUrl: string;
  imageApiKey: string;

  ioWorkerConcurrency: number;
  renderWorkerConcurrency: number;
  renderFrameConcurrency: number;
  renderX264Preset: X264Preset;
  renderChunkCount: number;
  renderMinFramesPerChunk: number;
}

function parseIntWithDefault(raw: string | undefined, fallback: number): number {
  if (!raw || raw.trim() === "") return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseBoolWithDefault(raw: string | undefined, fallback: boolean): boolean {
  if (raw === undefined || raw.trim() === "") return fallback;
  const v = raw.trim().toLowerCase();
  if (v === "true" || v === "1" || v === "yes") return true;
  if (v === "false" || v === "0" || v === "no") return false;
  return fallback;
}

function parseEnum<T extends string>(
  raw: string | undefined,
  allowed: readonly T[],
  fallback: T,
): T {
  if (!raw) return fallback;
  const trimmed = raw.trim() as T;
  return allowed.includes(trimmed) ? trimmed : fallback;
}

export function loadConfig(
  env: Record<string, string | undefined> = process.env,
): AppConfig {
  const maxCpus = Math.max(1, os.availableParallelism());
  return {
    port: parseIntWithDefault(env.PORT, DEFAULT_PORT),
    workspaceDir: path.resolve(env.WORKSPACE_DIR?.trim() || "./workspace"),
    apiAuthToken: env.API_AUTH_TOKEN?.trim() || "",

    llmProvider: parseEnum(
      env.LLM_PROVIDER,
      ["openai-compatible", "mock"],
      "openai-compatible",
    ),
    llmBaseUrl: (env.LLM_BASE_URL?.trim() || "https://api.openai.com/v1").replace(
      /\/+$/,
      "",
    ),
    llmApiKey: env.LLM_API_KEY?.trim() || "",
    llmModel: env.LLM_MODEL?.trim() || "gpt-4.1-mini",

    ttsProvider: parseEnum(
      env.TTS_PROVIDER,
      ["volcengine", "gemini", "cosyvoice", "mock"],
      "volcengine",
    ),
    ttsBaseUrl: (
      env.TTS_BASE_URL?.trim() || "https://voice.cn-beijing.volces.com"
    ).replace(/\/+$/, ""),
    ttsModelId: env.TTS_MODEL_ID?.trim() || "doubao-seed-tts-3.0",
    ttsApiKey: env.TTS_API_KEY?.trim() || "",
    ttsUseSessionId: parseBoolWithDefault(env.TTS_USE_SESSION_ID, true),

    alignerProvider: parseEnum(
      env.ALIGNER_PROVIDER,
      ["none", "gemini-transcribe", "whisperx"],
      "none",
    ),
    alignerEndpoint: env.ALIGNER_ENDPOINT?.trim() || "",

    geminiApiKey: env.GEMINI_API_KEY?.trim() || "",
    imageProvider: parseEnum(
      env.IMAGE_PROVIDER,
      ["gemini-interactions", "openai-compatible", "dashscope-wanx", "mock"],
      "gemini-interactions",
    ),
    imageModel: env.IMAGE_MODEL?.trim() || "gemini-nano-banana-2.1",
    imageSize: parseEnum(env.IMAGE_SIZE, ["1K", "2K", "4K"], "2K"),
    imageThinkingLevel: env.IMAGE_THINKING_LEVEL?.trim() ?? "medium",
    imageEnableSearch: parseBoolWithDefault(env.IMAGE_ENABLE_SEARCH, false),
    imageTimeoutMs: parseIntWithDefault(env.IMAGE_TIMEOUT_MS, 120_000),
    imageBaseUrl: (env.IMAGE_BASE_URL?.trim() || "").replace(/\/+$/, ""),
    imageApiKey: env.IMAGE_API_KEY?.trim() || "",

    ioWorkerConcurrency: parseIntWithDefault(env.IO_WORKER_CONCURRENCY, 3),
    renderWorkerConcurrency: parseIntWithDefault(env.RENDER_WORKER_CONCURRENCY, 1),
    renderFrameConcurrency: Math.min(
      maxCpus,
      parseIntWithDefault(
        env.RENDER_FRAME_CONCURRENCY,
        computeDefaultRenderFrameConcurrency(maxCpus),
      ),
    ),
    renderX264Preset: parseEnum(
      env.RENDER_X264_PRESET,
      X264_PRESETS,
      "faster",
    ),
    renderChunkCount: Math.min(
      Math.min(8, maxCpus),
      parseIntWithDefault(
        env.RENDER_CHUNK_COUNT,
        computeDefaultRenderChunkCount(maxCpus),
      ),
    ),
    renderMinFramesPerChunk: parseIntWithDefault(
      env.RENDER_MIN_FRAMES_PER_CHUNK,
      300,
    ),
  };
}

export function resolveTtsApiKey(config: AppConfig): string {
  if (config.ttsApiKey) return config.ttsApiKey;
  if (config.ttsProvider === "gemini") return config.geminiApiKey;
  return "";
}

export function resolveGeminiApiKey(config: AppConfig): string {
  return config.geminiApiKey;
}
