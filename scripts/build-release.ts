import { cp, mkdir } from "node:fs/promises";
import path from "node:path";
import { buildServer } from "./build-server";

const rootDir = process.cwd();
const releaseDir = path.join(rootDir, "dist");

await buildServer(releaseDir);

await mkdir(path.join(releaseDir, "src"), { recursive: true });

await Promise.all([
  cp(path.join(rootDir, "src", "remotion"), path.join(releaseDir, "src", "remotion"), {
    recursive: true,
  }),
  cp(path.join(rootDir, "src", "shared"), path.join(releaseDir, "src", "shared"), {
    recursive: true,
  }),
  cp(path.join(rootDir, "assets"), path.join(releaseDir, "assets"), {
    recursive: true,
  }),
  cp(path.join(rootDir, "tsconfig.json"), path.join(releaseDir, "tsconfig.json")),
  cp(path.join(rootDir, ".env.example"), path.join(releaseDir, ".env.example")),
  cp(path.join(rootDir, "bun.lock"), path.join(releaseDir, "bun.lock")),
  cp(path.join(rootDir, "README.md"), path.join(releaseDir, "README.md")),
  cp(path.join(rootDir, "LICENSE"), path.join(releaseDir, "LICENSE")),
]);

const rootPkg = (await Bun.file(path.join(rootDir, "package.json")).json()) as {
  name: string;
  version: string;
  type?: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
};

const releasePkg = {
  name: rootPkg.name,
  version: rootPkg.version,
  license: "Apache-2.0",
  type: rootPkg.type ?? "module",
  bin: {
    "show-motion-ai": "./index.js",
  },
  scripts: {
    start: "NODE_ENV=production bun index.js",
  },
  engines: {
    bun: ">=1.2.0",
  },
  files: [
    "index.js",
    "index.html",
    "index-*.js",
    "index-*.css",
    "chunk-*.js",
    "chunk-*.css",
    "assets/",
    "src/",
    "tsconfig.json",
    ".env.example",
    "README.md",
    "LICENSE",
  ],
  dependencies: rootPkg.dependencies,
  // Keep devDependencies so `bun install --production --frozen-lockfile` validates against bun.lock without installing them.
  devDependencies: rootPkg.devDependencies,
  peerDependencies: rootPkg.peerDependencies,
};

await Bun.write(
  path.join(releaseDir, "package.json"),
  `${JSON.stringify(releasePkg, null, 2)}\n`,
);

console.log(`\nRelease package ready at ${path.relative(rootDir, releaseDir)}/`);
console.log("Publish to npm:  cd dist && npm publish");
console.log("Or run locally:  cd dist && bun install --production --frozen-lockfile && bun start");
