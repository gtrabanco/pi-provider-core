/**
 * AC9a — the token-based markdown walk that finds artifact paths.
 *
 * The widget never reads the DOM and never regexes raw markdown: it walks the
 * markdown token stream, keeps the order a path first appears and answers one
 * entry per path. The safety rules carry over from the harness floor
 * (`mediaIn`) and are extended to the eight kinds: nothing remote, nothing
 * `data:`/`javascript:`, no control character, `svg`/`html` never
 * inline-render, a code span holding spaces is a path only when it starts at
 * `/`, and an image token's alt text stands for the path when both name it.
 *
 * RED-first: this suite fails against a tree with no `files-in.ts`.
 */

import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { filesIn, type FoundFile } from "../src/pi-roam/files-in.ts";

describe("filesIn keeps order, kinds and descriptions", async () => {
  test("markdown tokens and code spans answer one entry per path, in order", async () => {
    const found = await filesIn(
      "`one.png` and ![Second](two%20words.JPG)\n\n![First](one.png)\n\n- `/tmp/my image.webp`\n\n- `/tmp/said.mp3`\n\nCheck `out.wav`.",
    );
    expect(found).toEqual([
      { kind: "image", path: "one.png", alt: "First" },
      { kind: "image", path: "two words.JPG", alt: "Second" },
      { kind: "image", path: "/tmp/my image.webp", alt: "" },
      { kind: "audio", path: "/tmp/said.mp3", alt: "" },
      { kind: "audio", path: "out.wav", alt: "" },
    ] satisfies FoundFile[]);
  });

  test("a path named twice keeps its first position and its alt text", async () => {
    const found = await filesIn(
      "`shot.png`\n\n![A sunset](shot.png)\n\n![Another](shot.png)",
    );
    expect(found).toEqual([
      { kind: "image", path: "shot.png", alt: "A sunset" },
    ]);
  });

  test("the six artifact kinds come through one walk", async () => {
    const found = await filesIn(
      [
        "![Chart](chart.png)",
        "- `/tmp/talk.mp4`",
        "- `manual.pdf`",
        "- `report.docx`",
        "- `bundle.zip`",
        "- `notes.md`",
        "- `blob.bin`",
      ].join("\n"),
    );
    expect(found.map((entry) => entry.kind)).toEqual([
      "image",
      "video",
      "pdf",
      "document",
      "archive",
      "text",
      "unknown",
    ]);
  });

  test("a sound path in a code span and a picture's alt text over its path's name", async () => {
    const found = await filesIn(
      "`tts-kokoro-ab1.mp3`\n\n![A sunset](/home/ana/sunset.png)",
    );
    expect(found).toEqual([
      { kind: "audio", path: "tts-kokoro-ab1.mp3", alt: "" },
      { kind: "image", path: "/home/ana/sunset.png", alt: "A sunset" },
    ]);
  });
});

describe("filesIn refuses what no renderer may touch", async () => {
  test("remote URLs, //host paths and data:/javascript: sources are never paths", async () => {
    expect(
      await filesIn(
        [
          "![Remote](https://example.com/image.jpg)",
          "![Remote](http://example.com/image.jpg)",
          "![](//example.com/b.png)",
          "`data:image/png,abc.png`",
          "`javascript:alert(1).js`",
          "![](data:image/png;base64,AAAA.png)",
        ].join("\n"),
      ),
    ).toEqual([]);
  });

  test("a control character in the path drops the entry", async () => {
    expect(await filesIn("`bad\u0000name.png`")).toEqual([]);
    expect(await filesIn("`tabbed\tname.png`")).toEqual([]);
    expect(await filesIn("![x](bad%00name.png)")).toEqual([]);
  });

  test("svg and html are text kinds that never inline-render", async () => {
    const found = await filesIn("![](vector.svg)\n\n`page.html`");
    expect(found).toEqual([
      { kind: "text", path: "vector.svg", alt: "" },
      { kind: "text", path: "page.html", alt: "" },
    ]);
  });

  test("a code span with spaces is a path only when it starts at /", async () => {
    expect(await filesIn("`convert in.jpg out.png`")).toEqual([]);
    expect(await filesIn("`not a path.png`")).toEqual([]);
    expect(await filesIn("`/tmp/two words.png`")).toEqual([
      { kind: "image", path: "/tmp/two words.png", alt: "" },
    ]);
  });

  test("fenced code blocks, ordinary links and commands are never files", async () => {
    expect(
      await filesIn(
        [
          "```md",
          "![Example](one.png)",
          "```",
          "",
          "[Link](two.png) `convert in.jpg out.png` ![](bad%ZZ.png)",
        ].join("\n"),
      ),
    ).toEqual([]);
  });

  test("a percent-encoded path that does not decode is dropped, not thrown", async () => {
    expect(await filesIn("![Bad](bad%ZZ.png)")).toEqual([]);
  });

  test("nothing to find answers an empty list fast and safely", async () => {
    expect(await filesIn("")).toEqual([]);
    expect(await filesIn("just prose, no files here")).toEqual([]);
  });
});

describe("the walk is host-free and DOM-free (AC9a)", () => {
  test("the detection modules touch no DOM global", () => {
    for (const file of ["file-kinds.ts", "files-in.ts"]) {
      const source = readFileSync(
        resolve(import.meta.dir, "..", "src", "pi-roam", file),
        "utf-8",
      );
      expect(source).not.toMatch(/document\.|window\./);
    }
  });

  test("importing the walk in a host-free tree resolves no @earendil-works specifier", async () => {
    const dir = mkdtempSync(join(tmpdir(), "pi-provider-core-files-in-"));
    try {
      const probe = join(dir, "probe.mjs");
      const entry = resolve(
        import.meta.dir,
        "..",
        "src",
        "pi-roam",
        "files-in.ts",
      );
      writeFileSync(
        probe,
        `const m = await import(${JSON.stringify(pathToFileURL(entry).href)});\n` +
          `process.stdout.write(typeof m.filesIn);\n`,
      );
      const proc = Bun.spawnSync([process.execPath, probe], {
        cwd: resolve(import.meta.dir, ".."),
      });
      expect(proc.stderr.toString()).not.toContain("@earendil-works");
      expect(proc.exitCode).toBe(0);
      expect(proc.stdout.toString()).toContain("function");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
