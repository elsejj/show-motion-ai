import type { AppContext } from "../app-context";

export function handleSseEvents(
  ctx: AppContext,
  url: URL,
  req: Request,
  server?: { timeout(req: Request, seconds: number): void },
): Response {
  server?.timeout(req, 0);
  const projectFilter = url.searchParams.get("projectId");
  const batchFilter = url.searchParams.get("batchId");
  const encoder = new TextEncoder();

  let unsubscribe: (() => void) | null = null;
  let pingTimer: ReturnType<typeof setInterval> | null = null;

  const cleanup = () => {
    if (unsubscribe) {
      unsubscribe();
      unsubscribe = null;
    }
    if (pingTimer) {
      clearInterval(pingTimer);
      pingTimer = null;
    }
  };

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (event: string, data: unknown) => {
        try {
          controller.enqueue(
            encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
          );
        } catch {
          cleanup();
        }
      };

      send("connected", { ok: true, timestamp: Date.now() });

      unsubscribe = ctx.queue.subscribe((evt) => {
        if (projectFilter && evt.projectId !== projectFilter) return;
        if (batchFilter && evt.batchId !== batchFilter) return;
        send(evt.type, evt);
      });

      pingTimer = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(`: ping ${Date.now()}\n\n`));
        } catch {
          cleanup();
        }
      }, 15_000);

      req.signal.addEventListener("abort", () => {
        cleanup();
        try {
          controller.close();
        } catch {}
      });
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
