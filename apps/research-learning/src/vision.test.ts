import { createCanvas, loadImage } from "@napi-rs/canvas";
import {
  createModels,
  fauxAssistantMessage,
  fauxProvider,
  type TranscriptContext,
} from "@earendil-works/pi-ai";
import { describe, expect, it } from "vitest";
import { MAX_SIDE, prepareImage, transcribe } from "./vision.ts";

function llm(answer: string, input: ("text" | "image")[] = ["text", "image"]) {
  const faux = fauxProvider({ models: [{ id: "eyes", input }] });
  const sent: string[] = [];
  faux.setResponses([
    (transcript: TranscriptContext) => {
      sent.push(JSON.stringify(transcript.messages));
      return fauxAssistantMessage(answer);
    },
  ]);
  const models = createModels();
  models.setProvider(faux.provider);
  return { models, model: faux.getModel(), sent };
}

describe("prepareImage", () => {
  it("shrinks a large image to a JPEG within the limit", async () => {
    const png = createCanvas(MAX_SIDE * 2, MAX_SIDE).toBuffer("image/png");

    const image = await loadImage(await prepareImage(png));

    expect([image.width, image.height]).toEqual([MAX_SIDE, MAX_SIDE / 2]);
  });
});

describe("transcribe", () => {
  it("sends the image and returns the text", async () => {
    const eyes = llm("A diagram of a loop.");

    expect(await transcribe(eyes, Buffer.from("jpeg"))).toBe("A diagram of a loop.");
    expect(eyes.sent[0]).toContain(Buffer.from("jpeg").toString("base64"));
  });

  it("returns nothing for an empty picture and refuses a text-only model", async () => {
    expect(await transcribe(llm("NO_CONTENT"), Buffer.from("x"))).toBe("");
    await expect(transcribe(llm("x", ["text"]), Buffer.from("x"))).rejects.toThrow(
      "cannot read images",
    );
  });
});
