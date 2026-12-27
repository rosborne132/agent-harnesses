import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import {
  createModels,
  fauxAssistantMessage,
  fauxProvider,
  fauxText,
  fauxToolCall,
} from "@earendil-works/pi-ai";
import { MemoryStorage } from "@earendil-works/pi-durable";
import { describe, expect, it } from "vitest";
import { openHarness } from "./harness.ts";
import { TaskService } from "./tasks.ts";

async function setup() {
  const faux = fauxProvider();
  const models = createModels();
  models.setProvider(faux.provider);
  const model = faux.getModel();
  const ref = { provider: model.provider, modelId: model.id };
  const { harness } = await openHarness(new MemoryStorage(), models, ref);
  return { faux, harness, service: new TaskService(harness, ref) };
}

describe("TaskService", () => {
  it("submits a task and returns the answer from status", async () => {
    const { faux, harness, service } = await setup();
    faux.setResponses([fauxAssistantMessage([fauxText("42")])]);
    const submitted = await service.submit("what is 6 * 7?", "t1");
    expect(submitted.reused).toBe(false);
    const status = await service.status(submitted.submissionId, 5000);
    expect(status).toMatchObject({
      status: "done",
      answer: "42",
      conversationId: submitted.conversationId,
    });
    await harness.close(context);
  });

  it("runs the greet tool inside a task", async () => {
    const { faux, harness, service } = await setup();
    faux.setResponses([
      fauxAssistantMessage([fauxToolCall("greet", { name: "Ada" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxText("Greeted Ada.")]),
    ]);
    const submitted = await service.submit("greet Ada", "t2");
    const status = await service.status(submitted.submissionId, 5000);
    expect(status.answer).toBe("Greeted Ada.");
    expect(faux.state.callCount).toBe(2);
    await harness.close(context);
  });

  it("reuses a task id: same conversation, same submission, no new model call", async () => {
    const { faux, harness, service } = await setup();
    faux.setResponses([fauxAssistantMessage([fauxText("first")])]);
    const first = await service.submit("hi", "same");
    await service.status(first.submissionId, 5000);
    const second = await service.submit("a different prompt", "same");
    expect(second.reused).toBe(true);
    expect(second.conversationId).toBe(first.conversationId);
    expect(second.submissionId).toBe(first.submissionId);
    expect(faux.state.callCount).toBe(1);
    await harness.close(context);
  });

  it("gives each task id its own conversation", async () => {
    const { faux, harness, service } = await setup();
    faux.setResponses([
      fauxAssistantMessage([fauxText("a")]),
      fauxAssistantMessage([fauxText("b")]),
    ]);
    const a = await service.submit("one", "a");
    const b = await service.submit("two", "b");
    expect(a.conversationId).not.toBe(b.conversationId);
    await service.status(a.submissionId, 5000);
    await service.status(b.submissionId, 5000);
    await harness.close(context);
  });

  it("reports not_found for unknown or malformed ids", async () => {
    const { harness, service } = await setup();
    expect((await service.status("999999")).status).toBe("not_found");
    expect((await service.status("not-a-number")).status).toBe("not_found");
    expect(await service.abort("not-a-number")).toBe("not_found");
    await harness.close(context);
  });
});
