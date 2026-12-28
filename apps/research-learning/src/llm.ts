import type { Api, Model, Models, ThinkingLevel, UserMessage } from "@earendil-works/pi-ai";

export interface Llm {
  models: Models;
  model: Model<Api>;
  /** How hard to think; left out, providers turn thinking off or down. */
  reasoning?: ThinkingLevel;
}

/** One request, one text answer. Throws when the model fails or says nothing. */
export async function complete(
  { models, model, reasoning }: Llm,
  systemPrompt: string,
  content: UserMessage["content"],
  signal?: AbortSignal,
): Promise<string> {
  const answer = await models.completeSimple(
    model,
    { systemPrompt, messages: [{ role: "user", content, timestamp: Date.now() }] },
    { signal, reasoning },
  );
  if (answer.stopReason === "error" || answer.stopReason === "aborted") {
    throw new Error(answer.errorMessage ?? `model request ${answer.stopReason}`);
  }
  const text = answer.content
    .flatMap((block) => (block.type === "text" ? [block.text] : []))
    .join("")
    .trim();
  if (!text) throw new Error(`model returned no text (stop reason: ${answer.stopReason})`);
  return text;
}
