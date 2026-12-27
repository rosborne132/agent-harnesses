import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { estimateTokens, maxFileTokens } from "./index.js";

function run(text, options) {
  const reports = [];
  const visitor = maxFileTokens.create({
    options: options ? [options] : [],
    sourceCode: { text },
    report: (report) => reports.push(report),
  });
  visitor.Program({ type: "Program" });
  return reports;
}

describe("estimateTokens", () => {
  it("counts ~4 characters per token, rounding up", () => {
    expect(estimateTokens("")).toBe(0);
    expect(estimateTokens("abcd")).toBe(1);
    expect(estimateTokens("abcde")).toBe(2);
  });
});

describe("local/max-file-tokens", () => {
  it("allows a file at the default 5000-token limit", () => {
    expect(run("x".repeat(5000 * 4))).toHaveLength(0);
  });

  it("reports a file over the default limit", () => {
    const reports = run("x".repeat(5000 * 4 + 1));
    expect(reports).toHaveLength(1);
    expect(reports[0].message).toMatch(/over the 5000 limit/);
  });

  it("honors a custom max", () => {
    expect(run("x".repeat(40), { max: 5 })).toHaveLength(1);
    expect(run("x".repeat(40), { max: 10 })).toHaveLength(0);
  });
});

describe("oxlint integration", () => {
  it("fails oxlint on an oversized file", () => {
    const dir = mkdtempSync(join(tmpdir(), "token-rule-"));
    try {
      const file = join(dir, "big.ts");
      writeFileSync(file, `export const x = "${"x".repeat(20100)}";\n`);
      let status = 0;
      try {
        execFileSync("pnpm", ["exec", "oxlint", file], { stdio: "pipe" });
      } catch (error) {
        status = error.status ?? -1;
      }
      expect(status).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
