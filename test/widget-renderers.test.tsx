/**
 * AC9c/AC9d/AC9e/AC9f — the widget's renderers, its theme slot and its page
 * contract.
 *
 * The render half of the widget: what a loaded file looks like, the one theme
 * slot every visual decision arrives through, and the two places a host draws
 * them — the transcript's `AnswerFoot` (through one `componentOf` slot) and
 * the page stand-ins under `/v1/testing/page`.
 *
 *   - **AC9c** — one renderer per kind (image grid/viewer, audio stack, the
 *     `<video>` element, pdf/text/compact cards, the `oversized` verdict that
 *     never disappears) and the namespace shield: `./pi-roam` exports the
 *     lazy door, never the React components.
 *   - **AC9d** — the theme slot: a neutral default with no provider palette
 *     and an override that lands in the rendered markup.
 *   - **AC9e** — the agent-facing prompt section: a `WorkerPromptSection`
 *     whose key and per-request text teach the artifact-writing convention
 *     and the safety rules detection enforces, provider-parametric.
 *   - **AC9f** — the `AnswerFoot` anchor through one `componentOf` slot, and
 *     the page tests that mount the widget through pi-roam's page stand-ins.
 *
 * DOM note: the page half imports `@earendil-works/pi-roam/v1/testing/page`
 * first, as pi-roam's own page tests do (the register loads before React DOM
 * resolves the DOM and the `.tsx` loader). The renderer, theme and prompt
 * halves need no DOM: they render through `react-dom/server`.
 */

import { describe, expect, test } from "bun:test";
import "@earendil-works/pi-roam/v1/testing/page";
import { renderToStaticMarkup } from "react-dom/server";
import * as gallery from "../src/pi-roam/gallery.tsx";
import * as theme from "../src/pi-roam/theme.ts";
import * as promptSection from "../src/pi-roam/prompt-section.ts";
import * as answerFoot from "../src/pi-roam/answer-foot.tsx";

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

const THEME = NEUTRAL;

/** The `AnswerFoot` component prop shape the built-in foot stands in for. */
const BuiltIn = (): string => "built-in-foot";

const promptMod = promptSection as typeof promptSection & {
  widgetPromptSection?: (options?: Record<string, unknown>) => {
    readonly key: string;
    readonly render: () => string | undefined | Promise<string | undefined>;
  };
};

const footMod = answerFoot as typeof answerFoot & {
  widgetAnswerFoot?: (options?: Record<string, unknown>) => unknown;
  answerFootEntry?: (options?: Record<string, unknown>) => {
    readonly token: { readonly name?: string };
    readonly component: unknown;
    readonly replaces?: true;
  };
  WidgetAnswerFoot?: (props: Record<string, unknown>) => unknown;
};

const widgetNamespace = await import("../src/pi-roam/index.ts");
const { loadWidgetGallery, loadAnswerFoot } = widgetNamespace as unknown as {
  loadWidgetGallery: () => Promise<{
    readonly renderFile: (
      answer: unknown,
      props: Record<string, unknown>,
    ) => unknown;
    readonly WidgetGallery: (props: Record<string, unknown>) => unknown;
  }>;
  loadAnswerFoot: () => Promise<{
    readonly WidgetAnswerFoot: (props: Record<string, unknown>) => unknown;
    readonly answerFootEntry: (componentOf: unknown) => {
      readonly token: { readonly name?: string };
      readonly replaces?: true;
    };
  }>;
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

describe("AC9e the agent-facing prompt section", () => {
  test("the section is a worker prompt section with a stable key", async () => {
    const section = promptMod.widgetPromptSection?.();
    expect(section).toBeDefined();
    expect(section?.key).toBe("widget_artifacts");
    const text = await section?.render();
    expect(typeof text).toBe("string");
  });

  test("the text teaches the artifact-writing convention and the safety rules", async () => {
    const text = (await promptMod.widgetPromptSection?.()?.render()) ?? "";
    // the convention: write the file, name its path in the reply
    expect(text).toMatch(/path/i);
    expect(text).toMatch(/markdown/i);
    // the two forms the walk reads
    expect(text).toContain("![");
    expect(text).toContain("`");
    // the safety rules the detection module enforces
    expect(text).toMatch(/local/i);
    expect(text).toMatch(/svg/i);
    expect(text).toMatch(/25 MiB|25MB|25 MB/);
  });

  test("the section is provider-parametric — no brand, no palette", async () => {
    const text = (await promptMod.widgetPromptSection?.()?.render()) ?? "";
    expect(text).not.toMatch(/nan|qdiv0/i);
    const branded =
      (await promptMod
        .widgetPromptSection?.({ providerName: "Acme" })
        ?.render()) ?? "";
    expect(branded).toContain("Acme");
    expect(branded).not.toContain("NaN");
  });

  test("a consumer can override the examples without rewriting the rules", async () => {
    const text =
      (await promptMod
        .widgetPromptSection?.({
          extensionExamples: ["out/plot.png", "out/report.pdf"],
        })
        ?.render()) ?? "";
    expect(text).toContain("out/plot.png");
    expect(text).toContain("out/report.pdf");
  });
});

describe("AC9f the AnswerFoot componentOf slot", () => {
  test("the slot entry is one componentOf contribution for the AnswerFoot token", () => {
    const calls: { token: unknown; options: unknown }[] = [];
    const componentOf = (
      token: unknown,
      component: unknown,
      options: unknown,
    ) => {
      calls.push({ token, options });
      return { token, component, ...(options as object) };
    };
    const entry = footMod.answerFootEntry?.(componentOf as never);
    expect(calls.length).toBe(1);
    expect(entry?.token?.name).toBe("answer-foot");
    expect(typeof entry?.component).toBe("function");
    expect(entry?.replaces).toBe(true);
  });

  test("the foot draws the widget's media and then the built-in row", () => {
    const markup = renderToStaticMarkup(
      footMod.WidgetAnswerFoot?.({
        answer: {
          key: "answer-1",
          markdown: "Here is the picture ![chart](./out/chart.png)",
        },
        time: null,
        quote: null,
        arrived: true,
        copy: null,
        quoteButton: null,
        timeNode: null,
        BuiltIn,
        theme: THEME,
        media: [
          {
            kind: "image",
            src: "blob:chart",
            alt: "chart",
            filename: "chart.png",
          },
        ],
      }) as Parameters<typeof renderToStaticMarkup>[0],
    );
    expect(markup).toContain("blob:chart");
    expect(markup).toContain("built-in-foot");
  });

  test("an answer with no media still draws the built-in foot", () => {
    const markup = renderToStaticMarkup(
      footMod.WidgetAnswerFoot?.({
        answer: { key: "answer-2", markdown: "no files here" },
        time: null,
        quote: null,
        arrived: true,
        copy: null,
        quoteButton: null,
        timeNode: null,
        BuiltIn,
      }) as Parameters<typeof renderToStaticMarkup>[0],
    );
    expect(markup).toContain("built-in-foot");
    expect(markup).not.toContain("<img");
    expect(markup).not.toContain("<audio");
  });
});

describe("AC9f page tests under /v1/testing/page", () => {
  test("the stand-ins load before React DOM (the page register is installed)", () => {
    const scope = globalThis as unknown as {
      window?: unknown;
      document?: unknown;
    };
    expect(typeof scope.window).toBe("object");
    expect(typeof scope.document).toBe("object");
  });

  test("each of the six artifact kinds draws inline from one gallery mount", async () => {
    const { WidgetGallery } = await loadWidgetGallery();
    const markup = html(
      WidgetGallery({
        theme: THEME,
        items: [
          {
            kind: "image",
            src: "blob:one",
            alt: "a picture",
            filename: "one.png",
            width: 320,
            height: 200,
          },
          {
            kind: "audio",
            src: "blob:sound",
            alt: "a sound",
            filename: "sound.mp3",
          },
          {
            kind: "video",
            src: "blob:clip",
            alt: "a clip",
            filename: "clip.mp4",
          },
          {
            kind: "pdf",
            path: "docs/report.pdf",
            filename: "report.pdf",
            size: 2048,
          },
          { kind: "text", path: "notes.md", filename: "notes.md" },
          { kind: "document", path: "docs/plan.docx", filename: "plan.docx" },
        ],
      }),
    );
    expect(markup).toContain('src="blob:one"');
    expect(markup).toContain('alt="a picture"');
    expect(markup).toContain("<audio");
    expect(markup).toContain("<video");
    expect(markup).toContain("report.pdf");
    expect(markup).toContain("notes.md");
    expect(markup).toContain("plan.docx");
    expect(markup).toContain('data-widget="gallery"');
  });

  test("the theme slot reaches every drawn kind", async () => {
    const { renderFile } = await loadWidgetGallery();
    const markup = html(
      renderFile(
        {
          kind: "image",
          src: "blob:one",
          alt: "a picture",
          filename: "one.png",
        },
        { theme: { ...THEME, radius: "44px", surface: "#010203" } },
      ),
    );
    expect(markup).toContain("44px");
  });

  test("the mounted AnswerFoot draws media and keeps the built-in row", async () => {
    const { WidgetAnswerFoot, answerFootEntry } = await loadAnswerFoot();

    const markup = html(
      WidgetAnswerFoot({
        answer: { key: "a1", markdown: "![picture](./out/one.png)" },
        time: null,
        quote: null,
        arrived: false,
        copy: null,
        quoteButton: null,
        timeNode: null,
        BuiltIn,
        theme: THEME,
        media: [
          {
            kind: "image",
            src: "blob:one",
            alt: "picture",
            filename: "one.png",
          },
        ],
      }),
    );
    expect(markup).toContain('src="blob:one"');
    expect(markup).toContain("built-in-foot");
    const entry = answerFootEntry(
      (token: unknown, component: unknown, options: unknown) => ({
        token,
        component,
        ...(options as object),
      }),
    );
    expect(entry.token.name).toBe("answer-foot");
    expect(entry.replaces).toBe(true);
  });

  test("an audio player carries the a11y name and controls a keyboard can reach", async () => {
    const { renderFile } = await loadWidgetGallery();
    const markup = html(
      renderFile(
        {
          kind: "audio",
          src: "blob:sound",
          alt: "the spoken summary",
          filename: "summary.mp3",
        },
        { theme: THEME },
      ),
    );
    expect(markup).toMatch(/<audio[^>]*aria-label="the spoken summary"/);
    expect(markup).toContain('controls=""');
    expect(markup).toContain('preload="metadata"');
  });
});
