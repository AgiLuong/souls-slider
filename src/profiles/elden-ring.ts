import type { GameProfile, SliderDef, SliderMapping } from "../types.js";
import { eldenRingPreview } from "./elden-ring-preview.js";
import { eldenRingFaceGen } from "./elden-ring-facegen.js";

/**
 * Elden Ring profile (profile #1).
 *
 * SCHEMA SOURCE: PlayableMe Elden Ring face gallery, faces 3 and 6
 * (https://playableme.com/games/eldenring/faces/3 and /faces/6),
 * fetched 2026-12-26. Both pages list the same 61 controls in the same
 * groups/order: Bone Structure picker + 60 sliders, values 0-255.
 * Cross-checked identical across the two faces. NOT yet verified against
 * the game itself; verify names/order in the creator before v1.
 *
 * MAPPING STATUS: v0, UNCALIBRATED. Anchor points are anthropometric
 * guesses (typical ratio -> mid slider 128, plausible extremes -> near
 * slider extremes). They exist so the pipeline + eval harness run end to
 * end; real calibration needs photo+slider ground-truth pairs (see
 * README "Calibration"). Do not trust absolute values yet.
 *
 * Defaulted sliders are mostly depth/protrusion controls: a frontal photo
 * carries almost no signal for them. Default = 128 (neutral) unless noted.
 */

type Anchors = ReadonlyArray<readonly [number, number]>;

function s(
  id: string,
  name: string,
  group: string,
  defaultValue = 128,
  kind: SliderDef["kind"] = "slider",
): SliderDef {
  return { id, name, group, kind, min: 0, max: 255, defaultValue };
}

function curve(ratio: string, anchors: Anchors, confidence: number, note?: string): SliderMapping {
  return {
    type: "curve",
    curve: note ? { ratio, anchors, confidence, note } : { ratio, anchors, confidence },
  };
}

function dflt(reason: string): SliderMapping {
  return { type: "default", reason };
}

const DEPTH = "depth/protrusion control; frontal photo carries ~no signal (needs profile view or phase-2 optimization)";
const TEMPLATE = "global template morph; no single facial ratio drives it";

const sliders: SliderDef[] = [
  // Adjust Face Template
  s("boneStructure", "Bone Structure", "Adjust Face Template", 1, "picker"),
  s("formEmphasis", "Form Emphasis", "Adjust Face Template", 0),
  s("apparentAge", "Apparent Age", "Adjust Face Template"),
  s("facialAesthetic", "Facial Aesthetic", "Adjust Face Template"),
  // Face Structure > Facial Balance
  s("noseSize", "Nose Size", "Face Structure > Facial Balance"),
  s("noseForeheadRatio", "Nose/Forehead Ratio", "Face Structure > Facial Balance"),
  s("faceProtrusion", "Face Protrusion", "Face Structure > Facial Balance"),
  s("vertFaceRatio", "Vert. Face Ratio", "Face Structure > Facial Balance"),
  s("facialFeatureSlant", "Facial Feature Slant", "Face Structure > Facial Balance"),
  s("horizFaceRatio", "Horiz. Face Ratio", "Face Structure > Facial Balance"),
  // Face Structure > Forehead/Glabella
  s("foreheadDepth", "Forehead Depth", "Face Structure > Forehead/Glabella"),
  s("foreheadProtrusion", "Forehead Protrusion", "Face Structure > Forehead/Glabella"),
  s("noseBridgeHeight", "Nose Bridge Height", "Face Structure > Forehead/Glabella"),
  s("bridgeProtrusion1", "Bridge Protrusion 1", "Face Structure > Forehead/Glabella"),
  s("bridgeProtrusion2", "Bridge Protrusion 2", "Face Structure > Forehead/Glabella"),
  s("noseBridgeWidth", "Nose Bridge Width", "Face Structure > Forehead/Glabella"),
  // Face Structure > Brow Ridge
  s("browRidgeHeight", "Brow Ridge Height", "Face Structure > Brow Ridge"),
  s("innerBrowRidge", "Inner Brow Ridge", "Face Structure > Brow Ridge"),
  s("outerBrowRidge", "Outer Brow Ridge", "Face Structure > Brow Ridge"),
  // Face Structure > Eyes
  s("eyePosition", "Eye Position", "Face Structure > Eyes"),
  s("eyeSize", "Eye Size", "Face Structure > Eyes"),
  s("eyeSlant", "Eye Slant", "Face Structure > Eyes"),
  s("eyeSpacing", "Eye Spacing", "Face Structure > Eyes"),
  // Face Structure > Nose Ridge
  s("noseRidgeDepth", "Nose Ridge Depth", "Face Structure > Nose Ridge"),
  s("noseRidgeLength", "Nose Ridge Length", "Face Structure > Nose Ridge"),
  s("nosePosition", "Nose Position", "Face Structure > Nose Ridge"),
  s("noseTipHeight", "Nose Tip Height", "Face Structure > Nose Ridge"),
  s("noseProtrusion", "Nose Protrusion", "Face Structure > Nose Ridge"),
  s("noseHeight", "Nose Height", "Face Structure > Nose Ridge"),
  s("noseSlant", "Nose Slant", "Face Structure > Nose Ridge"),
  // Face Structure > Nostrils
  s("nostrilSlant", "Nostril Slant", "Face Structure > Nostrils"),
  s("nostrilSize", "Nostril Size", "Face Structure > Nostrils"),
  s("nostrilWidth", "Nostril Width", "Face Structure > Nostrils"),
  // Face Structure > Cheeks
  s("cheekboneHeight", "Cheekbone Height", "Face Structure > Cheeks"),
  s("cheekboneDepth", "Cheekbone Depth", "Face Structure > Cheeks"),
  s("cheekboneWidth", "Cheekbone Width", "Face Structure > Cheeks"),
  s("cheekboneProtrusion", "Cheekbone Protrusion", "Face Structure > Cheeks"),
  s("cheeks", "Cheeks", "Face Structure > Cheeks"),
  // Face Structure > Lips
  s("lipShape", "Lip Shape", "Face Structure > Lips"),
  s("mouthExpression", "Mouth Expression", "Face Structure > Lips"),
  s("lipFullness", "Lip Fullness", "Face Structure > Lips"),
  s("lipSize", "Lip Size", "Face Structure > Lips"),
  s("lipProtrusion", "Lip Protrusion", "Face Structure > Lips"),
  s("lipThickness", "Lip Thickness", "Face Structure > Lips"),
  // Face Structure > Mouth
  s("mouthProtrusion", "Mouth Protrusion", "Face Structure > Mouth"),
  s("mouthSlant", "Mouth Slant", "Face Structure > Mouth"),
  s("occlusion", "Occlusion", "Face Structure > Mouth"),
  s("mouthPosition", "Mouth Position", "Face Structure > Mouth"),
  s("mouthWidth", "Mouth Width", "Face Structure > Mouth"),
  s("mouthChinDistance", "Mouth-Chin Distance", "Face Structure > Mouth"),
  // Face Structure > Chin
  s("chinTipPosition", "Chin Tip Position", "Face Structure > Chin"),
  s("chinLength", "Chin Length", "Face Structure > Chin"),
  s("chinProtrusion", "Chin Protrusion", "Face Structure > Chin"),
  s("chinDepth", "Chin Depth", "Face Structure > Chin"),
  s("chinSize", "Chin Size", "Face Structure > Chin"),
  s("chinHeight", "Chin Height", "Face Structure > Chin"),
  s("chinWidth", "Chin Width", "Face Structure > Chin"),
  // Face Structure > Jaw
  s("jawProtrusion", "Jaw Protrusion", "Face Structure > Jaw"),
  s("jawWidth", "Jaw Width", "Face Structure > Jaw"),
  s("lowerJaw", "Lower Jaw", "Face Structure > Jaw"),
  s("jawContour", "Jaw Contour", "Face Structure > Jaw"),
];

const mapping: Record<string, SliderMapping> = {
  boneStructure: dflt("picker over base templates; choosing one needs template matching against rendered faces (phase 2)"),
  formEmphasis: dflt(TEMPLATE + "; gallery faces use 0"),
  apparentAge: dflt("age appearance, not face shape; set manually to match subject age"),
  facialAesthetic: dflt(TEMPLATE),

  noseSize: curve("noseWidthRatio", [[0.16, 24], [0.24, 128], [0.34, 232]], 0.6),
  noseForeheadRatio: curve("midFaceRatio", [[0.22, 32], [0.30, 128], [0.40, 224]], 0.45),
  faceProtrusion: dflt(DEPTH),
  vertFaceRatio: curve("faceAspect", [[1.08, 24], [1.30, 128], [1.58, 232]], 0.65),
  facialFeatureSlant: curve("eyeSlant", [[-0.28, 24], [0, 128], [0.28, 232]], 0.4,
    "direction assumed: upturned features -> low value; verify in creator"),
  horizFaceRatio: curve("faceAspect", [[1.08, 232], [1.30, 128], [1.58, 24]], 0.6,
    "inverse of vertFaceRatio by construction"),

  foreheadDepth: dflt(DEPTH),
  foreheadProtrusion: dflt(DEPTH),
  noseBridgeHeight: curve("browHeightRatio", [[0.015, 48], [0.045, 128], [0.085, 208]], 0.35,
    "weak proxy: brow-eye gap stands in for bridge start height"),
  bridgeProtrusion1: dflt(DEPTH),
  bridgeProtrusion2: dflt(DEPTH),
  noseBridgeWidth: curve("eyeSpacingRatio", [[0.16, 32], [0.23, 128], [0.32, 224]], 0.45,
    "proxy: inner-eye spacing bounds bridge width"),

  browRidgeHeight: curve("browHeightRatio", [[0.015, 32], [0.045, 128], [0.085, 224]], 0.5),
  innerBrowRidge: curve("browSpacingRatio", [[0.10, 208], [0.17, 128], [0.26, 48]], 0.4,
    "closer inner brows -> more prominent inner ridge (assumed)"),
  outerBrowRidge: curve("browSlant", [[-0.35, 48], [0, 128], [0.35, 208]], 0.35),

  eyePosition: curve("eyeVerticalPos", [[0.36, 32], [0.44, 128], [0.52, 224]], 0.55,
    "hairline landmark error flows into this; moderate confidence"),
  eyeSize: curve("eyeWidthRatio", [[0.13, 32], [0.19, 128], [0.26, 224]], 0.6),
  eyeSlant: curve("eyeSlant", [[-0.28, 24], [0, 128], [0.28, 232]], 0.6,
    "direction assumed; verify sign in creator"),
  eyeSpacing: curve("eyeSpacingRatio", [[0.16, 16], [0.23, 128], [0.32, 240]], 0.7),

  noseRidgeDepth: dflt(DEPTH),
  noseRidgeLength: curve("noseLengthRatio", [[0.20, 32], [0.28, 128], [0.38, 224]], 0.55),
  nosePosition: curve("noseVerticalPos", [[0.58, 32], [0.66, 128], [0.74, 224]], 0.55),
  noseTipHeight: dflt("tip upturn is a profile-view property; frontal proxy too weak"),
  noseProtrusion: dflt(DEPTH),
  noseHeight: curve("noseLengthRatio", [[0.20, 40], [0.28, 128], [0.38, 216]], 0.5),
  noseSlant: dflt("profile-view property"),

  nostrilSlant: curve("noseAspectRatio", [[0.45, 64], [0.70, 128], [1.05, 192]], 0.35,
    "weak proxy: broader nose -> more flared nostrils (assumed)"),
  nostrilSize: curve("noseWidthRatio", [[0.16, 40], [0.24, 128], [0.34, 216]], 0.5),
  nostrilWidth: curve("noseWidthRatio", [[0.16, 24], [0.24, 128], [0.34, 232]], 0.6),

  cheekboneHeight: curve("cheekboneHeightRatio", [[0.46, 224], [0.54, 128], [0.62, 32]], 0.5,
    "higher cheekbones (smaller y fraction) -> higher slider (assumed direction)"),
  cheekboneDepth: dflt(DEPTH),
  cheekboneWidth: curve("cheekWidthRatio", [[0.72, 32], [0.86, 128], [0.98, 224]], 0.6),
  cheekboneProtrusion: dflt(DEPTH),
  cheeks: curve("cheekWidthRatio", [[0.72, 48], [0.86, 128], [0.98, 208]], 0.4,
    "fullness proxy only; fat vs bone not separable from landmarks"),

  lipShape: curve("upperLipRatio", [[0.30, 48], [0.45, 128], [0.60, 208]], 0.4),
  mouthExpression: dflt("expression, not shape; neutral default"),
  lipFullness: curve("lipThicknessRatio", [[0.10, 32], [0.20, 128], [0.34, 224]], 0.6),
  lipSize: curve("mouthWidthRatio", [[0.30, 40], [0.42, 128], [0.56, 216]], 0.5),
  lipProtrusion: dflt(DEPTH),
  lipThickness: curve("lipThicknessRatio", [[0.10, 24], [0.20, 128], [0.34, 232]], 0.65),

  mouthProtrusion: dflt(DEPTH),
  mouthSlant: dflt("expression/asymmetry; neutral default"),
  occlusion: dflt("bite alignment; not observable from photo"),
  mouthPosition: curve("mouthVerticalPos", [[0.70, 32], [0.78, 128], [0.86, 224]], 0.55),
  mouthWidth: curve("mouthWidthRatio", [[0.30, 24], [0.42, 128], [0.56, 232]], 0.65),
  mouthChinDistance: curve("mouthChinRatio", [[0.08, 32], [0.14, 128], [0.22, 224]], 0.6),

  chinTipPosition: dflt(DEPTH),
  chinLength: curve("chinLengthRatio", [[0.14, 32], [0.21, 128], [0.30, 224]], 0.55),
  chinProtrusion: dflt(DEPTH),
  chinDepth: dflt(DEPTH),
  chinSize: curve("chinWidthRatio", [[0.28, 40], [0.42, 128], [0.58, 216]], 0.5),
  chinHeight: curve("chinLengthRatio", [[0.14, 40], [0.21, 128], [0.30, 216]], 0.5),
  chinWidth: curve("chinWidthRatio", [[0.28, 24], [0.42, 128], [0.58, 232]], 0.6),

  jawProtrusion: dflt(DEPTH),
  jawWidth: curve("jawWidthRatio", [[0.62, 24], [0.78, 128], [0.94, 232]], 0.65),
  lowerJaw: curve("jawTaperRatio", [[0.72, 48], [0.90, 128], [1.05, 208]], 0.45),
  jawContour: curve("jawTaperRatio", [[0.72, 32], [0.90, 128], [1.05, 224]], 0.45,
    "square jaw (taper ~1) -> high contour value (assumed direction)"),
};

export const eldenRingProfile: GameProfile = {
  id: "elden-ring",
  name: "Elden Ring",
  sliders,
  mapping,
  schemaSource:
    "PlayableMe gallery faces 3+6 (playableme.com/games/eldenring/faces/{3,6}), " +
    "fetched 2026-12-26, identical schema on both; not yet verified in-game",
  preview: eldenRingPreview,
  facegen: eldenRingFaceGen,
};
