import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { parseArgs, reusedWarning, wasReused } from "./cli.ts";
import { answerText, openHarness } from "./harness.ts";
import { configFromEnv, createLocalModels, PROVIDER_ID } from "@agent-harnesses/core";

const { prompt, requestId, explicitRequestId } = parseArgs(process.argv.slice(2));
if (!prompt) {
  console.error('usage: pnpm --filter @agent-harnesses/hello-world start [--fresh] "your prompt"');
  process.exit(2);
}

const config = configFromEnv();
const stateDir = process.env.AGENT_STATE_DIR || join(process.cwd(), ".agent-state");
mkdirSync(stateDir, { recursive: true });

const storage = await openNodeSqliteStorage(join(stateDir, "hello-world.sqlite"));
const { harness, root } = await openHarness(storage, createLocalModels(config), {
  provider: PROVIDER_ID,
  modelId: config.modelId,
});

try {
  // requestId makes a retried identical run find the same submission instead of asking twice.
  const submission = await root.submit({ type: "input", content: prompt, requestId }, context);
  const { status } = await submission.status(context);
  if (explicitRequestId && wasReused(status)) console.error(reusedWarning(requestId, status));
  const settled = await submission.wait(context);
  console.log(await answerText(root, settled));
  const usage = await harness.usage(context);
  console.error("usage:", JSON.stringify(usage.models));
} finally {
  await harness.close(context);
}
