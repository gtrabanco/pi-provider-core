/**
 * The pi-roam typed images counterpart (AC5): a provider's image generation
 * through pi-ai's `ProviderImages` contract, parametric in the provider's own
 * canvas envelope.
 *
 * A provider declares its output-size envelope — the rule text, the aspect
 * ratio table, the side grid and the allowed ratio range — and this module
 * turns that declaration into the three services a worker's image facet
 * needs: validating a size, resolving an aspect ratio to a canvas, and the
 * `ProviderImages` implementation itself. Nothing here names a provider: the
 * envelope arrives injected, so a provider keeps its own canvas table and a
 * second provider supplies its own without touching `src/core`.
 *
 * No host specifier is resolved at evaluation: the types are structural
 * (`WorkerAiTypes`), so importing this module in a host-free tree resolves
 * nothing and `./pi-roam` keeps the u03 lazy-host shield.
 */

import { Buffer } from "node:buffer";

/** Which side lengths the envelope accepts: a grid and a range. */
export interface ImageSideLimits {
  /** Every side must land on this grid, e.g. 16. */
  readonly divisibleBy: number;
  readonly min: number;
  readonly max: number;
}

/** The allowed width/height range. */
export interface ImageRatioLimits {
  readonly min: number;
  readonly max: number;
}

/** The injected output-size envelope of one provider's image models. */
export interface ImageSizeConfig {
  /** The provider's display name, as every rule failure names it. */
  readonly providerName: string;
  /** The rule text a bad size reports, e.g. "WIDTHxHEIGHT, each side …". */
  readonly rule: string;
  /** Aspect-ratio key ("16:9") → the canvas that ratio resolves to. */
  readonly aspectRatioSizes: Readonly<Record<string, string>>;
  readonly side: ImageSideLimits;
  readonly ratio: ImageRatioLimits;
}

/** The provider-supplied half of an image size config; the rule text derives. */
export interface InjectedImageConfig {
  readonly providerName: string;
  readonly aspectRatioSizes: Readonly<Record<string, string>>;
  readonly side: ImageSideLimits;
  readonly ratio: ImageRatioLimits;
}

/** The pi-ai shapes this module is typed against, declared structurally. */
export interface WorkerImageModel {
  readonly id: string;
  /** Always "image": the pi model type this contract serves. */
  readonly type?: "image";
  readonly name: string;
  readonly api: string;
  readonly provider: string;
  readonly baseUrl: string;
  readonly input: readonly string[];
  readonly output: readonly string[];
  readonly headers?: Record<string, string>;
  /** Per-token cost; image models bill by request quota, so this is zero. */
  readonly cost?: Record<string, number>;
}

/** One image-generation request, as pi hands it to a provider. */
export interface WorkerImagesContext {
  readonly input: readonly (
    | { readonly type: "text"; readonly text: string }
    | {
        readonly type: "image";
        readonly data: string;
        readonly mimeType: string;
      }
  )[];
}

/** The image-generation options a caller may send. */
export interface WorkerImagesOptions {
  readonly apiKey?: string;
  readonly headers?: Record<string, string | null>;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  readonly size?: unknown;
  readonly aspectRatio?: unknown;
  readonly metadata?: Record<string, unknown>;
}

/** The answer every image call returns, including the failures. */
export interface WorkerAssistantImages {
  readonly api: string;
  readonly provider: string;
  readonly model: string;
  output: {
    readonly type: "image";
    readonly data: string;
    readonly mimeType: string;
  }[];
  stopReason: "stop" | "error" | "aborted";
  errorMessage?: string;
  readonly timestamp: number;
}

/** The `ProviderImages` implementation a worker facet calls. */
export interface WorkerProviderImages {
  /** The provider's custom image-api id this implementation answers. */
  readonly apiId: string;
  generateImages(
    model: WorkerImageModel,
    context: WorkerImagesContext,
    options?: WorkerImagesOptions,
  ): Promise<WorkerAssistantImages>;
}

/** Injectable options for `defineProviderImages`. */
export interface DefineProviderImagesOptions {
  /** The provider's custom image-api id, e.g. "acme-images". */
  readonly apiId: string;
  /** The provider's own output-size envelope. */
  readonly config: ImageSizeConfig;
  /** Injectable fetch for tests; defaults to globalThis.fetch. */
  readonly fetchImpl?: typeof fetch;
  /** Default per-request timeout in ms when the caller sends none. */
  readonly timeoutMs?: number;
  /** The provider's display name in HTTP failures; defaults to the config's. */
  readonly providerLabel?: string;
}

const SIZE_PATTERN = /^(\d{1,5})x(\d{1,5})$/i;
const RATIO_PATTERN = /^(\d{1,4})\s*[:/]\s*(\d{1,4})$/i;

/** The ratio range as the rule text and failures spell it: `1:3-3:1`. */
function ratioRangeText(config: ImageRatioLimits): string {
  return `${ratioSide(config.min, true)}-${ratioSide(config.max, false)}`;
}

/** One side of the ratio range: an exact reciprocal (1/3 → 1:3, 3 → 3:1). */
function ratioSide(value: number, inverse: boolean): string {
  if (Math.abs(value - 1 / 3) < 1e-9) return "1:3";
  if (Math.abs(value - 3) < 1e-9) return "3:1";
  return inverse ? `1:${Math.round(1 / value)}` : `${Math.round(value)}:1`;
}

/** The rule text an injected envelope reports; a config carries it verbatim. */
export function imageSizeRule(config: {
  readonly side: ImageSideLimits;
  readonly ratio: ImageRatioLimits;
}): string {
  return `WIDTHxHEIGHT, each side divisible by ${config.side.divisibleBy} and ${config.side.min}-${config.side.max}, ratio ${ratioRangeText(config.ratio)}`;
}

/**
 * Complete a provider's injected envelope into a full size config: the rule
 * text derives from the limits, so a provider cannot declare a rule that
 * disagrees with the checks it will actually run.
 */
export function injectableImageConfig(
  config: InjectedImageConfig,
): ImageSizeConfig {
  return { ...config, rule: imageSizeRule(config) };
}

/** Quote strings the way the rule messages always showed them; label the rest. */
function gotLabel(value: unknown): string {
  return typeof value === "string" ? `"${value}"` : String(value);
}

function greatestCommonDivisor(a: number, b: number): number {
  let left = a;
  let right = b;
  while (right !== 0) [left, right] = [right, left % right];
  return left;
}

/** The size-rule failure a non-WxH value raises. */
function sizeRuleError(config: ImageSizeConfig, value: unknown): Error {
  return new Error(
    `${config.providerName} image models expect size ${config.rule} (or "auto"), got ${gotLabel(value)}`,
  );
}

/** Validate a size string against the injected envelope, throwing with the broken rule. */
export function validateImageSize(
  value: string,
  config: ImageSizeConfig,
): string {
  // The signature is `string`, but this validator is a published surface: a
  // caller bypassing the resolver's type gates gets the rule it broke, not a
  // TypeError from `.trim()`.
  if (typeof value !== "string") throw sizeRuleError(config, value);
  const size = value.trim();
  if (/^auto$/i.test(size)) return "auto";
  const match = SIZE_PATTERN.exec(size);
  if (!match) throw sizeRuleError(config, value);
  const width = Number(match[1]);
  const height = Number(match[2]);
  const sides = [width, height];
  if (sides.some((side) => !Number.isInteger(side / config.side.divisibleBy))) {
    throw new Error(
      `${config.providerName} image models require each side of size to be divisible by ${config.side.divisibleBy}, got "${value}"`,
    );
  }
  if (sides.some((side) => side < config.side.min || side > config.side.max)) {
    throw new Error(
      `${config.providerName} image models require each side of size to be between ${config.side.min} and ${config.side.max}, got "${value}"`,
    );
  }
  if (width / height < config.ratio.min || width / height > config.ratio.max) {
    throw new Error(
      `${config.providerName} image models accept an aspect ratio between ${ratioRangeText(config.ratio)}, got "${value}"`,
    );
  }
  return `${width}x${height}`;
}

/** Resolve an `aspectRatio` (e.g. "16:9") through the injected table. */
export function imageSizeForAspectRatio(
  value: string,
  config: ImageSizeConfig,
): string {
  const supported = Object.keys(config.aspectRatioSizes).join(", ");
  if (typeof value !== "string") {
    throw new Error(
      `${config.providerName} image models take no aspect ratio; supported aspectRatio values are ${supported} (got ${gotLabel(value)})`,
    );
  }
  const match = RATIO_PATTERN.exec(value.trim());
  if (match) {
    const width = Number(match[1]);
    const height = Number(match[2]);
    if (width > 0 && height > 0) {
      const divisor = greatestCommonDivisor(width, height);
      const size =
        config.aspectRatioSizes[`${width / divisor}:${height / divisor}`];
      if (size) return size;
    }
  }
  throw new Error(
    `${config.providerName} image models take no aspect ratio; supported aspectRatio values are ${supported} (got "${value}")`,
  );
}

/**
 * Pick the outgoing `size` field: `options.size` > `options.aspectRatio` >
 * `metadata.size` (the extension-side escape hatch that predates pi 1.7).
 */
export function resolveImageSize(
  requestOptions:
    { size?: unknown; aspectRatio?: unknown; metadata?: unknown } | undefined,
  config: ImageSizeConfig,
): string | undefined {
  const canonicalSize = requestOptions?.size;
  if (typeof canonicalSize === "string" && canonicalSize.trim().length > 0) {
    return validateImageSize(canonicalSize, config);
  }
  const aspectRatio = requestOptions?.aspectRatio;
  if (typeof aspectRatio === "string" && aspectRatio.trim().length > 0) {
    return imageSizeForAspectRatio(aspectRatio, config);
  }
  const metadata = requestOptions?.metadata;
  if (metadata && typeof metadata === "object") {
    const metadataSize = (metadata as { size?: unknown }).size;
    if (typeof metadataSize === "string" && metadataSize.trim().length > 0) {
      return validateImageSize(metadataSize, config);
    }
  }
  return undefined;
}

/**
 * Sniff the MIME type from a base64-encoded image string by its leading magic
 * bytes: PNG, JPEG and WebP. The provider returns raw base64 with no type, so
 * the signature decides instead of a guess. Falls back to "image/png" and
 * never throws.
 */
export function sniffImageMimeType(base64: string): string {
  try {
    // Only the first 16 base64 characters (≈12 bytes) identify PNG/JPEG/WebP.
    const decoded = atob(base64.slice(0, 16));
    const bytes = new Uint8Array(decoded.length);
    for (let i = 0; i < decoded.length; i++) bytes[i] = decoded.charCodeAt(i);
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

/**
 * Assert that a reference-image payload is decodable base64. `atob` is the
 * validator, not the decoder: `Buffer.from(data, "base64")` silently skips
 * characters outside the alphabet and decodes garbage instead.
 */
function assertDecodableBase64(data: string): void {
  atob(data);
}

/**
 * Build a `ProviderImages` implementation for the provider's OpenAI-compatible
 * image endpoints (POST /images/generations and POST /images/edits).
 *
 * Requests always ask for b64_json so the returned images carry their data
 * directly, and the output type is sniffed from the decoded magic bytes.
 *
 * Contract: never throws. Auth failures, invalid input, transport errors and
 * non-OK responses all surface as an `AssistantImages` with stopReason
 * "error" (or "aborted" when the caller's signal aborted).
 */
export function defineProviderImages(
  options: DefineProviderImagesOptions,
): WorkerProviderImages {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const config = options.config;
  const label = options.providerLabel ?? config.providerName;

  return {
    apiId: options.apiId,
    async generateImages(model, context, requestOptions) {
      const base: WorkerAssistantImages = {
        api: model.api,
        provider: model.provider,
        model: model.id,
        output: [],
        stopReason: "stop",
        timestamp: Date.now(),
      };

      try {
        const apiKey = requestOptions?.apiKey;
        if (!apiKey)
          throw new Error(`No API key for provider: ${model.provider}`);

        const text = context.input
          .filter(
            (block): block is { type: "text"; text: string } =>
              block.type === "text",
          )
          .map((block) => block.text)
          .join("\n")
          .trim();
        const referenceImages = context.input.filter(
          (block): block is { type: "image"; data: string; mimeType: string } =>
            block.type === "image",
        );
        if (text.length === 0 && referenceImages.length === 0) {
          throw new Error(
            "Image generation requires a text prompt or a reference image",
          );
        }
        if (referenceImages.length > 0 && !model.input.includes("image")) {
          throw new Error(`Model ${model.id} does not accept image input`);
        }

        const endpoint =
          referenceImages.length > 0 ? "/images/edits" : "/images/generations";
        const url = model.baseUrl.replace(/\/+$/, "") + endpoint;

        const headers: Record<string, string> = {};
        for (const [key, value] of Object.entries({
          ...model.headers,
          ...requestOptions?.headers,
        })) {
          if (typeof value === "string") headers[key] = value;
        }
        // Bearer auth is applied last so caller values cannot override the credential.
        headers.Authorization = `Bearer ${apiKey}`;

        const metadata = (requestOptions?.metadata ?? {}) as Record<
          string,
          unknown
        >;
        const optionalFields: Record<string, string | number> = {};
        const size = resolveImageSize(requestOptions, config);
        if (size !== undefined) optionalFields.size = size;
        if (typeof metadata.n === "number") optionalFields.n = metadata.n;
        if (typeof metadata.seed === "number")
          optionalFields.seed = metadata.seed;
        if (typeof metadata.guidance === "number")
          optionalFields.guidance = metadata.guidance;

        let body: FormData | string;
        if (referenceImages.length > 0) {
          // Image-to-image: multipart/form-data. Content-Type is deliberately
          // NOT set — fetch adds the boundary.
          const form = new FormData();
          form.set("model", model.id);
          form.set("prompt", text);
          form.set("response_format", "b64_json");
          for (const [key, value] of Object.entries(optionalFields)) {
            form.set(key, String(value));
          }
          for (const image of referenceImages) {
            assertDecodableBase64(image.data);
            const bytes = Buffer.from(image.data, "base64");
            form.append(
              "image[]",
              new Blob([bytes], { type: image.mimeType || "image/png" }),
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

        const timeoutMs = requestOptions?.timeoutMs ?? options.timeoutMs;
        let signal: AbortSignal | undefined;
        if (timeoutMs) {
          const timeoutSignal = AbortSignal.timeout(timeoutMs);
          signal = requestOptions?.signal
            ? AbortSignal.any([timeoutSignal, requestOptions.signal])
            : timeoutSignal;
        } else if (requestOptions?.signal) {
          signal = requestOptions.signal;
        }

        const response = await fetchImpl(url, {
          method: "POST",
          headers,
          body: body as RequestInit["body"],
          ...(signal ? { signal } : {}),
        });

        if (!response.ok) {
          // Best-effort error body: providers usually return {"error":{"message":"…"}}.
          let bodyText = "";
          try {
            bodyText = await response.text();
          } catch {
            // Ignore read errors — best effort only.
          }
          throw new Error(
            `${label} image request failed: HTTP ${response.status}${bodyText ? ` ${bodyText}` : ""}`,
          );
        }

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
          throw new Error(`${label} image response contained no image data`);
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
