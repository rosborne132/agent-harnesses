# Gotchas

Traps in this repo and on the dev machine (Apple Silicon Mac, Darwin).

## GitHub repo is sha256

`rosborne132/agent-harnesses` is a sha256 repo, so the local repo was created with
`git init --object-format=sha256`. A sha1 local repo can't push to it (`the receiving end does not support this
repository's hash algorithm`). Commit IDs are 64 hex chars. Some tools and older git clients handle sha256 poorly.
Never `git init` over it again without `--object-format=sha256`.

## Broken Intel binaries on PATH

`/usr/local/bin/git`, the pyenv `python3`, and the Homebrew under `/usr/local` are x86_64 and fail with
`Bad CPU type in executable` (spawn error -86 from Node). Working replacements:

- git: `/usr/bin/git` (Apple Git).
- Python: avoid; use Node for scripted edits.
- Homebrew: not usable; install CLIs from official release binaries (`gh` lives in `~/.local/bin`).
  If a spawned `git` fails from Node, call `/usr/bin/git` explicitly.

## Git push uses SSH

`origin` is `git@github.com:rosborne132/agent-harnesses.git`; HTTPS prompts for a username and fails in this
non-interactive shell. `gh` is authenticated for API use.

## pnpm install

pnpm is installed globally with `npm i -g pnpm` (the Corepack shim was broken for the pinned version).
Use `pnpm`, not `npm`, in this repo.

## Lint, format, and the token rule

- Biome and Oxlint both run; `pnpm format` fixes Biome issues.
- The `local/max-file-tokens` rule only sees JS/TS files. Docs and JSON aren't covered, so keep them short anyway.
- Oxlint JS plugins are experimental; a version bump can break `tools/oxlint-plugin`. Its integration test shells out
  to `pnpm exec oxlint`, so run tests through pnpm.

## pi-durable

- Experimental API. Don't trust remembered names; check installed types (`.agents/docs/verified-api.md`).
- Model IDs in docs/examples (e.g. `gpt-6-sol`) may not exist for your provider/key. Confirm against the provider.
- After reopening storage you must call `harness.resume()` or unfinished work stays pending.
- MCP wrappers: stdout is the protocol channel; any stray `console.log` corrupts it. Log to stderr.
- State lives in `.agent-state/` (gitignored). Delete it to reset a harness; never commit `*.sqlite`.
