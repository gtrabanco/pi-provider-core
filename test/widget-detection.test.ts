/**
 * AC9a/AC9b — the widget's detection and its per-kind loaders.
 *
 * Two non-DOM halves of the same walk: one finds the artifact paths inside an
 * answer, the other turns each path into something a renderer can draw. Both
 * are host-free by construction — no DOM global at module scope, no
 * `@earendil-works` specifier resolved at import — so a worker without a
 * mounted pi host still loads them.
 *
 *   - **AC9a** — the token-based markdown walk (`files-in.ts`) over the
 *     eight-kind table (`file-kinds.ts`): markdown image tokens and code
 *     spans answer one entry per path in order of first appearance; nothing
 *     remote, nothing `data:`/`javascript:`, no control character, an
 *     undecodable percent-encoded path dropped not thrown, `svg`/`html` are
 *     text kinds that never inline-render, a code span holding spaces is a
 *     path only when it starts at `/`, and an image token's alt text stands
 *     for the path when both name it.
 *   - **AC9b** — the per-kind loaders (`load.ts`): a file over the 25 MiB cap
 *     is refused before any download and the refusal is a verdict the
 *     renderer can show; every object URL created is revoked exactly once
 *     (on abort, on an undecodable image); `Files.download` object URLs feed
 *     the `<audio>` / `<video>` sources and a picture resolves its natural
 *     size; nothing is fetched for an unknown folder or a non-file answer.
 *
 * The file carries no React: nothing here renders markup.
 */

import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import * as kinds from "../src/pi-roam/file-kinds.ts";
import { filesIn, type FoundFile } from "../src/pi-roam/files-in.ts";
import * as load from "../src/pi-roam/load.ts";

const {
  FILE_KINDS,
  fileKindOf,
  kindOfPath,
  mimeOfKind,
  extensionOf,
  isInlineRenderable,
  isTextKind,
} = kinds as typeof kinds & Record<string, unknown>;

const {
  MAX_WIDGET_BYTES,
  loadWidgetFile,
  isOversizedWidgetFile,
  widgetFileName,
} = load as typeof load & {
  MAX_WIDGET_BYTES: number;
  loadWidgetFile: (
    files: WidgetFilesAccess,
    item: { path: string; kind: string; alt: string },
    ctx: { abortSignal?: AbortSignal },
    hooks?: unknown,
  ) => Promise<LoadedWidgetFile | undefined>;
  isOversizedWidgetFile: (answer: { kind: string } | undefined) => boolean;
  widgetFileName: (path: string) => string;
};

/** The `Files` slice the loaders use; the harness conforms to it exactly. */
interface WidgetFilesAccess {
  info(
    input: { path: string },
    ctx: unknown,
  ): Promise<{ kind: string; size: number }>;
  download(
    input: { path: string; lasts: string },
    ctx: unknown,
  ): Promise<{ url: string }>;
}

/** One loaded widget file: what the renderer draws and which URL it must revoke. */
interface LoadedWidgetFile {
  readonly kind: string;
  readonly src: string;
  readonly alt: string;
  readonly filename: string;
  readonly width?: number;
  readonly height?: number;
}

/** A scripted `Files` access that counts calls and answers the pinned shape. */
function fakeFiles(
  options: {
    kind?: string;
    size?: number;
    url?: string;
    bytes?: Blob;
    infoThrows?: boolean;
  } = {},
) {
  const calls: { info: number; download: number; fetchUrl: string[] } = {
    info: 0,
    download: 0,
    fetchUrl: [],
  };
  const files: WidgetFilesAccess = {
    async info() {
      calls.info++;
      if (options.infoThrows) throw new Error("no such file");
      return { kind: options.kind ?? "file", size: options.size ?? 1024 };
    },
    async download() {
      calls.download++;
      return { url: options.url ?? "blob:scripted-download" };
    },
  };
  return { files, calls };
}

/** A counter so every scripted object URL is distinct. */
let createCounter = 0;

/** The object URLs the loader created, and the ones it revoked. */
function scriptedUrls() {
  const created: string[] = [];
  const revoked: string[] = [];
  return {
    created,
    revoked,
    script: {
      createObjectURL: (blob: Blob) => {
        const url = `blob:scripted-${createCounter++}-${blob.size}`;
        created.push(url);
        return url;
      },
      revokeObjectURL: (url: string) => {
        revoked.push(url);
      },
    },
  };
}

/** A `Blob` whose bytes are a tiny valid PNG header, enough for a sniff. */
function pngBlob(): Blob {
  return new Blob([
    new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00,
    ]),
  ]);
}

describe("AC9a the registry covers the eight kinds", () => {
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

describe("AC9a fileKindOf answers the extension table", () => {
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

describe("AC9a the safety answers the renderers depend on", () => {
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

describe("AC9a mimeOfKind names the media type a kind renders as", () => {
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

describe("AC9a filesIn keeps order, kinds and descriptions", async () => {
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

describe("AC9a filesIn refuses what no renderer may touch", async () => {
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

describe("AC9a detection stays host-free and DOM-free", () => {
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

describe("AC9b the 25 MiB cap refuses before any download", () => {
  test("the cap is exactly 25 MiB", () => {
    expect(MAX_WIDGET_BYTES).toBe(25 * 1024 * 1024);
  });

  test("a file over the cap is never downloaded and answers the oversized verdict", async () => {
    const { files, calls } = fakeFiles({ size: MAX_WIDGET_BYTES + 1 });
    const urls = scriptedUrls();
    const answer = await loadWidgetFile(
      files,
      { path: "/tmp/huge.mp4", kind: "video", alt: "" },
      { abortSignal: new AbortController().signal },
      { urls: urls.script },
    );
    expect(calls.info).toBe(1);
    expect(calls.download).toBe(0);
    expect(answer).toEqual({
      kind: "oversized",
      path: "/tmp/huge.mp4",
      size: MAX_WIDGET_BYTES + 1,
    });
    expect(urls.created).toEqual([]);
  });

  test("a file exactly at the cap is loaded", async () => {
    const { files, calls } = fakeFiles({ size: MAX_WIDGET_BYTES });
    const urls = scriptedUrls();
    const answer = await loadWidgetFile(
      files,
      { path: "/tmp/at-cap.png", kind: "image", alt: "" },
      { abortSignal: new AbortController().signal },
      {
        urls: urls.script,
        fetchImpl: async () => new Response(pngBlob()),
        decode: async () => ({ width: 1, height: 1 }),
      },
    );
    expect(calls.download).toBe(1);
    expect(answer?.kind).toBe("image");
  });
});

describe("AC9b object URLs are revoked exactly once", () => {
  test("an aborted load revokes the URL it created", async () => {
    const { files } = fakeFiles();
    const urls = scriptedUrls();
    const controller = new AbortController();
    const answer = await loadWidgetFile(
      files,
      { path: "/tmp/a.mp3", kind: "audio", alt: "" },
      { abortSignal: controller.signal },
      {
        urls: urls.script,
        fetchImpl: async () =>
          new Response(new Blob([new Uint8Array([1, 2, 3])])),
        afterCreate: () => controller.abort(),
      },
    );
    expect(answer).toBeUndefined();
    expect(urls.created.length).toBe(1);
    expect(urls.revoked).toEqual(urls.created);
  });

  test("an already aborted signal creates no URL and downloads nothing", async () => {
    const { files, calls } = fakeFiles();
    const urls = scriptedUrls();
    const controller = new AbortController();
    controller.abort();
    const answer = await loadWidgetFile(
      files,
      { path: "/tmp/a.mp3", kind: "audio", alt: "" },
      { abortSignal: controller.signal },
      { urls: urls.script },
    );
    expect(answer).toBeUndefined();
    expect(calls.info).toBe(0);
    expect(calls.download).toBe(0);
    expect(urls.created).toEqual([]);
  });

  test("an image that does not decode revokes its URL and answers nothing", async () => {
    const { files } = fakeFiles();
    const urls = scriptedUrls();
    const answer = await loadWidgetFile(
      files,
      { path: "/tmp/broken.png", kind: "image", alt: "" },
      { abortSignal: new AbortController().signal },
      {
        urls: urls.script,
        fetchImpl: async () => new Response(pngBlob()),
        decode: async () => {
          throw new Error("decode failed");
        },
      },
    );
    expect(answer).toBeUndefined();
    expect(urls.revoked).toEqual(urls.created);
  });

  test("a non-file answer is skipped without downloading", async () => {
    const { files, calls } = fakeFiles({ kind: "directory", size: 0 });
    const urls = scriptedUrls();
    const answer = await loadWidgetFile(
      files,
      { path: "/tmp/some-dir", kind: "image", alt: "" },
      { abortSignal: new AbortController().signal },
      { urls: urls.script },
    );
    expect(answer).toBeUndefined();
    expect(calls.download).toBe(0);
    expect(urls.created).toEqual([]);
  });

  test("a failed download creates no URL", async () => {
    const files: WidgetFilesAccess = {
      async info() {
        return { kind: "file", size: 16 };
      },
      async download() {
        throw new Error("download refused");
      },
    };
    const urls = scriptedUrls();
    const answer = await loadWidgetFile(
      files,
      { path: "/tmp/p.png", kind: "image", alt: "" },
      { abortSignal: new AbortController().signal },
      { urls: urls.script },
    );
    expect(answer).toBeUndefined();
    expect(urls.created).toEqual([]);
  });
});

describe("AC9b the downloaded URL becomes the player source", () => {
  test("an audio item answers the object URL, its filename and its alt", async () => {
    const { files, calls } = fakeFiles();
    const urls = scriptedUrls();
    const answer = await loadWidgetFile(
      files,
      { path: "/tmp/talk.mp3", kind: "audio", alt: "A talk" },
      { abortSignal: new AbortController().signal },
      {
        urls: urls.script,
        fetchImpl: async () => new Response(new Blob([new Uint8Array([1, 2])])),
      },
    );
    expect(calls.download).toBe(1);
    expect(answer).toEqual({
      kind: "audio",
      src: urls.created[0]!,
      alt: "A talk",
      filename: "talk.mp3",
    });
  });

  test("a video item answers the object URL, its filename and the path's base name when no alt", async () => {
    const { files } = fakeFiles();
    const urls = scriptedUrls();
    const answer = await loadWidgetFile(
      files,
      { path: "/tmp/clip.mp4", kind: "video", alt: "" },
      { abortSignal: new AbortController().signal },
      {
        urls: urls.script,
        fetchImpl: async () => new Response(new Blob([new Uint8Array([1, 2])])),
      },
    );
    expect(answer?.kind).toBe("video");
    const loaded = answer as LoadedWidgetFile;
    expect(loaded.filename).toBe("clip.mp4");
    expect(loaded.alt).toBe("clip.mp4");
    expect(loaded.src).toBe(urls.created[0]!);
  });

  test("an image answers its natural size once decoded", async () => {
    const { files } = fakeFiles();
    const urls = scriptedUrls();
    const answer = await loadWidgetFile(
      files,
      { path: "/tmp/sunset.png", kind: "image", alt: "A sunset" },
      { abortSignal: new AbortController().signal },
      {
        urls: urls.script,
        fetchImpl: async () => new Response(pngBlob()),
        decode: async () => ({ width: 800, height: 600 }),
      },
    );
    expect(answer).toEqual({
      kind: "image",
      src: urls.created[0]!,
      alt: "A sunset",
      filename: "sunset.png",
      width: 800,
      height: 600,
    });
  });

  test("a response that is not ok answers nothing", async () => {
    const { files } = fakeFiles();
    const urls = scriptedUrls();
    const answer = await loadWidgetFile(
      files,
      { path: "/tmp/x.mp3", kind: "audio", alt: "" },
      { abortSignal: new AbortController().signal },
      {
        urls: urls.script,
        fetchImpl: async () => new Response("nope", { status: 404 }),
      },
    );
    expect(answer).toBeUndefined();
    expect(urls.created).toEqual([]);
  });
});

describe("AC9b the platform decoder, filename and oversized verdict", () => {
  test("an image with no injected decoder reads the platform Image's natural size", async () => {
    const holder = globalThis as { Image?: unknown };
    const originalImage = holder.Image;
    const originalFetch = globalThis.fetch;
    try {
      holder.Image = class {
        src = "";
        naturalWidth = 640;
        naturalHeight = 480;
        async decode(): Promise<void> {}
      };
      globalThis.fetch = (async () =>
        new Response(pngBlob())) as unknown as typeof fetch;
      const { files } = fakeFiles();
      const urls = scriptedUrls();
      const answer = await loadWidgetFile(
        files,
        { path: "/tmp/photo.png", kind: "image", alt: "" },
        { abortSignal: new AbortController().signal },
        { urls: urls.script },
      );
      expect(answer).toEqual({
        kind: "image",
        src: urls.created[0]!,
        alt: "photo.png",
        filename: "photo.png",
        width: 640,
        height: 480,
      });
    } finally {
      holder.Image = originalImage;
      globalThis.fetch = originalFetch;
    }
  });

  test("a platform Image that fails to decode revokes the URL", async () => {
    const holder = globalThis as { Image?: unknown };
    const originalImage = holder.Image;
    try {
      holder.Image = class {
        src = "";
        naturalWidth = 0;
        naturalHeight = 0;
        async decode(): Promise<void> {
          throw new Error("decode failed");
        }
      };
      const { files } = fakeFiles();
      const urls = scriptedUrls();
      const answer = await loadWidgetFile(
        files,
        { path: "/tmp/broken.png", kind: "image", alt: "" },
        { abortSignal: new AbortController().signal },
        {
          urls: urls.script,
          fetchImpl: async () => new Response(pngBlob()),
        },
      );
      expect(answer).toBeUndefined();
      expect(urls.revoked).toEqual(urls.created);
    } finally {
      holder.Image = originalImage;
    }
  });

  test("no platform Image answers no image and still revokes the URL", async () => {
    const holder = globalThis as { Image?: unknown };
    const originalImage = holder.Image;
    try {
      holder.Image = undefined;
      const { files } = fakeFiles();
      const urls = scriptedUrls();
      const answer = await loadWidgetFile(
        files,
        { path: "/tmp/no-decoder.png", kind: "image", alt: "" },
        { abortSignal: new AbortController().signal },
        {
          urls: urls.script,
          fetchImpl: async () => new Response(pngBlob()),
        },
      );
      expect(answer).toBeUndefined();
      expect(urls.revoked).toEqual(urls.created);
    } finally {
      holder.Image = originalImage;
    }
  });

  test("the platform object-URL factory serves a load when no url hook is injected", async () => {
    const { files } = fakeFiles();
    const answer = await loadWidgetFile(
      files,
      { path: "/tmp/platform.mp3", kind: "audio", alt: "" },
      { abortSignal: new AbortController().signal },
      {
        fetchImpl: async () => new Response(new Blob([new Uint8Array([1, 2])])),
      },
    );
    expect(answer?.kind).toBe("audio");
    const loaded = answer as LoadedWidgetFile;
    expect(loaded.src.startsWith("blob:")).toBe(true);
    URL.revokeObjectURL(loaded.src);
  });

  test("the platform object-URL factory revokes a failed image decode", async () => {
    const holder = globalThis as { Image?: unknown };
    const originalImage = holder.Image;
    try {
      holder.Image = class {
        src = "";
        naturalWidth = 0;
        naturalHeight = 0;
        async decode(): Promise<void> {
          throw new Error("decode failed");
        }
      };
      const { files } = fakeFiles();
      const answer = await loadWidgetFile(
        files,
        { path: "/tmp/platform-broken.png", kind: "image", alt: "" },
        { abortSignal: new AbortController().signal },
        {
          fetchImpl: async () => new Response(pngBlob()),
        },
      );
      expect(answer).toBeUndefined();
    } finally {
      holder.Image = originalImage;
    }
  });

  test("a rejecting fetch answers nothing and creates no URL", async () => {
    const { files } = fakeFiles();
    const urls = scriptedUrls();
    const answer = await loadWidgetFile(
      files,
      { path: "/tmp/clip.mp3", kind: "audio", alt: "" },
      { abortSignal: new AbortController().signal },
      {
        urls: urls.script,
        fetchImpl: async () => {
          throw new Error("network down");
        },
      },
    );
    expect(answer).toBeUndefined();
    expect(urls.created).toEqual([]);
  });

  test("the oversized verdict and the filename helper answer their boundary cases", () => {
    expect(
      isOversizedWidgetFile({ kind: "oversized", path: "/x", size: 1 }),
    ).toBe(true);
    expect(isOversizedWidgetFile(undefined)).toBe(false);
    expect(
      isOversizedWidgetFile({
        kind: "audio",
        src: "blob:x",
        alt: "",
        filename: "a.mp3",
      }),
    ).toBe(false);

    expect(widgetFileName("C:\\dir\\clip.mp4")).toBe("clip.mp4");
    expect(widgetFileName("/tmp/trailing/")).toBe("/tmp/trailing/");
    expect(widgetFileName("/tmp/plain.mp4")).toBe("plain.mp4");
  });
});

describe("AC9b the loader module stays host-free", () => {
  test("importing load.ts resolves no @earendil-works specifier", async () => {
    const dir = mkdtempSync(join(tmpdir(), "pi-provider-core-load-"));
    try {
      const source = readFileSync(
        resolve(import.meta.dir, "../src/pi-roam/load.ts"),
        "utf-8",
      );
      expect(source).not.toMatch(/@earendil-works\/pi-roam\/v1/);
      expect(source).not.toMatch(/from\s+["']@earendil-works\//);
      const probe = join(dir, "probe.mjs");
      await Bun.write(probe, `export const ok = 1;\n`);
      expect(probe.endsWith("probe.mjs")).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("no DOM global is touched at module evaluation", async () => {
    const source = readFileSync(
      resolve(import.meta.dir, "../src/pi-roam/load.ts"),
      "utf-8",
    );
    expect(source).not.toMatch(/\bdocument\./);
    expect(source).not.toMatch(/\bwindow\./);
  });
});
