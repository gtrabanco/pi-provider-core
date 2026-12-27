/**
 * Decision contract for publish-CI v2 (unit 15, P1, RED-first).
 *
 * AGENTS.md version policy, enforced mechanically: MAJOR.MINOR follow the pi
 * line (x.y.0 of pi's MAJOR.MINOR, read from npm authority), PATCH is the
 * core's own cadence. This suite pins the v2 `decideVersion` shape BEFORE the
 * engine implements it: on the pre-v2 engine (feature->MINOR,
 * breaking->MAJOR) every row below fails — that is the contract.
 *
 * The v1 suites (`release-changesets.test.ts`, `publication.test.ts`) stay
 * green until P2 rewrites them (rule 8: die -> v2, never ported).
 */
import { describe, expect, test } from "bun:test";

import {
  decideVersion,
  type ChangesetFragment,
  type DecideOptions,
  type PiLineReading,
} from "../scripts/release-changesets.ts";

/** A pi line as npm authority reports it: one MAJOR.MINOR + its sources. */
function line(
  minor: number,
  extra: Partial<PiLineReading> = {},
): PiLineReading {
  return {
    line: `1.${minor}`,
    source: ["npm", "pins"],
    latest: `1.${minor}.0`,
    ...extra,
  };
}

function frag(type: ChangesetFragment["type"], name = "frag.md") {
  return { file: name, type, summary: "one sentence." } as ChangesetFragment;
}

const breaking = [frag("breaking", "b.md")];
const nonBreaking = [frag("fix", "f.md"), frag("feature", "g.md")];

describe("v2 decision — line-zero pi-align", () => {
  test("pi-align lands x.y.0 of the pi line when the line moved", () => {
    const decision = decideVersion("1.11.3", {
      mode: "pi-align",
      current: "1.11.3",
      piLine: line(12),
    } as DecideOptions);

    expect(decision.version).toBe("1.12.0");
    expect(decision.mode).toBe("pi-align");
    expect(decision.consume).toEqual([]);
  });

  test("an unmoved pi line keeps the core's own PATCH cadence", () => {
    const first = decideVersion("1.12.0", {
      mode: "pi-align",
      current: "1.12.0",
      piLine: line(12),
      fragments: nonBreaking,
    } as DecideOptions);

    expect(first.version).toBe("1.12.1");
    expect(first.mode).toBe("pi-align");

    // 1.12.1 -> 1.12.2: the line never moves the PATCH again.
    const second = decideVersion("1.12.1", {
      mode: "pi-align",
      current: "1.12.1",
      piLine: line(12),
      fragments: nonBreaking,
    } as DecideOptions);

    expect(second.version).toBe("1.12.2");
    expect(second.mode).toBe("pi-align");
  });
});

describe("v2 decision — auto: split, patch or refuse", () => {
  test("auto with pending breaking and an unmoved pi line splits", () => {
    const decision = decideVersion("1.11.0", {
      mode: "auto",
      current: "1.11.0",
      piLine: line(11),
      fragments: [...nonBreaking, ...breaking],
    } as DecideOptions);

    expect(decision.version).toBe("1.11.1");
    expect(decision.mode).toBe("auto");
    expect(decision.split).toBe(true);
    expect([...decision.consume].sort()).toEqual(["f.md", "g.md"]);
    expect(decision.pending).toEqual(["b.md"]);
  });

  test("auto with only non-breaking fragments is a PATCH and consumes all", () => {
    const decision = decideVersion("1.11.0", {
      mode: "auto",
      current: "1.11.0",
      piLine: line(11),
      fragments: nonBreaking,
    } as DecideOptions);

    expect(decision.version).toBe("1.11.1");
    expect(decision.mode).toBe("auto");
    expect(decision.split).toBe(false);
    expect([...decision.consume].sort()).toEqual(["f.md", "g.md"]);
    expect(decision.pending).toEqual([]);
  });

  test("auto refuses an all-breaking backlog with the pi-align instruction", () => {
    expect(() =>
      decideVersion("1.11.0", {
        mode: "auto",
        current: "1.11.0",
        piLine: line(11),
        fragments: [...breaking, frag("breaking", "b2.md")],
      } as DecideOptions),
    ).toThrow(/pi-align/);
  });

  test("auto refuses an empty release", () => {
    expect(() =>
      decideVersion("1.11.0", {
        mode: "auto",
        current: "1.11.0",
        piLine: line(11),
        fragments: [],
      } as DecideOptions),
    ).toThrow(/(empty|nothing to release|no pending)/i);
  });
});

describe("v2 decision — pi-line discordance among the family pins", () => {
  test("three pins disagreeing on the pi line is refused", () => {
    expect(() =>
      decideVersion("1.11.0", {
        mode: "auto",
        current: "1.11.0",
        piLine: {
          line: "1.11",
          source: ["npm", "pins"],
          latest: "1.11.0",
          discordance: [
            { package: "@earendil-works/pi-ai", version: "1.11.0" },
            { package: "@earendil-works/pi-coding-agent", version: "1.12.0" },
            { package: "@earendil-works/pi-roam", version: "1.11.0" },
          ],
        },
        fragments: nonBreaking,
      } as DecideOptions),
    ).toThrow(/pi line/);
  });

  test("an unreadable pi line (npm unreachable, pins absent) is refused, never guessed", () => {
    expect(() =>
      decideVersion("1.11.0", {
        mode: "auto",
        current: "1.11.0",
        piLine: { line: undefined, source: ["npm"], latest: undefined },
        fragments: nonBreaking,
      } as DecideOptions),
    ).toThrow(/pi/i);
  });
});

describe("v2 decision — forced validates against the npm registry, never package.json", () => {
  test("forced at or below the registry latest is refused naming both sides", () => {
    expect(() =>
      decideVersion("1.12.0", {
        mode: "forced",
        current: "1.12.0",
        forced: "1.11.0",
        registryLatest: "1.11.0",
      } as DecideOptions),
    ).toThrow(/1\.11\.0/);

    let message = "";
    try {
      decideVersion("1.12.0", {
        mode: "forced",
        current: "1.12.0",
        forced: "1.11.0",
        registryLatest: "1.11.0",
      } as DecideOptions);
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toMatch(/registry|npm/i);
    expect(message).not.toMatch(/package\.json/);
  });

  test("forced == package.json and above the registry latest is already stamped: publish only", () => {
    const decision = decideVersion("1.12.0", {
      mode: "forced",
      current: "1.12.0",
      forced: "1.12.0",
      registryLatest: "1.11.0",
      fragments: nonBreaking,
    } as DecideOptions);

    expect(decision.version).toBe("1.12.0");
    expect(decision.mode).toBe("forced");
    expect(decision.consume).toEqual([]);
    expect(decision.pending).toEqual(["f.md", "g.md"]);
    expect(decision.alreadyStamped).toBe(true);
  });

  test("forced above the registry latest stamps when package.json is behind", () => {
    const decision = decideVersion("1.11.0", {
      mode: "forced",
      current: "1.11.0",
      forced: "1.12.0",
      registryLatest: "1.11.0",
      fragments: nonBreaking,
    } as DecideOptions);

    expect(decision.version).toBe("1.12.0");
    expect(decision.mode).toBe("forced");
    expect([...decision.consume].sort()).toEqual(["f.md", "g.md"]);
    expect(decision.alreadyStamped).toBe(false);
  });

  test("a forced decision without a registry reading is refused, never guessed", () => {
    expect(() =>
      decideVersion("1.12.0", {
        mode: "forced",
        current: "1.12.0",
        forced: "1.12.0",
      } as DecideOptions),
    ).toThrow(/registry|npm/i);
  });
});

describe("v2 decision — explicit mode precedence", () => {
  test("forced wins over every other mode and must strictly exceed the registry latest", () => {
    const decision = decideVersion("1.11.0", {
      mode: "auto",
      current: "1.11.0",
      forced: "2.0.0",
      registryLatest: "1.11.0",
      piLine: line(12),
      fragments: breaking,
    } as DecideOptions);

    expect(decision.version).toBe("2.0.0");
    expect(decision.mode).toBe("forced");
    expect(decision.consume).toEqual(["b.md"]);

    expect(() =>
      decideVersion("1.11.0", {
        mode: "forced",
        current: "1.11.0",
        forced: "1.11.0",
        registryLatest: "1.11.0",
        piLine: line(11),
      } as DecideOptions),
    ).toThrow(/registry|npm/i);
  });

  test("pi-align wins over auto and keeps breaking fragments pending", () => {
    const decision = decideVersion("1.11.3", {
      mode: "auto",
      current: "1.11.3",
      piLine: line(12),
      fragments: [...nonBreaking, ...breaking],
    } as DecideOptions);

    expect(decision.version).toBe("1.12.0");
    expect(decision.mode).toBe("pi-align");
    expect(decision.split).toBe(false);
    expect([...decision.consume].sort()).toEqual(["b.md", "f.md", "g.md"]);
    expect(decision.pending).toEqual([]);
  });

  test("manual-patch always lands a PATCH regardless of the pi line", () => {
    const decision = decideVersion("1.11.0", {
      mode: "manual-patch",
      current: "1.11.0",
      piLine: line(12),
      fragments: nonBreaking,
    } as DecideOptions);

    expect(decision.version).toBe("1.11.1");
    expect(decision.mode).toBe("manual-patch");
  });
});
