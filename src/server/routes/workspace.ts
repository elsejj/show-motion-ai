import path from "node:path";
import pkg from "../../../package.json";
import { brandKitSchema, themeIdSchema } from "../../shared/ir/schemas";
import type { BrandKitPreset } from "../../shared/ir/types";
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

export async function handleListBrandKits(ctx: AppContext): Promise<Response> {
  const brandKits = await ctx.workspace.listBrandKits();
  return Response.json({ brandKits });
}

export async function handlePutBrandKit(
  ctx: AppContext,
  id: string,
  req: Request,
): Promise<Response> {
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) {
    return Response.json(
      { error: "Invalid brand kit ID (allowed: 1..64 chars of [a-zA-Z0-9_-])" },
      { status: 400 },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return Response.json({ error: "Request body must be a JSON object" }, { status: 400 });
  }

  const record = body as Record<string, unknown>;
  const rawName = typeof record.name === "string" ? record.name.trim() : "";
  const rawTheme = record.theme;
  const rawBrandKit = record.brandKit;

  if (!rawName || rawName.length > 60) {
    return Response.json(
      { error: "Brand kit name must be 1..60 characters" },
      { status: 400 },
    );
  }

  let theme: BrandKitPreset["theme"] | undefined;
  if (rawTheme !== undefined) {
    const parsedTheme = themeIdSchema.safeParse(rawTheme);
    if (!parsedTheme.success) {
      return Response.json(
        { error: "Invalid theme in brand kit preset" },
        { status: 400 },
      );
    }
    theme = parsedTheme.data;
  }

  const parsedBrandKit = brandKitSchema.safeParse(rawBrandKit ?? {});
  if (!parsedBrandKit.success) {
    return Response.json(
      {
        error: `Invalid brandKit config: ${parsedBrandKit.error.issues.map((i) => i.message).join("; ")}`,
      },
      { status: 400 },
    );
  }

  const existing = await ctx.workspace.getBrandKit(id);
  const now = Date.now();
  const preset: BrandKitPreset = {
    id,
    name: rawName,
    ...(theme ? { theme } : {}),
    brandKit: {
      ...parsedBrandKit.data,
      name: parsedBrandKit.data.name ?? rawName,
    },
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };

  const saved = await ctx.workspace.saveBrandKit(preset);
  return Response.json({ brandKit: saved });
}

export async function handleDeleteBrandKit(
  ctx: AppContext,
  id: string,
): Promise<Response> {
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) {
    return Response.json({ error: "Invalid brand kit ID" }, { status: 400 });
  }

  const deleted = await ctx.workspace.deleteBrandKit(id);
  if (!deleted) {
    return Response.json({ error: "Brand kit not found" }, { status: 404 });
  }
  return new Response(null, { status: 204 });
}
