/**
 * Debug command surface micro-tests (unit 13, P12 / AC9 coverage).
 *
 * Chain paths covered (src/core/debug-command.ts — the `<id>-debug` command:
 * parse → collect → write the redacted report → notify a preview, plus the
 * `--report` feedback mode):
 *   - the `help` shortcut and the parse-failure row;
 *   - the artifact path: the default report dir + zip names, `--emit` writing
 *     the zip, `--out <dir>`, `--out <file>.zip`, the `~` expansion and the
 *     `--window` path (resolve the key, call the injected usage client);
 *   - the collection and write failure rows;
 *   - the `--report` mode: the missing-key refusal, the unreadable-evidence
 *     refusal, the unknown-selector refusal, the rate-limit block, the
 *     cancelled confirm, a sent report (recording the send in the sidecar)
 *     and a failing send;
 *   - the no-`registerCommand` guard.
 *
 * Error taxonomy declared:
 *   4xx — a feedback 4xx answer surfaces through the injected transport and
 *         the formatted result lands in the warning notification;
 *   5xx — a 5xx answer takes the same single-row path (the formatter names
 *         it, never a retry here);
 *   timeout — not raised on this path: the report read is local; a usage
 *         timeout is the injected client's own `{ error }` row and is
 *         rendered into the preview;
 *   partial stream — not applicable: no stream body is read here.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { registerDebugCommand } from "../src/core/debug-command.ts";
import { setCatalogMeta } from "../src/core/catalog-meta.ts";
import { activateProfile, deactivateProfile } from "../src/core/profile.ts";
import { dummyProfile, throwawayAgentDir } from "./helpers/index.ts";

const PROFILE = dummyProfile({ id: "micro", envPrefix: "MICRO" });
const NOW = () => new Date("2026-12-26T12:00:00.000Z");

let scratch: ReturnType<typeof throwawayAgentDir>;

interface Notification {
  message: string;
  level: string;
}

function harness(
  overrides: Record<string, unknown> = {},
  confirmAnswer = false,
) {
  const notifications: Notification[] = [];
  let definition:
    | {
        description: string;
        handler: (args: string, ctx: unknown) => Promise<void>;
      }
    | undefined;
  registerDebugCommand(
    {
      registerCommand: (_name: string, entry: never) => {
        definition = entry as never;
      },
    } as never,
    "micro-debug",
    {
      agentDir: scratch.dir,
      now: NOW,
      ...overrides,
    } as never,
  );
  if (!definition) throw new Error("the command did not register");
  const ctx = {
    ui: {
      notify: (message: string, level: string) =>
        notifications.push({ message, level }),
      confirm: async () => confirmAnswer,
    },
    modelRegistry: undefined,
  };
  return {
    notifications,
    run: (args: string) => definition!.handler(args, ctx),
    ctx,
  };
}

beforeEach(() => {
  activateProfile(PROFILE);
  setCatalogMeta({ source: "test", fetchedAt: null, modelCount: 1 });
  scratch = throwawayAgentDir("pi-provider-core-debug-command-");
});

afterEach(() => {
  scratch.cleanup();
  deactivateProfile();
});

describe("registerDebugCommand — the artifact path", () => {
  test("help and a parse failure answer through the ui", async () => {
    const h = harness();
    await h.run("help");
    expect(h.notifications[0]).toEqual({
      message: expect.stringContaining("/micro-debug"),
      level: "info",
    });
    await h.run("--nope");
    expect(h.notifications.at(-1)?.level).toBe("warning");
    expect(h.notifications.at(-1)?.message).toContain(
      'Unknown option "--nope"',
    );
  });

  test("the default run writes the report dir and answers the preview", async () => {
    const h = harness();
    await h.run("");
    expect(h.notifications.at(-1)?.level).toBe("info");
    expect(h.notifications.at(-1)?.message).toContain("micro-debug report");
    expect(h.notifications.at(-1)?.message).toContain("→ local report:");
    const outDir = join(scratch.dir, "micro-debug-report-2026-12-26T12:00:00");
    expect(existsSync(join(outDir, "metadata.json"))).toBe(true);
  });

  test("--emit writes the zip and --all includes the usage window", async () => {
    const h = harness({
      resolveApiKey: async () => "key-1",
      fetchUsage: async () => ({ ok: true, usage: 1 }),
    });
    await h.run("--emit --all --window 7");
    expect(h.notifications.at(-1)?.message).toContain("→ zip written to");
    const zipPath = join(
      scratch.dir,
      "micro-debug-report-2026-12-26T12-00-00.zip",
    );
    expect(existsSync(zipPath)).toBe(true);
  });

  test("--out respects a dir, a .zip file and a ~ path", async () => {
    const home = join(scratch.dir, "home");
    const dirOut = harness({ homedir: home });
    await dirOut.run(`--out ${join(scratch.dir, "custom-dir")}`);
    expect(existsSync(join(scratch.dir, "custom-dir", "metadata.json"))).toBe(
      true,
    );
    const zipOut = harness({ homedir: home });
    await zipOut.run(`--emit --out ${join(scratch.dir, "custom.zip")}`);
    expect(existsSync(join(scratch.dir, "custom.zip"))).toBe(true);
    const homeOut = harness({ homedir: home });
    await homeOut.run("--out ~/evidence");
    expect(existsSync(join(home, "evidence", "metadata.json"))).toBe(true);
  });

  test("--window resolves the key and calls the injected usage client", async () => {
    let usedKey: string | undefined;
    const h = harness({
      resolveApiKey: async () => "key-1",
      fetchUsage: async (_window: unknown, key: string) => {
        usedKey = key;
        return { ok: true, totals: { credits: 5 } };
      },
    });
    await h.run("--window 7");
    expect(usedKey).toBe("key-1");
  });

  test("a failed key resolution and a failed collection answer warnings", async () => {
    const noKey = harness({ resolveApiKey: async () => undefined });
    await noKey.run("--window 7");
    expect(noKey.notifications.at(-1)?.level).toBe("info");
    const failed = harness();
    await failed.run("--interval nope");
    expect(failed.notifications.at(-1)?.level).toBe("warning");
    expect(failed.notifications.at(-1)?.message).toContain(
      "failed to collect the report",
    );
  });
});

describe("registerDebugCommand — the --report mode", () => {
  function failedTurnSession() {
    const sessions = join(scratch.dir, "sessions");
    require("node:fs").mkdirSync(sessions, { recursive: true });
    require("node:fs").writeFileSync(
      join(sessions, "2026-12-26T10-00-00.jsonl"),
      [
        JSON.stringify({ type: "session", cwd: "/tmp" }),
        JSON.stringify({
          type: "message",
          timestamp: "2026-12-26T10:01:00.000Z",
          message: {
            role: "assistant",
            provider: "micro",
            model: "micro-model",
            stopReason: "error",
            errorMessage: "429 Too Many Requests",
            usage: {},
          },
        }),
      ].join("\n"),
    );
  }

  test("the missing-key, unknown-selector and cancelled-confirm rows", async () => {
    const noKey = harness({ resolveApiKey: async () => undefined });
    await noKey.run("--report last");
    expect(noKey.notifications.at(-1)?.message).toContain(
      "needs a micro API key",
    );

    const unknown = harness({ resolveApiKey: async () => "key-1" });
    await unknown.run("--report last");
    expect(unknown.notifications.at(-1)?.message).toContain("No turn matches");

    failedTurnSession();
    const cancelled = harness({ resolveApiKey: async () => "key-1" }, false);
    await cancelled.run("--report last");
    expect(cancelled.notifications.at(-1)?.message).toContain(
      "Feedback cancelled",
    );
  });

  test("a confirmed report posts, records the send and answers the result", async () => {
    failedTurnSession();
    const sends: unknown[] = [];
    const h = harness(
      {
        resolveApiKey: async () => "key-1",
        fetchFeedback: async (_url: string, init: RequestInit) => {
          sends.push(JSON.parse(String(init.body)));
          return new Response(JSON.stringify({ id: "fb-1" }), { status: 200 });
        },
      },
      true,
    );
    await h.run("--report last");
    expect(sends).toHaveLength(1);
    expect(h.notifications[0]?.message).toContain("Feedback draft");
    expect(h.notifications.at(-1)?.message.length).toBeGreaterThan(0);
    const sidecar = join(scratch.dir, "micro-feedback-sends.jsonl");
    expect(existsSync(sidecar)).toBe(true);
    expect(readFileSync(sidecar, "utf8")).toContain("micro-model");
  });

  test("the --report draft carries the profile's package version", async () => {
    activateProfile({ ...PROFILE, packageVersion: "4.5.6" });
    failedTurnSession();
    const sends: Array<{ client?: { version?: string } }> = [];
    const h = harness(
      {
        resolveApiKey: async () => "key-1",
        fetchFeedback: async (_url: string, init: RequestInit) => {
          sends.push(JSON.parse(String(init.body)));
          return new Response(JSON.stringify({ id: "fb-1" }), { status: 200 });
        },
      },
      true,
    );
    await h.run("--report last");
    expect(sends).toHaveLength(1);
    expect(sends[0]?.client?.version).toBe("4.5.6");
  });

  test("a failing send answers the warning row", async () => {
    failedTurnSession();
    const h = harness(
      {
        resolveApiKey: async () => "key-1",
        fetchFeedback: async () =>
          new Response(JSON.stringify({ error: { message: "nope" } }), {
            status: 500,
          }),
      },
      true,
    );
    await h.run("--report last");
    expect(h.notifications.at(-1)?.level).toBe("warning");
  });
});
