import path from "node:path";
import { crc32, deflateRawSync, inflateRawSync } from "node:zlib";
import { normalizeRelativeAssetPath } from "../../shared/ir/asset-path";
import type { DraftIR } from "../../shared/ir/types";

const EOCD_SIG = 0x06054b50;
const CD_SIG = 0x02014b50;
const LFH_SIG = 0x04034b50;

const DEFAULT_MAX_ENTRIES = 500;
const DEFAULT_MAX_FILE_BYTES = 100 * 1024 * 1024;
const DEFAULT_MAX_TOTAL_BYTES = 300 * 1024 * 1024;
const MAX_IMAGE_ASSET_BYTES = 10 * 1024 * 1024;
const MAX_VIDEO_ASSET_BYTES = 100 * 1024 * 1024;

const VIDEO_ASSET_EXTENSIONS = new Set([".mp4", ".webm"]);
const ALLOWED_ASSET_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".svg",
  ".mp4",
  ".webm",
]);

export class ZipArchiveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ZipArchiveError";
  }
}

export interface ZipEntry {
  path: string;
  bytes: Uint8Array;
}

export interface ProjectZipBundle {
  draftIR: DraftIR;
  sourceMarkdown?: string;
  assets: Array<{ relPath: string; bytes: Uint8Array }>;
}

function normalizeZipEntryPath(rawName: string): string | null {
  const trimmed = rawName.trim();
  if (!trimmed || trimmed.includes("\0")) return null;
  if (
    trimmed.startsWith("/") ||
    trimmed.startsWith("\\") ||
    /^[a-zA-Z]:/.test(trimmed)
  ) {
    throw new ZipArchiveError(`Unsafe absolute path in ZIP: "${rawName}"`);
  }

  const normalized = trimmed.replace(/\\/g, "/");
  const segments = normalized.split("/");
  const clean: string[] = [];
  for (const seg of segments) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      throw new ZipArchiveError(`Path traversal in ZIP entry: "${rawName}"`);
    }
    clean.push(seg);
  }
  if (clean.length === 0) return null;
  return clean.join("/");
}

function shouldIgnoreMetadataEntry(cleanPath: string): boolean {
  const parts = cleanPath.split("/");
  if (parts[0] === "__MACOSX") return true;
  const base = parts[parts.length - 1] ?? "";
  return base === ".DS_Store" || base === "Thumbs.db";
}

function findEocdOffset(bytes: Uint8Array, view: DataView): number {
  const minOffset = Math.max(0, bytes.byteLength - 22 - 0xffff);
  for (let i = bytes.byteLength - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === EOCD_SIG) {
      return i;
    }
  }
  return -1;
}

export function parseZipEntries(
  zipBytes: Uint8Array,
  options: {
    maxEntries?: number;
    maxFileBytes?: number;
    maxTotalBytes?: number;
  } = {},
): ZipEntry[] {
  const maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
  const maxFileBytes = options.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES;
  const maxTotalBytes = options.maxTotalBytes ?? DEFAULT_MAX_TOTAL_BYTES;

  if (zipBytes.byteLength < 22) {
    throw new ZipArchiveError("Invalid ZIP archive: file too small");
  }

  const view = new DataView(
    zipBytes.buffer,
    zipBytes.byteOffset,
    zipBytes.byteLength,
  );
  const eocdOffset = findEocdOffset(zipBytes, view);
  if (eocdOffset < 0) {
    throw new ZipArchiveError("Invalid ZIP archive: central directory not found");
  }

  const diskNumber = view.getUint16(eocdOffset + 4, true);
  const cdStartDisk = view.getUint16(eocdOffset + 6, true);
  const diskEntries = view.getUint16(eocdOffset + 8, true);
  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdSize = view.getUint32(eocdOffset + 12, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);

  if (
    diskNumber !== 0 ||
    cdStartDisk !== 0 ||
    diskEntries !== totalEntries ||
    totalEntries === 0xffff ||
    cdOffset === 0xffffffff ||
    cdSize === 0xffffffff
  ) {
    throw new ZipArchiveError(
      "Unsupported ZIP archive (multi-disk or ZIP64 is not supported)",
    );
  }

  if (totalEntries > maxEntries) {
    throw new ZipArchiveError(
      `ZIP archive has too many entries (${totalEntries} > ${maxEntries})`,
    );
  }

  if (cdOffset + cdSize > eocdOffset) {
    throw new ZipArchiveError("Invalid ZIP archive: corrupted central directory");
  }

  const decoder = new TextDecoder("utf-8");
  const entries: ZipEntry[] = [];
  let cursor = cdOffset;
  let totalUncompressed = 0;

  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > cdOffset + cdSize) {
      throw new ZipArchiveError("Invalid ZIP archive: truncated central directory");
    }
    if (view.getUint32(cursor, true) !== CD_SIG) {
      throw new ZipArchiveError("Invalid ZIP archive: bad central directory header");
    }

    const flags = view.getUint16(cursor + 8, true);
    const method = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const fileNameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const externalAttrs = view.getUint32(cursor + 38, true);
    const localHeaderOffset = view.getUint32(cursor + 42, true);

    const headerEnd = cursor + 46 + fileNameLen + extraLen + commentLen;
    if (headerEnd > cdOffset + cdSize) {
      throw new ZipArchiveError("Invalid ZIP archive: truncated entry metadata");
    }

    const rawName = decoder.decode(
      zipBytes.subarray(cursor + 46, cursor + 46 + fileNameLen),
    );
    cursor = headerEnd;

    if ((flags & 0x0001) !== 0) {
      throw new ZipArchiveError(`Encrypted ZIP entry is not supported: "${rawName}"`);
    }

    // Reject Unix symlinks (S_IFLNK = 0o120000)
    const unixMode = (externalAttrs >>> 16) & 0o170000;
    if (unixMode === 0o120000) {
      throw new ZipArchiveError(`Symbolic links in ZIP are forbidden: "${rawName}"`);
    }

    // Directory entry
    if (rawName.endsWith("/") || rawName.endsWith("\\")) {
      normalizeZipEntryPath(rawName);
      continue;
    }

    const cleanPath = normalizeZipEntryPath(rawName);
    if (!cleanPath || shouldIgnoreMetadataEntry(cleanPath)) {
      continue;
    }

    if (uncompressedSize > maxFileBytes) {
      throw new ZipArchiveError(
        `ZIP entry "${cleanPath}" exceeds max file size (${maxFileBytes} bytes)`,
      );
    }
    totalUncompressed += uncompressedSize;
    if (totalUncompressed > maxTotalBytes) {
      throw new ZipArchiveError(
        `ZIP archive exceeds max uncompressed size (${maxTotalBytes} bytes)`,
      );
    }

    if (localHeaderOffset + 30 > cdOffset) {
      throw new ZipArchiveError(`Invalid local header offset for "${cleanPath}"`);
    }
    if (view.getUint32(localHeaderOffset, true) !== LFH_SIG) {
      throw new ZipArchiveError(`Invalid local file header for "${cleanPath}"`);
    }

    const lhNameLen = view.getUint16(localHeaderOffset + 26, true);
    const lhExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > cdOffset) {
      throw new ZipArchiveError(`Truncated file data for "${cleanPath}"`);
    }

    const compressed = zipBytes.subarray(dataStart, dataEnd);
    let bytes: Uint8Array;
    if (method === 0) {
      if (compressed.byteLength !== uncompressedSize) {
        throw new ZipArchiveError(`Corrupted stored entry "${cleanPath}"`);
      }
      bytes = new Uint8Array(compressed);
    } else if (method === 8) {
      try {
        const inflated = inflateRawSync(compressed, {
          maxOutputLength: maxFileBytes,
        });
        bytes = new Uint8Array(
          inflated.buffer,
          inflated.byteOffset,
          inflated.byteLength,
        );
      } catch (err) {
        throw new ZipArchiveError(
          `Failed to decompress "${cleanPath}": ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    } else {
      throw new ZipArchiveError(
        `Unsupported compression method (${method}) for "${cleanPath}"`,
      );
    }

    entries.push({ path: cleanPath, bytes });
  }

  return entries;
}

function unwrapSingleRootDir(entries: ZipEntry[]): ZipEntry[] {
  if (entries.some((e) => e.path === "draft.ir.json")) {
    return entries;
  }

  const firstSegments = new Set<string>();
  for (const entry of entries) {
    const slash = entry.path.indexOf("/");
    if (slash <= 0) return entries;
    firstSegments.add(entry.path.slice(0, slash));
    if (firstSegments.size > 1) return entries;
  }

  const [root] = firstSegments;
  if (!root) return entries;
  const prefix = `${root}/`;
  if (!entries.some((e) => e.path === `${prefix}draft.ir.json`)) {
    return entries;
  }

  return entries.map((e) => ({
    path: e.path.slice(prefix.length),
    bytes: e.bytes,
  }));
}

export function extractProjectZipBundle(zipBytes: Uint8Array): ProjectZipBundle {
  const rawEntries = parseZipEntries(zipBytes);
  const entries = unwrapSingleRootDir(rawEntries);
  const decoder = new TextDecoder("utf-8");

  const draftEntry = entries.find((e) => e.path === "draft.ir.json");
  if (!draftEntry) {
    throw new ZipArchiveError("ZIP archive must contain draft.ir.json");
  }

  let draftIR: DraftIR;
  try {
    const parsed = JSON.parse(decoder.decode(draftEntry.bytes)) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("draft.ir.json must be a JSON object");
    }
    draftIR = parsed as DraftIR;
  } catch (err) {
    throw new ZipArchiveError(
      `Invalid JSON in draft.ir.json: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  const sourceEntry = entries.find((e) => e.path === "source.md");
  const sourceMarkdown = sourceEntry
    ? decoder.decode(sourceEntry.bytes)
    : undefined;

  const assets: Array<{ relPath: string; bytes: Uint8Array }> = [];
  for (const entry of entries) {
    if (!entry.path.startsWith("assets/")) continue;
    const relPath = normalizeRelativeAssetPath(entry.path);
    if (!relPath) {
      throw new ZipArchiveError(`Invalid asset path in ZIP: "${entry.path}"`);
    }
    const ext = path.extname(relPath).toLowerCase();
    if (!ALLOWED_ASSET_EXTENSIONS.has(ext)) {
      throw new ZipArchiveError(
        `Unsupported asset file "${relPath}". Allowed: PNG, JPEG, WebP, SVG, MP4, WebM`,
      );
    }
    const maxBytes = VIDEO_ASSET_EXTENSIONS.has(ext)
      ? MAX_VIDEO_ASSET_BYTES
      : MAX_IMAGE_ASSET_BYTES;
    const maxLabel = VIDEO_ASSET_EXTENSIONS.has(ext) ? "100MB" : "10MB";
    if (entry.bytes.byteLength === 0 || entry.bytes.byteLength > maxBytes) {
      throw new ZipArchiveError(
        `Asset "${relPath}" size (${entry.bytes.byteLength} bytes) must be within 1B..${maxLabel}`,
      );
    }
    assets.push({ relPath, bytes: entry.bytes });
  }

  return {
    draftIR,
    sourceMarkdown,
    assets,
  };
}

/**
 * Builds a standard DEFLATE-compressed ZIP archive in memory (used in tests and tooling).
 */
export function createZipArchive(
  entries: Array<{ name: string; data: Uint8Array | string }>,
): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const rawBytes =
      typeof entry.data === "string" ? encoder.encode(entry.data) : entry.data;
    const compressed = new Uint8Array(deflateRawSync(rawBytes));
    const checksum = crc32(rawBytes) >>> 0;

    const lfh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lfh.buffer);
    lv.setUint32(0, LFH_SIG, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8 filename
    lv.setUint16(8, 8, true); // DEFLATE
    lv.setUint32(14, checksum, true);
    lv.setUint32(18, compressed.byteLength, true);
    lv.setUint32(22, rawBytes.byteLength, true);
    lv.setUint16(26, nameBytes.length, true);
    lfh.set(nameBytes, 30);

    localParts.push(lfh, compressed);

    const cdh = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cdh.buffer);
    cv.setUint32(0, CD_SIG, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 8, true);
    cv.setUint32(16, checksum, true);
    cv.setUint32(20, compressed.byteLength, true);
    cv.setUint32(24, rawBytes.byteLength, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    cdh.set(nameBytes, 46);

    centralParts.push(cdh);
    offset += lfh.byteLength + compressed.byteLength;
  }

  const cdSize = centralParts.reduce((sum, p) => sum + p.byteLength, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, EOCD_SIG, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);

  const totalLen = offset + cdSize + eocd.byteLength;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const p of [...localParts, ...centralParts, eocd]) {
    out.set(p, pos);
    pos += p.byteLength;
  }
  return out;
}
