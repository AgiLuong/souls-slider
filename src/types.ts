/**
 * Core types for the souls-slider translation engine.
 *
 * Pipeline: landmarks -> facial ratios -> calibrated curves -> slider values.
 * The engine is game-agnostic; each game is a {@link GameProfile} declaring
 * its slider schema and ratio->slider mapping. Adding a game (DS3,
 * Bloodborne, ...) = one profile module + one registry entry.
 */

/** One facial landmark. Coordinates are normalized image space (0..1),
 *  MediaPipe Face Mesh convention. `z` is relative depth (smaller = closer). */
export interface Landmark {
  x: number;
  y: number;
  z?: number;
}

/** A full landmark set. MediaPipe Face Mesh produces 468 points
 *  (478 with iris refinement). The engine requires >= 468. */
export interface LandmarkSet {
  points: Landmark[];
  /** Where the landmarks came from, e.g. "mediapipe-face-mesh", "synthetic". */
  source: string;
}

/** Named facial ratios, all dimensionless (normalized by face width/height
 *  or interocular distance). See ratios.ts for definitions. */
export type RatioSet = Record<string, number>;

/** One control in a game's character creator. */
export interface SliderDef {
  /** Stable machine id, e.g. "eyeSpacing". */
  id: string;
  /** Exact name as shown in the game's creator UI. */
  name: string;
  /** Creator menu group, e.g. "Face Structure > Eyes". */
  group: string;
  /** "slider" = numeric 0..255 (or min..max); "picker" = numbered thumbnail choice. */
  kind: "slider" | "picker";
  min: number;
  max: number;
  /** Value used when this control is not mapped from the photo. */
  defaultValue: number;
}

/**
 * Piecewise-linear calibration curve: ratio value -> slider value.
 * Anchors are [ratio, sliderValue] pairs sorted by ratio. Outside the
 * anchor range the output clamps to the end anchors (no extrapolation).
 * This is data, not code, so calibration = editing anchor points.
 */
export interface MappingCurve {
  /** Ratio id from ratios.ts that drives this slider. */
  ratio: string;
  anchors: ReadonlyArray<readonly [number, number]>;
  /** Base confidence 0..1 for this mapping before input-quality adjustments. */
  confidence: number;
  /** Why this ratio should drive this slider / calibration notes. */
  note?: string;
}

/** How one slider gets its value. */
export type SliderMapping =
  | { type: "curve"; curve: MappingCurve }
  | {
      type: "default";
      /** Why this slider cannot be derived from a frontal photo. */
      reason: string;
    };

/**
 * One deformation a slider applies to the shared base face mesh
 * (MediaPipe canonical face model, 468 vertices, cm units, x right,
 * y up, z out of the face; vertex i = landmark i). See src/preview/.
 *
 * The renderer is game-agnostic: a game declares, per slider, a list of
 * these ops. Slider at its neutral value (midpoint of min..max) applies
 * no deformation; extremes scale linearly to ±`amount`.
 */
export interface DeformationOp {
  /** Landmark indices anchoring the affected region. Weight falls off
   *  smoothly (Gaussian) with distance from the nearest anchor. */
  region: number[];
  /** Gaussian falloff sigma in cm. Default 2. */
  sigma?: number;
  axis: "x" | "y" | "z";
  /**
   * "shift": translate along axis by amount (cm).
   * "spread": translate along axis away from center plane (sign of the
   *   coordinate relative to `center`), amount in cm. For widening
   *   paired features (eyes, jaw sides).
   * "scale": scale coordinate about `center` by (1 + amount), amount is
   *   a fraction (0.3 = ±30% at slider extremes).
   */
  mode: "shift" | "spread" | "scale";
  /** Magnitude at slider extreme (cm, or fraction for "scale"). Signed:
   *  positive = effect when slider is above neutral. */
  amount: number;
  /** Center coordinate for "spread"/"scale" on this axis. Default 0. */
  center?: number;
  note?: string;
}

/** How a game's sliders deform the base mesh for the preview. */
export interface PreviewSpec {
  /** slider id -> deformation ops. Sliders absent here don't move the
   *  preview (picker/template/expression controls); the UI says so. */
  deformations: Record<string, DeformationOp[]>;
  /** Honesty note shown with the preview. */
  note?: string;
}

/**
 * One slider's FaceGen control (exact-geometry preview mode).
 * `control` is the FaceGen control id: 10 = age (gender-neutral),
 * 20 = gender (age-neutral), 30 = caricature/form emphasis
 * (age/gender-neutral), 100+i = i-th geometry-symmetric linear control
 * in the .CTL file. GUI slider 0..255 maps linearly to
 * internalMin..internalMax (ranges may be reversed per slider).
 */
export interface FaceGenSliderControl {
  control: number;
  internalMin: number;
  internalMax: number;
}

/**
 * Bring-your-own-game-files FaceGen spec. The game ships FaceGen
 * middleware data (.TRI mean mesh, .EGM principal-component deltas,
 * .CTL controls); we cannot redistribute those assets, so the user
 * supplies files extracted from their own copy and everything is parsed
 * client-side. Parsers/math in src/facegen/ are game-agnostic; this
 * spec is the per-game data.
 */
export interface FaceGenSpec {
  /** Expected file names (hints for UI copy; detection is by content). */
  files: { tri: string; egm: string; ctl: string };
  /** slider id -> FaceGen control. Sliders absent here (e.g. Bone
   *  Structure picker) don't affect the exact preview. */
  controls: Record<string, FaceGenSliderControl>;
  /** Order sliders are applied to coefficients (controls interdepend,
   *  so order matters). Slider ids, creator sequence. */
  sequence: string[];
  /** Coefficient clip range applied after sequencing, if the game clips. */
  coefficientClip?: [number, number];
  note?: string;
}

/** Everything the engine needs to know about one game. */
export interface GameProfile {
  id: string;
  name: string;
  /** Slider schema in exact character-creator order. */
  sliders: SliderDef[];
  /** Mapping per slider id. Every slider id must appear exactly once. */
  mapping: Record<string, SliderMapping>;
  /** Provenance of the schema (source + verification status). */
  schemaSource: string;
  /** Optional in-game-look preview: how sliders deform the base mesh. */
  preview?: PreviewSpec;
  /** Optional exact FaceGen preview from user-supplied game files. */
  facegen?: FaceGenSpec;
}

/** Result for one slider. */
export interface SliderResult {
  id: string;
  name: string;
  group: string;
  kind: "slider" | "picker";
  /** Final value, rounded, within [min, max]. */
  value: number;
  /** 0..1. Low for defaulted sliders and clamped/extrapolated inputs. */
  confidence: number;
  /** "mapped" = derived from photo ratios; "defaulted" = not derivable. */
  status: "mapped" | "defaulted";
  /** Ratio that drove it (mapped only). */
  ratio?: string;
  ratioValue?: number;
  /** True when the ratio fell outside the calibrated anchor range. */
  clamped?: boolean;
  /** Explanation for defaulted sliders. */
  reason?: string;
}

/** Full translation output. */
export interface TranslationResult {
  game: string;
  sliders: SliderResult[];
  ratios: RatioSet;
  /** Fraction of sliders derived from the photo (0..1). */
  coverage: number;
  warnings: string[];
}
