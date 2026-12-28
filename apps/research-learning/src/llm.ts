import type { Api, Model, Models } from "@earendil-works/pi-ai";

export interface Llm {
  models: Models;
  model: Model<Api>;
}

/** One request, one text answer. Throws when the model fails or says nothing. */
export async function complete(
  { models, model }: Llm,
  systemPrompt: string,
  content: string,
  signal?: AbortSignal,
): Promise<string> {
  const answer = await models.completeSimple(
    model,
    { systemPrompt, messages: [{ role: "user", content, timestamp: Date.now() }] },
    { signal },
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
