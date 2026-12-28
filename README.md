# agent-harnesses

Monorepo of AI agent harnesses built on [`@earendil-works/pi-durable`](https://pi.dev) (experimental).
Each harness is its own app with its own storage, tools, and entry point. Shared pieces live in `packages/`.

## Layout

```
apps/
  hello-world/         basic workflow, for learning how pi-durable works
  research-learning/   terminal chat for learning a topic, one note per topic (v1, see its SPEC.md)
packages/              shared code, added when two apps need it (only core/ has any so far)
  core/                local model setup: LM Studio provider, config, health check
  ext-approvals/       beforeTool approval gate + signal wiring
  ext-project-ctx/     system-prompt section loading project conventions
  ext-artifacts/       write markdown / slides / images to an output dir
  ui-kit/              watch() -> render helpers
  mcp-kit/             generic MCP wrapper (submit / status / abort / approve)
```

## Setup

```bash
nvm use            # Node 22
pnpm install
cp .env.template .env
```

## Scripts

| Command             | What                                                                     |
| ------------------- | ------------------------------------------------------------------------ |
| `pnpm check`        | Biome check + Oxlint                                                     |
| `pnpm lint`         | Oxlint (incl. `local/max-file-tokens`, 5000-token file cap) + Biome lint |
| `pnpm format`       | Biome format (write)                                                     |
| `pnpm typecheck`    | `tsc --noEmit`                                                           |
| `pnpm test`         | Vitest                                                                   |
| `pnpm format:check` | Biome format (no write)                                                  |
| `pnpm validate`     | format:check, lint, typecheck, test: run before finishing a change       |

## Conventions

- Add to `packages/` only when two apps need it.
- Pin `@earendil-works/*` versions exactly, via the catalog in `pnpm-workspace.yaml`: the API changes between releases.
- Each app owns its state dir; never share a SQLite file between harnesses.
