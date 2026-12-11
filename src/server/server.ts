import { serve } from "bun";
import { AppContext } from "./app-context";
import { type AppConfig, loadConfig } from "./config";
import { handleApiRequest } from "./routes/router";

export interface StartServerOptions {
  config?: AppConfig;
  port?: number;
  hostname?: string;
  idleTimeout?: number;
  htmlIndex?: unknown;
  startQueue?: boolean;
}

export async function startServer(options: StartServerOptions = {}) {
  const config = options.config ?? loadConfig();
  const ctx = new AppContext(config, {
    startQueue: options.startQueue ?? true,
  });
  await ctx.init();

  const port = options.port ?? config.port;
  const hostname = options.hostname ?? "127.0.0.1";

  const routes: Record<string, any> = {
    "/api/*": (req: Request, srv: { timeout(req: Request, seconds: number): void }) =>
      handleApiRequest(ctx, req, srv),
  };

  if (options.htmlIndex) {
    routes["/*"] = options.htmlIndex;
  }

  const server = serve({
    port,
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
      Boolean(options.htmlIndex) && {
        hmr: true,
        console: true,
      },
  });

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
