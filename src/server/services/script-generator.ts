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
1. Output schemaVersion "1.0" with 1..40 scenes using the 7 allowed scene types: cover, statement, steps, compare, code, metrics, media.
2. Every ID (scene.id, badgeId, statement.id, step.id, compare column/item id, highlight.id, card.id, point.id, emphasis.id, asset.id) must match /^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/ and be unique within the scene (and scene.id unique globally).
3. Respect weighted length budgets (CJK/full-width = 1.0, ASCII = 0.5, rounded up):
   - Scene titles <= 20, cover subtitle <= 40, statement text <= 45.
   - steps: 1..5 items (title <= 16, description <= 32).
   - compare: <= 4 items/column (title <= 14, text <= 25).
   - code: <= 16 lines, <= 72 chars/line, valid 1-based highlight ranges.
   - metrics: 2..4 cards (label <= 14, value <= 12, caption <= 24).
   - media: <= 4 points (text <= 26) and matching assets[].id === content.assetId.
4. Narration must use only [show:id], [mark:id], [pause:100..3000ms] tags, with clean spoken weighted length between 15 and 160.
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

export interface GenerateDraftResult {
  draftIR: DraftIR;
  validation: ValidationResult;
  status: "ready_for_review" | "validation_failed";
  healAttempts: number;
}

export async function generateDraftIR(input: {
  outline: string;
  metaOverrides?: Partial<ProjectMeta>;
  llm: LLMProvider;
  maxHealRounds?: number;
}): Promise<GenerateDraftResult> {
  const maxHealRounds = input.maxHealRounds ?? 3;
  const draftSchema = getDraftIRJsonSchema();
  const singleSceneSchema = getSingleSceneJsonSchema();

  const metaHint = input.metaOverrides
    ? `\nApply these project meta defaults: ${JSON.stringify(input.metaOverrides)}`
    : "";

  const initial = await input.llm.generateStructured<DraftIR>({
    systemPrompt: SCRIPT_SYSTEM_PROMPT,
    userPrompt: `Compile the following outline into a DraftIR JSON deck.${metaHint}\n\nOutline:\n${input.outline}`,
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
