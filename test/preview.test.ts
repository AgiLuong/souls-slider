import { describe, expect, it } from "vitest";
import { BASE_VERTICES, deformMesh, previewCoverage } from "../src/preview/deform.js";
import { eldenRingProfile } from "../src/profiles/elden-ring.js";
import type { GameProfile } from "../src/types.js";
import { formatJson, formatText } from "../web/format.js";
import type { TranslationResult } from "../src/types.js";

const neutral: Record<string, number> = Object.fromEntries(
  eldenRingProfile.sliders.map((s) => [s.id, (s.min + s.max) / 2]),
);
const x = (pos: Float32Array, v: number) => pos[v * 3]!;
const y = (pos: Float32Array, v: number) => pos[v * 3 + 1]!;
const z = (pos: Float32Array, v: number) => pos[v * 3 + 2]!;

describe("deformMesh (Elden Ring preview)", () => {
  it("neutral sliders = identity (base mesh unchanged)", () => {
    const pos = deformMesh(eldenRingProfile, neutral);
    expect(pos.length).toBe(BASE_VERTICES.length);
    for (let i = 0; i < pos.length; i++) {
      expect(Math.abs(pos[i]! - BASE_VERTICES[i]!)).toBeLessThan(1e-6);
    }
  });

  it("missing values are treated as neutral", () => {
    const pos = deformMesh(eldenRingProfile, {});
    for (let i = 0; i < pos.length; i++) {
      expect(Math.abs(pos[i]! - BASE_VERTICES[i]!)).toBeLessThan(1e-6);
    }
  });

  it("higher jawWidth widens the jaw, lower narrows it", () => {
    const wide = deformMesh(eldenRingProfile, { ...neutral, jawWidth: 255 });
    const narrow = deformMesh(eldenRingProfile, { ...neutral, jawWidth: 0 });
    // jaw angle landmarks 172 (subject right, x<0) and 397 (x>0)
    expect(Math.abs(x(wide, 172))).toBeGreaterThan(Math.abs(BASE_VERTICES[172 * 3]!));
    expect(Math.abs(x(wide, 397))).toBeGreaterThan(Math.abs(BASE_VERTICES[397 * 3]!));
    expect(Math.abs(x(narrow, 172))).toBeLessThan(Math.abs(BASE_VERTICES[172 * 3]!));
    expect(Math.abs(x(narrow, 397))).toBeLessThan(Math.abs(BASE_VERTICES[397 * 3]!));
  });

  it("higher eyeSpacing moves eyes apart", () => {
    const wide = deformMesh(eldenRingProfile, { ...neutral, eyeSpacing: 255 });
    const gap = (p: Float32Array) => x(p, 362) - x(p, 133); // inner corners
    expect(gap(wide)).toBeGreaterThan(gap(deformMesh(eldenRingProfile, neutral)));
  });

  it("deformation is monotonic in slider value", () => {
    const chinY = [0, 64, 128, 192, 255].map(
      (v) => y(deformMesh(eldenRingProfile, { ...neutral, chinLength: v }), 152),
    );
    for (let i = 1; i < chinY.length; i++) {
      expect(chinY[i]!).toBeLessThan(chinY[i - 1]!); // longer chin = lower
    }
  });

  it("depth sliders protrude: noseProtrusion moves nose tip forward", () => {
    const out = deformMesh(eldenRingProfile, { ...neutral, noseProtrusion: 255 });
    expect(z(out, 1)).toBeGreaterThan(BASE_VERTICES[1 * 3 + 2]! + 0.5);
  });

  it("most Elden Ring sliders deform the preview; picker/template don't", () => {
    const { deforming, notDeforming } = previewCoverage(eldenRingProfile);
    expect(deforming.length).toBeGreaterThanOrEqual(55);
    expect(notDeforming).toContain("boneStructure");
    expect(deforming).toContain("jawWidth");
    expect(deforming).toContain("eyeSpacing");
  });
});

describe("preview framework: throwaway game profile", () => {
  const throwaway: GameProfile = {
    id: "throwaway-souls",
    name: "Throwaway Souls",
    sliders: [
      { id: "bigChin", name: "Big Chin", group: "Chin", kind: "slider", min: 0, max: 255, defaultValue: 128 },
      { id: "unused", name: "Unused", group: "Chin", kind: "slider", min: 0, max: 255, defaultValue: 128 },
    ],
    mapping: {
      bigChin: { type: "default", reason: "test" },
      unused: { type: "default", reason: "test" },
    },
    schemaSource: "test",
    preview: {
      deformations: {
        bigChin: [
          { region: [152], axis: "y", mode: "shift", amount: -2, sigma: 2 },
        ],
      },
    },
  };

  it("a new game only declares ops; engine deforms without renderer edits", () => {
    const pos = deformMesh(throwaway, { bigChin: 255, unused: 255 });
    expect(y(pos, 152)).toBeLessThan(BASE_VERTICES[152 * 3 + 1]! - 1.5);
    expect(previewCoverage(throwaway)).toEqual({
      deforming: ["bigChin"],
      notDeforming: ["unused"],
    });
  });

  it("profile without preview spec deforms nothing", () => {
    const { preview: _drop, ...noPreview } = throwaway;
    const pos = deformMesh(noPreview, { bigChin: 255 });
    expect(y(pos, 152)).toBeCloseTo(BASE_VERTICES[152 * 3 + 1]!, 6);
  });
});

describe("tweaked values in export", () => {
  const result: TranslationResult = {
    game: "elden-ring",
    coverage: 0.61,
    warnings: [],
    ratios: {},
    sliders: [
      {
        id: "jawWidth", name: "Jaw Width", group: "Face Structure > Jaw",
        kind: "slider", value: 150, confidence: 0.8, status: "mapped",
      },
    ],
  };

  it("formatText exports tweaked value marked, generated otherwise", () => {
    expect(formatText(result, "Elden Ring")).toContain("Jaw Width: 150");
    const tweaked = formatText(result, "Elden Ring", { jawWidth: 180 });
    expect(tweaked).toContain("Jaw Width: 180 †");
    expect(tweaked).toContain("1 value(s) tweaked");
  });

  it("formatJson carries generatedValue + delta for tweaks", () => {
    const parsed = JSON.parse(formatJson(result, { jawWidth: 180 }));
    expect(parsed.sliders[0].value).toBe(180);
    expect(parsed.sliders[0].generatedValue).toBe(150);
    expect(parsed.sliders[0].delta).toBe(30);
    const clean = JSON.parse(formatJson(result));
    expect(clean.sliders[0].generatedValue).toBeUndefined();
  });
});
