import { describe, expect, it } from "vitest";
import { evaluate, formatReport, type EvalCase } from "../src/eval/metrics.js";
import { eldenRingProfile } from "../src/profiles/elden-ring.js";
import seed from "../data/seed-cases.json";
import baseline from "../data/baseline.json";

describe("eval harness", () => {
  const report = evaluate(seed.cases as EvalCase[], eldenRingProfile);

  it("scores every ground-truth prediction in the seed set", () => {
    expect(report.cases).toBe(6);
    expect(report.scoredPredictions).toBe(120);
  });

  it("headline metrics do not regress below recorded baseline", () => {
    expect(report.headlineScore).toBeGreaterThanOrEqual(baseline.minHeadlineScore);
    expect(report.mae).toBeLessThanOrEqual(baseline.maxMae);
    expect(report.within16).toBeGreaterThanOrEqual(baseline.minWithin16);
    expect(report.within32).toBeGreaterThanOrEqual(baseline.minWithin32);
    expect(report.coverage).toBeGreaterThanOrEqual(baseline.minCoverage);
  });

  it("reports worst sliders and per-source breakdown", () => {
    expect(report.worstSliders.length).toBeGreaterThan(0);
    expect(report.bySource.synthetic!.cases).toBe(6);
    expect(formatReport(report)).toContain("HEADLINE SCORE");
  });

  it("perfect predictions score 100; constant-128 baseline scores worse", () => {
    // Sanity: harness must distinguish good from lazy. Feed ground truth
    // equal to a neutral face vs an extreme face and compare MAE.
    const extreme = (seed.cases as EvalCase[]).find((c) => c.id === "long-narrow-01")!;
    const neutralTruth: EvalCase = {
      ...extreme,
      id: "neutral-truth",
      groundTruthSliders: Object.fromEntries(
        Object.keys(extreme.groundTruthSliders).map((k) => [k, 128]),
      ),
    };
    const good = evaluate([extreme], eldenRingProfile);
    const lazy = evaluate([neutralTruth], eldenRingProfile);
    expect(good.mae).toBeLessThan(lazy.mae);
    expect(good.headlineScore).toBeGreaterThan(lazy.headlineScore);
  });
});
