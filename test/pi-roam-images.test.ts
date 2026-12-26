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
