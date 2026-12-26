import { describe, expect, it } from "vitest";
import { evalCurve, validateCurve } from "../src/curve.js";
import type { MappingCurve } from "../src/types.js";

const curve: MappingCurve = {
  ratio: "eyeSpacingRatio",
  anchors: [
    [0.16, 16],
    [0.23, 128],
    [0.32, 240],
  ],
  confidence: 0.7,
};

describe("piecewise-linear calibration curves", () => {
  it("hits anchors exactly", () => {
    expect(evalCurve(curve, 0.16).value).toBe(16);
    expect(evalCurve(curve, 0.23).value).toBe(128);
    expect(evalCurve(curve, 0.32).value).toBe(240);
  });

  it("interpolates linearly between anchors", () => {
    expect(evalCurve(curve, 0.195).value).toBeCloseTo(72, 5);
  });

  it("clamps outside anchor range and flags it", () => {
    expect(evalCurve(curve, 0.1)).toEqual({ value: 16, clamped: true });
    expect(evalCurve(curve, 0.5)).toEqual({ value: 240, clamped: true });
    expect(evalCurve(curve, 0.23).clamped).toBe(false);
  });

  it("is monotonic over the anchor range", () => {
    let prev = -Infinity;
    for (let x = 0.16; x <= 0.32; x += 0.005) {
      const v = evalCurve(curve, x).value;
      expect(v).toBeGreaterThanOrEqual(prev);
      prev = v;
    }
  });

  it("validateCurve catches unsorted and non-monotonic anchors", () => {
    expect(validateCurve(curve)).toEqual([]);
    expect(
      validateCurve({ ...curve, anchors: [[0.23, 128], [0.16, 16]] }).length,
    ).toBeGreaterThan(0);
    expect(
      validateCurve({
        ...curve,
        anchors: [
          [0.1, 10],
          [0.2, 200],
          [0.3, 50],
        ],
      }).length,
    ).toBeGreaterThan(0);
  });
});
