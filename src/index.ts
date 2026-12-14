import { parseArgs } from "node:util";
import pkg from "../package.json";
import index from "./index.html";
import { loadConfig } from "./server/config";
import { startServer } from "./server/server";

const { values } = parseArgs({
  args: Bun.argv.slice(2),
  options: {
    workspace: { type: "string" },
    port: { type: "string" },
    hostname: { type: "string" },
    help: { type: "boolean", short: "h" },
    version: { type: "boolean", short: "v" },
  },
  strict: false,
  allowPositionals: true,
});

if (values.help) {
  console.log(`${pkg.name} v${pkg.version}

Usage:
  show-motion-ai [--workspace <dir>] [--port <number>] [--hostname <addr>]

Options:
  --workspace <dir>   Workspace directory (default: ./workspace or WORKSPACE_DIR)
  --port <number>     HTTP listen port (default: 23230, range fallback to 23240)
  --hostname <addr>   Bind hostname (default: 127.0.0.1)
  -v, --version       Print version
  -h, --help          Show this help message`);
  process.exit(0);
}

if (values.version) {
  console.log(pkg.version);
  process.exit(0);
}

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
  htmlBaseDir: import.meta.dir,
});

console.log(`🚀 Server running at ${app.url} (workspace: ${app.ctx.workspace.workspaceDir})`);

const shutdown = async () => {
  await app.stop();
  process.exit(0);
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
