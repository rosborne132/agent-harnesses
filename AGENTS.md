# AGENTS.md

Monorepo of pi-durable agent harnesses. pnpm workspaces, Node 22, TypeScript (ESM).

## Layout

- `apps/<name>`: one harness per app, own entry point and storage.
- `packages/<name>`: shared extensions/kits. Add only when two apps need it.

## Validating your work

After every change, run `pnpm validate` (format check, lint, typecheck, tests) and fix every failure before reporting the work as done.

- Fix the code, not the checks: never loosen lint rules, limits, or tests to get a pass.
- Add or update unit tests for new or changed logic.
- `pnpm format` auto-fixes formatting. `pnpm check` is a quick Biome + Oxlint pass while iterating.
- In your final report, list which checks ran and their results. If one couldn't run, say so.

## Reference docs

- `.agents/docs/pi-durable.md`: pi-durable cheat sheet. Read before writing harness code.
- `.agents/docs/verified-api.md`: pi API names confirmed against installed types. Prefer over memory and over `pi-durable.md`.
- `.agents/docs/local-models.md`: local model setup (LM Studio `qwen/qwen3.5-9b`, not Ollama). Read before choosing or wiring a model.
- `.agents/docs/decisions.md`: architecture decisions already made.
- `.agents/docs/gotchas.md`: environment and repo traps (sha256 remote, broken Intel binaries).

## Rules

- `@earendil-works/*` is experimental: pin exact versions, verify API names against installed types, not memory.
- Never commit `.env` or `*.sqlite`. Secrets come from env vars; see `.env.template`.
- MCP servers: stdout is the protocol channel. Log to stderr only.
- Tools that run commands or write files must stay inside the conversation `cwd`; gate risky ones with an approval hook.
- Biome formats; Oxlint lints. Don't add ESLint/Prettier.
- Local model: develop against `qwen/qwen3.5-9b` in LM Studio (`http://localhost:1234/v1`). Don't use Ollama. See `.agents/docs/local-models.md`.
- Tests (Vitest) sit beside source as `*.test.ts`. Use pi-ai's faux provider, not real model calls.
