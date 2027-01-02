/**
 * Issue #59 (S3): the image API id is provider data. The core keeps the
 * derived vehicle `imageApiId()` and lets the active profile declare its own
 * id via `CoreProfile.imagesApiId`; declaration wins over the historical
 * `<id>-images` derivation.
 */

import { afterEach, describe, expect, test } from "bun:test";
import {
  baselineImageModels,
  imageApiId,
  setImageModels,
} from "../src/core/images.ts";
import {
  activateProfile,
  deactivateProfile,
  type CoreProfile,
} from "../src/core/profile.ts";
import { dummyProfile } from "./helpers/index.ts";

const BASE = dummyProfile({ id: "Acme" });
const SOURCE = { providerId: "acme", baseUrl: "https://acme.example/v1" };

function profile(overrides: Partial<CoreProfile> = {}): CoreProfile {
  return { ...BASE, ...overrides };
}

afterEach(() => {
  setImageModels([]);
  deactivateProfile();
});

describe("imageApiId — declared profile id beats the derived default", () => {
  test("without a declaration the id derives as <id>-images (lowercased)", () => {
    activateProfile(profile());
    expect(imageApiId()).toBe("acme-images");
  });

  test("a declared imagesApiId wins and is trimmed", () => {
    activateProfile(profile({ imagesApiId: "  acme-custom-images  " }));
    expect(imageApiId()).toBe("acme-custom-images");
  });

  test("blank or empty declarations fall back to the derived id", () => {
    activateProfile(profile({ imagesApiId: "" }));
    expect(imageApiId()).toBe("acme-images");
    activateProfile(profile({ imagesApiId: "   " }));
    expect(imageApiId()).toBe("acme-images");
  });

  test("the baseline image model carries the declared API id", () => {
    activateProfile(profile({ imagesApiId: "acme-custom-images" }));
    setImageModels([
      {
        id: "acme-image-1",
        name: "Acme Image 1",
        input: ["text", "image"],
        output: ["image"],
        notes: ["test fixture"],
      },
    ]);
    const baseline = baselineImageModels(SOURCE);
    expect(baseline).toHaveLength(1);
    expect(baseline[0]?.api).toBe("acme-custom-images");
  });
});
