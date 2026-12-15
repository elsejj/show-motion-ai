import { estimateDeckMetrics } from "../../shared/hydration/estimate";
import { draftIRSchema } from "../../shared/ir/schemas";
import type { DraftIR } from "../../shared/ir/types";
import type { ValidationWarning } from "../../shared/validator/rules";
import { collectDeckWarnings, validateDraftIR } from "../../shared/validator/validate";
import type { LLMProvider } from "../providers/llm";

export interface SemanticIssue {
  sceneId: string;
  sceneIndex: number;
  severity: "warning" | "error";
  category:
    | "narration-visual-mismatch"
    | "count-mismatch"
    | "fact-inconsistency"
    | "pronunciation"
    | "pacing";
  message: string;
  suggestion: string;
  source: "deterministic" | "llm";
}

export interface SemanticCheckResult {
  valid: boolean;
  structuralIssuesCount: number;
  warnings: ValidationWarning[];
  semanticIssues: SemanticIssue[];
  usedLLM: boolean;
}

const SEMANTIC_REVIEW_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    issues: {
      type: "array",
      items: {
        type: "object",
        properties: {
          sceneId: { type: "string" },
          sceneIndex: { type: "integer" },
          severity: { type: "string", enum: ["warning", "error"] },
          category: {
            type: "string",
            enum: [
              "narration-visual-mismatch",
              "count-mismatch",
              "fact-inconsistency",
              "pacing",
            ],
          },
          message: { type: "string" },
          suggestion: { type: "string" },
        },
        required: [
          "sceneId",
          "sceneIndex",
          "severity",
          "category",
          "message",
          "suggestion",
        ],
        additionalProperties: false,
      },
    },
  },
  required: ["issues"],
  additionalProperties: false,
};

function warningToSemanticIssue(w: ValidationWarning): SemanticIssue {
  const category: SemanticIssue["category"] =
    w.code === "W_SEMANTIC_COUNT_MISMATCH"
      ? "count-mismatch"
      : w.code === "W_MISSING_REVEAL_CUES"
        ? "narration-visual-mismatch"
        : w.code === "W_PRONUNCIATION_SINGLE_CHAR"
          ? "pronunciation"
          : "pacing";

  return {
    sceneId: w.sceneId ?? "(deck)",
    sceneIndex: w.sceneIndex ?? -1,
    severity: "warning",
    category,
    message: w.message,
    suggestion:
      category === "count-mismatch"
        ? "核对旁白提到的数量/类别数与画面卡片或列表数量是否一致。"
        : category === "narration-visual-mismatch"
          ? "为关键视觉元素补充 [show:<id>] 锚点，确保口播节奏与画面同步显现。"
          : category === "pronunciation"
            ? '避免对单字配置全局 pronunciationDict，改为包含上下文的多字词组（例如 "重新/(chong2)新"），防止误伤同片其他多音字。'
            : "调整该页旁白长度、targetDurationMs 或拆分场景以均衡全片节奏。",
    source: "deterministic",
  };
}

export async function checkDraftSemanticConsistency(input: {
  draftIR: unknown;
  llm?: LLMProvider;
  useLLM?: boolean;
}): Promise<SemanticCheckResult> {
  const structural = draftIRSchema.safeParse(input.draftIR);
  if (!structural.success) {
    const val = validateDraftIR(input.draftIR);
    return {
      valid: false,
      structuralIssuesCount: val.issues.length,
      warnings: [],
      semanticIssues: [],
      usedLLM: false,
    };
  }

  const draft = structural.data as DraftIR;
  const val = validateDraftIR(draft);
  const estimate = estimateDeckMetrics(draft);
  const warnings = collectDeckWarnings(draft, estimate);
  const deterministicIssues = warnings.map(warningToSemanticIssue);

  const canUseLLM =
    input.useLLM !== false &&
    Boolean(input.llm) &&
    input.llm!.name !== "mock";

  if (!canUseLLM) {
    return {
      valid: val.valid,
      structuralIssuesCount: val.issues.length,
      warnings,
      semanticIssues: deterministicIssues,
      usedLLM: false,
    };
  }

  const sceneSummaries = draft.scenes.map((scene, idx) => ({
    sceneIndex: idx,
    sceneId: scene.id,
    type: scene.type,
    estimatedDurationSec: estimate.scenes[idx]?.durationSec ?? 0,
    narration: scene.narration,
    content: scene.content,
  }));

  try {
    const res = await input.llm!.generateStructured<{
      issues: Array<Omit<SemanticIssue, "source">>;
    }>({
      systemPrompt:
        "You are a strict presentation quality reviewer. Check whether each scene's spoken narration matches its visual slide content (counts, labels, numbers, entities, topic alignment). Report only genuine mismatches or contradictions; return an empty issues array if consistent.",
      userPrompt: `Inspect this deck for narration-to-visual semantic alignment issues:\n${JSON.stringify(sceneSummaries, null, 2)}`,
      schemaName: "SemanticReview",
      jsonSchema: SEMANTIC_REVIEW_SCHEMA,
    });

    const llmIssues: SemanticIssue[] = (res.data.issues ?? []).map((iss) => ({
      ...iss,
      source: "llm",
    }));

    return {
      valid: val.valid,
      structuralIssuesCount: val.issues.length,
      warnings,
      semanticIssues: [...deterministicIssues, ...llmIssues],
      usedLLM: true,
    };
  } catch {
    return {
      valid: val.valid,
      structuralIssuesCount: val.issues.length,
      warnings,
      semanticIssues: deterministicIssues,
      usedLLM: false,
    };
  }
}
