import { FaceLandmarker, FilesetResolver } from "@mediapipe/tasks-vision";
import type { LandmarkExtractor } from "../src/landmarks.js";
import type { LandmarkSet } from "../src/types.js";

/**
 * In-browser MediaPipe Face Landmarker implementing the core engine's
 * LandmarkExtractor interface. The WASM runtime and model load from CDN
 * (jsDelivr / Google storage); the photo itself is processed locally and
 * never uploaded anywhere.
 */

// Pinned to the installed @mediapipe/tasks-vision version.
const WASM_URL =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm";
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

export class FaceDetectionError extends Error {}

let landmarkerPromise: Promise<FaceLandmarker> | null = null;

function loadLandmarker(): Promise<FaceLandmarker> {
  if (!landmarkerPromise) {
    landmarkerPromise = (async () => {
      const fileset = await FilesetResolver.forVisionTasks(WASM_URL);
      try {
        return await FaceLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: MODEL_URL, delegate: "GPU" },
          runningMode: "IMAGE",
          numFaces: 4,
        });
      } catch {
        // GPU delegate unavailable on some devices; CPU still works.
        return FaceLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: MODEL_URL, delegate: "CPU" },
          runningMode: "IMAGE",
          numFaces: 4,
        });
      }
    })().catch((err) => {
      landmarkerPromise = null; // allow retry after a transient failure
      throw new FaceDetectionError(
        "Could not load the face-detection model (needs network access to the CDN on first load). " +
          "Check your connection and try again. " +
          `(${err instanceof Error ? err.message : String(err)})`,
      );
    });
  }
  return landmarkerPromise;
}

export interface ExtractionOutcome {
  landmarks: LandmarkSet;
  facesFound: number;
}

/** Bounding-box area of a landmark face, for picking the largest face. */
function faceArea(points: ReadonlyArray<{ x: number; y: number }>): number {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return (maxX - minX) * (maxY - minY);
}

export const mediaPipeExtractor: LandmarkExtractor & {
  extractDetailed(image: HTMLImageElement): Promise<ExtractionOutcome>;
} = {
  name: "mediapipe-face-landmarker",

  async extractDetailed(image: HTMLImageElement): Promise<ExtractionOutcome> {
    if (image.naturalWidth < 200 || image.naturalHeight < 200) {
      throw new FaceDetectionError(
        `That image is too small (${image.naturalWidth}x${image.naturalHeight}). ` +
          "Use a photo at least 200x200, ideally a clear straight-on portrait.",
      );
    }
    const landmarker = await loadLandmarker();
    const result = landmarker.detect(image);
    const faces = result.faceLandmarks;
    if (!faces || faces.length === 0) {
      throw new FaceDetectionError(
        "No face found in that photo. Try a straight-on, well-lit portrait with the whole face visible.",
      );
    }
    // Largest face wins when several people are in frame.
    const best = faces.reduce((a, b) => (faceArea(b) > faceArea(a) ? b : a));
    return {
      facesFound: faces.length,
      landmarks: {
        source: "mediapipe-face-landmarker",
        points: best.map((p) => ({ x: p.x, y: p.y, z: p.z })),
      },
    };
  },

  async extract(image: unknown): Promise<LandmarkSet> {
    const { landmarks } = await this.extractDetailed(image as HTMLImageElement);
    return landmarks;
  },
};
