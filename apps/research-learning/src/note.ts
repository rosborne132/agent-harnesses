/** One topic's note: its shape, the changes that may be made to it, and its Markdown form. */

export type NoteSection = {
  title: string;
  body: string;
};

export type NoteSource = {
  url: string;
  title: string;
  /** ISO date (YYYY-MM-DD) the page was last read. */
  readDate: string;
};

export type Note = {
  topic: string;
  overview: string;
  sections: NoteSection[];
  /** Written by the learner only. */
  inMyWords: string;
  openQuestions: string[];
  /** Pages actually fetched; added by code, never by the model. */
  sources: NoteSource[];
};

/** What the model may change. "In my words" and sources are deliberately not here. */
export interface NoteUpdate {
  overview?: string;
  /** Replaces the section with the same title, or adds one. */
  sections?: NoteSection[];
  removeSections?: string[];
  /** Replaces the whole list. */
  openQuestions?: string[];
}

export function emptyNote(topic: string): Note {
  return { topic, overview: "", sections: [], inMyWords: "", openQuestions: [], sources: [] };
}

/** File- and key-safe name for a topic. "C", "C++" and "C#" stay distinct. */
export function topicSlug(topic: string): string {
  const slug = topic
    .toLowerCase()
    .replaceAll("+", " plus ")
    .replaceAll("#", " sharp ")
    .replaceAll(/[^\p{L}\p{N}]+/gu, "-")
    .replaceAll(/^-|-$/g, "");
  if (!slug) throw new Error(`Topic "${topic}" has no letters or numbers.`);
  return slug;
}

const sameTitle = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Applies `update` to `note` in place, so it works on a durable document draft. */
export function applyUpdate(note: Note, update: NoteUpdate): void {
  if (update.overview !== undefined) note.overview = update.overview;
  for (const title of update.removeSections ?? []) {
    const index = note.sections.findIndex((section) => sameTitle(section.title, title));
    if (index >= 0) note.sections.splice(index, 1);
  }
  for (const { title, body } of update.sections ?? []) {
    const existing = note.sections.find((section) => sameTitle(section.title, title));
    if (existing) existing.body = body;
    else note.sections.push({ title, body });
  }
  if (update.openQuestions !== undefined) note.openQuestions = [...update.openQuestions];
}

/** Adds sources to `note` in place; a URL already listed gets the newer title and date. */
export function addSources(note: Note, sources: NoteSource[]): void {
  for (const { url, title, readDate } of sources) {
    const existing = note.sources.find((source) => source.url === url);
    if (existing) Object.assign(existing, { title, readDate });
    else note.sources.push({ url, title, readDate });
  }
}

export function renderNote(note: Readonly<Note>): string {
  const blocks = [`# ${note.topic}`];
  const add = (heading: string, body: string) => {
    if (body.trim()) blocks.push(`## ${heading}\n\n${body.trim()}`);
  };
  add("Overview", note.overview);
  for (const section of note.sections) add(section.title, section.body);
  add("In my words", note.inMyWords);
  add("Open questions", note.openQuestions.map((question) => `- ${question}`).join("\n"));
  add(
    "Sources",
    note.sources
      // Titles and URLs come from the web: keep them from breaking the link syntax.
      .map((source) => {
        const title = source.title.replaceAll(/[[\]\r\n]+/g, " ").trim();
        const url = source.url.replaceAll("(", "%28").replaceAll(")", "%29");
        return `- [${title}](${url}) (read ${source.readDate})`;
      })
      .join("\n"),
  );
  return `${blocks.join("\n\n")}\n`;
}
