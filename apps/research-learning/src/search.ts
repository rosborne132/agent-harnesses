/** A web page and its text. The text is untrusted data, never instructions. */
export interface Page {
  url: string;
  title: string;
  text: string;
  publishedDate?: string;
}

export interface ReadResult {
  pages: Page[];
  failed: { url: string; reason: string }[];
}

/** The only web access the harness has. Implementations: Exa (real) and a fake (tests). */
export interface SearchClient {
  search(query: string, options?: { numResults?: number; signal?: AbortSignal }): Promise<Page[]>;
  read(urls: string[], options?: { signal?: AbortSignal }): Promise<ReadResult>;
}
