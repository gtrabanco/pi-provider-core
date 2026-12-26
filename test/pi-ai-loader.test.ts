/**
 * pi-ai loader micro-tests (unit 13, P12 / AC9 coverage).
 *
 * Chain paths covered (src/core/pi-ai-loader.ts — the host-anchored
 * resolution of pi-ai's streaming factories: the bare root first, then the
 * host-resolved package root's lazy entry, then compat; failure is loud):
 *   - `openAICompletionsApiFrom` / `openAIResponsesApiFrom`: the export
 *     extraction and its non-object rows;
 *   - `hostAnchorUrl`: a real entry path to a `file://` URL and the empty row;
 *   - `resolvePiAiSpecifier`: the anchored path (a resolved URL wins, an
 *     anchored throw/empty throws the anchored error) and the unanchored path
 *     (the warning, the resolver answer, the fallback row);
 *   - `resolveOpenAICompletionsApi`: the root-export fast path, the anchored
 *     candidate walk (`api/openai-completions.lazy.js` then `compat.js`), the
 *     escape guard, the missing-resolver row, the resolve failure row and the
 *     exhaustive loud error;
 *   - `resolveOpenAIResponsesApi`: the same contract for the responses twin;
 *   - `PiAiStreamingApiResolutionError`: the fields it carries.
 *
 * Error taxonomy declared:
 *   4xx — not applicable: this is a module-resolution path, no request is
 *         made here;
 *   5xx — not applicable, same reason;
 *   timeout — not applicable: no timer on this path;
 *   partial stream — not applicable: no stream body is read; the loud
 *         `PiAiStreamingApiResolutionError` is the local failure shape.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  OPENAI_COMPLETIONS_FACTORY_EXPORT,
  OPENAI_RESPONSES_FACTORY_EXPORT,
  PI_AI_PACKAGE_SPECIFIER,
  PiAiStreamingApiResolutionError,
  hostAnchorUrl,
  openAICompletionsApiFrom,
  openAIResponsesApiFrom,
  resolveOpenAICompletionsApi,
  resolveOpenAIResponsesApi,
  resolvePiAiSpecifier,
  type PiAiLoaderHost,
} from "../src/core/pi-ai-loader.ts";
import { activateProfile, deactivateProfile } from "../src/core/profile.ts";
import { dummyProfile } from "./helpers/index.ts";

const PROFILE = dummyProfile({ id: "micro", envPrefix: "MICRO" });

beforeEach(() => activateProfile(PROFILE));
afterEach(() => deactivateProfile());

function factory() {
  // The loader binds a FACTORY: the module namespace must export a function
  // returning the streams object, not the streams object itself.
  return (() => ({
    stream: () => undefined,
    streamSimple: () => undefined,
  })) as never;
}

describe("the export extractors", () => {
  test("a factory export is picked and a non-function is not", () => {
    const value = factory();
    expect(
      openAICompletionsApiFrom({ [OPENAI_COMPLETIONS_FACTORY_EXPORT]: value }),
    ).toBe(value);
    expect(openAICompletionsApiFrom({})).toBeUndefined();
    expect(openAICompletionsApiFrom(null)).toBeUndefined();
    expect(openAICompletionsApiFrom("nope")).toBeUndefined();
    expect(
      openAIResponsesApiFrom({ [OPENAI_RESPONSES_FACTORY_EXPORT]: value }),
    ).toBe(value);
    expect(openAIResponsesApiFrom({})).toBeUndefined();
    expect(openAIResponsesApiFrom(undefined)).toBeUndefined();
  });

  test("hostAnchorUrl turns an entry path into a file URL", () => {
    expect(hostAnchorUrl("/usr/bin/sessiond.js")).toBe(
      "file:///usr/bin/sessiond.js",
    );
    expect(hostAnchorUrl(undefined)).toBeUndefined();
    expect(hostAnchorUrl("")).toBeUndefined();
  });
});

describe("resolvePiAiSpecifier — anchored and unanchored", () => {
  test("an anchored resolution returns the resolved URL", () => {
    expect(
      resolvePiAiSpecifier("@earendil-works/pi-ai", {
        anchorUrl: "file:///host/sessiond.js",
        resolve: (specifier, parent) => {
          expect(parent).toBe("file:///host/sessiond.js");
          return `file:///host/node_modules/${specifier}/index.js`;
        },
      }),
    ).toBe("file:///host/node_modules/@earendil-works/pi-ai/index.js");
  });

  test("an anchored miss throws the anchored error instead of retrying", () => {
    expect(() =>
      resolvePiAiSpecifier("@earendil-works/pi-ai", {
        anchorUrl: "file:///host/sessiond.js",
        resolve: () => {
          throw new Error("not found");
        },
      }),
    ).toThrow(PiAiStreamingApiResolutionError);
    expect(() =>
      resolvePiAiSpecifier("@earendil-works/pi-ai", {
        anchorUrl: "file:///host/sessiond.js",
        resolve: () => "",
      }),
    ).toThrow(PiAiStreamingApiResolutionError);
  });

  test("an unanchored resolution warns once and reads the only tree it can", () => {
    const warnings: string[] = [];
    const resolved = resolvePiAiSpecifier("@earendil-works/pi-ai", {
      warn: (message) => warnings.push(message),
      resolve: () => "file:///ext/node_modules/@earendil-works/pi-ai/index.js",
    });
    expect(resolved).toBe(
      "file:///ext/node_modules/@earendil-works/pi-ai/index.js",
    );
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("No host entrypoint anchor");

    const viaFallback = resolvePiAiSpecifier("@earendil-works/pi-ai", {
      warn: () => undefined,
      resolve: () => {
        throw new Error("no resolver");
      },
      fallback: (specifier) => `cjs:${specifier}`,
    });
    expect(viaFallback).toBe("cjs:@earendil-works/pi-ai");
  });
});

describe("resolveOpenAICompletionsApi — the candidate walk", () => {
  test("the root export wins without any resolution", async () => {
    const value = factory();
    const host: PiAiLoaderHost = {
      namespace: { [OPENAI_COMPLETIONS_FACTORY_EXPORT]: value },
      importModule: async () => ({}),
    };
    expect(await resolveOpenAICompletionsApi(host)).toBe(value);
  });

  test("the lazy entry resolves through the host anchor", async () => {
    const value = factory();
    const imported: string[] = [];
    const host: PiAiLoaderHost = {
      namespace: {},
      resolveSpecifier: () =>
        "file:///host/node_modules/@earendil-works/pi-ai/index.js",
      importModule: async (url) => {
        imported.push(url);
        return { [OPENAI_COMPLETIONS_FACTORY_EXPORT]: value };
      },
    };
    expect(await resolveOpenAICompletionsApi(host)).toBe(value);
    expect(imported[0]).toContain("api/openai-completions.lazy.js");
  });

  test("the compat fallback answers when the lazy entry has no factory", async () => {
    const value = factory();
    const imported: string[] = [];
    const host: PiAiLoaderHost = {
      namespace: {},
      resolveSpecifier: () =>
        "file:///host/node_modules/@earendil-works/pi-ai/index.js",
      importModule: async (url) => {
        imported.push(url);
        return url.endsWith("compat.js")
          ? { [OPENAI_COMPLETIONS_FACTORY_EXPORT]: value }
          : {};
      },
    };
    expect(await resolveOpenAICompletionsApi(host)).toBe(value);
    expect(imported).toHaveLength(2);
  });

  test("a missing resolver, a failed resolve and an exhausted walk all throw loud errors", async () => {
    await expect(
      resolveOpenAICompletionsApi({
        namespace: {},
        importModule: async () => ({}),
      }),
    ).rejects.toThrow(PiAiStreamingApiResolutionError);
    await expect(
      resolveOpenAICompletionsApi({
        namespace: {},
        resolveSpecifier: () => {
          throw new Error("boom");
        },
        importModule: async () => ({}),
      }),
    ).rejects.toThrow(PiAiStreamingApiResolutionError);
    await expect(
      resolveOpenAICompletionsApi({
        namespace: {},
        resolveSpecifier: () => "",
        importModule: async () => ({}),
      }),
    ).rejects.toThrow(PiAiStreamingApiResolutionError);
    await expect(
      resolveOpenAICompletionsApi({
        namespace: {},
        resolveSpecifier: () =>
          "file:///host/node_modules/@earendil-works/pi-ai/index.js",
        importModule: async () => {
          throw new Error("cannot import");
        },
      }),
    ).rejects.toThrow(PiAiStreamingApiResolutionError);
  });

  test("a resolver typed error is re-thrown with its own diagnosis", async () => {
    const typed = new PiAiStreamingApiResolutionError("anchored failure", {
      anchorUrl: "file:///host/sessiond.js",
    });
    await expect(
      resolveOpenAICompletionsApi({
        namespace: {},
        resolveSpecifier: () => {
          throw typed;
        },
        importModule: async () => ({}),
      }),
    ).rejects.toBe(typed);
  });

  test("a candidate that escapes the resolved package root is refused", async () => {
    await expect(
      resolveOpenAICompletionsApi({
        namespace: {},
        resolveSpecifier: () =>
          "file:///host/node_modules/@earendil-works/pi-ai",
        importModule: async () => ({}),
      }),
    ).rejects.toThrow(PiAiStreamingApiResolutionError);
  });
});

describe("resolveOpenAIResponsesApi — the twin contract", () => {
  test("the root export wins and the responses lazy entry is tried first", async () => {
    const value = factory();
    expect(
      await resolveOpenAIResponsesApi({
        namespace: { [OPENAI_RESPONSES_FACTORY_EXPORT]: value },
        importModule: async () => ({}),
      }),
    ).toBe(value);
    const imported: string[] = [];
    expect(
      await resolveOpenAIResponsesApi({
        namespace: {},
        resolveSpecifier: () =>
          "file:///host/node_modules/@earendil-works/pi-ai/index.js",
        importModule: async (url) => {
          imported.push(url);
          return { [OPENAI_RESPONSES_FACTORY_EXPORT]: value };
        },
      }),
    ).toBe(value);
    expect(imported[0]).toContain("api/openai-responses.lazy.js");
  });

  test("an exhausted responses walk throws loud", async () => {
    await expect(
      resolveOpenAIResponsesApi({
        namespace: {},
        importModule: async () => ({}),
      }),
    ).rejects.toThrow(PiAiStreamingApiResolutionError);
    await expect(
      resolveOpenAIResponsesApi({
        namespace: {},
        resolveSpecifier: () =>
          "file:///host/node_modules/@earendil-works/pi-ai/index.js",
        importModule: async () => ({}),
      }),
    ).rejects.toThrow(PiAiStreamingApiResolutionError);
  });
});

describe("PiAiStreamingApiResolutionError", () => {
  test("it carries the root, the attempted URLs and the anchor", () => {
    const error = new PiAiStreamingApiResolutionError("message", {
      resolvedRootUrl: "file:///root",
      attemptedUrls: ["file:///root/a.js"],
      anchorUrl: "file:///host/sessiond.js",
    });
    expect(error.name).toBe("PiAiStreamingApiResolutionError");
    expect(error.resolvedRootUrl).toBe("file:///root");
    expect(error.attemptedUrls).toEqual(["file:///root/a.js"]);
    expect(error.anchorUrl).toBe("file:///host/sessiond.js");
    const bare = new PiAiStreamingApiResolutionError("message");
    expect(bare.attemptedUrls).toEqual([]);
    expect(PI_AI_PACKAGE_SPECIFIER).toBe("@earendil-works/pi-ai");
  });
});
