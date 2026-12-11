import path from "node:path";
import { UploadRepository, type UploadRow } from "../db/repositories";
import {
  mimeToExt,
  normalizeImageMime,
  probeImageDimensions,
} from "../utils/image-probe";
import type { WorkspaceService } from "./workspace-service";

const ALLOWED_MIMES = new Set(["image/png", "image/jpeg", "image/webp"]);
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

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
    const rawMime = input.mimeType.toLowerCase().trim();
    if (!ALLOWED_MIMES.has(rawMime === "image/jpg" ? "image/jpeg" : rawMime)) {
      throw new Error(
        `Unsupported upload MIME type "${input.mimeType}". Allowed: PNG, JPEG, WebP`,
      );
    }

    if (input.bytes.byteLength === 0 || input.bytes.byteLength > MAX_UPLOAD_BYTES) {
      throw new Error(
        `Upload size (${input.bytes.byteLength} bytes) must be within 1B..10MB`,
      );
    }

    const mimeType = normalizeImageMime(rawMime);
    const ext = mimeToExt(mimeType);
    const id = `upl_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    const dims = probeImageDimensions(input.bytes, mimeType);

    const hasher = new Bun.CryptoHasher("sha256");
    hasher.update(input.bytes);
    const sha256 = hasher.digest("hex");

    const fileName = `${id}.${ext}`;
    const targetAbs = path.join(
      this.workspace.getProjectSubPaths(input.slug).assetsDir,
      fileName,
    );
    await this.workspace.atomicWriteBytes(targetAbs, input.bytes);

    const relPath = this.workspace.toWorkspaceRelativePath(targetAbs);
    const row: UploadRow = {
      id,
      project_id: input.projectId,
      original_name: input.originalName,
      mime_type: mimeType,
      file_path: relPath,
      sha256,
      width: dims.width ?? null,
      height: dims.height ?? null,
      size_bytes: input.bytes.byteLength,
      created_at: Date.now(),
    };

    this.uploads.insert(row);
    return row;
  }
}
