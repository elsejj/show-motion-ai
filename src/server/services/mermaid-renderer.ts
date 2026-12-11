import { existsSync, readdirSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { ThemeTokens } from "../../shared/theme/tokens";
import { probeImageDimensions } from "../utils/image-probe";

function findChromiumExecutable(): string {
  const remotionRoot = path.resolve("node_modules/.remotion/chrome-headless-shell");
  if (existsSync(remotionRoot)) {
    for (const ver of readdirSync(remotionRoot)) {
      const candidate = path.join(
        remotionRoot,
        ver,
        "linux64",
        "chrome-headless-shell",
      );
      if (existsSync(candidate)) return candidate;
    }
  }

  for (const bin of [
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ]) {
    if (existsSync(bin)) return bin;
  }

  throw new Error(
    "No Chromium/chrome-headless-shell binary found for MermaidRenderer",
  );
}

interface CdpPending {
  resolve: (value: any) => void;
  reject: (err: Error) => void;
}

class CdpConnection {
  private ws: WebSocket;
  private nextId = 1;
  private pending = new Map<number, CdpPending>();

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.onmessage = (ev) => {
      const msg = JSON.parse(String(ev.data)) as {
        id?: number;
        result?: unknown;
        error?: { message?: string; code?: number };
      };
      if (msg.id !== undefined && this.pending.has(msg.id)) {
        const entry = this.pending.get(msg.id)!;
        this.pending.delete(msg.id);
        if (msg.error) {
          entry.reject(new Error(msg.error.message ?? JSON.stringify(msg.error)));
        } else {
          entry.resolve(msg.result);
        }
      }
    };
  }

  static async connect(wsUrl: string): Promise<CdpConnection> {
    const ws = new WebSocket(wsUrl);
    await new Promise<void>((resolve, reject) => {
      ws.onopen = () => resolve();
      ws.onerror = () => reject(new Error(`Failed to connect CDP at ${wsUrl}`));
    });
    return new CdpConnection(ws);
  }

  send(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<any> {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      this.pending.set(id, { resolve, reject });
      this.ws.send(
        JSON.stringify({
          id,
          method,
          params,
          ...(sessionId ? { sessionId } : {}),
        }),
      );
    });
  }

  close(): void {
    try {
      this.ws.close();
    } catch {}
  }
}

export interface MermaidRenderResult {
  pngBytes: Uint8Array;
  width: number;
  height: number;
}

export class MermaidRenderer {
  private queue: Promise<unknown> = Promise.resolve();
  private server: ReturnType<typeof Bun.serve> | null = null;
  private chromeProc: ReturnType<typeof Bun.spawn> | null = null;
  private userDataDir: string | null = null;
  private cdp: CdpConnection | null = null;
  private initPromise: Promise<void> | null = null;

  private readonly mermaidBundlePath: string;

  constructor(mermaidBundlePath = path.resolve("node_modules/mermaid/dist/mermaid.min.js")) {
    this.mermaidBundlePath = mermaidBundlePath;
  }

  private async ensureReady(): Promise<void> {
    if (this.cdp && this.server && this.chromeProc) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      const mermaidFile = Bun.file(this.mermaidBundlePath);
      if (!(await mermaidFile.exists())) {
        throw new Error(`Mermaid bundle not found at ${this.mermaidBundlePath}`);
      }

      this.server = Bun.serve({
        port: 0,
        hostname: "127.0.0.1",
        routes: {
          "/mermaid.min.js": () =>
            new Response(Bun.file(this.mermaidBundlePath), {
              headers: { "Content-Type": "application/javascript; charset=utf-8" },
            }),
          "/": () =>
            new Response(
              `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    html, body { margin: 0; padding: 0; background: transparent; }
    #stage { display: inline-block; padding: 36px; box-sizing: border-box; }
    svg { display: block; max-width: none !important; }
  </style>
  <script src="/mermaid.min.js"></script>
</head>
<body>
  <div id="stage"></div>
  <script>
    window.__renderMermaid = async function(source, config) {
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: "loose",
        theme: config.mermaidTheme,
        themeVariables: config.themeVariables,
        fontFamily: config.fontFamily,
      });
      const id = "m_" + Math.random().toString(36).slice(2, 10);
      const res = await mermaid.render(id, source);
      const stage = document.getElementById("stage");
      stage.style.background = config.bgSurface;
      stage.innerHTML = res.svg;
      const svgEl = stage.querySelector("svg");
      if (svgEl) {
        svgEl.style.maxWidth = "none";
      }
      const rect = stage.getBoundingClientRect();
      return {
        width: Math.max(320, Math.ceil(rect.width)),
        height: Math.max(180, Math.ceil(rect.height)),
      };
    };
  </script>
</body>
</html>`,
              { headers: { "Content-Type": "text/html; charset=utf-8" } },
            ),
        },
      });

      this.userDataDir = await mkdtemp(path.join(os.tmpdir(), "mermaid-cdp-"));
      await mkdir(this.userDataDir, { recursive: true });
      const browserBin = findChromiumExecutable();

      this.chromeProc = Bun.spawn(
        [
          browserBin,
          "--headless=new",
          "--no-sandbox",
          "--disable-gpu",
          "--disable-dev-shm-usage",
          "--remote-debugging-port=0",
          `--user-data-dir=${this.userDataDir}`,
          "about:blank",
        ],
        { stdout: "pipe", stderr: "pipe" },
      );

      // Parse DevToolsActivePort file created by Chrome in userDataDir
      const activePortFile = path.join(this.userDataDir, "DevToolsActivePort");
      let wsUrl = "";
      for (let i = 0; i < 60; i++) {
        const f = Bun.file(activePortFile);
        if (await f.exists()) {
          const content = (await f.text()).trim().split(/\r?\n/);
          const port = content[0]?.trim();
          const wsPath = content[1]?.trim();
          if (port && wsPath) {
            wsUrl = `ws://127.0.0.1:${port}${wsPath}`;
            break;
          }
        }
        await Bun.sleep(100);
      }
      if (!wsUrl) {
        throw new Error("Timed out waiting for Chromium DevToolsActivePort");
      }

      this.cdp = await CdpConnection.connect(wsUrl);
    })();

    try {
      await this.initPromise;
    } catch (err) {
      this.initPromise = null;
      await this.dispose();
      throw err;
    }
  }

  renderToPng(
    mermaidSource: string,
    themeTokens: ThemeTokens,
  ): Promise<MermaidRenderResult> {
    const task = this.queue.then(() =>
      this.renderInternal(mermaidSource, themeTokens),
    );
    // Keep queue moving even if one render fails
    this.queue = task.catch(() => undefined);
    return task;
  }

  private async renderInternal(
    mermaidSource: string,
    themeTokens: ThemeTokens,
  ): Promise<MermaidRenderResult> {
    await this.ensureReady();
    const cdp = this.cdp!;
    const pageUrl = `http://127.0.0.1:${this.server!.port}/`;

    const { targetId } = (await cdp.send("Target.createTarget", {
      url: "about:blank",
    })) as { targetId: string };
    const { sessionId } = (await cdp.send("Target.attachToTarget", {
      targetId,
      flatten: true,
    })) as { sessionId: string };

    try {
      await cdp.send("Page.enable", {}, sessionId);
      await cdp.send("Runtime.enable", {}, sessionId);
      await cdp.send(
        "Emulation.setDeviceMetricsOverride",
        {
          width: 1280,
          height: 720,
          deviceScaleFactor: 2,
          mobile: false,
        },
        sessionId,
      );

      await cdp.send("Page.navigate", { url: pageUrl }, sessionId);

      // Wait for window.__renderMermaid to be ready
      for (let i = 0; i < 40; i++) {
        const readyCheck = await cdp.send(
          "Runtime.evaluate",
          {
            expression: "typeof window.__renderMermaid === 'function'",
            returnByValue: true,
          },
          sessionId,
        );
        if (readyCheck?.result?.value === true) break;
        await Bun.sleep(50);
      }

      const configPayload = {
        mermaidTheme: themeTokens.mermaidTheme,
        bgSurface: themeTokens.bgSurface,
        fontFamily: themeTokens.fontBody,
        themeVariables: {
          primaryColor: themeTokens.bgElevated,
          primaryTextColor: themeTokens.textPrimary,
          primaryBorderColor: themeTokens.accentPrimary,
          lineColor: themeTokens.textSecondary,
          secondaryColor: themeTokens.bgSurface,
          tertiaryColor: themeTokens.bgCanvas,
          textColor: themeTokens.textPrimary,
        },
      };

      const evalRes = await cdp.send(
        "Runtime.evaluate",
        {
          expression: `window.__renderMermaid(${JSON.stringify(mermaidSource)}, ${JSON.stringify(configPayload)})`,
          awaitPromise: true,
          returnByValue: true,
        },
        sessionId,
      );

      if (evalRes?.exceptionDetails) {
        throw new Error(
          `Mermaid render error: ${JSON.stringify(evalRes.exceptionDetails)}`,
        );
      }

      const box = evalRes?.result?.value as { width: number; height: number };
      const width = Math.min(2400, Math.max(320, box?.width ?? 960));
      const height = Math.min(1800, Math.max(180, box?.height ?? 540));

      await cdp.send(
        "Emulation.setDeviceMetricsOverride",
        {
          width,
          height,
          deviceScaleFactor: 2,
          mobile: false,
        },
        sessionId,
      );

      const shot = (await cdp.send(
        "Page.captureScreenshot",
        {
          format: "png",
          clip: { x: 0, y: 0, width, height, scale: 1 },
        },
        sessionId,
      )) as { data: string };

      const bin = atob(shot.data);
      const pngBytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        pngBytes[i] = bin.charCodeAt(i);
      }

      const probed = probeImageDimensions(pngBytes, "image/png");
      return {
        pngBytes,
        width: probed.width ?? width * 2,
        height: probed.height ?? height * 2,
      };
    } finally {
      try {
        await cdp.send("Target.closeTarget", { targetId });
      } catch {}
    }
  }

  async dispose(): Promise<void> {
    this.initPromise = null;
    if (this.cdp) {
      this.cdp.close();
      this.cdp = null;
    }
    if (this.server) {
      this.server.stop(true);
      this.server = null;
    }
    if (this.chromeProc) {
      try {
        this.chromeProc.kill();
      } catch {}
      this.chromeProc = null;
    }
    if (this.userDataDir) {
      await rm(this.userDataDir, { recursive: true, force: true });
      this.userDataDir = null;
    }
  }
}
