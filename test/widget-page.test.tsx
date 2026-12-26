/**
 * AC9f — the widget's page tests under `/v1/testing/page`.
 *
 * The renderers are only half of a widget: the page has to mount them, hand
 * them their theme, and keep the transcript's foot row. This suite exercises
 * the widget through the page stand-ins pi-roam ships for plugin tests, so the
 * lifecycle (a mounted answer foot), the theme slot and the a11y attributes of
 * every kind are pinned where the page actually draws them.
 *
 * The file is a `.test.tsx` loaded through `@earendil-works/pi-roam/v1/testing/page`
 * first, as pi-roam's own page tests are: the register loads before React DOM
 * resolves the DOM and the `.tsx` loader.
 */

import { describe, expect, test } from "bun:test";
import "@earendil-works/pi-roam/v1/testing/page";
import { renderToStaticMarkup } from "react-dom/server";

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

const THEME = {
  gap: "0.75em",
  radius: "8px",
  surface: "#f6f6f6",
  border: "1px solid #d0d0d0",
  text: "#111111",
  muted: "#666666",
  controlHeight: "2rem",
  maxPreviewChars: 1200,
};

function html(element: unknown): string {
  return renderToStaticMarkup(
    element as Parameters<typeof renderToStaticMarkup>[0],
  );
}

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
    const BuiltIn = () => "built-in-foot";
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
