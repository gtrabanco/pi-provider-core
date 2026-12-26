/**
 * AC9c — the widget's per-kind renderers and the theme slot (AC9d).
 *
 * The loader answers what a file is; this suite pins what it looks like. One
 * renderer per kind — the images' grid and viewer, the audio stack, the
 * `<video>` element, the pdf/text/compact file cards, and the `oversized`
 * verdict that must never disappear — and one theme slot through which every
 * visual decision arrives from the consumer.
 *
 * The module is a `.tsx` with no DOM import: React's `createElement` and the
 * JSX runtime are the only platform it names, so the suite renders every
 * component through `react-dom/server`'s `renderToStaticMarkup` in a
 * host-free tree and asserts markup, attributes and the theme's values.
 *
 * RED-first: this suite fails against a tree with no `gallery.tsx`.
 */

import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import * as gallery from "../src/pi-roam/gallery.tsx";
import * as theme from "../src/pi-roam/theme.ts";

interface Theme {
  readonly gap: string;
  readonly radius: string;
  readonly surface: string;
  readonly border: string;
  readonly text: string;
  readonly muted: string;
  readonly maxPreviewChars: number;
  readonly controlHeight: string;
}

interface Loaded {
  readonly kind: string;
  readonly src: string;
  readonly alt: string;
  readonly filename: string;
  readonly width?: number;
  readonly height?: number;
}

const NEUTRAL: Theme = {
  gap: "0.75em",
  radius: "8px",
  surface: "#f6f6f6",
  border: "1px solid #d0d0d0",
  text: "#111111",
  muted: "#666666",
  maxPreviewChars: 1200,
  controlHeight: "2rem",
};

/** Render a component through the server renderer, as the page host would. */
function html(element: unknown): string {
  return renderToStaticMarkup(
    element as Parameters<typeof renderToStaticMarkup>[0],
  );
}

const mod = gallery as typeof gallery & {
  FileCard?: (props: Record<string, unknown>) => unknown;
  FileCardMedia?: (props: Record<string, unknown>) => unknown;
  renderFile?: (answer: unknown, props: Record<string, unknown>) => unknown;
};

const themeMod = theme as typeof theme & {
  DEFAULT_WIDGET_THEME?: Theme;
  widgetTheme?: (overrides?: Partial<Theme>) => Theme;
};

describe("AC9d theme slot", () => {
  test("the default look is neutral and carries no provider palette", () => {
    expect(themeMod.DEFAULT_WIDGET_THEME).toBeDefined();
    const theme = themeMod.DEFAULT_WIDGET_THEME as Theme;
    expect(typeof theme.gap).toBe("string");
    expect(typeof theme.radius).toBe("string");
    expect(typeof theme.surface).toBe("string");
    expect(typeof theme.border).toBe("string");
    expect(typeof theme.text).toBe("string");
    expect(typeof theme.muted).toBe("string");
    expect(typeof theme.controlHeight).toBe("string");
    expect(typeof theme.maxPreviewChars).toBe("number");
    const palette = JSON.stringify(theme);
    expect(palette).not.toMatch(/nan|qdiv0/i);
  });

  test("a consumer override lands in the rendered markup and keeps the rest", () => {
    const themed = themeMod.widgetTheme?.({
      surface: "#000000",
      gap: "2em",
    }) as Theme;
    expect(themed.surface).toBe("#000000");
    expect(themed.gap).toBe("2em");
    expect(themed.radius).toBe(NEUTRAL.radius);
    expect(themeMod.widgetTheme?.({})).toEqual(
      themeMod.DEFAULT_WIDGET_THEME as Theme,
    );
    const markup = html(
      mod.FileCard?.({
        answer: {
          kind: "pdf",
          path: "reports/q3.pdf",
          filename: "q3.pdf",
          size: 4096,
        },
        theme: themed,
      }),
    );
    expect(markup).toContain("#000000");
    expect(markup).toContain("2em");
  });

  test("the maxPreviewChars knob bounds what a text preview shows", () => {
    const markup = html(
      mod.FileCardMedia?.({
        answer: { kind: "text", path: "log.txt", filename: "log.txt" },
        preview: "abcdefghij".repeat(20),
        theme: themeMod.widgetTheme?.({ maxPreviewChars: 25 }) as Theme,
      }),
    );
    expect(markup).toContain("abcdefghijabcdefghijabcde…");
    expect(markup).not.toContain("abcdefghij".repeat(3));
  });
});

describe("AC9c per-kind renderers", () => {
  test("images render an img with the alt, the natural size and the theme's radius", () => {
    const markup = html(
      mod.renderFile?.(
        {
          kind: "image",
          src: "blob:one",
          alt: "a generated picture",
          filename: "one.png",
          width: 640,
          height: 480,
        } satisfies Loaded,
        { theme: NEUTRAL, onRetry: () => undefined },
      ),
    );
    expect(markup).toContain("<img");
    expect(markup).toContain('src="blob:one"');
    expect(markup).toContain('alt="a generated picture"');
    expect(markup).toContain('width="640"');
    expect(markup).toContain('height="480"');
    expect(markup).toContain(NEUTRAL.radius);
  });

  test("audio renders a player with controls and a metadata preload", () => {
    const markup = html(
      mod.renderFile?.(
        {
          kind: "audio",
          src: "blob:sound",
          alt: "the spoken reply",
          filename: "reply.mp3",
        },
        { theme: NEUTRAL },
      ),
    );
    expect(markup).toContain("<audio");
    expect(markup).toContain('controls=""');
    expect(markup).toContain('preload="metadata"');
    expect(markup).toContain('src="blob:sound"');
    expect(markup).toMatch(/aria-label="the spoken reply"/);
    expect(markup).toContain("reply.mp3");
  });

  test("video renders the inline element with the play-safe attributes", () => {
    const markup = html(
      mod.renderFile?.(
        {
          kind: "video",
          src: "blob:clip",
          alt: "the recording",
          filename: "clip.mp4",
        },
        { theme: NEUTRAL },
      ),
    );
    expect(markup).toContain("<video");
    expect(markup).toContain('controls=""');
    expect(markup).toContain('preload="metadata"');
    expect(markup).toMatch(/playsInline|playsinline/i);
    expect(markup).toContain('src="blob:clip"');
  });

  test("a pdf becomes a FileCard row with Download and Open actions", () => {
    const markup = html(
      mod.FileCard?.({
        answer: {
          kind: "pdf",
          path: "reports/q3.pdf",
          filename: "q3.pdf",
          size: 4096,
        },
        theme: NEUTRAL,
        onOpen: () => undefined,
        onDownload: () => undefined,
      }),
    );
    expect(markup).toContain("q3.pdf");
    expect(markup).toMatch(/open/i);
    expect(markup).toMatch(/download/i);
    expect(markup).toContain("<button");
  });

  test("a text file renders a bounded preview through FileCardMedia", () => {
    const long = "x".repeat(NEUTRAL.maxPreviewChars * 2);
    const markup = html(
      mod.FileCardMedia?.({
        answer: { kind: "text", path: "notes.md", filename: "notes.md" },
        preview: long,
        theme: NEUTRAL,
      }),
    );
    expect(markup).toContain("notes.md");
    expect(markup.length).toBeLessThan(long.length);
    expect(markup).toContain("…");
  });

  test("documents, archives and unknown extensions render compact cards", () => {
    for (const kind of ["document", "archive", "unknown"]) {
      const markup = html(
        mod.renderFile?.(
          { kind, path: `files/thing.${kind}`, filename: `thing.${kind}` },
          { theme: NEUTRAL },
        ),
      );
      expect(markup).toContain(`thing.${kind}`);
      expect(markup).toContain("<button");
    }
  });

  test("an oversized file never disappears — the card says it is too large", () => {
    const markup = html(
      mod.renderFile?.(
        { kind: "oversized", path: "huge.bin", size: 40 * 1024 * 1024 },
        { theme: NEUTRAL },
      ),
    );
    expect(markup).toContain("huge.bin");
    expect(markup).toMatch(/too large|25 MiB|oversized/i);
    expect(markup).toContain("<button");
  });

  test("nothing to draw renders nothing, never a broken card", () => {
    expect(html(mod.renderFile?.(undefined, { theme: NEUTRAL }))).toBe("");
    expect(
      html(
        mod.renderFile?.(
          { kind: "audio", src: "", alt: "", filename: "" },
          { theme: NEUTRAL },
        ),
      ),
    ).toBe("");
  });
});

describe("AC9c the namespace stays host-free", () => {
  test("`./pi-roam` exports the lazy door, not the React components", async () => {
    const namespace = (await import("../src/pi-roam/index.ts")) as Record<
      string,
      unknown
    >;
    expect(typeof namespace.loadWidgetGallery).toBe("function");
    expect(namespace.FileCard).toBeUndefined();
    expect(namespace.renderFile).toBeUndefined();
    expect(typeof namespace.DEFAULT_WIDGET_THEME).toBe("object");
    expect(typeof namespace.widgetTheme).toBe("function");
    const loaded = await (
      namespace.loadWidgetGallery as () => Promise<Record<string, unknown>>
    )();
    expect(typeof loaded.renderFile).toBe("function");
    expect(typeof loaded.FileCard).toBe("function");
    expect(typeof loaded.WidgetGallery).toBe("function");
  });
});
