/**
 * Normalizes and validates a project-relative asset path inside `assets/`
 * (for example `"assets/diagram.png"` or `"./assets/sub/fig.webp"`).
 * Returns the normalized POSIX relative path, or `null` if invalid/unsafe.
 */
export function normalizeRelativeAssetPath(rawPath: string): string | null {
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed.includes("\0")) return null;
  if (
    trimmed.startsWith("/") ||
    trimmed.startsWith("\\") ||
    /^[a-zA-Z]:/.test(trimmed) ||
    /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)
  ) {
    return null;
  }

  const slashNormalized = trimmed.replace(/\\/g, "/");
  const rawSegments = slashNormalized.split("/");
  const cleanSegments: string[] = [];

  for (const seg of rawSegments) {
    if (!seg || seg === ".") continue;
    if (seg === "..") return null;
    cleanSegments.push(seg);
  }

  if (cleanSegments.length < 2 || cleanSegments[0] !== "assets") {
    return null;
  }

  return cleanSegments.join("/");
}
