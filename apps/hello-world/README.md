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

## Use from Claude Code (MCP)

`src/mcp.ts` is a stdio MCP server wrapping the same harness.

**In this repo:** `.mcp.json` at the repo root registers it as `hello-world`. Start `claude` from the repo root and approve the
project server when asked (Claude Code never runs a project-scoped server unapproved; check with `claude mcp list`).
The path in `.mcp.json` is relative, so Claude Code must be started from the repo root. State goes to `./.agent-state/`.

**From any other repo:** register it user-wide with an absolute path:

```bash
claude mcp add hello-world \
  -e AGENT_STATE_DIR=$HOME/.agent-harnesses/hello-world \
  -- node /ABSOLUTE/PATH/TO/agent-harnesses/apps/hello-world/src/mcp.ts
```

| Tool                | What                                                                                                          |
| ------------------- | ------------------------------------------------------------------------------------------------------------- |
| `hello_health`      | Is LM Studio up, is the model loaded, does the loaded context match `LMSTUDIO_CONTEXT_LENGTH`?                |
| `hello_submit_task` | Start a task (`prompt`, optional `taskId`). Returns `submissionId` at once. Refuses if the model isn't loaded |
| `hello_get_status`  | `queued`, `placed` (running), `done` + answer, `unanswered` + reason, `not_found`. `waitMs` up to 25000       |
| `hello_abort_task`  | Cancel a queued task or stop a running one                                                                    |

Notes:

- **Poll, don't block.** Submit returns immediately; call `hello_get_status` with `waitMs` until it settles.
- **One conversation per task id.** The same `taskId` returns the stored result without asking the model again.
- **Separate state file.** The MCP server uses `hello-world-mcp.sqlite`, not the CLI's `hello-world.sqlite`: only one process may write a storage.
- **Context mismatch.** LM Studio can auto-load the model at its default context (14244). Submit still works but returns a `warnings` entry; the fix command is in `hello_health`.
- **stdout is the protocol.** The server logs to stderr only.
- Live check against LM Studio: `pnpm --filter @agent-harnesses/hello-world mcp:smoke`.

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
