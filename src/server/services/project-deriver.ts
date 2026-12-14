import { readdir } from "node:fs/promises";
import path from "node:path";
import { estimateDeckMetrics } from "../../shared/hydration/estimate";
import type { DraftIR, DraftScene } from "../../shared/ir/types";
import { parseNarration } from "../../shared/narration/parser";
import { weightedLength } from "../../shared/validator/rules";
import { validateDraftIR, validateScene } from "../../shared/validator/validate";
import type { AppContext } from "../app-context";
import type { ProjectRow } from "../db/repositories";

export interface DeriveProjectOptions {
  mode: "portrait" | "teaser";
  title?: string;
  targetDurationSec?: number;
  sceneIds?: string[];
  portrait?: boolean;
  useLLM?: boolean;
}

const TEASER_PRIORITY: Record<DraftScene["type"], number> = {
  cover: 100,
  statement: 90,
  metrics: 85,
  cards: 80,
  chart: 75,
  media: 70,
  timeline: 65,
  compare: 60,
  steps: 55,
  table: 50,
  code: 45,
};

function selectTeaserScenes(
  scenes: DraftScene[],
  targetDurationSec: number,
  explicitSceneIds?: string[],
): DraftScene[] {
  if (explicitSceneIds && explicitSceneIds.length > 0) {
    const idSet = new Set(explicitSceneIds);
    const picked = scenes.filter((s) => idSet.has(s.id));
    if (picked.length > 0) return picked;
  }

  const maxScenes = targetDurationSec <= 18 ? 3 : targetDurationSec <= 35 ? 4 : 5;
  if (scenes.length <= maxScenes) {
    return scenes;
  }

  const indexed = scenes.map((scene, idx) => ({
    scene,
    idx,
    score: (idx === 0 ? 200 : 0) + TEASER_PRIORITY[scene.type],
  }));

  const selectedIndices = new Set<number>([0]);
  const candidates = indexed
    .filter((item) => item.idx !== 0)
    .sort((a, b) => b.score - a.score || a.idx - b.idx);

  for (const c of candidates) {
    if (selectedIndices.size >= maxScenes) break;
    selectedIndices.add(c.idx);
  }

  return scenes.filter((_, idx) => selectedIndices.has(idx));
}

function deterministicCondenseNarration(
  scene: DraftScene,
  maxWeighted: number,
): DraftScene {
  const parsed = parseNarration(scene.narration);
  const currentWeighted = weightedLength(parsed.cleanText);
  if (currentWeighted <= maxWeighted && !scene.holdAfterMs) {
    return scene;
  }

  // Keep valid anchors only if they fit cleanly in the condensed sentence; otherwise preserve leading [show:...] anchors
  const firstClauseMatch = /^[^。！？.!?]+[。！？.!?]?/.exec(parsed.cleanText.trim());
  let shortClean = firstClauseMatch ? firstClauseMatch[0].trim() : parsed.cleanText.trim();

  if (weightedLength(shortClean) > maxWeighted) {
    let acc = "";
    let w = 0;
    for (const ch of shortClean) {
      const cw = (ch.codePointAt(0) ?? 0) <= 0x7f ? 0.5 : 1.0;
      if (w + cw > maxWeighted - 1) break;
      acc += ch;
      w += cw;
    }
    shortClean = `${acc.trim()}。`;
  }

  const showAnchors = parsed.anchors
    .filter((a) => a.action === "show")
    .slice(0, 2)
    .map((a) => `[show:${a.targetId}]`)
    .join("");

  const isShortHook = weightedLength(shortClean) < 15;
  const candidate: DraftScene = {
    ...scene,
    narration: `${showAnchors}${shortClean}`,
    holdAfterMs: undefined,
    minDurationMs: isShortHook ? 2500 : undefined,
    targetDurationMs: Math.round((maxWeighted / 4) * 1000),
  };

  if (validateScene(candidate).valid) {
    return candidate;
  }

  // Fallback without anchors if anything failed validation
  const plainCandidate: DraftScene = {
    ...scene,
    narration: shortClean,
    holdAfterMs: undefined,
    minDurationMs: isShortHook ? 2500 : undefined,
    targetDurationMs: Math.round((maxWeighted / 4) * 1000),
  };
  return validateScene(plainCandidate).valid ? plainCandidate : scene;
}

async function copyDirectoryRecursive(srcDir: string, dstDir: string): Promise<void> {
  try {
    const entries = await readdir(srcDir, { withFileTypes: true });
    for (const entry of entries) {
      const srcPath = path.join(srcDir, entry.name);
      const dstPath = path.join(dstDir, entry.name);
      if (entry.isDirectory()) {
        await copyDirectoryRecursive(srcPath, dstPath);
      } else if (entry.isFile()) {
        const bytes = new Uint8Array(await Bun.file(srcPath).arrayBuffer());
        const { mkdir } = await import("node:fs/promises");
        await mkdir(path.dirname(dstPath), { recursive: true });
        await Bun.write(dstPath, bytes);
      }
    }
  } catch {}
}

export async function deriveProjectCopy(
  ctx: AppContext,
  sourceProject: ProjectRow,
  options: DeriveProjectOptions,
) {
  const draftRead = await ctx.workspace.readDraftIR(sourceProject.slug);
  if (!draftRead) {
    throw new Error(`draft.ir.json not found for project "${sourceProject.slug}"`);
  }

  const sourceDraft = structuredClone(draftRead.draftIR);
  const sourceMarkdown =
    (await ctx.workspace.readSourceMarkdown(sourceProject.slug)) ??
    `# ${sourceDraft.meta.title}\n`;

  const isPortrait =
    options.mode === "portrait" || Boolean(options.portrait);
  const targetDurationSec =
    options.mode === "teaser"
      ? Math.max(8, Math.min(60, Math.round(options.targetDurationSec ?? 15)))
      : sourceDraft.meta.targetTotalDurationSec;

  const derivedTitle =
    options.title?.trim() ||
    (options.mode === "portrait"
      ? `${sourceDraft.meta.title} (9:16 竖屏)`
      : `${sourceDraft.meta.title} (${targetDurationSec}s 预告)`);

  let derivedScenes: DraftScene[] = sourceDraft.scenes;
  if (options.mode === "teaser") {
    const picked = selectTeaserScenes(
      sourceDraft.scenes,
      targetDurationSec!,
      options.sceneIds,
    );
    const secPerScene = Math.max(
      3.5,
      (targetDurationSec! - 0.5) / Math.max(1, picked.length),
    );
    const maxWeightedPerScene = Math.max(15, Math.min(60, Math.round(secPerScene * 3.8)));

    derivedScenes = await Promise.all(
      picked.map(async (scene, idx) => {
        if (
          options.useLLM !== false &&
          ctx.llmProvider.name !== "mock"
        ) {
          try {
            const condensed = await ctx.llmProvider.generateStructured<{
              narration: string;
            }>({
              systemPrompt:
                "Condense the scene narration into a punchy teaser line within the weighted character budget, keeping only valid [show:id] or [mark:id] tags that already appear in the input.",
              userPrompt: `Target weighted length <= ${maxWeightedPerScene} (minimum 15).\nCurrent narration: ${scene.narration}`,
              schemaName: "CondensedNarration",
              jsonSchema: {
                type: "object",
                properties: { narration: { type: "string" } },
                required: ["narration"],
                additionalProperties: false,
              },
            });
            const candidate: DraftScene = {
              ...scene,
              narration: condensed.data.narration,
              holdAfterMs: undefined,
              minDurationMs: undefined,
              targetDurationMs: Math.round(secPerScene * 1000),
              transition: idx === picked.length - 1 ? "none" : scene.transition,
            };
            if (validateScene(candidate).valid) {
              return candidate;
            }
          } catch {}
        }
        const det = deterministicCondenseNarration(scene, maxWeightedPerScene);
        return {
          ...det,
          transition: idx === picked.length - 1 ? "none" : det.transition,
        };
      }),
    );
  }

  if (isPortrait) {
    derivedScenes = derivedScenes.map((scene) => {
      if (!scene.assets || scene.assets.length === 0) return scene;
      return {
        ...scene,
        assets: scene.assets.map((asset) => {
          if (asset.kind !== "ai-image") return asset;
          const nextRatio =
            scene.type === "cover" && scene.content.heroLayout !== "bg-scrim"
              ? "4:3"
              : asset.aspectRatio === "16:9" || !asset.aspectRatio
                ? "9:16"
                : asset.aspectRatio;
          return {
            ...asset,
            aspectRatio: nextRatio,
          };
        }),
      };
    });
  }

  let derivedDraft: DraftIR = {
    schemaVersion: "1.0",
    meta: {
      ...sourceDraft.meta,
      title: derivedTitle,
      width: isPortrait ? 1080 : sourceDraft.meta.width,
      height: isPortrait ? 1920 : sourceDraft.meta.height,
      ...(targetDurationSec !== undefined
        ? { targetTotalDurationSec: targetDurationSec }
        : {}),
    },
    scenes: derivedScenes,
  };

  const newId = `proj_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const { meta, draftMtimeMs: initialMtime } = await ctx.workspace.createProjectDir({
    id: newId,
    title: derivedTitle,
    sourceMarkdown,
    draftIR: derivedDraft,
    status: "ready_for_review",
  });

  // Copy local assets/ directory
  const srcPaths = ctx.workspace.getProjectSubPaths(sourceProject.slug);
  const dstPaths = ctx.workspace.getProjectSubPaths(meta.slug);
  await copyDirectoryRecursive(srcPaths.assetsDir, dstPaths.assetsDir);

  // Clone referenced uploads so derived project is self-contained
  const uploadIdRemap = new Map<string, string>();
  const cloneUploadIfNeeded = async (uploadId?: string) => {
    if (!uploadId) return undefined;
    if (uploadIdRemap.has(uploadId)) return uploadIdRemap.get(uploadId)!;
    const upload = ctx.uploadRepo.findById(uploadId);
    if (!upload) return uploadId;
    const abs = path.resolve(ctx.workspace.workspaceDir, upload.file_path);
    const file = Bun.file(abs);
    if (!(await file.exists())) return uploadId;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const saved = await ctx.uploadService.saveUpload({
      projectId: newId,
      slug: meta.slug,
      originalName: upload.original_name,
      mimeType: upload.mime_type,
      bytes,
    });
    uploadIdRemap.set(uploadId, saved.id);
    return saved.id;
  };

  if (derivedDraft.meta.brandKit?.logoUploadId) {
    derivedDraft.meta.brandKit.logoUploadId = await cloneUploadIfNeeded(
      derivedDraft.meta.brandKit.logoUploadId,
    );
  }
  for (const scene of derivedDraft.scenes) {
    for (const asset of scene.assets ?? []) {
      if (asset.uploadId) {
        asset.uploadId = await cloneUploadIfNeeded(asset.uploadId);
      }
    }
  }

  const validation = validateDraftIR(derivedDraft);
  const finalStatus = validation.valid ? "ready_for_review" : "validation_failed";
  const finalMtime = await ctx.workspace.writeDraftIR(meta.slug, derivedDraft);
  await ctx.workspace.writeProjectMeta(meta.slug, {
    ...meta,
    status: finalStatus,
    validationIssues: validation.issues,
    updatedAt: Date.now(),
  });

  const row: ProjectRow = {
    id: meta.id,
    slug: meta.slug,
    dir_path: `projects/${meta.slug}`,
    title: meta.title,
    status: finalStatus,
    draft_mtime_ms: finalMtime ?? initialMtime,
    validation_issues_json: JSON.stringify(validation.issues),
    output_video_path: null,
    output_srt_path: null,
    render_version: 0,
    error_message: null,
    created_at: meta.createdAt,
    updated_at: Date.now(),
  };
  ctx.projectRepo.upsert(row);

  const estimate = estimateDeckMetrics(derivedDraft);
  return {
    project: row,
    draftIR: derivedDraft,
    validation,
    estimate,
  };
}
