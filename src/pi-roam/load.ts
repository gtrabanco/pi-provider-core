/**
 * The widget's per-kind loaders (AC9b).
 *
 * A reply names files; the widget reads one from the conversation's machine
 * through the Files contract and answers a renderer something it can draw:
 * the object URL a `<audio>`/`<video>`/`<img>` points at, the filename and the
 * alt text, plus the natural size of a picture.
 *
 * Four rules this module owns, and the renderer relies on them:
 *
 *   - the 25 MiB cap is checked against `files.info` BEFORE any download; an
 *     over-cap file answers an `oversized` verdict, not `undefined` — an
 *     oversized artifact must never silently disappear from a reply,
 *   - an object URL is created only for a downloaded, ok response, and is
 *     revoked exactly once: on abort, when the picture does not decode, and
 *     by the renderer that owns it,
 *   - a directory, an unknown machine/folder, a refused download or a non-ok
 *     response answers nothing and leaves no URL behind,
 *   - every global it reaches (the URL factory, the fetch, the image decode)
 *     is injectable, so the loaders run in a test with no DOM and the module
 *     evaluates with no host specifier.
 *
 * The `Files` slice arrives structurally (`WidgetFilesAccess`), which the
 * harness's own `Files` plain access conforms to without importing it.
 */

/** The largest file an inline preview reads (25 MiB): past it the card says so. */
export const MAX_WIDGET_BYTES = 25 * 1024 * 1024;

/** The `Files` slice the loaders use; the host's plain access conforms to it. */
export interface WidgetFilesAccess {
  info(
    input: { readonly path: string },
    ctx: unknown,
  ): Promise<{ readonly kind: string; readonly size: number }>;
  download(
    input: { readonly path: string; readonly lasts: string },
    ctx: unknown,
  ): Promise<{ readonly url: string }>;
}

/** The object-URL factory; defaults to the platform's `URL` statics. */
export interface WidgetUrlFactory {
  createObjectURL(blob: Blob): string;
  revokeObjectURL(url: string): void;
}

/** The reuse context a load runs with: one abort signal per render. */
export interface WidgetLoadContext {
  readonly abortSignal?: AbortSignal;
}

/** What an image decode answers: the natural size the `<img>` would read. */
export interface WidgetImageSize {
  readonly width: number;
  readonly height: number;
}

/** Injectable platform hooks; the defaults reach for the platform's own. */
export interface WidgetLoadHooks {
  readonly urls?: WidgetUrlFactory;
  /** The fetch the download's object URL is read through. */
  readonly fetchImpl?: (
    input: string,
    init?: { readonly signal?: AbortSignal },
  ) => Promise<Response>;
  /** Resolve a picture's natural size, or `undefined` when it does not decode. */
  readonly decode?: (
    src: string,
    signal?: AbortSignal,
  ) => Promise<WidgetImageSize | undefined>;
  /** Called after a URL is created, before the answer is returned (tests abort here). */
  readonly afterCreate?: (src: string) => void;
}

/** One artifact the walk found: the kind the registry gave it and its path as written. */
export interface WidgetLoadItem {
  readonly path: string;
  readonly kind: string;
  readonly alt: string;
}

/** A loaded file a renderer can draw, and the URL it owns (revoke on unmount). */
export interface LoadedWidgetFile {
  readonly kind: "image" | "audio" | "video";
  readonly src: string;
  readonly alt: string;
  readonly filename: string;
  readonly width?: number;
  readonly height?: number;
}

/**
 * A file past the cap: the renderer draws a card that says so. Never
 * `undefined` — an oversized artifact is an answer, not a disappearance.
 */
export interface OversizedWidgetFile {
  readonly kind: "oversized";
  readonly path: string;
  readonly size: number;
}

/** The loader's answer for one item. */
export type WidgetLoadAnswer = LoadedWidgetFile | OversizedWidgetFile;

/** The default object-URL factory: the platform `URL`'s statics. */
const platformUrls: WidgetUrlFactory = {
  createObjectURL: (blob) => URL.createObjectURL(blob),
  revokeObjectURL: (url) => URL.revokeObjectURL(url),
};

/** The base name of a path (either separator), for the player's label. */
export function widgetFileName(path: string): string {
  const base = path.slice(
    Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1,
  );
  return base === "" ? path : base;
}

/** Whether an item's kind is one the loaders fetch bytes for. */
function isMediaKind(kind: string): kind is "image" | "audio" | "video" {
  return kind === "image" || kind === "audio" || kind === "video";
}

/**
 * Resolve a picture's natural size through the platform's `Image` when no
 * decoder is injected. Kept out of module scope so evaluating this module
 * touches no DOM global.
 */
async function decodeWithImage(
  src: string,
): Promise<WidgetImageSize | undefined> {
  const ImageCtor = (
    globalThis as unknown as {
      Image?: new () => {
        src: string;
        decode(): Promise<void>;
        naturalWidth: number;
        naturalHeight: number;
      };
    }
  ).Image;
  if (ImageCtor === undefined) return undefined;
  const image = new ImageCtor();
  image.src = src;
  try {
    await image.decode();
  } catch {
    return undefined;
  }
  return { width: image.naturalWidth, height: image.naturalHeight };
}

/**
 * Load `item` through `files` and answer what a renderer draws: the object URL
 * plus the filename/alt (and the picture's natural size), an `oversized`
 * verdict past the cap, or `undefined` for anything that is not a file.
 *
 * The URL is revoked when the load is aborted or the picture does not decode;
 * otherwise the caller owns it and must revoke it on unmount.
 */
export async function loadWidgetFile(
  files: WidgetFilesAccess,
  item: WidgetLoadItem,
  ctx: WidgetLoadContext,
  hooks: WidgetLoadHooks = {},
): Promise<WidgetLoadAnswer | undefined> {
  const signal = ctx.abortSignal;
  if (!isMediaKind(item.kind)) return undefined;
  if (signal?.aborted) return undefined;

  const info = await files
    .info({ path: item.path }, ctx)
    .catch(() => undefined);
  if (info === undefined || info.kind !== "file") return undefined;
  if (info.size > MAX_WIDGET_BYTES) {
    return { kind: "oversized", path: item.path, size: info.size };
  }

  const download = await files
    .download({ path: item.path, lasts: "once" }, ctx)
    .catch(() => undefined);
  if (download === undefined) return undefined;

  const fetchImpl = hooks.fetchImpl ?? ((input, init) => fetch(input, init));
  const response = await fetchImpl(download.url, { signal }).catch(
    () => undefined,
  );
  if (response === undefined || !response.ok) return undefined;

  const blob = await response.blob().catch(() => undefined);
  if (blob === undefined) return undefined;

  const urls = hooks.urls ?? platformUrls;
  const src = urls.createObjectURL(blob);
  const stroke = () => {
    urls.revokeObjectURL(src);
    return undefined;
  };
  hooks.afterCreate?.(src);

  if (signal?.aborted) return stroke();

  const filename = widgetFileName(item.path);
  const alt = item.alt || filename;
  if (item.kind === "audio") return { kind: "audio", src, alt, filename };
  if (item.kind === "video") return { kind: "video", src, alt, filename };

  const decoder = hooks.decode ?? decodeWithImage;
  const size = await decoder(src, signal).catch(() => undefined);
  if (size === undefined || signal?.aborted) return stroke();
  return {
    kind: "image",
    src,
    alt,
    filename,
    width: size.width,
    height: size.height,
  };
}

/** Whether an answer is the oversized verdict rather than a drawable file. */
export function isOversizedWidgetFile(
  answer: WidgetLoadAnswer | undefined,
): answer is OversizedWidgetFile {
  return answer !== undefined && answer.kind === "oversized";
}
