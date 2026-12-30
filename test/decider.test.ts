/**
 * Contract pins for the shared System One decider primitive (issue #42).
 *
 * RED-first: `src/core/decider.ts` did not exist when this suite landed. The
 * suite pins:
 *   - `resolveDecider` availability order: explicit `router.decider` pin wins,
 *     then `DECIDER_MODEL_CANDIDATES` under the active profile's provider
 *     precedence (deduped), then any available classifier as last resort;
 *   - soft contract: no classifier, unconfigured auth or no registry methods
 *     answer `undefined`, never throw;
 *   - cache per profile id, invalidated by profile or config change;
 *   - the five typed helpers: typed union answers, the pinned block/escalate
 *     thresholds, the 20 s default / per-call timeout budget and the soft
 *     `undefined` on non-stop, throw, timeout or missing decider;
 *   - the recommendation skill exists and calls codemode `models.classify()`.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  activateProfile,
  deactivateProfile,
  type CoreProfile,
} from "../src/core/profile.ts";
import {
  DECIDER_BLOCK_THRESHOLD,
  DECIDER_ESCALATE_THRESHOLD,
  DECIDER_MODEL_CANDIDATES,
  DECIDER_MODEL_ID,
  DECIDER_FALLBACK_MODEL_ID,
  DEFAULT_DECIDER_TIMEOUT_MS,
  clearDeciderCache,
  decideBlock,
  decideCompaction,
  decideComplexity,
  decideContinue,
  decideRetry,
  resolveDecider,
} from "../src/core/decider.ts";
import * as core from "../src/core/index.ts";

const REPO_ROOT = resolve(import.meta.dir, "..");

const ACME: CoreProfile = {
  id: "acme",
  name: "Acme",
  envPrefix: "ACME",
  sidecarPrefix: "acme",
  logTag: "[acme-provider]",
  settingsFile: "acme-provider.json",
  defaultBaseUrl: "https://api.acme.test/v1",
  packageName: "@acme/provider",
  signals: {},
};

const OTHER: CoreProfile = {
  ...ACME,
  id: "other",
  name: "Other",
  envPrefix: "OTHER",
  sidecarPrefix: "other",
  logTag: "[other-provider]",
  settingsFile: "other-provider.json",
};

function classifier(id: string, provider: string, api = "typesafe-system-one") {
  return { id, provider, api, type: "classifier" };
}

beforeEach(() => {
  deactivateProfile();
  clearDeciderCache();
});

afterEach(() => {
  deactivateProfile();
  clearDeciderCache();
});

describe("resolveDecider — availability order", () => {
  test("an explicit router.decider pin (provider + model) wins over the candidates", () => {
    activateProfile(ACME);
    const pinned = classifier("pinned-model", "pinned-provider");
    const preferred = classifier(DECIDER_MODEL_ID, "acme");
    const calls: string[] = [];
    const registry = {
      findOfType(type: string, provider: string, id: string) {
        calls.push(`${provider}/${id}`);
        if (type !== "classifier") return undefined;
        if (provider === "pinned-provider" && id === "pinned-model")
          return pinned;
        if (provider === "acme" && id === DECIDER_MODEL_ID) return preferred;
        return undefined;
      },
      getProviderAuthStatus: () => ({ configured: true }),
    };
    const resolved = resolveDecider(
      registry as never,
      {
        config: {
          deciderProvider: "pinned-provider",
          deciderModel: "pinned-model",
        },
      } as never,
    );
    expect(resolved).toBe(pinned as never);
    expect(calls).toEqual(["pinned-provider/pinned-model"]);
  });

  test("accepts a raw router config pin shape as the ctx", () => {
    activateProfile(ACME);
    const pinned = classifier("pinned-raw", "other-provider");
    const registry = {
      findOfType: (_type: string, provider: string, id: string) =>
        provider === "other-provider" && id === "pinned-raw"
          ? pinned
          : undefined,
      getProviderAuthStatus: () => ({ configured: true }),
    };
    expect(
      resolveDecider(
        registry as never,
        {
          router: {
            decider: { provider: "other-provider", model: "pinned-raw" },
          },
        } as never,
      ),
    ).toBe(pinned as never);
  });

  test("candidate order is clef-2 then clef-flash under the active profile's provider", () => {
    activateProfile(ACME);
    const clef2 = classifier(DECIDER_MODEL_ID, "acme");
    const clefFlash = classifier(DECIDER_FALLBACK_MODEL_ID, "acme");
    const seen: string[] = [];
    const registry = {
      findOfType(_type: string, provider: string, id: string) {
        seen.push(`${provider}/${id}`);
        if (provider !== "acme") return undefined;
        if (id === DECIDER_MODEL_ID) return clef2;
        if (id === DECIDER_FALLBACK_MODEL_ID) return clefFlash;
        return undefined;
      },
      getProviderAuthStatus: () => ({ configured: true }),
    };
    const resolved = resolveDecider(registry as never);
    expect(resolved).toBe(clef2 as never);
    expect(seen).toEqual([`acme/${DECIDER_MODEL_ID}`]);
    expect(DECIDER_MODEL_CANDIDATES[0]).toBe(DECIDER_MODEL_ID);
    expect(DECIDER_MODEL_CANDIDATES[1]).toBe(DECIDER_FALLBACK_MODEL_ID);
  });

  test("falls through to the fallback candidate when the preferred is absent", () => {
    activateProfile(ACME);
    const clefFlash = classifier(DECIDER_FALLBACK_MODEL_ID, "acme");
    const registry = {
      findOfType: (_type: string, provider: string, id: string) =>
        provider === "acme" && id === DECIDER_FALLBACK_MODEL_ID
          ? clefFlash
          : undefined,
      getProviderAuthStatus: () => ({ configured: true }),
    };
    expect(resolveDecider(registry as never)).toBe(clefFlash as never);
  });

  test("dedupes repeated candidate ids and provider precedence entries", () => {
    activateProfile(ACME);
    const model = classifier(DECIDER_FALLBACK_MODEL_ID, "acme");
    const calls: string[] = [];
    const registry = {
      findOfType(_type: string, provider: string, id: string) {
        calls.push(`${provider}/${id}`);
        return provider === "acme" && id === DECIDER_FALLBACK_MODEL_ID
          ? model
          : undefined;
      },
      getProviderAuthStatus: () => ({ configured: true }),
    };
    const resolved = resolveDecider(registry as never, {
      providers: ["acme", "acme"],
      candidates: [
        DECIDER_MODEL_CANDIDATES[0],
        DECIDER_MODEL_CANDIDATES[0],
        DECIDER_FALLBACK_MODEL_ID,
      ],
    });
    expect(resolved).toBe(model as never);
    expect(calls).toEqual([
      `acme/${DECIDER_MODEL_ID}`,
      `acme/${DECIDER_FALLBACK_MODEL_ID}`,
    ]);
  });

  test("last resort: any available classifier from getModelsOfType", () => {
    activateProfile(ACME);
    const otherModel = classifier(
      "local-jev",
      "typesafe",
      "llama-cpp-classify",
    );
    const registry = {
      findOfType: () => undefined,
      getModelsOfType(type: string, provider?: string) {
        if (type !== "classifier") return [];
        if (provider === "acme") return [];
        return [otherModel];
      },
      getProviderAuthStatus: (provider: string) =>
        provider === "typesafe" ? { configured: true } : undefined,
    };
    expect(resolveDecider(registry as never)).toBe(otherModel as never);
  });

  test("last resort still honours configured auth and can answer undefined", () => {
    activateProfile(ACME);
    const unconfigured = classifier("jev", "typesafe");
    const registry = {
      findOfType: () => undefined,
      getModelsOfType: () => [unconfigured],
      getProviderAuthStatus: () => ({ configured: false }),
    };
    expect(resolveDecider(registry as never)).toBeUndefined();
  });

  test("soft contract: no classifier, empty registry or missing methods answer undefined", () => {
    activateProfile(ACME);
    expect(resolveDecider({} as never)).toBeUndefined();
    expect(
      resolveDecider({
        findOfType: () => undefined,
        getModelsOfType: () => [],
      } as never),
    ).toBeUndefined();
  });

  test("a pinned provider with no classifier does not fall back to another provider", () => {
    activateProfile(ACME);
    const registry = {
      findOfType: (_type: string, provider: string) =>
        provider === "acme" ? classifier(DECIDER_MODEL_ID, "acme") : undefined,
      getModelsOfType: () => [],
      getProviderAuthStatus: () => ({ configured: true }),
    };
    expect(
      resolveDecider(
        registry as never,
        {
          provider: "missing-provider",
        } as never,
      ),
    ).toBeUndefined();
  });
});

describe("resolveDecider — cache", () => {
  test("resolution is cached per profile id until the profile or config moves", () => {
    activateProfile(ACME);
    let calls = 0;
    const acmeModel = classifier(DECIDER_MODEL_ID, "acme");
    const otherModel = classifier(DECIDER_MODEL_ID, "other");
    const registry = {
      findOfType(_type: string, provider: string) {
        calls += 1;
        if (provider === "acme") return acmeModel;
        if (provider === "other") return otherModel;
        return undefined;
      },
      getProviderAuthStatus: () => ({ configured: true }),
    };
    expect(resolveDecider(registry as never)).toBe(acmeModel as never);
    expect(resolveDecider(registry as never)).toBe(acmeModel as never);
    expect(calls).toBe(1);
    activateProfile(OTHER);
    expect(resolveDecider(registry as never)).toBe(otherModel as never);
    expect(calls).toBe(2);
    // A config pin change invalidates the cached answer for the same profile.
    const pinned = classifier("custom", "other");
    const pinnedRegistry = {
      findOfType: (_type: string, provider: string, id: string) =>
        provider === "other" && id === "custom" ? pinned : otherModel,
      getProviderAuthStatus: () => ({ configured: true }),
    };
    expect(resolveDecider(pinnedRegistry as never)).toBe(otherModel as never);
    expect(
      resolveDecider(
        pinnedRegistry as never,
        {
          provider: "other",
          model: "custom",
        } as never,
      ),
    ).toBe(pinned as never);
  });

  test("a pinned config that does not change reuses the cache", () => {
    activateProfile(ACME);
    let calls = 0;
    const registry = {
      findOfType: () => {
        calls += 1;
        return classifier("custom", "acme");
      },
      getProviderAuthStatus: () => ({ configured: true }),
    };
    const ctx = { provider: "acme", model: "custom" } as never;
    expect(resolveDecider(registry as never, ctx)).toBeDefined();
    expect(resolveDecider(registry as never, ctx)).toBeDefined();
    expect(calls).toBe(1);
  });
});

describe("the decider module carries no direct env read", () => {
  test("profile/env resolution stays behind profile.ts", () => {
    const source = readFileSync(join(REPO_ROOT, "src/core/decider.ts"), "utf8");
    expect(source).not.toContain("process.env");
  });
});

interface ClassifyCall {
  model: unknown;
  context: {
    state: Record<string, unknown>;
    questions: Record<string, unknown>;
  };
  options?: { signal?: AbortSignal };
}

function stubRegistry(
  answerFor: (name: string, question: unknown) => unknown,
  options: {
    model?: unknown;
    result?: Record<string, unknown>;
    throwError?: boolean;
    hang?: boolean;
    calls?: ClassifyCall[];
  } = {},
) {
  const calls = options.calls ?? [];
  const model = options.model ?? classifier(DECIDER_MODEL_ID, "acme");
  return {
    findOfType: () => model,
    getProviderAuthStatus: () => ({ configured: true }),
    classify: async (
      calledModel: unknown,
      context: ClassifyCall["context"],
      classifyOptions?: { signal?: AbortSignal },
    ) => {
      calls.push({ model: calledModel, context, options: classifyOptions });
      if (options.hang) {
        return new Promise((_resolve) => {
          /* never settles: the helper deadline must win */
        });
      }
      if (options.throwError) throw new Error("classify exploded");
      const questionName = Object.keys(context.questions)[0] ?? "";
      const answer = answerFor(questionName, context.questions[questionName]);
      return (
        options.result ?? {
          stopReason: "stop",
          timestamp: 0,
          api: "typesafe-system-one",
          provider: "acme",
          model: "m",
          answers: answer === undefined ? {} : { [questionName]: answer },
        }
      );
    },
  };
}

describe("typed decision helpers", () => {
  test("decideComplexity maps the router question shape to complex/standard", async () => {
    activateProfile(ACME);
    const calls: ClassifyCall[] = [];
    const complexRegistry = stubRegistry(
      () => ({
        type: "choice",
        choice: "complex",
        probabilities: { complex: 0.82, standard: 0.18 },
      }),
      { calls },
    );
    expect(
      await decideComplexity("design a cross-cutting refactor", {
        registry: complexRegistry as never,
      }),
    ).toBe("complex");
    expect(calls[0]?.context.questions.complexity).toBeDefined();
    expect(calls[0]?.context.state.prompt).toBe(
      "design a cross-cutting refactor",
    );

    const standardRegistry = stubRegistry(() => ({
      type: "choice",
      choice: "standard",
      probabilities: { complex: 0.2, standard: 0.8 },
    }));
    expect(
      await decideComplexity("rename a variable", {
        registry: standardRegistry as never,
      }),
    ).toBe("standard");
  });

  test("decideRetry maps retry/fallbackModel/abort and ignores invalid labels", async () => {
    activateProfile(ACME);
    for (const label of ["retry", "fallbackModel", "abort"] as const) {
      const registry = stubRegistry(() => ({
        type: "choice",
        choice: label,
        probabilities: { [label]: 0.9 },
      }));
      expect(
        await decideRetry(
          { kind: "cold-jump", errorMessage: "400 no public diagnostic" },
          { registry: registry as never },
        ),
      ).toBe(label);
    }
    const invalid = stubRegistry(() => ({
      type: "choice",
      choice: "not-a-label",
      probabilities: { retry: 0.2 },
    }));
    expect(
      await decideRetry("boom", { registry: invalid as never }),
    ).toBeUndefined();
  });

  test("decideBlock uses the pinned probability thresholds", async () => {
    activateProfile(ACME);
    expect(DECIDER_BLOCK_THRESHOLD).toBe(0.75);
    expect(DECIDER_ESCALATE_THRESHOLD).toBe(0.35);
    const decide = (blockProbability: number) =>
      decideBlock(
        { toolName: "bash", input: { command: "rm -rf /" } },
        {
          registry: stubRegistry(() => ({
            type: "choice",
            choice: "block",
            probabilities: {
              allow: Math.max(0, 1 - blockProbability),
              block: blockProbability,
              escalate: 0,
            },
          })) as never,
        },
      );
    expect(await decide(0.9)).toBe("block");
    expect(await decide(0.75)).toBe("block");
    expect(await decide(0.74)).toBe("escalate");
    expect(await decide(0.35)).toBe("escalate");
    expect(await decide(0.34)).toBe("allow");
    expect(await decide(0)).toBe("allow");
  });

  test("decideBlock accepts the explicit choice when probabilities are absent", async () => {
    activateProfile(ACME);
    const registry = stubRegistry(() => ({
      type: "choice",
      choice: "escalate",
      probabilities: {},
    }));
    expect(
      await decideBlock(
        { toolName: "bash", input: {} },
        { registry: registry as never },
      ),
    ).toBe("escalate");
  });

  test("decideContinue and decideCompaction map their typed unions", async () => {
    activateProfile(ACME);
    for (const label of ["continue", "stop"] as const) {
      const registry = stubRegistry(() => ({
        type: "choice",
        choice: label,
        probabilities: { [label]: 0.9 },
      }));
      expect(
        await decideContinue(
          { kind: "mid-convo-system", messageCount: 3 },
          { registry: registry as never },
        ),
      ).toBe(label);
    }
    for (const label of ["compact", "defer", "cancel"] as const) {
      const registry = stubRegistry(() => ({
        type: "choice",
        choice: label,
        probabilities: { [label]: 0.9 },
      }));
      expect(
        await decideCompaction(
          { tokens: 120_000, contextWindow: 200_000 },
          { registry: registry as never },
        ),
      ).toBe(label);
    }
  });

  test("all helpers fail soft on non-stop, throw, timeout and missing decider", async () => {
    activateProfile(ACME);
    const nonStop = stubRegistry(() => undefined, {
      result: {
        stopReason: "error",
        timestamp: 0,
        api: "x",
        provider: "acme",
        model: "m",
        answers: {},
      },
    });
    const throwing = stubRegistry(() => undefined, { throwError: true });
    const hanging = stubRegistry(() => undefined, { hang: true });
    const empty = {} as never;

    for (const registry of [nonStop, throwing, hanging, empty]) {
      const options = {
        registry: registry as never,
        timeoutMs: 15,
      };
      expect(await decideComplexity("p", options)).toBeUndefined();
      expect(await decideRetry("f", options)).toBeUndefined();
      expect(await decideBlock({ toolName: "bash" }, options)).toBeUndefined();
      expect(await decideContinue("o", options)).toBeUndefined();
      expect(await decideCompaction("prep", options)).toBeUndefined();
    }
  });

  test("the default timeout is 20 s and a per-call budget aborts the signal", async () => {
    activateProfile(ACME);
    expect(DEFAULT_DECIDER_TIMEOUT_MS).toBe(20_000);
    let observedSignal: AbortSignal | undefined;
    const registry = {
      findOfType: () => classifier(DECIDER_MODEL_ID, "acme"),
      getProviderAuthStatus: () => ({ configured: true }),
      classify: (
        _m: unknown,
        _c: unknown,
        options?: { signal?: AbortSignal },
      ) => {
        observedSignal = options?.signal;
        return new Promise((_resolve) => {
          /* never settles */
        });
      },
    };
    const started = Date.now();
    const answer = await decideComplexity("slow prompt", {
      registry: registry as never,
      timeoutMs: 25,
    });
    expect(answer).toBeUndefined();
    expect(Date.now() - started).toBeLessThan(500);
    expect(observedSignal?.aborted).toBe(true);
  });

  test("an injected classify function works without a registry", async () => {
    const answer = await decideCompaction("prep", {
      classify: async () => ({
        stopReason: "stop",
        answers: {
          compaction: {
            type: "choice",
            choice: "compact",
            probabilities: { compact: 0.9 },
          },
        },
      }),
    });
    expect(answer).toBe("compact");
  });

  test("helpers are exported from the core barrel", () => {
    expect(typeof core.resolveDecider).toBe("function");
    expect(typeof core.decideComplexity).toBe("function");
    expect(typeof core.decideRetry).toBe("function");
    expect(typeof core.decideBlock).toBe("function");
    expect(typeof core.decideContinue).toBe("function");
    expect(typeof core.decideCompaction).toBe("function");
  });
});

describe("the recommendation skill", () => {
  test("exists and calls codemode models.classify() with no extra config", () => {
    const skill = join(REPO_ROOT, "skills/decider-recommend/SKILL.md");
    expect(existsSync(skill)).toBe(true);
    const body = readFileSync(skill, "utf8");
    expect(body).toContain("models.classify");
    expect(body).toContain("classifier");
    expect(body).toContain("+codemode");
  });
});

describe("zero-budget fail-fast (corrections batch 1, O1)", () => {
  test("each helper answers undefined immediately on timeoutMs 0 with zero classify spend", async () => {
    activateProfile(ACME);
    let classifyCalls = 0;
    const registry = {
      findOfType: () => classifier(DECIDER_MODEL_ID, "acme"),
      getProviderAuthStatus: () => ({ configured: true }),
      classify: async () => {
        classifyCalls += 1;
        return {
          stopReason: "stop",
          answers: { complexity: { type: "choice", choice: "complex" } },
        };
      },
    };
    const shared = { registry: registry as never, timeoutMs: 0 };
    const started = Date.now();
    // The budget is spent before the classify call is even made: the
    // fail-fast path must answer undefined without spending a credit.
    expect(await decideComplexity("p", shared)).toBeUndefined();
    expect(await decideRetry("f", shared)).toBeUndefined();
    expect(await decideBlock({ toolName: "bash" }, shared)).toBeUndefined();
    expect(await decideContinue("o", shared)).toBeUndefined();
    expect(await decideCompaction("prep", shared)).toBeUndefined();
    expect(Date.now() - started).toBeLessThan(100);
    expect(classifyCalls).toBe(0);
    // The same fail-fast class pin: negative budgets (malformed input, never
    // emitted by config — `router.classifyTimeoutMs` parse accepts only > 0)
    // also answer without a call.
    expect(
      await decideRetry("f", { registry: registry as never, timeoutMs: -5 }),
    ).toBeUndefined();
    expect(classifyCalls).toBe(0);
  });
});
