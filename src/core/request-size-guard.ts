/**
 * Request-size guard — the deterministic-503 fix (issue #79, owner-diagnosed
 * 2026-12-10).
 *
 * Root cause (measured against the live gateway with a repro script): the
 * gateway answers oversized `/chat/completions` payloads with a deterministic
 * HTTP 503
 * ("503 · Service unavailable | Valendra" HTML page) — 5.25 MB → 503 in ~5 s,
 * 1.5–4.5 MB → 200. pi-ai's `retryProviderRequest` retries every 5xx, and the
 * owner's settings amplify that (agent 200 × provider 50 × 5 s base delay), so
 * one too-big paste wedges the session on `isStreaming: true` for hours. The
 * sidecar corroborates it: real attempts with `payload_bytes` 6,080,189, two
 * 503s, no third attempt and no terminal record — the retry chain was still
 * spinning.
 *
 * The guard measures the fully serialized request payload — AFTER the strict
 * sanitizer and the platform-feature extensions, i.e. the exact bytes that
 * would hit the wire — and throws `RequestSizeLimitError` before the OpenAI
 * client is even constructed. The throw happens inside pi-ai's openai-
 * completions `try` block (`options?.onPayload?.(params, model)` runs before
 * `retryProviderRequest`), so the error becomes a terminal `error` event with
 * ZERO fetch calls and ZERO retries: the SDK is built with `maxRetries: 0` and
 * the error never enters the retry helper.
 *
 * The message wording is load-bearing: it must NOT match pi-ai's
 * `RETRYABLE_PROVIDER_ERROR_PATTERN` (no status codes, no "timed out", no
 * "unavailable", no "rate limit"…), nor the `retry delay` phrasing of
 * `validateServerRetryDelayMs`, nor any `isContextOverflow` pattern (pi would
 * enter compaction-retry instead of stopping). The verified-safe phrasing
 * names the actual failure — request bytes — and the actual remedy — compact
 * or truncate. Byte counts are contiguous digit runs (never a bare 5xx code)
 * and the spill path sanitizes every digit run of the session label, so no
 * filename segment can ever read as a retryable status.
 *
 * Spillover: when the oversize is dominated by ONE user text message, that
 * text is written verbatim to `<workspace>/.<id>/spill/<label>-<hash>.log`
 * (tmp fallback) BEFORE the throw, and the error carries both the path and the
 * pointer text that would replace the message — so the content is never lost
 * and can be consumed with ranged reads (`rg`, offset-limited `Read`). The
 * file name hashes the text (sha-256, 10 hex chars): a repeat turn spilling
 * the same message reuses the file instead of growing the disk. Spilling is
 * best-effort — a failed spill only drops the path from the error, which
 * still fails fast.
 *
 * The guard also prunes already-read tool-result media before throwing (the
 * measured wedge, sessions 01a2a8d1/01a2a8b0/01a2a920, 2026-12-24): the
 * pruning must cover the REAL wire shape, not only the transcript shape —
 * pi-ai's openai-completions serializer gives `tool` messages a plain string
 * content and mounts the image bytes on a SYNTHESIZED `user` message
 * ("Attached image(s) from tool result:" + `image_url` parts) right after the
 * tool result, so both shapes are pruned and a user attachment is never
 * touched. The progressive oldest-first user-media fallback is opt-in
 * (`<envPrefix>_PRUNE_USER_MEDIA=1`); the per-provider catalog
 * `inputLimits.images.resize` limits that stop the pile-up at the source live
 * in each provider's catalog.
 */

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  readSharedMeasurement,
  requestPayloadBytes,
  storeSharedMeasurement,
} from "./payload-bytes.ts";
import { isObject } from "./value-utils.ts";
import { activeProfile, resolveEnv, resolveEnvFlag } from "./profile.ts";
import type { ProviderStreams } from "@earendil-works/pi-ai";

/** Default request-size threshold: 4.5 MB, safely under the measured ~5 MB gateway limit. */
export const DEFAULT_MAX_REQUEST_BYTES = 4_500_000;

/** The env family suffix of the size threshold, per profile. */
export const MAX_REQUEST_BYTES_SUFFIX = "MAX_REQUEST_BYTES";

/** The error type recorded in evidence sidecars and error rows. */
export const REQUEST_SIZE_LIMIT_ERROR_TYPE = "request_size_limit";

/** The marker every size-limit error message carries (the sidecar recognizer). */
function requestSizeLimitMarker(): string {
  return `exceeds ${activeProfile().name} gateway limit`;
}

/**
 * The frozen pre-profile-rename marker: sidecars and transcripts written
 * before the profile families existed keep classifying, on any profile.
 *
 * The historical provider name is not written into the core (the vendor-mark
 * sweep forbids it); the recognizer matches the phrase's SHAPE instead —
 * `exceeds <one-word name> gateway limit` — which covers the pre-rename
 * marker and every profile name alike, without a literal.
 */
const SIZE_LIMIT_MARKER_SHAPE = /exceeds [A-Za-z0-9_-]{1,64} gateway limit/;

/** True when a message carries a historical (pre-profile-rename) marker. */
function hasLegacySizeLimitMarker(message: string): boolean {
  return SIZE_LIMIT_MARKER_SHAPE.test(message);
}

/** The marker text for the active profile. */
export function requestSizeLimitMarkerText(): string {
  return requestSizeLimitMarker();
}

/**
 * The terminal, non-retryable error message. The phrasing is verified against
 * pi-ai 1.9.0's retry and overflow pattern lists (see the test suite): a
 * status-number prefix would be fatal — the retryable pattern matches bare
 * 5xx codes and pi-ai's `formatProviderError` prepends statuses — so the
 * message speaks of bytes, never of statuses.
 */
export function requestSizeLimitErrorMessage(
  payloadBytes: number,
  limitBytes: number,
  spill?: SpillResult | null,
): string {
  const marker = requestSizeLimitMarker();
  const base =
    `request ${marker} (${payloadBytes} bytes > ${limitBytes}). ` +
    "Compact or truncate the request; blind retries always fail at this size.";
  if (!spill) return base;
  return (
    `request ${marker} (${payloadBytes} bytes > ${limitBytes}). ` +
    `The largest user message (${spill.bytes} bytes) was preserved at ${spill.path} — ` +
    "read it in ranges when its content matters. " +
    "Compact or truncate the request; blind retries always fail at this size."
  );
}

/** True when a terminal error message is this package's size-limit signal. */
export function isRequestSizeLimitMessage(
  message: string | undefined | null,
): boolean {
  return (
    typeof message === "string" &&
    (message.includes(requestSizeLimitMarker()) ||
      hasLegacySizeLimitMarker(message))
  );
}

/** Thrown before any network I/O; terminal by wording (see the module header). */
export class RequestSizeLimitError extends Error {
  readonly payloadBytes: number;
  readonly limitBytes: number;
  /** The sidecar `error_type` this error maps to. */
  readonly errorType = REQUEST_SIZE_LIMIT_ERROR_TYPE;
  /** Spill path when the largest user message was preserved, null otherwise. */
  readonly spillPath: string | null;
  /** The pointer text that replaces the spilled message in a recovered request. */
  readonly pointerMessage: string | null;

  constructor(
    payloadBytes: number,
    limitBytes: number,
    spill?: SpillResult | null,
  ) {
    super(requestSizeLimitErrorMessage(payloadBytes, limitBytes, spill));
    this.name = "RequestSizeLimitError";
    this.payloadBytes = payloadBytes;
    this.limitBytes = limitBytes;
    this.spillPath = spill?.path ?? null;
    this.pointerMessage = spill?.pointerMessage ?? null;
  }
}

/** Resolution order: explicit option → env (when finite and ≥ 0) → default. */
export function resolveMaxRequestBytes(
  options: { maxBytes?: number } = {},
): number {
  if (options.maxBytes !== undefined) return options.maxBytes;
  const raw = resolveEnv(MAX_REQUEST_BYTES_SUFFIX);
  if (raw !== undefined && raw !== "") {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 0) return parsed;
  }
  return DEFAULT_MAX_REQUEST_BYTES;
}

/**
 * The utf8 byte length of the serialized payload, or null when unserializable.
 * Delegates to the shared `payload-bytes` module; the size guard STORES its
 * measurement so the #49 tap on the same request never re-serializes.
 */
function measurePayloadBytes(payload: unknown): number | null {
  return requestPayloadBytes(payload);
}

/**
 * Where spill files live by default: `<workspace>/.<id>/spill/` (the owner's
 * prescribed location, per profile; process.cwd() is pi's workspace for
 * extensions). A dir that cannot be created falls back to the OS temp dir at
 * spill time.
 */
export function defaultSpillDir(): string {
  return join(process.cwd(), `.${activeProfile().id.toLowerCase()}`, "spill");
}

export interface SpillResult {
  /** Absolute file path, null when the spill could not be written. */
  path: string | null;
  /** Byte size of the preserved text. */
  bytes: number;
  /** The pointer text that replaces the message (names the path when spilled). */
  pointerMessage: string;
}

/**
 * Session-id label for a spill file name. Every digit run of 3+ digits is
 * collapsed to "n": a label segment like "-503-" would otherwise surface in
 * the error message and match pi-ai's bare-5xx retryable pattern. Timestamps
 * and hashes stay untouched (contiguous runs can never read as a status).
 */
function spillLabel(sessionId: string | undefined): string {
  const raw =
    sessionId && sessionId.trim().length > 0 ? sessionId.trim() : "session";
  const sanitized = raw
    .slice(0, 80)
    .replace(/[^\w.-]/g, "_")
    .replace(/[0-9]{3,}/g, "n");
  return sanitized.length > 0 ? sanitized : "session";
}

/**
 * Oversize spill for one user message (issue #79): write the text verbatim and
 * return the pointer that replaces it in a recovered request. Never throws —
 * a failed spill downgrades to a pointer without a path, and the turn still
 * fails fast with the size error. The file name hashes the text, so a repeat
 * spill of the same content reuses the existing file (flag "wx" + EEXIST
 * reuse) instead of rewriting megabytes every turn.
 */
export function spillOversizeUserMessage(
  text: string,
  sessionId: string | undefined,
  dir: string = defaultSpillDir(),
): SpillResult {
  const bytes = Buffer.byteLength(text, "utf8");
  const hash = createHash("sha256").update(text).digest("hex").slice(0, 10);
  let path: string | null = null;
  try {
    mkdirSync(dir, { recursive: true });
    path = join(dir, `${spillLabel(sessionId)}-${hash}.log`);
    try {
      writeFileSync(path, text, { encoding: "utf8", flag: "wx" });
    } catch {
      // EEXIST with the same content hash is a reuse, not a failure; anything
      // else (or a missing file after the throw) downgrades to no path.
      if (!existsSync(path)) path = null;
    }
  } catch {
    path = null;
  }
  const pointerMessage =
    path === null
      ? `[oversized message removed: ${bytes} bytes; the text could not be spilled to disk. ` +
        `Compact or truncate the request; the ${activeProfile().name} gateway limit is fixed.]`
      : `[oversized message truncated from the request: ${bytes} bytes; the full text was preserved at ${path}. ` +
        "Read it in ranges (rg / offset-limited reads) when the content matters; " +
        `this request must stay under the ${activeProfile().name} gateway limit.]`;
  return { path, bytes, pointerMessage };
}

/**
 * The text marker left in place of every pruned tool-result image (see
 * `pruneToolResultMedia`). Byte-light (no digit run that could read as a 5xx
 * status) and self-explanatory to the model reading the trimmed history.
 */
export const WITHOUT_MEDIA_LIMIT_MARKER =
  "[image removed from this tool result: the media was already delivered in the turn that read it and the request size limit requires pruning old media from history]";

/** The marker replacing a user-attached image pruned by the opt-in fallback. */
export const WITHOUT_USER_MEDIA_LIMIT_MARKER =
  "[image removed from this earlier user message: the request size limit required pruning the oldest media; the newest user media is kept]";

/**
 * The lead text pi-ai's serializer puts on the SYNTHESIZED `user` message that
 * carries a tool result's image bytes (the real wire shape).
 */
const TOOL_RESULT_MEDIA_LEAD = "Attached image(s) from tool result:";

function isImagePart(part: unknown): boolean {
  return (
    isObject(part) &&
    ((part as { type?: unknown }).type === "image" ||
      (part as { type?: unknown }).type === "image_url")
  );
}

/**
 * Data URLs of user-attached images, which must never be pruned: a user
 * attachment can land in the same wire shape as synthesized tool media, so the
 * ambiguous caption is protected by matching URL.
 *
 * The context evidence arrives in BOTH shapes — the transcript carries media
 * as `{ type: "image", data, mimeType }` parts while a payload already
 * serialized by pi-ai carries them as `image_url` data-URL parts — so the
 * protected set collects both: transcript `image` data AND `image_url` urls,
 * the exact shape the wire prune compares (D8).
 */
function userAttachments(context: unknown): Set<string> {
  const urls = new Set<string>();
  if (!isObject(context) || !Array.isArray(context.messages)) return urls;
  for (const msg of context.messages) {
    if (!isObject(msg) || msg.role !== "user" || !Array.isArray(msg.content))
      continue;
    const first = msg.content.find(
      (p: unknown) => isObject(p) && !(p.type === "text" && p.text === ""),
    );
    if (
      !isObject(first) ||
      first.type !== "text" ||
      first.text !== TOOL_RESULT_MEDIA_LEAD
    )
      continue;
    for (const part of msg.content) {
      if (!isObject(part)) continue;
      if (
        part.type === "image" &&
        typeof part.data === "string" &&
        typeof part.mimeType === "string"
      ) {
        // Transcript shape: canonicalize to the data URL form the wire uses.
        urls.add(`data:${part.mimeType};base64,${part.data}`);
      } else if (
        part.type === "image_url" &&
        isObject(part.image_url) &&
        typeof part.image_url.url === "string"
      ) {
        // Wire shape: the exact value the wire prune compares (D8).
        urls.add(part.image_url.url);
      }
    }
  }
  return urls;
}

/**
 * Replace every image part of an already-read tool result with the pruning
 * marker, covering BOTH shapes: the transcript shape (`tool` message with an
 * array content) and the real wire shape (a synthesized `user` message right
 * after a `tool` message). A user attachment is never pruned. Returns the
 * original reference untouched when nothing was pruned.
 */
export function pruneToolResultMedia(
  payload: unknown,
  context?: unknown,
): unknown {
  if (!isObject(payload) || !Array.isArray(payload.messages)) return payload;
  const protectedUrls = userAttachments(context);
  let changed = false;
  const messages = payload.messages.map((message: unknown, index: number) => {
    if (!isObject(message)) return message;
    const role = (message as { role?: unknown }).role;
    const content = (message as { content?: unknown }).content;
    if (role === "tool" && Array.isArray(content)) {
      const parts = content.map((part: unknown) => {
        if (isImagePart(part)) {
          changed = true;
          return { type: "text", text: WITHOUT_MEDIA_LIMIT_MARKER };
        }
        return part as Record<string, unknown>;
      });
      return { ...(message as Record<string, unknown>), content: parts };
    }
    if (role === "user" && Array.isArray(content) && index > 0) {
      const previous = (payload.messages as unknown[])[index - 1];
      if (
        !isObject(previous) ||
        (previous as { role?: unknown }).role !== "tool"
      )
        return message;
      const lead = content[0];
      if (!isObject(lead) || (lead as { type?: unknown }).type !== "text")
        return message;
      if ((lead as { text?: unknown }).text !== TOOL_RESULT_MEDIA_LEAD)
        return message;
      if (!content.some(isImagePart)) return message;
      if (
        protectedUrls.size &&
        content.some(
          (p: unknown) =>
            isObject(p) &&
            isObject(p.image_url) &&
            typeof p.image_url.url === "string" &&
            protectedUrls.has(p.image_url.url),
        )
      )
        return message;
      changed = true;
      const parts = content.map((part: unknown) =>
        isImagePart(part)
          ? { type: "text", text: WITHOUT_MEDIA_LIMIT_MARKER }
          : (part as Record<string, unknown>),
      );
      return { ...(message as Record<string, unknown>), content: parts };
    }
    return message;
  });
  return changed
    ? { ...(payload as Record<string, unknown>), messages }
    : payload;
}

/**
 * The opt-in progressive remedy: replace the OLDEST `image`/`image_url` parts
 * of remaining `user` messages with a marker until the payload fits, keeping
 * the newest user media. Pure: never mutates the input and returns the
 * original reference when nothing was pruned or it already fits.
 *
 * Measured once: the pruned bytes of each replaced image are subtracted from
 * the running total (a part's serialized length is the exact delta of
 * swapping it for the marker), so the pass never re-serializes the payload
 * per pruned message. The result is seeded into the shared measurement cache
 * so a sibling layer reading the SAME object never re-serializes it either.
 */
export function pruneOldestUserMedia(
  payload: unknown,
  limitBytes: number,
): unknown {
  if (!isObject(payload) || !Array.isArray(payload.messages)) return payload;
  const measured = measurePayloadBytes(payload);
  if (measured === null || measured <= limitBytes) return payload;
  let working = payload;
  let workingBytes = measured;
  const allMessages = (working as { messages: unknown[] })
    .messages as unknown[];
  const userMessageIndexes: number[] = [];
  for (let i = 0; i < allMessages.length; i++) {
    const message = allMessages[i];
    if (!isObject(message) || (message as { role?: unknown }).role !== "user")
      continue;
    if (!Array.isArray((message as { content?: unknown }).content)) continue;
    if (
      ((message as { content: unknown[] }).content as unknown[]).some(
        isImagePart,
      )
    )
      userMessageIndexes.push(i);
  }
  for (const index of userMessageIndexes) {
    if (workingBytes <= limitBytes) break;
    const message = allMessages[index] as { content: unknown[] } | undefined;
    if (message === null || message === undefined) continue;
    const parts = (message.content as unknown[]).map((part: unknown) => {
      if (!isImagePart(part)) return part as Record<string, unknown>;
      return { type: "text", text: WITHOUT_USER_MEDIA_LIMIT_MARKER };
    });
    const candidateMessages = [
      ...((working as { messages: unknown[] }).messages as unknown[]),
    ];
    candidateMessages[index] = {
      ...(message as Record<string, unknown>),
      content: parts,
    };
    const candidate = {
      ...(working as Record<string, unknown>),
      messages: candidateMessages,
    };
    // One image part swapped: the exact byte delta is the serialized length
    // of what was removed minus what replaced it, never a full re-measure.
    let removed = 0;
    let added = 0;
    for (let p = 0; p < message.content.length; p++) {
      const before = message.content[p];
      const after = parts[p];
      if (before === after) continue;
      removed += serializedLength(before);
      added += serializedLength(after);
    }
    working = candidate;
    workingBytes = workingBytes - removed + added;
  }
  if (working !== payload) storeSharedMeasurement(working, workingBytes);
  return working;
}

/** The utf8 byte length of one wire part (its serialized contribution). */
function serializedLength(part: unknown): number {
  try {
    return Buffer.byteLength(JSON.stringify(part) ?? "", "utf8");
  } catch {
    return 0;
  }
}

/** Env family suffix of the opt-in progressive remedy (default OFF). */
export const PRUNE_USER_MEDIA_SUFFIX = "PRUNE_USER_MEDIA";

/**
 * Resolution order for the progressive remedy: explicit option → env
 * (`<envPrefix>_PRUNE_USER_MEDIA`, `1`/`true`) → disabled. Default OFF by
 * design: pass 2 can touch media a USER attached, so it must never run
 * unrequested.
 */
export function resolvePruneUserMedia(
  options: { pruneUserMedia?: boolean } = {},
): boolean {
  if (options.pruneUserMedia !== undefined) return options.pruneUserMedia;
  return resolveEnvFlag(PRUNE_USER_MEDIA_SUFFIX, false);
}

/**
 * The largest user TEXT message of the payload, when it dominates the oversize
 * (its bytes alone are at least half the limit) — the only case where spilling
 * one message plausibly explains the size and preserving it verbatim is worth
 * a file. Returns null for payloads whose oversize comes from many messages,
 * system content or tool schemas: there the error message is the remedy.
 */
function findLargestUserText(
  payload: unknown,
  limitBytes: number,
): { text: string } | null {
  if (!isObject(payload)) return null;
  const messages = payload.messages;
  if (!Array.isArray(messages)) return null;
  let largest: string | null = null;
  for (const message of messages) {
    if (!isObject(message) || message.role !== "user") continue;
    const content = message.content;
    if (typeof content !== "string") continue;
    if (content.length > (largest?.length ?? 0)) largest = content;
  }
  if (largest === null) return null;
  if (Buffer.byteLength(largest, "utf8") < limitBytes / 2) return null;
  return { text: largest };
}

/**
 * Install the size guard on an api. The guard wraps `onPayload` — the hook
 * pi-ai calls with the final request params right before `retryProviderRequest`
 * — so an oversize request never reaches the OpenAI client, never opens a
 * socket, and never enters the retry loop.
 *
 * The caller's own `onPayload` is preserved and chained AFTER the guard: the
 * guard measures what the caller is about to send. An oversize throw skips the
 * caller's hook by design — there is nothing left to send. The measured
 * payload object is passed through UNCHANGED (never re-serialized), so key
 * order and reference identity survive for the rest of the chain.
 *
 * The session id for spill names rides the stream options' own `sessionId`
 * (pi-ai forwards it for cache routing); an explicit option overrides it.
 */
export function withRequestSizeGuard(
  api: ProviderStreams,
  options: {
    maxBytes?: number;
    sessionId?: string;
    spillDir?: string;
    pruneUserMedia?: boolean;
  } = {},
): ProviderStreams {
  const limitBytes = resolveMaxRequestBytes(options);
  const spillDir = options.spillDir ?? defaultSpillDir();
  const pruneUserMedia = resolvePruneUserMedia(options);
  const guardPayload = <TOptions extends object | undefined>(
    streamOptions: TOptions,
    context: unknown,
  ): TOptions => {
    const opts = { ...((streamOptions ?? {}) as Record<string, unknown>) };
    const sessionId =
      options.sessionId ??
      (typeof opts.sessionId === "string" && opts.sessionId.length > 0
        ? opts.sessionId
        : undefined);
    const userOnPayload = opts.onPayload;
    opts.onPayload = async (payload: unknown, model: unknown) => {
      // Read the measurement a sibling layer (the #49 tap) already took for
      // this exact payload object; when none, measure and share it so the
      // tap never re-serializes the same megabytes.
      let measured = readSharedMeasurement(payload);
      if (measured === undefined) {
        measured = measurePayloadBytes(payload);
        storeSharedMeasurement(payload, measured);
      }
      let working = payload;
      let workingBytes = measured;
      if (workingBytes !== null && workingBytes > limitBytes) {
        // First remedy BEFORE any spill or terminal throw: prune already-read
        // tool-result media (images the model already received and answered)
        // and re-measure.
        const pruned = pruneToolResultMedia(working, context);
        if (pruned !== working) working = pruned;
        workingBytes = measurePayloadBytes(working);
        if (workingBytes === null || workingBytes > limitBytes) {
          // Opt-in progressive remedy: prune the OLDEST remaining user-media
          // parts (keep the newest). Off unless the explicit option or the
          // profile's env family says otherwise.
          if (pruneUserMedia) {
            const prunedUser = pruneOldestUserMedia(working, limitBytes);
            if (prunedUser !== working) {
              working = prunedUser;
              workingBytes = measurePayloadBytes(working);
            }
          }
        }
      }
      if (workingBytes !== null && workingBytes > limitBytes) {
        const largest = findLargestUserText(working, limitBytes);
        const spill = largest
          ? spillOversizeUserMessage(largest.text, sessionId, spillDir)
          : null;
        throw new RequestSizeLimitError(workingBytes, limitBytes, spill);
      }
      if (typeof userOnPayload === "function") {
        // A chained hook (cache-anomaly, http-attempts, a caller's debug hook)
        // returns `undefined` when it only observes: the payload the guard
        // decided to send is then the one pi-ai must receive, never the
        // original. Await first so an async observer resolves to its real
        // return value instead of a Promise that pi-ai would send as the
        // payload (the hook contract awaits and replaces only on
        // `!== undefined`).
        const hooked = await (
          userOnPayload as (p: unknown, m: unknown) => unknown
        )(working, model);
        return hooked === undefined ? working : hooked;
      }
      return working;
    };
    return opts as TOptions;
  };

  return {
    ...api,
    stream: (model, context, streamOptions) =>
      api.stream(model, context, guardPayload(streamOptions, context)),
    streamSimple: (model, context, streamOptions) =>
      api.streamSimple(model, context, guardPayload(streamOptions, context)),
  };
}
