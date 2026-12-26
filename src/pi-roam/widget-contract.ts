/**
 * The widget's page anchor, lazily (AC9f).
 *
 * The `AnswerFoot` contribution itself lives in `answer-foot.tsx` (it renders
 * React elements). This module is the door `./pi-roam` exports, so importing
 * the namespace resolves no `react` and no `@earendil-works/*` at module
 * evaluation: a host-free worker keeps its shield and a consumer that never
 * draws a reply's foot never loads the renderer.
 *
 * `loadAnswerFoot()` resolves `answer-foot.tsx` inside the call and answers
 * the one `componentOf` contribution the transcript token takes.
 */

import type {
  AnswerFootEntry,
  AnswerFootProps,
  ComponentOf,
} from "./answer-foot.tsx";

export type {
  AnswerFootEntry,
  AnswerFootProps,
  AnswerFootToken,
  ComponentOf,
} from "./answer-foot.tsx";

/** What the lazy door answers: the component and the entry builder beside it. */
export interface AnswerFootModule {
  readonly WidgetAnswerFoot: (props: AnswerFootProps) => unknown;
  readonly answerFootEntry: (componentOf: ComponentOf) => AnswerFootEntry;
}

/**
 * Resolve the widget's `AnswerFoot` contribution. The import runs inside the
 * call, so evaluating `./pi-roam` in a host-free tree never names `react`.
 */
export async function loadAnswerFoot(): Promise<AnswerFootModule> {
  return (await import("./answer-foot.tsx")) as unknown as AnswerFootModule;
}
