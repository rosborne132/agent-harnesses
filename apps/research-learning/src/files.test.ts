import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PART_CHARACTERS, readDocument, resolvePath } from "./files.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "files-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function file(name: string, content: string): string {
  const path = join(dir, name);
  writeFileSync(path, content);
  return path;
}

/** A minimal PDF with one line of text per page. */
function pdf(lines: string[]): string {
  const font = 3 + lines.length * 2;
  const kids = lines.map((_, index) => `${3 + index * 2} 0 R`).join(" ");
  const pages = lines.flatMap((line, index) => {
    const stream = line ? `BT /F1 12 Tf 20 100 Td (${line}) Tj ET` : "";
    return [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents ${4 + index * 2} 0 R /Resources << /Font << /F1 ${font} 0 R >> >> >>`,
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    ];
  });
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${kids}] /Count ${lines.length} >>`,
    ...pages,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets = objects.map((body, index) => {
    const offset = out.length;
    out += `${index + 1} 0 obj\n${body}\nendobj\n`;
    return String(offset).padStart(10, "0");
  });
  const xref = out.length;
  const size = objects.length + 1;
  out += `xref\n0 ${size}\n0000000000 65535 f \n${offsets.map((o) => `${o} 00000 n \n`).join("")}`;
  return `${out}trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
}

describe("readDocument", () => {
  it("reads a short text file as one part", async () => {
    const document = await readDocument(file("a.md", "# Notes\n\nA harness runs the loop."));

    expect(document.parts).toEqual([
      {
        url: `${document.url}#part=1`,
        title: "a.md",
        text: "# Notes\n\nA harness runs the loop.",
      },
    ]);
  });

  it("cuts a long file at word breaks", async () => {
    const document = await readDocument(file("a.txt", "word ".repeat(5000)));

    expect(document.parts.map((part) => part.title)).toEqual([
      "a.txt (part 1 of 3)",
      "a.txt (part 2 of 3)",
      "a.txt (part 3 of 3)",
    ]);
    for (const part of document.parts) {
      expect(part.text.length).toBeLessThanOrEqual(PART_CHARACTERS);
      expect(part.text.endsWith("word")).toBe(true);
    }
  });

  it("reads PDF text and names the pages", async () => {
    const document = await readDocument(file("a.pdf", pdf(["first page", "second page"])));

    expect(document.parts).toEqual([
      {
        url: `${document.url}#page=1&part=1`,
        title: "a.pdf (pages 1-2)",
        text: "first page\n\nsecond page",
      },
    ]);
  });

  it("refuses other types and files with no text", async () => {
    await expect(readDocument(file("a.png", "x"))).rejects.toThrow("Only .pdf");
    await expect(readDocument(file("a.txt", "  \n"))).rejects.toThrow("no readable text");
    await expect(readDocument(file("scan.pdf", pdf([""])))).rejects.toThrow("no readable text");
  });
});

describe("resolvePath", () => {
  it("accepts quoted, escaped, home and relative paths", () => {
    expect(resolvePath("'/x/my file.pdf'", "/base")).toBe("/x/my file.pdf");
    expect(resolvePath("/x/my\\ file.pdf ", "/base")).toBe("/x/my file.pdf");
    expect(resolvePath("~/a.md", "/base")).toBe(join(homedir(), "a.md"));
    expect(resolvePath("docs/a.md", "/base")).toBe("/base/docs/a.md");
  });
});
