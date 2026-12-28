import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { openHarness } from "./harness.ts";
import { checkLmStudio } from "@agent-harnesses/core";
import { createMcpServer } from "./mcp-server.ts";
import { configFromEnv, createLocalModels, PROVIDER_ID } from "@agent-harnesses/core";
import { TaskService } from "./tasks.ts";

// stdout is the MCP protocol channel: everything human-readable goes to stderr.
const config = configFromEnv();
const stateDir = process.env.AGENT_STATE_DIR || join(process.cwd(), ".agent-state");
mkdirSync(stateDir, { recursive: true });

const storage = await openNodeSqliteStorage(join(stateDir, "hello-world-mcp.sqlite"));
const model = { provider: PROVIDER_ID, modelId: config.modelId };
const { harness } = await openHarness(storage, createLocalModels(config), model);
const server = createMcpServer({
  service: new TaskService(harness, model),
  health: () => checkLmStudio(config),
});

let closing = false;
async function shutdown(): Promise<void> {
  if (closing) return;
  closing = true;
  await server.close().catch(() => undefined);
  await harness.close(context).catch(() => undefined);
  process.exit(0);
}
process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
process.stdin.on("close", () => void shutdown());

await server.connect(new StdioServerTransport());
console.error(`[hello-world mcp] ready; state in ${stateDir}, model ${config.modelId}`);
