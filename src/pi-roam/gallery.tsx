/**
 * The inline-files widget's per-kind renderers (AC9c).
 *
 * The loader answers what a file is — the object URL a player points at, the
 * size a picture decodes to, or the `oversized` verdict — and this module
 * answers what it looks like: a media element, a file card with its actions,
 * a bounded text preview. One renderer per kind, chosen through the registry's
 * `kind`, so a new format is learned at once and no renderer keeps its own
 * extension list.
 *
 * Two rules the renderers own:
 *
 *   - an oversized file is drawn as a card that says so — it never silently
 *     disappears from a reply,
 *   - `svg`/`html` are text (`file-kinds.ts` owns that answer), so they arrive
 *     here as text and no renderer hands a reply's own bytes to `src`.
 *
 * The components are plain React elements with no DOM import: the theme slot
 * arrives as a `theme` prop (`theme.ts`), the platform's JSX runtime is the
 * only thing the module names, so importing it in a host-free tree resolves
 * no host specifier and no DOM global.
 *
 * The props carry function callbacks (`onOpen`, `onDownload`, `onRetry`): a
 * server render ignores them, so the same component is the page's client
 * component and the suite's static-render subject.
 */

import { createElement, type ReactElement } from "react";
import type { WidgetTheme } from "./theme.ts";

/** The item the widget draws: what the loader answered, or the failure it did not. */
export interface WidgetGalleryItem {
  readonly kind: string;
  readonly path?: string;
  readonly filename?: string;
  readonly alt?: string;
  readonly src?: string;
  readonly width?: number;
  readonly height?: number;
  readonly size?: number;
}

/** What a renderer is handed: the item, the consumer's theme and the actions it may offer. */
export interface WidgetRenderProps {
  readonly answer: WidgetGalleryItem | undefined;
  readonly theme: WidgetTheme;
  /** The text a `FileCardMedia` preview may show (already read through the Files contract). */
  readonly preview?: string;
  readonly onOpen?: (path: string) => void;
  readonly onDownload?: (path: string) => void;
  readonly onRetry?: (path: string) => void;
}

/** The card a file that is not drawn inline gets: its name, its size, its two actions. */
export interface FileCardProps {
  readonly answer: WidgetGalleryItem;
  readonly theme: WidgetTheme;
  readonly onOpen?: (path: string) => void;
  readonly onDownload?: (path: string) => void;
  readonly onRetry?: (path: string) => void;
}

/** The bounded preview a text kind gets under its card. */
export interface FileCardMediaProps {
  readonly answer: WidgetGalleryItem;
  readonly preview?: string;
  readonly theme: WidgetTheme;
}

/** MiB formatting for the card's size line; the cap the loader enforces is 25. */
function formatSize(bytes: number | undefined): string {
  if (bytes === undefined) return "";
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} kB`;
  return `${bytes} B`;
}

/** The name a card shows: the filename, the path's base name, or the raw path. */
function labelOf(answer: WidgetGalleryItem): string {
  if (answer.filename !== undefined && answer.filename !== "") {
    return answer.filename;
  }
  const path = answer.path ?? "";
  const base = path.slice(
    Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1,
  );
  return base === "" ? path : base;
}

/** The path a callback receives: whatever the item named. */
function pathOf(answer: WidgetGalleryItem): string | undefined {
  return answer.path ?? answer.filename;
}

/**
 * The row of actions a card offers: Open and Download call their handlers with
 * the item's path, and a card with a failure (`onRetry`) offers Retry instead.
 */
function actions(
  answer: WidgetGalleryItem,
  props: {
    readonly theme: WidgetTheme;
    readonly onOpen?: (path: string) => void;
    readonly onDownload?: (path: string) => void;
    readonly onRetry?: (path: string) => void;
  },
): ReactElement {
  const path = pathOf(answer);
  const button = (
    name: string,
    label: string,
    handler: ((path: string) => void) | undefined,
  ): ReactElement =>
    createElement(
      "button",
      {
        key: name,
        type: "button",
        "data-widget-action": name,
        onClick: () => {
          if (path !== undefined) handler?.(path);
        },
        style: {
          height: props.theme.controlHeight,
          borderRadius: props.theme.radius,
          color: props.theme.text,
          border: props.theme.border,
          background: props.theme.surface,
        },
      },
      label,
    );
  return createElement(
    "div",
    {
      "data-widget-actions": "",
      style: { display: "flex", gap: props.theme.gap },
    },
    button("open", "Open", props.onOpen),
    button("download", "Download", props.onDownload),
    props.onRetry !== undefined
      ? button("retry", "Retry", props.onRetry)
      : null,
  );
}

/** A file that is not drawn inline: its name, its size, then its actions. */
export function FileCard(props: FileCardProps): ReactElement {
  const { answer, theme } = props;
  const name = labelOf(answer);
  const size = formatSize(answer.size);
  return createElement(
    "div",
    {
      "data-widget": "file-card",
      "data-widget-kind": answer.kind,
      style: {
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: theme.gap,
        padding: theme.gap,
        border: theme.border,
        borderRadius: theme.radius,
        background: theme.surface,
        color: theme.text,
      },
    },
    createElement(
      "span",
      { "data-widget-filename": "", style: { color: theme.text } },
      name,
    ),
    size === ""
      ? null
      : createElement(
          "span",
          { "data-widget-size": "", style: { color: theme.muted } },
          size,
        ),
    actions(answer, props),
  );
}

/** A text kind's bounded preview: at most `theme.maxPreviewChars`, then an ellipsis. */
export function FileCardMedia(props: FileCardMediaProps): ReactElement {
  const { answer, preview = "", theme } = props;
  const limit = theme.maxPreviewChars;
  const shown =
    preview.length > limit ? `${preview.slice(0, limit)}…` : preview;
  return createElement(
    "div",
    { "data-widget": "file-card-media", "data-widget-kind": answer.kind },
    createElement(FileCard, {
      answer,
      theme,
      onOpen: undefined,
      onDownload: undefined,
      onRetry: undefined,
    }),
    createElement(
      "pre",
      {
        "data-widget-preview": "",
        style: {
          margin: 0,
          padding: theme.gap,
          border: theme.border,
          borderRadius: theme.radius,
          background: theme.surface,
          color: theme.text,
          overflowX: "auto",
        },
      },
      shown,
    ),
  );
}

/** A raster picture: the `img` with its alt text and the natural size it decoded to. */
function ImageItem(props: {
  readonly answer: WidgetGalleryItem;
  readonly theme: WidgetTheme;
}): ReactElement {
  const { answer, theme } = props;
  const alt = answer.alt ?? labelOf(answer);
  return createElement("img", {
    "data-widget": "image",
    src: answer.src ?? "",
    alt,
    width: answer.width,
    height: answer.height,
    style: { borderRadius: theme.radius, maxWidth: "100%" },
  });
}

/** A sound: the player with the metadata preload the widget standard names. */
function AudioItem(props: {
  readonly answer: WidgetGalleryItem;
  readonly theme: WidgetTheme;
}): ReactElement {
  const { answer, theme } = props;
  const label = answer.alt ?? labelOf(answer);
  return createElement(
    "div",
    {
      "data-widget": "audio",
      style: { display: "flex", flexDirection: "column", gap: theme.gap },
    },
    createElement("audio", {
      controls: true,
      preload: "metadata",
      src: answer.src ?? "",
      "aria-label": label,
      "data-widget-filename": "",
      style: { height: theme.controlHeight, color: theme.text },
    }),
    createElement(
      "span",
      { "data-widget-filename": "", style: { color: theme.muted } },
      labelOf(answer),
    ),
  );
}

/** A clip: `<video controls preload="metadata" playsInline>`, the web's inline play. */
function VideoItem(props: {
  readonly answer: WidgetGalleryItem;
  readonly theme: WidgetTheme;
}): ReactElement {
  const { answer, theme } = props;
  const label = answer.alt ?? labelOf(answer);
  return createElement("video", {
    "data-widget": "video",
    controls: true,
    preload: "metadata",
    playsInline: true,
    src: answer.src ?? "",
    "aria-label": label,
    style: { borderRadius: theme.radius, maxWidth: "100%" },
  });
}

/** A file past the cap: a card that says so, never a disappearance. */
function OversizedItem(props: {
  readonly answer: WidgetGalleryItem;
  readonly theme: WidgetTheme;
  readonly onRetry?: (path: string) => void;
}): ReactElement {
  const { answer, theme } = props;
  return createElement(
    "div",
    {
      "data-widget": "oversized",
      style: {
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: theme.gap,
        padding: theme.gap,
        border: theme.border,
        borderRadius: theme.radius,
        background: theme.surface,
        color: theme.text,
      },
    },
    createElement(
      "span",
      { "data-widget-filename": "", style: { color: theme.text } },
      labelOf(answer),
    ),
    createElement(
      "span",
      { "data-widget-size": "", style: { color: theme.muted } },
      `too large to preview (${formatSize(answer.size)})`,
    ),
    actions(answer, props),
  );
}

/** Whether the item carries the bytes a media element can point at. */
function drawable(answer: WidgetGalleryItem): boolean {
  return answer.src !== undefined && answer.src !== "";
}

/**
 * Render one answer: the kind's own element when the item is drawable, the
 * oversized verdict always, and nothing at all when there is nothing to draw.
 */
export function renderFile(
  answer: WidgetGalleryItem | undefined,
  props: Omit<WidgetRenderProps, "answer">,
): ReactElement | null {
  const theme = props.theme;
  if (answer === undefined) return null;
  switch (answer.kind) {
    case "image":
      return drawable(answer)
        ? createElement(ImageItem, { answer, theme })
        : null;
    case "audio":
      return drawable(answer)
        ? createElement(AudioItem, { answer, theme })
        : null;
    case "video":
      return drawable(answer)
        ? createElement(VideoItem, { answer, theme })
        : null;
    case "oversized":
      return createElement(OversizedItem, {
        answer,
        theme,
        onRetry: props.onRetry,
      });
    case "text":
      return createElement(FileCardMedia, {
        answer,
        preview: props.preview,
        theme,
      });
    case "pdf":
    case "document":
    case "archive":
    case "unknown":
      return createElement(FileCard, {
        answer,
        theme,
        onOpen: props.onOpen,
        onDownload: props.onDownload,
        onRetry: props.onRetry,
      });
    default:
      return createElement(FileCard, {
        answer,
        theme,
        onOpen: props.onOpen,
        onDownload: props.onDownload,
        onRetry: props.onRetry,
      });
  }
}

/** One item through `renderFile`, for a list of answers kept in markdown order. */
export function WidgetGallery(props: {
  readonly items: readonly (WidgetGalleryItem | undefined)[];
  readonly theme: WidgetTheme;
  readonly previews?: Readonly<Record<string, string>>;
  readonly onOpen?: (path: string) => void;
  readonly onDownload?: (path: string) => void;
  readonly onRetry?: (path: string) => void;
}): ReactElement | null {
  const drawn: ReactElement[] = [];
  for (const [index, answer] of props.items.entries()) {
    if (answer === undefined) continue;
    const element = renderFile(answer, {
      theme: props.theme,
      preview:
        answer.path === undefined ? undefined : props.previews?.[answer.path],
      onOpen: props.onOpen,
      onDownload: props.onDownload,
      onRetry: props.onRetry,
    });
    if (element === null) continue;
    drawn.push(
      createElement(
        "div",
        { key: `${answer.kind}:${answer.path ?? index}` },
        element,
      ),
    );
  }
  if (drawn.length === 0) return null;
  return createElement(
    "div",
    {
      "data-widget": "gallery",
      style: { display: "flex", flexDirection: "column", gap: props.theme.gap },
    },
    drawn,
  );
}
