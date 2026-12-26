/**
 * The inline-files widget's React entry point (AC9c).
 *
 * The renderers themselves live in `gallery.tsx`; this module is the lazy
 * door `./pi-roam` exports, so importing the namespace resolves no React at
 * module evaluation — a host-free worker (jiti without a mounted pi host,
 * issue #11) keeps its shield, and a consumer that never draws a file never
 * loads the renderer.
 *
 * One call answers the renders the page and the suite both use:
 * `loadWidgetGallery()` resolves `gallery.tsx` inside the call.
 *
 * This module keeps the structural types (`FileCardProps`, …) and the one
 * async door; the components stay where the JSX is.
 */

import type { ReactElement } from "react";
import type { WidgetTheme } from "./theme.ts";

export type {
  FileCardMediaProps,
  FileCardProps,
  WidgetGalleryItem,
  WidgetRenderProps,
} from "./gallery.tsx";

/** What the lazier answers once `gallery.tsx` has resolved. */
export interface WidgetGalleryModule {
  readonly FileCard: (
    props: import("./gallery.tsx").FileCardProps,
  ) => ReactElement;
  readonly FileCardMedia: (
    props: import("./gallery.tsx").FileCardMediaProps,
  ) => ReactElement;
  readonly renderFile: (
    answer: import("./gallery.tsx").WidgetGalleryItem | undefined,
    props: Omit<import("./gallery.tsx").WidgetRenderProps, "answer">,
  ) => ReactElement | null;
  readonly WidgetGallery: (props: {
    readonly items: readonly (
      import("./gallery.tsx").WidgetGalleryItem | undefined
    )[];
    readonly theme: WidgetTheme;
    readonly previews?: Readonly<Record<string, string>>;
    readonly onOpen?: (path: string) => void;
    readonly onDownload?: (path: string) => void;
    readonly onRetry?: (path: string) => void;
  }) => ReactElement | null;
}

/**
 * Resolve the widget's renderers. The import runs inside the call, so
 * evaluating `./pi-roam` in a host-free tree never names `react`.
 */
export async function loadWidgetGallery(): Promise<WidgetGalleryModule> {
  return (await import("./gallery.tsx")) as unknown as WidgetGalleryModule;
}
