/**
 * Provider image generation API — custom API id, model definitions, and a
 * ProviderImages implementation talking to OpenAI-compatible image
 * endpoints of the active provider (declared through the profile).
 *
 * The provider exposes two OpenAI-compatible image endpoints:
 *
 *   POST /v1/images/generations  — text-to-image (JSON body)
 *   POST /v1/images/edits        — image-to-image (multipart/form-data)
 *
 * Both require the inference-tier membership (403 otherwise) and share a
 * per-minute/per-month quota separate from the chat token budget (the
 * provider's own documented quota table).
 *
 * We register a custom API id "<provider>-images" so pi's model registry can
 * route generateImages calls through our implementation
 * (createProviderImagesApi), and register the resulting ProviderImages via
 * createProvider({ images: ... }).
 *
 * Style note (per repo conventions): only type-only imports from the bare
 * root "@earendil-works/pi-ai". No subpath imports — pi's extension loader
 * aliases subpaths and the whole extension fails to load. No imageErrorResult
 * import either: pi-ai exposes it only under the forbidden
 * "@earendil-works/pi-ai/utils/..." subpath, so error results are built here.
 */

import { Buffer } from "node:buffer";
import type {
  AssistantImages,
  ImageModel,
  ProviderImages,
} from "@earendil-works/pi-ai";
import { activeProfile } from "./profile.ts";
import { withProviderAttribution } from "./attribution.ts";

// ── Custom API id ──────────────────────────────────────────────────────────

/** Custom image-api id for the active provider (e.g. "acme-images"). */
export function imageApiId(): string {
  return `${activeProfile().id.toLowerCase()}-images`;
}
export { imageApiId as NAN_IMAGE_API };

// ── Model definitions ─────────────────────────────────────────────────────

/**
 * Static image-model definition carrying input/output modalities and
 * source notes. Kept local (not in the generated chat catalog) because
 * these are image endpoints, not chat models: NON_CHAT_MODEL_IDS still keeps
 * them out of the chat catalog, and this list is the image-side counterpart.
 */
export interface ProviderImageModelDefinition {
  /** Stable model id, e.g. "flux-2-klein". */
  id: string;
  /** Human-readable model name, e.g. "FLUX 2 Klein". */
  name: string;
  /** Input modalities the model accepts. */
  input: ("text" | "image")[];
  /** Output modalities the model produces. */
  output: ("text" | "image")[];
  /** Source notes citing the origin of every capability claim. */
  notes: string[];
}

/**
 * All image models known to this provider. Two entries, ordered:
 * flux-2-klein (text+image input), qwen-image-2.1 (text-only).
 */
export const PROVIDER_IMAGE_MODELS: readonly ProviderImageModelDefinition[] = [
  {
    id: "flux-2-klein",
    name: "FLUX 2 Klein",
    input: ["text", "image"],
    output: ["image"],
    notes: [
      "Image generation endpoint (text-to-image and image-to-image). " +
        "Documented in https://nan.builders/docs/models and " +
        "https://nan.builders/openapi.json (checked 2026-10-01): POST " +
        "/v1/images/generations and POST /v1/images/edits (1-4 reference " +
        "images; mask unsupported). Requires inference-tier membership " +
        "(403 otherwise); image endpoints are rate-limited separately " +
        "from chat (20 req/min, 100 req/month shared with qwen-image-2.1) " +
        "and do not consume the chat token budget. models.dev provider " +
        "models.dev does not list flux-2-klein (checked 2026-10-01), so this is " +
        "a manual entry; per-token cost is 0 because the gateway bills image " +
        "generation by request quota on the same membership model as chat.",
    ],
  },
  {
    id: "qwen-image-2.1",
    name: "Qwen-Image-2.1",
    input: ["text"],
    output: ["image"],
    notes: [
      "Image generation endpoint (text-to-image only). Documented in " +
        "https://nan.builders/docs/models and " +
        "https://nan.builders/openapi.json (checked 2026-10-01): POST " +
        "/v1/images/generations. models.dev lists it " +
        "(checked 2026-10-01) with cost 0/0 and limit.output 0 (it " +
        "returns image bytes, not tokens). Same inference-tier " +
        "requirement and 100 req/month quota shared with " +
        "flux-2-klein; image-to-image (/images/edits) is not documented " +
        "for this model.",
    ],
  },
] as const;

// ── Baseline models ────────────────────────────────────────────────────────

/**
 * Structural source shape (same as fetch-models.ts CatalogSource) declared
 * locally so this module has zero circular dependency on fetch-models.
 */
interface ImageCatalogSource {
  /** Provider id as registered in pi, e.g. "acme". */
  providerId: string;
  /** OpenAI-compatible base URL including version path. */
  baseUrl: string;
}

/**
 * Map every entry in PROVIDER_IMAGE_MODELS to a pi-ai ImageModel for our custom
 * API id. Per-token cost is 0: the gateway bills image generation by request
 * quota on the membership model, the same convention the generated chat
 * catalog uses for the gateway's quota-based pricing.
 */
export function baselineImageModels(
  source: ImageCatalogSource,
): ImageModel<string>[] {
  return PROVIDER_IMAGE_MODELS.map((model) => {
    const entry: ImageModel<string> = {
      id: model.id,
      name: model.name,
      type: "image",
      api: imageApiId(),
      provider: source.providerId,
      baseUrl: source.baseUrl,
      input: [...model.input],
      output: [...model.output],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    };
    return withProviderAttribution(entry);
  });
}

// ── Output size ───────────────────────────────────────────────────────────

/**
 * The gateway's documented output-size envelope: `WIDTHxHEIGHT`, each side divisible
 * by 16 and between 256 and 1536, aspect ratio between 1:3 and 3:1; `auto`
 * (or omitting the field) yields 1024x1024
 * (https://nan.builders/openapi.json, tag Images, checked 2026-11-28).
 *
 * pi 1.7 hands providers `ImagesOptions.size` (its own examples are `"1K"`,
 * `"2K"`, `"4K"`) and `ImagesOptions.aspectRatio`. The gateway takes neither form, so
 * both are translated here instead of burning one of the 100 monthly image
 * requests on a guaranteed 400.
 */
export const IMAGE_SIZE_RULE =
  "WIDTHxHEIGHT, each side divisible by 16 and 256-1536, ratio 1:3-3:1";

/**
 * pi's provider-neutral `aspectRatio` resolved to the largest exact canvas
 * inside the gateway's envelope. The gateway has no aspect-ratio parameter, so
 * this table is the provider's own mapping (injected per provider, see
 * `ProviderImageSizeConfig`); the core ships no default table. Supported keys
 * are exactly the ratios the injected table lists.
 */
export type AspectRatioSizes = Readonly<Record<string, string>>;

/** The output-size envelope one provider's image models accept. */
export interface ProviderImageSizeConfig {
  /** The rule text a bad size reports. */
  readonly rule: string;
  /** Aspect-ratio key → the canvas that ratio resolves to (empty: none offered). */
  readonly aspectRatioSizes: AspectRatioSizes;
}

/** The shipped envelope: the documented gateway rule, no canvas table of its own. */
const DEFAULT_IMAGE_SIZE_CONFIG: ProviderImageSizeConfig = {
  rule: IMAGE_SIZE_RULE,
  aspectRatioSizes: {},
};

/**
 * Install the provider's own aspect-ratio table for the core resolvers.
 *
 * The core ships no table: a provider declares its canvases at boot, so a
 * second provider can reuse this resolver without inheriting a table that was
 * never its own.
 */
export function setAspectRatioSizes(
  sizes: AspectRatioSizes,
  rule: string = DEFAULT_IMAGE_SIZE_CONFIG.rule,
): void {
  configuredImageSize = { rule, aspectRatioSizes: { ...sizes } };
}

/** The installed envelope (boot default when the provider declared none). */
let configuredImageSize: ProviderImageSizeConfig = DEFAULT_IMAGE_SIZE_CONFIG;

/** Read the envelope the resolvers run against. */
export function imageSizeConfig(): ProviderImageSizeConfig {
  return configuredImageSize;
}

const SIZE_PATTERN = /^(\d{1,5})x(\d{1,5})$/i;
const RATIO_PATTERN = /^(\d{1,4})\s*[:/]\s*(\d{1,4})$/i;

/** Quote strings the way the rule messages always showed them; label the rest. */
function gotLabel(value: unknown): string {
  return typeof value === "string" ? `"${value}"` : String(value);
}

/** The size-rule failure a non-WxH value raises — shared by the shape and
 * type guards so every unusable input names the same rule. */
function sizeRuleError(value: unknown): Error {
  return new Error(
    `${activeProfile().name} image models expect size ${configuredImageSize.rule} (or "auto"), got ${gotLabel(value)}`,
  );
}

function greatestCommonDivisor(a: number, b: number): number {
  let left = a;
  let right = b;
  while (right !== 0) [left, right] = [right, left % right];
  return left;
}

/** Validate an image size string, throwing with the rule that was broken. */
export function validateNanImageSize(value: string): string {
  // The signature is `string`, but this validator is a published surface: a
  // caller bypassing the resolver's type gates gets the rule it broke, not a
  // TypeError from `.trim()`.
  if (typeof value !== "string") throw sizeRuleError(value);
  const size = value.trim();
  if (/^auto$/i.test(size)) return "auto";
  const match = SIZE_PATTERN.exec(size);
  if (!match) throw sizeRuleError(value);
  const width = Number(match[1]);
  const height = Number(match[2]);
  const sides = [width, height];
  // "divisible by 16" is a grid, not a multiple test: 1024x1008 (1008 = 63 × 16)
  // sits on the provider's grid, so the rule below names it instead of rejecting it.
  if (sides.some((side) => !Number.isInteger(side / 16))) {
    throw new Error(
      `${activeProfile().name} image models require each side of size to be divisible by 16, got "${value}"`,
    );
  }
  if (sides.some((side) => side < 256 || side > 1536)) {
    throw new Error(
      `${activeProfile().name} image models require each side of size to be between 256 and 1536, got "${value}"`,
    );
  }
  if (width / height < 1 / 3 || width / height > 3) {
    throw new Error(
      `${activeProfile().name} image models accept an aspect ratio between 1:3 and 3:1, got "${value}"`,
    );
  }
  return `${width}x${height}`;
}

/** Resolve an `aspectRatio` (e.g. "16:9") to a concrete provider canvas. */
export function imageSizeForAspectRatio(value: string): string {
  const { aspectRatioSizes } = configuredImageSize;
  if (typeof value !== "string") {
    throw new Error(
      `${activeProfile().name} image models take no aspect ratio; supported aspectRatio values are ${Object.keys(
        aspectRatioSizes,
      ).join(", ")} (got ${gotLabel(value)})`,
    );
  }
  const match = RATIO_PATTERN.exec(value.trim());
  if (match) {
    const width = Number(match[1]);
    const height = Number(match[2]);
    if (width > 0 && height > 0) {
      const divisor = greatestCommonDivisor(width, height);
      const size = aspectRatioSizes[`${width / divisor}:${height / divisor}`];
      if (size) return size;
    }
  }
  throw new Error(
    `${activeProfile().name} image models take no aspect ratio; supported aspectRatio values are ${Object.keys(
      aspectRatioSizes,
    ).join(", ")} (got "${value}")`,
  );
}

/**
 * Pick the outgoing `size` field: `options.size` > `options.aspectRatio` >
 * `metadata.size` (the extension-side escape hatch that predates pi 1.7).
 */
export function resolveNanImageSize(requestOptions?: {
  size?: unknown;
  aspectRatio?: unknown;
  metadata?: unknown;
}): string | undefined {
  const canonicalSize = requestOptions?.size;
  if (typeof canonicalSize === "string" && canonicalSize.trim().length > 0) {
    return validateNanImageSize(canonicalSize);
  }
  const aspectRatio = requestOptions?.aspectRatio;
  if (typeof aspectRatio === "string" && aspectRatio.trim().length > 0) {
    return imageSizeForAspectRatio(aspectRatio);
  }
  const metadata = requestOptions?.metadata;
  if (metadata && typeof metadata === "object") {
    const metadataSize = (metadata as { size?: unknown }).size;
    if (typeof metadataSize === "string" && metadataSize.trim().length > 0) {
      return validateNanImageSize(metadataSize);
    }
  }
  return undefined;
}

// ── API implementation ─────────────────────────────────────────────────────

/** Injectable options for createProviderImagesApi (fetchImpl is for tests). */
export interface CreateNanImagesApiOptions {
  /** Injectable fetch for tests; defaults to globalThis.fetch. */
  fetchImpl?: typeof fetch;
  /** Default per-request timeout in ms when the caller does not supply one. */
  timeoutMs?: number;
}

/**
 * Assert that a reference-image payload is decodable base64.
 *
 * `atob` is the validator, not the decoder: it accepts exactly the payloads
 * the old per-character decode accepted and throws the same DOMException for
 * anything else, so an invalid `ImageContent` (only a hand-built one can be)
 * still fails locally instead of spending one of the 100 monthly image
 * requests on a guaranteed 400. `Buffer.from(data, "base64")` silently skips
 * characters outside the alphabet and decodes garbage instead.
 */
function assertDecodableBase64(data: string): void {
  atob(data);
}

/**
 * Build a ProviderImages implementation for the gateway's OpenAI-compatible image
 * endpoints (POST /v1/images/generations and POST /v1/images/edits).
 *
 * We always request b64_json (not "url") so the returned images carry their
 * base64 data directly — no separate download step is needed. The gateway returns
 * raw base64 with no MIME type, so the output type is sniffed from the
 * decoded magic bytes.
 *
 * Contract: never throws. Auth failures, invalid input, transport errors and
 * non-OK responses all surface as an AssistantImages with stopReason
 * "error" (or "aborted" when the caller's signal aborted).
 */
export function createProviderImagesApi(
  options?: CreateNanImagesApiOptions,
): ProviderImages {
  const fetchImpl = options?.fetchImpl ?? globalThis.fetch;

  return {
    async generateImages(model, context, requestOptions) {
      const base: AssistantImages = {
        api: model.api,
        provider: model.provider,
        model: model.id,
        output: [],
        stopReason: "stop",
        timestamp: Date.now(),
      };

      try {
        // ── Auth ────────────────────────────────────────────────
        const apiKey = requestOptions?.apiKey;
        if (!apiKey) {
          throw new Error("No API key for provider: " + model.provider);
        }

        // ── Input extraction ────────────────────────────────────
        const text = context.input
          .filter((block) => block.type === "text")
          .map((block) => block.text)
          .join("\n")
          .trim();
        const referenceImages = context.input.filter(
          (block) => block.type === "image",
        );

        if (text.length === 0 && referenceImages.length === 0) {
          throw new Error(
            "Image generation requires a text prompt or a reference image",
          );
        }

        // Reference images need a model that accepts image input
        // (flux-2-klein); qwen-image-2.1 is text-to-image only.
        if (referenceImages.length > 0 && !model.input.includes("image")) {
          throw new Error("Model " + model.id + " does not accept image input");
        }

        // ── Endpoint selection ──────────────────────────────────
        const endpoint =
          referenceImages.length > 0 ? "/images/edits" : "/images/generations";
        const url = model.baseUrl.replace(/\/+$/, "") + endpoint;

        // ── Headers ─────────────────────────────────────────────
        // Merge model headers with caller headers, dropping null
        // values (ProviderHeaders uses null to suppress a default).
        // Bearer auth is applied last so caller values cannot
        // override the provider credential.
        const headers: Record<string, string> = {};
        for (const [key, value] of Object.entries({
          ...model.headers,
          ...requestOptions?.headers,
        })) {
          if (typeof value === "string") headers[key] = value;
        }
        headers.Authorization = "Bearer " + apiKey;

        // ── Optional fields ─────────────────────────────────────
        // n, seed and guidance are gateway extensions accepted on both
        // endpoints; pass them through only with the right type. `size`
        // is resolved from pi's canonical options first (validated
        // against the gateway's envelope) and from metadata.size last.
        const metadata = (requestOptions?.metadata ?? {}) as Record<
          string,
          unknown
        >;
        const optionalFields: Record<string, string | number> = {};
        const size = resolveNanImageSize(requestOptions);
        if (size !== undefined) optionalFields.size = size;
        if (typeof metadata.n === "number") optionalFields.n = metadata.n;
        if (typeof metadata.seed === "number")
          optionalFields.seed = metadata.seed;
        if (typeof metadata.guidance === "number") {
          optionalFields.guidance = metadata.guidance;
        }

        // ── Request body ────────────────────────────────────────
        let body: FormData | string;
        if (referenceImages.length > 0) {
          // Image-to-image: multipart/form-data. Content-Type is
          // deliberately NOT set — fetch adds the boundary.
          const form = new FormData();
          form.set("model", model.id);
          form.set("prompt", text);
          form.set("response_format", "b64_json");
          for (const [key, value] of Object.entries(optionalFields)) {
            form.set(key, String(value));
          }
          for (const image of referenceImages) {
            // Validation keeps the local failure state; the decode itself is
            // the runtime's native path. The old per-character `atob` +
            // `charCodeAt` loop built a throwaway binary string and walked it
            // char by char: for a 2 MiB reference that measured ~190 ms
            // (cold run) against ~1 ms for the validating `atob` pass plus
            // `Buffer.from(data, "base64")` on Bun 1.4.6 (issue #66).
            // `node:buffer` is already a hard dependency of this package
            // (`src/zip.ts`), and a Buffer is a Uint8Array subclass, so the
            // Blob (which copies the bytes) is unchanged.
            assertDecodableBase64(image.data);
            const bytes = Buffer.from(image.data, "base64");
            form.append(
              "image[]",
              new Blob([bytes], {
                type: image.mimeType || "image/png",
              }),
              "reference.png",
            );
          }
          body = form;
        } else {
          headers["Content-Type"] = "application/json";
          // fetch does not serialize plain objects: build the JSON text here.
          body = JSON.stringify({
            model: model.id,
            prompt: text,
            response_format: "b64_json",
            ...optionalFields,
          });
        }

        // ── Signal (timeout + caller abort) ─────────────────────
        const timeoutMs = requestOptions?.timeoutMs ?? options?.timeoutMs;
        let signal: AbortSignal | undefined;
        if (timeoutMs) {
          const timeoutSignal = AbortSignal.timeout(timeoutMs);
          signal = requestOptions?.signal
            ? AbortSignal.any([timeoutSignal, requestOptions.signal])
            : timeoutSignal;
        } else if (requestOptions?.signal) {
          signal = requestOptions.signal;
        }

        // ── HTTP call ───────────────────────────────────────────
        const response = await fetchImpl(url, {
          method: "POST",
          headers,
          body: body as RequestInit["body"],
          ...(signal ? { signal } : {}),
        });

        if (!response.ok) {
          // Best-effort error body: the gateway usually returns
          // {"error":{"message":"..."}} (403 for a missing
          // inference tier, 429 for the quota).
          let bodyText = "";
          try {
            bodyText = await response.text();
          } catch {
            // Ignore read errors — best effort only.
          }
          throw new Error(
            `${activeProfile().name} image request failed: HTTP ` +
              response.status +
              (bodyText ? " " + bodyText : ""),
          );
        }

        // ── Parse response ──────────────────────────────────────
        const payload = (await response.json()) as {
          data?: Array<{ b64_json?: string }>;
        };
        for (const item of payload.data ?? []) {
          if (typeof item.b64_json === "string" && item.b64_json.length > 0) {
            base.output.push({
              type: "image",
              data: item.b64_json,
              mimeType: sniffImageMimeType(item.b64_json),
            });
          }
        }
        if (base.output.length === 0) {
          throw new Error(
            `${activeProfile().name} image response contained no image data`,
          );
        }

        return base;
      } catch (error) {
        base.stopReason =
          requestOptions?.signal?.aborted === true ? "aborted" : "error";
        base.errorMessage =
          error instanceof Error ? error.message : String(error);
        return base;
      }
    },
  };
}

// ── MIME-type sniffing ─────────────────────────────────────────────────────

/**
 * Sniff the MIME type from a base64-encoded image string by inspecting the
 * leading magic bytes.
 *
 * PNG:  89 50 4E 47  → "image/png"
 * JPEG: FF D8 FF     → "image/jpeg"
 * WebP: RIFF....WEBP → "image/webp"
 *
 * The gateway returns raw base64 without a MIME type, so we infer it from the
 * signature instead of guessing. Falls back to "image/png" and never throws.
 */
function sniffImageMimeType(base64: string): string {
  try {
    // Only the first 16 base64 characters (≈12 bytes) are needed to
    // identify PNG/JPEG/WebP.
    const decoded = atob(base64.slice(0, 16));
    const bytes = new Uint8Array(decoded.length);
    for (let i = 0; i < decoded.length; i++) {
      bytes[i] = decoded.charCodeAt(i);
    }

    if (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47
    ) {
      return "image/png";
    }
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      return "image/jpeg";
    }
    if (
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    ) {
      return "image/webp";
    }
    return "image/png";
  } catch {
    return "image/png";
  }
}
