import { LM } from "../landmarks.js";
import type { Landmark, LandmarkSet } from "../types.js";

/**
 * Parametric synthetic face: builds a 468-point landmark set from face
 * proportions, so ratio extraction can be tested against known geometry.
 * Only the landmarks the engine reads are placed meaningfully; the rest
 * sit at face center. Coordinates: face width spans x 0.2..0.8,
 * forehead top y=0.1, chin y=0.1+height.
 */
export interface SyntheticFaceParams {
  /** Face height / face width. Default 1.3. */
  faceAspect?: number;
  /** Inner-eye spacing / face width. Default 0.23. */
  eyeSpacingRatio?: number;
  /** Jaw width / face width. Default 0.78. */
  jawWidthRatio?: number;
  /** Nose width / face width. Default 0.24. */
  noseWidthRatio?: number;
  /** Mouth width / face width. Default 0.42. */
  mouthWidthRatio?: number;
}

export function syntheticFace(params: SyntheticFaceParams = {}): LandmarkSet {
  const W = 0.6; // face width in image units
  const aspect = params.faceAspect ?? 1.3;
  const H = W * aspect;
  const cx = 0.5;
  const top = 0.1;
  const chinY = top + H;

  const points: Landmark[] = Array.from({ length: 468 }, () => ({ x: cx, y: top + H / 2 }));
  const set = (idx: number, x: number, y: number) => {
    points[idx] = { x, y };
  };
  const pair = (r: number, l: number, halfWidthRatio: number, y: number) => {
    set(r, cx - halfWidthRatio * W, y);
    set(l, cx + halfWidthRatio * W, y);
  };

  set(LM.foreheadTop, cx, top);
  set(LM.chin, cx, chinY);
  pair(LM.faceRight, LM.faceLeft, 0.5, top + 0.55 * H);
  pair(LM.templeRight, LM.templeLeft, 0.44, top + 0.18 * H);
  pair(LM.cheekboneRight, LM.cheekboneLeft, 0.43, top + 0.54 * H);
  pair(LM.jawAngleRight, LM.jawAngleLeft, (params.jawWidthRatio ?? 0.78) / 2, top + 0.82 * H);
  pair(LM.jawRight, LM.jawLeft, 0.34, top + 0.88 * H);
  pair(LM.chinSideRight, LM.chinSideLeft, 0.21, top + 0.96 * H);

  const eyeY = top + 0.44 * H;
  const innerHalf = ((params.eyeSpacingRatio ?? 0.23) / 2) * W;
  const eyeHalfW = 0.095 * W;
  set(LM.eyeRightInner, cx - innerHalf, eyeY);
  set(LM.eyeLeftInner, cx + innerHalf, eyeY);
  set(LM.eyeRightOuter, cx - innerHalf - 2 * eyeHalfW, eyeY);
  set(LM.eyeLeftOuter, cx + innerHalf + 2 * eyeHalfW, eyeY);
  const eyeCxR = cx - innerHalf - eyeHalfW;
  const eyeCxL = cx + innerHalf + eyeHalfW;
  set(LM.eyeRightTop, eyeCxR, eyeY - 0.018);
  set(LM.eyeRightBottom, eyeCxR, eyeY + 0.018);
  set(LM.eyeLeftTop, eyeCxL, eyeY - 0.018);
  set(LM.eyeLeftBottom, eyeCxL, eyeY + 0.018);

  const browY = eyeY - 0.045 * H;
  pair(LM.browRightInner, LM.browLeftInner, 0.085, browY);
  set(LM.browRightMid, eyeCxR, browY);
  set(LM.browLeftMid, eyeCxL, browY);
  pair(LM.browRightOuter, LM.browLeftOuter, 0.30, browY);

  set(LM.glabella, cx, browY);
  set(LM.noseBridgeTop, cx, browY + 0.02);
  const noseBottomY = top + 0.66 * H;
  set(LM.noseTip, cx, noseBottomY - 0.01);
  set(LM.noseBottom, cx, noseBottomY);
  pair(LM.nostrilRight, LM.nostrilLeft, (params.noseWidthRatio ?? 0.24) / 2, noseBottomY);

  const mouthY = top + 0.78 * H;
  pair(LM.mouthRight, LM.mouthLeft, (params.mouthWidthRatio ?? 0.42) / 2, mouthY);
  set(LM.upperLipTop, cx, mouthY - 0.03);
  set(LM.upperLipInner, cx, mouthY - 0.005);
  set(LM.lowerLipInner, cx, mouthY + 0.005);
  set(LM.lowerLipBottom, cx, mouthY + 0.04);

  return { points, source: "synthetic" };
}
