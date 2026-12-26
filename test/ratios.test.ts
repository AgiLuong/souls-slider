import { describe, expect, it } from "vitest";
import { extractRatios, RATIO_META } from "../src/ratios.js";
import { syntheticFace } from "../src/eval/synthetic.js";
import { LandmarkError } from "../src/landmarks.js";

describe("ratio extraction on synthetic faces with known geometry", () => {
  it("recovers face aspect", () => {
    const r = extractRatios(syntheticFace({ faceAspect: 1.45 }));
    expect(r.faceAspect).toBeCloseTo(1.45, 2);
  });

  it("recovers eye spacing, jaw, nose, mouth width ratios", () => {
    const r = extractRatios(
      syntheticFace({
        eyeSpacingRatio: 0.28,
        jawWidthRatio: 0.88,
        noseWidthRatio: 0.3,
        mouthWidthRatio: 0.5,
      }),
    );
    expect(r.eyeSpacingRatio).toBeCloseTo(0.28, 2);
    expect(r.jawWidthRatio).toBeCloseTo(0.88, 2);
    expect(r.noseWidthRatio).toBeCloseTo(0.3, 2);
    expect(r.mouthWidthRatio).toBeCloseTo(0.5, 2);
  });

  it("produces every documented ratio, all finite", () => {
    const r = extractRatios(syntheticFace());
    for (const meta of RATIO_META) {
      expect(r[meta.id], meta.id).toBeTypeOf("number");
      expect(Number.isFinite(r[meta.id]), meta.id).toBe(true);
    }
    expect(RATIO_META.length).toBeGreaterThanOrEqual(30);
  });

  it("symmetric synthetic face has ~zero tilt and asymmetry", () => {
    const r = extractRatios(syntheticFace());
    expect(Math.abs(r.headTilt!)).toBeLessThan(0.01);
    expect(r.asymmetry!).toBeLessThan(0.01);
  });

  it("rejects too-few landmarks", () => {
    expect(() =>
      extractRatios({ points: [{ x: 0.5, y: 0.5 }], source: "bad" }),
    ).toThrow(LandmarkError);
  });
});
