import tailwind from "bun-plugin-tailwind";
import { chmod, rm } from "node:fs/promises";
import path from "node:path";

/** Compile the server entrypoint and its bundled UI assets into `outdir`. */
export async function buildServer(outdir: string): Promise<void> {
  await rm(outdir, { recursive: true, force: true });

  const result = await Bun.build({
    entrypoints: ["src/index.ts"],
    root: ".",
    outdir,
    plugins: [tailwind],
    target: "bun",
    external: ["@remotion/bundler", "@remotion/renderer"],
    minify: true,
    sourcemap: "none",
    naming: {
      entry: "[name].[ext]",
      chunk: "[name]-[hash].[ext]",
      asset: "[dir]/[name].[ext]",
    },
    define: {
      "process.env.NODE_ENV": JSON.stringify("production"),
    },
  });

  if (!result.success) {
    for (const log of result.logs) {
      console.error(log);
    }
    process.exit(1);
  }

  const serverEntry = path.join(outdir, "index.js");
  const entryText = await Bun.file(serverEntry).text();
  if (!entryText.startsWith("#!")) {
    await Bun.write(serverEntry, `#!/usr/bin/env bun\n${entryText}`);
  }
  await chmod(serverEntry, 0o755);

  for (const output of result.outputs) {
    console.log(
      ` ${path.relative(process.cwd(), output.path)}  ${(output.size / 1024).toFixed(1)} KB`,
    );
  }
}

if (import.meta.main) {
  await buildServer(path.join(process.cwd(), "out", "server"));
}
