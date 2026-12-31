import type { LocalPreviewResolutionMap } from "../../shared/hydration/mock-hydrator";
import type {
  ExportFileRef,
  PptxExportMode,
  PptxPostOptions,
} from "../../shared/ir/publish";
import type {
  BrandKitConfig,
  BrandKitPreset,
  DraftIR,
  DraftScene,
  FinalIR,
  FinalScene,
  MediaType,
  ProjectMeta,
  SceneType,
  ThemeId,
} from "../../shared/ir/types";
import type { ValidationIssue } from "../../shared/validator/rules";

export type ProjectStatus =
  | "draft"
  | "generating"
  | "validation_failed"
  | "ready_for_review"
  | "hydrating"
  | "hydrated"
  | "rendering"
  | "completed"
  | "failed";

export interface ProjectRecord {
  id: string;
  slug: string;
  dir_path: string;
  title: string;
  status: ProjectStatus;
  draft_mtime_ms: number | null;
  validation_issues_json: string | null;
  output_video_path: string | null;
  output_srt_path: string | null;
  render_version?: number;
  error_message: string | null;
  created_at: number;
  updated_at: number;
}

export interface JobRecord {
  id: string;
  project_id: string;
  batch_id: string | null;
  pool: "io" | "render";
  type: "generate" | "hydrate_all" | "hydrate_scene" | "render";
  payload_json: string;
  status: "queued" | "running" | "succeeded" | "failed" | "cancelled";
  progress: number;
  stage_message: string | null;
  attempts: number;
  max_attempts: number;
  error_message: string | null;
  created_at: number;
  updated_at: number;
}

export interface WorkspaceInfo {
  workspaceDir: string;
  projectCount: number;
  cacheSizeBytes: number;
}

export interface BgmTrackItem {
  id: string;
  name: string;
  durationSec: number;
}

export interface ProjectDetailResponse {
  project: ProjectRecord;
  sourceMarkdown: string;
  draftIR: DraftIR | null;
  hydratedScenes: Record<string, FinalScene>;
  finalIR: FinalIR | null;
  localPreviewMap?: LocalPreviewResolutionMap;
  jobs: JobRecord[];
  validationIssues: ValidationIssue[];
}

export interface ProjectFileItem {
  path: string;
  size: number;
  mtimeMs: number;
  sha256: string;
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

export interface BatchDetailItem {
  seq: number;
  project: ProjectRecord | null;
  latestJob: JobRecord | null;
}

export interface BatchDetail {
  batch: {
    id: string;
    name: string;
    total_count: number;
    auto_render: number;
    created_at: number;
  };
  progress: number;
  completedCount: number;
  failedCount: number;
  items: BatchDetailItem[];
}

export function toMediaUrl(relPath: string | null | undefined): string | null {
  if (!relPath) return null;
  return `/api/media/${relPath.split("/").map(encodeURIComponent).join("/")}`;
}

export function getOutputFilename(
  relPath: string | null | undefined,
  fallback: string,
): string {
  if (!relPath) return fallback;
  const name = relPath.split(/[/\\]/).pop()?.trim();
  return name || fallback;
}

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const errPayload = (await res.json().catch(() => null)) as
      | { error?: string }
      | null;
    throw new Error(errPayload?.error || `HTTP ${res.status}`);
  }
  if (res.status === 204) {
    return undefined as T;
  }
  return (await res.json()) as T;
}

export const api = {
  getHealth: () =>
    apiJson<{
      ok: boolean;
      name: string;
      ffmpeg: boolean;
      ffmpegVersion: string | null;
      workspaceDir: string;
      providers: Record<string, string>;
    }>("/api/health"),

  getWorkspace: () => apiJson<WorkspaceInfo>("/api/workspace"),

  switchWorkspace: (workspaceDir: string) =>
    apiJson<WorkspaceInfo>("/api/workspace", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ workspaceDir }),
    }),

  reindexWorkspace: () =>
    apiJson<{
      indexedCount: number;
      removedCount: number;
      externallyModified: string[];
    }>("/api/workspace/reindex", { method: "POST" }),

  listBgm: () => apiJson<BgmTrackItem[]>("/api/bgm"),

  listBrandKits: () =>
    apiJson<{ brandKits: BrandKitPreset[] }>("/api/brand-kits"),

  saveBrandKit: (
    id: string,
    body: { name: string; theme?: ThemeId; brandKit: BrandKitConfig },
  ) =>
    apiJson<{ brandKit: BrandKitPreset }>(
      `/api/brand-kits/${encodeURIComponent(id)}`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
    ),

  deleteBrandKit: (id: string) =>
    apiJson<void>(`/api/brand-kits/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  listProjects: () =>
    apiJson<{ projects: ProjectRecord[]; total: number }>("/api/projects?limit=100"),

  createProject: (body: {
    title: string;
    slug?: string;
    sourceInput?: string;
    meta?: Partial<ProjectMeta>;
    brandKitId?: string;
    draftIR?: DraftIR;
  }) =>
    apiJson<{
      project: ProjectRecord;
      draftIR: DraftIR | null;
      validation: { valid: boolean; issues: ValidationIssue[] };
      assets?: string[];
    }>("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),

  createProjectZip: (input: {
    file: File;
    title?: string;
    slug?: string;
    sourceInput?: string;
  }) => {
    const form = new FormData();
    form.append("file", input.file);
    if (input.title?.trim()) form.append("title", input.title.trim());
    if (input.slug?.trim()) form.append("slug", input.slug.trim());
    if (input.sourceInput?.trim()) form.append("sourceInput", input.sourceInput);
    return apiJson<{
      project: ProjectRecord;
      draftIR: DraftIR | null;
      validation: { valid: boolean; issues: ValidationIssue[] };
      assets?: string[];
    }>("/api/projects", {
      method: "POST",
      body: form,
    });
  },

  getProject: (id: string) => apiJson<ProjectDetailResponse>(`/api/projects/${encodeURIComponent(id)}`),

  getProjectFiles: (id: string) =>
    apiJson<ProjectFileItem[]>(`/api/projects/${encodeURIComponent(id)}/files`),

  patchDraft: (id: string, draftIR: DraftIR) =>
    apiJson<{
      draftIR: DraftIR;
      valid: boolean;
      issues: ValidationIssue[];
      sceneHashes: Record<string, string>;
      status: ProjectStatus;
      localPreviewMap?: LocalPreviewResolutionMap;
    }>(`/api/projects/${encodeURIComponent(id)}/draft`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ draftIR }),
    }),

  deleteProject: (id: string) =>
    apiJson<void>(`/api/projects/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  generateProject: (
    id: string,
    body: {
      outline?: string;
      meta?: Partial<ProjectMeta>;
      materials?: GenerateTextMaterial[];
      uploadedAssets?: GenerateUploadedAsset[];
      autoHydrate?: boolean;
      autoRender?: boolean;
    },
  ) =>
    apiJson<{ jobId: string }>(`/api/projects/${encodeURIComponent(id)}/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),

  rewriteScene: (
    projectId: string,
    sceneId: string,
    body: { instruction: string; targetType?: SceneType },
  ) =>
    apiJson<{
      scene: DraftScene;
      valid: boolean;
      issues: ValidationIssue[];
      healAttempts: number;
    }>(
      `/api/projects/${encodeURIComponent(projectId)}/scenes/${encodeURIComponent(sceneId)}/rewrite`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
    ),

  hydrateSceneSync: (projectId: string, sceneId: string, force = false) =>
    apiJson<{
      scene: FinalScene;
      hydratedScenes: Record<string, FinalScene>;
    }>(
      `/api/projects/${encodeURIComponent(projectId)}/scenes/${encodeURIComponent(sceneId)}/hydrate?sync=true`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ force, sync: true }),
      },
    ),

  hydrateAll: (
    projectId: string,
    body: {
      forceRefresh?: boolean;
      onlyFailed?: boolean;
      sceneIds?: string[];
      autoRender?: boolean;
    } = {},
  ) =>
    apiJson<{ jobId: string }>(
      `/api/projects/${encodeURIComponent(projectId)}/hydrate`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
    ),

  deriveProject: (
    projectId: string,
    body: {
      mode: "portrait" | "teaser";
      title?: string;
      targetDurationSec?: number;
      sceneIds?: string[];
      portrait?: boolean;
      useLLM?: boolean;
    },
  ) =>
    apiJson<{
      project: ProjectRecord;
      draftIR: DraftIR;
      validation: { valid: boolean; issues: ValidationIssue[] };
    }>(`/api/projects/${encodeURIComponent(projectId)}/derive`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),

  semanticCheckProject: (projectId: string, useLLM = true) =>
    apiJson<{
      valid: boolean;
      structuralIssuesCount: number;
      warnings: Array<{ code: string; sceneId?: string; message: string }>;
      semanticIssues: Array<{
        sceneId: string;
        sceneIndex: number;
        severity: "warning" | "error";
        category: string;
        message: string;
        suggestion: string;
        source: "deterministic" | "llm";
      }>;
      usedLLM: boolean;
    }>(`/api/projects/${encodeURIComponent(projectId)}/semantic-check`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ useLLM }),
    }),

  renderProject: (projectId: string) =>
    apiJson<{ jobId: string }>(
      `/api/projects/${encodeURIComponent(projectId)}/render`,
      { method: "POST" },
    ),

  retryProject: (projectId: string) =>
    apiJson<{ jobId: string; jobType: JobRecord["type"]; pool: JobRecord["pool"] }>(
      `/api/projects/${encodeURIComponent(projectId)}/retry`,
      { method: "POST" },
    ),

  uploadAsset: async (projectId: string, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return apiJson<{
      uploadId: string;
      url: string;
      mediaType: MediaType;
      width: number | null;
      height: number | null;
      durationSec: number | null;
      mimeType: string;
      sizeBytes: number;
    }>(`/api/projects/${encodeURIComponent(projectId)}/uploads`, {
      method: "POST",
      body: form,
    });
  },

  listBatches: () => apiJson<{ batches: BatchDetail[] }>("/api/batches"),

  createBatch: (body: {
    name: string;
    autoRender: boolean;
    items: Array<{
      title: string;
      sourceInput: string;
      meta?: Partial<ProjectMeta>;
    }>;
  }) =>
    apiJson<{ batchId: string; projectIds: string[]; jobIds: string[] }>(
      "/api/batches",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
    ),

  exportProjectPptx: (projectId: string, body: PptxPostOptions = {}) =>
    apiJson<{
      pptx: {
        file: ExportFileRef;
        mode: PptxExportMode;
        stepMode: "final" | "progressive";
        slideCount: number;
        totalBeats: number;
      };
    }>(`/api/projects/${encodeURIComponent(projectId)}/export/pptx`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),

  getProjectDigest: (projectId: string) =>
    apiJson<{
      digest: {
        markdown: string;
        charCount: number;
        sceneCount: number;
        file: ExportFileRef;
      };
    }>(`/api/projects/${encodeURIComponent(projectId)}/digest`),

  exportProjectHandoff: (
    projectId: string,
    body: {
      includeReferencePngs?: boolean;
      stepMode?: "final" | "progressive";
    } = {},
  ) =>
    apiJson<{
      handoff: {
        file: ExportFileRef;
        includedFiles: string[];
        slideCount: number;
      };
    }>(`/api/projects/${encodeURIComponent(projectId)}/export/handoff`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
};
