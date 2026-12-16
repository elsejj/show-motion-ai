import type { WorkspaceService } from "../services/workspace-service";

const MIME_BY_EXT: Record<string, string> = {
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".srt": "text/plain; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".svg": "image/svg+xml",
};

function guessContentType(filePath: string, fallback?: string): string {
  const lower = filePath.toLowerCase();
  for (const [ext, mime] of Object.entries(MIME_BY_EXT)) {
    if (lower.endsWith(ext)) return mime;
  }
  return fallback || "application/octet-stream";
}

function parseRangeHeader(
  rangeHeader: string,
  totalSize: number,
): { start: number; end: number } | "invalid" {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match) return "invalid";

  const startStr = match[1] ?? "";
  const endStr = match[2] ?? "";

  if (startStr === "" && endStr === "") return "invalid";

  let start: number;
  let end: number;

  if (startStr === "") {
    const suffix = Number.parseInt(endStr, 10);
    if (!Number.isFinite(suffix) || suffix <= 0) return "invalid";
    start = Math.max(0, totalSize - suffix);
    end = totalSize - 1;
  } else {
    start = Number.parseInt(startStr, 10);
    end = endStr === "" ? totalSize - 1 : Number.parseInt(endStr, 10);
  }

  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    start >= totalSize ||
    end < start
  ) {
    return "invalid";
  }

  end = Math.min(end, totalSize - 1);
  return { start, end };
}

export async function serveSafeMediaRequest(
  workspace: WorkspaceService,
  relPath: string,
  req: Request,
  options?: { cacheControl?: string },
): Promise<Response> {
  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(relPath);
  } catch {
    return Response.json({ error: "Malformed media path" }, { status: 400 });
  }

  let absPath: string;
  try {
    absPath = await workspace.resolveSafeWorkspacePath(decodedPath);
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : "Forbidden path" },
      { status: 403 },
    );
  }

  const file = Bun.file(absPath);
  if (!(await file.exists())) {
    return Response.json({ error: "Media file not found" }, { status: 404 });
  }

  const totalSize = file.size;
  const contentType = guessContentType(absPath, file.type);
  const cacheControl = options?.cacheControl ?? "no-store";
  const rangeHeader = req.headers.get("range");

  if (rangeHeader) {
    if (totalSize === 0) {
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": "bytes */0" },
      });
    }
    const parsed = parseRangeHeader(rangeHeader, totalSize);
    if (parsed === "invalid") {
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${totalSize}` },
      });
    }

    const { start, end } = parsed;
    const chunkSize = end - start + 1;
    return new Response(file.slice(start, end + 1), {
      status: 206,
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(chunkSize),
        "Content-Range": `bytes ${start}-${end}/${totalSize}`,
        "Accept-Ranges": "bytes",
        "Cache-Control": cacheControl,
      },
    });
  }

  return new Response(file, {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Content-Length": String(totalSize),
      "Accept-Ranges": "bytes",
      "Cache-Control": cacheControl,
    },
  });
}
