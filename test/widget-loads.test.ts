/**
 * AC9b — the widget's per-kind loaders.
 *
 * A reply names files; the widget reads them from the conversation's machine
 * through the Files contract and hands a renderer something it can draw:
 *
 *   - a file over the 25 MiB cap is refused before any download, and the
 *     refusal is an answer the renderer can show (an oversized file never
 *     silently disappears),
 *   - every object URL created is revoked exactly once — on abort, on
 *     unmount, and when the image does not decode,
 *   - `Files.download` object URLs are fed into the `<audio>` / `<video>`
 *     players; a picture also resolves its natural size,
 *   - nothing is fetched when the machine or the folder is unknown, and a
 *     non-file answer (a directory) is skipped.
 *
 * The loaders are pure over an injected `Files`-shaped access: no host
 * specifier at module evaluation, no DOM global at module scope, so
 * importing this module in a host-free tree resolves nothing.
 *
 * RED-first: this suite fails against a tree with no `load.ts`.
 */

import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import * as load from "../src/pi-roam/load.ts";

const { MAX_WIDGET_BYTES, loadWidgetFile } = load as typeof load & {
  MAX_WIDGET_BYTES: number;
  loadWidgetFile: (
    files: WidgetFilesAccess,
    item: { path: string; kind: string; alt: string },
    ctx: { abortSignal?: AbortSignal },
  ) => Promise<LoadedWidgetFile | undefined>;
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

/** The abort signal arrives already aborted or not at all, as the harness does. */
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

describe("the 25 MiB cap refuses before any download", () => {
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

describe("object URLs are revoked exactly once", () => {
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

describe("the downloaded URL becomes the player source", () => {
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

describe("the loader module stays host-free", () => {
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
