/** Reads the learner's own files as text, in parts small enough for the local model. */
import { readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, extname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { extractText, getDocumentProxy } from "unpdf";
import type { Page } from "./search.ts";

const MAX_BYTES = 20 * 1024 * 1024;
export const PART_CHARACTERS = 12_000;
const TEXT_TYPES = new Set([".txt", ".md", ".markdown"]);

export interface Document {
  name: string;
  /** `file:` URL of the whole file; each part's URL adds a fragment to it. */
  url: string;
  parts: Page[];
}

/** A path as typed or dragged into a terminal (quotes, backslash escapes, `~`), made absolute. */
export function resolvePath(typed: string, baseDir: string): string {
  const quoted = /^(['"])(.*)\1$/.exec(typed.trim());
  const path = quoted ? (quoted[2] ?? "") : typed.trim().replaceAll(/\\(.)/g, "$1");
  return resolve(baseDir, path.replace(/^~(?=\/|$)/, homedir()));
}

interface Chunk {
  text: string;
  firstPage: number;
  lastPage: number;
}

/** Joins short pages and cuts long ones, so no chunk is over the limit. */
function chunk(pages: string[]): Chunk[] {
  const chunks: Chunk[] = [];
  for (const [index, page] of pages.entries()) {
    let rest = page.trim();
    while (rest) {
      const last = chunks.at(-1);
      const room = PART_CHARACTERS - (last ? last.text.length + 2 : 0);
      if (last && rest.length <= room) {
        last.text += `\n\n${rest}`;
        last.lastPage = index + 1;
        break;
      }
      // Prefer to cut at a line or word break.
      let end = rest.length;
      if (end > PART_CHARACTERS) {
        const head = rest.slice(0, PART_CHARACTERS);
        const cut = Math.max(head.lastIndexOf("\n"), head.lastIndexOf(" "));
        end = cut > PART_CHARACTERS / 2 ? cut : PART_CHARACTERS;
      }
      chunks.push({
        text: rest.slice(0, end).trim(),
        firstPage: index + 1,
        lastPage: index + 1,
      });
      rest = rest.slice(end).trim();
    }
  }
  return chunks;
}

async function pagesOf(path: string, type: string): Promise<string[]> {
  const data = await readFile(path);
  if (type !== ".pdf") return [data.toString("utf8")];
  const pdf = await getDocumentProxy(new Uint8Array(data));
  const { text } = await extractText(pdf, { mergePages: false });
  return text;
}

export async function readDocument(path: string): Promise<Document> {
  const type = extname(path).toLowerCase();
  if (type !== ".pdf" && !TEXT_TYPES.has(type)) {
    throw new Error("Only .pdf, .txt and .md files can be added.");
  }
  const info = await stat(path);
  if (!info.isFile()) throw new Error(`${path} is not a file.`);
  if (info.size > MAX_BYTES) throw new Error(`${path} is over 20 MB.`);

  const name = basename(path);
  const url = pathToFileURL(path).href;
  const chunks = chunk(await pagesOf(path, type));
  if (chunks.length === 0) {
    throw new Error(`${name} has no readable text. Scanned pages are not supported yet.`);
  }
  const parts = chunks.map(({ text, firstPage, lastPage }, index): Page => {
    const number = index + 1;
    if (type === ".pdf") {
      const range = firstPage === lastPage ? `page ${firstPage}` : `pages ${firstPage}-${lastPage}`;
      return { url: `${url}#page=${firstPage}&part=${number}`, title: `${name} (${range})`, text };
    }
    const title = chunks.length === 1 ? name : `${name} (part ${number} of ${chunks.length})`;
    return { url: `${url}#part=${number}`, title, text };
  });
  return { name, url, parts };
}
