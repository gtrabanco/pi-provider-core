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

import assert from "node:assert/strict";
import { describe, it } from "node:test";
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

describe(
  BROWSER_SKIP_ABSENT === undefined
    ? "AC9f page tests under /v1/testing/component"
    : `AC9f page tests under /v1/testing/component — skipped: ${BROWSER_SKIP_ABSENT}`,
  () => {
    it("the page mounts in a real document before React DOM draws", async () => {
      const page = await draw(
        createElement(WidgetGallery, { theme: THEME, items: SIX_KINDS }),
      );
      const scope = globalThis as unknown as {
        window?: unknown;
        document?: unknown;
      };
      assert.equal(typeof scope.window, "object");
      assert.equal(typeof scope.document, "object");
      assert.equal(found(widget(page, "gallery")), true);
      page.render(null);
    });

    it("each of the six artifact kinds draws inline from one gallery mount", async () => {
      const page = await draw(
        createElement(WidgetGallery, { theme: THEME, items: SIX_KINDS }),
      );
      assert.equal(found(widget(page, "gallery")), true);
      const image = widget(page, "image");
      assert.equal(found(image), true);
      assert.equal(image?.attribute("src"), "blob:one");
      assert.equal(image?.attribute("alt"), "a picture");
      assert.equal(found(widget(page, "audio")), true);
      assert.equal(found(widget(page, "video")), true);
      const text = (page.screen as unknown as PageScreen).container as {
        textContent?: string | null;
      };
      assert.ok(text.textContent?.includes("report.pdf"));
      assert.ok(text.textContent?.includes("notes.md"));
      assert.ok(text.textContent?.includes("plan.docx"));
      page.render(null);
    });

    it("the theme slot reaches every drawn kind", async () => {
      const themed: WidgetTheme = {
        ...THEME,
        radius: "44px",
        surface: "#010203",
      };
      const page = await draw(
        createElement(WidgetGallery, { theme: themed, items: SIX_KINDS }),
      );
      assert.equal(found(widget(page, "gallery")), true);
      assert.equal(widget(page, "image")?.styled("borderRadius"), "44px");
      const card = widget(page, "file-card");
      assert.equal(card?.styled("borderRadius"), "44px");
      assert.ok(card?.styled("background").includes("rgb(1, 2, 3)"));
      page.render(null);
    });

    it("the AnswerFoot slot mounts its media beside the built-in row", async () => {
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
      assert.equal(calls.length, 1);
      assert.equal(entry.token.name, "answer-foot");
      assert.equal(entry.replaces, true);
      const page = await draw(createElement(WidgetAnswerFoot, footProps()));
      const foot = widget(page, "answer-foot");
      assert.equal(found(foot), true);
      assert.equal(found(foot?.finds('[data-widget="image"]') ?? null), true);
      assert.ok(foot?.text.includes("built-in-foot"));
      page.render(null);
    });

    it("an audio player carries the a11y name and controls a keyboard can reach", async () => {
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
      assert.equal(found(player), true);
      const audio = player as ElementParts;
      assert.equal(audio.attribute("aria-label"), "the spoken summary");
      assert.ok(audio.html?.includes("controls"));
      assert.ok(audio.html?.includes('preload="metadata"'));
      page.render(null);
    });
  },
);
