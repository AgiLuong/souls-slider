import type { FaceGenSpec, GameProfile } from "../types.js";
import {
  FaceGenParseError,
  parseCtl,
  parseEgm,
  parseTri,
  type CtlFile,
  type EgmFile,
  type TriFile,
} from "./parse.js";

/**
 * FaceGen face-space math (game-agnostic; per-game data is the profile's
 * FaceGenSpec). A face is coefficients s in GS-dimensional symmetric-mode
 * space; vertices v = mean + Σ s_j * delta_j. Sliders adjust s through
 * control vectors:
 *   linear control i:  q_i = c_i·s,  s' = s + (q_i' - q_i)·c_i  (‖c_i‖=1)
 *   age/gender:        q = offset + c·s, set jointly via the 2x2
 *                      covariance inverse so they don't interfere
 *   caricature:        q_c = ‖M(Δs - Δs_ag)‖ / sqrt(GS-2), rescale the
 *                      non-age/gender deviation from the race mean
 * Formulas per FaceSouls wiki "Fundamentals (about FaceGen)".
 * Asymmetric modes are ignored (creator doesn't expose them).
 */

export interface FaceGenModel {
  tri: TriFile;
  egm: EgmFile;
  ctl: CtlFile;
  spec: FaceGenSpec;
  /** Render vertex count (TRI V; stat-morph extras excluded). */
  vertexCount: number;
  /** Triangulated index list (triangles + quads split). */
  indices: Uint32Array;
}

export function createFaceGenModel(
  profile: GameProfile,
  files: { tri: ArrayBuffer; egm: ArrayBuffer; ctl: ArrayBuffer },
): FaceGenModel {
  if (!profile.facegen) {
    throw new FaceGenParseError(
      `${profile.name} profile has no FaceGen spec`,
      "model",
    );
  }
  const tri = parseTri(files.tri);
  const egm = parseEgm(files.egm);
  const ctl = parseCtl(files.ctl);

  const triTotal = tri.vertexCount + tri.statMorphVertexCount;
  if (egm.vertexCount !== triTotal) {
    throw new FaceGenParseError(
      `EGM vertex count ${egm.vertexCount} != TRI V+K ${triTotal} — ` +
        `files don't belong to the same face model`,
      "model",
    );
  }
  if (ctl.GS !== egm.symModes || ctl.GA !== egm.asymModes) {
    throw new FaceGenParseError(
      `CTL basis GS/GA ${ctl.GS}/${ctl.GA} != EGM modes ` +
        `${egm.symModes}/${egm.asymModes} — mismatched file set`,
      "model",
    );
  }
  if (ctl.geoBasisVersion !== egm.geoBasisVersion) {
    throw new FaceGenParseError(
      `geometry basis version mismatch: CTL ${ctl.geoBasisVersion} vs ` +
        `EGM ${egm.geoBasisVersion} — mismatched file set`,
      "model",
    );
  }
  for (const [sliderId, c] of Object.entries(profile.facegen.controls)) {
    if (c.control >= 100 && c.control - 100 >= ctl.shapeControls.length) {
      throw new FaceGenParseError(
        `slider ${sliderId} maps to shape control ${c.control - 100} but ` +
          `CTL only has ${ctl.shapeControls.length} — wrong game's files?`,
        "model",
      );
    }
  }

  const indices: number[] = [];
  for (const i of tri.triangles) indices.push(i);
  for (let q = 0; q < tri.quads.length; q += 4) {
    const [a, b, c, d] = [
      tri.quads[q]!, tri.quads[q + 1]!, tri.quads[q + 2]!, tri.quads[q + 3]!,
    ];
    indices.push(a, b, c, a, c, d);
  }
  return {
    tri,
    egm,
    ctl,
    spec: profile.facegen,
    vertexCount: tri.vertexCount,
    indices: Uint32Array.from(indices),
  };
}

// ------------------------------------------------------------ vector ops

function dot(a: Float32Array, b: Float32Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!;
  return s;
}
function addScaled(s: Float32Array, c: Float32Array, k: number) {
  for (let i = 0; i < s.length; i++) s[i]! += k * c[i]!;
}

/** Race used by the creator (generic "All"). */
function race(model: FaceGenModel) {
  return model.ctl.races[0]!;
}

// ------------------------------------------------------- control getters

export function getAge(model: FaceGenModel, s: Float32Array): number {
  const r = race(model);
  return r.ageOffset + dot(r.ageCoeff, s);
}
export function getGender(model: FaceGenModel, s: Float32Array): number {
  const r = race(model);
  return r.genderOffset + dot(r.genderCoeff, s);
}

/** Orthonormal age/gender basis (Gram-Schmidt), for caricature. */
function ageGenderBasis(model: FaceGenModel) {
  const r = race(model);
  const a = Float32Array.from(r.ageCoeff);
  const na = Math.sqrt(dot(a, a)) || 1;
  for (let i = 0; i < a.length; i++) a[i]! /= na;
  const g = Float32Array.from(r.genderCoeff);
  const proj = dot(a, g);
  for (let i = 0; i < g.length; i++) g[i]! -= proj * a[i]!;
  const ng = Math.sqrt(dot(g, g)) || 1;
  for (let i = 0; i < g.length; i++) g[i]! /= ng;
  return { a, g };
}

function deviationParts(model: FaceGenModel, s: Float32Array) {
  const r = race(model);
  const dev = new Float32Array(s.length);
  for (let i = 0; i < s.length; i++) dev[i] = s[i]! - r.mean[i]!;
  const { a, g } = ageGenderBasis(model);
  const agDev = new Float32Array(s.length);
  addScaled(agDev, a, dot(a, dev));
  addScaled(agDev, g, dot(g, dev));
  const rest = new Float32Array(s.length);
  for (let i = 0; i < s.length; i++) rest[i] = dev[i]! - agDev[i]!;
  return { dev, agDev, rest };
}

export function getCaricature(model: FaceGenModel, s: Float32Array): number {
  const r = race(model);
  const { rest } = deviationParts(model, s);
  const GS = model.ctl.GS;
  let normSq = 0;
  for (let row = 0; row < GS; row++) {
    let acc = 0;
    for (let col = 0; col < GS; col++) {
      acc += r.geoDensity[row * GS + col]! * rest[col]!;
    }
    normSq += acc * acc;
  }
  return Math.sqrt(normSq) / Math.sqrt(Math.max(1, GS - 2));
}

// ------------------------------------------------------- control setters

function setAgeGender(
  model: FaceGenModel,
  s: Float32Array,
  ageTarget: number | null,
  genderTarget: number | null,
) {
  const r = race(model);
  const ca = r.ageCoeff;
  const cg = r.genderCoeff;
  const dAge = ageTarget === null ? 0 : ageTarget - getAge(model, s);
  const dGender = genderTarget === null ? 0 : genderTarget - getGender(model, s);
  // λ = [[‖ca‖², ca·cg],[cg·ca, ‖cg‖²]]⁻¹ [dAge, dGender]
  const aa = dot(ca, ca);
  const ag = dot(ca, cg);
  const gg = dot(cg, cg);
  const det = aa * gg - ag * ag;
  if (Math.abs(det) < 1e-12) {
    throw new FaceGenParseError(
      "age/gender control vectors are degenerate in this CTL",
      "model",
    );
  }
  const la = (gg * dAge - ag * dGender) / det;
  const lg = (aa * dGender - ag * dAge) / det;
  addScaled(s, ca, la);
  addScaled(s, cg, lg);
}

function setCaricature(model: FaceGenModel, s: Float32Array, target: number) {
  const r = race(model);
  const q = Math.max(0.01, target);
  const q0 = getCaricature(model, s);
  if (q0 <= 0) return; // at race mean: nothing to scale (game behaves same)
  const { agDev, rest } = deviationParts(model, s);
  for (let i = 0; i < s.length; i++) {
    s[i] = r.mean[i]! + (q / q0) * rest[i]! + agDev[i]!;
  }
}

function setLinearControl(
  model: FaceGenModel,
  s: Float32Array,
  controlIndex: number,
  target: number,
) {
  const c = model.ctl.shapeControls[controlIndex]!.coeff;
  if (dot(c, c) === 0) return; // degenerate control in file; ignore
  const q0 = dot(c, s);
  // ‖c‖ = 1 per spec, so s += (q' - q)·c sets q exactly. Divide by ‖c‖²
  // anyway: identical when unit, still exact if a file deviates.
  addScaled(s, c, (target - q0) / dot(c, c));
}

/** GUI slider 0..255 -> internal control value. */
export function guiToInternal(
  guiValue: number,
  internalMin: number,
  internalMax: number,
): number {
  return internalMin + (guiValue / 255) * (internalMax - internalMin);
}
export function internalToGui(
  internal: number,
  internalMin: number,
  internalMax: number,
): number {
  return Math.round(
    (255 * (internal - internalMin)) / (internalMax - internalMin),
  );
}

/**
 * Coefficients for a full set of GUI slider values: start at s=0 (mean
 * face), apply sliders in the profile's sequence order, clip if specced.
 * Sliders absent from `values` are left at whatever earlier controls
 * imply (not forced to neutral), matching sequential creator adjustment.
 */
export function coefficientsFromSliders(
  model: FaceGenModel,
  values: Record<string, number>,
): Float32Array {
  const s = new Float32Array(model.ctl.GS);
  for (const sliderId of model.spec.sequence) {
    const gui = values[sliderId];
    const control = model.spec.controls[sliderId];
    if (gui === undefined || !control) continue;
    const target = guiToInternal(gui, control.internalMin, control.internalMax);
    if (control.control === 10) setAgeGender(model, s, target, null);
    else if (control.control === 20) setAgeGender(model, s, null, target);
    else if (control.control === 30) setCaricature(model, s, target);
    else setLinearControl(model, s, control.control - 100, target);
  }
  if (model.spec.coefficientClip) {
    const [lo, hi] = model.spec.coefficientClip;
    for (let i = 0; i < s.length; i++) {
      s[i] = Math.max(lo, Math.min(hi, s[i]!));
    }
  }
  return s;
}

/** Read current GUI slider values back from coefficients. Note controls
 *  interdepend: after sequential application, earlier sliders may read
 *  back shifted by later ones — that's real creator behavior. */
export function slidersFromCoefficients(
  model: FaceGenModel,
  s: Float32Array,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [sliderId, control] of Object.entries(model.spec.controls)) {
    let q: number;
    if (control.control === 10) q = getAge(model, s);
    else if (control.control === 20) q = getGender(model, s);
    else if (control.control === 30) q = getCaricature(model, s);
    else q = dot(model.ctl.shapeControls[control.control - 100]!.coeff, s);
    out[sliderId] = internalToGui(q, control.internalMin, control.internalMax);
  }
  return out;
}

/** Reconstruct render-vertex positions: v = mean + Σ s_j·delta_j. */
export function reconstruct(
  model: FaceGenModel,
  s: Float32Array,
): Float32Array {
  const { tri, egm } = model;
  const V = model.vertexCount;
  const totalVerts = egm.vertexCount;
  const out = tri.vertices.slice(0, V * 3);
  for (let mode = 0; mode < egm.symModes; mode++) {
    const coeff = s[mode] ?? 0;
    if (coeff === 0) continue;
    const base = mode * totalVerts * 3;
    for (let i = 0; i < V * 3; i++) {
      out[i]! += coeff * egm.symDeltas[base + i]!;
    }
  }
  return out;
}
