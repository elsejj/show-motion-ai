import { readdir } from "node:fs/promises";
import path from "node:path";
import type { AppContext } from "../app-context";
import { probeMediaInfo } from "../services/ffmpeg-post";
import { resolvePackagePath } from "../utils/package-root";

export async function handleListProjectUploads(
  ctx: AppContext,
  idOrSlug: string,
): Promise<Response> {
  const project = ctx.resolveProject(idOrSlug);
  if (!project) {
    return Response.json({ error: "Project not found" }, { status: 404 });
  }

  const uploads = ctx.uploadRepo.listByProject(project.id).map((u) => ({
    uploadId: u.id,
    originalName: u.original_name,
    mimeType: u.mime_type,
    width: u.width,
    height: u.height,
    durationSec: u.duration_sec ?? null,
    sizeBytes: u.size_bytes,
    url: ctx.storage.getPublicOrProxyUrl(u.file_path),
    createdAt: u.created_at,
  }));

  return Response.json({ uploads });
}

export async function handleUploadAsset(
  ctx: AppContext,
  idOrSlug: string,
  req: Request,
): Promise<Response> {
  const project = ctx.resolveProject(idOrSlug);
  if (!project) {
    return Response.json({ error: "Project not found" }, { status: 404 });
  }

  const contentType = req.headers.get("content-type") ?? "";
  if (!contentType.includes("multipart/form-data")) {
    return Response.json(
      { error: "Expected multipart/form-data" },
      { status: 400 },
    );
  }

  const formData = await req.formData();
  const file = formData.get("file");
  if (!(file instanceof File)) {
    return Response.json(
      { error: "Missing 'file' field in form data" },
      { status: 400 },
    );
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  try {
    const row = await ctx.uploadService.saveUpload({
      projectId: project.id,
      slug: project.slug,
      originalName: file.name || "upload.png",
      mimeType: file.type,
      bytes,
    });

    return Response.json(
      {
        uploadId: row.id,
        url: ctx.storage.getPublicOrProxyUrl(row.file_path),
        mediaType: row.mime_type.startsWith("video/") ? "video" : "image",
        width: row.width,
        height: row.height,
        durationSec: row.duration_sec ?? null,
        mimeType: row.mime_type,
        sizeBytes: row.size_bytes,
      },
      { status: 201 },
    );
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : "Upload failed" },
      { status: 400 },
    );
  }
}

export async function handleListBgm(
  assetsBgmDir = resolvePackagePath("assets", "bgm"),
): Promise<Response> {
  try {
    const entries = await readdir(assetsBgmDir, { withFileTypes: true });
    const items: Array<{ id: string; name: string; durationSec: number }> = [];

    for (const entry of entries) {
      if (!entry.isFile()) continue;
      if (!/\.(mp3|wav|m4a|ogg)$/i.test(entry.name)) continue;
      const abs = path.join(assetsBgmDir, entry.name);
      let durationSec = 0;
      try {
        const info = await probeMediaInfo(abs);
        durationSec = Math.round(info.durationSec * 10) / 10;
      } catch {}
      items.push({
        id: entry.name,
        name: entry.name.replace(/\.[^.]+$/, ""),
        durationSec,
      });
    }

    items.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    return Response.json(items);
  } catch {
    return Response.json([]);
  }
}
