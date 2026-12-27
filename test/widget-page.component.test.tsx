/**
 * AC9f page tests — the widget's page contract on pi-roam's `componentPage`
 * surface (`@earendil-works/pi-roam/v1/testing/component`).
 *
 * The page half of the widget contract lives here: the page mounts in a real
 * browser document, one gallery mount draws the six artifact kinds inline,
 * the theme slot reaches every drawn kind, the `AnswerFoot` componentOf entry
 * mounts its media beside the built-in row, and the audio player carries its
 * a11y name and controls. pi-roam 1.12.0 runs this file in Chromium against a
 * real pi-roam server:
 *
 *   PI_ROAM_BROWSER_TESTS=1 \
 *   node --import @earendil-works/pi-roam/v1/testing/register \
 *     --test "test/widget-page.component.test.tsx"
 *
 * The file is fenced out of bun's runner by name (`*.component.test.tsx` in
 * `bunfig.toml`'s `pathIgnorePatterns`) because the register opens one browser
 * page per file before cases register, so an in-page skip cannot keep a
 * browserless `bun test` green.
 *
 * The skip guard reads `process.env.PI_ROAM_BROWSER_TESTS` directly: the
 * in-page `/v1/testing` shim carries no `BROWSER_SKIP`, and `/v1/testing`
 * itself cannot import under bun 1.5.0 (`node:module.findPackageJSON`).
 *
 * The page's DOM is the browser's: this file names no DOM type and reads only
 * what the case's page (its bound Testing Library queries and the elements it
 * finds) answers, so typecheck keeps running under the repo's `lib: ["ESNext"]`.
 */

import { describe, expect, test } from "bun:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { createElement } from "react";
import {
  renderFile,
  WidgetGallery,
  type WidgetGalleryItem,
} from "../src/pi-roam/gallery.tsx";
import {
  answerFootEntry,
  WidgetAnswerFoot,
} from "../src/pi-roam/answer-foot.tsx";
import {
  DEFAULT_WIDGET_THEME,
  type WidgetTheme,
} from "../src/pi-roam/theme.ts";

const BROWSER_SKIP_ABSENT =
  process.env.PI_ROAM_BROWSER_TESTS !== "1"
    ? "PI_ROAM_BROWSER_TESTS is unset — the component page runs in Chromium; set PI_ROAM_BROWSER_TESTS=1 with a browser installed"
    : undefined;

const THEME: WidgetTheme = DEFAULT_WIDGET_THEME;

/** The six artifact kinds as one gallery mount draws them. */
const SIX_KINDS: readonly WidgetGalleryItem[] = [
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
  { kind: "pdf", path: "docs/report.pdf", filename: "report.pdf", size: 2048 },
  { kind: "text", path: "notes.md", filename: "notes.md" },
  { kind: "document", path: "docs/plan.docx", filename: "plan.docx" },
];

/** A built-in AnswerFoot row the widget's own foot keeps beside its media. */
function BuiltIn(): ReturnType<typeof createElement> {
  return createElement("span", null, "built-in-foot");
}

/** The props the transcript's AnswerFoot token hands a replacement. */
function footProps(overrides: Record<string, unknown> = {}) {
  return {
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
    ...overrides,
  } as never;
}

/** A case's page, as much of the `componentPage` result as this file reads. */
type Page = Awaited<ReturnType<typeof componentPage>>;

/** The fields of a page element this file reads. */
interface ElementParts {
  readonly html: string | null;
  readonly attribute: (name: string) => string | null;
  readonly styled: (name: string) => string;
  readonly text: string;
  readonly finds: (selector: string) => ElementParts | null;
}

/** The page's document body, as Testing Library's bound queries see it. */
interface PageScreen {
  readonly container: unknown;
}

/** Read one element the browser's document answered, without naming a DOM type. */
function partsOf(raw: unknown): ElementParts | null {
  if (raw === null || raw === undefined) return null;
  const element = raw as {
    getAttribute?: (name: string) => string | null;
    textContent?: string | null;
    outerHTML?: string;
    style?: Record<string, string>;
    querySelector?: (selector: string) => unknown;
  };
  return {
    html: element.outerHTML ?? null,
    attribute: (name) => element.getAttribute?.(name) ?? null,
    styled: (name) => element.style?.[name] ?? "",
    text: element.textContent ?? "",
    finds: (selector) => partsOf(element.querySelector?.(selector)),
  };
}

/** One element of the page by its `data-widget` value. */
function widget(page: Page, name: string): ElementParts | null {
  const container = (page.screen as unknown as PageScreen).container;
  return partsOf(
    (
      container as { querySelector?: (selector: string) => unknown }
    ).querySelector?.(`[data-widget="${name}"]`),
  );
}

/** Whether an element is there. */
function found(node: ElementParts | null): boolean {
  return node !== null;
}

/** One case's page, drawn with `node`. */
async function draw(node: unknown): Promise<Page> {
  const page = await componentPage({ as: "owner", builtIns: [] });
  page.render(node as never);
  await page.loaded();
  return page;
}

describe.skipIf(BROWSER_SKIP_ABSENT !== undefined)(
  "AC9f page tests under /v1/testing/component",
  () => {
    test("the page mounts in a real document before React DOM draws", async () => {
      const page = await draw(
        createElement(WidgetGallery, { theme: THEME, items: SIX_KINDS }),
      );
      const scope = globalThis as unknown as {
        window?: unknown;
        document?: unknown;
      };
      expect(typeof scope.window).toBe("object");
      expect(typeof scope.document).toBe("object");
      expect(found(widget(page, "gallery"))).toBe(true);
      page.render(null);
    });

    test("each of the six artifact kinds draws inline from one gallery mount", async () => {
      const page = await draw(
        createElement(WidgetGallery, { theme: THEME, items: SIX_KINDS }),
      );
      expect(found(widget(page, "gallery"))).toBe(true);
      const image = widget(page, "image");
      expect(found(image)).toBe(true);
      expect(image?.attribute("src")).toBe("blob:one");
      expect(image?.attribute("alt")).toBe("a picture");
      expect(found(widget(page, "audio"))).toBe(true);
      expect(found(widget(page, "video"))).toBe(true);
      const text = (page.screen as unknown as PageScreen).container as {
        textContent?: string | null;
      };
      expect(text.textContent).toContain("report.pdf");
      expect(text.textContent).toContain("notes.md");
      expect(text.textContent).toContain("plan.docx");
      page.render(null);
    });

    test("the theme slot reaches every drawn kind", async () => {
      const themed: WidgetTheme = {
        ...THEME,
        radius: "44px",
        surface: "#010203",
      };
      const page = await draw(
        createElement(WidgetGallery, { theme: themed, items: SIX_KINDS }),
      );
      expect(found(widget(page, "gallery"))).toBe(true);
      expect(widget(page, "image")?.styled("borderRadius")).toBe("44px");
      const card = widget(page, "file-card");
      expect(card?.styled("borderRadius")).toBe("44px");
      expect(card?.styled("background")).toContain("rgb(1, 2, 3)");
      page.render(null);
    });

    test("the AnswerFoot slot mounts its media beside the built-in row", async () => {
      const calls: { token: unknown; options: unknown }[] = [];
      const componentOf = (
        token: unknown,
        component: unknown,
        options: unknown,
      ) => {
        calls.push({ token, options });
        return { token, component, ...(options as object) };
      };
      const entry = answerFootEntry(componentOf as never);
      expect(calls.length).toBe(1);
      expect(entry.token.name).toBe("answer-foot");
      expect(entry.replaces).toBe(true);
      const page = await draw(createElement(WidgetAnswerFoot, footProps()));
      const foot = widget(page, "answer-foot");
      expect(found(foot)).toBe(true);
      expect(found(foot?.finds('[data-widget="image"]') ?? null)).toBe(true);
      expect(foot?.text).toContain("built-in-foot");
      page.render(null);
    });

    test("an audio player carries the a11y name and controls a keyboard can reach", async () => {
      const page = await draw(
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
      const player = widget(page, "audio")?.finds("audio") ?? null;
      expect(found(player)).toBe(true);
      const audio = player as ElementParts;
      expect(audio.attribute("aria-label")).toBe("the spoken summary");
      expect(audio.html).toContain("controls");
      expect(audio.html).toContain('preload="metadata"');
      page.render(null);
    });
  },
);
