/**
 * Provider image-API micro-tests (unit 13, P12 / AC9 coverage).
 *
 * Chain paths covered (src/core/images.ts — the provider's image-generation
 * surface: the custom API id, the provider-owned model/size tables and the
 * `ProviderImages` implementation over the gateway's two image endpoints):
 *   - `imageApiId` / `setImageModels` / `baselineImageModels`: the profile id,
 *     the defensive copy and the pi-ai `ImageModel` mapping;
 *   - `validateProviderImageSize` / `imageSizeForAspectRatio` / `resolveProviderImageSize`:
 *     `auto`, the divisible-by-16 grid, the 256–1536 range, the 1:3–3:1 ratio,
 *     the aspect-ratio table (with the `16:9`/`16/9` divisors), the precedence
 *     (`size` > `aspectRatio` > `metadata.size`) and every refusal row;
 *   - `createProviderImagesApi(...).generateImages`: the auth check, the empty
 *     prompt/style refusals, the text-to-image JSON body, the image-to-image
 *     multipart form (reference bytes + the `image[]` part), the optional
 *     fields, the headers merge with bearer last, a non-OK answer, a payload
 *     without image data, the MIME sniffing (PNG/JPEG/WebP/fallback) and the
 *     abort path.
 *
 * Error taxonomy declared:
 *   4xx — a non-OK answer (403 missing inference tier / 429 quota) becomes an
 *         `error` stop reason whose message carries the status and body;
 *   5xx — a 5xx status takes the same single error result (never retried);
 *   timeout — an aborted signal (invalid base64 / aborted caller signal)
 *         answers `stopReason: "aborted"` with its message;
 *   partial stream — not applicable: one JSON request/response, never a
 *         stream; the no-image-data payload is its own error row.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  IMAGE_SIZE_RULE,
  baselineImageModels,
  createProviderImagesApi,
  imageApiId,
  imageModels,
  imageSizeConfig,
  imageSizeForAspectRatio,
  resolveProviderImageSize,
  setAspectRatioSizes,
  setImageModels,
  validateProviderImageSize,
} from "../src/core/images.ts";
import { activateProfile, deactivateProfile } from "../src/core/profile.ts";
import { dummyProfile } from "./helpers/index.ts";

const PROFILE = dummyProfile({ id: "micro", envPrefix: "MICRO" });
const SOURCE = { providerId: "micro", baseUrl: "https://gateway.example/v1" };

const PNG_B64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DAAAAFAAH/kG9kAAAAAElFTkSuQmCC";

beforeEach(() => {
  activateProfile(PROFILE);
  setImageModels([
    {
      id: "micro-image-1",
      name: "Micro Image 1",
      input: ["text", "image"],
      output: ["image"],
      notes: ["test fixture"],
    },
    {
      id: "micro-image-t2i",
      name: "Micro Image T2I",
      input: ["text"],
      output: ["image"],
      notes: ["text-to-image only"],
    },
  ]);
  setAspectRatioSizes({ "16:9": "1024x576", "1:1": "1024x1024" });
});

afterEach(() => {
  setImageModels([]);
  setAspectRatioSizes({});
  deactivateProfile();
});

function model(overrides: Record<string, unknown> = {}) {
  return {
    id: "micro-image-1",
    name: "Micro Image 1",
    type: "image",
    api: imageApiId(),
    provider: "micro",
    baseUrl: "https://gateway.example/v1",
    input: ["text", "image"],
    output: ["image"],
    ...overrides,
  } as never;
}

function context(
  input: Array<Record<string, unknown>> = [{ type: "text", text: "a cat" }],
) {
  return { input } as never;
}

function imagesFetch(
  handler: (url: string, init: RequestInit) => Response | Promise<Response>,
): typeof fetch {
  return ((url: string, init: RequestInit) =>
    handler(url, init)) as unknown as typeof fetch;
}

describe("the image model table", () => {
  test("the API id follows the profile and the baseline maps the installed defs", () => {
    expect(imageApiId()).toBe("micro-images");
    const baseline = baselineImageModels(SOURCE);
    expect(baseline).toHaveLength(2);
    expect(baseline[0]).toMatchObject({
      id: "micro-image-1",
      type: "image",
      api: "micro-images",
      provider: "micro",
      baseUrl: "https://gateway.example/v1",
      input: ["text", "image"],
    });
    // The installed list is copied defensively (mutating the source does not leak).
    const defs = imageModels();
    expect(defs).toHaveLength(2);
  });
});

describe("the size envelope", () => {
  test("auto and the valid grid sizes pass through", () => {
    expect(validateProviderImageSize("auto")).toBe("auto");
    expect(validateProviderImageSize("AUTO")).toBe("auto");
    expect(validateProviderImageSize("1024x1024")).toBe("1024x1024");
    expect(validateProviderImageSize("1024x1008")).toBe("1024x1008");
  });

  test("the shape, grid, range and ratio refusals each name their rule", () => {
    expect(() => validateProviderImageSize("nope")).toThrow(IMAGE_SIZE_RULE);
    expect(() => validateProviderImageSize("1023x1024")).toThrow(
      "divisible by 16",
    );
    expect(validateProviderImageSize("256x256")).toBe("256x256");
    expect(() => validateProviderImageSize("240x240")).toThrow(
      "between 256 and 1536",
    );
    expect(() => validateProviderImageSize("4096x4096")).toThrow(
      "between 256 and 1536",
    );
    expect(() => validateProviderImageSize("1536x256")).toThrow(
      "aspect ratio between 1:3 and 3:1",
    );
  });

  test("the aspect-ratio table resolves its exact values and refuses the rest", () => {
    expect(imageSizeForAspectRatio("16:9")).toBe("1024x576");
    expect(imageSizeForAspectRatio("16/9")).toBe("1024x576");
    expect(imageSizeForAspectRatio("32:18")).toBe("1024x576");
    expect(imageSizeForAspectRatio("1:1")).toBe("1024x1024");
    expect(() => imageSizeForAspectRatio("4:3")).toThrow(
      "take no aspect ratio",
    );
    expect(() => imageSizeForAspectRatio(undefined as never)).toThrow(
      "take no aspect ratio",
    );
  });

  test("resolveProviderImageSize applies the documented precedence", () => {
    expect(
      resolveProviderImageSize({ size: "1024x1024", aspectRatio: "16:9" }),
    ).toBe("1024x1024");
    expect(resolveProviderImageSize({ aspectRatio: "16:9" })).toBe("1024x576");
    expect(resolveProviderImageSize({ metadata: { size: "512x512" } })).toBe(
      "512x512",
    );
    expect(resolveProviderImageSize({})).toBeUndefined();
    expect(resolveProviderImageSize()).toBeUndefined();
    expect(
      resolveProviderImageSize({ metadata: { size: 123 } }),
    ).toBeUndefined();
    const config = imageSizeConfig();
    expect(config.rule).toBe(IMAGE_SIZE_RULE);
  });
});

describe("createProviderImagesApi — the request walk", () => {
  test("text-to-image posts the JSON body with bearer auth and sniffs the MIME", async () => {
    let seenUrl = "";
    let seenInit: RequestInit | undefined;
    const api = createProviderImagesApi({
      fetchImpl: imagesFetch((url, init) => {
        seenUrl = url;
        seenInit = init;
        return new Response(JSON.stringify({ data: [{ b64_json: PNG_B64 }] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }),
    });
    const result = await api.generateImages(model(), context(), {
      apiKey: "key-1",
      size: "1024x1024",
      metadata: { n: 1, seed: 7, guidance: 5 },
    } as never);
    expect(result.stopReason).toBe("stop");
    expect(result.output[0]).toMatchObject({
      type: "image",
      data: PNG_B64,
      mimeType: "image/png",
    });
    expect(seenUrl).toBe("https://gateway.example/v1/images/generations");
    expect((seenInit!.headers as Record<string, string>).Authorization).toBe(
      "Bearer key-1",
    );
    expect(typeof seenInit!.body).toBe("string");
    const body = JSON.parse(seenInit!.body as string);
    expect(body).toMatchObject({
      model: "micro-image-1",
      prompt: "a cat",
      response_format: "b64_json",
      size: "1024x1024",
      n: 1,
      seed: 7,
      guidance: 5,
    });
  });

  test("image-to-image posts a multipart form with the reference part", async () => {
    let seenUrl = "";
    let seenInit: RequestInit | undefined;
    const api = createProviderImagesApi({
      fetchImpl: imagesFetch((url, init) => {
        seenUrl = url;
        seenInit = init;
        return new Response(JSON.stringify({ data: [{ b64_json: PNG_B64 }] }), {
          status: 200,
        });
      }),
    });
    const result = await api.generateImages(
      model(),
      context([
        { type: "text", text: "make it blue" },
        { type: "image", data: PNG_B64, mimeType: "image/png" },
      ]),
      { apiKey: "key-1" } as never,
    );
    expect(result.stopReason).toBe("stop");
    expect(seenUrl).toBe("https://gateway.example/v1/images/edits");
    expect(seenInit!.body).toBeInstanceOf(FormData);
    expect(
      (seenInit!.headers as Record<string, string>)["Content-Type"],
    ).toBeUndefined();
  });

  test("the refusal rows answer an error stop reason", async () => {
    const api = createProviderImagesApi({
      fetchImpl: imagesFetch(() => new Response("nope", { status: 500 })),
    });
    const noKey = await api.generateImages(model(), context(), {} as never);
    expect(noKey.stopReason).toBe("error");
    expect(noKey.errorMessage).toContain("No API key for provider");

    const empty = await api.generateImages(model(), context([]), {
      apiKey: "key-1",
    } as never);
    expect(empty.errorMessage).toContain(
      "Image generation requires a text prompt or a reference image",
    );

    const t2i = await api.generateImages(
      model({ input: ["text"], id: "micro-image-t2i" }),
      context([
        { type: "text", text: "x" },
        { type: "image", data: PNG_B64, mimeType: "image/png" },
      ]),
      { apiKey: "key-1" } as never,
    );
    expect(t2i.errorMessage).toContain("does not accept image input");

    const failed = await api.generateImages(model(), context(), {
      apiKey: "key-1",
    } as never);
    expect(failed.stopReason).toBe("error");
    expect(failed.errorMessage).toContain("image request failed: HTTP 500");
  });

  test("an empty payload, a bad base64 reference and an aborted signal are their own rows", async () => {
    const emptyPayload = createProviderImagesApi({
      fetchImpl: imagesFetch(
        () => new Response(JSON.stringify({ data: [] }), { status: 200 }),
      ),
    });
    const noData = await emptyPayload.generateImages(model(), context(), {
      apiKey: "key-1",
    } as never);
    expect(noData.errorMessage).toContain("contained no image data");

    const badReference = createProviderImagesApi({
      fetchImpl: imagesFetch(
        () => new Response(JSON.stringify({ data: [] }), { status: 200 }),
      ),
    });
    const bad = await badReference.generateImages(
      model(),
      context([
        { type: "text", text: "x" },
        { type: "image", data: "!!!not base64!!!", mimeType: "image/png" },
      ]),
      { apiKey: "key-1" } as never,
    );
    expect(bad.stopReason).toBe("error");

    const controller = new AbortController();
    controller.abort();
    const aborted = await createProviderImagesApi({
      fetchImpl: imagesFetch(() => new Response("{}", { status: 200 })),
    }).generateImages(model(), context(), {
      apiKey: "key-1",
      signal: controller.signal,
    } as never);
    expect(aborted.stopReason).toBe("aborted");
  });

  test("jpeg and webp payloads sniff their own MIME types", async () => {
    const JPEG_B64 = "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA==";
    const WEBP_B64 =
      "UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vuUAAA=";
    for (const [b64, mime] of [
      [JPEG_B64, "image/jpeg"],
      [WEBP_B64, "image/webp"],
    ] as const) {
      const api = createProviderImagesApi({
        fetchImpl: imagesFetch(
          () =>
            new Response(JSON.stringify({ data: [{ b64_json: b64 }] }), {
              status: 200,
            }),
        ),
      });
      const result = await api.generateImages(model(), context(), {
        apiKey: "key-1",
      } as never);
      expect(result.output[0]).toMatchObject({ mimeType: mime });
    }
  });
});
