import type { Page, ReadResult, SearchClient } from "./search.ts";

const BASE_URL = "https://api.exa.ai";
const DEFAULT_RESULTS = 5;
/** About 3k tokens a page, so one page fits a 32k context with room to summarize it. */
const DEFAULT_MAX_CHARACTERS = 12_000;
const TIMEOUT_MS = 30_000;

export interface ExaConfig {
  apiKey: string;
  maxCharacters?: number;
  fetchImpl?: typeof fetch;
}

interface ExaResult {
  url?: string;
  title?: string | null;
  text?: string;
  publishedDate?: string;
}

interface ExaStatus {
  id: string;
  status: string;
  error?: { tag?: string } | null;
}

interface ExaResponse {
  results?: ExaResult[];
  statuses?: ExaStatus[];
}

export class ExaError extends Error {
  readonly status: number;
  readonly tag: string | undefined;

  constructor(status: number, tag: string | undefined, detail: string) {
    super(`Exa request failed (HTTP ${status}${tag ? ` ${tag}` : ""}): ${detail}`);
    this.name = "ExaError";
    this.status = status;
    this.tag = tag;
  }
}

function toPage(result: ExaResult): Page | undefined {
  if (!result.url || !result.text) return undefined;
  return {
    url: result.url,
    title: result.title || result.url,
    text: result.text,
    publishedDate: result.publishedDate,
  };
}

function toPages(results: ExaResult[] = []): Page[] {
  return results.map(toPage).filter((page) => page !== undefined);
}

export function createExaSearch(config: ExaConfig): SearchClient {
  const { apiKey, maxCharacters = DEFAULT_MAX_CHARACTERS, fetchImpl = fetch } = config;
  if (!apiKey) {
    throw new Error("EXA_API_KEY is not set. Get a key at https://dashboard.exa.ai/home");
  }

  async function post(path: string, body: object, signal?: AbortSignal): Promise<ExaResponse> {
    const timeout = AbortSignal.timeout(TIMEOUT_MS);
    const response = await fetchImpl(`${BASE_URL}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": apiKey },
      body: JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!response.ok) {
      const failure = (await response.json().catch(() => ({}))) as {
        error?: string;
        tag?: string;
      };
      throw new ExaError(response.status, failure.tag, failure.error ?? response.statusText);
    }
    return (await response.json()) as ExaResponse;
  }

  return {
    async search(query, options = {}) {
      const response = await post(
        "/search",
        {
          query,
          type: "auto",
          numResults: options.numResults ?? DEFAULT_RESULTS,
          contents: { text: { maxCharacters } },
        },
        options.signal,
      );
      return toPages(response.results);
    },

    async read(urls, options = {}): Promise<ReadResult> {
      if (urls.length === 0) return { pages: [], failed: [] };
      // `/contents` takes `text` at the top level, unlike `/search`.
      const response = await post("/contents", { urls, text: { maxCharacters } }, options.signal);
      const failed = (response.statuses ?? [])
        .filter((entry) => entry.status === "error")
        .map((entry) => ({ url: entry.id, reason: entry.error?.tag ?? "unknown error" }));
      return { pages: toPages(response.results), failed };
    },
  };
}
