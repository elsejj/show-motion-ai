import { describe, expect, test } from "bun:test";
import { GeminiTranscribeAligner, resolveWordTimingsWithFallback } from "../../src/server/providers/aligner";
import { alignSpokenWordsToOriginalText, weightedInterpolationAlign } from "../../src/server/providers/alignment-utils";
import {
  DoubaoTTS3Provider,
  GeminiTTSProvider,
  synthesizeWithRetry,
} from "../../src/server/providers/tts";
import {
  computePcm16DurationMs,
  concatPcmWithPauses,
  createSilencePcm16,
  decodeWavToPcm16,
  encodePcm16ToWav,
} from "../../src/server/utils/wav";

function encodeBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]!);
  }
  return btoa(bin);
}

describe("DoubaoTTS3Provider JSONL streaming & alignment", () => {
  test("parses half-line/multi-line JSONL chunks, calculates duration from PCM bytes, and aligns text_normalization", async () => {
    const pcm1 = createSilencePcm16(500, 48000, 1); // 48000 bytes
    const pcm2 = createSilencePcm16(750, 48000, 1); // 72000 bytes => total 1250ms
    const b64_1 = encodeBase64(pcm1);
    const b64_2 = encodeBase64(pcm2);

    const jsonl = [
      JSON.stringify({ event: "ready" }),
      JSON.stringify({ event: "audio", data: b64_1 }),
      JSON.stringify({
        event: "alignment",
        words: [
          { word: "在", startTime: 0.0, endTime: 0.1 },
          { word: "二零二六", startTime: 0.1, endTime: 0.45 },
          { word: "年", startTime: 0.45, endTime: 0.55 },
        ],
      }),
      JSON.stringify({ event: "audio", data: b64_2 }),
      JSON.stringify({
        event: "alignment",
        words: [
          { word: "成功率", startTime: 0.55, endTime: 0.85 },
          { word: "达", startTime: 0.85, endTime: 0.92 },
          { word: "百分之九十九点九五", startTime: 0.92, endTime: 1.18 },
        ],
      }),
      JSON.stringify({ event: "final", reason: "TTS_STREAM_FINAL_REASON_CLOSED" }),
    ].join("\n") + "\n";

    // Split JSONL across arbitrary mid-line boundaries
    const rawBytes = new TextEncoder().encode(jsonl);
    const splitPoints = [17, 63, 180, 420, rawBytes.length];
    let capturedHeaders: Record<string, string> = {};
    let capturedBody: Record<string, unknown> = {};

    const mockFetch: typeof fetch = (async (_url, init) => {
      capturedHeaders = (init?.headers as Record<string, string>) ?? {};
      capturedBody = JSON.parse(String(init?.body ?? "{}"));
      let cursor = 0;
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          if (cursor >= splitPoints.length) {
            controller.close();
            return;
          }
          const prev = cursor === 0 ? 0 : splitPoints[cursor - 1]!;
          const next = splitPoints[cursor]!;
          cursor += 1;
          controller.enqueue(rawBytes.slice(prev, next));
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { "Content-Type": "text/plain" },
      });
    }) as typeof fetch;

    const provider = new DoubaoTTS3Provider({
      baseUrl: "https://voice.example.com",
      apiKey: "test-key",
      fetchImpl: mockFetch,
    });

    const originalText = "在2026年成功率达99.95%";
    const result = await provider.synthesize({
      text: originalText,
      voice: "multi_male_taocheng_v3_uranus_bigtts",
      speechRate: 1.1,
      language: "mixed",
      instructions: ["专业沉稳", "节奏清晰", "  "],
      pronunciationDict: ["重/(chong2)"],
      sessionId: "sess_1",
    });

    expect(capturedHeaders["X-Api-Key"]).toBe("test-key");
    expect(capturedHeaders["X-Request-Id"]).toBeTruthy();
    expect(capturedBody.model_id).toBe("doubao-seed-tts-3.0");
    expect(capturedBody.language_code).toBe("auto");
    expect(capturedBody.voice_settings).toEqual({
      speed: 1.1,
      fidelity_boost: true,
      instructions: ["专业沉稳", "节奏清晰"],
    });
    expect(capturedBody.enable_inline_tag).toBe(false);
    expect(capturedBody.enable_markdown_filter).toBe(false);
    expect(capturedBody.enable_subtitle).toBe(true);
    expect(capturedBody.session_id).toBe("sess_1");

    // Duration strictly from PCM bytes (500 + 750 = 1250ms), NOT trailing word endTime (1180ms)
    expect(result.durationMs).toBe(1250);
    expect(result.sampleRate).toBe(48000);
    expect(result.alignmentSource).toBe("tts-native");
    expect(result.wordTimings.length).toBeGreaterThan(0);

    // Every timing points into originalText verbatim
    let prevStart = 0;
    for (const wt of result.wordTimings) {
      expect(originalText.slice(wt.charStart, wt.charEnd)).toBe(wt.word);
      expect(wt.startMs).toBeGreaterThanOrEqual(prevStart);
      expect(wt.endMs).toBeGreaterThanOrEqual(wt.startMs);
      prevStart = wt.startMs;
    }

    const yearTok = result.wordTimings.find((w) => w.word === "2026");
    expect(yearTok).toBeDefined();
    expect(yearTok!.startMs).toBeGreaterThanOrEqual(100);
    expect(yearTok!.endMs).toBeLessThanOrEqual(450);
  });

  test("synthesizeWithRetry fails fast on HTTP 403 without retrying", async () => {
    let calls = 0;
    const mockFetch = (async () => {
      calls += 1;
      return new Response(
        JSON.stringify({
          event: "error",
          error: { code: "forbidden", message: "requested resource not granted" },
        }),
        { status: 403, headers: { "Content-Type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    const provider = new DoubaoTTS3Provider({
      baseUrl: "https://voice.example.com",
      apiKey: "test-key",
      fetchImpl: mockFetch,
    });

    await expect(
      synthesizeWithRetry(
        provider,
        {
          text: "测试权限错误",
          voice: "multi_male_taocheng_v3_uranus_bigtts",
          speechRate: 1.0,
          language: "zh",
        },
        [50, 50, 50],
      ),
    ).rejects.toThrow("403");
    expect(calls).toBe(1);
  });

  test("normalizes BCP-47 language codes like zh-CN to zh for Doubao TTS", async () => {
    const pcm = createSilencePcm16(200, 48000, 1);
    let capturedBody: Record<string, unknown> = {};

    const mockFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      capturedBody = JSON.parse(String(init?.body ?? "{}"));
      const jsonl = [
        JSON.stringify({ event: "audio", data: encodeBase64(pcm) }),
        JSON.stringify({ event: "final" }),
      ].join("\n");
      return new Response(jsonl, { status: 200 });
    }) as unknown as typeof fetch;

    const provider = new DoubaoTTS3Provider({
      baseUrl: "https://voice.example.com",
      apiKey: "test-key",
      fetchImpl: mockFetch,
    });

    await provider.synthesize({
      text: "语言规范化测试",
      voice: "multi_male_taocheng_v3_uranus_bigtts",
      speechRate: 1.0,
      language: "zh-CN",
    });

    expect(capturedBody.language_code).toBe("zh");
    expect(capturedBody.voice_settings).toEqual({
      speed: 1.0,
      fidelity_boost: true,
    });
  });
});

describe("PCM pause stitching & WAV encoding", () => {
  test("stitches leading and inter-segment silence and writes valid 48kHz RIFF WAV", () => {
    const seg1 = createSilencePcm16(300, 48000, 1);
    const seg2 = createSilencePcm16(450, 48000, 1);
    const stitched = concatPcmWithPauses({
      leadingPauseMs: 200,
      segments: [
        { pcmBytes: seg1, pauseAfterMs: 350 },
        { pcmBytes: seg2, pauseAfterMs: 100 },
      ],
      sampleRate: 48000,
      channels: 1,
    });

    // 200 + 300 + 350 + 450 + 100 = 1400ms
    expect(stitched.durationMs).toBe(1400);
    expect(computePcm16DurationMs(stitched.pcmBytes.byteLength, 48000, 1)).toBe(1400);

    const wav = encodePcm16ToWav(stitched.pcmBytes, 48000, 1);
    expect(wav.byteLength).toBe(44 + stitched.pcmBytes.byteLength);

    const decoded = decodeWavToPcm16(wav);
    expect(decoded.sampleRate).toBe(48000);
    expect(decoded.channels).toBe(1);
    expect(decoded.pcmBytes.byteLength).toBe(stitched.pcmBytes.byteLength);
  });
});

describe("GeminiTTSProvider & ForcedAligner fallback routing", () => {
  test("routes alignmentSource='none' to GeminiTranscribeAligner or weighted-interpolation", async () => {
    const pcm24k = createSilencePcm16(1000, 24000, 1);
    const tts = new GeminiTTSProvider({
      apiKey: "fake",
      runInteraction: async (params) => {
        expect(params.model).toBe("gemini-3.8-flash-lite-tts");
        return {
          output_audio: {
            data: encodeBase64(pcm24k),
            mime_type: "audio/l16",
          },
        };
      },
    });

    const ttsRes = await tts.synthesize({
      text: "Hello Gemini TTS, 测试对齐！",
      voice: "Kore",
      speechRate: 1.0,
      language: "mixed",
    });

    expect(ttsRes.sampleRate).toBe(24000);
    expect(ttsRes.durationMs).toBe(1000);
    expect(ttsRes.alignmentSource).toBe("none");

    const aligner = new GeminiTranscribeAligner({
      apiKey: "fake",
      runInteraction: async (params) => {
        const gc = params.generation_config as Record<string, any>;
        expect(gc.transcription_config.mode.type).toBe("verbatim");
        return {
          steps: [
            {
              type: "model_output",
              content: [
                {
                  type: "text",
                  words: [
                    { word: "Hello", startTime: 0.0, endTime: 0.3 },
                    { word: "Gemini", startTime: 0.3, endTime: 0.6 },
                    { word: "TTS", startTime: 0.6, endTime: 0.8 },
                    { word: "测试对齐", startTime: 0.8, endTime: 1.0 },
                  ],
                },
              ],
            },
          ],
        };
      },
    });

    const withAligner = await resolveWordTimingsWithFallback({
      ttsResult: ttsRes,
      text: "Hello Gemini TTS, 测试对齐！",
      aligner,
    });
    expect(withAligner.alignmentSource).toBe("forced-aligner");
    expect(withAligner.wordTimings.length).toBeGreaterThan(0);

    const withoutAligner = await resolveWordTimingsWithFallback({
      ttsResult: ttsRes,
      text: "Hello Gemini TTS, 测试对齐！",
      aligner: null,
    });
    expect(withoutAligner.alignmentSource).toBe("weighted-interpolation");
    expect(withoutAligner.wordTimings.at(-1)?.endMs).toBe(1000);
    expect(
      weightedInterpolationAlign("第一句，第二句。", 1000).length,
    ).toBeGreaterThan(2);
    expect(
      alignSpokenWordsToOriginalText("A B", [], 500).length,
    ).toBe(2);
  });
});
