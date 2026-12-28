import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { createCanvas } from "@napi-rs/canvas";
import {
  createModels,
  fauxAssistantMessage,
  fauxProvider,
  type TranscriptContext,
} from "@earendil-works/pi-ai";
import { createRegistry, Harness, MemoryStorage } from "@earendil-works/pi-durable";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createRenderer, runChat } from "./chat.ts";
import { createFakeSearch } from "./fake-search.ts";
import { Session } from "./session.ts";
import { TopicStore } from "./topics.ts";

const PAGE = { url: "https://a.test", title: "A page", text: "A harness runs the loop." };

/** Answers by which prompt it was given, so tests do not depend on call order. */
function reply(transcript: TranscriptContext) {
  const sent = JSON.stringify(transcript.messages);
  if (sent.includes("You transcribe")) return fauxAssistantMessage("A loop diagram.");
  if (sent.includes("You take notes")) return fauxAssistantMessage("- runs the loop");
  if (sent.includes("Suggest what")) return fauxAssistantMessage("1. **Tools**\n2. Memory");
  if (sent.includes("explains something back")) return fauxAssistantMessage("Good, but: tools?");
  if (sent.includes("read earlier")) {
    return fauxAssistantMessage(
      sent.includes("Question: Why tools?") ? "NOT_COVERED" : "Tools are\u001b[2J functions [1].",
    );
  }
  if (sent.includes("introduce a topic")) return fauxAssistantMessage("It runs a loop [1] [7].");
  return fauxAssistantMessage("Tools are\u001b[2J functions [1].");
}

let dir: string;
let harness: Harness;
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "chat-"));
  harness = await Harness.open(
    new MemoryStorage(),
    { models: createModels(), registry: createRegistry() },
    context,
  );
});
afterEach(async () => {
  await harness.close(context);
  rmSync(dir, { recursive: true, force: true });
});

async function chat(lines: string[], pages = [PAGE]) {
  const faux = fauxProvider();
  faux.setResponses(Array.from({ length: 40 }, () => reply));
  const models = createModels();
  models.setProvider(faux.provider);
  const output: string[] = [];
  const prompts: string[] = [];
  const renderer = createRenderer((text) => output.push(text));
  const search = createFakeSearch(pages);
  const session = new Session({
    models,
    model: faux.getModel(),
    search,
    store: new TopicStore(harness, { provider: "faux", modelId: "faux" }),
    emit: renderer.emit,
    today: () => "2026-01-01",
  });
  await runChat({
    session,
    renderer,
    exportDir: dir,
    baseDir: dir,
    topic: "Agent harness",
    io: {
      print: (text) => output.push(text),
      ask: async (prompt) => {
        prompts.push(prompt);
        return lines.shift();
      },
    },
  });
  return { output: output.join("\n"), prompts, queries: search.queries, session };
}

describe("runChat", () => {
  it("orients, digs, takes the learner's words and exports the note", async () => {
    const run = await chat([
      "nothing yet",
      "1",
      "e",
      "it loops",
      "/mine my take",
      "/export",
      "/quit",
    ]);

    expect(run.prompts[0]).toContain("already know");
    // The picked area is answered from the overview's page, without a second search.
    expect(run.queries).toEqual(["What is Agent harness?"]);
    expect(run.output).toContain("Checking the sources already read");
    expect(run.output).toContain("3. Other");
    expect(run.output).toContain("Good, but: tools?");
    expect(run.output).toContain("Worth reading yourself: A page https://a.test");
    expect(run.output).not.toContain("\u001b");
    const note = readFileSync(join(dir, "agent-harness.md"), "utf8");
    expect(note).toContain("## Overview\n\nIt runs a loop [[1]](https://a.test).");
    expect(note).toContain("## Tools\n\n");
    expect(note).toContain("## In my words\n\nmy take");
    expect(note).toContain("## Open questions\n\n- Tools\n- Memory");
    expect(note).toContain("- [A page](https://a.test) (read 2026-01-01)");
  });

  it("asks what you remember on a return visit, and takes your own question", async () => {
    await chat(["", "/quit"]);

    const run = await chat(["it is a loop", "3", "Why tools?", "9", "/nope", "/quit"]);

    expect(run.prompts[0]).toContain("remember");
    expect(run.queries).toEqual(["Agent harness: Why tools?"]);
    expect(run.output).toContain("# Agent harness");
    expect(run.output).toContain("Pick a listed number");
    expect(run.output).toContain("/export");
  });

  it("answers from the pages read on an earlier visit", async () => {
    await chat(["", "/quit"]);

    const run = await chat(["", "1", "/quit"]);

    expect(run.queries).toEqual([]);
    expect(await run.session.markdown()).toContain("## Tools\n\n");
  });

  it("adds your file and answers from it without searching", async () => {
    writeFileSync(join(dir, "my notes.md"), "Tools are functions.");

    const run = await chat(["", "/add my\\ notes.md", "/add", "/add gone.md", "1", "/quit"]);

    expect(run.output).toContain("Added my notes.md.");
    expect(run.output).toContain("Usage: /add");
    expect(run.output).toContain("Error: ENOENT");
    expect(run.queries).toEqual(["What is Agent harness?"]);
    expect(await run.session.markdown()).toContain("- [my notes.md](file://");
  });

  it("adds an image through the model's vision", async () => {
    writeFileSync(join(dir, "loop.png"), createCanvas(10, 10).toBuffer("image/png"));

    const run = await chat(["", "/add loop.png", "/quit"]);

    expect(run.output).toContain("Looking at the image");
    expect(run.output).toContain("Added loop.png.");
  });

  it("reports a step with no usable sources and saves nothing", async () => {
    const run = await chat(["", "/quit"], []);

    expect(run.output).toContain('Error: No usable sources for "What is Agent harness?"');
    expect(await run.session.markdown()).toBe("# Agent harness\n");
  });
});
