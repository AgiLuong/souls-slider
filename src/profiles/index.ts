import { registerProfile } from "../engine.js";
import { eldenRingProfile } from "./elden-ring.js";

/**
 * Profile registry. Adding a game = write src/profiles/<game>.ts
 * (schema + mapping) and add one registerProfile line here.
 * Engine, ratios, and eval stay untouched.
 */
registerProfile(eldenRingProfile);

export { eldenRingProfile };
