# Decisions

Short log of choices already made. Don't relitigate without a new reason; add an entry when a decision changes.

## Separate harness per product

`hello-world` and `research-learning` are separate apps with their own entry point, storage, tools, and prompts.
Different deployment (UI vs MCP vs published), trust level, and failure policy. Within one app, use many
conversations and extensions instead of many harnesses.

## Share extensions, not harnesses

Reusable code goes in `packages/` as extensions/kits. Promote only when two apps need it; don't build `packages/*`
speculatively (they're empty placeholders today).

## pnpm workspaces

Chosen over npm for strict `node_modules`, `--filter`, and a version catalog in `pnpm-workspace.yaml` to pin
`@earendil-works/*` in one place. Pinned via `packageManager` in `package.json`.

## Biome formats, Oxlint lints

No ESLint or Prettier. Local rules are written as Oxlint JS plugins (`tools/oxlint-plugin`), not ESLint plugins.
Oxlint's JS plugin API is experimental.

## File size cap as a lint rule

`local/max-file-tokens` fails JS/TS files over ~5000 estimated tokens (chars / 4) so files stay readable in one
agent read. Fix by splitting files, not raising the limit.

## `pnpm validate` is the gate

Format check, lint, typecheck, tests. Required before work is reported done (see AGENTS.md).

## Node runs TypeScript directly

Node 22 strips types natively, so scripts and entry points run as `node file.ts`. No build step until publishing.
Publishing an app as an npm package will need a compile step.

## SQLite for storage

`openNodeSqliteStorage` per app, in a state dir (`AGENT_STATE_DIR`, default `./.agent-state`). Never share one
SQLite file between harnesses. JSONL keeps all history in memory: avoid for long-running agents.

## Build order

1. `hello-world`: learn the API end to end, record verified names in `.agents/docs/verified-api.md`.
2. `research-learning`: UI-driven back-and-forth with notes as output.
   Extract shared packages and the `new-harness` skill only after both exist.

## MCP exposure is a wrapper

Expose a harness to Claude Code/Codex with a thin MCP server (`submit_task` returns at once; poll `get_status`).
stdout is the protocol channel: log to stderr only. Wrapper will live in `packages/mcp-kit` once needed.

## Local model for development: LM Studio `qwen/qwen3.5-9b`

Harnesses are developed against `qwen/qwen3.5-9b` served by LM Studio. Ollama is not used. Unit tests still use
the faux provider. Details and setup: `.agents/docs/local-models.md`.

## research-learning orchestrates model calls in code

The session flow calls the model directly (`completeSimple`) for summaries and explanations, and uses pi-durable for
storage (one conversation and note document per topic). A small local model is more predictable with fixed steps than
with tools. The cost: a killed process loses the step in progress, and no transcript is kept.

## `packages/core` holds the local model setup

Both apps need the LM Studio provider and health check, so they moved there.
