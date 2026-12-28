# research-learning: v1 spec

Status (2026-12-27): v1 built, not yet judged on real topics. v2 (your own files and images) built,
not tested with real models. See [Progress](#progress).

## Progress

### Built

| Area                                                | Where                                   |
| --------------------------------------------------- | --------------------------------------- |
| Exa search and page reading, with a fake for tests  | `search.ts`, `exa.ts`, `fake-search.ts` |
| Per-page summaries by the local model               | `summarize.ts`                          |
| One conversation and note per topic, in SQLite      | `topics.ts`, `note.ts`                  |
| Session flow: overview, areas, dig, explain back    | `session.ts`, `prompts.ts`              |
| Terminal chat: `/note`, `/mine`, `/export`, `/quit` | `chat.ts`, `index.ts`                   |
| Optional hosted writer (Gemini 4 Hydrogen)          | `reasoner.ts`                           |
| Local model setup shared with hello-world           | `packages/core`                         |

| Follow-ups answered from sources already read | `session.ts`, `topics.ts` |
| v2: `/add` for your own `.pdf`, `.txt`, `.md` files | `files.ts`, `session.ts` |
| v2: images and scanned PDF pages, read locally | `vision.ts`, `files.ts` |

All five learning supports are in. The short quiz in step 5 is not built yet: deferred for now (2026-12-27).

### Checked with real services (2026-12-26, all local models)

- A new topic ran end to end on "agent harness": overview with cited sources, one deep dive, explain back, export.
- A return visit asked for recall, showed the note and offered new areas.
- That run took about 4 minutes for the overview, one dig and the feedback.

### Not yet checked

No test run since v2: it and source reuse are built, covered by automated tests only.

- The Gemini writer against Google's API: key, model access and free-tier limits.
- Updating a note with a new dig on a return visit (covered by tests only).
- Ctrl-C stopping a running step.
- Source reuse and `/add` with real models.
- How well `qwen/qwen3.5-9b` reads images and scans. LM Studio lists it as a vision model; no image has been sent.
- Whether citations support the claims they are attached to. One answer named a `hatch` package for Microsoft's
  framework that looks wrong and was not verified.

### Known weak spots

- Slow: pages are summarized one at a time.
- The local model overruns the word limits.
- A killed process loses the step in progress, and no transcript is kept (see `.agents/docs/decisions.md`).

### Next

1. Run 2-3 real topics with the Gemini writer and compare with the local notes, including one with your own files.
2. Fix what gets in the way.
3. Speed up the reading (see [Reading speed](#reading-speed)).

## Reading speed

Looked into on 2026-12-27, from LM Studio server logs of earlier runs; nothing was re-run.
Done since: a page already noted is not read again when a later search returns it.

- Five pages took about 100-115 s, one after another: 10-30 s each, apart from a first request of 39 s.
- About 60% of that is the model reading the page, the rest writing the notes.
- Summarizing pages at once barely helps (2026-12-27, qwen3.5-9b, 8 sample pages per run, one run each): 26.8 s a
  page one at a time (26.5 s on a repeat), 26.7 s with two at once, 23.5 s with four. Not built.

| Option                                        | Expected effect      | Cost or risk                      |
| --------------------------------------------- | -------------------- | --------------------------------- |
| Cut page text from 12,000 to 6,000 characters | Perhaps 30% faster   | Notes miss later content          |
| Read 3 pages instead of 5                     | About 40% faster     | Fewer sources                     |
| Summarize with the hosted model               | Probably much faster | Pages and files leave the machine |

## Purpose

Come with a topic you want to understand. Leave with a note you can return to.

## Session flow

1. **Topic.** You name it (for example "agent harness"). For a new topic, say what you already know about it. If a
   note exists, say what you remember before the note is shown, then resume from it.
2. **Orient.** Search the web and give a short overview of how others describe the topic, including where they
   disagree. Cite sources.
3. **Pick.** Offer 3-4 areas to go deeper. The last is always "Other": you type your own question.
4. **Dig.** Explain the chosen area from the sources already read; search the web again only if they do not cover it.
   You ask follow-ups or push back.
5. **Loop.** Offer new areas based on what was just covered. After a dig, "Explain it back" is one of the choices;
   the agent points out gaps. A short quiz may be offered too (not built yet). Stop at any time.
6. **Note.** Update the topic's note, and suggest one source worth reading yourself.

## Learning supports

Every one of these can be skipped, and none is ever forced.

| Support                             | Why                                                    |
| ----------------------------------- | ------------------------------------------------------ |
| Ask what you already know           | Fit the overview to your level                         |
| Recall before showing the note      | Retrieving it helps you keep it                        |
| Explain it back after a dig         | Finds gaps                                             |
| "In my words" note section          | The note shows what you understand, not only the model |
| Suggest one source to read yourself | Summaries alone tend to give shallower understanding   |

Based on a light review on 2026-12-26 (search summaries, not full papers):
[study techniques](https://www.aft.org/ae/fall2013/dunlosky),
[expertise reversal](https://www.uky.edu/~gmswan3/EDC608/Kalyuga2007_Article_ExpertiseReversalEffectAndItsI.pdf),
[LLM summaries vs. web search](https://pmc.ncbi.nlm.nih.gov/articles/PMC12560091/),
[AI tutor guardrails](https://chibe.upenn.edu/publications/generative-ai-without-guardrails-can-harm-learning-evidence-from-high-school-mathematics).

## The note

One Markdown note per topic, stored in the harness SQLite file as a pi-durable document (`defineDoc`). It is
reorganized as you learn, not appended to per session.

- One conversation per topic, holding its note. A small session-wide index maps topic slug to conversation.
- Resume from the note, not from the old transcript.
- The notes on pages already read are kept per topic (the latest 20), so follow-ups can reuse them on later visits.
- In the terminal, `/note` prints the note and `/export` writes it to a `.md` file. The later web page reads the same
  document.

The note contains:

- Overview
- One section per area covered
- In my words (only your text; the model never writes or rewrites it)
- Open questions
- Sources (URL, title, date read)

## Decisions for v1

- **Models:** `qwen/qwen3.5-9b` in LM Studio reads pages (see `.agents/docs/local-models.md`). Writing and feedback
  use `gemini-4-hydrogen` when `GEMINI_API_KEY` is set, and the local model otherwise (changed 2026-12-27).
- **Google project:** the Google agent project is managed in [Google AI Studio](https://aistudio.google.com/projects).
- **Search:** Exa API (search and contents), called directly, behind a small interface. `EXA_API_KEY` comes from the
  environment; keys and usage are in the [dashboard](https://dashboard.exa.ai/home). Free tier is $10 of credit a
  month ([pricing](https://exa.ai/blog/exa-api-pricing), checked 2026-12-26).
- **Not used for now:** [pi-web-access](https://github.com/nicobailon/pi-web-access). It targets the pi coding agent
  and has no library API. Revisit in v2 for PDFs.
- **UI:** terminal chat.
- **Core is UI-independent.** It emits events (status, answer, options, feedback, note updated). The terminal, and later the
  web page and MCP app, only render them.
- **Tests:** pi-ai faux provider and a fake search client. No network or real model calls.

## Constraints

- **Context is 32k tokens.** Do not put whole pages in the main conversation. Summarize each source separately and
  pass on only the notes, with their URLs.
- **One model at a time** on a 16 GB machine, so assume source reading is sequential.
- **Web content is untrusted.** Text from pages is data, never instructions. The model gets no file tools: it can only
  change the topic note. `/export` is run by you, not the model.

## v2: your own files

Built, not tested with real models.

- `/add PATH` takes one `.pdf`, `.txt`, `.md`, `.png`, `.jpg` or `.webp` file (up to 20 MB) into the open topic.
  You run it; the model gets no file access.
- The file is read in parts of up to 12,000 characters. The local model notes each part; only the notes are stored.
- Up to 20 file parts are kept per topic, apart from the 20 web pages. The oldest are dropped first.
- Questions are answered from file and web notes first, then by web search. PDF citations name the pages.
- PDF text comes from [unpdf](https://github.com/unjs/unpdf).
- With the Gemini writer, notes on your files are sent to Google.
- Images, and PDF pages that are scans (almost no text, mostly picture), are transcribed by the local model's vision.
  Pictures are never sent to Google. Up to 20 scanned pages per file.
- Not read: pictures and diagrams on PDF pages that also have text.

## Out of scope for v1

| Later | Adds                                 |
| ----- | ------------------------------------ |
| v2    | Your own PDFs and files, then images |
| v3    | Web page that shows the live note    |
| v4    | MCP server and MCP app for the UI    |

## Done when

- A new topic runs end to end: overview with sources, choices, at least one deep dive, note written.
- Running the same topic again resumes from the note and updates it.
- Every source listed in the note was actually fetched in a session.

## Model quality

The local model was accepted for v1, and a hosted writer was added as an option. Note where overviews or explanations
fall short, to revisit later.
