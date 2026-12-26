import type { SliderResult, TranslationResult } from "../src/types.js";

/** Pure formatting/grouping logic for the frontend (unit-tested). */

export interface SliderGroup {
  group: string;
  sliders: SliderResult[];
}

/** Group sliders preserving creator order (first-seen group order). */
export function groupSliders(sliders: SliderResult[]): SliderGroup[] {
  const groups: SliderGroup[] = [];
  const byName = new Map<string, SliderGroup>();
  for (const s of sliders) {
    let g = byName.get(s.group);
    if (!g) {
      g = { group: s.group, sliders: [] };
      byName.set(s.group, g);
      groups.push(g);
    }
    g.sliders.push(s);
  }
  return groups;
}

export interface HeadlineStats {
  total: number;
  mapped: number;
  defaulted: number;
  coveragePct: number;
}

export function headlineStats(result: TranslationResult): HeadlineStats {
  const mapped = result.sliders.filter((s) => s.status === "mapped").length;
  return {
    total: result.sliders.length,
    mapped,
    defaulted: result.sliders.length - mapped,
    coveragePct: Math.round(result.coverage * 100),
  };
}

/** Plain-text list grouped for reading while standing in the creator. */
export function formatText(result: TranslationResult, gameName: string): string {
  const stats = headlineStats(result);
  const lines: string[] = [
    `${gameName} face sliders (souls-slider)`,
    `${stats.mapped}/${stats.total} mapped from photo (${stats.coveragePct}% coverage); ` +
      `defaulted values marked * — set those by eye.`,
    "",
  ];
  for (const g of groupSliders(result.sliders)) {
    lines.push(g.group);
    for (const s of g.sliders) {
      const mark = s.status === "defaulted" ? " *" : "";
      lines.push(`  ${s.name}: ${s.value}${mark}`);
    }
    lines.push("");
  }
  return lines.join("\n").trimEnd() + "\n";
}

/** JSON export: values plus status/confidence/reason per slider. */
export function formatJson(result: TranslationResult): string {
  return (
    JSON.stringify(
      {
        game: result.game,
        coverage: result.coverage,
        warnings: result.warnings,
        sliders: result.sliders.map((s) => ({
          id: s.id,
          name: s.name,
          group: s.group,
          value: s.value,
          status: s.status,
          confidence: Math.round(s.confidence * 100) / 100,
          ...(s.reason ? { reason: s.reason } : {}),
        })),
      },
      null,
      2,
    ) + "\n"
  );
}

export function confidenceLabel(confidence: number): "high" | "medium" | "low" {
  if (confidence >= 0.7) return "high";
  if (confidence >= 0.4) return "medium";
  return "low";
}
