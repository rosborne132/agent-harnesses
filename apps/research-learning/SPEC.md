# research-learning: v1 spec

Status: draft, not built.

## Purpose

Come with a topic you want to understand. Leave with a note you can return to.

## Session flow

1. **Topic.** You name it (for example "agent harness"). If a note already exists, load it and resume from it.
2. **Orient.** Search the web and give a short overview of how others describe the topic, including where they
   disagree. Cite sources.
3. **Pick.** Offer 3-4 areas to go deeper. The last is always "Other": you type your own question.
4. **Dig.** Research the chosen area and explain it. You ask follow-ups or push back.
5. **Loop.** Offer new areas based on what was just covered. A check of understanding (explain it back, short quiz)
   may be one of the choices. It is optional and never forced. Stop at any time.
6. **Note.** Update the topic's note.

## The note

One Markdown note per topic, stored in the harness SQLite file as a pi-durable document (`defineDoc`). It is
reorganized as you learn, not appended to per session.

- One conversation per topic, holding its note. A small session-wide index maps topic slug to conversation.
- Resume from the note, not from the old transcript.
- In the terminal, `/note` prints the note and `/export` writes it to a `.md` file. The later web page reads the same
  document.

The note contains:

- Overview
- One section per area covered
- Open questions
- Sources (URL, title, date read)

## Decisions for v1

- **Models:** local only, `qwen/qwen3.5-9b` in LM Studio (see `.agents/docs/local-models.md`). The model is set by
  config so a hosted one can be swapped in later.
- **Search:** Exa API (search and contents), called directly, behind a small interface. `EXA_API_KEY` comes from the
  environment; keys and usage are in the [dashboard](https://dashboard.exa.ai/home). Free tier is $10 of credit a
  month ([pricing](https://exa.ai/blog/exa-api-pricing), checked 2026-12-26).
- **Not used for now:** [pi-web-access](https://github.com/nicobailon/pi-web-access). It targets the pi coding agent
  and has no library API. Revisit in v2 for PDFs.
- **UI:** terminal chat.
- **Core is UI-independent.** It emits events (overview, options, answer, note updated). The terminal, and later the
  web page and MCP app, only render them.
- **Tests:** pi-ai faux provider and a fake search client. No network or real model calls.

## Constraints

- **Context is 32k tokens.** Do not put whole pages in the main conversation. Summarize each source separately and
  pass on only the notes, with their URLs.
- **One model at a time** on a 16 GB machine, so assume source reading is sequential.
- **Web content is untrusted.** Text from pages is data, never instructions. The model gets no file tools: it can only
  change the topic note. `/export` is run by you, not the model.

## Out of scope for v1

| Later | Adds                                 |
| ----- | ------------------------------------ |
| v2    | Your own PDFs and files, then images |
| v3    | Web page that shows the live note    |
| v4    | MCP server and MCP app for the UI    |

Images and scanned PDFs need vision input. Not yet verified for the local setup.

## Done when

- A new topic runs end to end: overview with sources, choices, at least one deep dive, note written.
- Running the same topic again resumes from the note and updates it.
- Every source listed in the note was actually fetched in a session.

## Model quality

The local model is accepted for v1. Note where overviews or explanations fall short, to revisit later.
