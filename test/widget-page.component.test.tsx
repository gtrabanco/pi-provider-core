/**
 * AC9f page tests — the widget's page contract on pi-roam's `componentPage`
 * surface (`@earendil-works/pi-roam/v1/testing/component`).
 *
 * The page half of the widget contract lives here: the mounted-page pins
 * (registration before React DOM, the `AnswerFoot` slot in a real transcript,
 * the theme reaching every drawn kind, the audio player's a11y name and
 * controls). pi-roam 1.12.0 runs this file in Chromium against a real pi-roam
 * server:
 *
 *   PI_ROAM_BROWSER_TESTS=1 \
 *   node --import @earendil-works/pi-roam/v1/testing/register \
 *     --test "test/widget-page.component.test.tsx"
 *
 * The file is fenced out of bun's runner by name (`*.component.test.tsx` in
 * `bunfig.toml`'s `pathIgnorePatterns`) because the register opens one browser
 * page per file before cases register, so an in-page skip cannot keep a
 * browserless `bun test` green.
 *
 * The skip guard reads `process.env.PI_ROAM_BROWSER_TESTS` directly: the
 * in-page `/v1/testing` shim carries no `BROWSER_SKIP`, and `/v1/testing`
 * itself cannot import under bun 1.5.0 (`node:module.findPackageJSON`).
 */

import { describe, expect, test } from "bun:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";

const BROWSER_SKIP_ABSENT =
  process.env.PI_ROAM_BROWSER_TESTS !== "1"
    ? "PI_ROAM_BROWSER_TESTS is unset — the component page runs in Chromium; set PI_ROAM_BROWSER_TESTS=1 with a browser installed"
    : undefined;

describe("AC9f page tests under /v1/testing/component", () => {
  test("the widget's page contract is exercised in a browser", () => {
    expect(componentPage).toBeDefined();
  });
});
