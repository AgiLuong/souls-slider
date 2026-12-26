import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { getProfile } from "../engine.js";
import "../profiles/index.js";
import { evaluate, formatReport, type EvalCase } from "./metrics.js";

/** CLI: npm run eval [-- path/to/cases.json] [--game elden-ring] */
const args = process.argv.slice(2);
const gameFlag = args.indexOf("--game");
const game = gameFlag >= 0 ? args[gameFlag + 1]! : "elden-ring";
const positional = args.filter((a, i) => !a.startsWith("--") && i !== gameFlag + 1);

const here = dirname(fileURLToPath(import.meta.url));
const defaultPath = join(here, "..", "..", "data", "seed-cases.json");
const path = positional[0] ?? defaultPath;

const raw = JSON.parse(readFileSync(path, "utf8")) as { cases: EvalCase[] };
const report = evaluate(raw.cases, getProfile(game));
console.log(formatReport(report));
console.log(
  "\nNote: seed cases are synthetic archetypes with authored ground truth.\n" +
    "They measure pipeline consistency, not real-photo likeness. See README.",
);
