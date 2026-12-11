import { parseArgs } from "node:util";
import { type AppConfig, loadConfig } from "../src/server/config";
import { createForcedAligner } from "../src/server/providers/aligner";
import { createImageProvider } from "../src/server/providers/image";
import { createLLMProvider } from "../src/server/providers/llm";
import {
  createTTSProvider,
  type TTSSynthesisResult,
} from "../src/server/providers/tts";
import { checkFfmpegAvailable } from "../src/server/services/ffmpeg-post";
import { createSilencePcm16 } from "../src/server/utils/wav";
import { DEFAULT_DOUBAO_VOICE_ID } from "../src/shared/voice";

type ServiceName = "ffmpeg" | "llm" | "tts" | "aligner" | "image";
type CheckStatus = "pass" | "mock" | "skip" | "fail";

const ALL_SERVICES: readonly ServiceName[] = [
  "ffmpeg",
  "llm",
  "tts",
  "aligner",
  "image",
];

interface CheckResult {
  service: ServiceName;
  provider: string;
  status: CheckStatus;
  durationMs: number;
  detail: string;
  error?: string;
}

function printUsage(): void {
  console.log(`Usage: bun etc/env_verify.ts [options]

Verify services configured in .env (loaded automatically by Bun).

Options:
  --only <list>   Comma-separated services to run (ffmpeg,llm,tts,aligner,image)
  --skip <list>   Comma-separated services to skip
  --voice <id>    Override TTS voice ID used for the TTS probe
  --json          Output structured JSON report (API keys redacted)
  -h, --help      Show this help message`);
}

function maskSecret(secret: string): string {
  const trimmed = secret.trim();
  if (!trimmed) return "missing";
  if (trimmed.length >= 10) {
    return `${trimmed.slice(0, 2)}...${trimmed.slice(-2)} (len=${trimmed.length})`;
  }
  return `set (len=${trimmed.length})`;
}

function parseServiceList(raw: string | undefined, flagName: string): Set<ServiceName> {
  const result = new Set<ServiceName>();
  if (!raw) return result;
  for (const part of raw.split(",")) {
    const item = part.trim().toLowerCase();
    if (!item) continue;
    if (!ALL_SERVICES.includes(item as ServiceName)) {
      throw new Error(
        `Invalid service "${item}" in ${flagName}. Allowed: ${ALL_SERVICES.join(", ")}`,
      );
    }
    result.add(item as ServiceName);
  }
  return result;
}

function buildRedactedConfigSummary(config: AppConfig) {
  return {
    port: config.port,
    workspaceDir: config.workspaceDir,
    apiAuthToken: maskSecret(config.apiAuthToken),
    llm: {
      provider: config.llmProvider,
      model: config.llmModel,
      baseUrl: config.llmBaseUrl,
      apiKey: maskSecret(config.llmApiKey),
    },
    tts: {
      provider: config.ttsProvider,
      modelId: config.ttsModelId,
      baseUrl: config.ttsBaseUrl,
      apiKey: maskSecret(config.ttsApiKey),
      useSessionId: config.ttsUseSessionId,
    },
    aligner: {
      provider: config.alignerProvider,
      endpoint: config.alignerEndpoint || "(none)",
    },
    image: {
      provider: config.imageProvider,
      model: config.imageModel,
      size: config.imageSize,
      thinkingLevel: config.imageThinkingLevel,
      enableSearch: config.imageEnableSearch,
      baseUrl: config.imageBaseUrl || "(default)",
      geminiApiKey: maskSecret(config.geminiApiKey),
      imageApiKey: maskSecret(config.imageApiKey),
    },
  };
}

function resolveDefaultProbeVoice(provider: AppConfig["ttsProvider"]): string {
  switch (provider) {
    case "gemini":
      return "Kore";
    case "cosyvoice":
      return "longxiaochun";
    case "mock":
      return "mock";
    case "volcengine":
    default:
      return DEFAULT_DOUBAO_VOICE_ID;
  }
}

async function runCheck(
  service: ServiceName,
  provider: string,
  fn: () => Promise<{ status: CheckStatus; detail: string }>,
): Promise<CheckResult> {
  const startedAt = Date.now();
  try {
    const res = await fn();
    return {
      service,
      provider,
      status: res.status,
      durationMs: Date.now() - startedAt,
      detail: res.detail,
    };
  } catch (err) {
    return {
      service,
      provider,
      status: "fail",
      durationMs: Date.now() - startedAt,
      detail: "Verification failed",
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      only: { type: "string" },
      skip: { type: "string" },
      voice: { type: "string" },
      json: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
    strict: true,
    allowPositionals: false,
  });

  if (values.help) {
    printUsage();
    return;
  }

  const jsonMode = Boolean(values.json);
  const onlySet = parseServiceList(values.only, "--only");
  const skipSet = parseServiceList(values.skip, "--skip");
  const selectedServices = ALL_SERVICES.filter(
    (s) => (onlySet.size === 0 || onlySet.has(s)) && !skipSet.has(s),
  );

  const config = loadConfig();
  const redactedConfig = buildRedactedConfigSummary(config);

  if (!jsonMode) {
    console.log("== Environment Configuration (Secrets Redacted) ==");
    console.log(
      `WORKSPACE_DIR=${redactedConfig.workspaceDir} | PORT=${redactedConfig.port} | API_AUTH_TOKEN=${redactedConfig.apiAuthToken}`,
    );
    console.log(
      `LLM:     provider=${redactedConfig.llm.provider} model=${redactedConfig.llm.model} baseUrl=${redactedConfig.llm.baseUrl} key=${redactedConfig.llm.apiKey}`,
    );
    console.log(
      `TTS:     provider=${redactedConfig.tts.provider} model=${redactedConfig.tts.modelId} baseUrl=${redactedConfig.tts.baseUrl} key=${redactedConfig.tts.apiKey} sessionId=${redactedConfig.tts.useSessionId}`,
    );
    console.log(
      `ALIGNER: provider=${redactedConfig.aligner.provider} endpoint=${redactedConfig.aligner.endpoint}`,
    );
    console.log(
      `IMAGE:   provider=${redactedConfig.image.provider} model=${redactedConfig.image.model} size=${redactedConfig.image.size} geminiKey=${redactedConfig.image.geminiApiKey} imageKey=${redactedConfig.image.imageApiKey}`,
    );
    console.log("");
  }

  const results: CheckResult[] = [];
  let cachedTtsResult: TTSSynthesisResult | null = null;
  const probeText = "你好，这是一条环境连通性测试。";

  for (const service of selectedServices) {
    if (!jsonMode) {
      console.log(`Checking [${service}]...`);
    }

    let result: CheckResult;

    switch (service) {
      case "ffmpeg": {
        result = await runCheck("ffmpeg", "ffmpeg", async () => {
          const res = await checkFfmpegAvailable();
          if (!res.available) {
            throw new Error("ffmpeg binary not found or exited non-zero");
          }
          return {
            status: "pass",
            detail: res.version ?? "ffmpeg available",
          };
        });
        break;
      }

      case "llm": {
        result = await runCheck("llm", config.llmProvider, async () => {
          const llm = createLLMProvider(config);
          if (config.llmProvider !== "mock" && !config.llmApiKey) {
            throw new Error("LLM_API_KEY is missing in .env");
          }
          const res = await llm.generateStructured<{
            ok: boolean;
            reply: string;
          }>({
            systemPrompt:
              "You are a healthcheck responder. Return valid JSON matching the schema.",
            userPrompt: 'Respond with ok=true and reply="pong".',
            schemaName: "EnvVerifyPing",
            jsonSchema: {
              type: "object",
              properties: {
                ok: { type: "boolean" },
                reply: { type: "string" },
              },
              required: ["ok", "reply"],
              additionalProperties: false,
            },
            temperature: 0,
            maxTokens: 2048,
          });
          if (!res.data || typeof res.data !== "object") {
            throw new Error("LLM returned invalid structured payload");
          }
          const usageText = res.usage
            ? ` (tokens: ${res.usage.promptTokens}+${res.usage.completionTokens})`
            : "";
          const record = res.data as Record<string, unknown>;
          const summary =
            "ok" in record || "reply" in record
              ? `ok=${String(record.ok)}, reply=${JSON.stringify(record.reply)}`
              : `keys=${Object.keys(record).slice(0, 4).join(",")}`;
          return {
            status: config.llmProvider === "mock" ? "mock" : "pass",
            detail: `${summary}${usageText}`,
          };
        });
        break;
      }

      case "tts": {
        result = await runCheck("tts", config.ttsProvider, async () => {
          const tts = createTTSProvider(config);
          const voice =
            values.voice?.trim() || resolveDefaultProbeVoice(config.ttsProvider);
          const res = await tts.synthesize({
            text: probeText,
            voice,
            speechRate: 1.0,
            language: "zh",
          });
          if (res.audioBytes.byteLength <= 0 || res.durationMs <= 0) {
            throw new Error("TTS returned empty audio payload");
          }
          cachedTtsResult = res;
          return {
            status: config.ttsProvider === "mock" ? "mock" : "pass",
            detail: `voice=${voice}, ${res.audioBytes.byteLength} bytes, ${res.durationMs}ms, ${res.sampleRate}Hz, align=${res.alignmentSource} (${res.wordTimings.length} words)`,
          };
        });
        break;
      }

      case "aligner": {
        result = await runCheck("aligner", config.alignerProvider, async () => {
          if (config.alignerProvider === "none") {
            return {
              status: "skip",
              detail: "ALIGNER_PROVIDER=none",
            };
          }
          const aligner = createForcedAligner(config);
          if (!aligner || !(await aligner.isAvailable())) {
            const needed =
              config.alignerProvider === "gemini-transcribe"
                ? "GEMINI_API_KEY"
                : "ALIGNER_ENDPOINT";
            throw new Error(
              `Aligner "${config.alignerProvider}" is not configured (${needed} missing)`,
            );
          }
          const audioBytes =
            cachedTtsResult?.audioBytes ?? createSilencePcm16(600, 24000, 1);
          const format = cachedTtsResult?.format ?? "pcm";
          const sampleRate = cachedTtsResult?.sampleRate ?? 24000;
          const timings = await aligner.align(
            audioBytes,
            format,
            probeText,
            sampleRate,
          );
          if (!Array.isArray(timings)) {
            throw new Error("Aligner did not return a word timings array");
          }
          return {
            status: "pass",
            detail: `${timings.length} aligned words (source=${cachedTtsResult ? "tts-audio" : "synthetic-pcm"})`,
          };
        });
        break;
      }

      case "image": {
        result = await runCheck("image", config.imageProvider, async () => {
          const image = createImageProvider(config);
          const res = await image.generate({
            prompt:
              "A minimal flat sky-blue circle centered on a clean white background, geometric icon",
            aspectRatio: "1:1",
          });
          if (res.imageBytes.byteLength <= 0) {
            throw new Error("Image provider returned empty image bytes");
          }
          const dims =
            res.width && res.height ? `${res.width}x${res.height}` : "unknown-dims";
          return {
            status: config.imageProvider === "mock" ? "mock" : "pass",
            detail: `${res.mimeType}, ${dims}, ${res.imageBytes.byteLength} bytes`,
          };
        });
        break;
      }
    }

    results.push(result);
    if (!jsonMode) {
      const tag = result.status.toUpperCase();
      console.log(
        `  -> [${tag}] ${result.service} (${result.provider}) in ${result.durationMs}ms: ${result.error ?? result.detail}`,
      );
    }
  }

  const hasFailures = results.some((r) => r.status === "fail");

  if (jsonMode) {
    console.log(
      JSON.stringify(
        {
          ok: !hasFailures,
          config: redactedConfig,
          results,
        },
        null,
        2,
      ),
    );
  } else {
    console.log("");
    console.log("== Verification Summary ==");
    for (const r of results) {
      const badge = r.status.toUpperCase().padEnd(4);
      const svc = r.service.padEnd(7);
      const prov = r.provider.padEnd(19);
      const ms = `${r.durationMs}ms`.padStart(7);
      console.log(`${badge} | ${svc} | ${prov} | ${ms} | ${r.error ?? r.detail}`);
    }
  }

  if (hasFailures) {
    process.exitCode = 1;
  }
}

await main();
