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

/**
 * The registry floor (run 53196198036 family, issue #55): npm published
 * 1.12.2 while main still read 1.12.1 (the release PR closes the loop, and
 * a closed release PR leaves main behind the registry forever). The decision
 * must refuse to stamp any version the registry already serves — patch
 * cadence catches up PAST the floor instead of re-proposing it, and a
 * broken MINOR/MANJOR catch-up needs mode=pi-align.
 *
 *   re-stamp         | a stamping decision lands a version <= the npm
 *                      registry latest: npm publish would derelict, the
 *                      release PR re-proposes a closed version, and every
 *                      dispatch re-stamps the same number forever
 */
describe("v2 decision — the registry floor (issue #55)", () => {
  const fragments = [
    frag("fix", "a.md"),
    frag("feature", "b.md"),
    frag("fix", "c.md"),
  ];

  test("manual-patch never re-proposes the published version: it catches up past the floor", () => {
    // The exact run-53196198036 state: 1.12.1 on disk, 1.12.2 published.
    const decision = decideVersion("1.12.1", {
      mode: "manual-patch",
      current: "1.12.1",
      piLine: line(12),
      fragments,
      registryFloor: "1.12.2",
    } as DecideOptions);

    expect(decision.version).toBe("1.12.3");
    expect(decision.mode).toBe("manual-patch");
    expect(decision.alreadyStamped).toBe(false);
    // Consuming the pending fragments is still the point: the released
    // surface lands with the catch-up patch.
    expect(decision.consume).toEqual(["a.md", "b.md", "c.md"]);
  });

  test("auto with an unmoved line also catches up past the floor", () => {
    const decision = decideVersion("1.12.1", {
      mode: "auto",
      current: "1.12.1",
      piLine: line(12),
      fragments: nonBreaking,
      registryFloor: "1.12.2",
    } as DecideOptions);

    expect(decision.version).toBe("1.12.3");
    expect(decision.mode).toBe("auto");
  });

  test("auto at the floor with a readjust to the published MINOR refuses naming the merge/align route", () => {
    // The catch-up may need to move MINOR (a closed release PR carried a
    // MINOR/MANJOR bump): auto must refuse and point at the human action —
    // the floor version is never invented from a PATCH cadence.
    expect(() =>
      decideVersion("1.12.1", {
        mode: "auto",
        current: "1.12.1",
        piLine: line(12),
        fragments: nonBreaking,
        registryFloor: "1.13.0",
      } as DecideOptions),
    ).toThrow(/registry already serves 1\.13\.0/);
    expect(() =>
      decideVersion("1.12.1", {
        mode: "auto",
        current: "1.12.1",
        piLine: line(12),
        fragments: nonBreaking,
        registryFloor: "1.13.0",
      } as DecideOptions),
    ).toThrow(/release PR|pi-align/);
  });

  test("past the floor behaves byte-identically to no floor", () => {
    const withFloor = decideVersion("1.12.1", {
      mode: "auto",
      current: "1.12.1",
      piLine: line(12),
      fragments: nonBreaking,
      registryFloor: "1.12.0",
    } as DecideOptions);
    const withoutFloor = decideVersion("1.12.1", {
      mode: "auto",
      current: "1.12.1",
      piLine: line(12),
      fragments: nonBreaking,
    } as DecideOptions);

    expect(withFloor.version).toBe(withoutFloor.version);
    expect(withFloor.mode).toBe(withoutFloor.mode);
  });

  test("an invalid floor is refused, never guessed", () => {
    expect(() =>
      decideVersion("1.12.1", {
        mode: "manual-patch",
        current: "1.12.1",
        piLine: line(12),
        fragments: nonBreaking,
        registryFloor: "1.12",
      } as DecideOptions),
    ).toThrow(/registry floor .* is not x\.y\.z semver/);
  });

  test("forced keeps validating against the registry latest, not the floor", () => {
    // forced is the operator's hand: above the published latest, below that
    // latest the option is the explicit version (never re-used automatically).
    expect(() =>
      decideVersion("1.12.1", {
        mode: "forced",
        current: "1.12.1",
        forced: "1.12.2",
        piLine: line(12),
        fragments: nonBreaking,
        registryLatest: "1.12.2",
        registryFloor: "1.12.2",
      } as DecideOptions),
    ).toThrow(/must exceed the npm registry latest 1\.12\.2/);
  });
});

describe("v2 decision — the registry floor applies to explicit pi-align too (issue #55)", () => {
  test("explicit pi-align landing the published PATCH is refused as the line claim it is", () => {
    // pi-align declares a LINE: with the line unmoved its PATCH cadence
    // would land the floor (1.12.2) npm already serves — never re-interpreted
    // as catch-up; the refusal names both human reliefs.
    expect(() =>
      decideVersion("1.12.1", {
        mode: "pi-align",
        current: "1.12.1",
        piLine: line(12),
        fragments: nonBreaking,
        registryFloor: "1.12.2",
      } as DecideOptions),
    ).toThrow(/the npm registry already serves 1\.12\.2/);
    expect(() =>
      decideVersion("1.12.1", {
        mode: "pi-align",
        current: "1.12.1",
        piLine: line(12),
        fragments: nonBreaking,
        registryFloor: "1.12.2",
      } as DecideOptions),
    ).toThrow(/manual-patch/);
  });

  test("explicit pi-align targeting BELOW the floor is refused", () => {
    // npm serves 1.12.2; an operator pins mode=pi-align while npm's pi-line
    // reading would land 1.12.0: the same floor refusal fires.
    expect(() =>
      decideVersion("1.12.1", {
        mode: "pi-align",
        current: "1.12.1",
        piLine: line(10),
        fragments: nonBreaking,
        registryFloor: "1.12.2",
      } as DecideOptions),
    ).toThrow(/the npm registry already serves 1\.12\.2/);
  });
});
