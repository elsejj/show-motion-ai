import type { DraftScene, EmphasisMark } from "../ir/types";
import { parseNarration } from "../narration/parser";

export type ValidationCode =
  | "E_SCHEMA"
  | "E_NARRATION_SYNTAX"
  | "E_REF_INTEGRITY"
  | "E_OVERFLOW_TITLE"
  | "E_OVERFLOW_SLOTS"
  | "E_NARRATION_PACE"
  | "E_ASSET_REF"
  | "E_EMPHASIS_TARGET";

export interface ValidationIssue {
  code: ValidationCode;
  sceneIndex?: number;
  sceneId?: string;
  fieldPath: string;
  message: string;
  currentValue?: unknown;
}

export interface ValidationResult {
  valid: boolean;
  issues: ValidationIssue[];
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
          addMark(item.emphasis, item.text, itemPath);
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
        addMark(hl.emphasis, hl.label ?? "", hlPath);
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
        addMark(pt.emphasis, pt.text, ptPath);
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

export function runSceneRules(scene: DraftScene, sceneIndex?: number): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const prefix = sceneIndex !== undefined ? `scenes[${sceneIndex}]` : "scene";
  const sceneId = scene.id;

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
  if (parsed.segments.length === 0 || narrationLen < 15 || narrationLen > 160) {
    issues.push({
      code: "E_NARRATION_PACE",
      sceneIndex,
      sceneId,
      fieldPath: `${prefix}.narration`,
      message: `Narration clean text weighted length (${narrationLen}) must be within [15, 160]`,
      currentValue: parsed.cleanText,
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
      break;
    }
    case "statement": {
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
        `${prefix}.content.title`,
        scene.content.title,
        20,
        "Steps title",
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
      });
      break;
    }
    case "compare": {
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
      for (const side of ["left", "right"] as const) {
        const col = scene.content.slots[side];
        const colPath = `${prefix}.content.slots.${side}`;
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
        `${prefix}.content.title`,
        scene.content.title,
        20,
        "Code title",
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
          `${prefix}.content.highlights[${idx}].label`,
          hl.label,
          24,
          `Code highlight ${idx + 1} label`,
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
        `${prefix}.content.title`,
        scene.content.title,
        20,
        "Metrics title",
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
          `${cp}.caption`,
          card.caption,
          24,
          `Metric ${idx + 1} caption`,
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
        `${prefix}.content.title`,
        scene.content.title,
        20,
        "Media title",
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
      if (scene.content.points.length > 4) {
        issues.push({
          code: "E_OVERFLOW_SLOTS",
          sceneIndex,
          sceneId,
          fieldPath: `${prefix}.content.points`,
          message: `Media points count (${scene.content.points.length}) exceeds maximum 4`,
          currentValue: scene.content.points.length,
        });
      }
      scene.content.points.forEach((pt, idx) => {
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

    if (asset.kind === "local-upload" && (!asset.uploadId || asset.uploadId.trim().length === 0)) {
      issues.push({
        code: "E_ASSET_REF",
        sceneIndex,
        sceneId,
        fieldPath: `${ap}.uploadId`,
        message: `Asset "${asset.id}" (local-upload) requires a valid uploadId`,
        currentValue: asset.uploadId,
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

  return issues;
}
