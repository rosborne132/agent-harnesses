# AGENTS.md

Monorepo of pi-durable agent harnesses. pnpm workspaces, Node 22, TypeScript (ESM).

## Layout

- `apps/<name>`: one harness per app, own entry point and storage.
- `packages/<name>`: shared extensions/kits. Add only when two apps need it.

## Commands

- `pnpm check` (Biome + Oxlint), `pnpm typecheck`, `pnpm test`.
- Run all three before finishing a change.

## Rules

- `@earendil-works/*` is experimental: pin exact versions, verify API names against installed types, not memory.
- Never commit `.env` or `*.sqlite`. Secrets come from env vars; see `.env.template`.
- MCP servers: stdout is the protocol channel. Log to stderr only.
- Tools that run commands or write files must stay inside the conversation `cwd`; gate risky ones with an approval hook.
- Biome formats; Oxlint lints. Don't add ESLint/Prettier.
- Tests (Vitest) sit beside source as `*.test.ts`. Use pi-ai's faux provider, not real model calls.
