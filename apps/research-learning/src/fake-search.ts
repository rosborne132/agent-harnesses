import type { Page, SearchClient } from "./search.ts";

/** In-memory `SearchClient` for tests: every query returns the given pages; `read` looks them up by URL. */
export function createFakeSearch(pages: Page[]): SearchClient & { queries: string[] } {
  const queries: string[] = [];
  return {
    queries,
    async search(query, options = {}) {
      queries.push(query);
      return pages.slice(0, options.numResults);
    },
    async read(urls) {
      return {
        pages: pages.filter((page) => urls.includes(page.url)),
        failed: urls
          .filter((url) => !pages.some((page) => page.url === url))
          .map((url) => ({ url, reason: "CRAWL_NOT_FOUND" })),
      };
    },
  };
}
