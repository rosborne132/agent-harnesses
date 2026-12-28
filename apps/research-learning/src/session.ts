/** The learning loop for one topic. Knows nothing about the UI: it only emits events. */
import { complete, type Llm } from "./llm.ts";
import { type Note, renderNote } from "./note.ts";
import {
  AREAS_PROMPT,
  EXPLAIN_PROMPT,
  FEEDBACK_PROMPT,
  linkCitations,
  OVERVIEW_PROMPT,
  parseAreas,
  sourcesBlock,
} from "./prompts.ts";
import type { SearchClient } from "./search.ts";
import { type SourceNote, summarizePages } from "./summarize.ts";
import type { OpenedTopic, TopicStore } from "./topics.ts";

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
    this.#lastAnswer = note.sections.at(-1)?.body ?? note.overview;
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
    await this.#save(sources, { overview: linkCitations(text, sources) });
    this.#answered("Overview", text, sources);
    await this.suggest(signal);
  }

  /** Research and explain an area or the learner's own question. */
  async dig(question: string, signal?: AbortSignal): Promise<void> {
    const { title } = this.#opened();
    const sources = await this.#research(title, `${title}: ${question}`, signal);
    const text = await this.#write(
      EXPLAIN_PROMPT,
      // The last answer lets follow-ups like "why?" make sense.
      `Topic: ${title}\nPrevious explanation: ${this.#lastAnswer.slice(0, 1500)}\nQuestion: ${question}`,
      sources,
      signal,
    );
    const body = linkCitations(text, sources);
    await this.#save(sources, { sections: [{ title: question, body }] });
    this.#answered(question, text, sources);
    await this.suggest(signal);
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
    this.#status(`Reading ${pages.length} pages...`);
    const { models, model } = this.#deps;
    const { notes, skipped } = await summarizePages(pages, { models, model, topic, signal });
    if (skipped.length > 0) this.#status(`Skipped ${skipped.length} pages.`);
    if (notes.length === 0) {
      const reasons = [...new Set(skipped.map((entry) => entry.reason))].join("; ");
      throw new Error(`No usable sources for "${query}". ${reasons}`);
    }
    return notes;
  }

  async #write(system: string, request: string, sources: SourceNote[], signal?: AbortSignal) {
    this.#status("Writing...");
    return complete(this.#writer, system, `${request}\n\n${sourcesBlock(sources)}`, signal);
  }

  async #save(sources: SourceNote[], update: Parameters<TopicStore["update"]>[1]): Promise<void> {
    const { conversationId } = this.#opened();
    const readDate = this.#deps.today?.() ?? localDate();
    await this.#deps.store.update(conversationId, update);
    await this.#deps.store.recordSources(
      conversationId,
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
