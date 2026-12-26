/**
 * The widget's AnswerFoot anchor (AC9f).
 *
 * The transcript's `AnswerFoot` token is one `componentOf` slot: a plugin
 * contributes its own foot and the page uses it in place of the built-in row.
 * This module answers that one contribution — the widget's media under the
 * reply, then the built-in foot — so a provider writes one line and gets the
 * whole widget in its answers.
 *
 * The entry builder takes the token and `componentOf` as injected arguments:
 * `./pi-roam` resolves no `@earendil-works/*` specifier at module evaluation,
 * so a host-free tree importing the namespace never loads the page host. The
 * token arrives by name (`{ name: "answer-foot" }`), which is what
 * `componentOf` keys the registry on.
 *
 * The component renders the media it is handed and then `props.BuiltIn`,
 * exactly as the token's contract asks: a replacement draws the whole row.
 */

import { createElement, type ComponentType, type ReactElement } from "react";
import type { WidgetTheme } from "./theme.ts";
import { renderFile, type WidgetGalleryItem } from "./gallery.tsx";

/** The token the entry anchors to: named, so the entry builds without a host import. */
export interface AnswerFootToken {
  readonly name: string;
}

/** One `componentOf` contribution as the page host takes it. */
export interface AnswerFootEntry {
  readonly token: { readonly name?: string };
  readonly component: ComponentType<never>;
  readonly replaces?: true;
}

/** The props the transcript's `AnswerFoot` token hands a replacement. */
export interface AnswerFootProps {
  readonly answer: { readonly key: string; readonly markdown: string };
  readonly time: { readonly dateTime: string; readonly label: string } | null;
  readonly quote: (() => void) | null;
  readonly arrived: boolean;
  readonly copy: unknown;
  readonly quoteButton: unknown;
  readonly timeNode: unknown;
  readonly BuiltIn: ComponentType<AnswerFootProps>;
  /** The consumer's theme, when the host passes one down. */
  readonly theme?: WidgetTheme;
  /** The media the answer's markdown named, already loaded through the Files contract. */
  readonly media?: readonly WidgetGalleryItem[];
  readonly onOpen?: (path: string) => void;
  readonly onDownload?: (path: string) => void;
}

/**
 * The widget's foot: the media under the reply, then the built-in row. The
 * built-in is always drawn — a replacement that dropped it would lose Copy,
 * Quote and the time.
 */
export function WidgetAnswerFoot(props: AnswerFootProps): ReactElement {
  const media = props.media ?? [];
  const theme = props.theme;
  const drawn =
    theme === undefined
      ? null
      : media.map((answer, index) =>
          createElement(
            "div",
            { key: `${answer.kind}:${answer.path ?? index}` },
            renderFile(answer, {
              theme,
              onOpen: props.onOpen,
              onDownload: props.onDownload,
            }),
          ),
        );
  return createElement(
    "div",
    { "data-widget": "answer-foot" },
    drawn,
    props.BuiltIn === undefined ? null : createElement(props.BuiltIn, props),
  );
}

/** The maker `componentOf` is: the token, the component, and the replaces option. */
export type ComponentOf = (
  token: AnswerFootToken,
  component: ComponentType<never>,
  options: { readonly replaces: true },
) => AnswerFootEntry;

/**
 * The one `componentOf` contribution for the transcript's `AnswerFoot` token.
 * `componentOf` arrives injected, so importing this module resolves no host
 * specifier; `{ replaces: true }` marks the contribution as the replacement
 * the token's contract asks for.
 */
export function answerFootEntry(
  componentOf: ComponentOf,
  token: AnswerFootToken = { name: "answer-foot" },
): AnswerFootEntry {
  return componentOf(
    token,
    WidgetAnswerFoot as unknown as ComponentType<never>,
    { replaces: true },
  );
}
