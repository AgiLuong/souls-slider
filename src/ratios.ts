import { LM, dist, point, validateLandmarks } from "./landmarks.js";
import type { Landmark, LandmarkSet, RatioSet } from "./types.js";

/**
 * Stage 2 of the pipeline: landmarks -> normalized facial ratios.
 *
 * Every ratio is dimensionless. Widths are normalized by face width
 * (landmarks 234-454, widest silhouette), heights by face height
 * (10 forehead top - 152 chin). Caveat: landmark 10 sits near the
 * hairline, so height ratios inherit hairstyle error; mappings that
 * depend on them carry lower confidence.
 *
 * Ratio ids are the contract between this stage and profile mappings.
 */

function mid(a: Landmark, b: Landmark): Landmark {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/** Signed slant: vertical drop from inner to outer corner / horizontal run.
 *  Positive = outer corner lower (downturned), negative = upturned. */
function slant(inner: Landmark, outer: Landmark): number {
  const dx = Math.abs(outer.x - inner.x);
  return dx === 0 ? 0 : (outer.y - inner.y) / dx;
}

export interface RatioMeta {
  id: string;
  description: string;
  landmarks: string;
}

/** Documentation for every ratio extractRatios() produces. */
export const RATIO_META: RatioMeta[] = [
  { id: "faceAspect", description: "Face height / face width. >1.35 long face, <1.15 round/wide.", landmarks: "10,152 / 234,454" },
  { id: "jawWidthRatio", description: "Jaw-angle width / face width.", landmarks: "172,397 / 234,454" },
  { id: "cheekWidthRatio", description: "Cheekbone width / face width.", landmarks: "50,280 / 234,454" },
  { id: "chinWidthRatio", description: "Chin width / face width.", landmarks: "176,400 / 234,454" },
  { id: "templeWidthRatio", description: "Temple width / face width (forehead breadth proxy).", landmarks: "127,356 / 234,454" },
  { id: "jawTaperRatio", description: "Jaw width / cheekbone width. Low = tapered V jaw, ~1 = square.", landmarks: "172,397 / 50,280" },
  { id: "chinPointedness", description: "Chin width / jaw width. Low = pointed chin.", landmarks: "176,400 / 172,397" },
  { id: "eyeSpacingRatio", description: "Inner-corner to inner-corner distance / face width.", landmarks: "133,362 / 234,454" },
  { id: "interocularRatio", description: "Eye-center to eye-center distance / face width.", landmarks: "mid(33,133),mid(362,263) / 234,454" },
  { id: "eyeWidthRatio", description: "Mean eye width / face width.", landmarks: "33,133 & 362,263 / 234,454" },
  { id: "eyeOpennessRatio", description: "Mean eye height / mean eye width (almond vs round).", landmarks: "159,145 & 386,374 over eye width" },
  { id: "eyeSlant", description: "Mean eye slant, outer vs inner corner. Negative = upturned/cat-eye.", landmarks: "133->33, 362->263" },
  { id: "eyeVerticalPos", description: "Eye line height as fraction of face height from top.", landmarks: "mid eyes y vs 10,152" },
  { id: "browHeightRatio", description: "Brow-to-eye vertical gap / face height.", landmarks: "105,334 vs 159,386 / 10,152" },
  { id: "browSpacingRatio", description: "Inner-brow distance / face width.", landmarks: "107,336 / 234,454" },
  { id: "browSlant", description: "Mean brow slant, inner to outer. Positive = outer lower.", landmarks: "107->70, 336->300" },
  { id: "noseLengthRatio", description: "Glabella to nose-bottom length / face height.", landmarks: "168,2 / 10,152" },
  { id: "noseWidthRatio", description: "Nostril-wing width / face width.", landmarks: "129,358 / 234,454" },
  { id: "noseAspectRatio", description: "Nose width / nose length. High = broad short nose.", landmarks: "129,358 / 168,2" },
  { id: "noseVerticalPos", description: "Nose-bottom height as fraction of face height from top.", landmarks: "2 y vs 10,152" },
  { id: "philtrumRatio", description: "Nose-bottom to upper-lip distance / face height.", landmarks: "2,0 / 10,152" },
  { id: "mouthWidthRatio", description: "Mouth corner width / face width.", landmarks: "61,291 / 234,454" },
  { id: "lipThicknessRatio", description: "Total lip height / mouth width.", landmarks: "0,17 / 61,291" },
  { id: "upperLipRatio", description: "Upper lip height / total lip height.", landmarks: "0,13 / 0,17" },
  { id: "mouthVerticalPos", description: "Mouth line height as fraction of face height from top.", landmarks: "13,14 y vs 10,152" },
  { id: "mouthChinRatio", description: "Lower-lip to chin distance / face height.", landmarks: "17,152 / 10,152" },
  { id: "lowerFaceRatio", description: "Nose-bottom to chin / face height (lower third).", landmarks: "2,152 / 10,152" },
  { id: "midFaceRatio", description: "Brow line to nose-bottom / face height (middle third).", landmarks: "105,334 mid,2 / 10,152" },
  { id: "upperFaceRatio", description: "Forehead top to brow line / face height (upper third).", landmarks: "10,105/334 mid / 10,152" },
  { id: "cheekboneHeightRatio", description: "Cheekbone height as fraction of face height from top.", landmarks: "50,280 y vs 10,152" },
  { id: "chinLengthRatio", description: "Mouth line to chin / face height.", landmarks: "13,14 mid,152 / 10,152" },
  { id: "noseMouthWidthRatio", description: "Nose width / mouth width.", landmarks: "129,358 / 61,291" },
  { id: "eyeNoseRatio", description: "Eye spacing / nose width (classic proportion ~1).", landmarks: "133,362 / 129,358" },
  { id: "headTilt", description: "Eye-line tilt (quality signal; |x|>0.08 = photo not level).", landmarks: "eye centers dy/dx" },
  { id: "asymmetry", description: "Left/right width asymmetry (quality signal; high = turned head).", landmarks: "234,454 vs nose tip 1" },
];

export function extractRatios(set: LandmarkSet): RatioSet {
  validateLandmarks(set);
  const p = (idx: number) => point(set, idx);

  const faceWidth = dist(p(LM.faceRight), p(LM.faceLeft));
  const faceHeight = dist(p(LM.foreheadTop), p(LM.chin));
  if (faceWidth === 0 || faceHeight === 0) {
    throw new Error("degenerate landmarks: zero face width/height");
  }
  const top = p(LM.foreheadTop).y;
  const relY = (pt: Landmark) => (pt.y - top) / faceHeight;

  const eyeRightCenter = mid(p(LM.eyeRightOuter), p(LM.eyeRightInner));
  const eyeLeftCenter = mid(p(LM.eyeLeftInner), p(LM.eyeLeftOuter));
  const eyeCenter = mid(eyeRightCenter, eyeLeftCenter);
  const browMid = mid(p(LM.browRightMid), p(LM.browLeftMid));
  const mouthMid = mid(p(LM.upperLipInner), p(LM.lowerLipInner));

  const eyeWidth =
    (dist(p(LM.eyeRightOuter), p(LM.eyeRightInner)) +
      dist(p(LM.eyeLeftInner), p(LM.eyeLeftOuter))) / 2;
  const eyeHeight =
    (dist(p(LM.eyeRightTop), p(LM.eyeRightBottom)) +
      dist(p(LM.eyeLeftTop), p(LM.eyeLeftBottom))) / 2;
  const jawWidth = dist(p(LM.jawAngleRight), p(LM.jawAngleLeft));
  const cheekWidth = dist(p(LM.cheekboneRight), p(LM.cheekboneLeft));
  const chinWidth = dist(p(LM.chinSideRight), p(LM.chinSideLeft));
  const noseWidth = dist(p(LM.nostrilRight), p(LM.nostrilLeft));
  const noseLength = dist(p(LM.glabella), p(LM.noseBottom));
  const mouthWidth = dist(p(LM.mouthRight), p(LM.mouthLeft));
  const lipHeight = dist(p(LM.upperLipTop), p(LM.lowerLipBottom));

  return {
    faceAspect: faceHeight / faceWidth,
    jawWidthRatio: jawWidth / faceWidth,
    cheekWidthRatio: cheekWidth / faceWidth,
    chinWidthRatio: chinWidth / faceWidth,
    templeWidthRatio: dist(p(LM.templeRight), p(LM.templeLeft)) / faceWidth,
    jawTaperRatio: cheekWidth === 0 ? 0 : jawWidth / cheekWidth,
    chinPointedness: jawWidth === 0 ? 0 : chinWidth / jawWidth,
    eyeSpacingRatio: dist(p(LM.eyeRightInner), p(LM.eyeLeftInner)) / faceWidth,
    interocularRatio: dist(eyeRightCenter, eyeLeftCenter) / faceWidth,
    eyeWidthRatio: eyeWidth / faceWidth,
    eyeOpennessRatio: eyeWidth === 0 ? 0 : eyeHeight / eyeWidth,
    eyeSlant:
      (slant(p(LM.eyeRightInner), p(LM.eyeRightOuter)) +
        slant(p(LM.eyeLeftInner), p(LM.eyeLeftOuter))) / 2,
    eyeVerticalPos: relY(eyeCenter),
    browHeightRatio:
      ((p(LM.eyeRightTop).y - p(LM.browRightMid).y) +
        (p(LM.eyeLeftTop).y - p(LM.browLeftMid).y)) / 2 / faceHeight,
    browSpacingRatio: dist(p(LM.browRightInner), p(LM.browLeftInner)) / faceWidth,
    browSlant:
      (slant(p(LM.browRightInner), p(LM.browRightOuter)) +
        slant(p(LM.browLeftInner), p(LM.browLeftOuter))) / 2,
    noseLengthRatio: noseLength / faceHeight,
    noseWidthRatio: noseWidth / faceWidth,
    noseAspectRatio: noseLength === 0 ? 0 : noseWidth / noseLength,
    noseVerticalPos: relY(p(LM.noseBottom)),
    philtrumRatio: dist(p(LM.noseBottom), p(LM.upperLipTop)) / faceHeight,
    mouthWidthRatio: mouthWidth / faceWidth,
    lipThicknessRatio: mouthWidth === 0 ? 0 : lipHeight / mouthWidth,
    upperLipRatio:
      lipHeight === 0 ? 0 : dist(p(LM.upperLipTop), p(LM.upperLipInner)) / lipHeight,
    mouthVerticalPos: relY(mouthMid),
    mouthChinRatio: dist(p(LM.lowerLipBottom), p(LM.chin)) / faceHeight,
    lowerFaceRatio: dist(p(LM.noseBottom), p(LM.chin)) / faceHeight,
    midFaceRatio: Math.abs(p(LM.noseBottom).y - browMid.y) / faceHeight,
    upperFaceRatio: Math.abs(browMid.y - top) / faceHeight,
    cheekboneHeightRatio: relY(mid(p(LM.cheekboneRight), p(LM.cheekboneLeft))),
    chinLengthRatio: Math.abs(p(LM.chin).y - mouthMid.y) / faceHeight,
    noseMouthWidthRatio: mouthWidth === 0 ? 0 : noseWidth / mouthWidth,
    eyeNoseRatio: noseWidth === 0 ? 0 : dist(p(LM.eyeRightInner), p(LM.eyeLeftInner)) / noseWidth,
    headTilt:
      eyeLeftCenter.x === eyeRightCenter.x
        ? 0
        : (eyeLeftCenter.y - eyeRightCenter.y) / (eyeLeftCenter.x - eyeRightCenter.x),
    asymmetry:
      Math.abs(
        Math.abs(p(LM.noseTip).x - p(LM.faceRight).x) -
          Math.abs(p(LM.faceLeft).x - p(LM.noseTip).x),
      ) / faceWidth,
  };
}
