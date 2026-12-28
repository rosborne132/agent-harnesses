# Local models

Goal: run harness tasks on local models where possible. A local server is just a custom `pi-ai` provider, so
pi-durable (which takes a pi-ai `Models`) uses it like any other. Verified 2026-12-26 with `@earendil-works/pi-ai@1.12.0`
(see "Smoke test results"). **Not yet verified: a full pi-durable `Harness` on a local model.**

## Decision

Develop harnesses against **`qwen/qwen3.5-9b` served by LM Studio** (`http://localhost:1234/v1`). **Do not use Ollama.**
Ollama stays installed but unused: don't point code, tests, docs examples, or defaults at it. Setup and checks are in
"Using the LM Studio server" below.

## Using the LM Studio server

Start it before running a harness, then **always check what is loaded and its context length**: the context is a
load-time setting, and `contextWindow` in the pi-ai model must match it.

```bash
LMS=~/.lmstudio/bin/lms
$LMS server status                                                # is the server up (port 1234)?
$LMS server start                                                 # start it if not
$LMS load qwen/qwen3.5-9b --yes --context-length 32768            # load the model with an explicit context
$LMS ps                                                           # CHECK: model id, status, CONTEXT column
curl -s localhost:1234/v1/models                                  # CHECK: the API lists qwen/qwen3.5-9b
```

Checklist before a run:

1. `lms ps` shows `qwen/qwen3.5-9b` loaded (and nothing else big).
2. Its CONTEXT matches `contextWindow` in the provider config (32768 above). If not, reload with `--context-length`
   or fix the config. A mismatch breaks compaction thresholds.
3. Ollama holds no model (`ollama ps` is empty). If it does: `ollama stop <name>`.
4. First request after loading is slow (cold start, ~110 s seen). Warm up with one short prompt before timing anything.

Useful commands:

- `lms ls`: downloaded models. `lms ps`: loaded models (identifier, size, context, parallel slots, TTL).
- `lms load <model> --identifier <name>` sets the API id; keep the default so config matches `GET /v1/models`.
- `lms load ... --ttl <seconds>` auto-unloads an idle model to free memory.
- `lms unload --all` and `lms server stop` when done. `unload` can hang; trust `lms ps`, not the command's exit.
- The 32768 context is a suggestion, not tested: the default load was 14244, and more context costs memory on a
  16 GB machine. Lower it if loading fails or the machine swaps.

## Machine

Apple M1 Pro, 16 GB unified memory. Practical ceiling is ~9B at Q4 with a modest context; `gemma-4-12b-it-mlx`
(12.75 GB) leaves almost nothing for the OS, the app, and the KV cache. One model at a time.

| Server                | Endpoint                    | Installed models                                                                       |
| --------------------- | --------------------------- | -------------------------------------------------------------------------------------- |
| LM Studio (**used**)  | `http://localhost:1234/v1`  | `qwen/qwen3.5-9b` (6 GB), `gemma-4-12b-it-mlx`, `text-embedding-nomic-embed-text-v1.5` |
| Ollama (**not used**) | `http://localhost:11434/v1` | `qwen3.5:4b` (3.4 GB); `OLLAMA_KEEP_ALIVE=-1` keeps it resident (~5 GB)                |

## Wiring the provider

Use `createProvider()` with `api: openAICompletionsApi()`; LM Studio speaks OpenAI chat completions.

```typescript
import { createModels, createProvider, type Model } from "@earendil-works/pi-ai";
import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy";

const model: Model<"openai-completions"> = {
  id: "qwen/qwen3.5-9b", // exact server model id (`GET /v1/models`)
  name: "Qwen3.5 9B (LM Studio)",
  api: "openai-completions",
  provider: "lmstudio",
  baseUrl: "http://localhost:1234/v1",
  reasoning: false, // see "Thinking"
  input: ["text", "image"], // LM Studio lists it as `vlm`; pi-ai drops images unless "image" is listed
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 32768, // must match the --context-length the model was loaded with (`lms ps`), not the model's max
  maxTokens: 4096,
  samplingParams: { reasoning_effort: "none" }, // turns thinking off, see "Thinking"
  compat: { supportsDeveloperRole: false, supportsReasoningEffort: false },
};

const lmstudio = createProvider({
  id: "lmstudio",
  name: "LM Studio",
  baseUrl: "http://localhost:1234/v1",
  // A dummy key is REQUIRED. The README's `{ auth: {} }` fails in 1.12.0 with "No API key for provider".
  auth: { apiKey: { name: "LM Studio", resolve: async () => ({ auth: { apiKey: "local" } }) } },
  models: [model],
  api: openAICompletionsApi(),
});

const models = createModels();
models.setProvider(lmstudio); // pass `models` to Harness.open; agent model: { provider: "lmstudio", modelId: "qwen/qwen3.5-9b" }
```

Notes:

- `compat.supportsDeveloperRole: false` and `supportsReasoningEffort: false` avoid requests these servers reject.
- `createProvider` also accepts `fetchModels` to list models from the server dynamically (`models.refresh()`).
- Costs are 0, so `pi.usage` shows tokens but no spend.

## Smoke test results

Script: plain completion ("Reply with exactly: pong") then one tool call ("Use the add tool to compute 17 + 25").
Both servers were tested; only LM Studio is used.

| Model           | Server    | Plain      | Tool call                   | Notes                          |
| --------------- | --------- | ---------- | --------------------------- | ------------------------------ |
| qwen/qwen3.5-9b | LM Studio | ok, ~110 s | ok, `add {a:17,b:25}`, ~8 s | first call included cold start |
| qwen3.5:4b      | Ollama    | ok, ~8 s   | ok, `add {a:17,b:25}`, ~3 s | warm; for reference only       |

Qwen3.5 returned a `thinking` block even with `reasoning: false`: it thinks by default. Expect extra latency and tokens.

## Gotchas

- **Dummy `apiKey` required** (above). Check README claims against behavior.
- **Context window is the server's setting, not the model's.** Set `contextWindow` to the value passed to `lms load`,
  or pi-durable's compaction thresholds (`reserveTokens`, `keepRecentTokens`) fire at the wrong size. Tune with
  `settings.compaction.modelOverrides["lmstudio/qwen/qwen3.5-9b"]`.
- **Small models and tools.** The harness sends system prompt + tool definitions every turn. Keep the tool set small
  (`configure({ tools })` / `modelTools`), keep sections short, and set `maxTurns` to bound loops. Expect worse tool
  choice and argument errors than frontier models.
- **No prompt-cache savings.** Cost is latency, not dollars: prefill time grows with context.
- **Thinking.** `reasoning: false` does not stop Qwen3.5 thinking: on a note-taking prompt it used all 4096 output
  tokens and returned no text. Send `reasoning_effort: "none"` (`samplingParams` on the model). Verified 2026-12-26:
  `chat_template_kwargs: { enable_thinking: false }` had no effect.
- **Memory.** Ollama may still hold a resident model (~5 GB). Free it before loading the 9B: `ollama stop qwen3.5:4b`.
- **Timeouts/retries.** Cold loads take minutes. Raise `settings.stream.timeoutMs` and keep `settings.retry` modest.
- **Tests never use local models.** Use pi-ai's faux provider (see AGENTS.md); local models are for real runs only.

## Suggested use per task

| Task                                                      | Model                   |
| --------------------------------------------------------- | ----------------------- |
| Classify, extract, summarize, rename, simple tool routing | local `qwen/qwen3.5-9b` |
| Reading/note-taking subagents in `research-learning`      | local `qwen/qwen3.5-9b` |
| Planning, synthesis, hard multi-step tool use, code edits | hosted frontier model   |

Pattern: one harness, conversations configured per task (`root.configure({ model })`, subagents with a different
model). Register a local provider and a hosted provider on the same `Models`.

## Next steps

1. Run `hello-world` on `lmstudio/qwen/qwen3.5-9b` through a real `Harness`; record confirmed names in `verified-api.md`.
2. Add a `packages/core` helper (`localProvider({ id, baseUrl, models })`) once two apps need it.
3. Measure tool-call reliability over ~20 prompts before trusting the model for a task.
