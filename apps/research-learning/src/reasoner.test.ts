import { describe, expect, it } from "vitest";
import { createReasoner } from "./reasoner.ts";

describe("createReasoner", () => {
  it("stays local without a key", () => {
    expect(createReasoner({ REASONING_MODEL: "gemini-4-hydrogen" })).toBeUndefined();
  });

  it("uses Hydrogen with thinking on by default", () => {
    const reasoner = createReasoner({ GEMINI_API_KEY: "test" });

    expect(reasoner?.model.id).toBe("gemini-4-hydrogen");
    expect(reasoner?.reasoning).toBe("medium");
  });

  it("rejects a model it does not know", () => {
    expect(() => createReasoner({ GEMINI_API_KEY: "test", REASONING_MODEL: "nope" })).toThrow(
      "nope",
    );
  });
});
