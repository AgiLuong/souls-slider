import type { DeformationOp, PreviewSpec } from "../types.js";

/**
 * Elden Ring preview deformation map: how each slider moves the shared
 * base face mesh (MediaPipe canonical model, cm units). This is an
 * APPROXIMATION for visualization/calibration scoring — directions and
 * magnitudes are authored from slider names + creator behavior, not
 * measured from the game. Verify/flip in the creator during calibration,
 * same as mapping-curve directions.
 *
 * Adding another Souls game = a map like this in its profile module;
 * the renderer (web/preview.ts) and deform engine (src/preview/) are
 * game-agnostic.
 */

// Landmark region anchors (MediaPipe Face Mesh topology).
const R = {
  all: [10, 152, 234, 454, 1, 61, 291, 33, 263], // + huge sigma = whole mesh
  forehead: [10, 151, 9, 108, 337, 109, 338, 67, 297],
  glabella: [168, 107, 336, 6],
  browInner: [107, 336, 55, 285],
  browOuter: [70, 300, 46, 276],
  brows: [70, 105, 107, 300, 334, 336, 46, 276],
  eyeRight: [33, 133, 159, 145, 160, 144, 158, 153],
  eyeLeft: [263, 362, 386, 374, 385, 373, 387, 380],
  eyeOuter: [33, 263, 130, 359],
  eyeInner: [133, 362, 173, 398],
  bridge: [6, 197, 195, 5, 168],
  nose: [1, 2, 4, 5, 98, 327, 129, 358, 240, 460],
  noseTip: [1, 2, 98, 327, 94],
  nostrils: [129, 358, 98, 327, 240, 460, 64, 294],
  cheeks: [50, 280, 116, 345, 101, 330],
  cheekLower: [58, 288, 172, 397, 116, 345, 213, 433],
  lips: [0, 13, 14, 17, 61, 291, 78, 308, 37, 267, 84, 314],
  upperLip: [0, 37, 39, 40, 267, 269, 270],
  lowerLip: [17, 84, 181, 314, 405, 402],
  mouthCorners: [61, 291, 78, 308],
  mouth: [61, 291, 0, 17, 78, 308],
  chin: [152, 176, 400, 148, 377, 175, 199, 428],
  jaw: [172, 397, 58, 288, 150, 379, 136, 365],
  jawAngle: [172, 397, 58, 288],
  lowerFace: [152, 172, 397, 61, 291, 17, 58, 288],
  midFace: [1, 50, 280, 61, 291, 234, 454],
};
const eyes = [...R.eyeRight, ...R.eyeLeft];

type Op = DeformationOp;
const shift = (region: number[], axis: Op["axis"], amount: number, sigma = 2): Op => ({
  region, axis, amount, sigma, mode: "shift",
});
const spread = (region: number[], amount: number, sigma = 2): Op => ({
  region, axis: "x", amount, sigma, mode: "spread",
});
const scale = (
  region: number[], axis: Op["axis"], amount: number, center = 0, sigma = 2,
): Op => ({ region, axis, amount, sigma, mode: "scale", center });

export const eldenRingPreview: PreviewSpec = {
  note:
    "Approximate preview on a generic base face — not a game render. " +
    "Deformation directions/magnitudes are authored approximations.",
  deformations: {
    // Adjust Face Template (boneStructure picker + facialAesthetic: no op)
    formEmphasis: [scale(R.all, "x", 0.08, 0, 40), scale(R.all, "y", 0.05, -0.5, 40)],
    apparentAge: [
      shift(R.cheekLower, "y", -0.55, 2.6),
      shift(R.brows, "z", 0.35, 1.6),
      scale(R.lips, "y", -0.18, -4.3, 1.4),
    ],

    // Facial Balance
    noseSize: [scale(R.nose, "x", 0.38, 0, 1.8), scale(R.nose, "y", 0.18, -1.1, 1.8)],
    noseForeheadRatio: [shift([...R.noseTip, ...R.mouth], "y", -0.75, 2.6)],
    faceProtrusion: [shift([...R.midFace, ...R.lowerFace], "z", 1.15, 3.4)],
    vertFaceRatio: [scale(R.all, "y", 0.17, -0.5, 40)],
    facialFeatureSlant: [shift([...R.eyeOuter, ...R.browOuter], "y", -0.5, 1.8)],
    horizFaceRatio: [scale(R.all, "x", 0.17, 0, 40)],

    // Forehead/Glabella
    foreheadDepth: [shift(R.forehead, "z", -0.85, 3)],
    foreheadProtrusion: [shift(R.forehead, "z", 1.0, 3)],
    noseBridgeHeight: [shift(R.bridge, "y", 0.7, 1.6)],
    bridgeProtrusion1: [shift([168, 6, 197], "z", 0.7, 1.4)],
    bridgeProtrusion2: [shift([195, 5, 4], "z", 0.7, 1.4)],
    noseBridgeWidth: [spread(R.bridge, 0.38, 1.5)],

    // Brow Ridge
    browRidgeHeight: [shift(R.brows, "y", 0.6, 1.7), shift(R.brows, "z", 0.3, 1.7)],
    innerBrowRidge: [shift(R.browInner, "z", 0.65, 1.4)],
    outerBrowRidge: [shift(R.browOuter, "z", 0.65, 1.4)],

    // Eyes
    eyePosition: [shift(eyes, "y", 0.85, 1.9)],
    eyeSize: [
      scale(R.eyeRight, "x", 0.28, -3.1, 1.3),
      scale(R.eyeLeft, "x", 0.28, 3.1, 1.3),
      scale(eyes, "y", 0.38, 2.6, 1.3),
    ],
    eyeSlant: [shift(R.eyeOuter, "y", 0.55, 1.4), shift(R.eyeInner, "y", -0.3, 1.2)],
    eyeSpacing: [spread(eyes, 0.9, 1.9)],

    // Nose Ridge
    noseRidgeDepth: [shift([...R.bridge, ...R.nose], "z", -0.75, 2)],
    noseRidgeLength: [shift(R.noseTip, "y", -0.85, 1.7)],
    nosePosition: [shift(R.nose, "y", -0.9, 2)],
    noseTipHeight: [shift(R.noseTip, "y", 0.75, 1.5)],
    noseProtrusion: [shift(R.nose, "z", 1.15, 1.9)],
    noseHeight: [scale(R.nose, "y", 0.26, -1.1, 2)],
    noseSlant: [shift(R.noseTip, "z", 0.6, 1.5), shift(R.noseTip, "y", -0.3, 1.5)],

    // Nostrils
    nostrilSlant: [spread(R.nostrils, 0.32, 1.4), shift(R.nostrils, "y", 0.25, 1.4)],
    nostrilSize: [spread(R.nostrils, 0.42, 1.5)],
    nostrilWidth: [spread(R.nostrils, 0.55, 1.5)],

    // Cheeks
    cheekboneHeight: [shift(R.cheeks, "y", 0.85, 2.4)],
    cheekboneDepth: [shift(R.cheeks, "z", -0.85, 2.4)],
    cheekboneWidth: [spread(R.cheeks, 0.95, 2.6)],
    cheekboneProtrusion: [shift(R.cheeks, "z", 1.05, 2.4)],
    cheeks: [spread(R.cheekLower, 0.65, 2.8), shift(R.cheekLower, "z", 0.5, 2.8)],

    // Lips
    lipShape: [scale(R.upperLip, "y", 0.32, -3.9, 1.3)],
    mouthExpression: [shift(R.mouthCorners, "y", 0.5, 1.5)],
    lipFullness: [shift(R.lips, "z", 0.55, 1.6), scale(R.lips, "y", 0.26, -4.3, 1.5)],
    lipSize: [scale(R.mouth, "x", 0.26, 0, 1.8), scale(R.lips, "y", 0.2, -4.3, 1.5)],
    lipProtrusion: [shift(R.lips, "z", 0.85, 1.7)],
    lipThickness: [scale(R.lips, "y", 0.48, -4.3, 1.5)],

    // Mouth
    mouthProtrusion: [shift([...R.mouth, ...R.chin], "z", 0.8, 2.4)],
    mouthSlant: [shift([61, 78], "y", 0.55, 1.4), shift([291, 308], "y", -0.55, 1.4)],
    occlusion: [shift([...R.chin, ...R.jaw], "z", 0.65, 2.6)],
    mouthPosition: [shift(R.mouth, "y", -0.85, 1.9)],
    mouthWidth: [spread([...R.mouthCorners, ...R.lips], 0.95, 1.7)],
    mouthChinDistance: [shift([...R.chin, ...R.jaw], "y", -0.95, 2.6)],

    // Chin
    chinTipPosition: [shift(R.chin, "z", 0.75, 1.9)],
    chinLength: [shift(R.chin, "y", -1.05, 2.1)],
    chinProtrusion: [shift(R.chin, "z", 0.95, 2)],
    chinDepth: [shift(R.chin, "z", -0.75, 2)],
    chinSize: [spread(R.chin, 0.6, 2), shift(R.chin, "y", -0.45, 2)],
    chinHeight: [shift(R.chin, "y", -0.85, 2.1)],
    chinWidth: [spread(R.chin, 0.9, 2)],

    // Jaw
    jawProtrusion: [shift([...R.jaw, ...R.chin], "z", 0.95, 2.8)],
    jawWidth: [spread(R.jaw, 1.2, 2.8)],
    lowerJaw: [shift([...R.jaw, ...R.chin], "y", -0.75, 2.8), spread(R.jaw, 0.45, 2.8)],
    jawContour: [spread(R.jawAngle, 0.75, 2.2), shift(R.jawAngle, "y", -0.55, 2.2)],
  },
};
