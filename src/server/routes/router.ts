import type { AppContext } from "../app-context";
import { logger } from "../utils/logger";
import {
  handleCancelJob,
  handleCreateBatch,
  handleGetBatch,
  handleGetJob,
  handleListBatches,
} from "./batches";
import { handleSseEvents } from "./events";
import {
  handleGenerateProject,
  handleHydrateProject,
  handleHydrateScene,
  handleRenderProject,
  handleRetryProject,
  handleRewriteScene,
} from "./pipeline";
import {
  handlePreviewDraft,
  handlePreviewProjectDeck,
  handlePreviewProjectScene,
} from "./preview";
import {
  handleCreateProject,
  handleCreateProjectScene,
  handleDeleteProject,
  handleDeleteProjectScene,
  handleDeriveProject,
  handleEstimateProject,
  handleGetProject,
  handleGetProjectAssets,
  handleGetProjectFiles,
  handleGetProjectScene,
  handleListProjects,
  handlePatchProjectDraft,
  handlePatchProjectMeta,
  handlePatchProjectScene,
  handleSemanticCheckProject,
  handleSemanticValidateDraft,
  handleValidateDraftIR,
} from "./projects";
import {
  handleCreateProjectSummary,
  handleCreateProjectThumbnail,
  handleExportProject,
  handleExportProjectHandoff,
  handleExportProjectPptx,
  handleGetProjectDigest,
  handleGetProjectSummary,
  handleGetProjectThumbnail,
  handlePatchProjectSummary,
  handlePatchProjectThumbnail,
} from "./publish";
import { serveSafeMediaRequest } from "./static-media";
import {
  handleListBgm,
  handleListProjectUploads,
  handleUploadAsset,
} from "./uploads";
import {
  handleDeleteBrandKit,
  handleGetWorkspace,
  handleHealth,
  handleListBrandKits,
  handlePutBrandKit,
  handlePutWorkspace,
  handleReindexWorkspace,
} from "./workspace";

function isAuthorized(ctx: AppContext, req: Request): boolean {
  const token = ctx.config.apiAuthToken;
  if (!token) return true;
  const auth = req.headers.get("authorization") ?? "";
  return auth === `Bearer ${token}`;
}

export type TimeoutCapableServer = {
  timeout(req: Request, seconds: number): void;
};

export async function handleApiRequest(
  ctx: AppContext,
  req: Request,
  server?: TimeoutCapableServer,
): Promise<Response> {
  const url = new URL(req.url);
  const pathname = url.pathname;
  const method = req.method.toUpperCase();

  try {
    if (method === "GET" && pathname === "/api/health") {
      return await handleHealth(ctx);
    }

    if (!isAuthorized(ctx, req)) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    // Media proxy (supports Range requests + traversal protection)
    if (method === "GET" && pathname.startsWith("/api/media/")) {
      const relPath = pathname.slice("/api/media/".length);
      return await serveSafeMediaRequest(ctx.workspace, relPath, req);
    }

    // Workspace
    if (method === "GET" && pathname === "/api/workspace") {
      return await handleGetWorkspace(ctx);
    }
    if (method === "PUT" && pathname === "/api/workspace") {
      return await handlePutWorkspace(ctx, req);
    }
    if (method === "POST" && pathname === "/api/workspace/reindex") {
      return await handleReindexWorkspace(ctx);
    }

    // Workspace Brand Kits
    if (method === "GET" && pathname === "/api/brand-kits") {
      return await handleListBrandKits(ctx);
    }
    let match = /^\/api\/brand-kits\/([^/]+)$/.exec(pathname);
    if (match) {
      const brandKitId = decodeURIComponent(match[1]!);
      if (method === "PUT") {
        return await handlePutBrandKit(ctx, brandKitId, req);
      }
      if (method === "DELETE") {
        return await handleDeleteBrandKit(ctx, brandKitId);
      }
    }

    // BGM & Events
    if (method === "GET" && pathname === "/api/bgm") {
      return await handleListBgm();
    }
    if (method === "GET" && pathname === "/api/events") {
      return handleSseEvents(ctx, url, req, server);
    }

    // Batches & Jobs
    if (method === "GET" && pathname === "/api/batches") {
      return await handleListBatches(ctx);
    }
    if (method === "POST" && pathname === "/api/batches") {
      return await handleCreateBatch(ctx, req);
    }

    match = /^\/api\/batches\/([^/]+)$/.exec(pathname);
    if (match && method === "GET") {
      return await handleGetBatch(ctx, decodeURIComponent(match[1]!));
    }

    match = /^\/api\/jobs\/([^/]+)$/.exec(pathname);
    if (match && method === "GET") {
      return await handleGetJob(ctx, decodeURIComponent(match[1]!));
    }

    match = /^\/api\/jobs\/([^/]+)\/cancel$/.exec(pathname);
    if (match && method === "POST") {
      return await handleCancelJob(ctx, decodeURIComponent(match[1]!));
    }

    // Schema validation & stateless still preview
    if (method === "POST" && pathname === "/api/validate") {
      return await handleValidateDraftIR(req);
    }
    if (method === "POST" && pathname === "/api/validate/semantic") {
      return await handleSemanticValidateDraft(ctx, req);
    }
    if (method === "POST" && pathname === "/api/preview") {
      return await handlePreviewDraft(ctx, url, req, server);
    }

    // Projects collection
    if (method === "GET" && pathname === "/api/projects") {
      return await handleListProjects(ctx, url);
    }
    if (method === "POST" && pathname === "/api/projects") {
      return await handleCreateProject(ctx, req);
    }

    // Project sub-routes
    match = /^\/api\/projects\/([^/]+)\/files$/.exec(pathname);
    if (match && method === "GET") {
      return await handleGetProjectFiles(ctx, decodeURIComponent(match[1]!));
    }

    match = /^\/api\/projects\/([^/]+)\/draft$/.exec(pathname);
    if (match && method === "PATCH") {
      return await handlePatchProjectDraft(
        ctx,
        decodeURIComponent(match[1]!),
        req,
      );
    }

    match = /^\/api\/projects\/([^/]+)\/preview$/.exec(pathname);
    if (match && (method === "GET" || method === "POST")) {
      return await handlePreviewProjectDeck(
        ctx,
        decodeURIComponent(match[1]!),
        url,
        req,
        server,
      );
    }

    match = /^\/api\/projects\/([^/]+)\/meta$/.exec(pathname);
    if (match && method === "PATCH") {
      return await handlePatchProjectMeta(
        ctx,
        decodeURIComponent(match[1]!),
        req,
      );
    }

    match = /^\/api\/projects\/([^/]+)\/assets$/.exec(pathname);
    if (match && method === "GET") {
      return await handleGetProjectAssets(ctx, decodeURIComponent(match[1]!));
    }

    match = /^\/api\/projects\/([^/]+)\/estimate$/.exec(pathname);
    if (match && method === "GET") {
      return await handleEstimateProject(ctx, decodeURIComponent(match[1]!));
    }

    match = /^\/api\/projects\/([^/]+)\/semantic-check$/.exec(pathname);
    if (match && method === "POST") {
      return await handleSemanticCheckProject(
        ctx,
        decodeURIComponent(match[1]!),
        req,
      );
    }

    match = /^\/api\/projects\/([^/]+)\/derive$/.exec(pathname);
    if (match && method === "POST") {
      return await handleDeriveProject(
        ctx,
        decodeURIComponent(match[1]!),
        req,
      );
    }

    match = /^\/api\/projects\/([^/]+)\/export\/pptx$/.exec(pathname);
    if (match && method === "POST") {
      return await handleExportProjectPptx(
        ctx,
        decodeURIComponent(match[1]!),
        url,
        req,
        server,
      );
    }

    match = /^\/api\/projects\/([^/]+)\/export\/handoff$/.exec(pathname);
    if (match && method === "POST") {
      return await handleExportProjectHandoff(
        ctx,
        decodeURIComponent(match[1]!),
        url,
        req,
        server,
      );
    }

    match = /^\/api\/projects\/([^/]+)\/digest$/.exec(pathname);
    if (match && method === "GET") {
      return await handleGetProjectDigest(
        ctx,
        decodeURIComponent(match[1]!),
        url,
        req,
      );
    }

    match = /^\/api\/projects\/([^/]+)\/export$/.exec(pathname);
    if (match && method === "GET") {
      return await handleExportProject(
        ctx,
        decodeURIComponent(match[1]!),
        req,
      );
    }

    match = /^\/api\/projects\/([^/]+)\/thumbnail$/.exec(pathname);
    if (match) {
      const idOrSlug = decodeURIComponent(match[1]!);
      if (method === "GET") {
        return await handleGetProjectThumbnail(ctx, idOrSlug, url, req);
      }
      if (method === "POST") {
        return await handleCreateProjectThumbnail(
          ctx,
          idOrSlug,
          url,
          req,
          server,
        );
      }
      if (method === "PATCH") {
        return await handlePatchProjectThumbnail(
          ctx,
          idOrSlug,
          url,
          req,
          server,
        );
      }
    }

    match = /^\/api\/projects\/([^/]+)\/summary$/.exec(pathname);
    if (match) {
      const idOrSlug = decodeURIComponent(match[1]!);
      if (method === "GET") {
        return await handleGetProjectSummary(ctx, idOrSlug, req);
      }
      if (method === "POST") {
        return await handleCreateProjectSummary(ctx, idOrSlug, req);
      }
      if (method === "PATCH") {
        return await handlePatchProjectSummary(ctx, idOrSlug, req);
      }
    }

    match = /^\/api\/projects\/([^/]+)\/generate$/.exec(pathname);
    if (match && method === "POST") {
      return await handleGenerateProject(
        ctx,
        decodeURIComponent(match[1]!),
        req,
      );
    }

    match = /^\/api\/projects\/([^/]+)\/hydrate$/.exec(pathname);
    if (match && method === "POST") {
      return await handleHydrateProject(
        ctx,
        decodeURIComponent(match[1]!),
        req,
      );
    }

    match = /^\/api\/projects\/([^/]+)\/render$/.exec(pathname);
    if (match && method === "POST") {
      return await handleRenderProject(ctx, decodeURIComponent(match[1]!), req);
    }

    match = /^\/api\/projects\/([^/]+)\/retry$/.exec(pathname);
    if (match && method === "POST") {
      return await handleRetryProject(ctx, decodeURIComponent(match[1]!));
    }

    match = /^\/api\/projects\/([^/]+)\/uploads$/.exec(pathname);
    if (match) {
      const idOrSlug = decodeURIComponent(match[1]!);
      if (method === "GET") return await handleListProjectUploads(ctx, idOrSlug);
      if (method === "POST") return await handleUploadAsset(ctx, idOrSlug, req);
    }

    match = /^\/api\/projects\/([^/]+)\/scenes$/.exec(pathname);
    if (match && method === "POST") {
      return await handleCreateProjectScene(
        ctx,
        decodeURIComponent(match[1]!),
        req,
      );
    }

    match = /^\/api\/projects\/([^/]+)\/scenes\/([^/]+)\/preview$/.exec(
      pathname,
    );
    if (match && (method === "GET" || method === "POST")) {
      return await handlePreviewProjectScene(
        ctx,
        decodeURIComponent(match[1]!),
        decodeURIComponent(match[2]!),
        url,
        req,
        server,
      );
    }

    match = /^\/api\/projects\/([^/]+)\/scenes\/([^/]+)\/rewrite$/.exec(
      pathname,
    );
    if (match && method === "POST") {
      return await handleRewriteScene(
        ctx,
        decodeURIComponent(match[1]!),
        decodeURIComponent(match[2]!),
        req,
      );
    }

    match = /^\/api\/projects\/([^/]+)\/scenes\/([^/]+)\/hydrate$/.exec(
      pathname,
    );
    if (match && method === "POST") {
      return await handleHydrateScene(
        ctx,
        decodeURIComponent(match[1]!),
        decodeURIComponent(match[2]!),
        url,
        req,
      );
    }

    match = /^\/api\/projects\/([^/]+)\/scenes\/([^/]+)$/.exec(pathname);
    if (match) {
      const idOrSlug = decodeURIComponent(match[1]!);
      const sceneId = decodeURIComponent(match[2]!);
      if (method === "GET") return await handleGetProjectScene(ctx, idOrSlug, sceneId);
      if (method === "PATCH") return await handlePatchProjectScene(ctx, idOrSlug, sceneId, req);
      if (method === "DELETE") return await handleDeleteProjectScene(ctx, idOrSlug, sceneId);
    }

    match = /^\/api\/projects\/([^/]+)$/.exec(pathname);
    if (match) {
      const idOrSlug = decodeURIComponent(match[1]!);
      if (method === "GET") return await handleGetProject(ctx, idOrSlug);
      if (method === "DELETE") return await handleDeleteProject(ctx, idOrSlug);
    }

    return Response.json({ error: "API route not found" }, { status: 404 });
  } catch (err) {
    logger.error("Unhandled API error", {
      stage: "http-api",
      method,
      pathname,
      error: err instanceof Error ? err.message : String(err),
    });
    return Response.json(
      { error: err instanceof Error ? err.message : "Internal server error" },
      { status: 500 },
    );
  }
}
