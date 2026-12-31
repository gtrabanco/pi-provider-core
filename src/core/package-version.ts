/**
 * One source for the version reported for the active provider: the profile's
 * `packageVersion` when set, else the core manifest version.
 */

import { readFileSync } from "node:fs";
import { activeProfile } from "./profile.ts";

/**
 * The active profile's `packageVersion` (trimmed; blank counts as unset),
 * else this package's manifest version; `undefined` when neither can be read
 * or no profile is active.
 */
export function reportedPackageVersion(): string | undefined {
  try {
    const declared = activeProfile().packageVersion;
    if (typeof declared === "string") {
      const trimmed = declared.trim();
      if (trimmed.length > 0) return trimmed;
    }
  } catch {
    // No active profile: fall back to this package's manifest.
  }
  try {
    const pkg = JSON.parse(
      readFileSync(new URL("../package.json", import.meta.url), "utf-8"),
    ) as { version?: unknown };
    return typeof pkg.version === "string" && pkg.version.length > 0
      ? pkg.version
      : undefined;
  } catch {
    return undefined;
  }
}
