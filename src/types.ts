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
