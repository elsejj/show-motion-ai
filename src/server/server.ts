import { serve } from "bun";
import { AppContext } from "./app-context";
import { type AppConfig, loadConfig } from "./config";
import { handleApiRequest } from "./routes/router";

export interface StartServerOptions {
  config?: AppConfig;
  port?: number;
  hostname?: string;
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
    "/api/*": (req: Request) => handleApiRequest(ctx, req),
  };

  if (options.htmlIndex) {
    routes["/*"] = options.htmlIndex;
  }

  const server = serve({
    port,
    hostname,
    routes,
    fetch: (req) => {
      const url = new URL(req.url);
      if (url.pathname.startsWith("/api/")) {
        return handleApiRequest(ctx, req);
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
