import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import {
  createModels,
  fauxAssistantMessage,
  fauxProvider,
  fauxText,
  fauxToolCall,
} from "@earendil-works/pi-ai";
import { MemoryStorage } from "@earendil-works/pi-durable";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { wasReused } from "./cli.ts";
import { answerText, openHarness } from "./harness.ts";

function fauxSetup() {
  const faux = fauxProvider();
  const models = createModels();
  models.setProvider(faux.provider);
  const model = faux.getModel();
  return { faux, models, ref: { provider: model.provider, modelId: model.id } };
}

describe("hello-world harness", () => {
  it("answers a plain question", async () => {
    const { faux, models, ref } = fauxSetup();
    faux.setResponses([fauxAssistantMessage([fauxText("Paris")])]);
    const { harness, root } = await openHarness(new MemoryStorage(), models, ref);
    const submission = await root.submit({ type: "input", content: "Capital of France?" }, context);
    const settled = await submission.wait(context);
    expect(settled.status).toBe("done");
    expect(await answerText(root, settled)).toBe("Paris");
    await harness.close(context);
  });

  it("a repeated requestId returns a settled submission, a new one does not", async () => {
    const { faux, models, ref } = fauxSetup();
    faux.setResponses([
      fauxAssistantMessage([fauxText("one")]),
      fauxAssistantMessage([fauxText("two")]),
    ]);
    const { harness, root } = await openHarness(new MemoryStorage(), models, ref);
    const first = await root.submit({ type: "input", content: "a", requestId: "r1" }, context);
    expect(wasReused((await first.status(context)).status)).toBe(false);
    await first.wait(context);
    const again = await root.submit({ type: "input", content: "b", requestId: "r1" }, context);
    expect(again.id).toBe(first.id);
    expect(wasReused((await again.status(context)).status)).toBe(true);
    expect(faux.state.callCount).toBe(1);
    await harness.close(context);
  });

  it("runs a tool call, then answers with a second model request", async () => {
    const { faux, models, ref } = fauxSetup();
    faux.setResponses([
      fauxAssistantMessage([fauxToolCall("greet", { name: "Ada" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText("I greeted Ada.")]),
    ]);
    const { harness, root } = await openHarness(new MemoryStorage(), models, ref);
    const submission = await root.submit({ type: "input", content: "Greet Ada" }, context);
    const settled = await submission.wait(context);
    expect(await answerText(root, settled)).toBe("I greeted Ada.");
    expect(faux.state.callCount).toBe(2);
    await harness.close(context);
  });
});

describe("durability on SQLite", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "hello-world-"));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("keeps the conversation across a restart and dedupes by requestId", async () => {
    const file = join(dir, "session.sqlite");
    const { faux, models, ref } = fauxSetup();
    faux.setResponses([fauxAssistantMessage([fauxText("first answer")])]);

    const first = await openHarness(await openNodeSqliteStorage(file), models, ref);
    const submission = await first.root.submit(
      { type: "input", content: "hello", requestId: "greeting-1" },
      context,
    );
    const settled = await submission.wait(context);
    expect(await answerText(first.root, settled)).toBe("first answer");
    await first.harness.close(context);

    // Reopen: same root conversation, and the same requestId returns the existing submission.
    const second = await openHarness(await openNodeSqliteStorage(file), models, ref);
    expect(second.root.id).toBe(first.root.id);
    const again = await second.root.submit(
      { type: "input", content: "hello", requestId: "greeting-1" },
      context,
    );
    expect(again.id).toBe(submission.id);
    expect(faux.state.callCount).toBe(1); // the model was not asked again
    await second.harness.close(context);
  });
});
