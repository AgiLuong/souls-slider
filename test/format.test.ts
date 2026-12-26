import { describe, expect, it } from "vitest";
import { getProfile, translate } from "../src/index.js";
import { syntheticFace } from "../src/eval/synthetic.js";
import {
  confidenceLabel,
  formatJson,
  formatText,
  groupSliders,
  headlineStats,
} from "../web/format.js";

const result = translate(syntheticFace(), getProfile("elden-ring"));

describe("frontend formatting", () => {
  it("groups sliders in creator order without losing any", () => {
    const groups = groupSliders(result.sliders);
    expect(groups[0]!.group).toBe("Adjust Face Template");
    expect(groups.flatMap((g) => g.sliders)).toHaveLength(61);
    // Group order = first-seen order, no group repeats.
    expect(new Set(groups.map((g) => g.group)).size).toBe(groups.length);
  });

  it("headline stats match the result", () => {
    const stats = headlineStats(result);
    expect(stats.total).toBe(61);
    expect(stats.mapped + stats.defaulted).toBe(61);
    expect(stats.coveragePct).toBe(Math.round(result.coverage * 100));
  });

  it("text export lists every slider, defaults marked", () => {
    const text = formatText(result, "Elden Ring");
    for (const s of result.sliders) {
      expect(text).toContain(`${s.name}: ${s.value}`);
    }
    const defaulted = result.sliders.find((s) => s.status === "defaulted")!;
    expect(text).toContain(`${defaulted.name}: ${defaulted.value} *`);
    expect(text).toContain("Adjust Face Template");
  });

  it("JSON export round-trips with status and reasons", () => {
    const parsed = JSON.parse(formatJson(result));
    expect(parsed.game).toBe("elden-ring");
    expect(parsed.sliders).toHaveLength(61);
    const d = parsed.sliders.find(
      (s: { status: string }) => s.status === "defaulted",
    );
    expect(d.reason).toBeTruthy();
  });

  it("confidence labels bucket sensibly", () => {
    expect(confidenceLabel(0.9)).toBe("high");
    expect(confidenceLabel(0.5)).toBe("medium");
    expect(confidenceLabel(0.1)).toBe("low");
  });
});
