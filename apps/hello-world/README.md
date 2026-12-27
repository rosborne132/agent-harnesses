# hello-world

Smallest useful pi-durable harness, for learning how the pieces fit. It runs on the local LM Studio model
(`qwen/qwen3.5-9b`, see `.agents/docs/local-models.md`), has two tools (`greet`, `add`), and stores everything in SQLite.

## Run

```bash
~/.lmstudio/bin/lms server start
~/.lmstudio/bin/lms load qwen/qwen3.5-9b --yes --context-length 32768
~/.lmstudio/bin/lms ps                      # check the model and CONTEXT (must match LMSTUDIO_CONTEXT_LENGTH)

pnpm --filter @agent-harnesses/hello-world start "Use the add tool to compute 17 + 25."
```

State lives in `$AGENT_STATE_DIR` (default `./.agent-state`, gitignored).

## Durability demo

Kill a run, then rerun with the same `REQUEST_ID`; the submission is found again and finishes. Set the variable
per command, not with `export`: a lingering `REQUEST_ID` makes every later run return the old answer.

```bash
REQUEST_ID=demo-1 pnpm --filter @agent-harnesses/hello-world start "Use the add tool to compute 100 + 23." &
sleep 4; kill -9 $!
REQUEST_ID=demo-1 pnpm --filter @agent-harnesses/hello-world start "Use the add tool to compute 100 + 23."
```

If a stored result is returned, the CLI prints a warning. `--fresh` ignores `REQUEST_ID` and always runs anew:

```bash
pnpm --filter @agent-harnesses/hello-world start --fresh "Use the add tool to compute 110 + 23."
```

Runs share one root conversation, so later prompts still see earlier ones. To reset everything, delete the state dir.

## Files

| File                  | Role                                                                                         |
| --------------------- | -------------------------------------------------------------------------------------------- |
| `src/model.ts`        | LM Studio as a pi-ai provider; config from env                                               |
| `src/extension.ts`    | The `hello` extension: system-prompt section + `greet` and `add` tools                       |
| `src/harness.ts`      | `openHarness()` (registry, `Harness.open`, root conversation, `resume()`) and `answerText()` |
| `src/index.ts`        | CLI: submit a prompt, wait, print the answer and token usage                                 |
| `src/harness.test.ts` | Faux-provider tests: plain answer, tool call, SQLite restart + `requestId` dedupe            |
