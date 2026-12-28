import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import {
  createModels,
  fauxAssistantMessage,
  fauxProvider,
  type SimpleStreamOptions,
  type TranscriptContext,
} from "@earendil-works/pi-ai";
import { createRegistry, Harness, MemoryStorage } from "@earendil-works/pi-durable";
import { describe, expect, it } from "vitest";
import { createFakeSearch } from "./fake-search.ts";
import { Session } from "./session.ts";
import { TopicStore } from "./topics.ts";

function fauxLlm(provider: string, answer: string) {
  const faux = fauxProvider({ provider });
  const seen: (string | undefined)[] = [];
  const reply = (_context: TranscriptContext, options: SimpleStreamOptions | undefined) => {
    seen.push(options?.reasoning);
    return fauxAssistantMessage(answer);
  };
  faux.setResponses(Array.from({ length: 10 }, () => reply));
  const models = createModels();
  models.setProvider(faux.provider);
  return { models, model: faux.getModel(), seen };
}

describe("Session searching again", () => {
  it("reads only the pages it has no notes on", async () => {
    const reader = fauxLlm("local", "- a note");
    const writer = fauxLlm("hosted", "NOT_COVERED [1]");
    const harness = await Harness.open(
      new MemoryStorage(),
      { models: createModels(), registry: createRegistry() },
      context,
    );
    const pages = [{ url: "https://a.test", title: "A", text: "t" }];
    const statuses: string[] = [];
    const session = new Session({
      models: reader.models,
      model: reader.model,
      writer: { models: writer.models, model: writer.model },
      search: createFakeSearch(pages),
      store: new TopicStore(harness, { provider: "local", modelId: "faux" }),
      emit: (event) => {
        if (event.type === "status") statuses.push(event.text);
      },
    });

    await session.open("x");
    await session.orient("");
    pages.push({ url: "https://b.test", title: "B", text: "t" });
    await session.dig("why?");

    // One read for each page, although the first came back from both searches.
    expect(reader.seen).toHaveLength(2);
    expect(statuses).toContain("Reading 1 pages... (1 already noted)");
    await harness.close(context);
  });
});

describe("Session with a separate writer", () => {
  it("reads pages locally and writes with the other model", async () => {
    const reader = fauxLlm("local", "- a note");
    const writer = fauxLlm("hosted", "written by hosted");
    const harness = await Harness.open(
      new MemoryStorage(),
      { models: createModels(), registry: createRegistry() },
      context,
    );
    const session = new Session({
      models: reader.models,
      model: reader.model,
      writer: { models: writer.models, model: writer.model, reasoning: "medium" },
      search: createFakeSearch([{ url: "https://a.test", title: "A", text: "t" }]),
      store: new TopicStore(harness, { provider: "local", modelId: "faux" }),
      emit: () => {},
    });

    await session.open("x");
    await session.orient("");
    await session.explainBack("mine");

    expect(reader.seen).toEqual([undefined]);
    // Overview, area suggestions, feedback.
    expect(writer.seen).toEqual(["medium", "medium", "medium"]);
    expect(await session.markdown()).toContain("written by hosted");
    await harness.close(context);
  });
});
