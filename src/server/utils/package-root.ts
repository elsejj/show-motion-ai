import { existsSync } from "node:fs";
import path from "node:path";

/**
 * Resolve the package root directory regardless of `process.cwd()` or whether
 * the code is running from `src/` or a compiled bundle like `dist/index.js`.
 */
export function resolvePackageRoot(startDir = import.meta.dir): string {
  let current = path.resolve(startDir);
  for (let i = 0; i < 8; i++) {
    if (existsSync(path.join(current, "package.json"))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return process.cwd();
}

export const PACKAGE_ROOT = resolvePackageRoot();

export function resolvePackagePath(...segments: string[]): string {
  return path.join(PACKAGE_ROOT, ...segments);
}
