import type { AssetAspectRatio } from "../../shared/ir/types";
import { type AppConfig, resolveGeminiApiKey } from "../config";
import {
  NonRetryableError,
  isNonRetryableError,
  isNonRetryableHttpStatus,
} from "../utils/errors";
import {
  createSolidPng,
  normalizeImageMime,
  probeImageDimensions,
  type SupportedImageMime,
} from "../utils/image-probe";

export interface ImageGenerationResult {
  imageBytes: Uint8Array;
  mimeType: SupportedImageMime;
  width?: number;
  height?: number;
  searchSuggestionsHtml?: string;
}

export interface ImageProvider {
  readonly name: string;
  generate(input: {
    prompt: string;
    aspectRatio: AssetAspectRatio;
  }): Promise<ImageGenerationResult>;
}

function decodeBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

interface InteractionsResponseShape {
  output_image?: { data?: string | null; mime_type?: string | null } | null;
  steps?: Array<{
    type?: string;
    content?: Array<{
      type?: string;
      data?: string | null;
      mime_type?: string | null;
      search_suggestions?: string;
    }>;
    search_suggestions?: string;
  }>;
  outputs?: Array<{
    type?: string;
    data?: string | null;
    mime_type?: string | null;
  }>;
  google_search_result?: {
    search_suggestions?: string;
  };
}

export interface GeminiInteractionsImageOptions {
  apiKey: string;
  model?: string;
  imageSize?: "1K" | "2K" | "4K";
  thinkingLevel?: string;
  enableSearch?: boolean;
  timeoutMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
  endpointUrl?: string;
  fetchImpl?: typeof fetch;
}

export class GeminiInteractionsImageProvider implements ImageProvider {
  readonly name = "gemini-interactions";
  private readonly apiKey: string;
  private readonly model: string;
  private readonly imageSize: "1K" | "2K" | "4K";
  private readonly thinkingLevel: string;
  private readonly enableSearch: boolean;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly retryDelayMs: number;
  private readonly endpointUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: GeminiInteractionsImageOptions) {
    this.apiKey = options.apiKey;
    this.model = options.model || "gemini-nano-banana-2.1";
    this.imageSize = options.imageSize ?? "2K";
    this.thinkingLevel = options.thinkingLevel ?? "";
    this.enableSearch = options.enableSearch ?? false;
    this.timeoutMs = options.timeoutMs ?? 120_000;
    this.maxRetries = options.maxRetries ?? 2;
    this.retryDelayMs = options.retryDelayMs ?? 1_000;
    this.endpointUrl =
      options.endpointUrl ??
      "https://generativelanguage.googleapis.com/v1beta/interactions";
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  private buildRequestBody(input: {
    prompt: string;
    aspectRatio: AssetAspectRatio;
  }): Record<string, unknown> {
    const body: Record<string, unknown> = {
      model: this.model,
      input: input.prompt,
      response_format: {
        type: "image",
        aspect_ratio: input.aspectRatio,
        image_size: this.imageSize,
      },
    };

    if (this.thinkingLevel.trim().length > 0) {
      body.generation_config = {
        thinking_level: this.thinkingLevel.trim(),
      };
    }

    if (this.enableSearch) {
      body.tools = [
        {
          type: "google_search",
          search_types: ["web_search", "image_search"],
        },
      ];
    }

    return body;
  }

  private extractImageFromResponse(
    payload: InteractionsResponseShape,
  ): ImageGenerationResult | null {
    let rawData: string | null = null;
    let rawMime: string | null = null;
    let searchSuggestionsHtml = payload.google_search_result?.search_suggestions;

    if (payload.output_image?.data) {
      rawData = payload.output_image.data;
      rawMime = payload.output_image.mime_type ?? null;
    }

    if (!rawData && Array.isArray(payload.outputs)) {
      for (const item of payload.outputs) {
        if (item.type === "image" && item.data) {
          rawData = item.data;
          rawMime = item.mime_type ?? null;
          break;
        }
      }
    }

    if (Array.isArray(payload.steps)) {
      for (const step of payload.steps) {
        if (!searchSuggestionsHtml && step.search_suggestions) {
          searchSuggestionsHtml = step.search_suggestions;
        }
        for (const item of step.content ?? []) {
          if (!searchSuggestionsHtml && item.search_suggestions) {
            searchSuggestionsHtml = item.search_suggestions;
          }
          if (!rawData && item.type === "image" && item.data) {
            rawData = item.data;
            rawMime = item.mime_type ?? null;
          }
        }
      }
    }

    if (!rawData) return null;

    const imageBytes = decodeBase64(rawData);
    const mimeType = normalizeImageMime(rawMime);
    const dims = probeImageDimensions(imageBytes, mimeType);

    return {
      imageBytes,
      mimeType,
      width: dims.width,
      height: dims.height,
      ...(searchSuggestionsHtml ? { searchSuggestionsHtml } : {}),
    };
  }

  async generate(input: {
    prompt: string;
    aspectRatio: AssetAspectRatio;
  }): Promise<ImageGenerationResult> {
    if (!this.apiKey) {
      throw new NonRetryableError(
        "GEMINI_API_KEY is required for GeminiInteractionsImageProvider",
      );
    }

    let lastErr: unknown;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        const res = await this.fetchImpl(this.endpointUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": this.apiKey,
            "Api-Revision": "2026-05-20",
          },
          body: JSON.stringify(this.buildRequestBody(input)),
          signal: AbortSignal.timeout(this.timeoutMs),
        });

        if (!res.ok) {
          const errText = await res.text();
          const message = `Gemini Interactions HTTP ${res.status}: ${errText}`;
          if (isNonRetryableHttpStatus(res.status)) {
            throw new NonRetryableError(message, res.status);
          }
          throw new Error(message);
        }

        const payload = (await res.json()) as InteractionsResponseShape;
        const extracted = this.extractImageFromResponse(payload);
        if (!extracted) {
          throw new Error(
            "Gemini Interactions response contained no image block (possibly filtered)",
          );
        }
        return extracted;
      } catch (err) {
        if (isNonRetryableError(err)) {
          throw err;
        }
        lastErr = err;
        if (attempt < this.maxRetries) {
          await Bun.sleep(this.retryDelayMs * 2 ** attempt);
        }
      }
    }

    throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
  }
}

export class OpenAICompatibleImageProvider implements ImageProvider {
  readonly name = "openai-compatible";

  constructor(
    private readonly options: {
      baseUrl: string;
      apiKey: string;
      model?: string;
      fetchImpl?: typeof fetch;
      timeoutMs?: number;
    },
  ) {}

  async generate(input: {
    prompt: string;
    aspectRatio: AssetAspectRatio;
  }): Promise<ImageGenerationResult> {
    const fetchImpl = this.options.fetchImpl ?? fetch;
    const sizeMap: Record<AssetAspectRatio, string> = {
      "16:9": "1792x1024",
      "9:16": "1024x1792",
      "4:3": "1024x1024",
      "1:1": "1024x1024",
    };

    const res = await fetchImpl(
      `${this.options.baseUrl.replace(/\/+$/, "")}/images/generations`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(this.options.apiKey
            ? { Authorization: `Bearer ${this.options.apiKey}` }
            : {}),
        },
        body: JSON.stringify({
          model: this.options.model || "gpt-image-1",
          prompt: input.prompt,
          size: sizeMap[input.aspectRatio] ?? "1024x1024",
          response_format: "b64_json",
        }),
        signal: AbortSignal.timeout(this.options.timeoutMs ?? 120_000),
      },
    );

    if (!res.ok) {
      throw new Error(`OpenAI Image HTTP ${res.status}: ${await res.text()}`);
    }

    const payload = (await res.json()) as {
      data?: Array<{ b64_json?: string }>;
    };
    const b64 = payload.data?.[0]?.b64_json;
    if (!b64) {
      throw new Error("OpenAI Image returned empty b64_json");
    }
    const imageBytes = decodeBase64(b64);
    const dims = probeImageDimensions(imageBytes, "image/png");
    return {
      imageBytes,
      mimeType: "image/png",
      width: dims.width,
      height: dims.height,
    };
  }
}

export class DashScopeWanxImageProvider implements ImageProvider {
  readonly name = "dashscope-wanx";

  constructor(
    private readonly options: {
      baseUrl: string;
      apiKey: string;
      model?: string;
      fetchImpl?: typeof fetch;
      timeoutMs?: number;
    },
  ) {}

  async generate(input: {
    prompt: string;
    aspectRatio: AssetAspectRatio;
  }): Promise<ImageGenerationResult> {
    const fetchImpl = this.options.fetchImpl ?? fetch;
    const sizeMap: Record<AssetAspectRatio, string> = {
      "16:9": "1280*720",
      "9:16": "720*1280",
      "4:3": "1024*768",
      "1:1": "1024*1024",
    };

    const res = await fetchImpl(
      `${this.options.baseUrl.replace(/\/+$/, "")}/api/v1/services/aigc/text2image/image-synthesis`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.options.apiKey}`,
        },
        body: JSON.stringify({
          model: this.options.model || "wanx2.1-t2i-turbo",
          input: { prompt: input.prompt },
          parameters: { size: sizeMap[input.aspectRatio] ?? "1280*720", n: 1 },
        }),
        signal: AbortSignal.timeout(this.options.timeoutMs ?? 120_000),
      },
    );

    if (!res.ok) {
      throw new Error(`DashScope Wanx HTTP ${res.status}: ${await res.text()}`);
    }

    const payload = (await res.json()) as {
      output?: { results?: Array<{ url?: string; b64_image?: string }> };
    };
    const first = payload.output?.results?.[0];
    if (first?.b64_image) {
      const imageBytes = decodeBase64(first.b64_image);
      const dims = probeImageDimensions(imageBytes, "image/png");
      return { imageBytes, mimeType: "image/png", ...dims };
    }
    if (first?.url) {
      const imgRes = await fetchImpl(first.url);
      const imageBytes = new Uint8Array(await imgRes.arrayBuffer());
      const mimeType = normalizeImageMime(imgRes.headers.get("content-type"));
      const dims = probeImageDimensions(imageBytes, mimeType);
      return { imageBytes, mimeType, ...dims };
    }
    throw new Error("DashScope Wanx returned no image result");
  }
}

export class MockImageProvider implements ImageProvider {
  readonly name = "mock";

  async generate(input: {
    prompt: string;
    aspectRatio: AssetAspectRatio;
  }): Promise<ImageGenerationResult> {
    const dims: Record<AssetAspectRatio, [number, number]> = {
      "16:9": [320, 180],
      "4:3": [240, 180],
      "1:1": [200, 200],
      "9:16": [180, 320],
    };
    const [w, h] = dims[input.aspectRatio] ?? [320, 180];
    const imageBytes = createSolidPng(w, h, [28, 39, 71, 255]);
    return {
      imageBytes,
      mimeType: "image/png",
      width: w,
      height: h,
    };
  }
}

export function createImageProvider(config: AppConfig): ImageProvider {
  switch (config.imageProvider) {
    case "mock":
      return new MockImageProvider();
    case "openai-compatible":
      return new OpenAICompatibleImageProvider({
        baseUrl: config.imageBaseUrl || "https://api.openai.com/v1",
        apiKey: config.imageApiKey || config.llmApiKey,
        timeoutMs: config.imageTimeoutMs,
      });
    case "dashscope-wanx":
      return new DashScopeWanxImageProvider({
        baseUrl: config.imageBaseUrl || "https://dashscope.aliyuncs.com",
        apiKey: config.imageApiKey,
        timeoutMs: config.imageTimeoutMs,
      });
    case "gemini-interactions":
    default:
      return new GeminiInteractionsImageProvider({
        apiKey: resolveGeminiApiKey(config),
        model: config.imageModel,
        imageSize: config.imageSize,
        thinkingLevel: config.imageThinkingLevel,
        enableSearch: config.imageEnableSearch,
        timeoutMs: config.imageTimeoutMs,
      });
  }
}
