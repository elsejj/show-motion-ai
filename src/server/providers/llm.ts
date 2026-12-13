import {
  createDefaultScene,
  createSampleDeckDraftIR,
} from "../../shared/ir/defaults";
import type { SceneType } from "../../shared/ir/types";
import type { AppConfig } from "../config";
import { NonRetryableError, isNonRetryableHttpStatus } from "../utils/errors";

export interface LLMJsonRequest<T> {
  systemPrompt: string;
  userPrompt: string;
  schemaName: string;
  jsonSchema: Record<string, unknown>;
  temperature?: number;
  maxTokens?: number;
  _phantom?: T;
}

export interface LLMProvider {
  readonly name: string;
  generateStructured<T>(req: LLMJsonRequest<T>): Promise<{
    data: T;
    usage?: { promptTokens: number; completionTokens: number };
  }>;
}

function extractJsonContent(rawText: string): string {
  const trimmed = rawText.trim();
  const fenceMatch = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  if (fenceMatch && fenceMatch[1]) {
    return fenceMatch[1].trim();
  }
  return trimmed;
}

export interface OpenAICompatibleOptions {
  baseUrl: string;
  apiKey: string;
  model: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export class OpenAICompatibleLLMProvider implements LLMProvider {
  readonly name = "openai-compatible";
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly model: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options: OpenAICompatibleOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.apiKey = options.apiKey;
    this.model = options.model;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 90_000;
  }

  private async requestChatCompletions(
    body: Record<string, unknown>,
  ): Promise<Response> {
    return this.fetchImpl(`${this.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {}),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
  }

  async generateStructured<T>(req: LLMJsonRequest<T>): Promise<{
    data: T;
    usage?: { promptTokens: number; completionTokens: number };
  }> {
    const primaryBody: Record<string, unknown> = {
      model: this.model,
      temperature: req.temperature ?? 0.3,
      ...(req.maxTokens ? { max_tokens: req.maxTokens } : {}),
      messages: [
        { role: "system", content: req.systemPrompt },
        { role: "user", content: req.userPrompt },
      ],
      response_format: {
        type: "json_schema",
        json_schema: {
          name: req.schemaName,
          strict: true,
          schema: req.jsonSchema,
        },
      },
    };

    let res = await this.requestChatCompletions(primaryBody);

    // Fallback to json_object if gateway rejects json_schema
    if (!res.ok && (res.status === 400 || res.status === 422)) {
      const errText = await res.text();
      const lower = errText.toLowerCase();
      if (
        lower.includes("json_schema") ||
        lower.includes("response_format") ||
        lower.includes("structured") ||
        lower.includes("unsupported") ||
        lower.includes("too many states") ||
        lower.includes("constraint") ||
        lower.includes("schema")
      ) {
        const fallbackBody: Record<string, unknown> = {
          model: this.model,
          temperature: req.temperature ?? 0.3,
          ...(req.maxTokens ? { max_tokens: req.maxTokens } : {}),
          messages: [
            {
              role: "system",
              content: `${req.systemPrompt}\n\nYou MUST output strictly valid JSON conforming to the following JSON Schema:\n${JSON.stringify(req.jsonSchema)}`,
            },
            { role: "user", content: req.userPrompt },
          ],
          response_format: { type: "json_object" },
        };
        res = await this.requestChatCompletions(fallbackBody);
      } else {
        throw new NonRetryableError(`LLM HTTP ${res.status}: ${errText}`, res.status);
      }
    }

    if (!res.ok) {
      const errText = await res.text();
      const message = `LLM HTTP ${res.status}: ${errText}`;
      if (isNonRetryableHttpStatus(res.status)) {
        throw new NonRetryableError(message, res.status);
      }
      throw new Error(message);
    }

    const payload = (await res.json()) as {
      choices?: Array<{ message?: { content?: string | null } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };

    const content = payload.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error("LLM returned empty message content");
    }

    const parsed = JSON.parse(extractJsonContent(content)) as T;
    const usage = payload.usage
      ? {
          promptTokens: payload.usage.prompt_tokens ?? 0,
          completionTokens: payload.usage.completion_tokens ?? 0,
        }
      : undefined;

    return { data: parsed, usage };
  }
}

export class MockLLMProvider implements LLMProvider {
  readonly name = "mock";

  async generateStructured<T>(req: LLMJsonRequest<T>): Promise<{
    data: T;
    usage?: { promptTokens: number; completionTokens: number };
  }> {
    if (req.schemaName === "DraftScene") {
      const typeMatch = /targetType:\s*([a-z]+)/i.exec(req.userPrompt);
      const candidateType = typeMatch?.[1] as SceneType | undefined;
      const validTypes: SceneType[] = [
        "cover",
        "statement",
        "steps",
        "compare",
        "code",
        "metrics",
        "media",
        "chart",
        "table",
      ];
      const chosenType: SceneType =
        candidateType && validTypes.includes(candidateType)
          ? candidateType
          : "statement";
      const scene = createDefaultScene(chosenType, `scene_${chosenType}`);
      return {
        data: scene as unknown as T,
        usage: { promptTokens: 120, completionTokens: 180 },
      };
    }

    const headingMatch = /^#\s+(.+)$/m.exec(req.userPrompt);
    const rawTitle = headingMatch?.[1]?.trim();
    const draft = createSampleDeckDraftIR(
      rawTitle && rawTitle.length <= 20 ? { title: rawTitle } : undefined,
    );
    if (rawTitle && draft.scenes[0]?.type === "cover") {
      draft.scenes[0].content.title = rawTitle.slice(0, 18);
    }

    return {
      data: draft as unknown as T,
      usage: { promptTokens: 240, completionTokens: 680 },
    };
  }
}

export function createLLMProvider(config: AppConfig): LLMProvider {
  if (config.llmProvider === "mock") {
    return new MockLLMProvider();
  }
  return new OpenAICompatibleLLMProvider({
    baseUrl: config.llmBaseUrl,
    apiKey: config.llmApiKey,
    model: config.llmModel,
  });
}
