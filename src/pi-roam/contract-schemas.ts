/**
 * The data schemas a pi-roam provider kind declares (AC2): the connection
 * patch a Manage form sends, and the usage snapshot the kind keeps per thing
 * — both in the pi-roam `obj/str/oneOf` grammar, both parametric in the
 * provider identity.
 *
 * Nothing here names a provider: the fields are the machinery's, the values
 * the provider supplies. The module imports the pi-roam grammar lazily through
 * its builder functions so importing this file in a host-free tree resolves
 * nothing at module evaluation (`./pi-roam` stays server-safe).
 */

/** The API the thing's models ride: the completions route and its twin. */
export type RoamProviderApi = "openai-completions" | "openai-responses";

/** The usage snapshot's status word: `ok` after a read, the others say why not. */
export type UsageSnapshotStatus = "ok" | "noKey" | "failed";

/** One usage total row (the window's totals, and its per-model rows). */
export interface UsageTotals {
  promptTokens: number;
  cachedTokens: number;
  completionTokens: number;
  apiRequests: number;
  credits: number;
}

/** The billing period as the snapshot keeps it. */
export interface UsageCredits {
  allowance: number;
  used: number;
  remaining: number;
  packCredits: number;
  frozen: boolean;
  periodStart?: string;
  periodEnd?: string;
  modelLimits?: UsageModelLimit[];
}

/** One per-model limit of the period. */
export interface UsageModelLimit {
  model: string;
  usedCredits: number;
  limitCredits: number;
  limitReached: boolean;
}

/** One per-day row of the window. */
export interface UsageDay {
  date: string;
  credits: number;
  promptTokens: number;
  cachedTokens: number;
  completionTokens: number;
  apiRequests: number;
}

/** The usage snapshot the kind keeps per thing, as the widget reads it. */
export interface UsageSnapshot {
  status: UsageSnapshotStatus;
  at: number;
  days: number;
  totals?: UsageTotals;
  credits?: UsageCredits;
  byModel?: (UsageTotals & { model: string })[];
  byDay?: UsageDay[];
}

/** A partial connection change: each field given is set, `null` clears it, one left out stays. */
export interface ConnectionPatch {
  baseUrl?: string | null;
  api?: RoamProviderApi | null;
  headers?: Record<string, string | null> | null;
  authHeader?: boolean | null;
}

/** The pi-roam schema grammar, as the schema builders read it. */
type Grammar = {
  obj(fields: Record<string, unknown>): unknown;
  str(options?: Record<string, unknown>): unknown;
  oneOf(...values: readonly string[]): unknown;
  int(options?: Record<string, unknown>): unknown;
  num(): unknown;
  bool(): unknown;
  arr(item: unknown): unknown;
  opt(schema: unknown): unknown;
  nul(): unknown;
  union(schemas: readonly unknown[]): unknown;
  map(value: unknown): unknown;
  epochMs: unknown;
};

/**
 * Resolve the pi-roam grammar. The import stays inside the call, so this
 * module resolves no host specifier at evaluation: a host-free tree (a server
 * worker, a jiti probe without a mounted pi host) can import the blueprint and
 * only a caller that builds a schema pays for the grammar.
 */
async function grammar(): Promise<Grammar> {
  const v1 = (await import("@earendil-works/pi-roam/v1")) as unknown as {
    obj: Grammar["obj"];
    str: Grammar["str"];
    oneOf: Grammar["oneOf"];
    int: Grammar["int"];
    num: Grammar["num"];
    bool: Grammar["bool"];
    arr: Grammar["arr"];
    opt: Grammar["opt"];
    nul: Grammar["nul"];
    union: Grammar["union"];
    map: Grammar["map"];
    EpochMs: unknown;
  };
  return {
    obj: v1.obj,
    str: v1.str,
    oneOf: v1.oneOf,
    int: v1.int,
    num: v1.num,
    bool: v1.bool,
    arr: v1.arr,
    opt: v1.opt,
    nul: v1.nul,
    union: v1.union,
    map: v1.map,
    epochMs: v1.EpochMs,
  };
}

/** One request header's value, or none (`null` clears it). */
function headerValue(g: Grammar): unknown {
  return g.union([g.str({ max: 2000 }), g.nul()]);
}

/**
 * The connection patch schema: the fields a Manage form may send, each one
 * optional (an absent field stays, a `null` clears it). Built in the pi-roam
 * grammar so the kind's `setConnection` method declares it directly.
 */
export async function connectionPatch(): Promise<unknown> {
  const g = await grammar();
  return g.obj({
    baseUrl: g.opt(g.union([g.str({ min: 1, max: 2000 }), g.nul()])),
    api: g.opt(
      g.union([g.oneOf("openai-completions", "openai-responses"), g.nul()]),
    ),
    headers: g.opt(g.union([g.map(headerValue(g)), g.nul()])),
    authHeader: g.opt(g.union([g.bool(), g.nul()])),
  });
}

/** The usage totals row schema, shared by the window totals and the per-model rows. */
function totalsFields(g: Grammar): Record<string, unknown> {
  return {
    promptTokens: g.int(),
    cachedTokens: g.int(),
    completionTokens: g.int(),
    apiRequests: g.int(),
    credits: g.num(),
  };
}

/**
 * The usage snapshot schema: what the kind keeps per thing and the widget
 * reads. `status`, `at` and `days` are always there; the rest arrive with an
 * `ok` read.
 */
export async function usageSnapshotSchema(): Promise<unknown> {
  const g = await grammar();
  return g.obj({
    status: g.oneOf("ok", "noKey", "failed"),
    at: g.epochMs,
    days: g.int({ min: 1, max: 90 }),
    totals: g.opt(g.obj(totalsFields(g))),
    credits: g.opt(
      g.obj({
        allowance: g.num(),
        used: g.num(),
        remaining: g.num(),
        packCredits: g.num(),
        frozen: g.bool(),
        periodStart: g.opt(g.str()),
        periodEnd: g.opt(g.str()),
        modelLimits: g.opt(
          g.arr(
            g.obj({
              model: g.str(),
              usedCredits: g.num(),
              limitCredits: g.num(),
              limitReached: g.bool(),
            }),
          ),
        ),
      }),
    ),
    byModel: g.opt(g.arr(g.obj({ model: g.str(), ...totalsFields(g) }))),
    byDay: g.opt(
      g.arr(
        g.obj({
          date: g.str(),
          credits: g.num(),
          promptTokens: g.int(),
          cachedTokens: g.int(),
          completionTokens: g.int(),
          apiRequests: g.int(),
        }),
      ),
    ),
  });
}
