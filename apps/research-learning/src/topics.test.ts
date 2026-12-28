import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { createModels } from "@earendil-works/pi-ai";
import {
  type ConversationId,
  createRegistry,
  Harness,
  MemoryStorage,
  type Storage,
} from "@earendil-works/pi-durable";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { describe, expect, it } from "vitest";
import { MAX_FILE_PARTS, MAX_REVIEWED, TopicStore } from "./topics.ts";

const model = { provider: "faux", modelId: "faux" };

async function openStore(storage: Storage = new MemoryStorage()) {
  const harness = await Harness.open(
    storage,
    { models: createModels(), registry: createRegistry() },
    context,
  );
  return { harness, store: new TopicStore(harness, model) };
}

describe("TopicStore", () => {
  it("gives each topic one conversation and note", async () => {
    const { harness, store } = await openStore();

    const first = await store.open("Agent Harness");
    const again = await store.open(" agent harness ");
    const other = await store.open("SQLite");

    expect(first.isNew).toBe(true);
    expect(again).toMatchObject({ isNew: false, title: "Agent Harness" });
    expect(again.conversationId).toBe(first.conversationId);
    expect(other.conversationId).not.toBe(first.conversationId);
    expect((await store.list()).map((topic) => topic.slug)).toEqual(["agent-harness", "sqlite"]);
    await harness.close(context);
  });

  it("keeps the learner's words through model updates", async () => {
    const { harness, store } = await openStore();
    const { conversationId } = await store.open("x");

    await store.setInMyWords(conversationId, "mine");
    await store.update(conversationId, { overview: "O", sections: [{ title: "S", body: "B" }] });
    await store.update(conversationId, { sections: [{ title: "S", body: "B2" }] });

    expect(await store.read(conversationId)).toMatchObject({
      topic: "x",
      overview: "O",
      inMyWords: "mine",
      sections: [{ title: "S", body: "B2" }],
    });
    await harness.close(context);
  });

  it("rejects an unknown conversation", async () => {
    const { harness, store } = await openStore();

    await expect(store.update(999 as ConversationId, { overview: "O" })).rejects.toThrow("no note");
    await harness.close(context);
  });

  it("keeps notes across a restart on SQLite", async () => {
    const dir = mkdtempSync(join(tmpdir(), "research-"));
    try {
      const file = join(dir, "session.sqlite");
      const before = await openStore(await openNodeSqliteStorage(file));
      const { conversationId } = await before.store.open("x");
      for (let i = 0; i < 25; i += 1) {
        await before.store.update(conversationId, { overview: `v${i}` });
      }
      await before.store.recordSources(conversationId, [
        { url: "https://a.test", title: "A", readDate: "2026-01-01" },
      ]);
      await before.harness.close(context);

      const after = await openStore(await openNodeSqliteStorage(file));
      const reopened = await after.store.open("x");

      expect(reopened).toMatchObject({ isNew: false, conversationId });
      expect(await after.store.read(conversationId)).toMatchObject({
        overview: "v24",
        sources: [{ url: "https://a.test" }],
      });
      await after.harness.close(context);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("TopicStore reviewed sources", () => {
  it("replaces a page read again and drops the oldest past the limit", async () => {
    const harness = await Harness.open(
      new MemoryStorage(),
      { models: createModels(), registry: createRegistry() },
      context,
    );
    const store = new TopicStore(harness, { provider: "faux", modelId: "faux" });
    const { conversationId } = await store.open("x");
    const source = (id: number, notes = "old") => ({
      url: `https://${id}.test`,
      title: "t",
      notes,
    });

    await store.remember(
      conversationId,
      Array.from({ length: MAX_REVIEWED }, (_, id) => source(id)),
    );
    await store.remember(conversationId, [source(0, "new"), source(MAX_REVIEWED)]);

    const reviewed = await store.reviewed(conversationId);
    expect(reviewed).toHaveLength(MAX_REVIEWED);
    expect(reviewed.map((entry) => entry.url)).not.toContain("https://1.test");
    expect(reviewed.at(-2)).toEqual(source(0, "new"));
    await harness.close(context);
  });
});

describe("TopicStore file sources", () => {
  it("replaces a file read again and reports what it drops", async () => {
    const { harness, store } = await openStore();
    const { conversationId } = await store.open("x");
    const part = (file: string, id: number) => ({
      url: `file:///${file}#part=${id}`,
      title: `${file} ${id}`,
      notes: "n",
    });

    await store.addFile(conversationId, "file:///a", [part("a", 1), part("a", 2)]);
    await store.addFile(conversationId, "file:///a", [part("a", 1)]);
    expect(await store.reviewed(conversationId)).toEqual([part("a", 1)]);

    const big = Array.from({ length: MAX_FILE_PARTS }, (_, id) => part("b", id));
    expect(await store.addFile(conversationId, "file:///b", big)).toEqual(["a 1"]);
    expect(await store.reviewed(conversationId)).toHaveLength(MAX_FILE_PARTS);
    await harness.close(context);
  });
});
