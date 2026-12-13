import path from "node:path";
import pkg from "../../../package.json";
import type { AppContext } from "../app-context";
import { checkFfmpegAvailable } from "../services/ffmpeg-post";

export async function handleHealth(ctx: AppContext): Promise<Response> {
  const ffmpeg = await checkFfmpegAvailable();
  return Response.json({
    ok: true,
    name: `show-motion, v${pkg.version}`,
    ffmpeg: ffmpeg.available,
    ffmpegVersion: ffmpeg.version ?? null,
    workspaceDir: ctx.workspace.workspaceDir,
    providers: {
      llm: ctx.llmProvider.name,
      tts: ctx.ttsProvider.name,
      aligner: ctx.aligner?.name ?? "none",
      image: ctx.imageProvider.name,
    },
  });
}

export async function handleGetWorkspace(ctx: AppContext): Promise<Response> {
  const projects = ctx.projectRepo.listAll();
  const cacheSizeBytes = await ctx.getCacheSizeBytes();
  return Response.json({
    workspaceDir: ctx.workspace.workspaceDir,
    projectCount: projects.length,
    cacheSizeBytes,
  });
}

export async function handlePutWorkspace(
  ctx: AppContext,
  req: Request,
): Promise<Response> {
  const body = (await req.json().catch(() => ({}))) as {
    workspaceDir?: string;
  };
  const nextDir = body.workspaceDir?.trim();
  if (!nextDir) {
    return Response.json(
      { error: "workspaceDir is required" },
      { status: 400 },
    );
  }

  await ctx.switchWorkspace(path.resolve(nextDir));
  return handleGetWorkspace(ctx);
}

export async function handleReindexWorkspace(ctx: AppContext): Promise<Response> {
  const result = await ctx.projectRepo.reindexWorkspace(ctx.workspace);
  return Response.json({
    indexedCount: result.indexed,
    removedCount: result.removed,
    externallyModified: result.externallyModified,
  });
}
