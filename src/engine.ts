import { evalCurve, validateCurve } from "./curve.js";
import { extractRatios } from "./ratios.js";
import type {
  GameProfile,
  LandmarkSet,
  RatioSet,
  SliderResult,
  TranslationResult,
} from "./types.js";

/**
 * Game-agnostic translation engine. Profiles declare schema + mapping;
 * this module never mentions a specific game.
 */

const registry = new Map<string, GameProfile>();

export function registerProfile(profile: GameProfile): void {
  const problems = validateProfile(profile);
  if (problems.length > 0) {
    throw new Error(`invalid profile "${profile.id}": ${problems.join("; ")}`);
  }
  registry.set(profile.id, profile);
}

export function getProfile(id: string): GameProfile {
  const profile = registry.get(id);
  if (!profile) {
    throw new Error(
      `unknown game profile "${id}" (registered: ${[...registry.keys()].join(", ") || "none"})`,
    );
  }
  return profile;
}

export function listProfiles(): GameProfile[] {
  return [...registry.values()];
}

/** Structural checks every profile must pass (also run by tests). */
export function validateProfile(profile: GameProfile): string[] {
  const problems: string[] = [];
  const ids = new Set<string>();
  for (const slider of profile.sliders) {
    if (ids.has(slider.id)) problems.push(`duplicate slider id ${slider.id}`);
    ids.add(slider.id);
    if (slider.defaultValue < slider.min || slider.defaultValue > slider.max) {
      problems.push(`${slider.id}: defaultValue outside [min,max]`);
    }
    const mapping = profile.mapping[slider.id];
    if (!mapping) {
      problems.push(`${slider.id}: no mapping entry (map it or default it with a reason)`);
    } else if (mapping.type === "curve") {
      for (const p of validateCurve(mapping.curve)) {
        problems.push(`${slider.id}: ${p}`);
      }
      for (const [, y] of mapping.curve.anchors) {
        if (y < slider.min || y > slider.max) {
          problems.push(`${slider.id}: anchor value ${y} outside [${slider.min},${slider.max}]`);
        }
      }
    } else if (!mapping.reason.trim()) {
      problems.push(`${slider.id}: defaulted without a reason`);
    }
  }
  for (const id of Object.keys(profile.mapping)) {
    if (!ids.has(id)) problems.push(`mapping for unknown slider ${id}`);
  }
  return problems;
}

/** Translate pre-extracted ratios through a profile. Used by eval harness
 *  (dataset cases may carry ratios instead of full landmarks). */
export function translateRatios(ratios: RatioSet, profile: GameProfile): TranslationResult {
  const warnings: string[] = [];
  if (ratios.headTilt !== undefined && Math.abs(ratios.headTilt) > 0.08) {
    warnings.push("photo appears tilted (eye line not level); ratios may skew");
  }
  if (ratios.asymmetry !== undefined && ratios.asymmetry > 0.12) {
    warnings.push("face appears turned/asymmetric; frontal photo works best");
  }

  const sliders: SliderResult[] = profile.sliders.map((def) => {
    const mapping = profile.mapping[def.id]!;
    if (mapping.type === "default") {
      return {
        id: def.id,
        name: def.name,
        group: def.group,
        kind: def.kind,
        value: def.defaultValue,
        confidence: 0.1,
        status: "defaulted",
        reason: mapping.reason,
      };
    }
    const ratioValue = ratios[mapping.curve.ratio];
    if (ratioValue === undefined || !Number.isFinite(ratioValue)) {
      warnings.push(`${def.id}: ratio ${mapping.curve.ratio} missing; defaulted`);
      return {
        id: def.id,
        name: def.name,
        group: def.group,
        kind: def.kind,
        value: def.defaultValue,
        confidence: 0.05,
        status: "defaulted",
        reason: `ratio ${mapping.curve.ratio} unavailable`,
      };
    }
    const { value, clamped } = evalCurve(mapping.curve, ratioValue);
    return {
      id: def.id,
      name: def.name,
      group: def.group,
      kind: def.kind,
      value: Math.round(Math.min(def.max, Math.max(def.min, value))),
      // Clamped inputs are outside calibrated range: trust them less.
      confidence: clamped ? mapping.curve.confidence * 0.6 : mapping.curve.confidence,
      status: "mapped",
      ratio: mapping.curve.ratio,
      ratioValue,
      clamped,
    };
  });

  const mapped = sliders.filter((s) => s.status === "mapped").length;
  return {
    game: profile.id,
    sliders,
    ratios,
    coverage: sliders.length === 0 ? 0 : mapped / sliders.length,
    warnings,
  };
}

/** Full pipeline: landmarks -> ratios -> sliders. */
export function translate(set: LandmarkSet, profile: GameProfile): TranslationResult {
  return translateRatios(extractRatios(set), profile);
}
