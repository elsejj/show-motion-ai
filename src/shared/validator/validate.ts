import type { z } from "zod";
import { draftIRSchema, draftSceneSchema } from "../ir/schemas";
import { runSceneRules, type ValidationIssue, type ValidationResult } from "./rules";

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

export function validateScene(scene: unknown, index?: number): ValidationResult {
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

  const issues = runSceneRules(parsed.data, index);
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

    issues.push(...runSceneRules(scene, index));
  });

  return {
    valid: issues.length === 0,
    issues,
  };
}
