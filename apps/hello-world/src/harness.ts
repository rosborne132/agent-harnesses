import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import type { Models } from "@earendil-works/pi-ai";
import {
  AssistantEntry,
  type Conversation,
  createRegistry,
  Harness,
  type ModelRef,
  type SettledSubmissionRecord,
  type Storage,
} from "@earendil-works/pi-durable";
import { Hello } from "./extension.ts";

export interface OpenedHarness {
  harness: Awaited<ReturnType<typeof Harness.open>>;
  root: Conversation;
}

/** Open a harness over `storage`, get the root conversation, and resume work a dead process left behind. */
export async function openHarness(
  storage: Storage,
  models: Models,
  model: ModelRef,
): Promise<OpenedHarness> {
  const registry = createRegistry();
  registry.install(Hello);
  const harness = await Harness.open(
    storage,
    {
      models,
      registry,
      onReport: (report) => console.error("[pi-durable]", report.kind),
    },
    context,
  );
  const root = await harness.root(context, {
    agent: { model, maxTurns: 6 },
  });
  harness.resume();
  return { harness, root };
}

/** Text of the answer entry of a settled submission, or the reason it was not answered. */
export async function answerText(
  root: Conversation,
  settled: SettledSubmissionRecord,
): Promise<string> {
  if (settled.status !== "done" || settled.type !== "input") {
    return `(unanswered: ${settled.reason ?? settled.status})`;
  }
  const answer = settled.answer;
  const entry = await root.commit((tx) => tx.entry(AssistantEntry, answer), context);
  const message = entry?.model?.[0];
  if (message?.role !== "assistant") return "(no answer entry)";
  return message.content
    .flatMap((block) => (block.type === "text" ? [block.text] : []))
    .join("")
    .trim();
}
