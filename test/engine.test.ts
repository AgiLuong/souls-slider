import { describe, expect, it } from "vitest";
import {
  getProfile,
  listProfiles,
  registerProfile,
  translate,
  translateRatios,
  validateProfile,
} from "../src/engine.js";
import { eldenRingProfile } from "../src/profiles/elden-ring.js";
import "../src/profiles/index.js";
import { syntheticFace } from "../src/eval/synthetic.js";
import type { GameProfile } from "../src/types.js";
import gallery from "../data/playableme-gallery.json";

describe("Elden Ring profile schema", () => {
  it("has 61 controls (1 picker + 60 sliders) in creator order", () => {
    expect(eldenRingProfile.sliders).toHaveLength(61);
    expect(eldenRingProfile.sliders[0]!.id).toBe("boneStructure");
    expect(eldenRingProfile.sliders[0]!.kind).toBe("picker");
    expect(eldenRingProfile.sliders.filter((s) => s.kind === "slider")).toHaveLength(60);
    expect(eldenRingProfile.sliders.at(-1)!.id).toBe("jawContour");
  });

  it("passes structural validation (every slider mapped or defaulted with reason)", () => {
    expect(validateProfile(eldenRingProfile)).toEqual([]);
  });

  it("schema ids exactly match published PlayableMe gallery slider sets", () => {
    const schemaIds = new Set(eldenRingProfile.sliders.map((s) => s.id));
    for (const face of gallery.faces) {
      expect(new Set(Object.keys(face.sliders))).toEqual(schemaIds);
      for (const v of Object.values(face.sliders)) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(255);
      }
    }
  });

  it("maps a majority of sliders from photo ratios", () => {
    const mapped = Object.values(eldenRingProfile.mapping).filter(
      (m) => m.type === "curve",
    ).length;
    expect(mapped).toBeGreaterThanOrEqual(30);
  });
});

describe("translation pipeline", () => {
  it("landmarks -> 61 slider results, all in range, coverage reported", () => {
    const result = translate(syntheticFace(), eldenRingProfile);
    expect(result.sliders).toHaveLength(61);
    for (const s of result.sliders) {
      expect(s.value).toBeGreaterThanOrEqual(0);
      expect(s.value).toBeLessThanOrEqual(255);
      expect(s.confidence).toBeGreaterThan(0);
      expect(s.confidence).toBeLessThanOrEqual(1);
      if (s.status === "defaulted") expect(s.reason).toBeTruthy();
    }
    expect(result.coverage).toBeGreaterThan(0.5);
    expect(result.coverage).toBeLessThan(1);
  });

  it("wider eye spacing -> higher Eye Spacing slider (direction sanity)", () => {
    const narrow = translate(syntheticFace({ eyeSpacingRatio: 0.18 }), eldenRingProfile);
    const wide = translate(syntheticFace({ eyeSpacingRatio: 0.3 }), eldenRingProfile);
    const get = (r: typeof narrow) => r.sliders.find((s) => s.id === "eyeSpacing")!.value;
    expect(get(wide)).toBeGreaterThan(get(narrow));
  });

  it("longer face -> higher Vert. Face Ratio, lower Horiz. Face Ratio", () => {
    const round = translate(syntheticFace({ faceAspect: 1.12 }), eldenRingProfile);
    const long = translate(syntheticFace({ faceAspect: 1.52 }), eldenRingProfile);
    const get = (r: typeof round, id: string) => r.sliders.find((s) => s.id === id)!.value;
    expect(get(long, "vertFaceRatio")).toBeGreaterThan(get(round, "vertFaceRatio"));
    expect(get(long, "horizFaceRatio")).toBeLessThan(get(round, "horizFaceRatio"));
  });

  it("missing ratio defaults the slider with a warning, never crashes", () => {
    const result = translateRatios({}, eldenRingProfile);
    expect(result.sliders).toHaveLength(61);
    expect(result.warnings.length).toBeGreaterThan(0);
  });
});

describe("framework: adding a game is one profile module + registry entry", () => {
  it("throwaway profile runs end-to-end with zero engine changes", () => {
    const throwaway: GameProfile = {
      id: "throwaway-test-game",
      name: "Throwaway",
      schemaSource: "test",
      sliders: [
        {
          id: "jaw",
          name: "Jaw",
          group: "Face",
          kind: "slider",
          min: 0,
          max: 255,
          defaultValue: 128,
        },
        {
          id: "depth",
          name: "Depth",
          group: "Face",
          kind: "slider",
          min: 0,
          max: 255,
          defaultValue: 128,
        },
      ],
      mapping: {
        jaw: {
          type: "curve",
          curve: {
            ratio: "jawWidthRatio",
            anchors: [
              [0.6, 0],
              [0.9, 255],
            ],
            confidence: 0.8,
          },
        },
        depth: { type: "default", reason: "not observable" },
      },
    };
    registerProfile(throwaway);
    expect(getProfile("throwaway-test-game")).toBe(throwaway);
    expect(listProfiles().map((p) => p.id)).toContain("elden-ring");
    const result = translate(syntheticFace({ jawWidthRatio: 0.9 }), throwaway);
    expect(result.sliders.find((s) => s.id === "jaw")!.value).toBe(255);
    expect(result.coverage).toBe(0.5);
  });

  it("invalid profiles are rejected at registration", () => {
    expect(() =>
      registerProfile({
        id: "broken",
        name: "Broken",
        schemaSource: "test",
        sliders: [
          { id: "x", name: "X", group: "G", kind: "slider", min: 0, max: 255, defaultValue: 128 },
        ],
        mapping: {},
      }),
    ).toThrow(/invalid profile/);
  });
});
