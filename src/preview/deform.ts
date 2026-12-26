import type { DeformationOp, GameProfile, PreviewSpec } from "../types.js";
import { BASE_FACES, BASE_VERTICES, BASE_VERTEX_COUNT } from "./base-mesh.js";

/**
 * Game-agnostic preview deformation engine.
 *
 * Takes a game's {@link PreviewSpec} (slider id -> deformation ops) and a
 * set of slider values, returns deformed vertex positions for the shared
 * base mesh. Pure math, no rendering deps, unit-testable.
 *
 * Neutral = midpoint of each slider's min..max (128 for 0..255): a face
 * with every slider neutral is exactly the base mesh. Each op's weight
 * per vertex is a Gaussian falloff from the nearest region anchor, so
 * deformations blend smoothly instead of tearing at region borders.
 */

export type SliderValues = Record<string, number>;

const weightCache = new Map<string, Float32Array>();

function opWeights(op: DeformationOp): Float32Array {
  const sigma = op.sigma ?? 2;
  const key = `${sigma}|${op.region.join(",")}`;
  const cached = weightCache.get(key);
  if (cached) return cached;
  const weights = new Float32Array(BASE_VERTEX_COUNT);
  const anchors = op.region.filter(
    (i) => Number.isInteger(i) && i >= 0 && i < BASE_VERTEX_COUNT,
  );
  const twoSigmaSq = 2 * sigma * sigma;
  for (let v = 0; v < BASE_VERTEX_COUNT; v++) {
    const x = BASE_VERTICES[v * 3]!;
    const y = BASE_VERTICES[v * 3 + 1]!;
    const z = BASE_VERTICES[v * 3 + 2]!;
    let best = Infinity;
    for (const a of anchors) {
      const dx = x - BASE_VERTICES[a * 3]!;
      const dy = y - BASE_VERTICES[a * 3 + 1]!;
      const dz = z - BASE_VERTICES[a * 3 + 2]!;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < best) best = d2;
    }
    weights[v] = anchors.length ? Math.exp(-best / twoSigmaSq) : 0;
  }
  weightCache.set(key, weights);
  return weights;
}

const AXIS_INDEX = { x: 0, y: 1, z: 2 } as const;

/**
 * Deform the base mesh by slider values under a game's preview spec.
 * Sliders missing from `values` are treated as neutral; sliders with no
 * deformation ops are ignored. Returns a fresh Float32Array of xyz
 * positions (468 * 3), same order as BASE_VERTICES.
 */
export function deformMesh(
  profile: GameProfile,
  values: SliderValues,
): Float32Array {
  const positions = Float32Array.from(BASE_VERTICES);
  const spec = profile.preview;
  if (!spec) return positions;

  for (const def of profile.sliders) {
    const ops = spec.deformations[def.id];
    if (!ops?.length) continue;
    const value = values[def.id];
    if (value === undefined || !Number.isFinite(value)) continue;
    const neutral = (def.min + def.max) / 2;
    const halfRange = (def.max - def.min) / 2;
    if (halfRange === 0) continue;
    // t in [-1, 1]: -1 at slider min, 0 neutral, +1 at max.
    const t = Math.max(-1, Math.min(1, (value - neutral) / halfRange));
    if (t === 0) continue;

    for (const op of ops) {
      const weights = opWeights(op);
      const axis = AXIS_INDEX[op.axis];
      const center = op.center ?? 0;
      const magnitude = op.amount * t;
      for (let v = 0; v < BASE_VERTEX_COUNT; v++) {
        const w = weights[v]!;
        if (w < 0.001) continue;
        const i = v * 3 + axis;
        const base = BASE_VERTICES[i]!;
        if (op.mode === "shift") {
          positions[i]! += magnitude * w;
        } else if (op.mode === "spread") {
          positions[i]! += Math.sign(base - center) * magnitude * w;
        } else {
          // scale about center, using base coordinate so ops compose
          // additively instead of compounding unpredictably.
          positions[i]! += (base - center) * magnitude * w;
        }
      }
    }
  }
  return positions;
}

/** Which of a profile's sliders move the preview, and which don't. */
export function previewCoverage(profile: GameProfile): {
  deforming: string[];
  notDeforming: string[];
} {
  const deforming: string[] = [];
  const notDeforming: string[] = [];
  for (const def of profile.sliders) {
    if (profile.preview?.deformations[def.id]?.length) deforming.push(def.id);
    else notDeforming.push(def.id);
  }
  return { deforming, notDeforming };
}

export { BASE_FACES, BASE_VERTICES, BASE_VERTEX_COUNT };
export type { PreviewSpec };
