import { readdir } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import {
  buildDeckDigestMarkdown,
  type PptxStepMode,
} from "../shared/export";
import type { DraftIR, FinalIR, ProjectMeta, ThemeId } from "../shared/ir/types";
import { validateDraftIR } from "../shared/validator/validate";
import { AppContext } from "../server/app-context";
import { loadConfig } from "../server/config";
import { getBatchDetail, submitBatch } from "../server/services/batch-service";
import {
  exportHandoffBundleFromIR,
  exportProjectHandoffBundle,
} from "../server/services/handoff-exporter";
import {
  exportDraftIRToPptx,
  exportProjectToPptx,
} from "../server/services/pptx";
import { hydrateProject } from "../server/services/scene-hydrator";
import { generateDraftIR } from "../server/services/script-generator";
import { sanitizeOutputProjectName } from "../server/services/workspace-service";
import { normalizeRelativeAssetPath } from "../shared/ir/asset-path";

function printHelp(): void {
  console.log(`show-motion-ai (演动AI) CLI
Usage:
  bun run src/cli/index.ts generate --input <outline.md> [--theme tech-dark] [--voice <id>] [--out <draft.json>] [--workspace <dir>]
  bun run src/cli/index.ts validate --input <draft.json>
  bun run src/cli/index.ts render --input <draft.json> [--out <final.mp4>] [--srt <final.srt>] [--workspace <dir>] [--burn-captions]
  bun run src/cli/index.ts export-digest --input <draft.json|projectId> [--out <digest.md>] [--workspace <dir>]
  bun run src/cli/index.ts export-handoff --input <draft.json|projectId> --out <handoff.zip> [--steps final|progressive] [--with-refs] [--workspace <dir>]
  bun run src/cli/index.ts export-pptx --input <draft.json|projectId> [--mode native|snapshot] [--steps final|progressive] [--charts auto|native|visual] [--split] [--searchable] [--no-notes] [--width 1920] [--out deck.pptx] [--workspace <dir>]
  bun run src/cli/index.ts batch --workspace <dir> --dir <tasksDir> [--concurrency-io 3] [--no-render]
  bun run src/cli/index.ts workspace reindex [--workspace <dir>]
  bun run src/cli/index.ts cache prune --days 30 [--workspace <dir>]`);
}

async function runGenerate(args: string[]): Promise<number> {
  const { values } = parseArgs({
    args,
    options: {
      input: { type: "string" },
      theme: { type: "string" },
      voice: { type: "string" },
      out: { type: "string" },
      workspace: { type: "string" },
    },
    strict: false,
  });

  if (typeof values.input !== "string" || !values.input) {
    console.error("Missing required --input <file>");
    return 1;
  }

  const outline = await Bun.file(path.resolve(values.input)).text();
  const baseCfg = loadConfig();
  const config = {
    ...baseCfg,
    ...(typeof values.workspace === "string" && values.workspace
      ? { workspaceDir: path.resolve(values.workspace) }
      : {}),
  };

  const ctx = new AppContext(config, { startQueue: false });
  try {
    const metaOverrides: Partial<ProjectMeta> = {};
    if (typeof values.theme === "string" && values.theme) {
      metaOverrides.theme = values.theme as ThemeId;
    }
    if (typeof values.voice === "string" && values.voice) {
      metaOverrides.voice = values.voice;
    }

    const res = await generateDraftIR({
      outline,
      metaOverrides,
      llm: ctx.llmProvider,
    });

    const json = JSON.stringify(res.draftIR, null, 2);
    if (typeof values.out === "string" && values.out) {
      const outPath = path.resolve(values.out);
      await Bun.write(outPath, json);
      console.log(`Generated DraftIR -> ${outPath} (status=${res.status}, healAttempts=${res.healAttempts})`);
    } else {
      console.log(json);
    }

    if (!res.validation.valid) {
      console.error("Validation issues:", JSON.stringify(res.validation.issues, null, 2));
      return 1;
    }
    return 0;
  } finally {
    await ctx.dispose();
  }
}

async function runValidate(args: string[]): Promise<number> {
  const { values } = parseArgs({
    args,
    options: {
      input: { type: "string" },
    },
    strict: false,
  });

  if (typeof values.input !== "string" || !values.input) {
    console.error("Missing required --input <draft.json>");
    return 1;
  }

  const raw = await Bun.file(path.resolve(values.input)).json();
  const result = validateDraftIR(raw);
  console.log(JSON.stringify(result, null, 2));
  return result.valid ? 0 : 1;
}

async function runRender(args: string[]): Promise<number> {
  const { values } = parseArgs({
    args,
    options: {
      input: { type: "string" },
      out: { type: "string" },
      srt: { type: "string" },
      workspace: { type: "string" },
      "burn-captions": { type: "boolean" },
    },
    strict: false,
  });

  if (typeof values.input !== "string" || !values.input) {
    console.error("Missing required --input <draft.json>");
    return 1;
  }

  const draft = (await Bun.file(path.resolve(values.input)).json()) as DraftIR;
  if (values["burn-captions"]) {
    draft.meta = { ...draft.meta, burnCaptions: true };
  }

  const validation = validateDraftIR(draft);
  if (!validation.valid) {
    console.error("DraftIR validation failed:", JSON.stringify(validation.issues, null, 2));
    return 1;
  }

  const baseCfg = loadConfig();
  const config = {
    ...baseCfg,
    ...(typeof values.workspace === "string" && values.workspace
      ? { workspaceDir: path.resolve(values.workspace) }
      : {}),
  };

  const ctx = new AppContext(config, { startQueue: false });
  await ctx.init();

  try {
    const projectId = `proj_cli_${crypto.randomUUID().replace(/-/g, "").slice(0, 10)}`;
    const { meta, draftMtimeMs } = await ctx.workspace.createProjectDir({
      id: projectId,
      title: draft.meta.title,
      sourceMarkdown: `# ${draft.meta.title}\n`,
      draftIR: draft,
      status: "ready_for_review",
    });

    ctx.projectRepo.upsert({
      id: meta.id,
      slug: meta.slug,
      dir_path: `projects/${meta.slug}`,
      title: meta.title,
      status: meta.status,
      draft_mtime_ms: draftMtimeMs,
      validation_issues_json: "[]",
      output_video_path: null,
      output_srt_path: null,
      render_version: 0,
      error_message: null,
      created_at: meta.createdAt,
      updated_at: meta.updatedAt,
    });

    const hydrated = await hydrateProject(
      {
        config: ctx.config,
        workspace: ctx.workspace,
        storage: ctx.storage,
        cacheRepo: ctx.cacheRepo,
        uploadRepo: ctx.uploadRepo,
        ttsProvider: ctx.ttsProvider,
        aligner: ctx.aligner,
        imageProvider: ctx.imageProvider,
      },
      {
        projectId: meta.id,
        projectSlug: meta.slug,
        draftIR: draft,
      },
    );

    const outputMp4Path =
      typeof values.out === "string" && values.out
        ? path.resolve(values.out)
        : undefined;
    const outputSrtPath =
      typeof values.srt === "string" && values.srt
        ? path.resolve(values.srt)
        : outputMp4Path
          ? outputMp4Path.replace(/\.mp4$/i, "") + ".srt"
          : undefined;

    const rendered = await ctx.renderService.renderProject({
      projectSlug: meta.slug,
      finalIR: hydrated.finalIR,
      projectTitle: meta.title,
      version: 1,
      outputMp4Path,
      outputSrtPath,
      onProgress: (pct, msg) => {
        console.log(`[render] ${pct}% ${msg}`);
      },
    });

    if (!outputMp4Path) {
      const relVideo = ctx.workspace.toWorkspaceRelativePath(
        rendered.outputMp4Path,
      );
      const relSrt = ctx.workspace.toWorkspaceRelativePath(
        rendered.outputSrtPath,
      );
      ctx.projectRepo.updateOutputs(
        meta.id,
        relVideo,
        relSrt,
        "completed",
        rendered.version,
      );
      await ctx.workspace.writeProjectMeta(meta.slug, {
        ...meta,
        status: "completed",
        renderVersion: rendered.version,
        outputVideoPath: relVideo,
        outputSrtPath: relSrt,
        errorMessage: null,
        updatedAt: Date.now(),
      });
    }

    console.log(
      JSON.stringify({
        ok: true,
        projectSlug: meta.slug,
        version: rendered.version,
        outputMp4Path: rendered.outputMp4Path,
        outputSrtPath: rendered.outputSrtPath,
        usedBgm: rendered.usedBgm,
      }),
    );
    return 0;
  } finally {
    await ctx.dispose();
  }
}

async function runBatch(args: string[]): Promise<number> {
  const { values } = parseArgs({
    args,
    options: {
      workspace: { type: "string" },
      dir: { type: "string" },
      "concurrency-io": { type: "string" },
      "no-render": { type: "boolean" },
    },
    strict: false,
  });

  if (typeof values.dir !== "string" || !values.dir) {
    console.error("Missing required --dir <tasksDir>");
    return 1;
  }

  const tasksDir = path.resolve(values.dir);
  const entries = await readdir(tasksDir, { withFileTypes: true });
  const files = entries
    .filter((e) => e.isFile() && /\.(md|txt)$/i.test(e.name))
    .map((e) => e.name)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  if (files.length === 0) {
    console.error(`No .md or .txt outline files found in ${tasksDir}`);
    return 1;
  }

  const items = await Promise.all(
    files.map(async (file) => {
      const content = await Bun.file(path.join(tasksDir, file)).text();
      const heading = /^#\s+(.+)$/m.exec(content)?.[1]?.trim();
      const title = heading || file.replace(/\.(md|txt)$/i, "");
      return { title, sourceInput: content };
    }),
  );

  const baseCfg = loadConfig();
  const ioConc =
    typeof values["concurrency-io"] === "string" &&
    Number(values["concurrency-io"]) > 0
      ? Number(values["concurrency-io"])
      : baseCfg.ioWorkerConcurrency;

  const config = {
    ...baseCfg,
    ...(typeof values.workspace === "string" && values.workspace
      ? { workspaceDir: path.resolve(values.workspace) }
      : {}),
    ioWorkerConcurrency: ioConc,
  };

  const ctx = new AppContext(config, { startQueue: true });
  await ctx.init();

  try {
    const autoRender = !values["no-render"];
    const { batchId } = await submitBatch(ctx, {
      name: `CLI Batch (${path.basename(tasksDir)})`,
      autoRender,
      items,
    });

    while (true) {
      const detail = getBatchDetail(ctx, batchId);
      if (!detail) break;
      const done = detail.completedCount + detail.failedCount;
      if (done >= detail.batch.total_count) {
        console.log(JSON.stringify(detail, null, 2));
        return detail.failedCount > 0 ? 1 : 0;
      }
      await Bun.sleep(200);
    }

    return 1;
  } finally {
    await ctx.dispose();
  }
}

async function runWorkspace(args: string[]): Promise<number> {
  const sub = args[0];
  if (sub !== "reindex") {
    console.error(`Unknown workspace subcommand: ${sub ?? "(none)"}`);
    return 1;
  }

  const { values } = parseArgs({
    args: args.slice(1),
    options: { workspace: { type: "string" } },
    strict: false,
  });

  const baseCfg = loadConfig();
  const config = {
    ...baseCfg,
    ...(typeof values.workspace === "string" && values.workspace
      ? { workspaceDir: path.resolve(values.workspace) }
      : {}),
  };

  const ctx = new AppContext(config, { startQueue: false });
  await ctx.init();
  try {
    const res = await ctx.projectRepo.reindexWorkspace(ctx.workspace);
    console.log(JSON.stringify(res, null, 2));
    return 0;
  } finally {
    await ctx.dispose();
  }
}

async function runCache(args: string[]): Promise<number> {
  const sub = args[0];
  if (sub !== "prune") {
    console.error(`Unknown cache subcommand: ${sub ?? "(none)"}`);
    return 1;
  }

  const { values } = parseArgs({
    args: args.slice(1),
    options: {
      days: { type: "string" },
      workspace: { type: "string" },
    },
    strict: false,
  });

  const days =
    typeof values.days === "string" && Number.isFinite(Number(values.days))
      ? Number(values.days)
      : 30;

  const baseCfg = loadConfig();
  const config = {
    ...baseCfg,
    ...(typeof values.workspace === "string" && values.workspace
      ? { workspaceDir: path.resolve(values.workspace) }
      : {}),
  };

  const ctx = new AppContext(config, { startQueue: false });
  await ctx.init();
  try {
    const res = await ctx.cacheRepo.pruneOlderThan(
      ctx.workspace.workspaceDir,
      days,
    );
    console.log(JSON.stringify({ days, ...res }, null, 2));
    return 0;
  } finally {
    await ctx.dispose();
  }
}

async function runExportDigest(args: string[]): Promise<number> {
  const { values } = parseArgs({
    args,
    options: {
      input: { type: "string" },
      out: { type: "string" },
      workspace: { type: "string" },
    },
    strict: false,
  });

  if (typeof values.input !== "string" || !values.input) {
    console.error("Missing required --input <draft.json|projectId>");
    return 1;
  }

  const inputVal = values.input;
  const resolvedPath = path.resolve(inputVal);
  let sourceIR: DraftIR | FinalIR | null = null;

  if (await Bun.file(resolvedPath).exists()) {
    sourceIR = JSON.parse(await Bun.file(resolvedPath).text()) as DraftIR | FinalIR;
  } else {
    const baseCfg = loadConfig();
    const config = {
      ...baseCfg,
      ...(typeof values.workspace === "string" && values.workspace
        ? { workspaceDir: path.resolve(values.workspace) }
        : {}),
    };
    const ctx = new AppContext(config, { startQueue: false });
    await ctx.init();
    try {
      const project = ctx.resolveProject(inputVal);
      if (!project) {
        console.error(`Input file or project not found: ${inputVal}`);
        return 1;
      }
      const [draftRead, finalIR] = await Promise.all([
        ctx.workspace.readDraftIR(project.slug),
        ctx.workspace.readFinalIR(project.slug),
      ]);
      sourceIR = finalIR ?? draftRead?.draftIR ?? null;
      if (!sourceIR) {
        console.error(`draft.ir.json not found for project: ${project.slug}`);
        return 1;
      }
    } finally {
      await ctx.dispose();
    }
  }

  const markdown = buildDeckDigestMarkdown(sourceIR);
  if (typeof values.out === "string" && values.out) {
    const outPath = path.resolve(values.out);
    await Bun.write(outPath, markdown);
    console.log(`Exported digest -> ${outPath} (${markdown.length} chars)`);
  } else {
    process.stdout.write(markdown);
  }
  return 0;
}

async function runExportHandoff(args: string[]): Promise<number> {
  const { values } = parseArgs({
    args,
    options: {
      input: { type: "string" },
      out: { type: "string" },
      steps: { type: "string" },
      "with-refs": { type: "boolean" },
      workspace: { type: "string" },
    },
    strict: false,
  });

  if (typeof values.input !== "string" || !values.input) {
    console.error("Missing required --input <draft.json|projectId>");
    return 1;
  }

  const stepMode: PptxStepMode =
    values.steps === "final" ? "final" : "progressive";
  const includeReferencePngs = Boolean(values["with-refs"]);
  const inputVal = values.input;
  const resolvedPath = path.resolve(inputVal);
  const explicitOut =
    typeof values.out === "string" && values.out ? path.resolve(values.out) : null;

  if (await Bun.file(resolvedPath).exists()) {
    const ir = JSON.parse(await Bun.file(resolvedPath).text()) as DraftIR | FinalIR;
    const outPath =
      explicitOut ??
      path.resolve(`${sanitizeOutputProjectName(ir.meta.title)}.zip`);
    const baseDir = path.dirname(resolvedPath);
    const assetEntries: Array<{
      key: string;
      zipPath: string;
      data: Uint8Array | string;
    }> = [];
    const used = new Set<string>();

    for (const scene of ir.scenes) {
      for (const asset of scene.assets ?? []) {
        const key = `${scene.id}:${asset.id}`;
        if (asset.kind === "mermaid") {
          const zipPath = `assets/${asset.id}.mmd`;
          used.add(zipPath);
          assetEntries.push({ key, zipPath, data: asset.prompt });
        } else if (asset.kind === "local-upload" && asset.path) {
          const norm = normalizeRelativeAssetPath(asset.path);
          if (!norm) continue;
          const abs = path.resolve(baseDir, norm);
          if (abs.startsWith(baseDir + path.sep) && (await Bun.file(abs).exists())) {
            const ext = path.extname(abs) || ".png";
            let zipPath = `assets/${asset.id}${ext}`;
            let n = 2;
            while (used.has(zipPath)) {
              zipPath = `assets/${asset.id}_${n}${ext}`;
              n += 1;
            }
            used.add(zipPath);
            assetEntries.push({
              key,
              zipPath,
              data: new Uint8Array(await Bun.file(abs).arrayBuffer()),
            });
          }
        }
      }
    }

    const built = await exportHandoffBundleFromIR({
      ir,
      stepMode,
      assetEntries,
    });
    await Bun.write(outPath, built.zipBytes);
    console.log(
      `Exported handoff bundle -> ${outPath} (${built.includedFiles.length} files, ${built.zipBytes.byteLength} bytes)`,
    );
    return 0;
  }

  const baseCfg = loadConfig();
  const config = {
    ...baseCfg,
    ...(typeof values.workspace === "string" && values.workspace
      ? { workspaceDir: path.resolve(values.workspace) }
      : {}),
  };
  const ctx = new AppContext(config, { startQueue: false });
  await ctx.init();
  try {
    const project = ctx.resolveProject(inputVal);
    if (!project) {
      console.error(`Input file or project not found: ${inputVal}`);
      return 1;
    }
    const res = await exportProjectHandoffBundle(ctx, project, {
      stepMode,
      includeReferencePngs,
    });
    const outPath = explicitOut ?? path.resolve(res.fileRef.name);
    await Bun.write(outPath, res.zipBytes);
    console.log(
      `Exported handoff bundle -> ${outPath} (${res.includedFiles.length} files, ${res.zipBytes.byteLength} bytes)`,
    );
    return 0;
  } finally {
    await ctx.dispose();
  }
}

async function runExportPptx(args: string[]): Promise<number> {
  const { values } = parseArgs({
    args,
    options: {
      input: { type: "string" },
      out: { type: "string" },
      mode: { type: "string" },
      steps: { type: "string" },
      charts: { type: "string" },
      split: { type: "boolean" },
      searchable: { type: "boolean" },
      "no-notes": { type: "boolean" },
      width: { type: "string" },
      workspace: { type: "string" },
    },
    strict: false,
  });

  if (typeof values.input !== "string" || !values.input) {
    console.error("Missing required --input <draft.json|projectId>");
    return 1;
  }

  const mode = values.mode === "snapshot" ? "snapshot" : "native";
  const stepMode: PptxStepMode =
    values.steps === "final" ? "final" : "progressive";
  const chartMode =
    values.charts === "native" || values.charts === "visual"
      ? values.charts
      : "auto";
  const compatSplitSlides = Boolean(values.split);
  const embedSearchableText = Boolean(values.searchable);
  const includeNotes = !values["no-notes"];
  const width =
    typeof values.width === "string" && Number.isFinite(Number(values.width))
      ? Math.max(640, Math.min(1920, Math.floor(Number(values.width))))
      : undefined;

  const inputVal = values.input;
  const resolvedPath = path.resolve(inputVal);
  const explicitOut =
    typeof values.out === "string" && values.out ? path.resolve(values.out) : null;

  const baseCfg = loadConfig();
  const config = {
    ...baseCfg,
    ...(typeof values.workspace === "string" && values.workspace
      ? { workspaceDir: path.resolve(values.workspace) }
      : {}),
  };
  const ctx = new AppContext(config, { startQueue: false });
  await ctx.init();
  try {
    if (await Bun.file(resolvedPath).exists()) {
      const ir = JSON.parse(await Bun.file(resolvedPath).text()) as DraftIR | FinalIR;
      const outPath =
        explicitOut ??
        path.resolve(`${sanitizeOutputProjectName(ir.meta.title)}.pptx`);
      const res = await exportDraftIRToPptx(ctx, {
        ir,
        baseDir: path.dirname(resolvedPath),
        options: {
          mode,
          stepMode,
          chartMode,
          compatSplitSlides,
          embedSearchableText,
          includeNotes,
          width,
        },
      });
      await Bun.write(outPath, res.pptxBytes);
      console.log(
        `Exported PPTX -> ${outPath} (mode=${res.mode}, steps=${res.stepMode}, slides=${res.slideCount}, beats=${res.totalBeats}, bytes=${res.pptxBytes.byteLength})`,
      );
      if (res.warnings.length > 0) {
        console.warn("Warnings:", res.warnings);
      }
      return 0;
    }

    const project = ctx.resolveProject(inputVal);
    if (!project) {
      console.error(`Input file or project not found: ${inputVal}`);
      return 1;
    }

    const res = await exportProjectToPptx(ctx, project, {
      mode,
      stepMode,
      chartMode,
      compatSplitSlides,
      embedSearchableText,
      includeNotes,
      width,
    });
    const outPath = explicitOut ?? path.resolve(res.fileRef.name);
    await Bun.write(outPath, res.pptxBytes);
    console.log(
      `Exported PPTX -> ${outPath} (mode=${res.mode}, steps=${res.stepMode}, slides=${res.slideCount}, beats=${res.totalBeats}, bytes=${res.pptxBytes.byteLength})`,
    );
    if (res.warnings.length > 0) {
      console.warn("Warnings:", res.warnings);
    }
    return 0;
  } finally {
    await ctx.dispose();
  }
}

async function main(): Promise<void> {
  const argv = Bun.argv.slice(2);
  const cmd = argv[0];
  const rest = argv.slice(1);

  if (!cmd || cmd === "--help" || cmd === "-h") {
    printHelp();
    process.exit(0);
  }

  let code = 0;
  switch (cmd) {
    case "generate":
      code = await runGenerate(rest);
      break;
    case "validate":
      code = await runValidate(rest);
      break;
    case "render":
      code = await runRender(rest);
      break;
    case "export-digest":
      code = await runExportDigest(rest);
      break;
    case "export-handoff":
      code = await runExportHandoff(rest);
      break;
    case "export-pptx":
      code = await runExportPptx(rest);
      break;
    case "batch":
      code = await runBatch(rest);
      break;
    case "workspace":
      code = await runWorkspace(rest);
      break;
    case "cache":
      code = await runCache(rest);
      break;
    default:
      console.error(`Unknown command: ${cmd}`);
      printHelp();
      code = 1;
  }
  process.exit(code);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.stack ?? err.message : String(err));
  process.exit(1);
});
