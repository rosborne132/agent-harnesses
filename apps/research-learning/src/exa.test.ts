import { describe, expect, it } from "vitest";
import { createExaSearch, ExaError } from "./exa.ts";

function stubFetch(data: unknown, status = 200) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(data), { status });
  }) as typeof fetch;
  return { calls, fetchImpl };
}

const body = (init: RequestInit | undefined) => JSON.parse(String(init?.body));

describe("createExaSearch", () => {
  it("requires an API key", () => {
    expect(() => createExaSearch({ apiKey: "" })).toThrow("EXA_API_KEY");
  });

  it("searches with page text and drops results without any", async () => {
    const { calls, fetchImpl } = stubFetch({
      results: [
        { url: "https://a.test", title: null, text: "alpha" },
        { url: "https://b.test", title: "No text" },
      ],
    });
    const client = createExaSearch({ apiKey: "key", maxCharacters: 100, fetchImpl });

    const pages = await client.search("agent harness", { numResults: 2 });

    expect(pages).toEqual([{ url: "https://a.test", title: "https://a.test", text: "alpha" }]);
    expect(calls[0]?.url).toBe("https://api.exa.ai/search");
    expect(calls[0]?.init.headers).toMatchObject({ "x-api-key": "key" });
    expect(body(calls[0]?.init)).toEqual({
      query: "agent harness",
      type: "auto",
      numResults: 2,
      contents: { text: { maxCharacters: 100 } },
    });
  });

  it("reads URLs and reports the ones that failed", async () => {
    const { calls, fetchImpl } = stubFetch({
      results: [{ url: "https://a.test", title: "A", text: "alpha" }],
      statuses: [
        { id: "https://a.test", status: "success" },
        { id: "https://b.test", status: "error", error: { tag: "CRAWL_NOT_FOUND" } },
      ],
    });
    const client = createExaSearch({ apiKey: "key", maxCharacters: 100, fetchImpl });

    const result = await client.read(["https://a.test", "https://b.test"]);

    expect(result.pages.map((page) => page.title)).toEqual(["A"]);
    expect(result.failed).toEqual([{ url: "https://b.test", reason: "CRAWL_NOT_FOUND" }]);
    expect(body(calls[0]?.init)).toMatchObject({ text: { maxCharacters: 100 } });
  });

  it("does not call Exa when there is nothing to read", async () => {
    const { calls, fetchImpl } = stubFetch({});
    await createExaSearch({ apiKey: "key", fetchImpl }).read([]);
    expect(calls).toHaveLength(0);
  });

  it("raises the status and tag of an API error", async () => {
    const { fetchImpl } = stubFetch({ error: "Out of credits", tag: "NO_MORE_CREDITS" }, 402);
    const client = createExaSearch({ apiKey: "key", fetchImpl });

    const failure = client.search("x");

    await expect(failure).rejects.toBeInstanceOf(ExaError);
    await expect(failure).rejects.toMatchObject({ status: 402, tag: "NO_MORE_CREDITS" });
  });
});
