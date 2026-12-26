/**
 * The inline-files widget's theme slot (AC9d).
 *
 * Every visual decision the widget makes arrives from the consumer through
 * this object: the spacing, the radius, the surface, the border, the text and
 * muted ink, the control height, and how many characters a text preview may
 * show. There is no palette here — a provider supplies its own brand, and the
 * neutral default look is the one this module ships so a widget is legible
 * before a theme arrives.
 *
 * A value the consumer leaves out falls back to the neutral default, so a
 * second provider theme is `widgetTheme({ surface: "#0b0b0b" })`, never a copy
 * of the whole table.
 *
 * Pure data + one pure function: no DOM global, no host specifier, so
 * importing this module in a host-free tree resolves nothing.
 */

/** The visual decisions the widget reads; every field is the consumer's to set. */
export interface WidgetTheme {
  /** The vertical/horizontal rhythm between the widget's parts. */
  readonly gap: string;
  /** The corner radius of every card and thumbnail. */
  readonly radius: string;
  /** The card and player background. */
  readonly surface: string;
  /** The card border (a CSS `border` value). */
  readonly border: string;
  /** The primary ink. */
  readonly text: string;
  /** The secondary ink (metadata, sizes, file names). */
  readonly muted: string;
  /** The height of a media control (player bar, card action row). */
  readonly controlHeight: string;
  /** How many characters of a text file a `FileCardMedia` preview shows. */
  readonly maxPreviewChars: number;
}

/**
 * The neutral default look: greys and the platform's own type scale. A
 * provider overrides what its brand needs; nothing here names a brand.
 */
export const DEFAULT_WIDGET_THEME: WidgetTheme = {
  gap: "0.75em",
  radius: "8px",
  surface: "#f6f6f6",
  border: "1px solid #d0d0d0",
  text: "#111111",
  muted: "#666666",
  controlHeight: "2rem",
  maxPreviewChars: 1200,
};

/**
 * The consumer's theme over the neutral default: every field the consumer
 * sets wins, everything left out keeps the default. A partial theme is the
 * normal case — a provider names its ink and its surface, not all eight.
 */
export function widgetTheme(overrides: Partial<WidgetTheme> = {}): WidgetTheme {
  return {
    ...DEFAULT_WIDGET_THEME,
    ...Object.fromEntries(
      Object.entries(overrides).filter(([, value]) => value !== undefined),
    ),
  };
}
