/**
 * The widget's agent-facing prompt section (AC9e).
 *
 * A reply draws its artifacts from the paths it names, so the agent has to
 * know the convention: write the file, then name its path in the reply in one
 * of the two forms the walk reads (`![alt](path)` or a code span holding the
 * path). The section teaches exactly the rules the detection module enforces
 * and the cap the loader applies, so a reply that follows the text is a reply
 * the widget can draw.
 *
 * The section is provider-parametric: the name a consumer's brand goes by and
 * the examples it wants are options, and nothing here names a provider. It is
 * a `WorkerPromptSection` (its key and its per-request text), so a worker
 * facet contributes it with `prompt: [widgetPromptSection()]`.
 *
 * Pure data + one function: no DOM global, no host specifier, so importing
 * this module in a host-free tree resolves nothing.
 */

/** The options a consumer may set; every one has a neutral default. */
export interface WidgetPromptOptions {
  /** The name the consumer's product goes by in the text; omitted keeps it generic. */
  readonly providerName?: string;
  /** The paths the text uses as examples; omitted keeps the neutral pair. */
  readonly extensionExamples?: readonly string[];
}

/** The section a worker facet contributes: its key and its per-request text. */
export interface WidgetPromptSection {
  readonly key: string;
  readonly render: () => string;
}

/** The neutral example paths: one picture and one document, the two ends of the widget. */
const DEFAULT_EXAMPLES: readonly string[] = ["out/chart.png", "out/report.pdf"];

/**
 * The artifact-writing convention as a worker prompt section. The text is
 * built per call, so a consumer's name and examples are the ones it renders
 * and a second provider reuses the rules without inheriting anyone's brand.
 */
export function widgetPromptSection(
  options: WidgetPromptOptions = {},
): WidgetPromptSection {
  const examples = options.extensionExamples ?? DEFAULT_EXAMPLES;
  const who =
    options.providerName === undefined || options.providerName === ""
      ? "The assistant"
      : options.providerName;
  return {
    key: "widget_artifacts",
    render: () => {
      const lines = [
        `${who} shows a file it wrote inline under the reply. The widget reads the paths the reply's Markdown names — it does not scan the machine and it draws nothing you did not name.`,
        "",
        "Write the artifact to disk, then name its path in the reply in one of the two forms the widget reads:",
        `- an image token with alt text: \`![alt text](${examples[0]})\`,`,
        "- a code span holding the path: `` `" + examples[1] + "` ``.",
        "",
        "Rules the widget enforces, so a reply that follows them is one it can draw:",
        "- the path is local: a remote URL, a `data:` source and a control character are dropped, never repaired.",
        "- a code span with spaces is a path only when it starts at `/` (a command's words are not a file).",
        "- `svg` and `html` stay text: they are offered as a downloadable card, never drawn inline.",
        "- a file larger than 25 MiB is shown as a card that says it is too large — name the path anyway; it will not vanish.",
        "- the extension decides the kind: picture, sound, video, pdf, text, document, archive, or an unknown one drawn as a compact card.",
        "",
        "One path per artifact, once: the widget keeps the reply's order and draws each path once.",
      ];
      return lines.join("\n");
    },
  };
}
