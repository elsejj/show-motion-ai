import path from "node:path";
import { serve } from "bun";
import { AppContext } from "./app-context";
import {
  type AppConfig,
  DEFAULT_PORT,
  DEFAULT_PORT_MAX,
  loadConfig,
} from "./config";
import { handleApiRequest } from "./routes/router";
import { logger } from "./utils/logger";

export interface StartServerOptions {
  config?: AppConfig;
  port?: number;
  maxPort?: number;
  hostname?: string;
  idleTimeout?: number;
  htmlIndex?: unknown;
  htmlBaseDir?: string;
  startQueue?: boolean;
}

interface BundledHtmlFile {
  path: string;
  headers?: Record<string, string>;
}

interface BundledHtmlManifest {
  index: string;
  files: BundledHtmlFile[];
}

function isBundledHtmlManifest(value: unknown): value is BundledHtmlManifest {
  return (
    typeof value === "object" &&
    value !== null &&
    "index" in value &&
    typeof (value as BundledHtmlManifest).index === "string" &&
    "files" in value &&
    Array.isArray((value as BundledHtmlManifest).files)
  );
}

function isAddrInUseError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const code = "code" in err ? String(err.code) : "";
  const message = "message" in err ? String(err.message) : "";
  return code === "EADDRINUSE" || /in use|EADDRINUSE/i.test(message);
}

export async function startServer(options: StartServerOptions = {}) {
  const config = options.config ?? loadConfig();
  const ctx = new AppContext(config, {
    startQueue: options.startQueue ?? true,
  });
  await ctx.init();

  const startPort = options.port ?? config.port;
  const endPort =
    startPort === 0
      ? 0
      : options.maxPort !== undefined
        ? Math.max(startPort, options.maxPort)
        : startPort >= DEFAULT_PORT && startPort <= DEFAULT_PORT_MAX
          ? DEFAULT_PORT_MAX
          : startPort;
  const hostname = options.hostname ?? "127.0.0.1";

  const routes: Record<string, any> = {
    "/api/*": (req: Request, srv: { timeout(req: Request, seconds: number): void }) =>
      handleApiRequest(ctx, req, srv),
  };

  const isBundledHtml = isBundledHtmlManifest(options.htmlIndex);
  if (isBundledHtml) {
    const manifest = options.htmlIndex as BundledHtmlManifest;
    const baseDir = options.htmlBaseDir ?? import.meta.dir;
    for (const file of manifest.files) {
      const routePath = `/${file.path.replace(/^\.\//, "")}`;
      const absPath = path.resolve(baseDir, file.path);
      const headers = file.headers;
      routes[routePath] = () => new Response(Bun.file(absPath), { headers });
    }
    const indexEntry = manifest.files.find((file) => file.path === manifest.index);
    const indexAbsPath = path.resolve(baseDir, manifest.index);
    routes["/*"] = () =>
      new Response(Bun.file(indexAbsPath), { headers: indexEntry?.headers });
  } else if (options.htmlIndex) {
    routes["/*"] = options.htmlIndex;
  }

  let server: ReturnType<typeof serve> | undefined;
  let lastError: unknown;

  try {
    for (let candidatePort = startPort; candidatePort <= endPort; candidatePort++) {
      try {
        server = serve({
          port: candidatePort,
          hostname,
          idleTimeout: options.idleTimeout ?? 255,
          routes,
          fetch: (req, srv) => {
            const url = new URL(req.url);
            if (url.pathname.startsWith("/api/")) {
              return handleApiRequest(ctx, req, srv);
            }
            return new Response("Not found", { status: 404 });
          },
          development: process.env.NODE_ENV !== "production" &&
            Boolean(options.htmlIndex) &&
            !isBundledHtml && {
              hmr: true,
              console: true,
            },
        });
        if (startPort > 0 && candidatePort !== startPort) {
          logger.warn(
            `Port ${startPort} is occupied; listening on fallback port ${candidatePort}`,
            {
              stage: "server-start",
              requestedPort: startPort,
              boundPort: candidatePort,
            },
          );
        }
        break;
      } catch (err) {
        if (candidatePort < endPort && isAddrInUseError(err)) {
          lastError = err;
          continue;
        }
        throw err;
      }
    }
  } catch (err) {
    await ctx.dispose();
    throw err;
  }

  if (!server) {
    await ctx.dispose();
    throw (
      lastError ??
      new Error(`Failed to bind any port in range ${startPort}-${endPort}`)
    );
  }

  const stop = async () => {
    server.stop(true);
    await ctx.dispose();
  };

  return {
    server,
    ctx,
    url: server.url.toString(),
    stop,
  };
}
