import {
  link,
  lstat,
  mkdir,
  readdir,
  realpath,
  rename,
  rm,
  stat,
} from "node:fs/promises";
import path from "node:path";
import type {
  ProjectSummaryRecord,
  ThumbnailRecord,
} from "../../shared/ir/publish";
import type {
  BrandKitConfig,
  BrandKitPreset,
  DraftIR,
  FinalIR,
  FinalScene,
} from "../../shared/ir/types";
import type { ValidationIssue } from "../../shared/validator/rules";

export type WorkspaceProjectStatus =
  | "draft"
  | "generating"
  | "validation_failed"
  | "ready_for_review"
  | "hydrating"
  | "hydrated"
  | "rendering"
  | "completed"
  | "failed";

export interface ProjectFileMeta {
  id: string;
  slug: string;
  title: string;
  status: WorkspaceProjectStatus;
  validationIssues?: ValidationIssue[];
  outputVideoPath?: string | null;
  outputSrtPath?: string | null;
  renderVersion?: number;
  errorMessage?: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface ProjectFileEntry {
  path: string;
  size: number;
  mtimeMs: number;
  sha256: string;
}

export interface DiskProjectScan {
  slug: string;
  dirPath: string;
  meta: ProjectFileMeta;
  draftMtimeMs: number | null;
  maxOutputVersion: number;
}

function formatDatePrefix(ts = Date.now()): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function sanitizeSlugPart(input: string): string {
  const ascii = input
    .toLowerCase()
    .replace(/[\s_]+/g, "-")
    .replace(/[^a-z0-9\u4e00-\u9fff-]+/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return ascii.slice(0, 48) || "deck";
}

/**
 * Sanitizes a project title for use in output video/subtitle filenames while
 * preserving readable CJK and alphanumeric characters.
 */
export function sanitizeOutputProjectName(title: string): string {
  const cleaned = title
    .trim()
    .replace(/[/\\:*?"<>|#%&\x00-\x1f\s]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[.-]+|[.-]+$/g, "");
  const sliced = cleaned.slice(0, 64).replace(/[.-]+$/g, "");
  return sliced || "deck";
}

export function formatRenderVersion(version: number): string {
  const safe = Number.isFinite(version) && version >= 1 ? Math.floor(version) : 1;
  return `v${String(safe).padStart(2, "0")}`;
}

export function formatOrientationTag(
  width: number,
  height: number,
): "横屏" | "竖屏" {
  return width > 0 && height > width ? "竖屏" : "横屏";
}

export function buildOutputStem(input: {
  title: string;
  version: number;
  width: number;
  height: number;
}): string {
  const projectName = sanitizeOutputProjectName(input.title);
  const versionTag = formatRenderVersion(input.version);
  const orientationTag = formatOrientationTag(input.width, input.height);
  return `${projectName}-${versionTag}-${orientationTag}`;
}

async function computeFileSha256(absPath: string): Promise<string> {
  const bytes = await Bun.file(absPath).arrayBuffer();
  const hasher = new Bun.CryptoHasher("sha256");
  hasher.update(bytes);
  return hasher.digest("hex");
}

export class WorkspaceService {
  readonly workspaceDir: string;
  readonly systemDir: string;
  readonly ttsCacheDir: string;
  readonly assetCacheDir: string;
  readonly brandKitsDir: string;
  readonly brandKitAssetsDir: string;
  readonly remotionBundleDir: string;
  readonly projectsDir: string;

  constructor(workspaceDir: string) {
    this.workspaceDir = path.resolve(workspaceDir);
    this.systemDir = path.join(this.workspaceDir, ".ppt2vid");
    this.ttsCacheDir = path.join(this.systemDir, "cache", "tts");
    this.assetCacheDir = path.join(this.systemDir, "cache", "assets");
    this.brandKitsDir = path.join(this.systemDir, "brand-kits");
    this.brandKitAssetsDir = path.join(this.brandKitsDir, "assets");
    this.remotionBundleDir = path.join(this.systemDir, "tmp", "remotion-bundle");
    this.projectsDir = path.join(this.workspaceDir, "projects");
  }

  async ensureInitialized(): Promise<void> {
    await Promise.all([
      mkdir(this.ttsCacheDir, { recursive: true }),
      mkdir(this.assetCacheDir, { recursive: true }),
      mkdir(this.brandKitsDir, { recursive: true }),
      mkdir(this.brandKitAssetsDir, { recursive: true }),
      mkdir(this.remotionBundleDir, { recursive: true }),
      mkdir(this.projectsDir, { recursive: true }),
    ]);
  }

  getDbPath(): string {
    return path.join(this.systemDir, "index.db");
  }

  getProjectDir(slug: string): string {
    return path.join(this.projectsDir, slug);
  }

  getProjectSubPaths(slug: string) {
    const dir = this.getProjectDir(slug);
    return {
      dir,
      projectJson: path.join(dir, "project.json"),
      sourceMd: path.join(dir, "source.md"),
      draftIrJson: path.join(dir, "draft.ir.json"),
      hydratedScenesJson: path.join(dir, "hydrated-scenes.json"),
      finalIrJson: path.join(dir, "final.ir.json"),
      assetsDir: path.join(dir, "assets"),
      audioDir: path.join(dir, "audio"),
      outputDir: path.join(dir, "output"),
      outputMp4: path.join(dir, "output", "final.mp4"),
      outputSrt: path.join(dir, "output", "final.srt"),
      digestMd: path.join(dir, "output", "digest.md"),
      handoffZip: path.join(dir, "output", "handoff-bundle.zip"),
      thumbnailPng: path.join(dir, "output", "thumbnail.png"),
      thumbnailJson: path.join(dir, "output", "thumbnail.json"),
      summaryJson: path.join(dir, "output", "summary.json"),
    };
  }

  getVersionedOutputPaths(
    slug: string,
    input: { title: string; version: number; width: number; height: number },
  ) {
    const outputDir = this.getProjectSubPaths(slug).outputDir;
    const stem = buildOutputStem(input);
    return {
      stem,
      outputMp4: path.join(outputDir, `${stem}.mp4`),
      outputSrt: path.join(outputDir, `${stem}.srt`),
    };
  }

  async getMaxOutputVersion(slug: string): Promise<number> {
    const outputDir = this.getProjectSubPaths(slug).outputDir;
    let maxVersion = 0;
    try {
      const entries = await readdir(outputDir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isFile()) continue;
        const match = /-v(\d+)-(?:横屏|竖屏)\.mp4$/i.exec(entry.name);
        if (!match) continue;
        const parsed = Number.parseInt(match[1]!, 10);
        if (Number.isFinite(parsed) && parsed > maxVersion) {
          maxVersion = parsed;
        }
      }
    } catch {
      return 0;
    }
    return maxVersion;
  }

  async atomicWriteText(targetPath: string, content: string): Promise<void> {
    await mkdir(path.dirname(targetPath), { recursive: true });
    const tmpPath = `${targetPath}.tmp.${crypto.randomUUID()}`;
    await Bun.write(tmpPath, content);
    await rename(tmpPath, targetPath);
  }

  async atomicWriteBytes(targetPath: string, bytes: Uint8Array): Promise<void> {
    await mkdir(path.dirname(targetPath), { recursive: true });
    const tmpPath = `${targetPath}.tmp.${crypto.randomUUID()}`;
    await Bun.write(tmpPath, bytes);
    await rename(tmpPath, targetPath);
  }

  async generateUniqueSlug(title: string): Promise<string> {
    await this.ensureInitialized();
    const base = `${formatDatePrefix()}_${sanitizeSlugPart(title)}`;
    let candidate = base;
    let counter = 2;
    while (true) {
      try {
        await lstat(this.getProjectDir(candidate));
        candidate = `${base}-${counter}`;
        counter += 1;
      } catch {
        return candidate;
      }
    }
  }

  async hasProjectDir(slug: string): Promise<boolean> {
    try {
      await lstat(this.getProjectDir(slug));
      return true;
    } catch {
      return false;
    }
  }

  async createProjectDir(input: {
    id: string;
    title: string;
    slug?: string;
    sourceMarkdown: string;
    draftIR?: DraftIR;
    status?: WorkspaceProjectStatus;
  }): Promise<{ meta: ProjectFileMeta; draftMtimeMs: number | null }> {
    await this.ensureInitialized();
    if (input.slug && (await this.hasProjectDir(input.slug))) {
      throw new Error(`Project directory for slug "${input.slug}" already exists`);
    }
    const slug = input.slug ?? (await this.generateUniqueSlug(input.title));
    const paths = this.getProjectSubPaths(slug);

    await Promise.all([
      mkdir(paths.assetsDir, { recursive: true }),
      mkdir(paths.audioDir, { recursive: true }),
      mkdir(paths.outputDir, { recursive: true }),
    ]);

    const now = Date.now();
    const meta: ProjectFileMeta = {
      id: input.id,
      slug,
      title: input.title,
      status: input.status ?? "draft",
      validationIssues: [],
      outputVideoPath: null,
      outputSrtPath: null,
      renderVersion: 0,
      errorMessage: null,
      createdAt: now,
      updatedAt: now,
    };

    await this.atomicWriteText(paths.projectJson, JSON.stringify(meta, null, 2));
    await this.atomicWriteText(paths.sourceMd, input.sourceMarkdown);

    let draftMtimeMs: number | null = null;
    if (input.draftIR) {
      draftMtimeMs = await this.writeDraftIR(slug, input.draftIR);
    }

    return { meta, draftMtimeMs };
  }

  async readProjectMeta(slug: string): Promise<ProjectFileMeta | null> {
    const file = Bun.file(this.getProjectSubPaths(slug).projectJson);
    if (!(await file.exists())) return null;
    return (await file.json()) as ProjectFileMeta;
  }

  async writeProjectMeta(slug: string, meta: ProjectFileMeta): Promise<void> {
    await this.atomicWriteText(
      this.getProjectSubPaths(slug).projectJson,
      JSON.stringify(meta, null, 2),
    );
  }

  async readSourceMarkdown(slug: string): Promise<string | null> {
    const file = Bun.file(this.getProjectSubPaths(slug).sourceMd);
    if (!(await file.exists())) return null;
    return file.text();
  }

  async writeSourceMarkdown(slug: string, content: string): Promise<void> {
    await this.atomicWriteText(this.getProjectSubPaths(slug).sourceMd, content);
  }

  async readDraftIR(
    slug: string,
  ): Promise<{ draftIR: DraftIR; mtimeMs: number } | null> {
    const p = this.getProjectSubPaths(slug).draftIrJson;
    const file = Bun.file(p);
    if (!(await file.exists())) return null;
    const st = await stat(p);
    const draftIR = (await file.json()) as DraftIR;
    return { draftIR, mtimeMs: Math.round(st.mtimeMs) };
  }

  async writeDraftIR(slug: string, draftIR: DraftIR): Promise<number> {
    const p = this.getProjectSubPaths(slug).draftIrJson;
    await this.atomicWriteText(p, JSON.stringify(draftIR, null, 2));
    const st = await stat(p);
    return Math.round(st.mtimeMs);
  }

  async readHydratedScenes(slug: string): Promise<Record<string, FinalScene>> {
    const file = Bun.file(this.getProjectSubPaths(slug).hydratedScenesJson);
    if (!(await file.exists())) return {};
    return (await file.json()) as Record<string, FinalScene>;
  }

  async writeHydratedScenes(
    slug: string,
    scenes: Record<string, FinalScene>,
  ): Promise<void> {
    await this.atomicWriteText(
      this.getProjectSubPaths(slug).hydratedScenesJson,
      JSON.stringify(scenes, null, 2),
    );
  }

  async readFinalIR(slug: string): Promise<FinalIR | null> {
    const file = Bun.file(this.getProjectSubPaths(slug).finalIrJson);
    if (!(await file.exists())) return null;
    return (await file.json()) as FinalIR;
  }

  async writeFinalIR(slug: string, finalIR: FinalIR): Promise<void> {
    await this.atomicWriteText(
      this.getProjectSubPaths(slug).finalIrJson,
      JSON.stringify(finalIR, null, 2),
    );
  }

  async readThumbnailRecord(slug: string): Promise<ThumbnailRecord | null> {
    const file = Bun.file(this.getProjectSubPaths(slug).thumbnailJson);
    if (!(await file.exists())) return null;
    try {
      return (await file.json()) as ThumbnailRecord;
    } catch {
      return null;
    }
  }

  async writeThumbnailRecord(
    slug: string,
    record: ThumbnailRecord,
  ): Promise<void> {
    await this.atomicWriteText(
      this.getProjectSubPaths(slug).thumbnailJson,
      JSON.stringify(record, null, 2),
    );
  }

  async readSummaryRecord(slug: string): Promise<ProjectSummaryRecord | null> {
    const file = Bun.file(this.getProjectSubPaths(slug).summaryJson);
    if (!(await file.exists())) return null;
    try {
      return (await file.json()) as ProjectSummaryRecord;
    } catch {
      return null;
    }
  }

  async writeSummaryRecord(
    slug: string,
    record: ProjectSummaryRecord,
  ): Promise<void> {
    await this.atomicWriteText(
      this.getProjectSubPaths(slug).summaryJson,
      JSON.stringify(record, null, 2),
    );
  }

  async materializeFile(
    cacheAbsPath: string,
    targetAbsPath: string,
  ): Promise<"hardlink" | "copy"> {
    await mkdir(path.dirname(targetAbsPath), { recursive: true });

    try {
      const [srcStat, dstStat] = await Promise.all([
        stat(cacheAbsPath),
        stat(targetAbsPath),
      ]);
      if (srcStat.ino === dstStat.ino && srcStat.dev === dstStat.dev) {
        return "hardlink";
      }
      await rm(targetAbsPath, { force: true });
    } catch {
      // Target does not exist yet
    }

    try {
      await link(cacheAbsPath, targetAbsPath);
      return "hardlink";
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === "EXDEV" || code === "EPERM" || code === "EEXIST") {
        if (code === "EEXIST") {
          await rm(targetAbsPath, { force: true });
          try {
            await link(cacheAbsPath, targetAbsPath);
            return "hardlink";
          } catch {}
        }
        await this.atomicWriteBytes(
          targetAbsPath,
          new Uint8Array(await Bun.file(cacheAbsPath).arrayBuffer()),
        );
        return "copy";
      }
      throw err;
    }
  }

  async listProjectFiles(slug: string): Promise<ProjectFileEntry[]> {
    const rootDir = this.getProjectDir(slug);
    const entries: ProjectFileEntry[] = [];

    const walk = async (curDir: string) => {
      let dirEntries;
      try {
        dirEntries = await readdir(curDir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of dirEntries) {
        const abs = path.join(curDir, entry.name);
        if (entry.isDirectory()) {
          await walk(abs);
        } else if (entry.isFile() && !entry.name.includes(".tmp.")) {
          const st = await stat(abs);
          const rel = path.relative(rootDir, abs).split(path.sep).join("/");
          entries.push({
            path: rel,
            size: st.size,
            mtimeMs: Math.round(st.mtimeMs),
            sha256: await computeFileSha256(abs),
          });
        }
      }
    };

    await walk(rootDir);
    entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    return entries;
  }

  async scanProjectsOnDisk(): Promise<DiskProjectScan[]> {
    await this.ensureInitialized();
    const dirEntries = await readdir(this.projectsDir, { withFileTypes: true });
    const results: DiskProjectScan[] = [];

    for (const entry of dirEntries) {
      if (!entry.isDirectory()) continue;
      const slug = entry.name;
      const meta = await this.readProjectMeta(slug);
      if (!meta) continue;

      let draftMtimeMs: number | null = null;
      const draftPath = this.getProjectSubPaths(slug).draftIrJson;
      try {
        const st = await stat(draftPath);
        draftMtimeMs = Math.round(st.mtimeMs);
      } catch {
        draftMtimeMs = null;
      }

      results.push({
        slug,
        dirPath: `projects/${slug}`,
        meta: { ...meta, slug },
        draftMtimeMs,
        maxOutputVersion: await this.getMaxOutputVersion(slug),
      });
    }

    return results;
  }

  async deleteProjectDir(slug: string): Promise<void> {
    const dir = this.getProjectDir(slug);
    await rm(dir, { recursive: true, force: true });
  }

  toWorkspaceRelativePath(absPath: string): string {
    return path.relative(this.workspaceDir, absPath).split(path.sep).join("/");
  }

  async resolveSafeWorkspacePath(relPath: string): Promise<string> {
    const normalized = relPath.replace(/^\/+/, "");
    if (!normalized || normalized.includes("\0")) {
      throw new Error("Invalid workspace path");
    }
    const segments = normalized.split(/[/\\]+/);
    if (segments.some((s) => s === "..")) {
      throw new Error("Path traversal is forbidden");
    }

    const allowedPrefix =
      normalized.startsWith("projects/") ||
      normalized.startsWith(".ppt2vid/cache/") ||
      normalized.startsWith(".ppt2vid/brand-kits/assets/");
    if (!allowedPrefix) {
      throw new Error(
        "Access restricted to projects/*, .ppt2vid/cache/*, or .ppt2vid/brand-kits/assets/*",
      );
    }

    const resolved = path.resolve(this.workspaceDir, normalized);
    const realRoot = await realpath(this.workspaceDir);

    // Check realpath of target or nearest existing ancestor to block symlink escape
    let checkPath = resolved;
    while (true) {
      try {
        const realTarget = await realpath(checkPath);
        if (
          realTarget !== realRoot &&
          !realTarget.startsWith(realRoot + path.sep)
        ) {
          throw new Error("Symlink escape outside workspace is forbidden");
        }
        break;
      } catch (err) {
        const code = (err as NodeJS.ErrnoException)?.code;
        if (code === "ENOENT") {
          const parent = path.dirname(checkPath);
          if (parent === checkPath) break;
          checkPath = parent;
        } else {
          throw err;
        }
      }
    }

    return resolved;
  }

  private assertValidBrandKitId(id: string): string {
    const trimmed = id.trim();
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(trimmed)) {
      throw new Error(
        `Invalid brand kit ID "${id}". Allowed: 1..64 chars of [a-zA-Z0-9_-]`,
      );
    }
    return trimmed;
  }

  private extractMediaRelPath(url: string | undefined): string | null {
    if (!url || !url.startsWith("/api/media/")) return null;
    try {
      return decodeURIComponent(url.slice("/api/media/".length));
    } catch {
      return null;
    }
  }

  async listBrandKits(): Promise<BrandKitPreset[]> {
    await this.ensureInitialized();
    let entries;
    try {
      entries = await readdir(this.brandKitsDir, { withFileTypes: true });
    } catch {
      return [];
    }

    const presets: BrandKitPreset[] = [];
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
      if (entry.name.includes(".tmp.")) continue;
      try {
        const parsed = (await Bun.file(
          path.join(this.brandKitsDir, entry.name),
        ).json()) as BrandKitPreset;
        if (parsed && typeof parsed.id === "string" && parsed.brandKit) {
          presets.push(parsed);
        }
      } catch {
        // Ignore malformed preset JSON
      }
    }

    presets.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
    return presets;
  }

  async getBrandKit(id: string): Promise<BrandKitPreset | null> {
    const safeId = this.assertValidBrandKitId(id);
    const file = Bun.file(path.join(this.brandKitsDir, `${safeId}.json`));
    if (!(await file.exists())) return null;
    return (await file.json()) as BrandKitPreset;
  }

  async saveBrandKit(preset: BrandKitPreset): Promise<BrandKitPreset> {
    await this.ensureInitialized();
    const safeId = this.assertValidBrandKitId(preset.id);
    const cloned: BrandKitPreset = structuredClone({
      ...preset,
      id: safeId,
    });

    // Isolate workspace preset logo inside .ppt2vid/brand-kits/assets/ so deleting a project does not break the template
    const mediaRel = this.extractMediaRelPath(cloned.brandKit.logoUrl);
    if (mediaRel && mediaRel.startsWith("projects/")) {
      try {
        const absSrc = await this.resolveSafeWorkspacePath(mediaRel);
        const srcFile = Bun.file(absSrc);
        if (await srcFile.exists()) {
          const bytes = new Uint8Array(await srcFile.arrayBuffer());
          const hasher = new Bun.CryptoHasher("sha256");
          hasher.update(bytes);
          const shortHash = hasher.digest("hex").slice(0, 12);
          const ext = path.extname(absSrc).toLowerCase() || ".png";
          const assetName = `${safeId}_${shortHash}${ext}`;
          const targetAbs = path.join(this.brandKitAssetsDir, assetName);
          await this.atomicWriteBytes(targetAbs, bytes);
          const targetRel = this.toWorkspaceRelativePath(targetAbs);
          cloned.brandKit = {
            ...cloned.brandKit,
            logoUploadId: undefined,
            logoPath: undefined,
            logoUrl: `/api/media/${targetRel}`,
          };
        }
      } catch {
        // Keep existing logoUrl if copy fails
      }
    }

    await this.atomicWriteText(
      path.join(this.brandKitsDir, `${safeId}.json`),
      JSON.stringify(cloned, null, 2),
    );
    return cloned;
  }

  async deleteBrandKit(id: string): Promise<boolean> {
    const safeId = this.assertValidBrandKitId(id);
    const jsonPath = path.join(this.brandKitsDir, `${safeId}.json`);
    if (!(await Bun.file(jsonPath).exists())) {
      return false;
    }
    await rm(jsonPath, { force: true });
    try {
      const assetEntries = await readdir(this.brandKitAssetsDir, {
        withFileTypes: true,
      });
      for (const entry of assetEntries) {
        if (entry.isFile() && entry.name.startsWith(`${safeId}_`)) {
          await rm(path.join(this.brandKitAssetsDir, entry.name), {
            force: true,
          });
        }
      }
    } catch {
      // Ignore cleanup errors
    }
    return true;
  }

  async snapshotBrandKitForProject(
    slug: string,
    brandKit: BrandKitConfig,
  ): Promise<BrandKitConfig> {
    const cloned: BrandKitConfig = structuredClone(brandKit);
    const mediaRel = this.extractMediaRelPath(cloned.logoUrl);
    if (
      mediaRel &&
      (mediaRel.startsWith(".ppt2vid/brand-kits/assets/") ||
        (mediaRel.startsWith("projects/") &&
          !mediaRel.startsWith(`projects/${slug}/`)))
    ) {
      try {
        const absSrc = await this.resolveSafeWorkspacePath(mediaRel);
        const srcFile = Bun.file(absSrc);
        if (await srcFile.exists()) {
          const bytes = new Uint8Array(await srcFile.arrayBuffer());
          const hasher = new Bun.CryptoHasher("sha256");
          hasher.update(bytes);
          const shortHash = hasher.digest("hex").slice(0, 12);
          const ext = path.extname(absSrc).toLowerCase() || ".png";
          const relInProject = `assets/brand-logo_${shortHash}${ext}`;
          const targetAbs = path.join(
            this.getProjectSubPaths(slug).assetsDir,
            `brand-logo_${shortHash}${ext}`,
          );
          await this.atomicWriteBytes(targetAbs, bytes);
          const workspaceRel = this.toWorkspaceRelativePath(targetAbs);
          cloned.logoUploadId = undefined;
          cloned.logoPath = relInProject;
          cloned.logoUrl = `/api/media/${workspaceRel}`;
        }
      } catch {
        // Keep cloned logoUrl on fallback
      }
    }
    return cloned;
  }
}
