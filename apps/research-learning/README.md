# research-learning

Terminal chat that helps you learn a topic: it searches the web and reads your files, explains with sources, and keeps one note per topic.
Design, scope and progress: [SPEC.md](SPEC.md).

## Run

Needs LM Studio with `qwen/qwen3.5-9b` loaded (see `.agents/docs/local-models.md`) and `EXA_API_KEY` in the root
`.env`.

With `GEMINI_API_KEY` set, `REASONING_MODEL` (default `gemini-4-hydrogen`) writes the overview, explanations, area
suggestions and explain-back feedback; the local model still reads pages. Your topic, what you say you know or
explain back, and the page notes are sent to Google. On the free tier Google uses them to improve its products.
Without a key everything is local.

The Google agent project is managed in [Google AI Studio](https://aistudio.google.com/projects).

```bash
pnpm --filter @agent-harnesses/research-learning start "agent harness"
```

Pick a numbered area or type a question. `/add PATH` learns from your own PDF, text
file or image (`.png`, `.jpg`, `.webp`). Images and scanned pages are read by the local model; with the Gemini writer,
the notes on your files are sent to Google. `e` explains the last answer back, `/mine TEXT` writes your own section,
`/note` shows the note, `/export` writes it to `exports/`, `/quit` leaves. Ctrl-C stops a running step.

Notes are stored in `.agent-state/research-learning.sqlite` (or `AGENT_STATE_DIR`), which git ignores.

A new topic costs one Exa search for the overview. An area or question is answered from the pages already read when
they cover it, and costs another search only when they do not.

## How it works

| File           | Role                                                        |
| -------------- | ----------------------------------------------------------- |
| `session.ts`   | The learning loop. Emits events, knows nothing about the UI |
| `chat.ts`      | Terminal UI                                                 |
| `summarize.ts` | Turns each fetched page into short notes                    |
| `topics.ts`    | One conversation and note document per topic                |
| `exa.ts`       | Web search behind the `SearchClient` interface              |
| `files.ts`     | Reads your own files in parts                               |
| `vision.ts`    | Turns images and scanned pages into text                    |
| `note.ts`      | The note's shape, allowed changes and Markdown form         |
| `prompts.ts`   | Writing prompts, citation links, area parsing               |
| `reasoner.ts`  | The optional hosted writer                                  |
| `index.ts`     | Wires models, search and storage to the chat                |

Tests use a faux model and a fake search, so they need no network or LM Studio.
