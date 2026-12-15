import { GoogleGenAI } from "@google/genai";
import { estimateSegmentTiming } from "../../shared/hydration/mock-hydrator";
import { type AppConfig, resolveTtsApiKey } from "../config";
import {
  NonRetryableError,
  isNonRetryableError,
  isNonRetryableHttpStatus,
} from "../utils/errors";
import { computePcm16DurationMs, createSilencePcm16 } from "../utils/wav";
import {
  alignSpokenWordsToOriginalText,
  type SpokenWordInput,
  type TTSWordTiming,
} from "./alignment-utils";

export type { TTSWordTiming as WordTiming };

export interface TTSSynthesisResult {
  audioBytes: Uint8Array;
  format: "pcm" | "wav" | "mp3";
  sampleRate: number;
  durationMs: number;
  wordTimings: TTSWordTiming[];
  alignmentSource: "tts-native" | "none";
}

export interface TTSSynthesizeInput {
  text: string;
  voice: string;
  speechRate: number;
  language: string;
  instructions?: string[];
  pronunciationDict?: string[];
  sessionId?: string;
}

export interface TTSProvider {
  readonly name: string;
  synthesize(input: TTSSynthesizeInput): Promise<TTSSynthesisResult>;
}

function decodeBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, c) => sum + c.byteLength, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

function normalizeDoubaoLanguageCode(language: string): string {
  const normalized = language.trim().toLowerCase();
  if (!normalized || normalized === "mixed" || normalized === "auto") {
    return "auto";
  }
  const primary = normalized.split(/[-_]/)[0];
  return primary || "auto";
}

function parsePronunciationDictionary(
  entries: string[] | undefined,
): Record<string, string> | undefined {
  if (!entries || entries.length === 0) return undefined;
  const tone: Record<string, string> = {};
  for (const entry of entries) {
    const slashIdx = entry.indexOf("/");
    if (slashIdx > 0) {
      const k = entry.slice(0, slashIdx).trim();
      const v = entry.slice(slashIdx + 1).trim();
      if (k && v) tone[k] = v;
    }
  }
  return Object.keys(tone).length > 0 ? tone : undefined;
}

export interface DoubaoTTS3Options {
  baseUrl: string;
  apiKey: string;
  modelId?: string;
  sampleRate?: number;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export class DoubaoTTS3Provider implements TTSProvider {
  readonly name = "volcengine";
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly modelId: string;
  private readonly sampleRate: number;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options: DoubaoTTS3Options) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.apiKey = options.apiKey;
    this.modelId = options.modelId || "doubao-seed-tts-3.0";
    this.sampleRate = options.sampleRate ?? 48000;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 60_000;
  }

  async synthesize(input: TTSSynthesizeInput): Promise<TTSSynthesisResult> {
    if (!this.apiKey) {
      throw new NonRetryableError(
        "TTS_API_KEY is required for Doubao Seed TTS 3.0",
      );
    }

    const url = `${this.baseUrl}/api/v3/text-to-speech/${encodeURIComponent(input.voice)}/streaming`;
    const languageCode = normalizeDoubaoLanguageCode(input.language);
    const toneMap = parsePronunciationDictionary(input.pronunciationDict);
    const instructions = input.instructions
      ?.map((item) => item.trim())
      .filter((item) => item.length > 0);

    const body: Record<string, unknown> = {
      model_id: this.modelId,
      text: input.text,
      language_code: languageCode,
      output_format: {
        format: "pcm",
        sample_rate: this.sampleRate,
      },
      voice_settings: {
        speed: input.speechRate,
        fidelity_boost: true,
        ...(instructions && instructions.length > 0 ? { instructions } : {}),
      },
      enable_subtitle: true,
      enable_inline_tag: false,
      enable_markdown_filter: false,
      text_normalization: true,
      silence_duration: 0,
      ...(toneMap ? { pronunciation_dictionary: { tone: toneMap } } : {}),
      ...(input.sessionId ? { session_id: input.sessionId } : {}),
    };

    const res = await this.fetchImpl(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Api-Key": this.apiKey,
        "X-Request-Id": crypto.randomUUID(),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    if (!res.ok) {
      const errText = await res.text();
      const message = `Doubao TTS HTTP ${res.status}: ${errText}`;
      if (isNonRetryableHttpStatus(res.status)) {
        throw new NonRetryableError(message, res.status);
      }
      throw new Error(message);
    }
    if (!res.body) {
      throw new Error("Doubao TTS returned empty response body");
    }

    const pcmChunks: Uint8Array[] = [];
    const rawSpokenWords: SpokenWordInput[] = [];
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let lineBuffer = "";
    let lastSpokenEndMs = 0;

    const processLine = (rawLine: string) => {
      const line = rawLine.trim();
      if (!line) return;
      const evt = JSON.parse(line) as {
        event?: string;
        data?: string;
        audio?: string;
        words?: Array<{
          word?: string;
          text?: string;
          startTime?: number;
          endTime?: number;
          start_time?: number;
          end_time?: number;
        }>;
        alignment?: {
          words?: Array<{
            word?: string;
            text?: string;
            startTime?: number;
            endTime?: number;
            start_time?: number;
            end_time?: number;
          }>;
        };
        message?: string;
        error?: string | { message?: string };
      };

      switch (evt.event) {
        case "ready":
        case "final":
          break;
        case "audio": {
          const b64 = evt.data ?? evt.audio;
          if (b64) {
            pcmChunks.push(decodeBase64(b64));
          }
          break;
        }
        case "alignment": {
          const words = evt.words ?? evt.alignment?.words ?? [];
          for (const w of words) {
            const wordText = w.word ?? w.text ?? "";
            if (!wordText) continue;
            const startSec = w.startTime ?? w.start_time ?? 0;
            const endSec = w.endTime ?? w.end_time ?? startSec;
            const startMs = Math.max(lastSpokenEndMs, Math.round(startSec * 1000));
            const endMs = Math.max(startMs, Math.round(endSec * 1000));
            lastSpokenEndMs = endMs;
            rawSpokenWords.push({ word: wordText, startMs, endMs });
          }
          break;
        }
        case "error": {
          const msg =
            evt.message ??
            (typeof evt.error === "string" ? evt.error : evt.error?.message) ??
            "Unknown Doubao TTS stream error";
          throw new Error(`Doubao TTS stream error: ${msg}`);
        }
        default:
          break;
      }
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) {
        lineBuffer += decoder.decode();
        break;
      }
      lineBuffer += decoder.decode(value, { stream: true });
      const lines = lineBuffer.split(/\r?\n/);
      lineBuffer = lines.pop() ?? "";
      for (const line of lines) {
        processLine(line);
      }
    }

    if (lineBuffer.trim().length > 0) {
      processLine(lineBuffer);
    }

    const pcmBytes = concatBytes(pcmChunks);
    const durationMs = computePcm16DurationMs(
      pcmBytes.byteLength,
      this.sampleRate,
      1,
    );

    const hasNativeWords = rawSpokenWords.length > 0;
    const wordTimings = hasNativeWords
      ? alignSpokenWordsToOriginalText(input.text, rawSpokenWords, durationMs)
      : [];

    return {
      audioBytes: pcmBytes,
      format: "pcm",
      sampleRate: this.sampleRate,
      durationMs,
      wordTimings,
      alignmentSource: hasNativeWords ? "tts-native" : "none",
    };
  }
}

export type GeminiInteractionRunner = (
  params: Record<string, unknown>,
) => Promise<{
  output_audio?: { data?: string | null; mime_type?: string | null } | null;
  steps?: Array<{
    type?: string;
    content?: Array<{
      type?: string;
      data?: string | null;
      mime_type?: string | null;
    }>;
  }>;
}>;

export interface GeminiTTSOptions {
  apiKey: string;
  modelId?: string;
  sampleRate?: number;
  runInteraction?: GeminiInteractionRunner;
}

export class GeminiTTSProvider implements TTSProvider {
  readonly name = "gemini";
  private readonly apiKey: string;
  private readonly modelId: string;
  private readonly sampleRate: number;
  private readonly runInteraction?: GeminiInteractionRunner;

  constructor(options: GeminiTTSOptions) {
    this.apiKey = options.apiKey;
    this.modelId = options.modelId || "gemini-3.8-flash-lite-tts";
    this.sampleRate = options.sampleRate ?? 24000;
    this.runInteraction = options.runInteraction;
  }

  async synthesize(input: TTSSynthesizeInput): Promise<TTSSynthesisResult> {
    if (!this.runInteraction && !this.apiKey) {
      throw new NonRetryableError(
        "GEMINI_API_KEY or TTS_API_KEY is required for Gemini TTS",
      );
    }

    const styleParts: string[] = [];
    if (input.instructions && input.instructions.length > 0) {
      styleParts.push(input.instructions.join(", "));
    }
    if (Math.abs(input.speechRate - 1.0) > 0.02) {
      styleParts.push(`speech rate ${input.speechRate}x`);
    }

    const textContent: Record<string, unknown> = {
      type: "text",
      text: input.text,
      ...(styleParts.length > 0
        ? {
            annotations: [
              {
                type: "speech_metadata",
                style: styleParts.join("; "),
              },
            ],
          }
        : {}),
    };

    const params: Record<string, unknown> = {
      model: this.modelId,
      input: [textContent],
      response_modalities: ["audio"],
      response_format: {
        type: "audio",
        mime_type: "audio/l16",
        sample_rate: this.sampleRate,
      },
      generation_config: {
        speech_config: [{ voice: input.voice }],
      },
    };

    let interaction: Awaited<ReturnType<GeminiInteractionRunner>>;
    if (this.runInteraction) {
      interaction = await this.runInteraction(params);
    } else {
      const ai = new GoogleGenAI({ apiKey: this.apiKey });
      interaction = (await ai.interactions.create(
        params as unknown as Parameters<typeof ai.interactions.create>[0],
      )) as unknown as Awaited<ReturnType<GeminiInteractionRunner>>;
    }

    let b64Audio = interaction.output_audio?.data ?? null;
    if (!b64Audio) {
      for (const step of interaction.steps ?? []) {
        if (step.type !== "model_output") continue;
        for (const item of step.content ?? []) {
          if (item.type === "audio" && item.data) {
            b64Audio = item.data;
            break;
          }
        }
        if (b64Audio) break;
      }
    }

    if (!b64Audio) {
      throw new Error("Gemini TTS returned no audio data");
    }

    const pcmBytes = decodeBase64(b64Audio);
    const durationMs = computePcm16DurationMs(
      pcmBytes.byteLength,
      this.sampleRate,
      1,
    );

    return {
      audioBytes: pcmBytes,
      format: "pcm",
      sampleRate: this.sampleRate,
      durationMs,
      wordTimings: [],
      alignmentSource: "none",
    };
  }
}

export class DashScopeCosyVoiceProvider implements TTSProvider {
  readonly name = "cosyvoice";

  constructor(
    private readonly options: {
      baseUrl: string;
      apiKey: string;
      modelId?: string;
      fetchImpl?: typeof fetch;
    },
  ) {}

  async synthesize(input: TTSSynthesizeInput): Promise<TTSSynthesisResult> {
    if (!this.options.apiKey) {
      throw new NonRetryableError(
        "TTS_API_KEY is required for DashScope CosyVoice",
      );
    }
    const fetchImpl = this.options.fetchImpl ?? fetch;
    const res = await fetchImpl(
      `${this.options.baseUrl.replace(/\/+$/, "")}/api/v1/services/audio/tts/synthesis`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.options.apiKey}`,
        },
        body: JSON.stringify({
          model: this.options.modelId || "cosyvoice-v2",
          input: { text: input.text },
          parameters: {
            voice: input.voice,
            rate: input.speechRate,
            format: "pcm",
            sample_rate: 48000,
            word_timestamp_enabled: true,
          },
        }),
        signal: AbortSignal.timeout(60_000),
      },
    );

    if (!res.ok) {
      const message = `CosyVoice HTTP ${res.status}: ${await res.text()}`;
      if (isNonRetryableHttpStatus(res.status)) {
        throw new NonRetryableError(message, res.status);
      }
      throw new Error(message);
    }

    const payload = (await res.json()) as {
      audio_base64?: string;
      words?: Array<{ word: string; start_ms: number; end_ms: number }>;
    };
    if (!payload.audio_base64) {
      throw new Error("CosyVoice response missing audio_base64");
    }
    const pcmBytes = decodeBase64(payload.audio_base64);
    const durationMs = computePcm16DurationMs(pcmBytes.byteLength, 48000, 1);
    const words: SpokenWordInput[] = (payload.words ?? []).map((w) => ({
      word: w.word,
      startMs: w.start_ms,
      endMs: w.end_ms,
    }));

    return {
      audioBytes: pcmBytes,
      format: "pcm",
      sampleRate: 48000,
      durationMs,
      wordTimings:
        words.length > 0
          ? alignSpokenWordsToOriginalText(input.text, words, durationMs)
          : [],
      alignmentSource: words.length > 0 ? "tts-native" : "none",
    };
  }
}

export class MockTTSProvider implements TTSProvider {
  readonly name = "mock";
  private readonly sampleRate: number;
  private readonly simulateNoTimings: boolean;

  constructor(options: { sampleRate?: number; simulateNoTimings?: boolean } = {}) {
    this.sampleRate = options.sampleRate ?? 48000;
    this.simulateNoTimings = options.simulateNoTimings ?? false;
  }

  async synthesize(input: TTSSynthesizeInput): Promise<TTSSynthesisResult> {
    const rate = Math.max(0.5, input.speechRate || 1.0);
    // Estimate deterministic speech duration (~5.0 CJK chars/sec, ~3.0 English words/sec, weighted punctuation)
    const durationMs = Math.max(
      450,
      estimateSegmentTiming(input.text, 0, 0, rate).durationMs,
    );
    const pcmBytes = createSilencePcm16(durationMs, this.sampleRate, 1);
    const exactDurationMs = computePcm16DurationMs(
      pcmBytes.byteLength,
      this.sampleRate,
      1,
    );

    if (this.simulateNoTimings) {
      return {
        audioBytes: pcmBytes,
        format: "pcm",
        sampleRate: this.sampleRate,
        durationMs: exactDurationMs,
        wordTimings: [],
        alignmentSource: "none",
      };
    }

    const wordTimings = alignSpokenWordsToOriginalText(
      input.text,
      [],
      exactDurationMs,
    );

    return {
      audioBytes: pcmBytes,
      format: "pcm",
      sampleRate: this.sampleRate,
      durationMs: exactDurationMs,
      wordTimings,
      alignmentSource: "tts-native",
    };
  }
}

export function createTTSProvider(config: AppConfig): TTSProvider {
  const apiKey = resolveTtsApiKey(config);
  switch (config.ttsProvider) {
    case "mock":
      return new MockTTSProvider();
    case "gemini":
      return new GeminiTTSProvider({
        apiKey,
        modelId: config.ttsModelId.startsWith("gemini-")
          ? config.ttsModelId
          : "gemini-3.8-flash-lite-tts",
      });
    case "cosyvoice":
      return new DashScopeCosyVoiceProvider({
        baseUrl: config.ttsBaseUrl,
        apiKey,
        modelId: config.ttsModelId,
      });
    case "volcengine":
    default:
      return new DoubaoTTS3Provider({
        baseUrl: config.ttsBaseUrl,
        apiKey,
        modelId: config.ttsModelId,
      });
  }
}

export async function synthesizeWithRetry(
  provider: TTSProvider,
  input: TTSSynthesizeInput,
  backoffMs = [1000, 3000, 7000],
): Promise<TTSSynthesisResult> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= backoffMs.length; attempt++) {
    try {
      return await provider.synthesize(input);
    } catch (err) {
      if (isNonRetryableError(err)) {
        throw err;
      }
      lastErr = err;
      if (attempt < backoffMs.length) {
        await Bun.sleep(backoffMs[attempt]!);
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}
