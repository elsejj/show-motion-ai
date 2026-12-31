import {
  handoffPostSchema,
  pptxPostSchema,
  summaryPatchSchema,
  summaryPostSchema,
  thumbnailPatchSchema,
  thumbnailPostSchema,
} from "../../shared/ir/publish";
import type { AppContext } from "../app-context";
import { exportProjectHandoffBundle } from "../services/handoff-exporter";
import { exportProjectToPptx } from "../services/pptx";
import {
  buildProjectExportManifest,
  generateProjectDigest,
  generateProjectSummary,
  generateThumbnail,
  getProjectSummary,
  getThumbnail,
  patchProjectSummary,
  patchThumbnailConfig,
  PublishValidationError,
  toEncodedMediaPath,
  uploadCustomThumbnail,
} from "../services/publish-service";
import type { TimeoutCapableServer } from "./router";

function getRequestOrigin(req: Request): string {
  try {
    return new URL(req.url).origin;
  } catch {
    return "";
  }
}

async function parseOptionalJsonBody(
  req: Request,
): Promise<{ ok: true; data: unknown } | { ok: false; response: Response }> {
  const raw = await req.text();
  if (!raw.trim()) {
    return { ok: true, data: {} };
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {
        ok: false,
        response: Response.json(
          { error: "Expected JSON object body" },
          { status: 400 },
        ),
      };
    }
    return { ok: true, data: parsed };
  } catch {
    return {
      ok: false,
      response: Response.json({ error: "Invalid JSON body" }, { status: 400 }),
    };
  }
}

function wantsBinaryImage(url: URL): boolean {
  const fmt = (url.searchParams.get("format") ?? "").toLowerCase();
  const raw = (url.searchParams.get("raw") ?? "").toLowerCase();
  return fmt === "png" || fmt === "image" || raw === "true" || raw === "1";
}

function publishErrorResponse(err: unknown): Response {
  if (err instanceof PublishValidationError) {
    return Response.json(
      { error: err.message, ...(err.details ?? {}) },
      { status: 400 },
    );
  }
  throw err;
}

export async function handleExportProject(
  ctx: AppContext,
  idOrSlug: string,
  req: Request,
): Promise<Response> {
  const project = ctx.resolveProject(idOrSlug);
  if (!project) {
    return Response.json({ error: "Project not found" }, { status: 404 });
  }

  const manifest = await buildProjectExportManifest(
    ctx,
    project,
    getRequestOrigin(req),
  );
  return Response.json(manifest);
}

export async function handleGetProjectThumbnail(
  ctx: AppContext,
  idOrSlug: string,
  url: URL,
  req: Request,
): Promise<Response> {
  const project = ctx.resolveProject(idOrSlug);
  if (!project) {
    return Response.json({ error: "Project not found" }, { status: 404 });
  }

  const found = await getThumbnail(ctx, project, getRequestOrigin(req));
  if (!found) {
    return Response.json({ error: "Thumbnail not found" }, { status: 404 });
  }

  if (wantsBinaryImage(url)) {
    const file = Bun.file(found.absImagePath);
    return new Response(file, {
      status: 200,
      headers: {
        "Content-Type": found.record.mimeType,
        "Content-Length": String(file.size),
        "Cache-Control": "no-store",
        "X-Thumbnail-Url": found.payload.thumbnail.url,
      },
    });
  }

  return Response.json(found.payload);
}

export async function handleCreateProjectThumbnail(
  ctx: AppContext,
  idOrSlug: string,
  url: URL,
  req: Request,
  server?: TimeoutCapableServer,
): Promise<Response> {
  const project = ctx.resolveProject(idOrSlug);
  if (!project) {
    return Response.json({ error: "Project not found" }, { status: 404 });
  }

  server?.timeout(req, 120);

  const bodyRes = await parseOptionalJsonBody(req);
  if (!bodyRes.ok) return bodyRes.response;

  const parsed = thumbnailPostSchema.safeParse(bodyRes.data);
  if (!parsed.success) {
    return Response.json(
      {
        error: "Invalid thumbnail configuration",
        issues: parsed.error.issues.map((i) => ({
          fieldPath: i.path.join(".") || "(root)",
          message: i.message,
        })),
      },
      { status: 400 },
    );
  }

  try {
    const res = await generateThumbnail(
      ctx,
      project,
      parsed.data,
      getRequestOrigin(req),
    );
    if (wantsBinaryImage(url)) {
      return new Response(new Uint8Array(res.pngBytes), {
        status: 201,
        headers: {
          "Content-Type": "image/png",
          "Content-Length": String(res.pngBytes.byteLength),
          "Cache-Control": "no-store",
          "X-Thumbnail-Url": toEncodedMediaPath(res.record.imageRelPath),
        },
      });
    }
    return Response.json(res.payload, { status: 201 });
  } catch (err) {
    return publishErrorResponse(err);
  }
}

export async function handlePatchProjectThumbnail(
  ctx: AppContext,
  idOrSlug: string,
  url: URL,
  req: Request,
  server?: TimeoutCapableServer,
): Promise<Response> {
  const project = ctx.resolveProject(idOrSlug);
  if (!project) {
    return Response.json({ error: "Project not found" }, { status: 404 });
  }

  const contentType = (req.headers.get("content-type") ?? "").toLowerCase();
  if (contentType.includes("multipart/form-data")) {
    let formData: FormData;
    try {
      formData = await req.formData();
    } catch {
      return Response.json(
        { error: "Invalid multipart/form-data" },
        { status: 400 },
      );
    }

    const fileField = formData.get("file") ?? formData.get("image");
    if (!(fileField instanceof File)) {
      return Response.json(
        { error: "Missing 'file' (or 'image') field in form data" },
        { status: 400 },
      );
    }

    try {
      const res = await uploadCustomThumbnail(
        ctx,
        project,
        fileField,
        getRequestOrigin(req),
      );
      return Response.json(res.payload);
    } catch (err) {
      return publishErrorResponse(err);
    }
  }

  server?.timeout(req, 120);

  const bodyRes = await parseOptionalJsonBody(req);
  if (!bodyRes.ok) return bodyRes.response;

  const parsed = thumbnailPatchSchema.safeParse(bodyRes.data);
  if (!parsed.success) {
    return Response.json(
      {
        error: "Invalid thumbnail patch payload",
        issues: parsed.error.issues.map((i) => ({
          fieldPath: i.path.join(".") || "(root)",
          message: i.message,
        })),
      },
      { status: 400 },
    );
  }

  try {
    const res = await patchThumbnailConfig(
      ctx,
      project,
      parsed.data,
      getRequestOrigin(req),
    );
    if (wantsBinaryImage(url)) {
      return new Response(new Uint8Array(res.pngBytes), {
        status: 200,
        headers: {
          "Content-Type": "image/png",
          "Content-Length": String(res.pngBytes.byteLength),
          "Cache-Control": "no-store",
          "X-Thumbnail-Url": toEncodedMediaPath(res.record.imageRelPath),
        },
      });
    }
    return Response.json(res.payload);
  } catch (err) {
    return publishErrorResponse(err);
  }
}

export async function handleGetProjectSummary(
  ctx: AppContext,
  idOrSlug: string,
  req: Request,
): Promise<Response> {
  const project = ctx.resolveProject(idOrSlug);
  if (!project) {
    return Response.json({ error: "Project not found" }, { status: 404 });
  }

  const found = await getProjectSummary(ctx, project, getRequestOrigin(req));
  if (!found) {
    return Response.json({ error: "Summary not found" }, { status: 404 });
  }
  return Response.json(found);
}

export async function handleCreateProjectSummary(
  ctx: AppContext,
  idOrSlug: string,
  req: Request,
): Promise<Response> {
  const project = ctx.resolveProject(idOrSlug);
  if (!project) {
    return Response.json({ error: "Project not found" }, { status: 404 });
  }

  const bodyRes = await parseOptionalJsonBody(req);
  if (!bodyRes.ok) return bodyRes.response;

  const parsed = summaryPostSchema.safeParse(bodyRes.data);
  if (!parsed.success) {
    return Response.json(
      {
        error: "Invalid summary generation options",
        issues: parsed.error.issues.map((i) => ({
          fieldPath: i.path.join(".") || "(root)",
          message: i.message,
        })),
      },
      { status: 400 },
    );
  }

  const res = await generateProjectSummary(
    ctx,
    project,
    parsed.data,
    getRequestOrigin(req),
  );
  return Response.json(res, { status: 201 });
}

export async function handlePatchProjectSummary(
  ctx: AppContext,
  idOrSlug: string,
  req: Request,
): Promise<Response> {
  const project = ctx.resolveProject(idOrSlug);
  if (!project) {
    return Response.json({ error: "Project not found" }, { status: 404 });
  }

  const bodyRes = await parseOptionalJsonBody(req);
  if (!bodyRes.ok) return bodyRes.response;

  const parsed = summaryPatchSchema.safeParse(bodyRes.data);
  if (!parsed.success) {
    return Response.json(
      {
        error: "Invalid summary patch payload",
        issues: parsed.error.issues.map((i) => ({
          fieldPath: i.path.join(".") || "(root)",
          message: i.message,
        })),
      },
      { status: 400 },
    );
  }

  try {
    const res = await patchProjectSummary(
      ctx,
      project,
      parsed.data,
      getRequestOrigin(req),
    );
    return Response.json(res);
  } catch (err) {
    return publishErrorResponse(err);
  }
}

export async function handleGetProjectDigest(
  ctx: AppContext,
  idOrSlug: string,
  url: URL,
  req: Request,
): Promise<Response> {
  const project = ctx.resolveProject(idOrSlug);
  if (!project) {
    return Response.json({ error: "Project not found" }, { status: 404 });
  }

  try {
    const res = await generateProjectDigest(ctx, project, getRequestOrigin(req));
    const fmt = (url.searchParams.get("format") ?? "").toLowerCase();
    const raw = (url.searchParams.get("raw") ?? "").toLowerCase();
    if (fmt === "md" || fmt === "markdown" || raw === "true" || raw === "1") {
      return new Response(res.markdown, {
        status: 200,
        headers: {
          "Content-Type": "text/markdown; charset=utf-8",
          "Content-Disposition": `inline; filename="digest.md"; filename*=UTF-8''${encodeURIComponent(res.file.name)}`,
          "Cache-Control": "no-store",
          "X-Digest-Url": res.file.url,
        },
      });
    }
    return Response.json({ digest: res });
  } catch (err) {
    return publishErrorResponse(err);
  }
}

export async function handleExportProjectHandoff(
  ctx: AppContext,
  idOrSlug: string,
  url: URL,
  req: Request,
  server?: TimeoutCapableServer,
): Promise<Response> {
  const project = ctx.resolveProject(idOrSlug);
  if (!project) {
    return Response.json({ error: "Project not found" }, { status: 404 });
  }

  const bodyRes = await parseOptionalJsonBody(req);
  if (!bodyRes.ok) return bodyRes.response;

  const parsed = handoffPostSchema.safeParse(bodyRes.data);
  if (!parsed.success) {
    return Response.json(
      {
        error: "Invalid handoff export options",
        issues: parsed.error.issues.map((i) => ({
          fieldPath: i.path.join(".") || "(root)",
          message: i.message,
        })),
      },
      { status: 400 },
    );
  }

  if (parsed.data.includeReferencePngs) {
    server?.timeout(req, 180);
  }

  try {
    const res = await exportProjectHandoffBundle(ctx, project, {
      includeReferencePngs: parsed.data.includeReferencePngs,
      stepMode: parsed.data.stepMode,
      origin: getRequestOrigin(req),
    });

    const download = (url.searchParams.get("download") ?? "").toLowerCase();
    const fmt = (url.searchParams.get("format") ?? "").toLowerCase();
    if (download === "true" || download === "1" || fmt === "zip") {
      return new Response(new Uint8Array(res.zipBytes), {
        status: 200,
        headers: {
          "Content-Type": "application/zip",
          "Content-Length": String(res.zipBytes.byteLength),
          "Content-Disposition": `attachment; filename="handoff.zip"; filename*=UTF-8''${encodeURIComponent(res.fileRef.name)}`,
          "Cache-Control": "no-store",
          "X-Handoff-Url": res.fileRef.url,
        },
      });
    }

    return Response.json(
      {
        handoff: {
          file: res.fileRef,
          includedFiles: res.includedFiles,
          slideCount: res.slideCount,
        },
      },
      { status: 201 },
    );
  } catch (err) {
    return publishErrorResponse(err);
  }
}

export async function handleExportProjectPptx(
  ctx: AppContext,
  idOrSlug: string,
  url: URL,
  req: Request,
  server?: TimeoutCapableServer,
): Promise<Response> {
  const project = ctx.resolveProject(idOrSlug);
  if (!project) {
    return Response.json({ error: "Project not found" }, { status: 404 });
  }

  const bodyRes = await parseOptionalJsonBody(req);
  if (!bodyRes.ok) return bodyRes.response;

  const parsed = pptxPostSchema.safeParse(bodyRes.data);
  if (!parsed.success) {
    return Response.json(
      {
        error: "Invalid PPTX export options",
        issues: parsed.error.issues.map((i) => ({
          fieldPath: i.path.join(".") || "(root)",
          message: i.message,
        })),
      },
      { status: 400 },
    );
  }

  server?.timeout(req, 300);

  try {
    const res = await exportProjectToPptx(
      ctx,
      project,
      parsed.data,
      getRequestOrigin(req),
    );

    const download = (url.searchParams.get("download") ?? "").toLowerCase();
    const fmt = (url.searchParams.get("format") ?? "").toLowerCase();
    if (download === "true" || download === "1" || fmt === "pptx") {
      return new Response(new Uint8Array(res.pptxBytes), {
        status: 200,
        headers: {
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.presentationml.presentation",
          "Content-Length": String(res.pptxBytes.byteLength),
          "Content-Disposition": `attachment; filename="deck.pptx"; filename*=UTF-8''${encodeURIComponent(res.fileRef.name)}`,
          "Cache-Control": "no-store",
          "X-Pptx-Url": res.fileRef.url,
          "X-Pptx-Slide-Count": String(res.slideCount),
          "X-Pptx-Total-Beats": String(res.totalBeats),
        },
      });
    }

    return Response.json(
      {
        pptx: {
          file: res.fileRef,
          mode: res.mode,
          stepMode: res.stepMode,
          slideCount: res.slideCount,
          totalBeats: res.totalBeats,
        },
      },
      { status: 201 },
    );
  } catch (err) {
    return publishErrorResponse(err);
  }
}
