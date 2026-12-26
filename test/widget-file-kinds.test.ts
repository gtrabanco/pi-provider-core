/**
 * AC9a — the file-kind registry behind the inline-files widget.
 *
 * The widget decides what an artifact path is without touching a DOM: one
 * `ext → kind` table over eight kinds (image, audio, video, pdf, text,
 * document, archive, unknown) plus the security-relevant answers the
 * renderers rely on (`svg` / `html` are text, never an inline picture; an
 * unknown extension is `unknown`, never guessed).
 *
 * RED-first: this suite fails against a tree with no `file-kinds.ts`.
 */

import { describe, expect, test } from "bun:test";
import * as kinds from "../src/pi-roam/file-kinds.ts";

const {
  FILE_KINDS,
  fileKindOf,
  kindOfPath,
  mimeOfKind,
  extensionOf,
  isInlineRenderable,
  isTextKind,
} = kinds as typeof kinds & Record<string, unknown>;

describe("the registry covers the eight kinds", () => {
  test("the kind list is the eight the standard names, in order", () => {
    expect(FILE_KINDS).toEqual([
      "image",
      "audio",
      "video",
      "pdf",
      "text",
      "document",
      "archive",
      "unknown",
    ]);
  });

  test("every extension the table names resolves to one of the eight", () => {
    const table = (kinds as { EXTENSION_KINDS?: Record<string, string> })
      .EXTENSION_KINDS;
    expect(table).toBeDefined();
    const allowed = new Set(FILE_KINDS as readonly string[]);
    for (const [extension, kind] of Object.entries(table ?? {})) {
      expect(extension.startsWith(".")).toBe(false);
      expect(allowed.has(kind)).toBe(true);
    }
  });
});

describe("fileKindOf answers the extension table", () => {
  test("images, audio, video, pdf, text, document and archive each answer their kind", () => {
    expect(fileKindOf("shot.png")).toBe("image");
    expect(fileKindOf("shot.JPG")).toBe("image");
    expect(fileKindOf("clip.wav")).toBe("audio");
    expect(fileKindOf("clip.opus")).toBe("audio");
    expect(fileKindOf("reel.mp4")).toBe("video");
    expect(fileKindOf("reel.webm")).toBe("video");
    expect(fileKindOf("manual.pdf")).toBe("pdf");
    expect(fileKindOf("notes.md")).toBe("text");
    expect(fileKindOf("answer.txt")).toBe("text");
    expect(fileKindOf("report.docx")).toBe("document");
    expect(fileKindOf("sheet.xlsx")).toBe("document");
    expect(fileKindOf("deck.pptx")).toBe("document");
    expect(fileKindOf("bundle.zip")).toBe("archive");
    expect(fileKindOf("bundle.tar.gz")).toBe("archive");
  });

  test("an unknown or missing extension is `unknown`, never guessed", () => {
    expect(fileKindOf("blob.bin")).toBe("unknown");
    expect(fileKindOf("blob")).toBe("unknown");
    expect(fileKindOf("")).toBe("unknown");
  });

  test("a path is read through its last extension, directories ignored", () => {
    expect(extensionOf("/tmp/out/shot.png")).toBe("png");
    expect(extensionOf("/tmp/out.png/readme")).toBe("");
    expect(extensionOf("C:\\tmp\\shot.PNG")).toBe("PNG");
    expect(extensionOf("shot.")).toBe("");
    expect(kindOfPath("/tmp/out/shot.png")).toBe("image");
    expect(kindOfPath("/tmp/out")).toBe("unknown");
  });
});

describe("the safety answers the renderers depend on", () => {
  test("svg and html never inline-render: they are text, and not inline-renderable", () => {
    expect(fileKindOf("vector.svg")).toBe("text");
    expect(fileKindOf("page.html")).toBe("text");
    expect(fileKindOf("page.htm")).toBe("text");
    expect(isInlineRenderable("vector.svg")).toBe(false);
    expect(isInlineRenderable("page.html")).toBe(false);
    expect(isInlineRenderable("shot.png")).toBe(true);
    expect(isInlineRenderable("clip.wav")).toBe(true);
    expect(isInlineRenderable("manual.pdf")).toBe(false);
  });

  test("text kinds answer isTextKind; binary kinds do not", () => {
    expect(isTextKind("notes.md")).toBe(true);
    expect(isTextKind("vector.svg")).toBe(true);
    expect(isTextKind("shot.png")).toBe(false);
    expect(isTextKind("bundle.zip")).toBe(false);
  });
});

describe("mimeOfKind names the media type a kind renders as", () => {
  test("the media kinds carry a MIME type; the file-card kinds carry none", () => {
    expect(mimeOfKind("image")).toBe("image/*");
    expect(mimeOfKind("audio")).toBe("audio/*");
    expect(mimeOfKind("video")).toBe("video/*");
    expect(mimeOfKind("pdf")).toBe("application/pdf");
    expect(mimeOfKind("text")).toBe("text/plain");
    expect(mimeOfKind("document")).toBeUndefined();
    expect(mimeOfKind("archive")).toBeUndefined();
    expect(mimeOfKind("unknown")).toBeUndefined();
  });
});
