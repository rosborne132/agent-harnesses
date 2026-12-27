import { defineExtension, defineTool, section } from "@earendil-works/pi-durable";
import { num, obj, str } from "@earendil-works/pi-schema";

/** A tool with no side effects, so it is safe to rerun after a crash (`replay: "safe"`). */
export const greet = defineTool({
  name: "greet",
  description: "Greet a person by name.",
  parameters: obj({ name: str() }),
  replay: "safe",
  execute: async (args) => ({ output: [{ type: "text", text: `Hello, ${args.name}!` }] }),
});

export const add = defineTool({
  name: "add",
  description: "Add two numbers and return the sum.",
  parameters: obj({ a: num(), b: num() }),
  replay: "safe",
  execute: async (args) => ({ output: [{ type: "text", text: String(args.a + args.b) }] }),
});

export const Hello = defineExtension({
  name: "hello",
  sections: [
    section(
      "preamble",
      () =>
        "You are a concise assistant. Use the greet and add tools when asked; otherwise answer briefly.",
      { tag: false },
    ),
  ],
  tools: [greet, add],
});
