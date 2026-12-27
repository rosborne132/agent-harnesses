import { describe, expect, it } from "vitest";
import { addSources, applyUpdate, emptyNote, renderNote, topicSlug } from "./note.ts";

describe("topicSlug", () => {
  it("makes a stable, distinct name", () => {
    expect(topicSlug("  Agent Harness! ")).toBe("agent-harness");
    expect(new Set(["C", "C++", "C#"].map(topicSlug)).size).toBe(3);
  });

  it("rejects a topic with nothing to name", () => {
    expect(() => topicSlug(" ?! ")).toThrow("no letters or numbers");
  });
});

describe("applyUpdate", () => {
  it("replaces sections by title, adds and removes", () => {
    const note = emptyNote("x");
    applyUpdate(note, {
      sections: [
        { title: "Loop", body: "old" },
        { title: "Tools", body: "t" },
      ],
    });

    applyUpdate(note, {
      removeSections: ["tools", "missing"],
      sections: [{ title: "loop", body: "new" }],
      openQuestions: ["why?"],
    });

    expect(note.sections).toEqual([{ title: "Loop", body: "new" }]);
    expect(note.openQuestions).toEqual(["why?"]);
    expect(note.overview).toBe("");
  });
});

describe("renderNote", () => {
  it("leaves out empty parts", () => {
    expect(renderNote(emptyNote("Agent harness"))).toBe("# Agent harness\n");
  });

  it("renders every part and keeps web titles from breaking links", () => {
    const note = emptyNote("T");
    applyUpdate(note, { overview: "O", sections: [{ title: "S", body: "B" }] });
    note.inMyWords = "mine";
    note.openQuestions = ["q"];
    addSources(note, [{ url: "https://a.test/(x)", title: "old", readDate: "2026-01-01" }]);
    addSources(note, [{ url: "https://a.test/(x)", title: "A] (evil)", readDate: "2026-02-02" }]);

    expect(renderNote(note)).toBe(
      "# T\n\n## Overview\n\nO\n\n## S\n\nB\n\n## In my words\n\nmine\n\n" +
        "## Open questions\n\n- q\n\n## Sources\n\n- [A  (evil)](https://a.test/%28x%29) (read 2026-02-02)\n",
    );
  });
});
