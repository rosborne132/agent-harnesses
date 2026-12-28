import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import {
  checkLmStudio,
  configFromEnv,
  createLocalModels,
  PROVIDER_ID,
} from "@agent-harnesses/core";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { createRegistry, Harness } from "@earendil-works/pi-durable";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { type ChatIo, createRenderer, runChat } from "./chat.ts";
import { createExaSearch } from "./exa.ts";
import { createReasoner } from "./reasoner.ts";
import { Session } from "./session.ts";
import { TopicStore } from "./topics.ts";

const config = configFromEnv();
const health = await checkLmStudio(config);
if (health.problems.length > 0) {
  console.error(`${health.problems.join("\n")}\nFix: ${health.fix}`);
  process.exit(1);
}
const search = createExaSearch({ apiKey: process.env.EXA_API_KEY ?? "" });
const models = createLocalModels(config);
const model = models.getModel(PROVIDER_ID, config.modelId);
if (!model) throw new Error(`model ${config.modelId} is not registered`);

const writer = createReasoner(process.env);
console.log(
  writer
    ? `Writing with ${writer.model.id} (Google): your topic, answers and page notes are sent there.`
    : "GEMINI_API_KEY is not set: everything runs on the local model.",
);

const stateDir = process.env.AGENT_STATE_DIR || join(process.cwd(), ".agent-state");
mkdirSync(stateDir, { recursive: true });
const harness = await Harness.open(
  await openNodeSqliteStorage(join(stateDir, "research-learning.sqlite")),
  { models, registry: createRegistry() },
  context,
);

const readline = createInterface({ input: process.stdin, output: process.stdout });
const lines = readline[Symbol.asyncIterator]();
// Ctrl-C stops the running step; at the prompt it ends the chat.
let running: AbortController | undefined;
readline.on("SIGINT", () => {
  if (running) running.abort();
  else readline.close();
  running = undefined;
});

const io: ChatIo = {
  async ask(prompt) {
    running = undefined;
    process.stdout.write(prompt);
    const next = await lines.next();
    return next.done ? undefined : next.value;
  },
  print: (text) => console.log(text),
  signal: () => {
    running = new AbortController();
    return running.signal;
  },
};

const renderer = createRenderer(io.print);
const store = new TopicStore(harness, { provider: PROVIDER_ID, modelId: config.modelId });
const session = new Session({ models, model, writer, search, store, emit: renderer.emit });

try {
  await runChat({
    session,
    io,
    renderer,
    exportDir: join(process.cwd(), "exports"),
    // pnpm runs the app in its own directory; INIT_CWD is where the learner typed the command.
    baseDir: process.env.INIT_CWD,
    topic: process.argv.slice(2).join(" ").trim(),
  });
} finally {
  readline.close();
  await harness.close(context);
}
