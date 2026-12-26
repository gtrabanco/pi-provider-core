/**
 * Usage as a service (AC6): the `GET /v1/usage` read and the snapshot a
 * pi-roam provider kind keeps per thing, provider-parametric.
 *
 * The machinery is everything except the provider's data: the endpoint path,
 * the abort timeout, the window rule and the quota table all arrive injected,
 * so a second provider reuses this module without inheriting a table that was
 * never its own, and `src/core/usage.ts` names no provider.
 *
 * Consumption crosses the wire as the endpoint's snake_case `UsageReport`;
 * the snapshot the kind keeps (`UsageSnapshot`, from the contract blueprint)
 * is the camelCase shape the widget reads.
 */

import type {
  UsageCredits,
  UsageSnapshot,
  UsageTotals as SnapshotTotals,
} from "./contract-schemas.ts";

/** The usage endpoint path this provider serves by default. */
export const USAGE_PATH = "/usage";

/** The read's abort: the cold usage aggregation runs ~10 s, well past a plain request. */
export const USAGE_TIMEOUT_MS = 10_000;

/** The endpoint rejects windows wider than 90 inclusive days with 400. */
export const MAX_USAGE_WINDOW_DAYS = 90;

/** The snapshot's window length when the caller names none. */
export const DEFAULT_USAGE_DAYS = 30;

/** The per-model breakdown's cap: the heaviest rows, the rest folded by the reader. */
export const BY_MODEL_MAX = 24;

/** One row of the provider's documented quota table. */
export interface QuotaRow {
  /** Model id as used in API calls. */
  readonly model: string;
  /** Human-readable name. */
  readonly label: string;
  /** Monthly token cap (0 = uncapped). */
  readonly monthlyCap: number;
  /** Rolling window cap in tokens (0 = none). */
  readonly rollingWindowCap?: number;
  /** Rolling window duration in hours. */
  readonly rollingWindowHours?: number;
}

/** A model's usage in the window (one `/usage` row's `totals.by_model` entry). */
export interface ReportModelTotals {
  model: string;
  prompt_tokens: number;
  /** Cached input tokens (part of `prompt_tokens`, not added to `total_tokens`). */
  cached_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  api_requests: number;
  /** Credits billed on this model in the window, one decimal. */
  credits: number;
}

/** The window's usage. */
export interface ReportTotals {
  prompt_tokens: number;
  cached_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  api_requests: number;
  credits: number;
  by_model: ReportModelTotals[];
}

/** Lifetime usage, always present. */
export interface UsageAllTime {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  api_requests: number;
  /** When the all-time summary was last computed, ISO 8601 UTC. */
  cached_at: string | null;
}

/** The billing period's credits (`null`: not billed in credits). */
export interface UsageCreditsReport {
  period_start: string;
  period_end: string;
  allowance: number;
  used: number;
  remaining: number;
  pack_credits: number;
  pack_expires_at: string | null;
  /** `true` while the subscription is not active (e.g. a failed payment). */
  frozen: boolean;
}

/** What `GET /v1/usage` answers. */
export interface UsageReport {
  object: "usage.report";
  start_date: string;
  end_date: string;
  /** Daily (date, model) rows — paginated; unused here (totals cover the window). */
  data: unknown[];
  totals: ReportTotals;
  all_time: UsageAllTime;
  has_more: boolean;
  next_cursor: string | null;
  credits: UsageCreditsReport | null;
}

/** What went wrong on a usage read. */
export interface UsageFetchError {
  /** HTTP status when the endpoint answered with an error. */
  status?: number;
  /** `Retry-After` seconds, present on 429. */
  retryAfterSeconds?: number;
  /** Endpoint or transport detail (error message / provider message). */
  detail?: string;
}

export type FetchUsageResult =
  { ok: true; report: UsageReport } | { ok: false; error: UsageFetchError };

/** The window a read asks: inclusive UTC days (`start`/`end`, `YYYY-MM-DD`). */
export interface UsageWindow {
  start: string;
  end: string;
  days: number;
}

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * The window ending today (UTC): `days` inclusive days, clamped to the 1..90
 * the endpoint serves, so a caller never asks wide enough to be rejected.
 */
export function usageWindow(days: number, now = new Date()): UsageWindow {
  const span = Math.min(Math.max(Math.trunc(days), 1), MAX_USAGE_WINDOW_DAYS);
  const end = isoDate(now);
  const start = isoDate(new Date(now.getTime() - (span - 1) * 86_400_000));
  return { start, end, days: span };
}

/** The read's options: the key, the window and the endpoint it asks. */
export interface FetchUsageOptions {
  apiKey: string;
  window: UsageWindow;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  /** Resolved base URL for the endpoint (defaults to the shared validated one). */
  baseUrl?: string;
  /** The endpoint path (defaults to `USAGE_PATH`). */
  path?: string;
  /** The attribution headers, when the provider declares them; omitted for none. */
  attribution?: Record<string, string>;
}

/**
 * `GET <baseUrl><path>?start_date&end_date&limit=1` with Bearer auth. `limit=1`
 * keeps the payload small: `totals` always spans the whole window, so the
 * daily rows are never needed. Never throws — failures come back as
 * `{ ok: false, error }`.
 */
export async function fetchUsageReport(
  options: FetchUsageOptions,
): Promise<FetchUsageResult> {
  const {
    apiKey,
    window,
    fetchImpl = fetch,
    timeoutMs = USAGE_TIMEOUT_MS,
    path = USAGE_PATH,
  } = options;
  const base = options.baseUrl ?? "";
  const url = `${base}${path}?start_date=${window.start}&end_date=${window.end}&limit=1`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
        ...(options.attribution ? options.attribution : {}),
      },
      cache: "no-store",
      signal: controller.signal,
    });
    if (!response.ok) {
      const retryAfter = Number(response.headers.get("retry-after"));
      let detail: string | undefined;
      try {
        const body = (await response.json()) as {
          error?: { message?: string };
        };
        detail = body?.error?.message;
      } catch {
        // Not a JSON body (proxy/CDN page): the status alone is enough.
      }
      return {
        ok: false,
        error: {
          status: response.status,
          ...(Number.isFinite(retryAfter) && retryAfter > 0
            ? { retryAfterSeconds: retryAfter }
            : {}),
          ...(detail ? { detail } : {}),
        },
      };
    }
    const report = (await response.json()) as UsageReport;
    if (!report || typeof report !== "object" || !report.totals) {
      return {
        ok: false,
        error: { detail: "unexpected payload from /v1/usage (no totals)" },
      };
    }
    return { ok: true, report };
  } catch (error) {
    return {
      ok: false,
      error: { detail: error instanceof Error ? error.message : String(error) },
    };
  } finally {
    clearTimeout(timeout);
  }
}

/** The window's totals as the snapshot keeps them. */
function totalsOf(totals: ReportTotals): SnapshotTotals {
  return {
    promptTokens: numberOrZero(totals.prompt_tokens),
    cachedTokens: numberOrZero(totals.cached_tokens),
    completionTokens: numberOrZero(totals.completion_tokens),
    apiRequests: numberOrZero(totals.api_requests),
    credits: numberOrZero(totals.credits),
  };
}

/** One `/usage` row's per-model totals, as the snapshot keeps it. */
function modelOf(row: ReportModelTotals): SnapshotTotals & { model: string } {
  return {
    model: row.model,
    promptTokens: numberOrZero(row.prompt_tokens),
    cachedTokens: numberOrZero(row.cached_tokens),
    completionTokens: numberOrZero(row.completion_tokens),
    apiRequests: numberOrZero(row.api_requests),
    credits: numberOrZero(row.credits),
  };
}

/** The billing period as the snapshot keeps it; omitted when the account is not billed in credits. */
function creditsOf(
  credits: UsageCreditsReport | null,
): UsageCredits | undefined {
  if (!credits) return undefined;
  return {
    allowance: numberOrZero(credits.allowance),
    used: numberOrZero(credits.used),
    remaining: numberOrZero(credits.remaining),
    packCredits: numberOrZero(credits.pack_credits),
    frozen: Boolean(credits.frozen),
    periodStart: credits.period_start,
    periodEnd: credits.period_end,
  };
}

function numberOrZero(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/**
 * The report's answer as the snapshot the kind keeps: totals, the credits
 * section (absent when the account is not billed in credits), and the heaviest
 * per-model rows first, capped at `BY_MODEL_MAX`.
 */
export function usageSnapshotOf(
  report: UsageReport,
  days: number,
  at: number,
): UsageSnapshot {
  const totals = report.totals;
  const credits = creditsOf(report.credits);
  const byModel = [...(totals.by_model ?? [])]
    .sort(
      (a, b) =>
        numberOrZero(b.credits) - numberOrZero(a.credits) ||
        numberOrZero(b.total_tokens) - numberOrZero(a.total_tokens),
    )
    .slice(0, BY_MODEL_MAX);
  return {
    status: "ok",
    at,
    days,
    totals: totalsOf(totals),
    ...(credits === undefined ? {} : { credits }),
    ...(byModel.length > 0 ? { byModel: byModel.map(modelOf) } : {}),
  };
}

/** The snapshot of a read that did not land: no key, or the endpoint refused. */
export function usageSnapshotFailure(
  status: "noKey" | "failed",
  days: number,
  at: number,
): UsageSnapshot {
  return { status, at, days };
}

/**
 * The quota table rows a provider declared, in the order it declared them:
 * the static table the command shows before any endpoint is read.
 */
export function quotaRows(
  table: readonly QuotaRow[],
): readonly Required<QuotaRow>[] {
  return table.map((row) => ({
    model: row.model,
    label: row.label,
    monthlyCap: row.monthlyCap,
    rollingWindowCap: row.rollingWindowCap ?? 0,
    rollingWindowHours: row.rollingWindowHours ?? 0,
  }));
}
