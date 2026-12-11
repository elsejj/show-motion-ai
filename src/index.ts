import { parseArgs } from "node:util";
import index from "./index.html";
import { loadConfig } from "./server/config";
import { startServer } from "./server/server";

const { values } = parseArgs({
  args: Bun.argv.slice(2),
  options: {
    workspace: { type: "string" },
    port: { type: "string" },
    hostname: { type: "string" },
  },
  strict: false,
  allowPositionals: true,
});

const baseConfig = loadConfig();
const config = {
  ...baseConfig,
  ...(typeof values.workspace === "string" && values.workspace
    ? { workspaceDir: values.workspace }
    : {}),
  ...(typeof values.port === "string" && Number(values.port) > 0
    ? { port: Number(values.port) }
    : {}),
};

const app = await startServer({
  config,
  hostname:
    typeof values.hostname === "string" && values.hostname
      ? values.hostname
      : "127.0.0.1",
  htmlIndex: index,
});

console.log(`🚀 Server running at ${app.url} (workspace: ${app.ctx.workspace.workspaceDir})`);

const shutdown = async () => {
  await app.stop();
  process.exit(0);
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
