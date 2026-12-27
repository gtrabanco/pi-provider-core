/**
 * Policy decisions — table-driven micro-tests (unit 13, P9 / AC7).
 *
 * Chain paths covered (src/core/policy.ts — the deterministic decision
 * surfaces the provider's GPU/dedicated-chat tools and the chat error table
 * read):
 *   - the exact integer-micros money boundary (`parseMaxEurToMicros` /
 *     `formatMicrosAsEur` / `formatMicrosSpanish`);
 *   - the quote/consent matrix (`quoteConsentFlags`, `validateGpuQuote`,
 *     `isQuoteExpired`), the approval record (`buildGpuApprovalRecord`) and
 *     the launch gate (`validateGpuLaunchApproval`);
 *   - the managed-capability gate (`refuseCustomWorkload`,
 *     `assertManagedCapabilities`) and the result validators
 *     (`validateCheckImageResult`, `validatePreparePythonResult`);
 *   - the two error classifiers (`classifyGpuError`, the dedicated-chat
 *     table + its single-retry rule);
 *   - the resume/funding/release/publication predicates and the artifact
 *     byte inspector.
 *
 * Error taxonomy declared:
 *   4xx — `classifyDedicatedChatError` rows (409 paused/stopping, 410 gone,
 *         413 too large, 429 rate limited, 400 ambiguous model, 404
 *         model_not_found) and the GPU gateway code rows (`price_changed`,
 *         `allocation_failed`, `job_storage_unavailable` at HTTP 409);
 *   5xx — the dedicated 503 loading row (one retry with Retry-After) and the
 *         502/5xx `server_error` rows;
 *   timeout — the long-Retry-After horizon is classified as quota, never a
 *         blind retry; every GPU row carries `retryBlindly: false`;
 *   partial stream — out of scope: this module decides on a settled error
 *         classification, never on a stream body (covered by P8).
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { activateProfile, deactivateProfile } from "../src/core/profile.ts";
import { dummyProfile } from "./helpers/index.ts";
import {
  assertManagedCapabilities,
  buildGpuApprovalRecord,
  canResumeGpuJob,
  classifyDedicatedChatError,
  classifyGpuError,
  classifyGpuFunding,
  formatMicrosAsEur,
  formatMicrosSpanish,
  inspectGpuArtifactBytes,
  isGpuRentalReleased,
  isQuoteExpired,
  parseMaxEurToMicros,
  quoteConsentFlags,
  refuseCustomWorkload,
  shouldRetryDedicatedChatOnce,
  validateCheckImageResult,
  validateGpuLaunchApproval,
  validateGpuQuote,
  validatePreparePythonResult,
  validatePublishPreconditions,
  type GpuApprovalRecord,
  type GpuQuote,
} from "../src/core/policy.ts";

const PROFILE = dummyProfile({ id: "micro", envPrefix: "MICRO" });

beforeEach(() => {
  activateProfile(PROFILE);
});

afterEach(() => {
  deactivateProfile();
});

describe("integer micros", () => {
  const roundTrip: { raw: string; micros: number; canonical: string }[] = [
    { raw: "0", micros: 0, canonical: "0" },
    { raw: "1", micros: 1_000_000, canonical: "1" },
    { raw: "1.5", micros: 1_500_000, canonical: "1.5" },
    { raw: "0.000001", micros: 1, canonical: "0.000001" },
    { raw: "12.345678", micros: 12_345_678, canonical: "12.345678" },
    { raw: "1.100000", micros: 1_100_000, canonical: "1.1" },
  ];
  for (const row of roundTrip) {
    test(`round-trips ${row.raw}`, () => {
      const parsed = parseMaxEurToMicros(row.raw);
      expect(parsed).toEqual({ ok: true, micros: row.micros });
      if (parsed.ok)
        expect(formatMicrosAsEur(parsed.micros)).toBe(row.canonical);
    });
  }

  const rejected: string[] = [
    "1,000",
    "-1",
    "1e3",
    "0.0000001",
    "abc",
    "1.",
    "",
    "01",
  ];
  for (const raw of rejected) {
    test(`rejects "${raw}"`, () => {
      expect(parseMaxEurToMicros(raw).ok).toBe(false);
    });
  }

  test("the Spanish rendering groups thousands and uses the decimal comma", () => {
    expect(formatMicrosSpanish(1_234_567_000)).toBe("1.234,567 €");
    expect(formatMicrosSpanish(1_000_000)).toBe("1 €");
  });

  test("a non-micros argument is refused, never formatted", () => {
    expect(() => formatMicrosAsEur(1.5)).toThrow(/non-negative safe integer/);
    expect(() => formatMicrosSpanish(-1)).toThrow(/non-negative safe integer/);
  });
});

function quote(overrides: Partial<GpuQuote> = {}): GpuQuote {
  return {
    id: "q-1",
    gpu: "A100",
    region: "eu",
    hourly_micros: 1_000_000,
    max_cost_micros: 2_000_000,
    expires_at: new Date(2_000_000).toISOString(),
    compatibility: "verified",
    requires_consent: false,
    ...overrides,
  };
}

describe("the quote consent matrix", () => {
  const rows: {
    name: string;
    input: Partial<GpuQuote>;
    expected: { acceptUnverified: boolean; acceptRestricted: boolean };
  }[] = [
    {
      name: "verified, no consent, unrestricted needs nothing",
      input: {},
      expected: { acceptUnverified: false, acceptRestricted: false },
    },
    {
      name: "verified but restricted asks for acceptRestricted",
      input: { restricted: true },
      expected: { acceptUnverified: false, acceptRestricted: true },
    },
    {
      name: "unverified asks for acceptUnverified",
      input: { compatibility: "unverified", requires_consent: true },
      expected: { acceptUnverified: true, acceptRestricted: false },
    },
    {
      name: "unverified + restricted compose",
      input: {
        compatibility: "unverified",
        requires_consent: true,
        restricted: true,
      },
      expected: { acceptUnverified: true, acceptRestricted: true },
    },
  ];
  for (const row of rows) {
    test(`row: ${row.name}`, () => {
      expect(quoteConsentFlags(quote(row.input))).toEqual(row.expected);
    });
  }

  test("a mismatched requires_consent stops the matrix", () => {
    expect(() => quoteConsentFlags(quote({ requires_consent: true }))).toThrow(
      /does not match compatibility/,
    );
  });

  test("a non-boolean restricted value stops the matrix", () => {
    expect(() =>
      quoteConsentFlags(quote({ restricted: "yes" as never })),
    ).toThrow(/restricted must be a boolean/);
  });
});

describe("quote validation and expiry", () => {
  test("a well-formed quote validates and normalises restricted", () => {
    const validated = validateGpuQuote(quote());
    expect(validated.id).toBe("q-1");
    expect(validated.restricted).toBe(false);
  });

  test("a missing or malformed field is refused loudly", () => {
    expect(() => validateGpuQuote({ ...quote(), id: "" })).toThrow(
      /Quote id must be a non-empty string/,
    );
    expect(() => validateGpuQuote({ ...quote(), max_cost_micros: -1 })).toThrow(
      /max_cost_micros/,
    );
    expect(() => validateGpuQuote({ ...quote(), expires_at: "soon" })).toThrow(
      /expires_at/,
    );
  });

  test("expiry compares the quote clock", () => {
    const q = quote({ expires_at: new Date(2_000_000).toISOString() });
    expect(isQuoteExpired(q, new Date(1_999_999))).toBe(false);
    expect(isQuoteExpired(q, new Date(2_000_000))).toBe(true);
  });
});

describe("the approval record and the launch gate", () => {
  const now = new Date(1_500);

  function approval(
    overrides: Partial<GpuApprovalRecord> = {},
  ): GpuApprovalRecord {
    return {
      quote_id: "q-1",
      max_micros: 2_000_000,
      expires_at: new Date(2_000_000).toISOString(),
      accept_unverified: false,
      accept_restricted: false,
      approved_at: now.toISOString(),
      ...overrides,
    };
  }

  test("the approval must name exactly the quote ceiling — never a different cap", () => {
    const record = buildGpuApprovalRecord({
      quote: quote(),
      maxEur: "2",
      acceptUnverified: false,
      acceptRestricted: false,
      now,
    });
    expect(record.max_micros).toBe(2_000_000);
    expect(record.quote_id).toBe("q-1");

    expect(() =>
      buildGpuApprovalRecord({
        quote: quote(),
        maxEur: "1.5",
        acceptUnverified: false,
        acceptRestricted: false,
        now,
      }),
    ).toThrow(/below the quote max_cost_micros/);
    expect(() =>
      buildGpuApprovalRecord({
        quote: quote(),
        maxEur: "3",
        acceptUnverified: false,
        acceptRestricted: false,
        now,
      }),
    ).toThrow(/above the quote ceiling/);
  });

  test("an expired quote cannot be approved", () => {
    expect(() =>
      buildGpuApprovalRecord({
        quote: quote({ expires_at: new Date(1_000).toISOString() }),
        maxEur: "2",
        acceptUnverified: false,
        acceptRestricted: false,
        now,
      }),
    ).toThrow(/expired/);
  });

  test("a consent flag that disagrees with the matrix refuses the record", () => {
    expect(() =>
      buildGpuApprovalRecord({
        quote: quote({ compatibility: "unverified", requires_consent: true }),
        maxEur: "2",
        acceptUnverified: false,
        acceptRestricted: false,
        now,
      }),
    ).toThrow(/requires acceptUnverified=true/);
  });

  test("launch accepts a matching unexpired approval and returns the cap + flags", () => {
    const result = validateGpuLaunchApproval({
      quote: quote(),
      approval: approval(),
      now,
    });
    expect(result.maxMicros).toBe(2_000_000);
    expect(result.flags).toEqual({
      acceptUnverified: false,
      acceptRestricted: false,
    });
  });

  test("launch refuses a missing, mismatched, expired or short approval", () => {
    expect(() =>
      validateGpuLaunchApproval({ quote: quote(), approval: undefined, now }),
    ).toThrow(/No approval record exists/);
    expect(() =>
      validateGpuLaunchApproval({
        quote: quote(),
        approval: approval({ quote_id: "q-other" }),
        now,
      }),
    ).toThrow(/not q-1/);
    expect(() =>
      validateGpuLaunchApproval({
        quote: quote(),
        approval: approval({ expires_at: new Date(1_000).toISOString() }),
        now,
      }),
    ).toThrow(/Approval expiration does not match the quote/);
    expect(() =>
      validateGpuLaunchApproval({
        quote: quote(),
        approval: approval({ max_micros: 1 }),
        now,
      }),
    ).toThrow(/Approval cap 1 micros/);
    expect(() =>
      validateGpuLaunchApproval({
        quote: quote(),
        approval: approval(),
        now: new Date(2_000_000),
      }),
    ).toThrow(/Quote q-1 is expired/);
  });

  test("a requested --max-eur above the approved cap is refused, equal is accepted", () => {
    expect(
      validateGpuLaunchApproval({
        quote: quote(),
        approval: approval(),
        now,
        requestedMaxEur: "2",
      }).maxMicros,
    ).toBe(2_000_000);
    expect(() =>
      validateGpuLaunchApproval({
        quote: quote(),
        approval: approval(),
        now,
        requestedMaxEur: "3",
      }),
    ).toThrow(/exceeds the approved maximum/);
  });
});

describe("the managed capability gate", () => {
  const capabilities = {
    version: 1,
    managed: {
      available: true,
      kinds: ["train", "finetune", "simulation"],
      spot: true,
      on_demand: true,
    },
  };

  test("a custom workload kind is refused, never checked", () => {
    expect(() => refuseCustomWorkload("python")).toThrow(/python/);
    expect(() =>
      assertManagedCapabilities(capabilities, { kind: "docker" }),
    ).toThrow(/Custom workload "docker"/);
  });

  test("a supported kind with the mode available passes and returns the capabilities", () => {
    expect(
      assertManagedCapabilities(capabilities, { kind: "train", spot: true }),
    ).toBe(capabilities as never);
  });

  test("an unsupported kind, a missing version, an unavailable or mode-less capability is refused", () => {
    expect(() =>
      assertManagedCapabilities(capabilities, { kind: "sorcery" }),
    ).toThrow(/Unsupported managed job kind/);
    expect(() =>
      assertManagedCapabilities(
        { managed: capabilities.managed },
        { kind: "train" },
      ),
    ).toThrow(/version must be 1/);
    expect(() =>
      assertManagedCapabilities(
        { version: 1, managed: { ...capabilities.managed, available: false } },
        { kind: "train" },
      ),
    ).toThrow(/not available on this account/);
    expect(() =>
      assertManagedCapabilities(
        {
          version: 1,
          managed: { ...capabilities.managed, kinds: ["finetune"] },
        },
        { kind: "train" },
      ),
    ).toThrow(/is not in capabilities.managed.kinds/);
    expect(() =>
      assertManagedCapabilities(
        { version: 1, managed: { ...capabilities.managed, on_demand: false } },
        { kind: "train" },
      ),
    ).toThrow(/managed.on_demand is not true/);
  });

  test("a local-only check-image result matches its digest or is refused", () => {
    const digest = `sha256:${"a".repeat(64)}`;
    expect(
      validateCheckImageResult(
        {
          local_only: true,
          hosted_execution: false,
          profile: "app-v1",
          digest,
        },
        digest,
      ).digest,
    ).toBe(digest);
    expect(() =>
      validateCheckImageResult(
        {
          local_only: false,
          hosted_execution: true,
          profile: "app-v1",
          digest,
        },
        digest,
      ),
    ).toThrow(/local_only=true/);
    expect(() => validateCheckImageResult({}, "not-a-digest")).toThrow(
      /sha256:<64 lowercase hex>/,
    );
  });

  test("a prepare-python result must be local-only with a hex digest", () => {
    expect(
      validatePreparePythonResult({
        local_only: true,
        output_bytes: 12,
        sha256: "b".repeat(64),
      }).output_bytes,
    ).toBe(12);
    expect(() =>
      validatePreparePythonResult({
        local_only: true,
        output_bytes: -1,
        sha256: "b".repeat(64),
      }),
    ).toThrow(/output_bytes/);
    expect(() =>
      validatePreparePythonResult({
        local_only: true,
        output_bytes: 1,
        sha256: "short",
      }),
    ).toThrow(/sha256 must be 64/);
  });
});

describe("the GPU error table", () => {
  const rows: {
    code: string;
    action: string;
    terminal: boolean;
    verify: boolean;
  }[] = [
    {
      code: "launch_outcome_unknown",
      action: "verify_status_before_retry",
      terminal: false,
      verify: true,
    },
    {
      code: "key_outcome_unknown",
      action: "verify_keys_before_retry",
      terminal: false,
      verify: true,
    },
    {
      code: "key_not_saved",
      action: "verify_keys_before_retry",
      terminal: false,
      verify: true,
    },
    {
      code: "price_changed",
      action: "verify_terminal_rental",
      terminal: false,
      verify: true,
    },
    {
      code: "allocation_failed",
      action: "verify_terminal_rental",
      terminal: false,
      verify: true,
    },
    {
      code: "job_storage_unavailable",
      action: "wait_and_requote",
      terminal: false,
      verify: true,
    },
    {
      code: "nonfinite_output",
      action: "rescale_inputs",
      terminal: false,
      verify: false,
    },
    {
      code: "training_checkpoint_too_large",
      action: "ask_before_lora",
      terminal: false,
      verify: false,
    },
    {
      code: "job_model_too_large",
      action: "choose_smaller_checkpoint",
      terminal: false,
      verify: false,
    },
    {
      code: "baseline_insufficient_refusals",
      action: "no_artifact_stop",
      terminal: true,
      verify: false,
    },
    {
      code: "baseline_truncated",
      action: "no_artifact_stop",
      terminal: true,
      verify: false,
    },
    {
      code: "invalid_tensor",
      action: "fix_tensor_script",
      terminal: true,
      verify: false,
    },
  ];
  for (const row of rows) {
    test(`row: ${row.code}`, () => {
      const decision = classifyGpuError({ code: row.code });
      expect(decision.action).toBe(row.action);
      expect(decision.terminal).toBe(row.terminal);
      expect(decision.requiresStateVerification).toBe(row.verify);
      expect(decision.retryBlindly).toBe(false);
    });
  }

  test("an unknown code reports the actual error and never retries blindly", () => {
    const decision = classifyGpuError({ code: "mystery" });
    expect(decision.code).toBe("mystery");
    expect(decision.action).toBe("report_error");
    expect(decision.terminal).toBe(false);
    expect(decision.retryBlindly).toBe(false);
  });

  test("an absent code is reported as unknown, never crashes", () => {
    expect(classifyGpuError({}).code).toBe("unknown");
    expect(classifyGpuError({ code: "  " }).action).toBe("report_error");
  });
});

describe("the dedicated-chat error table", () => {
  const rows: {
    name: string;
    input: { status: number; code?: string; retryAfterSeconds?: number };
    action: string;
    terminal: boolean;
    retryable: boolean;
    automaticRetry: boolean;
    retryOnce: boolean;
  }[] = [
    {
      name: "503 loading waits and retries exactly once",
      input: { status: 503, retryAfterSeconds: 5 },
      action: "wait_and_retry_once",
      terminal: false,
      retryable: true,
      automaticRetry: true,
      retryOnce: true,
    },
    {
      name: "409 endpoint_paused resumes, never retries",
      input: { status: 409, code: "endpoint_paused" },
      action: "resume_endpoint",
      terminal: false,
      retryable: false,
      automaticRetry: false,
      retryOnce: false,
    },
    {
      name: "409 endpoint_stopping waits for the stop",
      input: { status: 409, code: "endpoint_stopping" },
      action: "wait_for_stop",
      terminal: false,
      retryable: false,
      automaticRetry: false,
      retryOnce: false,
    },
    {
      name: "410 is terminal",
      input: { status: 410, code: "gone" },
      action: "terminal",
      terminal: true,
      retryable: false,
      automaticRetry: false,
      retryOnce: false,
    },
    {
      name: "400 ambiguous_model needs the full id",
      input: { status: 400, code: "ambiguous_model" },
      action: "use_full_model_id",
      terminal: false,
      retryable: false,
      automaticRetry: false,
      retryOnce: false,
    },
    {
      name: "404 model_not_found stops",
      input: { status: 404, code: "model_not_found" },
      action: "stop",
      terminal: true,
      retryable: false,
      automaticRetry: false,
      retryOnce: false,
    },
    {
      name: "413 too large is terminal",
      input: { status: 413 },
      action: "request_too_large",
      terminal: true,
      retryable: false,
      automaticRetry: false,
      retryOnce: false,
    },
    {
      name: "429 is rate limited and retryable",
      input: { status: 429, retryAfterSeconds: 12 },
      action: "rate_limited",
      terminal: false,
      retryable: true,
      automaticRetry: false,
      retryOnce: false,
    },
    {
      name: "502 is a retryable server error",
      input: { status: 502 },
      action: "server_error",
      terminal: false,
      retryable: true,
      automaticRetry: false,
      retryOnce: false,
    },
  ];
  for (const row of rows) {
    test(`row: ${row.name}`, () => {
      const decision = classifyDedicatedChatError(row.input);
      expect(decision.action).toBe(row.action);
      expect(decision.terminal).toBe(row.terminal);
      expect(decision.retryable).toBe(row.retryable);
      expect(decision.automaticRetry).toBe(row.automaticRetry);
      expect(decision.retryOnce).toBe(row.retryOnce);
    });
  }

  test("an unlisted 4xx stops and is terminal; an unlisted 5xx reports a server error", () => {
    const client = classifyDedicatedChatError({ status: 418 });
    expect(client.action).toBe("stop");
    expect(client.terminal).toBe(true);
    const server = classifyDedicatedChatError({ status: 507 });
    expect(server.action).toBe("server_error");
    expect(server.terminal).toBe(false);
  });

  test("the single retry is allowed once and only for the 503 loading row", () => {
    expect(
      shouldRetryDedicatedChatOnce({ status: 503, retryAfterSeconds: 5 }, 0),
    ).toBe(true);
    expect(
      shouldRetryDedicatedChatOnce({ status: 503, retryAfterSeconds: 5 }, 1),
    ).toBe(false);
    expect(shouldRetryDedicatedChatOnce({ status: 502 }, 0)).toBe(false);
  });
});

describe("resume, funding, release and publication predicates", () => {
  const hour = 3600_000;
  const now = new Date(1_000_000);

  function resumableJob(overrides: Record<string, unknown> = {}) {
    return {
      kind: "train",
      job_state: "failed",
      has_checkpoint: true,
      checkpoint_expires_at: new Date(now.getTime() + 4 * hour).toISOString(),
      dataset_expires_at: new Date(now.getTime() + 5 * hour).toISOString(),
      rental: { status: "stopped" },
      ...overrides,
    };
  }

  test("a terminal job with enough checkpoint and dataset time resumes", () => {
    expect(canResumeGpuJob(resumableJob() as never, now)).toEqual({
      allowed: true,
    });
  });

  test("every refusal names its reason", () => {
    const cases: {
      name: string;
      job: Record<string, unknown>;
      reason: RegExp;
    }[] = [
      {
        name: "a non-resumable kind",
        job: resumableJob({ kind: "inference" }),
        reason: /does not support resume/,
      },
      {
        name: "a job state that is not terminal",
        job: resumableJob({ job_state: "running" }),
        reason: /is not resumable/,
      },
      {
        name: "a rental that is not terminal",
        job: resumableJob({ rental: { status: "stopping" } }),
        reason: /is not terminal/,
      },
      {
        name: "no checkpoint",
        job: resumableJob({ has_checkpoint: false }),
        reason: /has_checkpoint is not true/,
      },
      {
        name: "a checkpoint under three hours",
        job: resumableJob({
          checkpoint_expires_at: new Date(now.getTime() + hour).toISOString(),
        }),
        reason: /three hours or less remaining/,
      },
      {
        name: "a dataset under three hours",
        job: resumableJob({
          dataset_expires_at: new Date(now.getTime() + hour).toISOString(),
        }),
        reason: /Dataset has three hours or less remaining/,
      },
      {
        name: "an unparsable checkpoint time",
        job: resumableJob({ checkpoint_expires_at: "soon" }),
        reason: /missing or invalid/,
      },
    ];
    for (const row of cases) {
      const verdict = canResumeGpuJob(row.job as never, now);
      expect(verdict.allowed).toBe(false);
      expect(verdict.reason).toMatch(row.reason);
    }
  });

  test("funding classifies available, zero and cutoff with distinct permissions", () => {
    expect(classifyGpuFunding(5_000)).toMatchObject({
      state: "available",
      canStartNewRental: true,
      requiresFreshQuoteAfterTopUp: false,
    });
    expect(classifyGpuFunding(0)).toMatchObject({
      state: "zero",
      canStartNewRental: false,
      requiresFreshQuoteAfterTopUp: false,
    });
    expect(
      classifyGpuFunding({ available_micros: -1, currency: "EUR" }),
    ).toMatchObject({
      state: "cutoff",
      canStartNewRental: false,
      requiresFreshQuoteAfterTopUp: true,
    });
    expect(() => classifyGpuFunding(1.5)).toThrow(/integer micro value/);
  });

  test("a rental is released only once it is terminal and billing has ended", () => {
    expect(
      isGpuRentalReleased({
        status: "stopped",
        billing_ended_at: "2026-12-26T00:00:00Z",
        billing_started_at: "2026-12-25T00:00:00Z",
      }),
    ).toMatchObject({ released: true, billed: true, status: "stopped" });
    expect(
      isGpuRentalReleased({
        status: "stopping",
        billing_ended_at: "2026-12-26T00:00:00Z",
      }),
    ).toMatchObject({
      released: false,
      reason: expect.stringMatching(/not terminal/),
    });
    expect(isGpuRentalReleased({ status: "stopped" })).toMatchObject({
      released: false,
      reason: expect.stringMatching(/billing_ended_at is missing/),
    });
    expect(
      isGpuRentalReleased({ status: "stopped", billing_ended_at: "nope" }),
    ).toMatchObject({
      released: false,
      reason: expect.stringMatching(/not a valid timestamp/),
    });
  });

  test("publication preconditions refuse every unsafe combination", () => {
    const base = {
      job: { job_state: "done", artifact_bytes: 10 },
      privateRepo: "owner/name",
      confirm: true,
      wait: false,
      waitSupported: true,
      hasHfToken: true,
    };
    expect(validatePublishPreconditions(base as never)).toMatchObject({
      privateRepo: "owner/name",
      wait: false,
    });
    const refusals: {
      name: string;
      input: Record<string, unknown>;
      reason: RegExp;
    }[] = [
      {
        name: "a job that is not done",
        input: { ...base, job: { job_state: "running", artifact_bytes: 10 } },
        reason: /requires job_state=done/,
      },
      {
        name: "no artifact",
        input: { ...base, job: { job_state: "done", artifact_bytes: 0 } },
        reason: /positive artifact_bytes/,
      },
      {
        name: "a malformed repo",
        input: { ...base, privateRepo: "not-a-repo" },
        reason: /single OWNER\/NAME/,
      },
      {
        name: "no explicit confirm",
        input: { ...base, confirm: false },
        reason: /explicit confirm=true/,
      },
      {
        name: "no HF token",
        input: { ...base, hasHfToken: false },
        reason: /HF_TOKEN/,
      },
      {
        name: "wait without support",
        input: { ...base, wait: true, waitSupported: false },
        reason: /does not list --wait/,
      },
    ];
    for (const row of refusals) {
      expect(() => validatePublishPreconditions(row.input as never)).toThrow(
        row.reason,
      );
    }
  });
});

describe("the artifact byte inspector", () => {
  /** Build one ustar header block: name, type flag, size, padded data. */
  function entry(name: string, typeFlag: string, data: Uint8Array): Uint8Array {
    const header = new Uint8Array(512);
    header.set(new TextEncoder().encode(name), 0);
    header[156] = typeFlag.charCodeAt(0);
    const size = data.length.toString(8).padStart(11, "0");
    header.set(new TextEncoder().encode(size), 124);
    const padded = Math.ceil(data.length / 512) * 512;
    const out = new Uint8Array(512 + padded);
    out.set(header, 0);
    out.set(data, 512);
    return out;
  }

  function archive(entries: Uint8Array[]): Uint8Array {
    const total = entries.reduce((sum, e) => sum + e.length, 0) + 1024;
    const out = new Uint8Array(total);
    let offset = 0;
    for (const e of entries) {
      out.set(e, offset);
      offset += e.length;
    }
    return out;
  }

  test("a tar with a report.json exposes the report and every entry", () => {
    const bytes = archive([
      entry("report.json", "0", new TextEncoder().encode('{"ok":true}')),
      entry("logs/run.log", "0", new TextEncoder().encode("hello")),
      entry("logs", "5", new Uint8Array()),
    ]);
    const inspection = inspectGpuArtifactBytes(bytes);
    expect(inspection.entries.map((e) => e.name)).toEqual([
      "report.json",
      "logs/run.log",
      "logs",
    ]);
    expect(inspection.entries[2]!.type).toBe("directory");
    expect(inspection.report?.json).toEqual({ ok: true });
    expect(inspection.report?.truncated).toBe(false);
  });

  test("an empty byte range inspects to no entries", () => {
    expect(inspectGpuArtifactBytes(new Uint8Array()).entries).toEqual([]);
  });

  test("a path-traversal entry, an absolute path and an unsupported type are refused", () => {
    expect(() =>
      inspectGpuArtifactBytes(
        archive([entry("../evil", "0", new Uint8Array())]),
      ),
    ).toThrow(/path traversal/);
    expect(() =>
      inspectGpuArtifactBytes(
        archive([entry("/etc/passwd", "0", new Uint8Array())]),
      ),
    ).toThrow(/absolute or unsupported path/);
    expect(() =>
      inspectGpuArtifactBytes(archive([entry("link", "1", new Uint8Array())])),
    ).toThrow(/unsupported type flag/);
  });

  test("an oversized entry is refused by the inspection cap", () => {
    expect(() =>
      inspectGpuArtifactBytes(
        archive([entry("big.bin", "0", new Uint8Array(8))]),
        { maxFileBytes: 4 },
      ),
    ).toThrow(/exceeds the 4-byte inspection cap/);
    expect(() =>
      inspectGpuArtifactBytes(archive([entry("a", "0", new Uint8Array())]), {
        maxEntries: 0,
      }),
    ).toThrow(/exceeds the 0-entry inspection cap/);
  });
});
