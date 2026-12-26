import {
  getDraftIRJsonSchema,
  getSingleSceneJsonSchema,
} from "../../shared/ir/schemas";
import type {
  DraftIR,
  DraftScene,
  ProjectMeta,
  SceneType,
} from "../../shared/ir/types";
import type { ValidationIssue, ValidationResult } from "../../shared/validator/rules";
import { validateDraftIR, validateScene } from "../../shared/validator/validate";
import type { LLMProvider } from "../providers/llm";

const SCRIPT_SYSTEM_PROMPT = `You are a presentation video director compiling Markdown outlines into a strict DraftIR JSON script.
Follow these strict rules:
1. Output schemaVersion "1.0" with 1..40 scenes using the 11 allowed scene types: cover, statement, steps, compare, code, metrics, media, chart, table, cards, timeline. Transitions: none, fade, slide-left, slide-up, wipe, iris, clock-wipe.
2. Every ID (scene.id, badgeId, statement.id, step.id, compare column/item id, highlight.id, card.id, point.id, chart series/data/insight id, table column/row/highlight id, emphasis.id, asset.id) must match /^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/ and be unique within the scene (and scene.id unique globally).
3. Respect weighted length budgets (CJK/full-width = 1.0, ASCII = 0.5, rounded up):
   - cover: badge <= 20, eyebrow <= 16, title <= 20, titleAccent <= 18, subtitle <= 40, event <= 24, date <= 16, highlights (0..2 items, label <= 14, value <= 14), optional assetId (matching scene.assets[]) + heroLayout ("rings"|"split-media"|"bg-scrim").
   - statement: sectionLabel <= 20, eyebrow <= 18, variant?: "default"|"section-divider" (lightweight chapter divider card), statement.text <= 45, statement.accentText <= 24, detail <= 55, attribution <= 30.
   - steps: badge <= 16, title <= 20, subtitle <= 42, summary { label <= 14, value <= 18 }, layout ("horizontal" recommended for 1..4 steps, "vertical" for 5), steps (1..5 items: tag <= 12, title <= 16, description <= 32, metricLabel <= 14, metricValue <= 14, highlighted?).
   - compare: badge <= 16, title <= 20, subtitle <= 42, columns <= 4 items (eyebrow <= 20, title <= 14, badge <= 14, summary <= 36; items: text <= 25, optional value <= 18 & valueNote <= 14 for key-value rows).
   - code: badge <= 16, title <= 20, subtitle <= 42, code <= 16 lines & <= 72 chars/line, valid 1-based highlight ranges (tag <= 16, metric <= 14, label <= 24, description <= 52), optional footerNote { label <= 20, value <= 16 }.
   - metrics: badge <= 16, title <= 20, subtitle <= 42, 2..4 cards (eyebrow <= 18, label <= 14, value <= 12, unit <= 8, caption <= 24, accent?: "primary"|"secondary"|"positive"|"negative", highlighted?, animateValue?: boolean [default true count-up]), optional contextItems (<= 4, label <= 14, value <= 24).
   - media: badge <= 16, title <= 20, titleAccent <= 16, subtitle <= 48, layout: "split-left-text"|"split-right-text"|"hero-media"|"dual-media" (dual-media displays two visuals side-by-side in 16:9 / stacked in 9:16 and requires secondaryAssetId matching scene.assets[] plus optional secondaryCaption <= 28 / secondaryCaptionTag <= 24), caption <= 28, captionTag <= 24, <= 6 points (badge <= 4, title <= 18, text <= 26) and matching assets[].id === content.assetId.
   - chart: Use "chart" (NEVER "media" AI images or "metrics") whenever presenting multi-point data trends ("line"), category/series comparisons ("bar"), horizontal mirror +/- comparisons ("diverging-bar"), dual-axis bar+line combos ("combo"), part-to-whole composition ("pie"), or stage conversion funnels ("funnel"). Budgets: badge <= 16, title <= 20, subtitle <= 42, unit <= 8, secondaryUnit? <= 8 (combo), sourceNote <= 24; optional drawDurationMs? (300..30000ms line draw pacing), secondaryScaleType? / secondaryValueFormat? (combo right axis), colorBySign?: boolean (single-series "bar" and "diverging-bar": colors by positive/negative sign using meta.brandKit.financeColorScheme "intl"|"cn"); series (1..3 for bar/line, 1..2 for diverging-bar, 2..3 for combo [each supports renderAs?: "bar"|"line", yAxis?: "left"|"right"], MUST be 1 for pie/funnel; name <= 14, tone?: "primary"|"secondary"|"positive"|"negative"); data (2..15 for bar/diverging-bar, 2..24 for combo, 2..250 for line, 2..6 for pie, 3..6 for funnel; label <= 12, annotation <= 14, values.length === series.length, finite numbers and >= 0 for pie/funnel); optional events?: [{ id, index (0..data.length-1), label <= 16, tone?, sfx? }] (vertical event lines on bar/line/combo, triggerable via [mark:eventId]); optional insights (0..2 cards: label <= 14, value <= 16).
   - table: Use "table" when comparing multi-attribute entities or structured matrices across columns and rows with narration-driven spotlight highlights. Budgets: badge <= 16, title <= 20, subtitle <= 42, sourceNote <= 24; columns (2..6 items: id, label <= 14, align?: "left"|"center"|"right"); rows (2..8 items: id, cells.length === columns.length, each cell <= 18); highlights: array of { id, scope: "cell"|"row"|"column", rowId? (required for cell/row, forbidden for column), colId? (required for cell/column, forbidden for row), tone?: "primary"|"secondary"|"positive"|"negative", tag? <= 14, label? <= 20, note? <= 28, sfx?: "pop"|"tick"|"zoom"|"impact"|"none" }. Use [show:colId]/[show:rowId] to reveal rows or columns, and [mark:highlightId] to spotlight the targeted cell, row, or column.
   - cards: Use "cards" for 2x2 or 3x2 feature/capability card walls without forcing into media. Budgets: badge <= 16, title <= 20, subtitle <= 42, columns?: 2|3, cards (2..6 items: id, badge? <= 6, tag? <= 14, title <= 18, description <= 42, metric? <= 16, tone?: "primary"|"secondary"|"positive"|"negative", highlighted?, emphasis?), optional footerNote { label <= 20, value <= 24 }.
   - timeline: Use "timeline" for chronological roadmaps, history, or release milestones. Budgets: badge <= 16, title <= 20, subtitle <= 42, orientation?: "horizontal"|"vertical", milestones (2..6 items: id, timeLabel <= 14, tag? <= 14, title <= 16, description? <= 36, status?: "done"|"active"|"upcoming", highlighted?, emphasis?), optional summary { label <= 16, value <= 18 }.
4. Narration must use only [show:id], [mark:id], [pause:100..3000ms], and optional [say:speakerId] (for multi-speaker podcast dialogues when meta.voices is configured) tags. Clean spoken weighted length must be 15..160 (deep-dive media/chart/table scenes allow up to 240; multi-speaker dialogue scenes with >=2 speakers allow up to 300; still aim for concise 60..140 on standard slides). Scenes may optionally override voice, speechRate (0.8..1.3), voiceInstructions, bgmTrack (inherits previous scene; use "none" to mute, or tracks such as "ambient-tech.mp3", "tense-pulse.mp3", "epic-rise.mp3"), bgmVolumeDb (-36..-6), and specify chapter (<= 14 weighted) for the global top chapter progress bar (meta.showChapterBar?: boolean). Emphasis marks support optional sfx?: "pop"|"tick"|"zoom"|"impact"|"none". Use meta.brandKit.financeColorScheme: "cn" for A-share red-up/green-down polarity when appropriate.
5. Never cross-reference a show-only ID in [mark:id] or use a mark-only emphasis ID in [show:id].
6. If emphasis.targetText is set, the exact substring MUST exist inside its host text.`;

function summarizeScene(scene: DraftScene | undefined, label: string): string {
  if (!scene) return `${label}: (none)`;
  const title =
    scene.type === "statement"
      ? scene.content.statement.text
      : scene.content.title;
  return `${label}: id=${scene.id}, type=${scene.type}, title="${title}", narration="${scene.narration.slice(0, 60)}"`;
}

function applyMetaOverrides(
  draftIR: DraftIR,
  metaOverrides?: Partial<ProjectMeta>,
): DraftIR {
  if (!metaOverrides) return draftIR;
  return {
    ...draftIR,
    meta: {
      ...draftIR.meta,
      ...metaOverrides,
    },
  };
}

export interface GenerateTextMaterial {
  name: string;
  content: string;
}

export interface GenerateUploadedAsset {
  uploadId: string;
  originalName: string;
  width?: number | null;
  height?: number | null;
  mimeType?: string;
}

export interface GenerateDraftResult {
  draftIR: DraftIR;
  validation: ValidationResult;
  status: "ready_for_review" | "validation_failed";
  healAttempts: number;
}

const MAX_MATERIAL_CHARS = 30_000;

function formatMaterialsSection(
  materials?: GenerateTextMaterial[],
  uploadedAssets?: GenerateUploadedAsset[],
): string {
  const parts: string[] = [];

  if (materials && materials.length > 0) {
    const docs = materials
      .filter((m) => m.name && m.content)
      .map((m) => {
        const clipped =
          m.content.length > MAX_MATERIAL_CHARS
            ? `${m.content.slice(0, MAX_MATERIAL_CHARS)}\n...[truncated]`
            : m.content;
        return `### Material: ${m.name}\n${clipped}`;
      });
    if (docs.length > 0) {
      parts.push(
        `Reference Material Documents (extract key structure, metrics, code snippets, and talking points from these):\n\n${docs.join("\n\n")}`,
      );
    }
  }

  if (uploadedAssets && uploadedAssets.length > 0) {
    const assetLines = uploadedAssets.map((a) => {
      const dims = a.width && a.height ? `${a.width}x${a.height}` : "unknown size";
      const mime = a.mimeType ?? "image";
      return `- uploadId="${a.uploadId}" | file="${a.originalName}" | ${mime} (${dims})`;
    });
    parts.push(
      `Uploaded Image Assets (you may reference these in "media" scenes by setting assets: [{ id: "<asset_id>", kind: "local-upload", uploadId: "<uploadId>", prompt: "<short description>" }] with matching content.assetId):\n${assetLines.join("\n")}`,
    );
  }

  return parts.length > 0 ? `\n\n${parts.join("\n\n")}` : "";
}

export async function generateDraftIR(input: {
  outline: string;
  metaOverrides?: Partial<ProjectMeta>;
  materials?: GenerateTextMaterial[];
  uploadedAssets?: GenerateUploadedAsset[];
  llm: LLMProvider;
  maxHealRounds?: number;
}): Promise<GenerateDraftResult> {
  const maxHealRounds = input.maxHealRounds ?? 3;
  const draftSchema = getDraftIRJsonSchema();
  const singleSceneSchema = getSingleSceneJsonSchema();

  const metaHint = input.metaOverrides
    ? `\nApply these project meta defaults: ${JSON.stringify(input.metaOverrides)}`
    : "";
  const materialsHint = formatMaterialsSection(
    input.materials,
    input.uploadedAssets,
  );

  const initial = await input.llm.generateStructured<DraftIR>({
    systemPrompt: SCRIPT_SYSTEM_PROMPT,
    userPrompt: `Compile the following outline into a DraftIR JSON deck.${metaHint}\n\nOutline:\n${input.outline}${materialsHint}`,
    schemaName: "DraftIR",
    jsonSchema: draftSchema,
  });

  let draftIR = applyMetaOverrides(initial.data, input.metaOverrides);
  let validation = validateDraftIR(draftIR);
  let healAttempts = 0;

  while (!validation.valid && healAttempts < maxHealRounds) {
    healAttempts += 1;

    const issuesByScene = new Map<number, ValidationIssue[]>();
    const rootIssues: ValidationIssue[] = [];

    for (const issue of validation.issues) {
      if (
        issue.sceneIndex !== undefined &&
        draftIR.scenes &&
        issue.sceneIndex >= 0 &&
        issue.sceneIndex < draftIR.scenes.length
      ) {
        const list = issuesByScene.get(issue.sceneIndex) ?? [];
        list.push(issue);
        issuesByScene.set(issue.sceneIndex, list);
      } else {
        rootIssues.push(issue);
      }
    }

    if (issuesByScene.size === 0 && rootIssues.length > 0) {
      const repaired = await input.llm.generateStructured<DraftIR>({
        systemPrompt: SCRIPT_SYSTEM_PROMPT,
        userPrompt: `Fix the DraftIR schema/root issues listed below and return a valid DraftIR.\nIssues:\n${JSON.stringify(rootIssues, null, 2)}\n\nCurrent DraftIR:\n${JSON.stringify(draftIR, null, 2)}`,
        schemaName: "DraftIR",
        jsonSchema: draftSchema,
      });
      draftIR = applyMetaOverrides(repaired.data, input.metaOverrides);
      validation = validateDraftIR(draftIR);
      continue;
    }

    // Locally self-heal ONLY the failing scenes in place
    const updatedScenes = [...draftIR.scenes];
    for (const [sceneIndex, issues] of issuesByScene.entries()) {
      const targetScene = updatedScenes[sceneIndex]!;
      const prevSummary = summarizeScene(updatedScenes[sceneIndex - 1], "Previous scene");
      const nextSummary = summarizeScene(updatedScenes[sceneIndex + 1], "Next scene");

      const fixed = await input.llm.generateStructured<DraftScene>({
        systemPrompt: SCRIPT_SYSTEM_PROMPT,
        userPrompt: [
          `Fix ONLY this single DraftScene (index ${sceneIndex}, keep id="${targetScene.id}") so all ValidationIssues are resolved.`,
          `Context:\n${prevSummary}\n${nextSummary}`,
          `ValidationIssues:\n${JSON.stringify(issues, null, 2)}`,
          `Failing DraftScene:\n${JSON.stringify(targetScene, null, 2)}`,
        ].join("\n\n"),
        schemaName: "DraftScene",
        jsonSchema: singleSceneSchema,
      });

      updatedScenes[sceneIndex] = {
        ...fixed.data,
        id: targetScene.id,
      };
    }

    draftIR = {
      ...draftIR,
      scenes: updatedScenes,
    };
    validation = validateDraftIR(draftIR);
  }

  return {
    draftIR,
    validation,
    status: validation.valid ? "ready_for_review" : "validation_failed",
    healAttempts,
  };
}

export interface RewriteSceneResult {
  scene: DraftScene;
  validation: ValidationResult;
  healAttempts: number;
}

export async function rewriteScene(input: {
  draftIR: DraftIR;
  sceneIndex: number;
  instruction: string;
  targetType?: SceneType;
  llm: LLMProvider;
  maxHealRounds?: number;
}): Promise<RewriteSceneResult> {
  const { draftIR, sceneIndex, instruction, targetType, llm } = input;
  const maxHealRounds = input.maxHealRounds ?? 2;
  const targetScene = draftIR.scenes[sceneIndex];
  if (!targetScene) {
    throw new Error(`Scene index ${sceneIndex} out of bounds`);
  }

  const singleSceneSchema = getSingleSceneJsonSchema();
  const prevSummary = summarizeScene(draftIR.scenes[sceneIndex - 1], "Previous scene");
  const nextSummary = summarizeScene(draftIR.scenes[sceneIndex + 1], "Next scene");

  const initial = await llm.generateStructured<DraftScene>({
    systemPrompt: SCRIPT_SYSTEM_PROMPT,
    userPrompt: [
      `Rewrite the target DraftScene according to the user instruction while keeping narrative continuity with adjacent scenes.`,
      `Project meta: theme=${draftIR.meta.theme}, language=${draftIR.meta.language}`,
      targetType ? `targetType: ${targetType}` : "",
      `Context:\n${prevSummary}\n${nextSummary}`,
      `User instruction: ${instruction}`,
      `Current DraftScene (keep id="${targetScene.id}"):\n${JSON.stringify(targetScene, null, 2)}`,
    ]
      .filter(Boolean)
      .join("\n\n"),
    schemaName: "DraftScene",
    jsonSchema: singleSceneSchema,
  });

  let scene: DraftScene = {
    ...initial.data,
    id: targetScene.id,
  };
  let validation = validateScene(scene, sceneIndex);
  let healAttempts = 0;

  while (!validation.valid && healAttempts < maxHealRounds) {
    healAttempts += 1;
    const fixed = await llm.generateStructured<DraftScene>({
      systemPrompt: SCRIPT_SYSTEM_PROMPT,
      userPrompt: [
        `Fix the validation issues in this rewritten DraftScene (keep id="${targetScene.id}").`,
        `ValidationIssues:\n${JSON.stringify(validation.issues, null, 2)}`,
        `DraftScene:\n${JSON.stringify(scene, null, 2)}`,
      ].join("\n\n"),
      schemaName: "DraftScene",
      jsonSchema: singleSceneSchema,
    });
    scene = {
      ...fixed.data,
      id: targetScene.id,
    };
    validation = validateScene(scene, sceneIndex);
  }

  return {
    scene,
    validation,
    healAttempts,
  };
}
