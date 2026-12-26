import type { Landmark, LandmarkSet } from "./types.js";

/**
 * MediaPipe Face Mesh landmark indices used by this engine.
 * Reference: MediaPipe Face Mesh canonical 468-point topology.
 * "Right"/"left" are the subject's right/left (image-mirrored).
 *
 * The engine consumes landmarks, not images: image -> landmarks is the
 * frontend's job (MediaPipe in-browser, so photos never leave the device).
 * A Node-side adapter can implement {@link LandmarkExtractor} later
 * (e.g. @mediapipe/tasks-vision in Node, or a Python sidecar) without
 * touching the engine.
 */
export const LM = {
  foreheadTop: 10,
  glabella: 168,
  noseBridgeTop: 6,
  noseTip: 1,
  noseBottom: 2,
  nostrilRight: 129, // alar (outer nostril wing), subject right
  nostrilLeft: 358,
  chin: 152,
  faceRight: 234, // widest cheek/jaw silhouette, subject right
  faceLeft: 454,
  cheekboneRight: 50,
  cheekboneLeft: 280,
  jawAngleRight: 172,
  jawAngleLeft: 397,
  jawRight: 58,
  jawLeft: 288,
  chinSideRight: 176,
  chinSideLeft: 400,
  eyeRightOuter: 33,
  eyeRightInner: 133,
  eyeRightTop: 159,
  eyeRightBottom: 145,
  eyeLeftInner: 362,
  eyeLeftOuter: 263,
  eyeLeftTop: 386,
  eyeLeftBottom: 374,
  browRightInner: 107,
  browRightMid: 105,
  browRightOuter: 70,
  browLeftInner: 336,
  browLeftMid: 334,
  browLeftOuter: 300,
  mouthRight: 61,
  mouthLeft: 291,
  upperLipTop: 0,
  upperLipInner: 13,
  lowerLipInner: 14,
  lowerLipBottom: 17,
  templeRight: 127,
  templeLeft: 356,
} as const;

export const MIN_LANDMARKS = 468;

export class LandmarkError extends Error {}

/** Validate a landmark set before ratio extraction. Throws LandmarkError. */
export function validateLandmarks(set: LandmarkSet): void {
  if (!set || !Array.isArray(set.points)) {
    throw new LandmarkError("LandmarkSet.points must be an array");
  }
  if (set.points.length < MIN_LANDMARKS) {
    throw new LandmarkError(
      `expected >= ${MIN_LANDMARKS} landmarks (MediaPipe Face Mesh), got ${set.points.length}`,
    );
  }
  for (const [name, idx] of Object.entries(LM)) {
    const p = set.points[idx];
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) {
      throw new LandmarkError(`landmark ${name} (${idx}) missing or non-finite`);
    }
  }
}

export function point(set: LandmarkSet, idx: number): Landmark {
  const p = set.points[idx];
  if (!p) throw new LandmarkError(`landmark index ${idx} out of range`);
  return p;
}

/** Euclidean distance in image plane (z ignored: frontal-photo geometry). */
export function dist(a: Landmark, b: Landmark): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Adapter interface for image -> landmarks. NOT implemented in the core:
 * the planned frontend runs MediaPipe Face Mesh in the browser.
 * Implementations must return >= 468 points in MediaPipe topology.
 */
export interface LandmarkExtractor {
  readonly name: string;
  extract(image: unknown): Promise<LandmarkSet>;
}

/** Stub that fails loudly until a real extractor is wired in. */
export const unimplementedExtractor: LandmarkExtractor = {
  name: "unimplemented",
  async extract(): Promise<LandmarkSet> {
    throw new LandmarkError(
      "No landmark extractor wired in. Run MediaPipe Face Mesh in the frontend " +
        "(in-browser) and pass landmarks to translate(), or implement LandmarkExtractor.",
    );
  },
};
