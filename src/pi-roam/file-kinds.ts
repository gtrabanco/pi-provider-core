/**
 * The inline-files widget's extension → kind registry (AC9a).
 *
 * One table answers what an artifact path is, without touching a DOM: the
 * eight kinds a reply's files fall into — image, audio, video, pdf, text,
 * document, archive, unknown. The table is the single owner of that fact; the
 * renderers read it through these functions and never keep their own
 * extension lists.
 *
 * Two answers are security-relevant and live here so no renderer can drift
 * from them: `svg` and `html` are `text` and never inline-render (an inline
 * `<img>`/`<iframe>` of a reply's own bytes would execute them), and an
 * extension the table does not know is `unknown` — never guessed from the
 * first bytes, never drawn as a picture.
 *
 * Pure data + pure functions: no host specifier, no DOM global, so importing
 * this module in a host-free tree resolves nothing.
 */

/** The eight artifact kinds the widget standard names, in display order. */
export const FILE_KINDS = [
  "image",
  "audio",
  "video",
  "pdf",
  "text",
  "document",
  "archive",
  "unknown",
] as const;

/** One artifact kind. */
export type FileKind = (typeof FILE_KINDS)[number];

/**
 * Extension (lower-case, without the dot) → kind. The single owner of the
 * mapping: a new format lands here and every renderer learns it at once.
 */
export const EXTENSION_KINDS: Readonly<Record<string, FileKind>> = {
  // Raster pictures an `<img>` draws everywhere.
  png: "image",
  jpg: "image",
  jpeg: "image",
  gif: "image",
  webp: "image",
  avif: "image",
  bmp: "image",
  ico: "image",
  // Speech formats and the common sound containers.
  mp3: "audio",
  m4a: "audio",
  aac: "audio",
  wav: "audio",
  flac: "audio",
  ogg: "audio",
  oga: "audio",
  opus: "audio",
  raw: "audio",
  // Video containers.
  mp4: "video",
  m4v: "video",
  webm: "video",
  mov: "video",
  mkv: "video",
  avi: "video",
  // Documents and archives render as file cards, not inline media.
  pdf: "pdf",
  // Text — markup that could execute (svg, html) is text and never inline.
  txt: "text",
  md: "text",
  markdown: "text",
  json: "text",
  yaml: "text",
  yml: "text",
  toml: "text",
  csv: "text",
  tsv: "text",
  log: "text",
  xml: "text",
  svg: "text",
  html: "text",
  htm: "text",
  css: "text",
  js: "text",
  mjs: "text",
  ts: "text",
  tsx: "text",
  jsx: "text",
  // Office documents.
  doc: "document",
  docx: "document",
  odt: "document",
  xls: "document",
  xlsx: "document",
  ods: "document",
  ppt: "document",
  pptx: "document",
  odp: "document",
  rtf: "document",
  // Archives.
  zip: "archive",
  tar: "archive",
  gz: "archive",
  tgz: "archive",
  bz2: "archive",
  xz: "archive",
  "7z": "archive",
  rar: "archive",
};

/** Extensions whose bytes are safe to hand to an inline renderer. */
const INLINE_KINDS: ReadonlySet<FileKind> = new Set<FileKind>([
  "image",
  "audio",
  "video",
]);

/**
 * Extensions that are text but must never be drawn inline: a reply's own
 * `svg`/`html` bytes would run in the page. They stay downloadable file cards.
 */
const NEVER_INLINE = new Set(["svg", "html", "htm"]);

/** The last extension of `path` (no dot, case preserved), or `""`. */
export function extensionOf(path: string): string {
  const name = path.slice(
    Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1,
  );
  const dot = name.lastIndexOf(".");
  if (dot <= 0 || dot === name.length - 1) return "";
  return name.slice(dot + 1);
}

/** The kind of a path read through its last extension; `unknown` when unnamed. */
export function fileKindOf(path: string): FileKind {
  const extension = extensionOf(path).toLowerCase();
  if (extension === "") return "unknown";
  return EXTENSION_KINDS[extension] ?? "unknown";
}

/** Alias used by the widget's loaders: the kind of a path. */
export function kindOfPath(path: string): FileKind {
  return fileKindOf(path);
}

/** Whether a path may be drawn inline (a raster picture or a media clip). */
export function isInlineRenderable(path: string): boolean {
  const extension = extensionOf(path).toLowerCase();
  if (NEVER_INLINE.has(extension)) return false;
  return INLINE_KINDS.has(fileKindOf(path));
}

/** Whether a path's bytes are text (safe to preview as a bounded text block). */
export function isTextKind(path: string): boolean {
  return fileKindOf(path) === "text";
}

/** The MIME type a kind renders as; `undefined` for the file-card kinds. */
export function mimeOfKind(kind: FileKind): string | undefined {
  switch (kind) {
    case "image":
      return "image/*";
    case "audio":
      return "audio/*";
    case "video":
      return "video/*";
    case "pdf":
      return "application/pdf";
    case "text":
      return "text/plain";
    default:
      return undefined;
  }
}
