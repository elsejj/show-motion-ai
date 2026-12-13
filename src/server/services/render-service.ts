import { mkdir, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { bundle } from "@remotion/bundler";
import { renderMedia, selectComposition } from "@remotion/renderer";
import type { FinalIR } from "../../shared/ir/types";
import type { AppConfig } from "../config";
import { serveSafeMediaRequest } from "../routes/static-media";
import { postProcessVideo } from "./ffmpeg-post";
import type { WorkspaceService } from "./workspace-service";

async function collectDirFingerprints(
  rootDir: string,
  basePrefix: string,
  out: string[],
): Promise<void> {
  const entries = await readdir(rootDir, { withFileTypes: true });
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

  for (const entry of entries) {
    const abs = path.join(rootDir, entry.name);
    const rel = `${basePrefix}/${entry.name}`;
    if (entry.isDirectory()) {
      await collectDirFingerprints(abs, rel, out);
    } else if (entry.isFile()) {
      const st = await stat(abs);
      out.push(`${rel}:${st.size}:${Math.round(st.mtimeMs)}`);
    }
  }
}

export async function computeRemotionSourceFingerprint(
  remotionDir = path.resolve("src/remotion"),
  sharedDir = path.resolve("src/shared"),
): Promise<string> {
  const lines: string[] = [];
  await collectDirFingerprints(remotionDir, "src/remotion", lines);
  await collectDirFingerprints(sharedDir, "src/shared", lines);
  const hasher = new Bun.CryptoHasher("sha256");
  hasher.update(lines.join("\n"));
  return hasher.digest("hex");
}

export function rewriteMediaUrlsForRender(
  finalIR: FinalIR,
  baseUrl: string,
): FinalIR {
  const normalizedBase = baseUrl.replace(/\/+$/, "");
  const toAbsolute = (url: string | null): string | null => {
    if (!url) return null;
    if (
      url.startsWith("http://") ||
      url.startsWith("https://") ||
      url.startsWith("data:")
    ) {
      return url;
    }
    if (url.startsWith("/")) return `${normalizedBase}${url}`;
    return `${normalizedBase}/${url}`;
  };

  const nextBrandKit = finalIR.meta.brandKit
    ? {
        ...finalIR.meta.brandKit,
        ...(finalIR.meta.brandKit.logoUrl
          ? {
              logoUrl:
                toAbsolute(finalIR.meta.brandKit.logoUrl) ?? undefined,
            }
          : {}),
      }
    : undefined;

  return {
    ...finalIR,
    meta: {
      ...finalIR.meta,
      ...(nextBrandKit ? { brandKit: nextBrandKit } : {}),
    },
    scenes: finalIR.scenes.map((scene) => {
      const nextAssets = Object.fromEntries(
        Object.entries(scene.resolvedAssets).map(([k, asset]) => [
          k,
          { ...asset, url: toAbsolute(asset.url) },
        ]),
      );
      return {
        ...scene,
        resolvedAssets: nextAssets,
        audio: {
          ...scene.audio,
          url: toAbsolute(scene.audio.url),
        },
      };
    }),
  };
}

export class RenderService {
  private bundleLock: Promise<string> | null = null;

  constructor(
    private readonly config: AppConfig,
    private readonly workspace: WorkspaceService,
  ) {}

  async ensureRemotionBundle(): Promise<string> {
    if (this.bundleLock) return this.bundleLock;

    const run = async (): Promise<string> => {
      const bundleDir = this.workspace.remotionBundleDir;
      await mkdir(bundleDir, { recursive: true });
      const fpFile = path.join(bundleDir, ".fingerprint");
      const indexFile = path.join(bundleDir, "index.html");
      const currentFp = await computeRemotionSourceFingerprint();

      if (
        (await Bun.file(fpFile).exists()) &&
        (await Bun.file(indexFile).exists())
      ) {
        const cachedFp = (await Bun.file(fpFile).text()).trim();
        if (cachedFp === currentFp) {
          return bundleDir;
        }
      }

      const outUrl = await bundle({
        entryPoint: path.resolve("src/remotion/index.ts"),
        outDir: bundleDir,
      });
      await this.workspace.atomicWriteText(fpFile, currentFp);
      return outUrl;
    };

    this.bundleLock = run().finally(() => {
      this.bundleLock = null;
    });
    return this.bundleLock;
  }

  async renderRawVideo(input: {
    finalIR: FinalIR;
    rawMp4Path: string;
    onProgress?: (progress: number, stageMessage: string) => void;
  }): Promise<{ rawMp4Path: string }> {
    const { finalIR, rawMp4Path, onProgress } = input;

    const mockScene = finalIR.scenes.find((s) => s.hydrationState !== "real");
    if (mockScene) {
      throw new Error(
        `Cannot render video: scene "${mockScene.id}" is still in "${mockScene.hydrationState}" state`,
      );
    }

    await mkdir(path.dirname(rawMp4Path), { recursive: true });
    onProgress?.(2, "remotion:bundling");
    const serveUrl = await this.ensureRemotionBundle();

    // Ephemeral loopback media server so Chromium fetches local audio/assets reliably
    const loopbackServer = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch: async (req) => {
        const url = new URL(req.url);
        if (url.pathname.startsWith("/api/media/")) {
          const relPath = url.pathname.slice("/api/media/".length);
          return serveSafeMediaRequest(this.workspace, relPath, req);
        }
        return new Response("Not found", { status: 404 });
      },
    });

    try {
      const renderIR = rewriteMediaUrlsForRender(
        finalIR,
        `http://127.0.0.1:${loopbackServer.port}`,
      );

      onProgress?.(5, "remotion:selecting");
      const composition = await selectComposition({
        serveUrl,
        id: "DeckVideo",
        inputProps: {
          ir: renderIR,
          previewShowCaptions: false,
        },
      });

      await renderMedia({
        composition,
        serveUrl,
        codec: "h264",
        pixelFormat: "yuv420p",
        audioCodec: "aac",
        sampleRate: 48000,
        enforceAudioTrack: true,
        concurrency: this.config.renderFrameConcurrency,
        outputLocation: rawMp4Path,
        overwrite: true,
        inputProps: {
          ir: renderIR,
          previewShowCaptions: false,
        },
        onProgress: ({ progress }) => {
          const mapped = Math.min(85, Math.max(5, Math.round(5 + progress * 80)));
          onProgress?.(mapped, `remotion:${Math.round(progress * 100)}%`);
        },
      });

      return { rawMp4Path };
    } finally {
      loopbackServer.stop(true);
    }
  }

  async renderProject(input: {
    projectSlug: string;
    finalIR: FinalIR;
    projectTitle?: string;
    version?: number;
    outputMp4Path?: string;
    outputSrtPath?: string;
    onProgress?: (progress: number, stageMessage: string) => void;
  }): Promise<{
    outputMp4Path: string;
    outputSrtPath: string;
    usedBgm: boolean;
    version: number;
  }> {
    const version =
      input.version !== undefined
        ? Math.max(1, Math.floor(input.version))
        : (await this.workspace.getMaxOutputVersion(input.projectSlug)) + 1;

    const versionedPaths = this.workspace.getVersionedOutputPaths(
      input.projectSlug,
      {
        title:
          input.finalIR.meta.title || input.projectTitle || input.projectSlug,
        version,
        width: input.finalIR.meta.width,
        height: input.finalIR.meta.height,
      },
    );

    const outputMp4Path = input.outputMp4Path ?? versionedPaths.outputMp4;
    const outputSrtPath =
      input.outputSrtPath ??
      (input.outputMp4Path
        ? input.outputMp4Path.replace(/\.mp4$/i, "") + ".srt"
        : versionedPaths.outputSrt);

    const rawMp4Path = path.join(
      path.dirname(outputMp4Path),
      `.raw.${crypto.randomUUID()}.mp4`,
    );

    await this.renderRawVideo({
      finalIR: input.finalIR,
      rawMp4Path,
      onProgress: input.onProgress,
    });

    const post = await postProcessVideo({
      finalIR: input.finalIR,
      rawMp4Path,
      outputMp4Path,
      outputSrtPath,
      workspace: this.workspace,
      onProgress: input.onProgress,
    });

    return {
      ...post,
      version,
    };
  }
}
