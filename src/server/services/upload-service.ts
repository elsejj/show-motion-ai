import { rm } from "node:fs/promises";
import path from "node:path";
import { UploadRepository, type UploadRow } from "../db/repositories";
import {
  mimeToExt,
  normalizeImageMime,
  probeImageDimensions,
} from "../utils/image-probe";
import { probeMediaInfo } from "./ffmpeg-post";
import type { WorkspaceService } from "./workspace-service";

const ALLOWED_IMAGE_MIMES = new Set(["image/png", "image/jpeg", "image/webp"]);
const ALLOWED_VIDEO_MIMES = new Set([
  "video/mp4",
  "video/webm",
  "video/quicktime",
]);
const MAX_IMAGE_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_VIDEO_UPLOAD_BYTES = 100 * 1024 * 1024; // 100 MB

function inferMimeFromExtension(originalName: string): string | null {
  const ext = path.extname(originalName).toLowerCase();
  switch (ext) {
    case ".png":
      return "image/png";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".webp":
      return "image/webp";
    case ".mp4":
      return "video/mp4";
    case ".webm":
      return "video/webm";
    case ".mov":
      return "video/quicktime";
    default:
      return null;
  }
}

function videoMimeToExt(mime: string): string {
  switch (mime) {
    case "video/webm":
      return "webm";
    case "video/quicktime":
      return "mov";
    case "video/mp4":
    default:
      return "mp4";
  }
}

export class UploadService {
  constructor(
    private readonly workspace: WorkspaceService,
    private readonly uploads: UploadRepository,
  ) {}

  async saveUpload(input: {
    projectId: string;
    slug: string;
    originalName: string;
    mimeType: string;
    bytes: Uint8Array;
  }): Promise<UploadRow> {
    let rawMime = input.mimeType.toLowerCase().trim();
    if (rawMime === "image/jpg") rawMime = "image/jpeg";
    if (!rawMime || rawMime === "application/octet-stream") {
      rawMime = inferMimeFromExtension(input.originalName) ?? rawMime;
    }

    const isImage = ALLOWED_IMAGE_MIMES.has(rawMime);
    const isVideo = ALLOWED_VIDEO_MIMES.has(rawMime);

    if (!isImage && !isVideo) {
      throw new Error(
        `Unsupported upload MIME type "${input.mimeType}". Allowed: PNG, JPEG, WebP, MP4, WebM, MOV`,
      );
    }

    const maxBytes = isVideo ? MAX_VIDEO_UPLOAD_BYTES : MAX_IMAGE_UPLOAD_BYTES;
    const maxLabel = isVideo ? "100MB" : "10MB";
    if (input.bytes.byteLength === 0 || input.bytes.byteLength > maxBytes) {
      throw new Error(
        `Upload size (${input.bytes.byteLength} bytes) must be within 1B..${maxLabel}`,
      );
    }

    const mimeType = isImage ? normalizeImageMime(rawMime) : rawMime;
    const ext = isImage
      ? mimeToExt(normalizeImageMime(rawMime))
      : videoMimeToExt(rawMime);
    const id = `upl_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;

    const hasher = new Bun.CryptoHasher("sha256");
    hasher.update(input.bytes);
    const sha256 = hasher.digest("hex");

    const fileName = `${id}.${ext}`;
    const targetAbs = path.join(
      this.workspace.getProjectSubPaths(input.slug).assetsDir,
      fileName,
    );
    await this.workspace.atomicWriteBytes(targetAbs, input.bytes);

    let width: number | null = null;
    let height: number | null = null;
    let durationSec: number | null = null;

    if (isImage) {
      const dims = probeImageDimensions(input.bytes, normalizeImageMime(rawMime));
      width = dims.width ?? null;
      height = dims.height ?? null;
    } else {
      try {
        const info = await probeMediaInfo(targetAbs);
        if (!info.hasVideo) {
          throw new Error("Uploaded video file contains no video stream");
        }
        width = info.width ?? null;
        height = info.height ?? null;
        durationSec =
          Number.isFinite(info.durationSec) && info.durationSec > 0
            ? Math.round(info.durationSec * 1000) / 1000
            : null;
      } catch (err) {
        await rm(targetAbs, { force: true }).catch(() => undefined);
        throw new Error(
          `Invalid video upload: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    const relPath = this.workspace.toWorkspaceRelativePath(targetAbs);
    const row: UploadRow = {
      id,
      project_id: input.projectId,
      original_name: input.originalName,
      mime_type: mimeType,
      file_path: relPath,
      sha256,
      width,
      height,
      duration_sec: durationSec,
      size_bytes: input.bytes.byteLength,
      created_at: Date.now(),
    };

    this.uploads.insert(row);
    return row;
  }
}
