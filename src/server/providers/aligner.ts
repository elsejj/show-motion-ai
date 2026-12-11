import { GoogleGenAI } from "@google/genai";
import { type AppConfig, resolveGeminiApiKey } from "../config";
import { logger } from "../utils/logger";
import { computePcm16DurationMs, encodePcm16ToWav } from "../utils/wav";
import {
  alignSpokenWordsToOriginalText,
  type SpokenWordInput,
  type TTSWordTiming,
  weightedInterpolationAlign,
} from "./alignment-utils";

export interface ForcedAligner {
  readonly name: string;
  isAvailable(): Promise<boolean>;
  align(
    audioBytes: Uint8Array,
    format: "pcm" | "wav" | "mp3",
    text: string,
    sampleRate?: number,
  ): Promise<TTSWordTiming[]>;
}

function encodeBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export type GeminiTranscribeRunner = (
  params: Record<string, unknown>,
) => Promise<{
  output_text?: string | null;
  steps?: Array<{
    type?: string;
    content?: Array<{
      type?: string;
      text?: string | null;
      words?: Array<{
        word?: string;
        text?: string;
        start_time?: number;
        end_time?: number;
        startTime?: number;
        endTime?: number;
      }>;
      annotations?: Array<Record<string, unknown>>;
    }>;
  }>;
}>;

export class GeminiTranscribeAligner implements ForcedAligner {
  readonly name = "gemini-transcribe";

  constructor(
    private readonly options: {
      apiKey: string;
      modelId?: string;
      runInteraction?: GeminiTranscribeRunner;
    },
  ) {}

  async isAvailable(): Promise<boolean> {
    return Boolean(this.options.apiKey || this.options.runInteraction);
  }

  async align(
    audioBytes: Uint8Array,
    format: "pcm" | "wav" | "mp3",
    text: string,
    sampleRate = 24000,
  ): Promise<TTSWordTiming[]> {
    const wavBytes =
      format === "pcm" ? encodePcm16ToWav(audioBytes, sampleRate, 1) : audioBytes;
    const mimeType = format === "mp3" ? "audio/mp3" : "audio/wav";
    const durationMs =
      format === "pcm"
        ? computePcm16DurationMs(audioBytes.byteLength, sampleRate, 1)
        : Math.max(500, Math.round((audioBytes.byteLength / 32) * 1));

    const params: Record<string, unknown> = {
      model: this.options.modelId || "gemini-3.5-transcribe",
      input: [
        {
          type: "audio",
          mime_type: mimeType,
          data: encodeBase64(wavBytes),
        },
      ],
      generation_config: {
        transcription_config: {
          mode: {
            type: "verbatim",
            timestamp_granularities: ["word"],
          },
        },
      },
    };

    let response: Awaited<ReturnType<GeminiTranscribeRunner>>;
    if (this.options.runInteraction) {
      response = await this.options.runInteraction(params);
    } else {
      const ai = new GoogleGenAI({ apiKey: this.options.apiKey });
      response = (await ai.interactions.create(
        params as unknown as Parameters<typeof ai.interactions.create>[0],
      )) as unknown as Awaited<ReturnType<GeminiTranscribeRunner>>;
    }

    const spokenWords: SpokenWordInput[] = [];
    for (const step of response.steps ?? []) {
      if (step.type !== "model_output") continue;
      for (const item of step.content ?? []) {
        if (item.words) {
          for (const w of item.words) {
            const wordText = w.word ?? w.text ?? "";
            if (!wordText) continue;
            const s = w.startTime ?? w.start_time ?? 0;
            const e = w.endTime ?? w.end_time ?? s;
            spokenWords.push({
              word: wordText,
              startMs: Math.round(s * 1000),
              endMs: Math.round(e * 1000),
            });
          }
        }
        for (const ann of item.annotations ?? []) {
          const words = ann.words as
            | Array<{
                word?: string;
                text?: string;
                start_time?: number;
                end_time?: number;
                startTime?: number;
                endTime?: number;
              }>
            | undefined;
          if (Array.isArray(words)) {
            for (const w of words) {
              const wordText = w.word ?? w.text ?? "";
              if (!wordText) continue;
              const s = w.startTime ?? w.start_time ?? 0;
              const e = w.endTime ?? w.end_time ?? s;
              spokenWords.push({
                word: wordText,
                startMs: Math.round(s * 1000),
                endMs: Math.round(e * 1000),
              });
            }
          }
        }
      }
    }

    if (spokenWords.length === 0 && response.output_text) {
      try {
        const parsed = JSON.parse(response.output_text) as {
          words?: Array<{ word?: string; start?: number; end?: number }>;
        };
        for (const w of parsed.words ?? []) {
          if (w.word) {
            spokenWords.push({
              word: w.word,
              startMs: Math.round((w.start ?? 0) * 1000),
              endMs: Math.round((w.end ?? 0) * 1000),
            });
          }
        }
      } catch {
        // Ignore plain text output without word timings
      }
    }

    if (spokenWords.length === 0) {
      return weightedInterpolationAlign(text, durationMs);
    }

    const lastEnd = spokenWords.at(-1)?.endMs ?? durationMs;
    return alignSpokenWordsToOriginalText(
      text,
      spokenWords,
      Math.max(durationMs, lastEnd),
    );
  }
}

export class WhisperXAligner implements ForcedAligner {
  readonly name = "whisperx";

  constructor(
    private readonly options: {
      endpoint: string;
      fetchImpl?: typeof fetch;
    },
  ) {}

  async isAvailable(): Promise<boolean> {
    return Boolean(this.options.endpoint);
  }

  async align(
    audioBytes: Uint8Array,
    format: "pcm" | "wav" | "mp3",
    text: string,
    sampleRate = 48000,
  ): Promise<TTSWordTiming[]> {
    const wavBytes =
      format === "pcm" ? encodePcm16ToWav(audioBytes, sampleRate, 1) : audioBytes;
    const fetchImpl = this.options.fetchImpl ?? fetch;
    const res = await fetchImpl(`${this.options.endpoint.replace(/\/+$/, "")}/align`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text,
        audio_base64: encodeBase64(wavBytes),
        format: format === "mp3" ? "mp3" : "wav",
      }),
      signal: AbortSignal.timeout(60_000),
    });

    if (!res.ok) {
      throw new Error(`WhisperX aligner HTTP ${res.status}: ${await res.text()}`);
    }

    const payload = (await res.json()) as {
      words?: Array<{ word: string; start_ms: number; end_ms: number }>;
      duration_ms?: number;
    };
    const spokenWords: SpokenWordInput[] = (payload.words ?? []).map((w) => ({
      word: w.word,
      startMs: w.start_ms,
      endMs: w.end_ms,
    }));

    const durationMs =
      payload.duration_ms ??
      computePcm16DurationMs(audioBytes.byteLength, sampleRate, 1);

    return alignSpokenWordsToOriginalText(text, spokenWords, durationMs);
  }
}

export function createForcedAligner(config: AppConfig): ForcedAligner | null {
  switch (config.alignerProvider) {
    case "gemini-transcribe": {
      const apiKey = resolveGeminiApiKey(config);
      if (!apiKey) return null;
      return new GeminiTranscribeAligner({ apiKey });
    }
    case "whisperx":
      if (!config.alignerEndpoint) return null;
      return new WhisperXAligner({ endpoint: config.alignerEndpoint });
    case "none":
    default:
      return null;
  }
}

export async function resolveWordTimingsWithFallback(input: {
  ttsResult: {
    audioBytes: Uint8Array;
    format: "pcm" | "wav" | "mp3";
    sampleRate: number;
    durationMs: number;
    wordTimings: TTSWordTiming[];
    alignmentSource: "tts-native" | "none";
  };
  text: string;
  aligner: ForcedAligner | null;
}): Promise<{
  wordTimings: TTSWordTiming[];
  alignmentSource: "tts-native" | "forced-aligner" | "weighted-interpolation";
}> {
  if (
    input.ttsResult.alignmentSource === "tts-native" &&
    input.ttsResult.wordTimings.length > 0
  ) {
    return {
      wordTimings: input.ttsResult.wordTimings,
      alignmentSource: "tts-native",
    };
  }

  if (input.aligner && (await input.aligner.isAvailable())) {
    try {
      const aligned = await input.aligner.align(
        input.ttsResult.audioBytes,
        input.ttsResult.format,
        input.text,
        input.ttsResult.sampleRate,
      );
      if (aligned.length > 0) {
        return {
          wordTimings: aligned,
          alignmentSource: "forced-aligner",
        };
      }
    } catch (err) {
      logger.warn("ForcedAligner failed, degrading to weighted interpolation", {
        stage: "aligner",
        aligner: input.aligner.name,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return {
    wordTimings: weightedInterpolationAlign(input.text, input.ttsResult.durationMs),
    alignmentSource: "weighted-interpolation",
  };
}
