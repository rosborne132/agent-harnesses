import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import {
  type ConversationId,
  configure,
  defineDoc,
  type Harness,
  type ModelRef,
} from "@earendil-works/pi-durable";
import {
  addSources,
  applyUpdate,
  emptyNote,
  type Note,
  type NoteSource,
  type NoteUpdate,
  topicSlug,
} from "./note.ts";
import type { SourceNote } from "./summarize.ts";

type Topic = { title: string; conversationId: number };

/** Session-wide map of topic slug to the conversation that holds its note. */
const TopicIndex = defineDoc<{ topics: Record<string, Topic> }>({
  kind: "research.topic-index",
  version: 1,
  scope: "session",
  initial: () => ({ topics: {} }),
  checkpointWhen: () => false,
});

const NoteDoc = defineDoc<Note>({
  kind: "research.note",
  version: 1,
  scope: "conversation",
  history: "latest",
  fork: "current",
  initial: () => emptyNote(""),
  // Notes are rewritten often: store a full copy now and then so loading does not replay a long chain.
  checkpointWhen: (_value, _ops, info) => info.deltasSinceBase >= 20,
});

/** Keeps every stored note small enough to be reread in one 32k context. */
export const MAX_REVIEWED = 20;

/** Notes on pages already read, so a follow-up can be answered without another search. */
const ReviewedDoc = defineDoc<{ sources: SourceNote[] }>({
  kind: "research.reviewed-sources",
  version: 1,
  scope: "conversation",
  history: "latest",
  fork: "current",
  initial: () => ({ sources: [] }),
  checkpointWhen: (_value, _ops, info) => info.deltasSinceBase >= 20,
});

/** The same limit for the learner's own files, kept apart so web pages never push them out. */
export const MAX_FILE_PARTS = 20;

/** Notes on the parts of the learner's files. */
const FileDoc = defineDoc<{ sources: SourceNote[] }>({
  kind: "research.file-sources",
  version: 1,
  scope: "conversation",
  history: "latest",
  fork: "current",
  initial: () => ({ sources: [] }),
  checkpointWhen: (_value, _ops, info) => info.deltasSinceBase >= 20,
});

export interface OpenedTopic {
  slug: string;
  title: string;
  conversationId: ConversationId;
  isNew: boolean;
}

/** One conversation and one note per topic, stored in the harness storage. */
export class TopicStore {
  readonly #harness: Harness;
  readonly #model: ModelRef;

  constructor(harness: Harness, model: ModelRef) {
    this.#harness = harness;
    this.#model = model;
  }

  /** The topic with this name, created with an empty note if it does not exist yet. */
  async open(name: string): Promise<OpenedTopic> {
    const title = name.trim();
    const slug = topicSlug(title);
    return this.#harness.commit(async (tx) => {
      const index = await tx.doc(TopicIndex);
      const existing = index.topics[slug];
      if (existing) {
        const conversationId = existing.conversationId as ConversationId;
        return { slug, title: existing.title, conversationId, isNew: false };
      }
      const created = await tx.createConversation({ ownership: { kind: "ownerless" } });
      await configure(tx, created.id, { model: this.#model });
      index.topics[slug] = { title, conversationId: created.id };
      const note = await tx.doc(NoteDoc, created.id);
      note.topic = title;
      return { slug, title, conversationId: created.id, isNew: true };
    }, context);
  }

  async list(): Promise<{ slug: string; title: string }[]> {
    const index = await this.#harness.snapshot(TopicIndex, context);
    return Object.entries(index?.topics ?? {}).map(([slug, { title }]) => ({ slug, title }));
  }

  async read(conversationId: ConversationId): Promise<Readonly<Note>> {
    const note = await this.#harness.snapshot(NoteDoc, conversationId, context);
    if (!note) throw new Error(`conversation ${conversationId} has no note`);
    return note;
  }

  /** The model's changes. */
  async update(conversationId: ConversationId, update: NoteUpdate): Promise<void> {
    await this.#edit(conversationId, (note) => applyUpdate(note, update));
  }

  /** Pages that were actually fetched. */
  async recordSources(conversationId: ConversationId, sources: NoteSource[]): Promise<void> {
    await this.#edit(conversationId, (note) => addSources(note, sources));
  }

  /** Notes on everything read for this topic: the learner's files first, then web pages. */
  async reviewed(conversationId: ConversationId): Promise<readonly SourceNote[]> {
    const files = await this.#harness.snapshot(FileDoc, conversationId, context);
    const pages = await this.#harness.snapshot(ReviewedDoc, conversationId, context);
    return [...(files?.sources ?? []), ...(pages?.sources ?? [])];
  }

  /**
   * Stores one file's notes in place of any from an earlier read of it. Past the limit the oldest are dropped;
   * returns the titles of those.
   */
  async addFile(
    conversationId: ConversationId,
    fileUrl: string,
    sources: SourceNote[],
  ): Promise<string[]> {
    await this.read(conversationId);
    return this.#harness.commit(async (tx) => {
      const doc = await tx.doc(FileDoc, conversationId);
      for (let index = doc.sources.length - 1; index >= 0; index--) {
        if (doc.sources[index]?.url.startsWith(`${fileUrl}#`)) doc.sources.splice(index, 1);
      }
      for (const { url, title, notes } of sources) doc.sources.push({ url, title, notes });
      const excess = doc.sources.length - MAX_FILE_PARTS;
      if (excess <= 0) return [];
      const dropped = doc.sources.slice(0, excess).map((source) => source.title);
      doc.sources.splice(0, excess);
      return dropped;
    }, context);
  }

  /** A page read again replaces its old note; past the limit the oldest notes are dropped. */
  async remember(conversationId: ConversationId, sources: SourceNote[]): Promise<void> {
    await this.read(conversationId);
    await this.#harness.commit(async (tx) => {
      const doc = await tx.doc(ReviewedDoc, conversationId);
      for (const { url, title, notes, publishedDate } of sources) {
        const index = doc.sources.findIndex((source) => source.url === url);
        if (index >= 0) doc.sources.splice(index, 1);
        // Stored documents are JSON: leave the date out rather than set it to undefined.
        doc.sources.push({ url, title, notes, ...(publishedDate ? { publishedDate } : {}) });
      }
      const excess = doc.sources.length - MAX_REVIEWED;
      if (excess > 0) doc.sources.splice(0, excess);
    }, context);
  }

  /** The learner's own text; no model-facing path may call this. */
  async setInMyWords(conversationId: ConversationId, text: string): Promise<void> {
    await this.#edit(conversationId, (note) => {
      note.inMyWords = text;
    });
  }

  async #edit(conversationId: ConversationId, change: (note: Note) => void): Promise<void> {
    // Reading first rejects unknown ids, which would otherwise get a new blank note.
    await this.read(conversationId);
    await this.#harness.commit(async (tx) => {
      change(await tx.doc(NoteDoc, conversationId));
    }, context);
  }
}
