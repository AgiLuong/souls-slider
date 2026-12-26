import type { MappingCurve } from "./types.js";

/**
 * Stage 3 primitive: piecewise-linear calibration curves.
 * Anchors are data (in profile modules), so recalibrating a slider means
 * editing anchor points, not code.
 */

export interface CurveEval {
  value: number;
  /** True when input was outside the anchor range and got clamped. */
  clamped: boolean;
}

export function evalCurve(curve: MappingCurve, ratioValue: number): CurveEval {
  const anchors = curve.anchors;
  if (anchors.length === 0) throw new Error(`curve for ${curve.ratio} has no anchors`);
  const first = anchors[0]!;
  const last = anchors[anchors.length - 1]!;
  if (ratioValue <= first[0]) return { value: first[1], clamped: ratioValue < first[0] };
  if (ratioValue >= last[0]) return { value: last[1], clamped: ratioValue > last[0] };
  for (let i = 1; i < anchors.length; i++) {
    const [x1, y1] = anchors[i]!;
    if (ratioValue <= x1) {
      const [x0, y0] = anchors[i - 1]!;
      const t = x1 === x0 ? 0 : (ratioValue - x0) / (x1 - x0);
      return { value: y0 + t * (y1 - y0), clamped: false };
    }
  }
  return { value: last[1], clamped: false };
}

/** Validate curve shape: anchors sorted by ratio, slider values monotonic
 *  (either direction), confidence in range. Returns problems (empty = ok). */
export function validateCurve(curve: MappingCurve): string[] {
  const problems: string[] = [];
  if (curve.anchors.length < 2) problems.push("needs >= 2 anchors");
  if (curve.confidence < 0 || curve.confidence > 1) problems.push("confidence outside 0..1");
  let direction = 0;
  for (let i = 1; i < curve.anchors.length; i++) {
    const [x0, y0] = curve.anchors[i - 1]!;
    const [x1, y1] = curve.anchors[i]!;
    if (x1 <= x0) problems.push(`anchors not strictly increasing at index ${i}`);
    const d = Math.sign(y1 - y0);
    if (d !== 0) {
      if (direction !== 0 && d !== direction) {
        problems.push(`slider values not monotonic at index ${i}`);
      }
      direction = d;
    }
  }
  return problems;
}
