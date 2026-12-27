/**
 * AC5 — the pi-roam typed images counterpart.
 *
 * A pi-roam provider's worker half generates images through pi-ai's
 * `ProviderImages` contract, typed against the worker's experimental types.
 * The machinery here is provider-parametric: the API id, the canvas envelope
 * and the aspect-ratio table all arrive injected, so no NaN name survives on
 * the core border and a second provider can supply its own envelope without a
 * new knob in `src/core`.
 *
 * RED-first: this suite fails against a tree with no images counterpart and
 * against a tree where `src/core/images.ts` still carries the NaN canvas table.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { defineRoamProviderPlugin } from "../src/pi-roam/index.ts";
import {
  defineProviderImages,
  imageSizeForAspectRatio,
  injectableImageConfig,
  imageSizeRule,
  resolveImageSize,
  sniffImageMimeType,
  validateImageSize,
  type ImageSizeConfig,
} from "../src/pi-roam/images.ts";
import {
  activateProfile,
  imageSizeForAspectRatio as coreImageSizeForAspectRatio,
  setAspectRatioSizes,
  type CoreProfile,
  type ProviderDefinition,
} from "../src/core/index.ts";

const REPO_ROOT = resolve(import.meta.dir, "..");

const acmeProfile: CoreProfile = {
  id: "acme",
  name: "Acme",
  envPrefix: "ACME",
  sidecarPrefix: "acme",
  logTag: "[acme-provider]",
  settingsFile: "acme-provider.json",
  defaultBaseUrl: "https://api.acme.test/v1",
  packageName: "@acme/pi-provider",
  signals: {},
};

const acmeImages: ImageSizeConfig = {
  providerName: "Acme",
  rule: "WIDTHxHEIGHT, each side divisible by 16 and 256-1536, ratio 1:3-3:1",
  aspectRatioSizes: {
    "1:1": "1024x1024",
    "16:9": "1536x864",
  },
  side: { divisibleBy: 16, min: 256, max: 1536 },
  ratio: { min: 1 / 3, max: 3 },
};

function acmeDefinition(
  overrides: Partial<ProviderDefinition> = {},
): ProviderDefinition {
  return {
    profile: acmeProfile,
    auth: "stored-credential-env",
    defaultBaseUrl: "https://api.acme.test/v1",
    apiKeyEnvSuffix: "API_KEY",
    catalog: {
      baseline: [{ id: "acme-chat" }],
      loadBaseline: () => [{ id: "acme-chat" }],
    },
    ...overrides,
  };
}

describe("image size rules over injected config (AC5)", () => {
  test("accepts a canvas inside the injected envelope and rejects a dropped one", () => {
    expect(validateImageSize("1024x1024", acmeImages)).toBe("1024x1024");
    expect(validateImageSize("AUTO", acmeImages)).toBe("auto");
    expect(() => validateImageSize("1027x1008", acmeImages)).toThrow(
      /divisible by 16/,
    );
    expect(() => validateImageSize("208x208", acmeImages)).toThrow(
      /256 and 1536/,
    );
    expect(() => validateImageSize("1536x256", acmeImages)).toThrow(
      /between 1:3-3:1/,
    );
    expect(() => validateImageSize("what", acmeImages)).toThrow(/expect size/);
  });

  test("the failure names the config's provider, never a fixed one", () => {
    expect(() => validateImageSize("1027x1008", acmeImages)).toThrow(
      /Acme image models/,
    );
    const other = { ...acmeImages, providerName: "Other" };
    expect(() => validateImageSize("1027x1008", other)).toThrow(
      /Other image models/,
    );
  });

  test("an aspect ratio resolves through the injected table only", () => {
    expect(imageSizeForAspectRatio("16:9", acmeImages)).toBe("1536x864");
    expect(imageSizeForAspectRatio("32:18", acmeImages)).toBe("1536x864");
    expect(() => imageSizeForAspectRatio("4:3", acmeImages)).toThrow(
      /supported aspectRatio values are 1:1, 16:9/,
    );
    const otherConfig: ImageSizeConfig = {
      ...acmeImages,
      aspectRatioSizes: { "4:3": "1024x768" },
    };
    expect(imageSizeForAspectRatio("4:3", otherConfig)).toBe("1024x768");
    expect(() => imageSizeForAspectRatio("1:1", otherConfig)).toThrow(
      /supported aspectRatio values are 4:3/,
    );
  });

  test("size precedence is size > aspectRatio > metadata.size", () => {
    expect(
      resolveImageSize({ size: "1024x1024", aspectRatio: "16:9" }, acmeImages),
    ).toBe("1024x1024");
    expect(
      resolveImageSize(
        { aspectRatio: "16:9", metadata: { size: "1x1" } },
        acmeImages,
      ),
    ).toBe("1536x864");
    expect(
      resolveImageSize({ metadata: { size: "768x1024" } }, acmeImages),
    ).toBe("768x1024");
    expect(resolveImageSize({}, acmeImages)).toBeUndefined();
  });

  test("the injected config is what a provider builds from its own table", () => {
    const injected = injectableImageConfig({
      providerName: "Acme",
      aspectRatioSizes: { "1:1": "512x512" },
      side: { divisibleBy: 16, min: 256, max: 1536 },
      ratio: { min: 1 / 3, max: 3 },
    });
    expect(injected.rule).toBe(imageSizeRule(injected));
    expect(imageSizeForAspectRatio("1:1", injected)).toBe("512x512");
    expect(() => imageSizeForAspectRatio("4:3", injected)).toThrow(
      /supported aspectRatio values are 1:1/,
    );
  });
});

describe("the core images border names no provider", () => {
  test("src/core/images.ts carries no NaN canvas table", () => {
    const source = readFileSync(
      join(REPO_ROOT, "src", "core", "images.ts"),
      "utf8",
    );
    expect(source).not.toContain("NAN_ASPECT_RATIO_SIZES");
    expect(source).not.toContain("NAN_IMAGE_SIZE_RULE");
  });

  test("the core resolver defaults to an empty table rather than a NaN one", () => {
    activateProfile(acmeProfile);
    setAspectRatioSizes({});
    expect(() => coreImageSizeForAspectRatio("16:9")).toThrow(
      /no aspect ratio; supported aspectRatio values are  \(got/,
    );
    setAspectRatioSizes({ "16:9": "1536x864" });
    expect(coreImageSizeForAspectRatio("16:9")).toBe("1536x864");
    setAspectRatioSizes({});
  });
});

describe("the typed images counterpart (AC5)", () => {
  test("the worker api is typed against pi-ai's ProviderImages contract", () => {
    const api = defineProviderImages({
      apiId: "acme-images",
      config: { ...acmeImages, providerName: "Acme" },
    });
    expect(typeof api.generateImages).toBe("function");
    expect(api.apiId).toBe("acme-images");
  });

  test("the counterpart sniffs a mime type from base64 magic bytes", () => {
    expect(sniffImageMimeType("iVBORw0KGgoAAAANSUhEUg")).toBe("image/png");
    expect(sniffImageMimeType("/9j/4AAQSkZJRg")).toBe("image/jpeg");
    expect(sniffImageMimeType("UklGRl9vT19XRUJQ")).toBe("image/webp");
    expect(sniffImageMimeType("not-base64-at-all!!!")).toBe("image/png");
  });

  test("the counterpart never throws: an unauthenticated call answers an error", async () => {
    const api = defineProviderImages({
      apiId: "acme-images",
      config: acmeImages,
      fetchImpl: (() => {
        throw new Error("must not be called without a key");
      }) as unknown as typeof fetch,
    });
    const answer = await api.generateImages(
      {
        id: "acme-image-1",
        name: "Acme Image 1",
        type: "image",
        api: "acme-images",
        provider: "acme",
        baseUrl: "https://api.acme.test/v1",
        input: ["text"],
        output: ["image"],
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      },
      { input: [{ type: "text", text: "a cat" }] },
      {},
    );
    expect(answer.stopReason).toBe("error");
    expect(answer.errorMessage).toContain("No API key");
    expect(answer.output).toEqual([]);
  });
});

describe("the wire-up kit carries the images facet", () => {
  test("the kit names the images facet from the plugin identity", () => {
    const kit = defineRoamProviderPlugin(acmeProfile, acmeDefinition());
    expect(kit.names.images).toBe("acme.images");
  });
});

const PNG_B64 = "iVBORw0KGgoAAAANSUhEUg";

const imageModel = (overrides: Record<string, unknown> = {}) => ({
  id: "acme-image-1",
  type: "image" as const,
  name: "Acme Image 1",
  api: "acme-images",
  provider: "acme",
  baseUrl: "https://api.acme.test/v1/",
  input: ["text", "image"],
  output: ["image"],
  headers: { "X-Model": "yes" },
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  ...overrides,
});

function jsonImageResponse(b64 = PNG_B64, status = 200): Response {
  return new Response(JSON.stringify({ data: [{ b64_json: b64 }] }), {
    status,
  });
}

describe("the images generation path over an injected fetch", () => {
  test("text generation sends the JSON body with size and metadata options", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const api = defineProviderImages({
      apiId: "acme-images",
      config: acmeImages,
      timeoutMs: 5_000,
      fetchImpl: (async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return jsonImageResponse();
      }) as unknown as typeof fetch,
    });

    const answer = await api.generateImages(
      imageModel() as never,
      { input: [{ type: "text", text: "  a cat  " }] },
      {
        apiKey: "sk-test",
        headers: {
          "X-Caller": "1",
          Authorization: "Bearer evil",
          "X-Skip": null,
        },
        size: "1024x1024",
        metadata: { n: 2, seed: 7, guidance: 5.5, ignored: "no" },
      },
    );

    expect(answer.stopReason).toBe("stop");
    expect(answer.output).toEqual([
      { type: "image", data: PNG_B64, mimeType: "image/png" },
    ]);
    expect(answer.api).toBe("acme-images");
    expect(answer.provider).toBe("acme");
    expect(answer.model).toBe("acme-image-1");
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("https://api.acme.test/v1/images/generations");
    const init = calls[0]!.init;
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({
      "X-Model": "yes",
      "X-Caller": "1",
      Authorization: "Bearer sk-test",
      "Content-Type": "application/json",
    });
    expect(JSON.parse(String(init.body))).toEqual({
      model: "acme-image-1",
      prompt: "a cat",
      response_format: "b64_json",
      size: "1024x1024",
      n: 2,
      seed: 7,
      guidance: 5.5,
    });
    expect(init.signal).toBeDefined();
  });

  test("reference images take the multipart edits endpoint", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const api = defineProviderImages({
      apiId: "acme-images",
      config: acmeImages,
      fetchImpl: (async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return jsonImageResponse();
      }) as unknown as typeof fetch,
    });

    const answer = await api.generateImages(
      imageModel() as never,
      {
        input: [
          { type: "text", text: "make it blue" },
          { type: "image", data: PNG_B64, mimeType: "image/png" },
        ],
      },
      { apiKey: "sk-test", aspectRatio: "16:9" },
    );

    expect(answer.stopReason).toBe("stop");
    expect(calls[0]?.url).toBe("https://api.acme.test/v1/images/edits");
    const init = calls[0]!.init;
    const headers = init.headers as Record<string, string>;
    expect(headers["Content-Type"]).toBeUndefined();
    const form = init.body as FormData;
    expect(form.get("model")).toBe("acme-image-1");
    expect(form.get("prompt")).toBe("make it blue");
    expect(form.get("response_format")).toBe("b64_json");
    expect(form.get("size")).toBe("1536x864");
    expect(form.getAll("image[]")).toHaveLength(1);
  });

  test("refuses missing prompt, model image-input mismatch and invalid reference base64", async () => {
    let fetched = 0;
    const api = defineProviderImages({
      apiId: "acme-images",
      config: acmeImages,
      fetchImpl: (async () => {
        fetched++;
        return jsonImageResponse();
      }) as unknown as typeof fetch,
    });

    const noPrompt = await api.generateImages(
      imageModel() as never,
      { input: [] },
      { apiKey: "sk-test" },
    );
    expect(noPrompt.stopReason).toBe("error");
    expect(noPrompt.errorMessage).toContain(
      "requires a text prompt or a reference image",
    );

    const textOnlyModel = await api.generateImages(
      imageModel({ input: ["text"] }) as never,
      {
        input: [
          { type: "text", text: "edit" },
          { type: "image", data: PNG_B64, mimeType: "image/png" },
        ],
      },
      { apiKey: "sk-test" },
    );
    expect(textOnlyModel.stopReason).toBe("error");
    expect(textOnlyModel.errorMessage).toContain("does not accept image input");

    const badImage = await api.generateImages(
      imageModel() as never,
      {
        input: [
          { type: "text", text: "edit" },
          { type: "image", data: "not base64 !!!", mimeType: "image/png" },
        ],
      },
      { apiKey: "sk-test" },
    );
    expect(badImage.stopReason).toBe("error");
    expect(badImage.output).toEqual([]);
    expect(fetched).toBe(0);
  });

  test("surfaces transport, HTTP and empty-data failures without throwing", async () => {
    const transport = defineProviderImages({
      apiId: "acme-images",
      config: acmeImages,
      fetchImpl: (async () => {
        throw new Error("socket hang up");
      }) as unknown as typeof fetch,
    });
    const transportAnswer = await transport.generateImages(
      imageModel() as never,
      { input: [{ type: "text", text: "x" }] },
      { apiKey: "sk-test" },
    );
    expect(transportAnswer.stopReason).toBe("error");
    expect(transportAnswer.errorMessage).toContain("socket hang up");

    const http = defineProviderImages({
      apiId: "acme-images",
      config: acmeImages,
      providerLabel: "Labeled",
      fetchImpl: (async () =>
        new Response("gateway said no", {
          status: 503,
        })) as unknown as typeof fetch,
    });
    const httpAnswer = await http.generateImages(
      imageModel() as never,
      { input: [{ type: "text", text: "x" }] },
      { apiKey: "sk-test" },
    );
    expect(httpAnswer.stopReason).toBe("error");
    expect(httpAnswer.errorMessage).toBe(
      "Labeled image request failed: HTTP 503 gateway said no",
    );

    const silentHttp = defineProviderImages({
      apiId: "acme-images",
      config: acmeImages,
      fetchImpl: (async () =>
        ({
          ok: false,
          status: 502,
          text: async () => {
            throw new Error("unreadable body");
          },
        }) as unknown as Response) as unknown as typeof fetch,
    });
    const silentAnswer = await silentHttp.generateImages(
      imageModel() as never,
      { input: [{ type: "text", text: "x" }] },
      { apiKey: "sk-test" },
    );
    expect(silentAnswer.stopReason).toBe("error");
    expect(silentAnswer.errorMessage).toBe(
      "Acme image request failed: HTTP 502",
    );

    const empty = defineProviderImages({
      apiId: "acme-images",
      config: acmeImages,
      fetchImpl: (async () =>
        new Response(JSON.stringify({ data: [{ b64_json: "" }, {}] }), {
          status: 200,
        })) as unknown as typeof fetch,
    });
    const emptyAnswer = await empty.generateImages(
      imageModel() as never,
      { input: [{ type: "text", text: "x" }] },
      { apiKey: "sk-test" },
    );
    expect(emptyAnswer.stopReason).toBe("error");
    expect(emptyAnswer.errorMessage).toContain("contained no image data");
  });

  test("a caller signal combines with the configured timeout and unknown magic falls back to png", async () => {
    const calls: RequestInit[] = [];
    const api = defineProviderImages({
      apiId: "acme-images",
      config: acmeImages,
      timeoutMs: 5_000,
      fetchImpl: (async (_url: string, init: RequestInit) => {
        calls.push(init);
        return jsonImageResponse();
      }) as unknown as typeof fetch,
    });
    const controller = new AbortController();
    const answer = await api.generateImages(
      imageModel() as never,
      { input: [{ type: "text", text: "x" }] },
      { apiKey: "sk-test", signal: controller.signal },
    );
    expect(answer.stopReason).toBe("stop");
    expect(calls[0]?.signal).toBeInstanceOf(AbortSignal);

    const plainSignalApi = defineProviderImages({
      apiId: "acme-images",
      config: acmeImages,
      fetchImpl: (async (_url: string, init: RequestInit) => {
        calls.push(init);
        return jsonImageResponse();
      }) as unknown as typeof fetch,
    });
    await plainSignalApi.generateImages(
      imageModel() as never,
      { input: [{ type: "text", text: "y" }] },
      { apiKey: "sk-test", signal: controller.signal },
    );
    expect(calls[1]?.signal).toBe(controller.signal);

    expect(sniffImageMimeType("AAAAAAAAAAAA")).toBe("image/png");
  });

  test("aborted calls answer stopReason aborted and a non-Error rejection stringifies", async () => {
    const controller = new AbortController();
    controller.abort();
    const api = defineProviderImages({
      apiId: "acme-images",
      config: acmeImages,
      fetchImpl: (async () => {
        throw "aborted";
      }) as unknown as typeof fetch,
    });
    const answer = await api.generateImages(
      imageModel() as never,
      { input: [{ type: "text", text: "x" }] },
      { apiKey: "sk-test", signal: controller.signal },
    );
    expect(answer.stopReason).toBe("aborted");
    expect(answer.errorMessage).toBe("aborted");
  });
});

describe("the size and ratio validators reject every out-of-envelope shape", () => {
  test("validateImageSize refuses non-strings, malformed sizes and broken limits", () => {
    expect(() =>
      validateImageSize(42 as unknown as string, acmeImages),
    ).toThrow(/got 42/);
    expect(validateImageSize(" AUTO ", acmeImages)).toBe("auto");
    expect(() => validateImageSize("huge", acmeImages)).toThrow(
      /expect size WIDTHxHEIGHT/,
    );
    expect(() => validateImageSize("1000x1000", acmeImages)).toThrow(
      /divisible by 16/,
    );
    expect(() => validateImageSize("64x64", acmeImages)).toThrow(
      /between 256 and 1536/,
    );
    expect(() => validateImageSize("2048x2048", acmeImages)).toThrow(
      /between 256 and 1536/,
    );
    expect(() => validateImageSize("256x1536", acmeImages)).toThrow(
      /aspect ratio between 1:3-3:1/,
    );
    expect(() => validateImageSize("1536x256", acmeImages)).toThrow(
      /aspect ratio between 1:3-3:1/,
    );
    expect(validateImageSize("512x512", acmeImages)).toBe("512x512");
  });

  test("imageSizeForAspectRatio refuses non-strings, unknown ratios and zero sides", () => {
    expect(() =>
      imageSizeForAspectRatio(16 as unknown as string, acmeImages),
    ).toThrow(/got 16/);
    expect(() => imageSizeForAspectRatio("4:3", acmeImages)).toThrow(
      /supported aspectRatio values are 1:1, 16:9/,
    );
    expect(() => imageSizeForAspectRatio("0:9", acmeImages)).toThrow(
      /take no aspect ratio/,
    );
    expect(imageSizeForAspectRatio("32/18", acmeImages)).toBe("1536x864");
  });

  test("resolveImageSize answers undefined for empty options and metadata", () => {
    expect(resolveImageSize(undefined, acmeImages)).toBeUndefined();
    expect(resolveImageSize({}, acmeImages)).toBeUndefined();
    expect(resolveImageSize({ metadata: null }, acmeImages)).toBeUndefined();
    expect(
      resolveImageSize({ metadata: { size: "  " } }, acmeImages),
    ).toBeUndefined();
    expect(
      resolveImageSize({ metadata: { size: "512x512" } }, acmeImages),
    ).toBe("512x512");
  });

  test("imageSizeRule spells non-canonical ratio bounds through its fallback", () => {
    expect(
      imageSizeRule({
        side: { divisibleBy: 8, min: 64, max: 1024 },
        ratio: { min: 0.5, max: 2.5 },
      }),
    ).toBe("WIDTHxHEIGHT, each side divisible by 8 and 64-1024, ratio 1:2-3:1");
  });
});
