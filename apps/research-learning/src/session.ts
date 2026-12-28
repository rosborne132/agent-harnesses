/** The learning loop for one topic. Knows nothing about the UI: it only emits events. */
import { readDocument } from "./files.ts";
import { complete, type Llm } from "./llm.ts";
import { type Note, renderNote } from "./note.ts";
import {
  AREAS_PROMPT,
  citedOnly,
  EXPLAIN_PROMPT,
  FEEDBACK_PROMPT,
  linkCitations,
  NOT_COVERED,
  OVERVIEW_PROMPT,
  parseAreas,
  REVIEW_PROMPT,
  sourcesBlock,
} from "./prompts.ts";
import type { SearchClient } from "./search.ts";
import { type SourceNote, summarizePages } from "./summarize.ts";
import { MAX_FILE_PARTS, type OpenedTopic, type TopicStore } from "./topics.ts";
import { transcribe } from "./vision.ts";

export interface SourceRef {
  url: string;
  title: string;
}

export type SessionEvent =
  | { type: "status"; text: string }
  | { type: "answer"; title: string; text: string; sources: SourceRef[] }
  | { type: "options"; areas: string[] }
  | { type: "feedback"; text: string }
  | { type: "noteUpdated"; worthReading?: SourceRef };

/** `models` and `model` read the pages; `writer`, when given, does everything else. */
export interface SessionDeps extends Llm {
  writer?: Llm;
  search: SearchClient;
  store: TopicStore;
  emit(event: SessionEvent): void;
  today?: () => string;
}

/** Today as YYYY-MM-DD in the learner's time zone. */
function localDate(): string {
  return new Date().toLocaleDateString("en-CA");
}

export class Session {
  readonly #deps: SessionDeps;
  #topic: OpenedTopic | undefined;
  #lastAnswer = "";

  constructor(deps: SessionDeps) {
    this.#deps = deps;
  }

  async open(name: string): Promise<{ title: string; hasOverview: boolean }> {
    this.#topic = await this.#deps.store.open(name);
    const note = await this.#note();
    const last = note.sections.at(-1)?.body ?? note.overview;
    // Link targets stay here: a file's URL holds its path, and this text goes to the writer.
    this.#lastAnswer = last.replaceAll(/\[(\[\d+\])\]\([^)]*\)/g, "$1");
    return { title: this.#topic.title, hasOverview: note.overview !== "" };
  }

  async markdown(): Promise<string> {
    return renderNote(await this.#note());
  }

  get slug(): string {
    return this.#opened().slug;
  }

  async setInMyWords(text: string): Promise<void> {
    await this.#deps.store.setInMyWords(this.#opened().conversationId, text);
    this.#deps.emit({ type: "noteUpdated" });
  }

  /** First look at a new topic. `known` is what the learner says they already know. */
  async orient(known: string, signal?: AbortSignal): Promise<void> {
    const { title } = this.#opened();
    const sources = await this.#research(title, `What is ${title}?`, signal);
    const text = await this.#write(
      OVERVIEW_PROMPT,
      `Topic: ${title}\nThe learner already knows: ${known || "(did not say)"}`,
      sources,
      signal,
    );
    await this.#deps.store.update(this.#opened().conversationId, {
      overview: linkCitations(text, sources),
    });
    await this.#recordSources(sources);
    this.#answered("Overview", text, sources);
    await this.suggest(signal);
  }

  /**
   * Explain an area or the learner's own question, from the pages already read when they cover it and from a new
   * web search when they do not.
   */
  async dig(question: string, signal?: AbortSignal): Promise<void> {
    const { title } = this.#opened();
    // The last answer lets follow-ups like "why?" make sense.
    const request = `Topic: ${title}\nPrevious explanation: ${this.#lastAnswer.slice(0, 1500)}\nQuestion: ${question}`;
    let answer = await this.#fromReviewed(request, signal);
    if (!answer) {
      const sources = await this.#research(title, `${title}: ${question}`, signal);
      const text = await this.#write(EXPLAIN_PROMPT, request, sources, signal);
      await this.#recordSources(sources);
      answer = { text, sources };
    }
    const { text, sources } = answer;
    const body = linkCitations(text, sources);
    await this.#deps.store.update(this.#opened().conversationId, {
      sections: [{ title: question, body }],
    });
    this.#answered(question, text, sources);
    await this.suggest(signal);
  }

  /** Takes notes on one of the learner's own files, so questions can be answered from it. */
  async addFile(path: string, signal?: AbortSignal): Promise<void> {
    const { title, conversationId } = this.#opened();
    const { models, model } = this.#deps;
    const document = await readDocument(path, {
      // Pictures are only ever shown to the local model.
      transcribe: (jpeg) => transcribe({ models, model }, jpeg, signal),
      onStatus: (text) => this.#status(text),
      signal,
    });
    for (const warning of document.warnings) this.#status(warning);
    const parts = document.parts.slice(0, MAX_FILE_PARTS);
    if (parts.length < document.parts.length) {
      this.#status(
        `${document.name} is long: reading the first ${parts.length} of ${document.parts.length} parts.`,
      );
    }
    this.#status(`Reading ${document.name} (${parts.length} parts)...`);
    const { notes, skipped } = await summarizePages(parts, { models, model, topic: title, signal });
    if (notes.length === 0) {
      const reasons = [...new Set(skipped.map((entry) => entry.reason))].join("; ");
      throw new Error(`Nothing about "${title}" was noted in ${document.name}. ${reasons}`);
    }
    if (skipped.length > 0) this.#status(`Skipped ${skipped.length} parts.`);
    const dropped = await this.#deps.store.addFile(conversationId, document.url, notes);
    if (dropped.length > 0) this.#status(`Made room by dropping notes on: ${dropped.join(", ")}`);
    await this.#recordSources(notes);
    const sent = this.#deps.writer ? " Its notes are sent to the hosted writer." : "";
    this.#status(`Added ${document.name}. Ask a question about it.${sent}`);
    this.#deps.emit({ type: "noteUpdated" });
  }

  /** Offers areas to go into next, and keeps them as the note's open questions. */
  async suggest(signal?: AbortSignal): Promise<void> {
    const note = await this.#note();
    const covered = note.sections.map((section) => section.title).join("; ");
    const reply = await complete(
      this.#writer,
      AREAS_PROMPT,
      `Topic: ${note.topic}\nAlready covered: ${covered || "(nothing)"}\nLatest: ${this.#lastAnswer.slice(0, 1500)}`,
      signal,
    );
    const areas = parseAreas(reply);
    await this.#deps.store.update(this.#opened().conversationId, { openQuestions: areas });
    this.#deps.emit({ type: "options", areas });
  }

  async explainBack(explanation: string, signal?: AbortSignal): Promise<void> {
    const text = await complete(
      this.#writer,
      FEEDBACK_PROMPT,
      `Reference:\n${this.#lastAnswer}\n\nLearner's explanation:\n${explanation}`,
      signal,
    );
    this.#deps.emit({ type: "feedback", text });
  }

  #opened(): OpenedTopic {
    if (!this.#topic) throw new Error("No topic is open.");
    return this.#topic;
  }

  get #writer(): Llm {
    return this.#deps.writer ?? this.#deps;
  }

  #note(): Promise<Readonly<Note>> {
    return this.#deps.store.read(this.#opened().conversationId);
  }

  #status(text: string): void {
    this.#deps.emit({ type: "status", text });
  }

  async #research(topic: string, query: string, signal?: AbortSignal): Promise<SourceNote[]> {
    this.#status("Searching the web...");
    const pages = await this.#deps.search.search(query, { signal });
    // A page noted before is not read again: notes are about the topic, not about one question.
    const stored = await this.#deps.store.reviewed(this.#opened().conversationId);
    const known = new Map(stored.map((note) => [note.url, note]));
    const unread = pages.filter((page) => !known.has(page.url));
    const reused = pages.length - unread.length;
    this.#status(
      `Reading ${unread.length} pages...${reused > 0 ? ` (${reused} already noted)` : ""}`,
    );
    const { models, model } = this.#deps;
    const summaries = await summarizePages(unread, { models, model, topic, signal });
    const { skipped } = summaries;
    for (const note of summaries.notes) known.set(note.url, note);
    // Keeps the search ranking.
    const notes = pages.flatMap((page) => known.get(page.url) ?? []);
    if (skipped.length > 0) this.#status(`Skipped ${skipped.length} pages.`);
    if (notes.length === 0) {
      const reasons = [...new Set(skipped.map((entry) => entry.reason))].join("; ");
      throw new Error(`No usable sources for "${query}". ${reasons}`);
    }
    await this.#deps.store.remember(this.#opened().conversationId, notes);
    return notes;
  }

  /** An answer from the pages already read, or `undefined` when there are none or they do not cover it. */
  async #fromReviewed(request: string, signal?: AbortSignal) {
    const reviewed = await this.#deps.store.reviewed(this.#opened().conversationId);
    if (reviewed.length === 0) return undefined;
    this.#status("Checking the sources already read...");
    const reply = await complete(
      this.#writer,
      REVIEW_PROMPT,
      `${request}\n\n${sourcesBlock(reviewed)}`,
      signal,
    );
    const cited = citedOnly(reply, reviewed);
    // An answer that cites nothing did not come from the sources.
    if (reply.includes(NOT_COVERED) || cited.sources.length === 0) return undefined;
    return cited;
  }

  async #write(system: string, request: string, sources: SourceNote[], signal?: AbortSignal) {
    this.#status("Writing...");
    return complete(this.#writer, system, `${request}\n\n${sourcesBlock(sources)}`, signal);
  }

  /** Only for sources just read, so the note's "read" dates stay true. */
  async #recordSources(sources: SourceNote[]): Promise<void> {
    const readDate = this.#deps.today?.() ?? localDate();
    await this.#deps.store.recordSources(
      this.#opened().conversationId,
      sources.map(({ url, title }) => ({ url, title, readDate })),
    );
  }

  #answered(title: string, text: string, sources: SourceNote[]): void {
    this.#lastAnswer = text;
    const refs = sources.map(({ url, title: name }) => ({ url, title: name }));
    this.#deps.emit({ type: "answer", title, text, sources: refs });
    // Search results are ranked, so the first usable one is the one to suggest.
    this.#deps.emit({ type: "noteUpdated", worthReading: refs[0] });
  }
}
