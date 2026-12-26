/**
 * AC9e/AC9f — the widget's agent-facing contract and its one page slot.
 *
 * Two halves of the same promise: the widget standard must be reachable
 * without reading a provider's code.
 *
 *   - **AC9e** — a worker prompt section teaching the artifact-writing
 *     convention: a reply names its artifacts by path, and the widget draws
 *     them from that path. The section is a `WorkerPromptSection` (its key and
 *     its per-request text), it is provider-parametric (no brand, no palette),
 *     and it explains the rules the detection module enforces — markdown
 *     image tokens and code spans, local paths only, svg/html stay text,
 *     the 25 MiB cap.
 *   - **AC9f** — the `AnswerFoot` anchor through one `componentOf` slot: a
 *     plugin contributes its own foot component for the transcript's
 *     `AnswerFoot` token, and the widget exports the contribution already
 *     built so a provider writes one line, not a registry entry. The slot
 *     carries the widget's media under the reply and then the built-in foot.
 *
 * RED-first: this suite fails against a tree with no `prompt-section.ts` and
 * no `answer-foot.tsx`.
 */

import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import * as promptSection from "../src/pi-roam/prompt-section.ts";
import * as answerFoot from "../src/pi-roam/answer-foot.tsx";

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
    const BuiltIn = () => "built-in-foot";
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
        theme: {
          gap: "0.75em",
          radius: "8px",
          surface: "#f6f6f6",
          border: "1px solid #d0d0d0",
          text: "#111111",
          muted: "#666666",
          controlHeight: "2rem",
          maxPreviewChars: 1200,
        },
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
    const BuiltIn = () => "built-in-foot";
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
