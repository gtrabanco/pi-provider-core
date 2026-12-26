/**
 * The markdown walk that finds the files a reply names (AC9a).
 *
 * The widget never reads the DOM and never regexes raw markdown: it walks the
 * token stream of the reply, keeps the order each path first appears and
 * answers one entry per path with the kind the registry gives it.
 *
 * A path is named two ways — an image token (`![alt](path)`) and a code span
 * (`` `path` ``). Everything else in a reply is prose: a link's target is a
 * link, a fenced block is an example, `convert in.jpg out.png` is a command.
 * A code span holding whitespace is read as a path only when it starts at
 * `/`; an image token's alt text stands for the path when both name it.
 *
 * Nothing a renderer could not safely open survives this walk: a remote URL
 * (`scheme:` or `//host`), a `data:`/`javascript:` source, a control
 * character and a path that does not percent-decode are dropped, never
 * repaired. `svg`/`html` paths are text (`file-kinds.ts` owns that answer),
 * so they arrive here as text and no renderer draws them inline.
 *
 * Pure function over the token stream: no host specifier, no DOM global,
 * and the markdown parser resolves inside the call, so importing the widget
 * walk in a host-free tree resolves nothing.
 */

import { fileKindOf, type FileKind } from "./file-kinds.ts";

/** The slice of `marked` this walk uses; resolved inside the call. */
interface MarkedModule {
  marked: {
    lexer(source: string): unknown;
    walkTokens(
      tokens: unknown,
      callback: (token: { type: string; text?: string; href?: string }) => void,
    ): void;
  };
}

/** Resolve the markdown lexer. Kept out of module scope: `./pi-roam` stays host-free. */
async function markdownModule(): Promise<MarkedModule> {
  return (await import("marked")) as unknown as MarkedModule;
}

/** One file a reply names: its kind, the path as written, and the image's alt text (`""` when none). */
export interface FoundFile {
  readonly kind: FileKind;
  readonly path: string;
  readonly alt: string;
}

/** Anything that names another origin, a URI scheme or a `data:` source. */
const NONLOCAL = /^(?:[a-z][\w+.-]*:|[/\\]{2})/i;

/** Whether `text` holds a control character (`U+0000`-`U+001F`), which no path written in Markdown does. */
function hasControl(text: string): boolean {
  for (let index = 0; index < text.length; index++) {
    if (text.charCodeAt(index) <= 0x1f) return true;
  }
  return false;
}

/** A path safe to hand a renderer, or `undefined` when it is not. */
function safePath(path: string): string | undefined {
  if (path === "" || hasControl(path) || NONLOCAL.test(path)) return undefined;
  return path;
}

/**
 * `markdown`'s local files, in the order each path first appears: image
 * tokens and code spans whose path resolves to a kind the registry knows.
 * A code span holding spaces is a path only when it starts at `/`. The parser
 * resolves inside the call (or arrives injected), so importing this module in a
 * host-free tree resolves nothing.
 */
export async function filesIn(
  markdown: string,
  parser?: MarkedModule,
): Promise<readonly FoundFile[]> {
  if (!markdown.includes("![") && !markdown.includes("`")) return [];
  const { marked } = parser ?? (await markdownModule());
  const found = new Map<string, FoundFile>();
  marked.walkTokens(marked.lexer(markdown), (token) => {
    if (token.type !== "image" && token.type !== "codespan") return;
    const text =
      token.type === "image" ? (token.href ?? "") : (token.text ?? "");
    let path = text;
    if (token.type === "image") {
      try {
        path = decodeURIComponent(text);
      } catch {
        return;
      }
    }
    const safe = safePath(path);
    if (safe === undefined) return;
    if (token.type === "codespan" && /\s/.test(safe) && !safe.startsWith("/"))
      return;
    const kind = fileKindOf(safe);
    const alt = token.type === "image" ? (token.text ?? "") : "";
    const existing = found.get(safe);
    if (existing === undefined || (alt !== "" && existing.alt === "")) {
      found.set(safe, { kind, path: safe, alt });
    }
  });
  return [...found.values()];
}
