import { afterAll, describe, expect, test } from "bun:test";
import { GeminiInteractionsImageProvider } from "../../src/server/providers/image";
import { MermaidRenderer } from "../../src/server/services/mermaid-renderer";
import { createSolidPng, probeImageDimensions } from "../../src/server/utils/image-probe";
import { getThemeTokens } from "../../src/shared/theme/tokens";

function encodeBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]!);
  }
  return btoa(bin);
}

const renderer = new MermaidRenderer();

afterAll(async () => {
  await renderer.dispose();
});

describe("GeminiInteractionsImageProvider", () => {
  test("sends Api-Revision: 2026-05-20 and response_format, extracts dynamic MIME & searchSuggestionsHtml", async () => {
    const pngBytes = createSolidPng(64, 36);
    let capturedHeaders: Record<string, string> = {};
    let capturedBody: Record<string, unknown> = {};

    const mockFetch: typeof fetch = (async (_url, init) => {
      capturedHeaders = (init?.headers as Record<string, string>) ?? {};
      capturedBody = JSON.parse(String(init?.body ?? "{}"));
      return new Response(
        JSON.stringify({
          steps: [
            {
              type: "model_output",
              content: [
                {
                  type: "image",
                  mime_type: "image/png",
                  data: encodeBase64(pngBytes),
                },
              ],
            },
          ],
          google_search_result: {
            search_suggestions: "<div>Grounded via Google</div>",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as typeof fetch;

    const provider = new GeminiInteractionsImageProvider({
      apiKey: "gem-test-key",
      model: "gemini-nano-banana-2.1",
      imageSize: "2K",
      thinkingLevel: "medium",
      enableSearch: true,
      fetchImpl: mockFetch,
    });

    const res = await provider.generate({
      prompt: "Minimalist isometric microservice diagram",
      aspectRatio: "16:9",
    });

    expect(capturedHeaders["Api-Revision"]).toBe("2026-05-20");
    expect(capturedHeaders["x-goog-api-key"]).toBe("gem-test-key");
    expect(capturedBody.model).toBe("gemini-nano-banana-2.1");
    expect(capturedBody.response_format).toEqual({
      type: "image",
      aspect_ratio: "16:9",
      image_size: "2K",
    });
    expect(capturedBody.generation_config).toEqual({
      thinking_level: "medium",
    });
    expect(capturedBody.tools).toEqual([
      { type: "google_search", search_types: ["web_search", "image_search"] },
    ]);

    expect(res.mimeType).toBe("image/png");
    expect(res.width).toBe(64);
    expect(res.height).toBe(36);
    expect(res.searchSuggestionsHtml).toBe("<div>Grounded via Google</div>");
  });

  test("retries when no image block is returned and throws after exhausting retries", async () => {
    let calls = 0;
    const mockFetch = (async () => {
      calls += 1;
      return new Response(
        JSON.stringify({
          steps: [{ type: "model_output", content: [{ type: "text", text: "blocked" }] }],
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;

    const provider = new GeminiInteractionsImageProvider({
      apiKey: "gem-test-key",
      maxRetries: 2,
      retryDelayMs: 5,
      fetchImpl: mockFetch,
    });

    await expect(
      provider.generate({ prompt: "test", aspectRatio: "16:9" }),
    ).rejects.toThrow("no image block");
    expect(calls).toBe(3);
  });
});

describe("MermaidRenderer", () => {
  test("renders Mermaid flowchart to 2x DPR themed PNG", async () => {
    const theme = getThemeTokens("tech-dark");
    const result = await renderer.renderToPng(
      "flowchart LR\n  A[Outline] --> B[DraftIR] --> C[FinalMP4]",
      theme,
    );

    expect(result.pngBytes.byteLength).toBeGreaterThan(1000);
    expect(result.width).toBeGreaterThan(300);
    expect(result.height).toBeGreaterThan(100);
    const probed = probeImageDimensions(result.pngBytes, "image/png");
    expect(probed.width).toBe(result.width);
    expect(probed.height).toBe(result.height);
  }, 30_000);
});
