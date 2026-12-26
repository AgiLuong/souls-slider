import { translateRatios } from "../engine.js";
import { extractRatios } from "../ratios.js";
import type { GameProfile, LandmarkSet, RatioSet } from "../types.js";

/**
 * Evaluation harness: how good is the face translation, in numbers.
 *
 * A dataset case pairs an input (landmarks or pre-extracted ratios) with
 * ground-truth slider values. Ground truth quality depends on the case
 * source — synthetic cases measure pipeline consistency against authored
 * expectations; real photo+slider pairs (future calibration set) measure
 * actual likeness accuracy. Reports always break down by source so the
 * two are never conflated.
 */

export interface EvalCase {
  id: string;
  /** e.g. "synthetic", "playableme-gallery", "manual-preset", "photo-pair" */
  source: string;
  game: string;
  /** Provide one of landmarks / ratios. */
  landmarks?: LandmarkSet;
  ratios?: RatioSet;
  /** Ground-truth slider values by slider id. May be partial:
   *  only listed sliders are scored. */
  groundTruthSliders: Record<string, number>;
  notes?: string;
}

export interface SliderScore {
  id: string;
  n: number;
  mae: number;
  rmse: number;
  worstError: number;
}

export interface EvalReport {
  game: string;
  cases: number;
  /** Slider predictions scored (sum over cases of ground-truth entries). */
  scoredPredictions: number;
  mae: number;
  rmse: number;
  /** Fraction of scored predictions within +/-16 of ground truth (of 255). */
  within16: number;
  within32: number;
  /** Fraction of schema sliders the engine maps from photo (not defaulted). */
  coverage: number;
  /**
   * Headline score 0..100: 100 * (1 - MAE/255), i.e. average slider
   * accuracy as a percentage. Deliberately simple and hard to game;
   * read it alongside within16/within32 and coverage.
   */
  headlineScore: number;
  perSlider: SliderScore[];
  /** Five sliders with highest MAE (n>=1). */
  worstSliders: SliderScore[];
  bySource: Record<string, { cases: number; mae: number; within32: number }>;
}

export function evaluate(cases: EvalCase[], profile: GameProfile): EvalReport {
  const relevant = cases.filter((c) => c.game === profile.id);
  const errors: number[] = [];
  const perSliderErrors = new Map<string, number[]>();
  const bySource = new Map<string, { cases: number; errors: number[] }>();
  let coverage = 0;

  for (const c of relevant) {
    const ratios = c.ratios ?? extractRatios(c.landmarks!);
    const result = translateRatios(ratios, profile);
    coverage = result.coverage;
    const predicted = new Map(result.sliders.map((s) => [s.id, s.value]));
    const src = bySource.get(c.source) ?? { cases: 0, errors: [] };
    src.cases++;
    for (const [id, truth] of Object.entries(c.groundTruthSliders)) {
      const pred = predicted.get(id);
      if (pred === undefined) continue;
      const err = Math.abs(pred - truth);
      errors.push(err);
      src.errors.push(err);
      const list = perSliderErrors.get(id) ?? [];
      list.push(err);
      perSliderErrors.set(id, list);
    }
    bySource.set(c.source, src);
  }

  const mae = errors.length ? errors.reduce((a, b) => a + b, 0) / errors.length : 0;
  const rmse = errors.length
    ? Math.sqrt(errors.reduce((a, b) => a + b * b, 0) / errors.length)
    : 0;
  const frac = (tol: number) =>
    errors.length ? errors.filter((e) => e <= tol).length / errors.length : 0;

  const perSlider: SliderScore[] = [...perSliderErrors.entries()]
    .map(([id, errs]) => ({
      id,
      n: errs.length,
      mae: errs.reduce((a, b) => a + b, 0) / errs.length,
      rmse: Math.sqrt(errs.reduce((a, b) => a + b * b, 0) / errs.length),
      worstError: Math.max(...errs),
    }))
    .sort((a, b) => b.mae - a.mae);

  return {
    game: profile.id,
    cases: relevant.length,
    scoredPredictions: errors.length,
    mae,
    rmse,
    within16: frac(16),
    within32: frac(32),
    coverage,
    headlineScore: 100 * (1 - mae / 255),
    perSlider,
    worstSliders: perSlider.slice(0, 5),
    bySource: Object.fromEntries(
      [...bySource.entries()].map(([source, v]) => [
        source,
        {
          cases: v.cases,
          mae: v.errors.length ? v.errors.reduce((a, b) => a + b, 0) / v.errors.length : 0,
          within32: v.errors.length
            ? v.errors.filter((e) => e <= 32).length / v.errors.length
            : 0,
        },
      ]),
    ),
  };
}

export function formatReport(r: EvalReport): string {
  const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
  const lines: string[] = [
    `souls-slider eval — ${r.game}`,
    `cases: ${r.cases}  scored predictions: ${r.scoredPredictions}`,
    ``,
    `HEADLINE SCORE   ${r.headlineScore.toFixed(1)} / 100   (100 * (1 - MAE/255))`,
    `MAE              ${r.mae.toFixed(1)} slider units (of 255)`,
    `RMSE             ${r.rmse.toFixed(1)}`,
    `within +/-16     ${pct(r.within16)}`,
    `within +/-32     ${pct(r.within32)}`,
    `coverage         ${pct(r.coverage)} of sliders mapped from photo (rest defaulted)`,
    ``,
    `by source:`,
    ...Object.entries(r.bySource).map(
      ([src, v]) =>
        `  ${src.padEnd(20)} cases=${v.cases}  MAE=${v.mae.toFixed(1)}  within32=${pct(v.within32)}`,
    ),
    ``,
    `worst sliders (by MAE):`,
    ...r.worstSliders.map(
      (s) =>
        `  ${s.id.padEnd(24)} n=${s.n}  MAE=${s.mae.toFixed(1)}  RMSE=${s.rmse.toFixed(1)}  worst=${s.worstError}`,
    ),
  ];
  return lines.join("\n");
}
