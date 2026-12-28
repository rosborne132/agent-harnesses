# research-learning

Terminal chat that helps you learn a topic: it searches the web, explains with sources, and keeps one note per topic.
Design and scope: [SPEC.md](SPEC.md).

## Run

Needs LM Studio with `qwen/qwen3.5-9b` loaded (see `.agents/docs/local-models.md`) and `EXA_API_KEY` in the root
`.env`.

```bash
pnpm --filter @agent-harnesses/research-learning start "agent harness"
```

Pick a numbered area or type a question. `e` explains the last answer back, `/mine TEXT` writes your own section,
`/note` shows the note, `/export` writes it to `exports/`, `/quit` leaves. Ctrl-C stops a running step.

Notes are stored in `.agent-state/research-learning.sqlite` (or `AGENT_STATE_DIR`), which git ignores.

A new topic costs one Exa search for the overview and one for each area or question.

## How it works

| File           | Role                                                        |
| -------------- | ----------------------------------------------------------- |
| `session.ts`   | The learning loop. Emits events, knows nothing about the UI |
| `chat.ts`      | Terminal UI                                                 |
| `summarize.ts` | Turns each fetched page into short notes                    |
| `topics.ts`    | One conversation and note document per topic                |
| `exa.ts`       | Web search behind the `SearchClient` interface              |
