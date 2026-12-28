import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MAX_SCANNED_PAGES, PART_CHARACTERS, readDocument, resolvePath } from "./files.ts";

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

/** Stands for a scanned page: one grey pixel stretched over the whole page. */
const SCAN = Symbol("scan");

/** Reads nothing from a picture unless a test says otherwise. */
const blind = { transcribe: async () => "" };

/** A minimal PDF with one line of text, or one scan, per page. */
function pdf(lines: (string | typeof SCAN)[]): string {
  const font = 3 + lines.length * 2;
  const kids = lines.map((_, index) => `${3 + index * 2} 0 R`).join(" ");
  const pages = lines.flatMap((line, index) => {
    let stream = line ? `BT /F1 12 Tf 20 100 Td (${String(line)}) Tj ET` : "";
    if (line === SCAN) stream = "q 300 0 0 200 0 0 cm BI /W 1 /H 1 /CS /G /BPC 8 ID A EI Q";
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
    const document = await readDocument(file("a.md", "# Notes\n\nA harness runs the loop."), blind);

    expect(document.parts).toEqual([
      {
        url: `${document.url}#part=1`,
        title: "a.md",
        text: "# Notes\n\nA harness runs the loop.",
      },
    ]);
  });

  it("cuts a long file at word breaks", async () => {
    const document = await readDocument(file("a.txt", "word ".repeat(5000)), blind);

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
    const document = await readDocument(file("a.pdf", pdf(["first page", "second page"])), blind);

    expect(document.parts).toEqual([
      {
        url: `${document.url}#page=1&part=1`,
        title: "a.pdf (pages 1-2)",
        text: "first page\n\nsecond page",
      },
    ]);
  });

  it("transcribes scanned pages and keeps the text of the others", async () => {
    const seen: Buffer[] = [];
    const statuses: string[] = [];

    const document = await readDocument(file("a.pdf", pdf(["typed page", SCAN])), {
      transcribe: async (jpeg) => {
        seen.push(jpeg);
        return "scanned words";
      },
      onStatus: (text) => statuses.push(text),
    });

    expect(document.parts[0]?.text).toBe("typed page\n\nscanned words");
    expect(seen).toHaveLength(1);
    expect(seen[0]?.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
    expect(statuses).toEqual(["Reading scanned page 1 of 1..."]);
  });

  it("reports a scanned page it could not read and keeps the rest", async () => {
    const document = await readDocument(file("a.pdf", pdf(["typed page", SCAN])), {
      transcribe: async () => {
        throw new Error("model down");
      },
    });

    expect(document.parts[0]?.text).toBe("typed page");
    expect(document.warnings).toEqual(["Could not read page 2 of a.pdf: model down"]);
  });

  it("stops at the limit of scanned pages and says so", async () => {
    let calls = 0;

    const document = await readDocument(
      file("a.pdf", pdf(Array.from({ length: MAX_SCANNED_PAGES + 1 }, () => SCAN))),
      { transcribe: async () => `page ${++calls}` },
    );

    expect(calls).toBe(MAX_SCANNED_PAGES);
    expect(document.warnings[0]).toContain(`only the first ${MAX_SCANNED_PAGES}`);
  });

  it("reads an image", async () => {
    const path = join(dir, "a.png");
    writeFileSync(path, createCanvas(10, 10).toBuffer("image/png"));

    const document = await readDocument(path, { transcribe: async () => "a chart" });

    expect(document.parts).toEqual([
      { url: `${document.url}#part=1`, title: "a.png", text: "a chart" },
    ]);
  });

  it("refuses other types and files with no text", async () => {
    await expect(readDocument(file("a.gif", "x"), blind)).rejects.toThrow("Only .pdf");
    await expect(readDocument(file("a.txt", "  \n"), blind)).rejects.toThrow("Nothing to read");
    await expect(readDocument(file("scan.pdf", pdf([""])), blind)).rejects.toThrow(
      "Nothing to read",
    );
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
