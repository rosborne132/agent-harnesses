# pi-durable cheat sheet

Condensed from the `@earendil-works/pi-durable` README. **Experimental: the API changes between releases.**
Names below come from that README, not from installed types. Once the package is installed, verify against
`node_modules/@earendil-works/pi-durable` and record confirmed paths in `.agents/docs/verified-api.md`.

Packages: `@earendil-works/pi-durable` (harness), `pi-ai` (model access), `chord` (document state), `pi-schema` (tool schemas).

## Mental model

- **Harness**: one open storage plus the machinery that runs agents on it. All changes are atomic commits; nothing is shown before it is stored.
- **Conversation**: a transcript of immutable **entries**. `harness.root(context, { agent })` creates/returns the root.
- **Document**: typed JSON state next to the transcript (`pi.agent`, `pi.live`, `pi.inbox`, `pi.usage`, or your own via `defineDoc`).
- **Task**: durable state machine that checkpoints every phase and resumes after a crash. Built-ins: `pi.generation` (model call), `pi.tool` (one per tool call).
- **Submission**: input you hand a conversation; `submit()` returns at once, `wait()` resolves `done` or `unanswered` (with a reason).
- **Extension**: named bundle of tools, system-prompt sections, hooks, wraps, tasks. Installed in a **registry**; conversations select extensions by name.
- **Context**: every async call takes a Chord `Context` (cancellation + telemetry span). `BACKGROUND_CONTEXT` never cancels.

## Minimal run

```typescript
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { createModels } from "@earendil-works/pi-ai/models";
import { openaiProvider } from "@earendil-works/pi-ai/providers/openai";
import { createRegistry, Harness, MemoryStorage } from "@earendil-works/pi-durable";

const models = createModels();
models.setProvider(openaiProvider()); // reads OPENAI_API_KEY
const harness = await Harness.open(
  new MemoryStorage(),
  { models, registry: createRegistry() },
  context,
);
const root = await harness.root(context, {
  agent: { model: { provider: "openai", modelId: "<model id>" } },
});
const submission = await root.submit(
  { type: "input", content: "Hello", requestId: "greeting-1" },
  context,
);
const settled = await submission.wait(context); // { status: "done" | "unanswered", ... }
await harness.close(context);
```

## Persistence and resume

- Storage: `MemoryStorage` (nothing kept), `openNodeSqliteStorage(file)` (`.../storage/sqlite/node`, use this by default), `openNodeJsonlStorage` (whole history in memory), IndexedDB, Cloudflare DO SQLite.
- After reopening storage call `harness.resume()` to continue unfinished work. `submit()`/`wait()` also start the scheduler.
- `requestId` makes `submit()` idempotent: a retry returns the existing submission. `harness.submission(id)` reacquires one.
- One process writes a storage at a time. Viewers use `readOnly: true`.
- A crash mid model request counts as a failed attempt and is retried; `settings.restartLimit` (default 5) ends crash loops.

## Extensions, tools, hooks

```typescript
const tool = defineTool({
  name: "count",
  description: "Count from 1 to n",
  parameters: obj({ n: num() }), // pi-schema
  replay: "safe", // rerun after crash only if declared safe; otherwise model gets an `interrupted` error
  execute: async (args, api, ctx) => ({ output: [{ type: "text", text: "..." }] }),
});
registry.install(
  defineExtension({ name: "mine", sections: [section("preamble", () => "...")], tools: [tool] }),
);
```

- `CodingTools` from `.../tools` gives `read`, `write`, `edit`, `bash`; they need an `env` (`NodeExecutionEnv({ cwd })` from `.../env/node`) passed to `Harness.open`.
- Hooks: `hook(ToolTask, { beforeTool, afterTool })`, `hook(GenerationTask, { beforeRequest, afterResponse, onYield, afterTools, afterRun, onRunEnd })`.
- `beforeTool` can `{ block }` or `{ sleep }` (approval gate: park until a signal arrives).
- `afterRun` returns `hookTask()` tasks (e.g. run tests after edits). `onYield` tasks can send the agent back to work (reviews).
- Tools can park (`{ kind: "sleep" | "wait", ... }`) to wait on webhooks/people without holding a process. Memoize idempotency keys with `api.memo`.
- Per-conversation config: `root.configure({ model, tools, extensions, modelTools, instructions, cwd, maxTurns, compaction })`.

## Conversation control

- Busy handling on `submit`: default follow-up; `whenBusy: "steer"` joins the run; `"reject"` throws `ConversationBusy`; `whenIdle: "reject"` throws `ConversationIdle`.
- `root.abort(context)` stops work. `root.reset(note?)` new context. `root.compact(instructions?)` summarizes. `root.fork(entryId)`.
- `{ type: "continue" }` resumes a failed run (check `docs["pi.live"].runFailure`).
- Signals: `defineSignal`, `harness.signal(taskId, Signal, key, value, context)` delivers outside input to a sleeping task. Nothing authenticates senders: do it in the host.

## Watching (for UIs)

`await root.watch(context)` gives `watch.value` (windowed `entries` + `docs`) and `watch.start(cb)` for each commit (`call.kind === "value"`). `docs["pi.live"]` holds streaming partial answers and tool output; `pi.usage` holds spend. Partial output commits at most every ~100 ms. Use `ConversationTranscript` for "load earlier"/gap handling.

## Gotchas

- Pin exact versions of every `@earendil-works/*` package.
- A task phase reruns from its top after a restart: put post-wait work in the next phase, keep needed state in the checkpoint.
- Errors: a storage error ends the Harness (reopen to recover); a throwing tool/hook only fails its own unit.
- Section or tool changes mid-conversation can break the provider prompt-cache prefix; keep sections stable.
- Use the faux provider in tests, never real model calls.
- Docs and examples: `test/examples/*` and `docs/spec.md` in `github.com/earendil-works/pi` (`packages/durable`).
