/** Reads the learner's own files as text, in parts small enough for the local model. */
import { readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, extname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { extractText, getDocumentProxy, inspectPages, renderPageAsImage } from "unpdf";
import type { Page } from "./search.ts";
import { MAX_SIDE, prepareImage } from "./vision.ts";

const MAX_BYTES = 20 * 1024 * 1024;
export const PART_CHARACTERS = 12_000;
const TEXT_TYPES = new Set([".txt", ".md", ".markdown"]);
const IMAGE_TYPES = new Set([".png", ".jpg", ".jpeg", ".webp"]);
/** Each scanned page is one vision request, which is slow on a local model. */
export const MAX_SCANNED_PAGES = 20;
/** A page with less text than this, mostly covered by images, is taken to be a scan. */
const SCAN_TEXT_LENGTH = 50;
const SCAN_IMAGE_COVERAGE = 0.5;

export interface Document {
  name: string;
  /** `file:` URL of the whole file; each part's URL adds a fragment to it. */
  url: string;
  parts: Page[];
  /** What could not be read, for the learner. */
  warnings: string[];
}

export interface ReadOptions {
  /** Reads the text in a JPEG; images and scanned pages need it. */
  transcribe(jpeg: Buffer): Promise<string>;
  onStatus?(text: string): void;
  signal?: AbortSignal;
}

/** A path as typed or dragged into a terminal (quotes, backslash escapes, `~`), made absolute. */
export function resolvePath(typed: string, baseDir: string): string {
  const quoted = /^(['"])(.*)\1$/.exec(typed.trim());
  const path = quoted ? (quoted[2] ?? "") : typed.trim().replaceAll(/\\(.)/g, "$1");
  return resolve(baseDir, path.replace(/^~(?=\/|$)/, homedir()));
}

type PdfDocument = Awaited<ReturnType<typeof getDocumentProxy>>;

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

interface Pages {
  pages: string[];
  warnings: string[];
}

async function renderPage(pdf: PdfDocument, number: number): Promise<Buffer> {
  const { width, height } = (await pdf.getPage(number)).getViewport({ scale: 1 });
  const png = await renderPageAsImage(pdf, number, {
    canvasImport: () => import("@napi-rs/canvas"),
    scale: MAX_SIDE / Math.max(width, height),
  });
  return prepareImage(png);
}

/** Text of every page; scanned pages are rendered and transcribed. */
async function pdfPages(data: Buffer, name: string, options: ReadOptions): Promise<Pages> {
  const pdf = await getDocumentProxy(new Uint8Array(data));
  const { text: pages } = await extractText(pdf, { mergePages: false });
  const inspected = await inspectPages(pdf);
  const scanned = inspected.pages.flatMap((page, index) =>
    page.textLength < SCAN_TEXT_LENGTH && page.imageCoverage > SCAN_IMAGE_COVERAGE
      ? [index + 1]
      : [],
  );
  const warnings: string[] = [];
  if (scanned.length > MAX_SCANNED_PAGES) {
    warnings.push(
      `${name} has ${scanned.length} scanned pages: only the first ${MAX_SCANNED_PAGES} were read.`,
    );
  }
  const reading = scanned.slice(0, MAX_SCANNED_PAGES);
  for (const [index, number] of reading.entries()) {
    options.signal?.throwIfAborted();
    options.onStatus?.(`Reading scanned page ${index + 1} of ${reading.length}...`);
    try {
      const text = await options.transcribe(await renderPage(pdf, number));
      if (text) pages[number - 1] = text;
    } catch (error) {
      options.signal?.throwIfAborted();
      const reason = error instanceof Error ? error.message : String(error);
      warnings.push(`Could not read page ${number} of ${name}: ${reason}`);
    }
  }
  return { pages, warnings };
}

async function pagesOf(path: string, type: string, options: ReadOptions): Promise<Pages> {
  const data = await readFile(path);
  if (type === ".pdf") return pdfPages(data, basename(path), options);
  if (TEXT_TYPES.has(type)) return { pages: [data.toString("utf8")], warnings: [] };
  options.onStatus?.("Looking at the image...");
  return { pages: [await options.transcribe(await prepareImage(data))], warnings: [] };
}

export async function readDocument(path: string, options: ReadOptions): Promise<Document> {
  const type = extname(path).toLowerCase();
  if (type !== ".pdf" && !TEXT_TYPES.has(type) && !IMAGE_TYPES.has(type)) {
    throw new Error("Only .pdf, .txt, .md, .png, .jpg and .webp files can be added.");
  }
  const info = await stat(path);
  if (!info.isFile()) throw new Error(`${path} is not a file.`);
  if (info.size > MAX_BYTES) throw new Error(`${path} is over 20 MB.`);

  const name = basename(path);
  const url = pathToFileURL(path).href;
  const { pages, warnings } = await pagesOf(path, type, options);
  const chunks = chunk(pages);
  if (chunks.length === 0) {
    throw new Error([`Nothing to read in ${name}.`, ...warnings].join(" "));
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
  return { name, url, parts, warnings };
}
