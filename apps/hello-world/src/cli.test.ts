import { describe, expect, it } from "vitest";
import { newRequestId, parseArgs, reusedWarning, wasReused } from "./cli.ts";

describe("parseArgs", () => {
  it("joins the prompt and generates a fresh request id by default", () => {
    const args = parseArgs(["compute", "1", "+", "2"], {});
    expect(args.prompt).toBe("compute 1 + 2");
    expect(args.fresh).toBe(false);
    expect(args.explicitRequestId).toBe(false);
    expect(args.requestId).toMatch(/^cli-\d+-/);
  });

  it("honors REQUEST_ID and marks it explicit", () => {
    const args = parseArgs(["hi"], { REQUEST_ID: "demo-1" });
    expect(args.requestId).toBe("demo-1");
    expect(args.explicitRequestId).toBe(true);
  });

  it("--fresh ignores REQUEST_ID and is removed from the prompt", () => {
    const args = parseArgs(["--fresh", "hi", "there"], { REQUEST_ID: "demo-1" });
    expect(args.prompt).toBe("hi there");
    expect(args.fresh).toBe(true);
    expect(args.requestId).not.toBe("demo-1");
    expect(args.explicitRequestId).toBe(false);
  });

  it("accepts --fresh anywhere", () => {
    expect(parseArgs(["hi", "--fresh"], {}).prompt).toBe("hi");
  });

  it("returns an empty prompt when only flags are given", () => {
    expect(parseArgs(["--fresh"], {}).prompt).toBe("");
  });
});

describe("request id and reuse helpers", () => {
  it("generates distinct ids even at the same millisecond", () => {
    expect(newRequestId(1)).not.toBe(newRequestId(1));
  });

  it("treats only settled submissions as reused", () => {
    expect(wasReused("done")).toBe(true);
    expect(wasReused("unanswered")).toBe(true);
    expect(wasReused("queued")).toBe(false);
    expect(wasReused("placed")).toBe(false);
  });

  it("names the id and the escape hatches in the warning", () => {
    const text = reusedWarning("demo-1", "done");
    expect(text).toContain("demo-1");
    expect(text).toContain("--fresh");
  });
});
