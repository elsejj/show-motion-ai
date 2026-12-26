import { normalizeRelativeAssetPath } from "../ir/asset-path";
import type { DraftScene, EmphasisMark, ProjectMeta, SceneType } from "../ir/types";
import { parseNarration } from "../narration/parser";

export const DEEP_DIVE_NARRATION_SCENE_TYPES = new Set<SceneType>([
  "media",
  "chart",
  "table",
]);

export function getMaxNarrationWeightedLength(
  sceneType: SceneType,
  isMultiSpeaker = false,
): number {
  if (isMultiSpeaker) return 300;
  return DEEP_DIVE_NARRATION_SCENE_TYPES.has(sceneType) ? 240 : 160;
}

export type ValidationCode =
  | "E_SCHEMA"
  | "E_NARRATION_SYNTAX"
  | "E_REF_INTEGRITY"
  | "E_OVERFLOW_TITLE"
  | "E_OVERFLOW_SLOTS"
  | "E_NARRATION_PACE"
  | "E_ASSET_REF"
  | "E_EMPHASIS_TARGET";

export type ValidationWarningCode =
  | "W_SCENE_DURATION_BUDGET"
  | "W_DECK_DURATION_BUDGET"
  | "W_PACING_IMBALANCE"
  | "W_SEMANTIC_COUNT_MISMATCH"
  | "W_MISSING_REVEAL_CUES"
  | "W_PRONUNCIATION_SINGLE_CHAR";

export interface ValidationIssue {
  code: ValidationCode;
  sceneIndex?: number;
  sceneId?: string;
  fieldPath: string;
  message: string;
  currentValue?: unknown;
}

export interface ValidationWarning {
  code: ValidationWarningCode;
  sceneIndex?: number;
  sceneId?: string;
  fieldPath: string;
  message: string;
  currentValue?: unknown;
}

export interface ValidationResult {
  valid: boolean;
  issues: ValidationIssue[];
  warnings?: ValidationWarning[];
}

export function weightedLength(text: string): number {
  let total = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    total += code <= 0x7f ? 0.5 : 1.0;
  }
  return Math.ceil(total);
}

export interface SceneTargets {
  showIds: Set<string>;
  markIds: Set<string>;
  declaredIds: Array<{ id: string; fieldPath: string }>;
  emphasisHosts: Array<{
    emphasis: EmphasisMark;
    hostText: string;
    fieldPath: string;
  }>;
}

export function collectSceneTargets(scene: DraftScene, prefix: string): SceneTargets {
  const showIds = new Set<string>();
  const markIds = new Set<string>();
  const declaredIds: Array<{ id: string; fieldPath: string }> = [];
  const emphasisHosts: Array<{
    emphasis: EmphasisMark;
    hostText: string;
    fieldPath: string;
  }> = [];

  const addShow = (id: string, fieldPath: string) => {
    showIds.add(id);
    declaredIds.push({ id, fieldPath });
  };

  const addMark = (emphasis: EmphasisMark | undefined, hostText: string, fieldPath: string) => {
    if (!emphasis) return;
    markIds.add(emphasis.id);
    declaredIds.push({ id: emphasis.id, fieldPath: `${fieldPath}.emphasis.id` });
    emphasisHosts.push({
      emphasis,
      hostText,
      fieldPath: `${fieldPath}.emphasis.targetText`,
    });
  };

  switch (scene.type) {
    case "cover": {
      if (scene.content.badgeId) {
        addShow(scene.content.badgeId, `${prefix}.content.badgeId`);
      }
      break;
    }
    case "statement": {
      addShow(scene.content.statement.id, `${prefix}.content.statement.id`);
      addMark(
        scene.content.statement.emphasis,
        scene.content.statement.text,
        `${prefix}.content.statement`,
      );
      break;
    }
    case "steps": {
      scene.content.steps.forEach((step, idx) => {
        const p = `${prefix}.content.steps[${idx}]`;
        addShow(step.id, `${p}.id`);
        const hostText = [step.title, step.description].filter(Boolean).join(" ");
        addMark(step.emphasis, hostText, p);
      });
      break;
    }
    case "compare": {
      const sides = ["left", "right"] as const;
      for (const side of sides) {
        const col = scene.content.slots[side];
        const colPath = `${prefix}.content.slots.${side}`;
        addShow(col.id, `${colPath}.id`);
        col.items.forEach((item, idx) => {
          const itemPath = `${colPath}.items[${idx}]`;
          if (item.id) {
            addShow(item.id, `${itemPath}.id`);
          }
          const hostText = [item.text, item.value, item.valueNote].filter(Boolean).join(" ");
          addMark(item.emphasis, hostText, itemPath);
        });
      }
      break;
    }
    case "code": {
      scene.content.highlights.forEach((hl, idx) => {
        const hlPath = `${prefix}.content.highlights[${idx}]`;
        // Highlight IDs are valid for both [show:id] and [mark:id], declared once
        showIds.add(hl.id);
        markIds.add(hl.id);
        declaredIds.push({ id: hl.id, fieldPath: `${hlPath}.id` });
        const hostText = [hl.label, hl.description].filter(Boolean).join(" ");
        addMark(hl.emphasis, hostText, hlPath);
      });
      scene.content.points?.forEach((pt, idx) => {
        const ptPath = `${prefix}.content.points[${idx}]`;
        addShow(pt.id, `${ptPath}.id`);
        const hostText = [pt.title, pt.text].filter(Boolean).join(" ");
        addMark(pt.emphasis, hostText, ptPath);
      });
      break;
    }
    case "metrics": {
      scene.content.cards.forEach((card, idx) => {
        const cardPath = `${prefix}.content.cards[${idx}]`;
        addShow(card.id, `${cardPath}.id`);
        const hostText = [card.label, card.value, card.delta, card.caption]
          .filter(Boolean)
          .join(" ");
        addMark(card.emphasis, hostText, cardPath);
      });
      break;
    }
    case "media": {
      scene.content.points.forEach((pt, idx) => {
        const ptPath = `${prefix}.content.points[${idx}]`;
        addShow(pt.id, `${ptPath}.id`);
        const hostText = [pt.title, pt.text].filter(Boolean).join(" ");
        addMark(pt.emphasis, hostText, ptPath);
      });
      break;
    }
    case "chart": {
      scene.content.series.forEach((s, idx) => {
        addShow(s.id, `${prefix}.content.series[${idx}].id`);
      });
      scene.content.data.forEach((item, idx) => {
        const itemPath = `${prefix}.content.data[${idx}]`;
        addShow(item.id, `${itemPath}.id`);
        const hostText = [item.label, item.annotation].filter(Boolean).join(" ");
        addMark(item.emphasis, hostText, itemPath);
      });
      scene.content.events?.forEach((ev, idx) => {
        const evPath = `${prefix}.content.events[${idx}].id`;
        markIds.add(ev.id);
        declaredIds.push({ id: ev.id, fieldPath: evPath });
      });
      scene.content.insights?.forEach((ins, idx) => {
        const insPath = `${prefix}.content.insights[${idx}]`;
        addShow(ins.id, `${insPath}.id`);
        const hostText = [ins.label, ins.value].filter(Boolean).join(" ");
        addMark(ins.emphasis, hostText, insPath);
      });
      break;
    }
    case "table": {
      scene.content.columns.forEach((col, idx) => {
        addShow(col.id, `${prefix}.content.columns[${idx}].id`);
      });
      scene.content.rows.forEach((row, idx) => {
        addShow(row.id, `${prefix}.content.rows[${idx}].id`);
      });
      scene.content.highlights.forEach((hl, idx) => {
        const hlPath = `${prefix}.content.highlights[${idx}].id`;
        markIds.add(hl.id);
        declaredIds.push({ id: hl.id, fieldPath: hlPath });
      });
      break;
    }
    case "cards": {
      scene.content.cards.forEach((card, idx) => {
        const cp = `${prefix}.content.cards[${idx}]`;
        addShow(card.id, `${cp}.id`);
        const hostText = [card.title, card.description, card.metric]
          .filter(Boolean)
          .join(" ");
        addMark(card.emphasis, hostText, cp);
      });
      break;
    }
    case "timeline": {
      scene.content.milestones.forEach((ms, idx) => {
        const mp = `${prefix}.content.milestones[${idx}]`;
        addShow(ms.id, `${mp}.id`);
        const hostText = [ms.timeLabel, ms.title, ms.description]
          .filter(Boolean)
          .join(" ");
        addMark(ms.emphasis, hostText, mp);
      });
      break;
    }
  }

  return { showIds, markIds, declaredIds, emphasisHosts };
}

function checkMaxWeighted(
  issues: ValidationIssue[],
  code: ValidationCode,
  sceneIndex: number | undefined,
  sceneId: string,
  fieldPath: string,
  value: string | undefined,
  maxLen: number,
  label: string,
) {
  if (value === undefined) return;
  const len = weightedLength(value);
  if (len > maxLen) {
    issues.push({
      code,
      sceneIndex,
      sceneId,
      fieldPath,
      message: `${label} weighted length (${len}) exceeds maximum allowed (${maxLen})`,
      currentValue: value,
    });
  }
}

export function runSceneRules(
  scene: DraftScene,
  sceneIndex?: number,
  meta?: ProjectMeta,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const prefix = sceneIndex !== undefined ? `scenes[${sceneIndex}]` : "scene";
  const sceneId = scene.id;

  // 0. Chapter label budget
  checkMaxWeighted(
    issues,
    "E_OVERFLOW_TITLE",
    sceneIndex,
    sceneId,
    `${prefix}.chapter`,
    scene.chapter,
    14,
    "Scene chapter",
  );

  // 1. Narration syntax & pace
  const parsed = parseNarration(scene.narration);

  for (const tag of parsed.unknownTags) {
    issues.push({
      code: "E_NARRATION_SYNTAX",
      sceneIndex,
      sceneId,
      fieldPath: `${prefix}.narration`,
      message: `Invalid or unknown inline narration tag: ${tag}`,
      currentValue: tag,
    });
  }

  for (const badPause of parsed.invalidPauses) {
    issues.push({
      code: "E_NARRATION_SYNTAX",
      sceneIndex,
      sceneId,
      fieldPath: `${prefix}.narration`,
      message: `Pause duration ${badPause.ms}ms in ${badPause.raw} must be within [100, 3000] ms`,
      currentValue: badPause.raw,
    });
  }

  const narrationLen = weightedLength(parsed.cleanText);
  const isMultiSpeaker = parsed.speakersUsed.length >= 2;
  const maxNarrationLen = getMaxNarrationWeightedLength(scene.type, isMultiSpeaker);
  if (parsed.speakersUsed.length > 0 && meta) {
    const voices = meta.voices;
    for (const speakerId of parsed.speakersUsed) {
      if (!voices || !Object.prototype.hasOwnProperty.call(voices, speakerId)) {
        issues.push({
          code: "E_REF_INTEGRITY",
          sceneIndex,
          sceneId,
          fieldPath: `${prefix}.narration`,
          message: `[say:${speakerId}] references unknown speaker ID "${speakerId}" not defined in meta.voices`,
          currentValue: `[say:${speakerId}]`,
        });
      }
    }
  }
  const hasExplicitTiming =
    (scene.minDurationMs !== undefined && scene.minDurationMs >= 500) ||
    (scene.holdAfterMs !== undefined && scene.holdAfterMs > 0) ||
    parsed.leadingPauseMs >= 500 ||
    parsed.totalPauseMs >= 500;
  if (
    narrationLen > maxNarrationLen ||
    (!hasExplicitTiming && (parsed.segments.length === 0 || narrationLen < 15))
  ) {
    issues.push({
      code: "E_NARRATION_PACE",
      sceneIndex,
      sceneId,
      fieldPath: `${prefix}.narration`,
      message: hasExplicitTiming
        ? `Narration clean text weighted length (${narrationLen}) exceeds maximum (${maxNarrationLen})`
        : `Narration clean text weighted length (${narrationLen}) must be within [15, ${maxNarrationLen}] (or set minDurationMs / holdAfterMs / [pause:>=500ms] for short keynote pacing)`,
      currentValue: parsed.cleanText,
    });
  }

  if (
    scene.minDurationMs !== undefined &&
    scene.maxDurationMs !== undefined &&
    scene.maxDurationMs < scene.minDurationMs
  ) {
    issues.push({
      code: "E_NARRATION_PACE",
      sceneIndex,
      sceneId,
      fieldPath: `${prefix}.maxDurationMs`,
      message: `maxDurationMs (${scene.maxDurationMs}) must be >= minDurationMs (${scene.minDurationMs})`,
      currentValue: scene.maxDurationMs,
    });
  }

  // 2. Reference integrity & duplicate scene-internal IDs
  const targets = collectSceneTargets(scene, prefix);
  const seenIds = new Set<string>();
  for (const entry of targets.declaredIds) {
    if (seenIds.has(entry.id)) {
      issues.push({
        code: "E_REF_INTEGRITY",
        sceneIndex,
        sceneId,
        fieldPath: entry.fieldPath,
        message: `Duplicate element ID "${entry.id}" within scene "${sceneId}"`,
        currentValue: entry.id,
      });
    } else {
      seenIds.add(entry.id);
    }
  }

  for (const anchor of parsed.anchors) {
    if (anchor.action === "show" && !targets.showIds.has(anchor.targetId)) {
      issues.push({
        code: "E_REF_INTEGRITY",
        sceneIndex,
        sceneId,
        fieldPath: `${prefix}.narration`,
        message: `[show:${anchor.targetId}] references unknown show target ID "${anchor.targetId}"`,
        currentValue: `[show:${anchor.targetId}]`,
      });
    } else if (anchor.action === "mark" && !targets.markIds.has(anchor.targetId)) {
      issues.push({
        code: "E_REF_INTEGRITY",
        sceneIndex,
        sceneId,
        fieldPath: `${prefix}.narration`,
        message: `[mark:${anchor.targetId}] references invalid or non-mark target ID "${anchor.targetId}"`,
        currentValue: `[mark:${anchor.targetId}]`,
      });
    }
  }

  // 3. Emphasis target substring check
  for (const { emphasis, hostText, fieldPath } of targets.emphasisHosts) {
    if (emphasis.targetText && !hostText.includes(emphasis.targetText)) {
      issues.push({
        code: "E_EMPHASIS_TARGET",
        sceneIndex,
        sceneId,
        fieldPath,
        message: `Emphasis targetText "${emphasis.targetText}" was not found inside host text "${hostText}"`,
        currentValue: emphasis.targetText,
      });
    }
  }

  // 4. Title & slot overflow limits per scene type
  switch (scene.type) {
    case "cover": {
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_TITLE",
        sceneIndex,
        sceneId,
        `${prefix}.content.badge`,
        scene.content.badge,
        20,
        "Cover badge",
      );
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_TITLE",
        sceneIndex,
        sceneId,
        `${prefix}.content.title`,
        scene.content.title,
        20,
        "Cover title",
      );
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_TITLE",
        sceneIndex,
        sceneId,
        `${prefix}.content.titleAccent`,
        scene.content.titleAccent,
        18,
        "Cover titleAccent",
      );
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_TITLE",
        sceneIndex,
        sceneId,
        `${prefix}.content.subtitle`,
        scene.content.subtitle,
        40,
        "Cover subtitle",
      );
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_TITLE",
        sceneIndex,
        sceneId,
        `${prefix}.content.eyebrow`,
        scene.content.eyebrow,
        16,
        "Cover eyebrow",
      );
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_SLOTS",
        sceneIndex,
        sceneId,
        `${prefix}.content.event`,
        scene.content.event,
        24,
        "Cover event",
      );
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_SLOTS",
        sceneIndex,
        sceneId,
        `${prefix}.content.date`,
        scene.content.date,
        16,
        "Cover date",
      );
      if (scene.content.highlights && scene.content.highlights.length > 2) {
        issues.push({
          code: "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          fieldPath: `${prefix}.content.highlights`,
          message: `Cover highlights count (${scene.content.highlights.length}) exceeds maximum 2`,
          currentValue: scene.content.highlights.length,
        });
      }
      scene.content.highlights?.forEach((hl, idx) => {
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${prefix}.content.highlights[${idx}].label`,
          hl.label,
          14,
          `Cover highlight ${idx + 1} label`,
        );
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${prefix}.content.highlights[${idx}].value`,
          hl.value,
          14,
          `Cover highlight ${idx + 1} value`,
        );
      });
      break;
    }
    case "statement": {
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_TITLE",
        sceneIndex,
        sceneId,
        `${prefix}.content.sectionLabel`,
        scene.content.sectionLabel,
        20,
        "Statement sectionLabel",
      );
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_TITLE",
        sceneIndex,
        sceneId,
        `${prefix}.content.eyebrow`,
        scene.content.eyebrow,
        18,
        "Statement eyebrow",
      );
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_TITLE",
        sceneIndex,
        sceneId,
        `${prefix}.content.statement.text`,
        scene.content.statement.text,
        45,
        "Statement text",
      );
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_TITLE",
        sceneIndex,
        sceneId,
        `${prefix}.content.statement.accentText`,
        scene.content.statement.accentText,
        24,
        "Statement accentText",
      );
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_SLOTS",
        sceneIndex,
        sceneId,
        `${prefix}.content.detail`,
        scene.content.detail,
        55,
        "Statement detail",
      );
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_TITLE",
        sceneIndex,
        sceneId,
        `${prefix}.content.attribution`,
        scene.content.attribution,
        30,
        "Statement attribution",
      );
      break;
    }
    case "steps": {
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_TITLE",
        sceneIndex,
        sceneId,
        `${prefix}.content.badge`,
        scene.content.badge,
        16,
        "Steps badge",
      );
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_TITLE",
        sceneIndex,
        sceneId,
        `${prefix}.content.title`,
        scene.content.title,
        20,
        "Steps title",
      );
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_TITLE",
        sceneIndex,
        sceneId,
        `${prefix}.content.subtitle`,
        scene.content.subtitle,
        42,
        "Steps subtitle",
      );
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_SLOTS",
        sceneIndex,
        sceneId,
        `${prefix}.content.summary.label`,
        scene.content.summary?.label,
        14,
        "Steps summary label",
      );
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_SLOTS",
        sceneIndex,
        sceneId,
        `${prefix}.content.summary.value`,
        scene.content.summary?.value,
        18,
        "Steps summary value",
      );
      if (scene.content.steps.length < 1 || scene.content.steps.length > 5) {
        issues.push({
          code: "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          fieldPath: `${prefix}.content.steps`,
          message: `Steps count (${scene.content.steps.length}) must be between 1 and 5`,
          currentValue: scene.content.steps.length,
        });
      }
      scene.content.steps.forEach((step, idx) => {
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${prefix}.content.steps[${idx}].tag`,
          step.tag,
          12,
          `Step ${idx + 1} tag`,
        );
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${prefix}.content.steps[${idx}].title`,
          step.title,
          16,
          `Step ${idx + 1} title`,
        );
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${prefix}.content.steps[${idx}].description`,
          step.description,
          32,
          `Step ${idx + 1} description`,
        );
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${prefix}.content.steps[${idx}].metricLabel`,
          step.metricLabel,
          14,
          `Step ${idx + 1} metricLabel`,
        );
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${prefix}.content.steps[${idx}].metricValue`,
          step.metricValue,
          14,
          `Step ${idx + 1} metricValue`,
        );
      });
      break;
    }
    case "compare": {
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_TITLE",
        sceneIndex,
        sceneId,
        `${prefix}.content.badge`,
        scene.content.badge,
        16,
        "Compare badge",
      );
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_TITLE",
        sceneIndex,
        sceneId,
        `${prefix}.content.title`,
        scene.content.title,
        20,
        "Compare title",
      );
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_TITLE",
        sceneIndex,
        sceneId,
        `${prefix}.content.subtitle`,
        scene.content.subtitle,
        42,
        "Compare subtitle",
      );
      for (const side of ["left", "right"] as const) {
        const col = scene.content.slots[side];
        const colPath = `${prefix}.content.slots.${side}`;
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${colPath}.eyebrow`,
          col.eyebrow,
          20,
          `Compare ${side} eyebrow`,
        );
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${colPath}.title`,
          col.title,
          14,
          `Compare ${side} column title`,
        );
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${colPath}.badge`,
          col.badge,
          14,
          `Compare ${side} badge`,
        );
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${colPath}.summary`,
          col.summary,
          36,
          `Compare ${side} summary`,
        );
        if (col.items.length > 4) {
          issues.push({
            code: "E_OVERFLOW_SLOTS",
            sceneIndex,
            sceneId,
            fieldPath: `${colPath}.items`,
            message: `Compare ${side} items count (${col.items.length}) exceeds maximum 4`,
            currentValue: col.items.length,
          });
        }
        col.items.forEach((item, idx) => {
          checkMaxWeighted(
            issues,
            "E_OVERFLOW_SLOTS",
            sceneIndex,
            sceneId,
            `${colPath}.items[${idx}].text`,
            item.text,
            25,
            `Compare ${side} item ${idx + 1}`,
          );
          checkMaxWeighted(
            issues,
            "E_OVERFLOW_SLOTS",
            sceneIndex,
            sceneId,
            `${colPath}.items[${idx}].value`,
            item.value,
            18,
            `Compare ${side} item ${idx + 1} value`,
          );
          checkMaxWeighted(
            issues,
            "E_OVERFLOW_SLOTS",
            sceneIndex,
            sceneId,
            `${colPath}.items[${idx}].valueNote`,
            item.valueNote,
            14,
            `Compare ${side} item ${idx + 1} valueNote`,
          );
        });
      }
      break;
    }
    case "code": {
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_TITLE",
        sceneIndex,
        sceneId,
        `${prefix}.content.badge`,
        scene.content.badge,
        16,
        "Code badge",
      );
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_TITLE",
        sceneIndex,
        sceneId,
        `${prefix}.content.title`,
        scene.content.title,
        20,
        "Code title",
      );
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_TITLE",
        sceneIndex,
        sceneId,
        `${prefix}.content.subtitle`,
        scene.content.subtitle,
        42,
        "Code subtitle",
      );
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_SLOTS",
        sceneIndex,
        sceneId,
        `${prefix}.content.footerNote.label`,
        scene.content.footerNote?.label,
        20,
        "Code footerNote label",
      );
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_SLOTS",
        sceneIndex,
        sceneId,
        `${prefix}.content.footerNote.value`,
        scene.content.footerNote?.value,
        16,
        "Code footerNote value",
      );
      const lines = scene.content.code.split(/\r?\n/);
      if (lines.length > 16) {
        issues.push({
          code: "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          fieldPath: `${prefix}.content.code`,
          message: `Code line count (${lines.length}) exceeds maximum 16`,
          currentValue: lines.length,
        });
      }
      lines.forEach((line, idx) => {
        if (line.length > 72) {
          issues.push({
            code: "E_OVERFLOW_SLOTS",
            sceneIndex,
            sceneId,
            fieldPath: `${prefix}.content.code`,
            message: `Code line ${idx + 1} length (${line.length}) exceeds maximum 72 characters`,
            currentValue: line,
          });
        }
      });
      scene.content.highlights.forEach((hl, idx) => {
        const [startLine, endLine] = hl.lines;
        if (startLine < 1 || endLine > lines.length || startLine > endLine) {
          issues.push({
            code: "E_OVERFLOW_SLOTS",
            sceneIndex,
            sceneId,
            fieldPath: `${prefix}.content.highlights[${idx}].lines`,
            message: `Code highlight lines [${startLine}, ${endLine}] out of valid range [1, ${lines.length}]`,
            currentValue: hl.lines,
          });
        }
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${prefix}.content.highlights[${idx}].tag`,
          hl.tag,
          16,
          `Code highlight ${idx + 1} tag`,
        );
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${prefix}.content.highlights[${idx}].metric`,
          hl.metric,
          14,
          `Code highlight ${idx + 1} metric`,
        );
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${prefix}.content.highlights[${idx}].label`,
          hl.label,
          24,
          `Code highlight ${idx + 1} label`,
        );
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${prefix}.content.highlights[${idx}].description`,
          hl.description,
          52,
          `Code highlight ${idx + 1} description`,
        );
      });
      if (scene.content.points && scene.content.points.length > 5) {
        issues.push({
          code: "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          fieldPath: `${prefix}.content.points`,
          message: `Code points count (${scene.content.points.length}) exceeds maximum 5`,
          currentValue: scene.content.points.length,
        });
      }
      scene.content.points?.forEach((pt, idx) => {
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${prefix}.content.points[${idx}].badge`,
          pt.badge,
          4,
          `Code point ${idx + 1} badge`,
        );
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${prefix}.content.points[${idx}].title`,
          pt.title,
          18,
          `Code point ${idx + 1} title`,
        );
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${prefix}.content.points[${idx}].text`,
          pt.text,
          36,
          `Code point ${idx + 1} text`,
        );
      });
      break;
    }
    case "metrics": {
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_TITLE",
        sceneIndex,
        sceneId,
        `${prefix}.content.badge`,
        scene.content.badge,
        16,
        "Metrics badge",
      );
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_TITLE",
        sceneIndex,
        sceneId,
        `${prefix}.content.title`,
        scene.content.title,
        20,
        "Metrics title",
      );
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_TITLE",
        sceneIndex,
        sceneId,
        `${prefix}.content.subtitle`,
        scene.content.subtitle,
        42,
        "Metrics subtitle",
      );
      if (scene.content.cards.length < 2 || scene.content.cards.length > 4) {
        issues.push({
          code: "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          fieldPath: `${prefix}.content.cards`,
          message: `Metrics cards count (${scene.content.cards.length}) must be between 2 and 4`,
          currentValue: scene.content.cards.length,
        });
      }
      scene.content.cards.forEach((card, idx) => {
        const cp = `${prefix}.content.cards[${idx}]`;
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${cp}.eyebrow`,
          card.eyebrow,
          18,
          `Metric ${idx + 1} eyebrow`,
        );
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${cp}.label`,
          card.label,
          14,
          `Metric ${idx + 1} label`,
        );
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${cp}.value`,
          card.value,
          12,
          `Metric ${idx + 1} value`,
        );
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${cp}.unit`,
          card.unit,
          8,
          `Metric ${idx + 1} unit`,
        );
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${cp}.caption`,
          card.caption,
          24,
          `Metric ${idx + 1} caption`,
        );
      });
      if (scene.content.contextItems && scene.content.contextItems.length > 4) {
        issues.push({
          code: "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          fieldPath: `${prefix}.content.contextItems`,
          message: `Metrics contextItems count (${scene.content.contextItems.length}) exceeds maximum 4`,
          currentValue: scene.content.contextItems.length,
        });
      }
      scene.content.contextItems?.forEach((item, idx) => {
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${prefix}.content.contextItems[${idx}].label`,
          item.label,
          14,
          `Metrics contextItem ${idx + 1} label`,
        );
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${prefix}.content.contextItems[${idx}].value`,
          item.value,
          24,
          `Metrics contextItem ${idx + 1} value`,
        );
      });
      break;
    }
    case "media": {
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_TITLE",
        sceneIndex,
        sceneId,
        `${prefix}.content.badge`,
        scene.content.badge,
        16,
        "Media badge",
      );
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_TITLE",
        sceneIndex,
        sceneId,
        `${prefix}.content.title`,
        scene.content.title,
        20,
        "Media title",
      );
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_TITLE",
        sceneIndex,
        sceneId,
        `${prefix}.content.titleAccent`,
        scene.content.titleAccent,
        16,
        "Media titleAccent",
      );
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_TITLE",
        sceneIndex,
        sceneId,
        `${prefix}.content.subtitle`,
        scene.content.subtitle,
        48,
        "Media subtitle",
      );
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_SLOTS",
        sceneIndex,
        sceneId,
        `${prefix}.content.caption`,
        scene.content.caption,
        28,
        "Media caption",
      );
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_SLOTS",
        sceneIndex,
        sceneId,
        `${prefix}.content.captionTag`,
        scene.content.captionTag,
        24,
        "Media captionTag",
      );
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_SLOTS",
        sceneIndex,
        sceneId,
        `${prefix}.content.secondaryCaption`,
        scene.content.secondaryCaption,
        28,
        "Media secondaryCaption",
      );
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_SLOTS",
        sceneIndex,
        sceneId,
        `${prefix}.content.secondaryCaptionTag`,
        scene.content.secondaryCaptionTag,
        24,
        "Media secondaryCaptionTag",
      );
      if (scene.content.points.length > 6) {
        issues.push({
          code: "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          fieldPath: `${prefix}.content.points`,
          message: `Media points count (${scene.content.points.length}) exceeds maximum 6`,
          currentValue: scene.content.points.length,
        });
      }
      scene.content.points.forEach((pt, idx) => {
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${prefix}.content.points[${idx}].badge`,
          pt.badge,
          4,
          `Media point ${idx + 1} badge`,
        );
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${prefix}.content.points[${idx}].title`,
          pt.title,
          18,
          `Media point ${idx + 1} title`,
        );
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${prefix}.content.points[${idx}].text`,
          pt.text,
          26,
          `Media point ${idx + 1}`,
        );
        if (pt.regionZoom) {
          const rz = pt.regionZoom;
          const rzPath = `${prefix}.content.points[${idx}].regionZoom`;
          if (rz.width < 0.1 || rz.height < 0.1) {
            issues.push({
              code: "E_SCHEMA",
              sceneIndex,
              sceneId,
              fieldPath: rzPath,
              message: `Media point "${pt.id}" regionZoom width/height must each be >= 0.1`,
              currentValue: rz,
            });
          }
          if (rz.x + rz.width > 1.0001 || rz.y + rz.height > 1.0001) {
            issues.push({
              code: "E_SCHEMA",
              sceneIndex,
              sceneId,
              fieldPath: rzPath,
              message: `Media point "${pt.id}" regionZoom bounds exceed normalized [0, 1] range`,
              currentValue: rz,
            });
          }
        }
      });
      break;
    }
    case "chart": {
      const {
        chartType,
        scaleType,
        secondaryScaleType,
        referenceLine,
        series,
        data,
        events,
        insights,
      } = scene.content;
      const getSeriesAxis = (sIdx: number): "left" | "right" =>
        chartType === "combo"
          ? (series[sIdx]?.yAxis ?? (sIdx === 0 ? "left" : "right"))
          : "left";

      checkMaxWeighted(
        issues,
        "E_OVERFLOW_TITLE",
        sceneIndex,
        sceneId,
        `${prefix}.content.badge`,
        scene.content.badge,
        16,
        "Chart badge",
      );
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_TITLE",
        sceneIndex,
        sceneId,
        `${prefix}.content.title`,
        scene.content.title,
        20,
        "Chart title",
      );
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_TITLE",
        sceneIndex,
        sceneId,
        `${prefix}.content.subtitle`,
        scene.content.subtitle,
        42,
        "Chart subtitle",
      );
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_SLOTS",
        sceneIndex,
        sceneId,
        `${prefix}.content.unit`,
        scene.content.unit,
        8,
        "Chart unit",
      );
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_SLOTS",
        sceneIndex,
        sceneId,
        `${prefix}.content.secondaryUnit`,
        scene.content.secondaryUnit,
        8,
        "Chart secondaryUnit",
      );
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_SLOTS",
        sceneIndex,
        sceneId,
        `${prefix}.content.sourceNote`,
        scene.content.sourceNote,
        24,
        "Chart sourceNote",
      );

      if (chartType === "pie" || chartType === "funnel") {
        if (series.length !== 1) {
          issues.push({
            code: "E_OVERFLOW_SLOTS",
            sceneIndex,
            sceneId,
            fieldPath: `${prefix}.content.series`,
            message: `Chart type "${chartType}" requires exactly 1 series (got ${series.length})`,
            currentValue: series.length,
          });
        }
      } else if (chartType === "diverging-bar") {
        if (series.length < 1 || series.length > 2) {
          issues.push({
            code: "E_OVERFLOW_SLOTS",
            sceneIndex,
            sceneId,
            fieldPath: `${prefix}.content.series`,
            message: `Chart type "diverging-bar" series count (${series.length}) must be between 1 and 2`,
            currentValue: series.length,
          });
        }
      } else if (chartType === "combo") {
        if (series.length < 2 || series.length > 3) {
          issues.push({
            code: "E_OVERFLOW_SLOTS",
            sceneIndex,
            sceneId,
            fieldPath: `${prefix}.content.series`,
            message: `Chart type "combo" series count (${series.length}) must be between 2 and 3`,
            currentValue: series.length,
          });
        }
      } else if (series.length < 1 || series.length > 3) {
        issues.push({
          code: "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          fieldPath: `${prefix}.content.series`,
          message: `Chart series count (${series.length}) must be between 1 and 3`,
          currentValue: series.length,
        });
      }

      series.forEach((s, idx) => {
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${prefix}.content.series[${idx}].name`,
          s.name,
          14,
          `Chart series ${idx + 1} name`,
        );
      });

      const minData = chartType === "funnel" ? 3 : 2;
      const maxData =
        chartType === "pie" || chartType === "funnel"
          ? 6
          : chartType === "bar" || chartType === "diverging-bar"
            ? 15
            : chartType === "combo"
              ? 24
              : 250;
      if (data.length < minData || data.length > maxData) {
        issues.push({
          code: "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          fieldPath: `${prefix}.content.data`,
          message: `Chart type "${chartType}" data count (${data.length}) must be between ${minData} and ${maxData}`,
          currentValue: data.length,
        });
      }

      let pieTotal = 0;
      data.forEach((item, idx) => {
        const dp = `${prefix}.content.data[${idx}]`;
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${dp}.label`,
          item.label,
          12,
          `Chart data ${idx + 1} label`,
        );
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${dp}.annotation`,
          item.annotation,
          14,
          `Chart data ${idx + 1} annotation`,
        );

        if (item.values.length !== series.length) {
          issues.push({
            code: "E_SCHEMA",
            sceneIndex,
            sceneId,
            fieldPath: `${dp}.values`,
            message: `Chart data "${item.id}" values length (${item.values.length}) must match series length (${series.length})`,
            currentValue: item.values.length,
          });
        }

        item.values.forEach((val, vIdx) => {
          const axis = getSeriesAxis(vIdx);
          const axisScale = axis === "right" ? secondaryScaleType : scaleType;
          if (typeof val !== "number" || !Number.isFinite(val)) {
            issues.push({
              code: "E_SCHEMA",
              sceneIndex,
              sceneId,
              fieldPath: `${dp}.values[${vIdx}]`,
              message: `Chart data "${item.id}" value at index ${vIdx} must be a finite number`,
              currentValue: val,
            });
          } else if ((chartType === "pie" || chartType === "funnel") && val < 0) {
            issues.push({
              code: "E_SCHEMA",
              sceneIndex,
              sceneId,
              fieldPath: `${dp}.values[${vIdx}]`,
              message: `Chart type "${chartType}" requires non-negative values (got ${val})`,
              currentValue: val,
            });
          } else if (axisScale === "log" && val <= 0) {
            issues.push({
              code: "E_SCHEMA",
              sceneIndex,
              sceneId,
              fieldPath: `${dp}.values[${vIdx}]`,
              message: `Logarithmic chart scale (${axis} axis) requires positive values > 0 (got ${val})`,
              currentValue: val,
            });
          }
          if (chartType === "pie" && vIdx === 0 && typeof val === "number" && Number.isFinite(val)) {
            pieTotal += val;
          }
        });
      });

      if (
        scaleType === "log" &&
        chartType !== "bar" &&
        chartType !== "line" &&
        chartType !== "combo"
      ) {
        issues.push({
          code: "E_SCHEMA",
          sceneIndex,
          sceneId,
          fieldPath: `${prefix}.content.scaleType`,
          message: `Chart scaleType "log" is only supported for "bar", "line", and "combo" charts`,
          currentValue: scaleType,
        });
      }

      if (secondaryScaleType === "log" && chartType !== "combo") {
        issues.push({
          code: "E_SCHEMA",
          sceneIndex,
          sceneId,
          fieldPath: `${prefix}.content.secondaryScaleType`,
          message: `Chart secondaryScaleType "log" is only supported for "combo" charts`,
          currentValue: secondaryScaleType,
        });
      }

      if (referenceLine) {
        if (
          chartType !== "bar" &&
          chartType !== "line" &&
          chartType !== "diverging-bar" &&
          chartType !== "combo"
        ) {
          issues.push({
            code: "E_SCHEMA",
            sceneIndex,
            sceneId,
            fieldPath: `${prefix}.content.referenceLine`,
            message: `Chart referenceLine is only supported for "bar", "line", "diverging-bar", and "combo" charts`,
            currentValue: referenceLine,
          });
        }
        if (referenceLine.yAxis === "right" && chartType !== "combo") {
          issues.push({
            code: "E_SCHEMA",
            sceneIndex,
            sceneId,
            fieldPath: `${prefix}.content.referenceLine.yAxis`,
            message: `Chart referenceLine yAxis "right" is only supported for "combo" charts`,
            currentValue: referenceLine.yAxis,
          });
        }
        const refScale =
          referenceLine.yAxis === "right" ? secondaryScaleType : scaleType;
        if (refScale === "log" && referenceLine.value <= 0) {
          issues.push({
            code: "E_SCHEMA",
            sceneIndex,
            sceneId,
            fieldPath: `${prefix}.content.referenceLine.value`,
            message: `Chart referenceLine value must be > 0 when target axis scaleType is "log"`,
            currentValue: referenceLine.value,
          });
        }
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${prefix}.content.referenceLine.label`,
          referenceLine.label,
          18,
          "Chart referenceLine label",
        );
      }

      if (scene.content.colorBySign === true) {
        const validColorBySign =
          (chartType === "bar" && series.length === 1) ||
          chartType === "diverging-bar";
        if (!validColorBySign) {
          issues.push({
            code: "E_SCHEMA",
            sceneIndex,
            sceneId,
            fieldPath: `${prefix}.content.colorBySign`,
            message: `Chart colorBySign is only supported for single-series "bar" and "diverging-bar" charts`,
            currentValue: scene.content.colorBySign,
          });
        }
      }

      if (events && events.length > 0) {
        if (
          chartType !== "bar" &&
          chartType !== "line" &&
          chartType !== "combo"
        ) {
          issues.push({
            code: "E_SCHEMA",
            sceneIndex,
            sceneId,
            fieldPath: `${prefix}.content.events`,
            message: `Chart events are only supported for "bar", "line", and "combo" charts`,
            currentValue: events.length,
          });
        }
        if (events.length > 8) {
          issues.push({
            code: "E_OVERFLOW_SLOTS",
            sceneIndex,
            sceneId,
            fieldPath: `${prefix}.content.events`,
            message: `Chart events count (${events.length}) exceeds maximum 8`,
            currentValue: events.length,
          });
        }
        events.forEach((ev, idx) => {
          const ep = `${prefix}.content.events[${idx}]`;
          if (
            !Number.isInteger(ev.index) ||
            ev.index < 0 ||
            ev.index >= data.length
          ) {
            issues.push({
              code: "E_SCHEMA",
              sceneIndex,
              sceneId,
              fieldPath: `${ep}.index`,
              message: `Chart event "${ev.id}" index (${ev.index}) must be an integer within [0, ${Math.max(0, data.length - 1)}]`,
              currentValue: ev.index,
            });
          }
          checkMaxWeighted(
            issues,
            "E_OVERFLOW_SLOTS",
            sceneIndex,
            sceneId,
            `${ep}.label`,
            ev.label,
            16,
            `Chart event ${idx + 1} label`,
          );
        });
      }

      if (chartType === "pie" && data.length >= 2 && pieTotal <= 0) {
        issues.push({
          code: "E_SCHEMA",
          sceneIndex,
          sceneId,
          fieldPath: `${prefix}.content.data`,
          message: `Pie chart values must sum to greater than 0`,
          currentValue: pieTotal,
        });
      }

      if (insights && insights.length > 2) {
        issues.push({
          code: "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          fieldPath: `${prefix}.content.insights`,
          message: `Chart insights count (${insights.length}) exceeds maximum 2`,
          currentValue: insights.length,
        });
      }
      insights?.forEach((ins, idx) => {
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${prefix}.content.insights[${idx}].label`,
          ins.label,
          14,
          `Chart insight ${idx + 1} label`,
        );
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${prefix}.content.insights[${idx}].value`,
          ins.value,
          16,
          `Chart insight ${idx + 1} value`,
        );
      });
      break;
    }
    case "table": {
      const { columns, rows, highlights } = scene.content;
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_TITLE",
        sceneIndex,
        sceneId,
        `${prefix}.content.badge`,
        scene.content.badge,
        16,
        "Table badge",
      );
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_TITLE",
        sceneIndex,
        sceneId,
        `${prefix}.content.title`,
        scene.content.title,
        20,
        "Table title",
      );
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_TITLE",
        sceneIndex,
        sceneId,
        `${prefix}.content.subtitle`,
        scene.content.subtitle,
        42,
        "Table subtitle",
      );
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_SLOTS",
        sceneIndex,
        sceneId,
        `${prefix}.content.sourceNote`,
        scene.content.sourceNote,
        24,
        "Table sourceNote",
      );

      if (columns.length < 2 || columns.length > 6) {
        issues.push({
          code: "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          fieldPath: `${prefix}.content.columns`,
          message: `Table columns count (${columns.length}) must be between 2 and 6`,
          currentValue: columns.length,
        });
      }

      columns.forEach((col, idx) => {
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${prefix}.content.columns[${idx}].label`,
          col.label,
          14,
          `Table column ${idx + 1} label`,
        );
      });

      if (rows.length < 2 || rows.length > 8) {
        issues.push({
          code: "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          fieldPath: `${prefix}.content.rows`,
          message: `Table rows count (${rows.length}) must be between 2 and 8`,
          currentValue: rows.length,
        });
      }

      rows.forEach((row, rIdx) => {
        const rp = `${prefix}.content.rows[${rIdx}]`;
        if (row.cells.length !== columns.length) {
          issues.push({
            code: "E_SCHEMA",
            sceneIndex,
            sceneId,
            fieldPath: `${rp}.cells`,
            message: `Table row "${row.id}" cells count (${row.cells.length}) must match columns count (${columns.length})`,
            currentValue: row.cells.length,
          });
        }
        row.cells.forEach((cell, cIdx) => {
          checkMaxWeighted(
            issues,
            "E_OVERFLOW_SLOTS",
            sceneIndex,
            sceneId,
            `${rp}.cells[${cIdx}]`,
            cell,
            18,
            `Table row ${rIdx + 1} cell ${cIdx + 1}`,
          );
        });
      });

      const colIdSet = new Set(columns.map((c) => c.id));
      const rowIdSet = new Set(rows.map((r) => r.id));

      highlights.forEach((hl, idx) => {
        const hp = `${prefix}.content.highlights[${idx}]`;
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${hp}.tag`,
          hl.tag,
          14,
          `Table highlight ${idx + 1} tag`,
        );
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${hp}.label`,
          hl.label,
          20,
          `Table highlight ${idx + 1} label`,
        );
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${hp}.note`,
          hl.note,
          28,
          `Table highlight ${idx + 1} note`,
        );

        if (hl.scope === "cell") {
          if (!hl.rowId || !rowIdSet.has(hl.rowId)) {
            issues.push({
              code: "E_REF_INTEGRITY",
              sceneIndex,
              sceneId,
              fieldPath: `${hp}.rowId`,
              message: `Table cell highlight "${hl.id}" requires a valid rowId`,
              currentValue: hl.rowId,
            });
          }
          if (!hl.colId || !colIdSet.has(hl.colId)) {
            issues.push({
              code: "E_REF_INTEGRITY",
              sceneIndex,
              sceneId,
              fieldPath: `${hp}.colId`,
              message: `Table cell highlight "${hl.id}" requires a valid colId`,
              currentValue: hl.colId,
            });
          }
        } else if (hl.scope === "row") {
          if (!hl.rowId || !rowIdSet.has(hl.rowId)) {
            issues.push({
              code: "E_REF_INTEGRITY",
              sceneIndex,
              sceneId,
              fieldPath: `${hp}.rowId`,
              message: `Table row highlight "${hl.id}" requires a valid rowId`,
              currentValue: hl.rowId,
            });
          }
          if (hl.colId !== undefined) {
            issues.push({
              code: "E_REF_INTEGRITY",
              sceneIndex,
              sceneId,
              fieldPath: `${hp}.colId`,
              message: `Table row highlight "${hl.id}" must not specify colId`,
              currentValue: hl.colId,
            });
          }
        } else if (hl.scope === "column") {
          if (!hl.colId || !colIdSet.has(hl.colId)) {
            issues.push({
              code: "E_REF_INTEGRITY",
              sceneIndex,
              sceneId,
              fieldPath: `${hp}.colId`,
              message: `Table column highlight "${hl.id}" requires a valid colId`,
              currentValue: hl.colId,
            });
          }
          if (hl.rowId !== undefined) {
            issues.push({
              code: "E_REF_INTEGRITY",
              sceneIndex,
              sceneId,
              fieldPath: `${hp}.rowId`,
              message: `Table column highlight "${hl.id}" must not specify rowId`,
              currentValue: hl.rowId,
            });
          }
        }
      });
      break;
    }
    case "cards": {
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_TITLE",
        sceneIndex,
        sceneId,
        `${prefix}.content.badge`,
        scene.content.badge,
        16,
        "Cards badge",
      );
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_TITLE",
        sceneIndex,
        sceneId,
        `${prefix}.content.title`,
        scene.content.title,
        20,
        "Cards title",
      );
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_TITLE",
        sceneIndex,
        sceneId,
        `${prefix}.content.subtitle`,
        scene.content.subtitle,
        42,
        "Cards subtitle",
      );
      if (scene.content.footerNote) {
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${prefix}.content.footerNote.label`,
          scene.content.footerNote.label,
          20,
          "Cards footerNote label",
        );
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${prefix}.content.footerNote.value`,
          scene.content.footerNote.value,
          24,
          "Cards footerNote value",
        );
      }
      if (scene.content.cards.length < 2 || scene.content.cards.length > 6) {
        issues.push({
          code: "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          fieldPath: `${prefix}.content.cards`,
          message: `Cards count (${scene.content.cards.length}) must be between 2 and 6`,
          currentValue: scene.content.cards.length,
        });
      }
      scene.content.cards.forEach((card, idx) => {
        const cp = `${prefix}.content.cards[${idx}]`;
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${cp}.badge`,
          card.badge,
          6,
          `Card ${idx + 1} badge`,
        );
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${cp}.tag`,
          card.tag,
          14,
          `Card ${idx + 1} tag`,
        );
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${cp}.title`,
          card.title,
          18,
          `Card ${idx + 1} title`,
        );
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${cp}.description`,
          card.description,
          42,
          `Card ${idx + 1} description`,
        );
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${cp}.metric`,
          card.metric,
          16,
          `Card ${idx + 1} metric`,
        );
      });
      break;
    }
    case "timeline": {
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_TITLE",
        sceneIndex,
        sceneId,
        `${prefix}.content.badge`,
        scene.content.badge,
        16,
        "Timeline badge",
      );
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_TITLE",
        sceneIndex,
        sceneId,
        `${prefix}.content.title`,
        scene.content.title,
        20,
        "Timeline title",
      );
      checkMaxWeighted(
        issues,
        "E_OVERFLOW_TITLE",
        sceneIndex,
        sceneId,
        `${prefix}.content.subtitle`,
        scene.content.subtitle,
        42,
        "Timeline subtitle",
      );
      if (scene.content.summary) {
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${prefix}.content.summary.label`,
          scene.content.summary.label,
          16,
          "Timeline summary label",
        );
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${prefix}.content.summary.value`,
          scene.content.summary.value,
          18,
          "Timeline summary value",
        );
      }
      if (scene.content.milestones.length < 2 || scene.content.milestones.length > 6) {
        issues.push({
          code: "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          fieldPath: `${prefix}.content.milestones`,
          message: `Timeline milestones count (${scene.content.milestones.length}) must be between 2 and 6`,
          currentValue: scene.content.milestones.length,
        });
      }
      scene.content.milestones.forEach((ms, idx) => {
        const mp = `${prefix}.content.milestones[${idx}]`;
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${mp}.timeLabel`,
          ms.timeLabel,
          14,
          `Milestone ${idx + 1} timeLabel`,
        );
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${mp}.tag`,
          ms.tag,
          14,
          `Milestone ${idx + 1} tag`,
        );
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${mp}.title`,
          ms.title,
          16,
          `Milestone ${idx + 1} title`,
        );
        checkMaxWeighted(
          issues,
          "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          `${mp}.description`,
          ms.description,
          36,
          `Milestone ${idx + 1} description`,
        );
      });
      break;
    }
  }

  // 5. Asset declaration integrity
  const assets = scene.assets ?? [];
  const assetIds = new Set<string>();
  assets.forEach((asset, idx) => {
    const ap = `${prefix}.assets[${idx}]`;
    if (assetIds.has(asset.id)) {
      issues.push({
        code: "E_ASSET_REF",
        sceneIndex,
        sceneId,
        fieldPath: `${ap}.id`,
        message: `Duplicate asset ID "${asset.id}" within scene "${sceneId}"`,
        currentValue: asset.id,
      });
    } else {
      assetIds.add(asset.id);
    }

    if (asset.kind !== "local-upload" && asset.prompt.trim().length === 0) {
      issues.push({
        code: "E_ASSET_REF",
        sceneIndex,
        sceneId,
        fieldPath: `${ap}.prompt`,
        message: `Asset "${asset.id}" (${asset.kind}) requires a non-empty prompt`,
        currentValue: asset.prompt,
      });
    }

    if (asset.kind === "local-upload") {
      const hasUploadId = Boolean(asset.uploadId && asset.uploadId.trim().length > 0);
      const hasPath = Boolean(asset.path && asset.path.trim().length > 0);

      if (!hasUploadId && !hasPath) {
        issues.push({
          code: "E_ASSET_REF",
          sceneIndex,
          sceneId,
          fieldPath: `${ap}.uploadId`,
          message: `Asset "${asset.id}" (local-upload) requires a valid uploadId or relative path (e.g. "assets/image.png")`,
          currentValue: asset.uploadId,
        });
      }

      if (asset.path !== undefined) {
        const normalized = normalizeRelativeAssetPath(asset.path);
        if (!normalized) {
          issues.push({
            code: "E_ASSET_REF",
            sceneIndex,
            sceneId,
            fieldPath: `${ap}.path`,
            message: `Asset "${asset.id}" path "${asset.path}" must be a safe relative path inside assets/ (e.g. "assets/diagram.png")`,
            currentValue: asset.path,
          });
        }
      }
    }

    if (
      asset.trimStartSec !== undefined &&
      asset.trimEndSec !== undefined &&
      asset.trimEndSec <= asset.trimStartSec
    ) {
      issues.push({
        code: "E_ASSET_REF",
        sceneIndex,
        sceneId,
        fieldPath: `${ap}.trimEndSec`,
        message: `Asset "${asset.id}" trimEndSec (${asset.trimEndSec}) must be greater than trimStartSec (${asset.trimStartSec})`,
        currentValue: asset.trimEndSec,
      });
    }
  });

  if (scene.type === "media" && !assetIds.has(scene.content.assetId)) {
    issues.push({
      code: "E_ASSET_REF",
      sceneIndex,
      sceneId,
      fieldPath: `${prefix}.content.assetId`,
      message: `Media scene references missing assetId "${scene.content.assetId}" in scene.assets`,
      currentValue: scene.content.assetId,
    });
  }

  if (scene.type === "media" && scene.content.layout === "dual-media") {
    if (!scene.content.secondaryAssetId) {
      issues.push({
        code: "E_ASSET_REF",
        sceneIndex,
        sceneId,
        fieldPath: `${prefix}.content.secondaryAssetId`,
        message: `Media scene with layout "dual-media" requires secondaryAssetId`,
        currentValue: scene.content.secondaryAssetId,
      });
    } else if (!assetIds.has(scene.content.secondaryAssetId)) {
      issues.push({
        code: "E_ASSET_REF",
        sceneIndex,
        sceneId,
        fieldPath: `${prefix}.content.secondaryAssetId`,
        message: `Media scene references missing secondaryAssetId "${scene.content.secondaryAssetId}" in scene.assets`,
        currentValue: scene.content.secondaryAssetId,
      });
    }
  } else if (
    scene.type === "media" &&
    scene.content.secondaryAssetId &&
    !assetIds.has(scene.content.secondaryAssetId)
  ) {
    issues.push({
      code: "E_ASSET_REF",
      sceneIndex,
      sceneId,
      fieldPath: `${prefix}.content.secondaryAssetId`,
      message: `Media scene references missing secondaryAssetId "${scene.content.secondaryAssetId}" in scene.assets`,
      currentValue: scene.content.secondaryAssetId,
    });
  }

  if (
    scene.type === "cover" &&
    scene.content.assetId &&
    !assetIds.has(scene.content.assetId)
  ) {
    issues.push({
      code: "E_ASSET_REF",
      sceneIndex,
      sceneId,
      fieldPath: `${prefix}.content.assetId`,
      message: `Cover scene references missing assetId "${scene.content.assetId}" in scene.assets`,
      currentValue: scene.content.assetId,
    });
  }

  return issues;
}
