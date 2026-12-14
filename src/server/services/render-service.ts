import { mkdir, readdir, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { bundle } from "@remotion/bundler";
import {
  openBrowser,
  renderMedia,
  renderStill,
  selectComposition,
  type HeadlessBrowser,
} from "@remotion/renderer";
import type { FinalIR } from "../../shared/ir/types";
import type { AppConfig } from "../config";
import { serveSafeMediaRequest } from "../routes/static-media";
import { NonRetryableError } from "../utils/errors";
import { resolvePackagePath } from "../utils/package-root";
import { postProcessVideo } from "./ffmpeg-post";
import {
  collectDegradedAssets,
  formatDegradedAssetError,
} from "./scene-hydrator";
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
  remotionDir = resolvePackagePath("src", "remotion"),
  sharedDir = resolvePackagePath("src", "shared"),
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

export interface LayoutOverflowFinding {
  kind: "text-clipped" | "horizontal-overflow" | "vertical-overflow";
  textSnippet: string;
  scrollWidth: number;
  clientWidth: number;
  scrollHeight: number;
  clientHeight: number;
}

export interface SceneLayoutIssue extends LayoutOverflowFinding {
  sceneId: string;
  sceneIndex: number;
}

const OVERFLOW_LOG_PREFIX = "__PPT2VID_OVERFLOW__:";

function parseOverflowLogLine(text: string): LayoutOverflowFinding[] | null {
  const idx = text.indexOf(OVERFLOW_LOG_PREFIX);
  if (idx < 0) return null;
  try {
    const parsed = JSON.parse(text.slice(idx + OVERFLOW_LOG_PREFIX.length)) as unknown;
    return Array.isArray(parsed) ? (parsed as LayoutOverflowFinding[]) : null;
  } catch {
    return null;
  }
}

export type PreviewFrameMode =
  | "start"
  | "mid"
  | "end"
  | `afterReveal:${number}`
  | `pct:${number}`
  | `progress:${number}`;

export class PreviewArgumentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PreviewArgumentError";
  }
}

export function parsePreviewFrameMode(
  raw: string | null | undefined,
): PreviewFrameMode {
  if (raw === undefined || raw === null || raw.trim() === "") {
    return "end";
  }
  const trimmed = raw.trim();
  if (trimmed === "start" || trimmed === "mid" || trimmed === "end") {
    return trimmed;
  }
  const revealMatch = /^afterReveal:(\d+)$/.exec(trimmed);
  if (revealMatch) {
    const idx = Number.parseInt(revealMatch[1]!, 10);
    if (Number.isSafeInteger(idx) && idx >= 0) {
      return `afterReveal:${idx}`;
    }
  }
  const pctMatch = /^pct:(\d+(?:\.\d+)?)$/.exec(trimmed);
  if (pctMatch) {
    const pct = Number(pctMatch[1]!);
    if (Number.isFinite(pct) && pct >= 0 && pct <= 100) {
      return `pct:${pct}`;
    }
  }
  const progressMatch = /^progress:(\d+(?:\.\d+)?)$/.exec(trimmed);
  if (progressMatch) {
    const prog = Number(progressMatch[1]!);
    if (Number.isFinite(prog) && prog >= 0 && prog <= 1) {
      return `progress:${prog}`;
    }
  }
  throw new PreviewArgumentError(
    `Invalid frameMode "${raw}". Expected "start", "mid", "end", "afterReveal:<0-based-index>", "pct:<0..100>", or "progress:<0..1>"`,
  );
}

export function resolvePreviewLocalFrame(
  scene: FinalIR["scenes"][number],
  frameMode: PreviewFrameMode = "end",
  explicitFrame?: number,
  fps = 30,
): number {
  const maxLocalFrame = Math.max(0, scene.durationInFrames - 1);
  if (explicitFrame !== undefined && Number.isFinite(explicitFrame)) {
    return Math.max(0, Math.min(maxLocalFrame, Math.floor(explicitFrame)));
  }
  if (frameMode === "start") {
    return 0;
  }
  if (frameMode === "mid") {
    return Math.min(
      maxLocalFrame,
      Math.max(
        scene.audio.leadInFrames + 5,
        Math.floor(scene.durationInFrames * 0.55),
      ),
    );
  }
  if (frameMode.startsWith("afterReveal:")) {
    const k = Number.parseInt(frameMode.slice("afterReveal:".length), 10);
    if (!Number.isInteger(k) || k < 0 || k >= scene.cues.length) {
      throw new PreviewArgumentError(
        `Scene "${scene.id}" has ${scene.cues.length} cue(s); frameMode "${frameMode}" is out of range`,
      );
    }
    const cue = scene.cues[k]!;
    const nextLaterCue = scene.cues.find(
      (c, idx) => idx > k && c.frame > cue.frame,
    );
    const settleFrames = Math.max(1, Math.round(0.4 * Math.max(1, fps)));
    const activeEnd = Math.max(
      0,
      Math.min(
        maxLocalFrame,
        scene.durationInFrames - scene.audio.tailPaddingFrames - 1,
      ),
    );
    const upperBound = nextLaterCue
      ? Math.max(cue.frame, Math.min(maxLocalFrame, nextLaterCue.frame - 1))
      : Math.max(cue.frame, activeEnd);
    return Math.max(0, Math.min(upperBound, cue.frame + settleFrames));
  }
  if (frameMode.startsWith("pct:") || frameMode.startsWith("progress:")) {
    const rawVal = frameMode.startsWith("pct:")
      ? Number(frameMode.slice("pct:".length)) / 100
      : Number(frameMode.slice("progress:".length));
    const ratio = Math.max(0, Math.min(1, Number.isFinite(rawVal) ? rawVal : 1));
    const activeStart = Math.min(maxLocalFrame, scene.audio.leadInFrames);
    const activeEnd = Math.max(
      activeStart,
      Math.min(
        maxLocalFrame,
        scene.durationInFrames - scene.audio.tailPaddingFrames - 1,
      ),
    );
    return Math.round(activeStart + ratio * (activeEnd - activeStart));
  }
  // "end": right before tail padding / outgoing transition so all cues and charts are complete
  return Math.max(
    0,
    Math.min(
      maxLocalFrame,
      scene.durationInFrames - scene.audio.tailPaddingFrames - 1,
    ),
  );
}

function escapeDrawtext(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/:/g, "\\:")
    .replace(/'/g, "\\'")
    .replace(/%/g, "\\%")
    .replace(/\[/g, "\\[")
    .replace(/\]/g, "\\]");
}

async function composeContactSheetWithFfmpeg(input: {
  tilePaths: string[];
  labels: string[];
  thumbWidth: number;
  thumbHeight: number;
  columns: number;
  outputPath: string;
}): Promise<{ width: number; height: number; rows: number }> {
  const { tilePaths, labels, thumbWidth, thumbHeight, columns, outputPath } =
    input;
  const count = tilePaths.length;
  const cols = Math.max(1, Math.min(columns, count));
  const rows = Math.ceil(count / cols);
  const padX = 8;
  const padY = 8;
  const headerH = Math.max(24, Math.min(34, Math.round(thumbWidth * 0.06)));
  const fontSize = Math.max(12, Math.min(18, Math.round(headerH * 0.56)));
  const cellW = thumbWidth + padX * 2;
  const cellH = thumbHeight + headerH + padY * 2;

  const runFfmpeg = async (withText: boolean) => {
    const args: string[] = ["-y"];
    for (const tp of tilePaths) {
      args.push("-i", tp);
    }

    const filterParts: string[] = [];
    for (let i = 0; i < count; i++) {
      const baseChain = `[${i}:v]scale=${thumbWidth}:${thumbHeight},pad=${cellW}:${cellH}:${padX}:${headerH + padY}:color=0x0b1220`;
      if (withText) {
        const safeLabel = escapeDrawtext(labels[i] ?? `#${i + 1}`);
        filterParts.push(
          `${baseChain},drawtext=text='${safeLabel}':fontcolor=0xe2e8f0:fontsize=${fontSize}:x=${padX + 4}:y=${padY + 4}[c${i}]`,
        );
      } else {
        filterParts.push(`${baseChain}[c${i}]`);
      }
    }

    if (count === 1) {
      filterParts.push("[c0]null[out]");
    } else {
      const inputs = Array.from({ length: count }, (_, i) => `[c${i}]`).join("");
      const layout = Array.from({ length: count }, (_, i) => {
        const c = i % cols;
        const r = Math.floor(i / cols);
        return `${c * cellW}_${r * cellH}`;
      }).join("|");
      filterParts.push(
        `${inputs}xstack=inputs=${count}:layout=${layout}:fill=0x0b1220[out]`,
      );
    }

    args.push(
      "-filter_complex",
      filterParts.join(";"),
      "-map",
      "[out]",
      "-frames:v",
      "1",
      outputPath,
    );

    const proc = Bun.spawn(["ffmpeg", ...args], {
      stdout: "pipe",
      stderr: "pipe",
    });
    const [stderr, exitCode] = await Promise.all([
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    if (exitCode !== 0) {
      throw new Error(`ffmpeg contact sheet failed (${exitCode}): ${stderr}`);
    }
  };

  try {
    await runFfmpeg(true);
  } catch {
    await runFfmpeg(false);
  }

  return {
    width: cols * cellW,
    height: rows * cellH,
    rows,
  };
}

export class RenderService {
  private bundleLock: Promise<string> | null = null;
  private browserLock: Promise<HeadlessBrowser> | null = null;
  private cachedBrowser: HeadlessBrowser | null = null;

  constructor(
    private readonly config: AppConfig,
    private readonly workspace: WorkspaceService,
  ) {}

  private async getOrCreateBrowser(): Promise<HeadlessBrowser> {
    if (this.cachedBrowser) return this.cachedBrowser;
    if (this.browserLock) return this.browserLock;

    const launch = async () => {
      const browser = await openBrowser("chrome");
      this.cachedBrowser = browser;
      return browser;
    };

    this.browserLock = launch().finally(() => {
      this.browserLock = null;
    });
    return this.browserLock;
  }

  private async resetBrowser(): Promise<void> {
    const prev = this.cachedBrowser;
    this.cachedBrowser = null;
    if (prev) {
      await prev.close({ silent: true }).catch(() => undefined);
    }
  }

  async dispose(): Promise<void> {
    if (this.browserLock) {
      await this.browserLock.catch(() => undefined);
    }
    await this.resetBrowser();
  }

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
        entryPoint: resolvePackagePath("src", "remotion", "index.ts"),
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

  async renderSceneStill(input: {
    finalIR: FinalIR;
    sceneId?: string;
    sceneIndex?: number;
    frameMode?: PreviewFrameMode;
    frame?: number;
    previewShowCaptions?: boolean;
    checkLayoutOverflow?: boolean;
  }): Promise<{
    pngBytes: Uint8Array;
    sceneId: string;
    sceneIndex: number;
    frame: number;
    durationInFrames: number;
    width: number;
    height: number;
    hydrationState: "real" | "mock";
    layoutIssues?: SceneLayoutIssue[];
  }> {
    const { finalIR, sceneId, sceneIndex, frameMode = "end", frame } = input;

    let resolvedIndex =
      sceneIndex !== undefined && Number.isInteger(sceneIndex)
        ? sceneIndex
        : -1;
    if (sceneId) {
      resolvedIndex = finalIR.scenes.findIndex((s) => s.id === sceneId);
    } else if (resolvedIndex < 0 && finalIR.scenes.length > 0) {
      resolvedIndex = 0;
    }

    const targetScene = finalIR.scenes[resolvedIndex];
    if (!targetScene) {
      throw new Error(
        sceneId
          ? `Scene "${sceneId}" not found`
          : `Scene index ${sceneIndex ?? 0} out of bounds`,
      );
    }

    const localFrame = resolvePreviewLocalFrame(
      targetScene,
      frameMode,
      frame,
      finalIR.meta.fps,
    );
    const previewShowCaptions =
      input.previewShowCaptions ?? finalIR.meta.burnCaptions;

    const singleSceneIR: FinalIR = {
      ...finalIR,
      meta: {
        ...finalIR.meta,
        totalDurationInFrames: Math.max(1, targetScene.durationInFrames),
        isMock: targetScene.hydrationState === "mock",
      },
      scenes: [
        {
          ...targetScene,
          startFrame: 0,
          transitionDurationFrames: 0,
        },
      ],
    };

    const serveUrl = await this.ensureRemotionBundle();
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

    const tmpOut = path.join(
      os.tmpdir(),
      `ppt2vid-still-${crypto.randomUUID()}.png`,
    );

    try {
      const renderIR = rewriteMediaUrlsForRender(
        singleSceneIR,
        `http://127.0.0.1:${loopbackServer.port}`,
      );
      const inputProps = {
        ir: renderIR,
        previewShowCaptions,
        sceneIndexOverride: resolvedIndex,
        totalScenesOverride: finalIR.scenes.length,
        ...(input.checkLayoutOverflow ? { reportLayoutOverflow: true } : {}),
      };

      let layoutFindings: LayoutOverflowFinding[] = [];
      const runWithBrowser = async () => {
        layoutFindings = [];
        const browser = await this.getOrCreateBrowser();
        const composition = await selectComposition({
          serveUrl,
          id: "DeckVideo",
          inputProps,
          puppeteerInstance: browser,
        });
        await renderStill({
          composition,
          serveUrl,
          output: tmpOut,
          frame: localFrame,
          imageFormat: "png",
          inputProps,
          puppeteerInstance: browser,
          ...(input.checkLayoutOverflow
            ? {
                onBrowserLog: (log) => {
                  const parsed = parseOverflowLogLine(log.text);
                  if (parsed) layoutFindings = parsed;
                },
              }
            : {}),
        });
      };

      try {
        await runWithBrowser();
      } catch (err) {
        // Retry once if cached Chromium instance was closed or disconnected
        await this.resetBrowser();
        await runWithBrowser().catch(() => {
          throw err;
        });
      }

      const pngBytes = new Uint8Array(await Bun.file(tmpOut).arrayBuffer());
      const layoutIssues: SceneLayoutIssue[] | undefined = input.checkLayoutOverflow
        ? layoutFindings.map((f) => ({
            ...f,
            sceneId: targetScene.id,
            sceneIndex: resolvedIndex,
          }))
        : undefined;
      return {
        pngBytes,
        sceneId: targetScene.id,
        sceneIndex: resolvedIndex,
        frame: localFrame,
        durationInFrames: targetScene.durationInFrames,
        width: finalIR.meta.width,
        height: finalIR.meta.height,
        hydrationState: targetScene.hydrationState,
        ...(layoutIssues ? { layoutIssues } : {}),
      };
    } finally {
      loopbackServer.stop(true);
      await rm(tmpOut, { force: true }).catch(() => undefined);
    }
  }

  async renderDeckPreview(input: {
    finalIR: FinalIR;
    frameMode?: PreviewFrameMode;
    frame?: number;
    previewShowCaptions?: boolean;
    thumbWidth?: number;
    columns?: number;
    includeSheet?: boolean;
    checkLayoutOverflow?: boolean;
  }): Promise<{
    thumbnails: Array<{
      pngBytes: Uint8Array;
      sceneId: string;
      sceneIndex: number;
      type: string;
      frame: number;
      durationInFrames: number;
      durationSec: number;
      width: number;
      height: number;
      hydrationState: "real" | "mock";
      layoutIssues?: SceneLayoutIssue[];
    }>;
    sheetPngBytes?: Uint8Array;
    sheetWidth?: number;
    sheetHeight?: number;
    columns: number;
    rows: number;
    layoutIssues?: SceneLayoutIssue[];
  }> {
    const {
      finalIR,
      frameMode = "end",
      frame,
      thumbWidth = 480,
      includeSheet = true,
    } = input;

    const clampedThumbWidth = Math.max(
      160,
      Math.min(finalIR.meta.width, Math.floor(thumbWidth)),
    );
    const scale = Math.max(
      0.1,
      Math.min(1, clampedThumbWidth / Math.max(1, finalIR.meta.width)),
    );
    const actualThumbW = Math.max(1, Math.round(finalIR.meta.width * scale));
    const actualThumbH = Math.max(1, Math.round(finalIR.meta.height * scale));
    const columns = Math.max(
      1,
      Math.min(
        8,
        Math.floor(input.columns ?? Math.min(4, Math.max(1, finalIR.scenes.length))),
      ),
    );
    const previewShowCaptions =
      input.previewShowCaptions ?? finalIR.meta.burnCaptions;

    // Resolve all target frames upfront so any out-of-range afterReveal fails fast before browser work
    const resolvedFrames = finalIR.scenes.map((scene) =>
      resolvePreviewLocalFrame(scene, frameMode, frame, finalIR.meta.fps),
    );

    const serveUrl = await this.ensureRemotionBundle();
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

    const tmpDir = path.join(os.tmpdir(), `ppt2vid-sheet-${crypto.randomUUID()}`);
    await mkdir(tmpDir, { recursive: true });

    try {
      const baseUrl = `http://127.0.0.1:${loopbackServer.port}`;
      const renderFullIR = rewriteMediaUrlsForRender(finalIR, baseUrl);
      const tilePaths: string[] = [];
      const labels: string[] = [];
      const thumbnails: Array<{
        pngBytes: Uint8Array;
        sceneId: string;
        sceneIndex: number;
        type: string;
        frame: number;
        durationInFrames: number;
        durationSec: number;
        width: number;
        height: number;
        hydrationState: "real" | "mock";
        layoutIssues?: SceneLayoutIssue[];
      }> = [];
      const allLayoutIssues: SceneLayoutIssue[] = [];

      const renderSceneTile = async (idx: number) => {
        const scene = renderFullIR.scenes[idx]!;
        const localFrame = resolvedFrames[idx]!;
        const singleSceneIR: FinalIR = {
          ...renderFullIR,
          meta: {
            ...renderFullIR.meta,
            totalDurationInFrames: Math.max(1, scene.durationInFrames),
            isMock: scene.hydrationState === "mock",
          },
          scenes: [
            {
              ...scene,
              startFrame: 0,
              transitionDurationFrames: 0,
            },
          ],
        };
        const inputProps = {
          ir: singleSceneIR,
          previewShowCaptions,
          sceneIndexOverride: idx,
          totalScenesOverride: renderFullIR.scenes.length,
          ...(input.checkLayoutOverflow ? { reportLayoutOverflow: true } : {}),
        };
        const outPath = path.join(
          tmpDir,
          `tile_${String(idx).padStart(3, "0")}.png`,
        );

        let tileFindings: LayoutOverflowFinding[] = [];
        const attempt = async () => {
          tileFindings = [];
          const browser = await this.getOrCreateBrowser();
          const composition = await selectComposition({
            serveUrl,
            id: "DeckVideo",
            inputProps,
            puppeteerInstance: browser,
          });
          await renderStill({
            composition,
            serveUrl,
            output: outPath,
            frame: localFrame,
            scale,
            imageFormat: "png",
            inputProps,
            puppeteerInstance: browser,
            ...(input.checkLayoutOverflow
              ? {
                  onBrowserLog: (log) => {
                    const parsed = parseOverflowLogLine(log.text);
                    if (parsed) tileFindings = parsed;
                  },
                }
              : {}),
          });
        };

        try {
          await attempt();
        } catch (err) {
          await this.resetBrowser();
          await attempt().catch(() => {
            throw err;
          });
        }

        const pngBytes = new Uint8Array(await Bun.file(outPath).arrayBuffer());
        const durationSec =
          Math.round((scene.durationInFrames / Math.max(1, renderFullIR.meta.fps)) * 10) /
          10;

        const sceneLayoutIssues: SceneLayoutIssue[] | undefined = input.checkLayoutOverflow
          ? tileFindings.map((f) => ({
              ...f,
              sceneId: scene.id,
              sceneIndex: idx,
            }))
          : undefined;
        if (sceneLayoutIssues && sceneLayoutIssues.length > 0) {
          allLayoutIssues.push(...sceneLayoutIssues);
        }

        tilePaths[idx] = outPath;
        labels[idx] = `#${String(idx + 1).padStart(2, "0")} ${scene.id} · ${scene.type} · ${durationSec}s`;
        thumbnails[idx] = {
          pngBytes,
          sceneId: scene.id,
          sceneIndex: idx,
          type: scene.type,
          frame: localFrame,
          durationInFrames: scene.durationInFrames,
          durationSec,
          width: actualThumbW,
          height: actualThumbH,
          hydrationState: scene.hydrationState,
          ...(sceneLayoutIssues ? { layoutIssues: sceneLayoutIssues } : {}),
        };
      };

      for (let i = 0; i < renderFullIR.scenes.length; i++) {
        await renderSceneTile(i);
      }

      if (!includeSheet) {
        return {
          thumbnails,
          columns,
          rows: Math.ceil(thumbnails.length / columns),
          ...(input.checkLayoutOverflow ? { layoutIssues: allLayoutIssues } : {}),
        };
      }

      const sheetOut = path.join(tmpDir, "contact-sheet.png");
      const sheetInfo = await composeContactSheetWithFfmpeg({
        tilePaths,
        labels,
        thumbWidth: actualThumbW,
        thumbHeight: actualThumbH,
        columns,
        outputPath: sheetOut,
      });
      const sheetPngBytes = new Uint8Array(
        await Bun.file(sheetOut).arrayBuffer(),
      );

      return {
        thumbnails,
        sheetPngBytes,
        sheetWidth: sheetInfo.width,
        sheetHeight: sheetInfo.height,
        columns,
        rows: sheetInfo.rows,
        ...(input.checkLayoutOverflow ? { layoutIssues: allLayoutIssues } : {}),
      };
    } finally {
      loopbackServer.stop(true);
      await rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  async renderRawVideo(input: {
    finalIR: FinalIR;
    rawMp4Path: string;
    allowDegraded?: boolean;
    onProgress?: (progress: number, stageMessage: string) => void;
  }): Promise<{ rawMp4Path: string }> {
    const { finalIR, rawMp4Path, allowDegraded, onProgress } = input;

    const mockScene = finalIR.scenes.find((s) => s.hydrationState !== "real");
    if (mockScene) {
      throw new Error(
        `Cannot render video: scene "${mockScene.id}" is still in "${mockScene.hydrationState}" state`,
      );
    }

    if (!allowDegraded) {
      const degraded = collectDegradedAssets(finalIR.scenes);
      if (degraded.length > 0) {
        throw new NonRetryableError(formatDegradedAssetError(degraded));
      }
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
    allowDegraded?: boolean;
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
      allowDegraded: input.allowDegraded,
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
