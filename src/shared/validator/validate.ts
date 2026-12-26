import type { z } from "zod";
import { estimateDeckMetrics, type DeckEstimate } from "../hydration/estimate";
import { draftIRSchema, draftSceneSchema, ID_PATTERN } from "../ir/schemas";
import type { DraftIR, DraftScene, ProjectMeta } from "../ir/types";
import { parseNarration } from "../narration/parser";
import {
  runSceneRules,
  type ValidationIssue,
  type ValidationResult,
  type ValidationWarning,
} from "./rules";

function formatZodIssues(
  zodError: z.ZodError,
  baseSceneIndex?: number,
  baseSceneId?: string,
): ValidationIssue[] {
  return zodError.issues.map((issue) => {
    const pathParts = issue.path.map((p) => String(p));
    const fieldPath = pathParts.length > 0 ? pathParts.join(".") : "(root)";
    let sceneIndex = baseSceneIndex;
    if (sceneIndex === undefined && pathParts[0] === "scenes" && pathParts[1] !== undefined) {
      const parsedIdx = Number.parseInt(pathParts[1], 10);
      if (Number.isFinite(parsedIdx)) {
        sceneIndex = parsedIdx;
      }
    }
    return {
      code: "E_SCHEMA",
      sceneIndex,
      sceneId: baseSceneId,
      fieldPath,
      message: issue.message,
    };
  });
}

export function validateScene(
  scene: unknown,
  index?: number,
  meta?: ProjectMeta,
): ValidationResult {
  const parsed = draftSceneSchema.safeParse(scene);
  if (!parsed.success) {
    const candidateId =
      typeof scene === "object" && scene !== null && "id" in scene && typeof scene.id === "string"
        ? scene.id
        : undefined;
    return {
      valid: false,
      issues: formatZodIssues(parsed.error, index, candidateId),
    };
  }

  const issues = runSceneRules(parsed.data, index, meta);
  return {
    valid: issues.length === 0,
    issues,
  };
}

export function validateDraftIR(draftIR: unknown): ValidationResult {
  const parsed = draftIRSchema.safeParse(draftIR);
  if (!parsed.success) {
    return {
      valid: false,
      issues: formatZodIssues(parsed.error),
    };
  }

  const issues: ValidationIssue[] = [];
  if (parsed.data.meta.voices) {
    for (const speakerId of Object.keys(parsed.data.meta.voices)) {
      if (!ID_PATTERN.test(speakerId)) {
        issues.push({
          code: "E_SCHEMA",
          fieldPath: `meta.voices.${speakerId}`,
          message: `Speaker ID "${speakerId}" must match ${ID_PATTERN}`,
          currentValue: speakerId,
        });
      }
    }
  }
  const seenSceneIds = new Set<string>();

  parsed.data.scenes.forEach((scene, index) => {
    if (seenSceneIds.has(scene.id)) {
      issues.push({
        code: "E_SCHEMA",
        sceneIndex: index,
        sceneId: scene.id,
        fieldPath: `scenes[${index}].id`,
        message: `Duplicate global scene.id "${scene.id}"`,
        currentValue: scene.id,
      });
    } else {
      seenSceneIds.add(scene.id);
    }

    issues.push(...runSceneRules(scene, index, parsed.data.meta));
  });

  return {
    valid: issues.length === 0,
    issues,
  };
}

const ZH_COUNT_MAP: Record<string, number> = {
  两: 2,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
};

function extractClaimedCount(cleanNarration: string): number | null {
  const m = /(两|二|三|四|五|六|[2-6])\s*(?:大|类|步|点|项|种|个维度|个阶段|个环节|个方面|张卡片)/.exec(
    cleanNarration,
  );
  if (!m) return null;
  const raw = m[1]!;
  if (raw in ZH_COUNT_MAP) return ZH_COUNT_MAP[raw]!;
  const num = Number.parseInt(raw, 10);
  return Number.isFinite(num) ? num : null;
}

function getSceneSlotCount(scene: DraftScene): number | null {
  switch (scene.type) {
    case "steps":
      return scene.content.steps.length;
    case "cards":
      return scene.content.cards.length;
    case "timeline":
      return scene.content.milestones.length;
    case "metrics":
      return scene.content.cards.length;
    case "media":
      return scene.content.points.length > 0 ? scene.content.points.length : null;
    case "table":
      return scene.content.rows.length;
    default:
      return null;
  }
}

export function collectDeckWarnings(
  draftIR: DraftIR,
  estimate: DeckEstimate = estimateDeckMetrics(draftIR),
): ValidationWarning[] {
  const warnings: ValidationWarning[] = [];

  draftIR.meta.pronunciationDict?.forEach((entry, idx) => {
    const slashIdx = entry.indexOf("/");
    if (slashIdx <= 0) return;
    const term = entry.slice(0, slashIdx).trim();
    const chars = Array.from(term);
    if (chars.length === 1 && (chars[0]!.codePointAt(0) ?? 0) > 0x7f) {
      warnings.push({
        code: "W_PRONUNCIATION_SINGLE_CHAR",
        fieldPath: `meta.pronunciationDict[${idx}]`,
        message: `发音词典条目 "${entry}" 使用了单字全局替换，容易误伤同片其他多音词，建议改为包含上下文的多字词组`,
        currentValue: entry,
      });
    }
  });

  if (
    estimate.targetTotalDurationSec !== undefined &&
    estimate.totalDurationSec > estimate.targetTotalDurationSec * 1.1
  ) {
    warnings.push({
      code: "W_DECK_DURATION_BUDGET",
      fieldPath: "meta.targetTotalDurationSec",
      message: `预估全片时长 ${estimate.totalDurationSec}s 超出目标预算 ${estimate.targetTotalDurationSec}s（超出 ${(estimate.totalDurationSec - estimate.targetTotalDurationSec).toFixed(1)}s）`,
      currentValue: estimate.totalDurationSec,
    });
  }

  const contentSceneDurations: Array<{ sceneIndex: number; sceneId: string; sec: number }> = [];

  draftIR.scenes.forEach((scene, index) => {
    const est = estimate.scenes[index];
    const prefix = `scenes[${index}]`;
    const parsed = parseNarration(scene.narration);
    if (est) {
      if (scene.type !== "cover") {
        contentSceneDurations.push({
          sceneIndex: index,
          sceneId: scene.id,
          sec: est.durationSec,
        });
      }

      if (scene.maxDurationMs !== undefined && est.durationMs > scene.maxDurationMs) {
        warnings.push({
          code: "W_SCENE_DURATION_BUDGET",
          sceneIndex: index,
          sceneId: scene.id,
          fieldPath: `${prefix}.maxDurationMs`,
          message: `场景 "${scene.id}" 预估时长 ${est.durationSec}s 超过上限 ${(scene.maxDurationMs / 1000).toFixed(1)}s`,
          currentValue: est.durationMs,
        });
      } else if (
        scene.targetDurationMs !== undefined &&
        est.durationMs > scene.targetDurationMs * 1.2
      ) {
        warnings.push({
          code: "W_SCENE_DURATION_BUDGET",
          sceneIndex: index,
          sceneId: scene.id,
          fieldPath: `${prefix}.targetDurationMs`,
          message: `场景 "${scene.id}" 预估时长 ${est.durationSec}s 超出目标 ${(scene.targetDurationMs / 1000).toFixed(1)}s（>20%）`,
          currentValue: est.durationMs,
        });
      } else if (
        est.durationSec >
        (parsed.speakersUsed.length >= 2
          ? 60
          : scene.type === "media" ||
              scene.type === "chart" ||
              scene.type === "table"
            ? 48
            : 32)
      ) {
        warnings.push({
          code: "W_PACING_IMBALANCE",
          sceneIndex: index,
          sceneId: scene.id,
          fieldPath: `${prefix}.narration`,
          message: `场景 "${scene.id}" 预估时长达 ${est.durationSec}s，单页偏长建议拆页或精简旁白`,
          currentValue: est.durationSec,
        });
      }
    }

    const claimed = extractClaimedCount(parsed.cleanText);
    const slotCount = getSceneSlotCount(scene);
    if (claimed !== null && slotCount !== null && claimed !== slotCount) {
      warnings.push({
        code: "W_SEMANTIC_COUNT_MISMATCH",
        sceneIndex: index,
        sceneId: scene.id,
        fieldPath: `${prefix}.narration`,
        message: `旁白提及 "${claimed}" 项，但 "${scene.type}" 画面实际包含 ${slotCount} 个槽位`,
        currentValue: { claimed, slotCount },
      });
    }

    const showCount = parsed.anchors.filter((a) => a.action === "show").length;
    if (
      (scene.type === "steps" ||
        scene.type === "cards" ||
        scene.type === "timeline" ||
        scene.type === "metrics") &&
      slotCount !== null &&
      slotCount >= 3 &&
      showCount === 0
    ) {
      warnings.push({
        code: "W_MISSING_REVEAL_CUES",
        sceneIndex: index,
        sceneId: scene.id,
        fieldPath: `${prefix}.narration`,
        message: `场景 "${scene.id}" 有 ${slotCount} 个视觉卡片但未使用 [show:...] 锚点，所有元素将在第 0 帧同时出现`,
        currentValue: 0,
      });
    }
  });

  if (contentSceneDurations.length >= 3) {
    const sorted = [...contentSceneDurations].sort((a, b) => a.sec - b.sec);
    const minItem = sorted[0]!;
    const maxItem = sorted[sorted.length - 1]!;
    if (maxItem.sec >= 25 && minItem.sec <= 6 && maxItem.sec / Math.max(1, minItem.sec) >= 4) {
      warnings.push({
        code: "W_PACING_IMBALANCE",
        sceneIndex: maxItem.sceneIndex,
        sceneId: maxItem.sceneId,
        fieldPath: `scenes[${maxItem.sceneIndex}].narration`,
        message: `整片节奏跨度较大：最长页 "${maxItem.sceneId}" (${maxItem.sec}s) 与最短页 "${minItem.sceneId}" (${minItem.sec}s) 相差超过 4 倍`,
        currentValue: { maxSec: maxItem.sec, minSec: minItem.sec },
      });
    }
  }

  return warnings;
}

export interface DraftAnalysisResult extends ValidationResult {
  warnings: ValidationWarning[];
  estimate?: DeckEstimate;
}

export function analyzeDraftIR(draftIR: unknown): DraftAnalysisResult {
  const validation = validateDraftIR(draftIR);
  const parsed = draftIRSchema.safeParse(draftIR);
  if (!parsed.success) {
    return {
      ...validation,
      warnings: [],
    };
  }
  const typed = parsed.data as DraftIR;
  const estimate = estimateDeckMetrics(typed);
  const warnings = collectDeckWarnings(typed, estimate);
  return {
    ...validation,
    warnings,
    estimate,
  };
}
