# souls-slider

Turn a face photo into character-creation slider values for Souls games.
Elden Ring first; the engine is game-agnostic so DS3 / Bloodborne /
Demon's Souls profiles can slot in later.

Existing tools (PlayableMe, the Elden Slider iOS app) produce rough
likenesses. This project aims to do better by treating calibration as a
measured, testable problem instead of a one-shot guess: every mapping is
data (anchor points), every claim about quality comes from an eval
harness with ground-truth cases.

## Status (honest)

**v0 core engine. Not yet calibrated against real faces.**

- ✅ Translation pipeline: landmarks → 35 facial ratios → calibrated
  curves → 61 Elden Ring controls (37 mapped from photo, 24 defaulted
  with stated reasons — mostly depth/protrusion controls a frontal
  photo can't see).
- ✅ Eval harness with headline score, per-slider MAE/RMSE, ±16/±32 hit
  rates, coverage, worst-slider report, per-source breakdown.
- ✅ 24 tests: ratio extraction vs known synthetic geometry, curve
  monotonicity/clamping, schema completeness, framework test (throwaway
  game profile), eval regression vs recorded baseline.
- ⚠️ Mapping anchors are anthropometric guesses (typical ratio → 128).
  The seed eval cases are synthetic archetypes with authored ground
  truth, so the current headline score (~99) measures *pipeline
  consistency*, **not** real-photo likeness. Real calibration needs
  photo + slider ground-truth pairs (see Calibration).
- ⚠️ Slider schema sourced from PlayableMe's published gallery
  (faces 3 + 6, identical schema, fetched 2026-12-26), not yet verified
  against the game itself. Slider *direction* assumptions (e.g. which
  way Eye Slant moves) are flagged in the profile and need in-creator
  verification.
- ✅ Frontend: static Vite page, MediaPipe Face Landmarker in-browser
  (photo never leaves the device; only the WASM runtime + model load
  from CDN on first use), drag-drop upload → grouped slider list with
  copy/download. Deploys to GitHub Pages via Actions (see Deploy).
- ✅ 3D preview, two modes: approximate (generic base face deformed by
  slider values) and exact FaceGen geometry from user-supplied game
  files. Sliders are tweakable live with generated-vs-tweaked deltas —
  the calibration scoring surface. See Preview / FaceGen mode.

## Architecture

```
photo ──(web/, MediaPipe in-browser)──▶ 468 landmarks
landmarks ──src/ratios.ts──▶ 35 normalized facial ratios
ratios ──src/engine.ts + profile curves──▶ slider values + confidence
```

- `src/types.ts` — core types; `GameProfile` is the extension point.
- `src/landmarks.ts` — MediaPipe index map, validation, extractor
  interface (image→landmarks is the frontend's job; Node adapter stubbed).
- `src/ratios.ts` — ratio extraction; every ratio documented with the
  landmark indices it uses (`RATIO_META`).
- `src/curve.ts` — piecewise-linear calibration curves. Anchors are
  data in profile modules; recalibrating = editing numbers, not code.
- `src/engine.ts` — game-agnostic engine + profile registry.
- `src/profiles/elden-ring.ts` — Elden Ring schema (61 controls, creator
  order/groups) + v0 mapping. **Adding a game = one module like this +
  one line in `src/profiles/index.ts`** (proven by a test with a
  throwaway profile).
- `src/eval/` — metrics, report formatter, CLI runner, synthetic-face
  generator for known-geometry tests.
- `data/` — seed eval cases, PlayableMe gallery slider sets
  (distribution sanity only), recorded baseline.
- `web/` + `index.html` — frontend. `web/mediapipe.ts` implements the
  core `LandmarkExtractor` interface with @mediapipe/tasks-vision;
  `web/format.ts` is pure grouping/copy formatting (unit-tested);
  `web/main.ts` is DOM wiring. Vite `base: './'` so the build works
  under the Pages project subpath `/souls-slider/`.
- `src/preview/` — approximate-preview deformation engine (pure math):
  a profile's `PreviewSpec` declares per-slider deformation ops over the
  shared base mesh; renderer (`web/preview.ts`, Three.js) is
  game-agnostic.
- `src/facegen/` — exact-preview parsers (.TRI/.EGM/.CTL) + FaceGen
  coefficient math, game-agnostic; per-game control table lives in the
  profile (`FaceGenSpec`).

Each slider result carries value, confidence, mapped/defaulted status,
the driving ratio, and whether the input clamped outside the calibrated
range. Defaulted sliders always say why.

## Run it

```bash
npm install
npm run dev        # frontend dev server (Vite)
npm run build:web  # frontend -> dist-web/ (what Pages serves)
npm test           # vitest, 52 tests
npm run eval       # eval report on data/seed-cases.json
npm run eval -- path/to/cases.json --game elden-ring
npm run typecheck
npm run build      # core library tsc -> dist/
```

## Frontend

Upload (drag-drop or click) a straight-on portrait; MediaPipe Face
Landmarker detects 468 landmarks locally, the engine translates them,
and you get all 61 controls grouped as in the creator — value, bar,
mapped/default badge (defaults explain why), confidence — plus
copy-as-text, copy-as-JSON, and download. Multiple faces: largest is
used and the page says so. No face / tiny image / model-load failure
all produce explicit errors. A synthetic demo face button exercises
the pipeline without a photo.

**Privacy:** the photo is processed entirely in the browser and never
uploaded. The only network fetches are the MediaPipe WASM runtime
(jsDelivr) and model file (Google storage) on first use.

**Known limits:** v0 mapping is uncalibrated (see Status); smiling or
turned photos skew ratios (the page warns on tilt/asymmetry); depth
sliders and Bone Structure are defaulted; hair/beard/colors/age are
manual.

## Deploy (GitHub Pages)

`.github/workflows/deploy.yml` builds and deploys `dist-web/` on every
push to `main`. One-time setup in the repo: **Settings → Pages →
Build and deployment → Source: GitHub Actions**. The site then lives
at https://agiluong.github.io/souls-slider/ .

## Preview (what it looks like in-game, approximately)

After a photo (or the synthetic demo), the page renders a 3D face from
the slider values. Every slider row is tweakable (range + number input);
the preview updates live, tweaked values show their delta from the
generated value, "Reset to generated" restores them, and copy/download
export the tweaked set (marked † in text; JSON carries
`generatedValue` + `delta`). This is the calibration scoring surface:
generate → look → tweak until it resembles → export the deltas.

**Approximate mode (default).** Base mesh is MediaPipe's canonical face
model (468 vertices, vertex i = landmark i) from
[google-ai-edge/mediapipe](https://github.com/google-ai-edge/mediapipe)
`mediapipe/modules/face_geometry/data/canonical_face_model.obj`,
Apache License 2.0 — a generic statistical face, not a game asset. Each
game profile declares how its sliders deform that mesh
(`src/profiles/elden-ring-preview.ts`: 59/61 Elden Ring sliders move the
preview; Bone Structure picker and Facial Aesthetic don't). Ops are
region-anchored (landmark groups, Gaussian falloff) shift/spread/scale;
neutral slider = no deformation. Directions/magnitudes are authored
approximations from slider names, **not measured from the game** — same
verification status as the mapping curves. Adding a game = profile
module with its own deformation map; engine/renderer unchanged (proven
by a throwaway-profile test).

## FaceGen mode (exact geometry, bring your own game files)

FromSoftware's creator runs on FaceGen middleware: face = mean mesh
(.TRI) + 50 symmetric principal-component modes (.EGM) driven by
controls (.CTL). We can't ship those assets, so exact mode is
bring-your-own: extract `.tri` / `.egm` / `si.ctl` from your own copy
of the game with modding tools (e.g. Smithbox/UXM), drop them on the
page (any order; detected by magic bytes), and the preview switches to
the game's exact geometry, labeled as such. Files are parsed entirely
in your browser and never uploaded. We don't provide the files or
extraction instructions beyond naming the tools.

Implementation (`src/facegen/`, game-agnostic; Elden Ring control table
in `src/profiles/elden-ring-facegen.ts`):

- Parsers for .TRI (FRTRI003), .EGM (FREGM002), .CTL (FRCTL001) per the
  FaceGen SDK manual's file-format spec (little-endian, "unsigned long"
  as uint32). Magic/count/size validation with loud, specific errors —
  packed/compressed or mismatched files are rejected with diagnostics
  rather than rendered as garbage. Cross-file checks: EGM vertex count
  vs TRI V+K, CTL basis sizes vs EGM modes, geometry basis versions.
- Math: coefficients s (50 symmetric modes; asymmetric ignored, as in
  the creator), v = mean + Σ s_j·delta_j. Linear controls
  q_i = c_i·s, s' = s + (q_i' − q_i)·c_i; age/gender set jointly via
  the 2×2 covariance inverse (no mutual interference); caricature
  (Form Emphasis) rescales deviation from the race mean excluding the
  age/gender subspace. GUI 0–255 maps to per-slider internal ranges
  (some reversed, e.g. Nose Size 10..−10), applied in the game's
  sequence order, coefficients clipped to the game's range.
- Control table (slider → control id + internal range + sequence)
  from the [FaceSouls](https://github.com/lexlayer93/FaceSouls)
  project's Elden Ring menu data and its wiki's FaceGen fundamentals
  summary. Sequence entries 121/126 have no menu slider in our schema
  (likely Bone Structure internals) and are skipped.

**Verification status:** parsers + math are unit-tested exactly against
synthetic .TRI/.EGM/.CTL fixtures built byte-by-byte from the spec
(known geometry; parse, reconstruct, slider round-trips, age/gender
joint solve, caricature). The full UI path (drop files → exact mesh →
tweak sliders) was verified live with a synthetic 50-mode file set.
**Not yet verified against real Elden Ring files** — first real test is
dropping actual extracted files in; if a layout detail differs (e.g.
label string termination, newer CTL trailing densities, mesh axis
conventions), the parsers are built to say exactly where they choked.
Skin texture (.EGT), hair, and Bone Structure template selection are
not rendered; exact mode is geometry only, uniform skin material.

Legal: this project ships no FromSoftware/FaceGen assets and no game
data. Exact mode only reads files the user supplies from their own
copy, locally. Not affiliated with FromSoftware, Bandai Namco, or
Singular Inversions (FaceGen).

## Eval: how good is the translation?

Dataset cases are JSON:

```json
{
  "id": "case-1",
  "source": "synthetic | manual-preset | photo-pair",
  "game": "elden-ring",
  "ratios": { "eyeSpacingRatio": 0.23 },
  "groundTruthSliders": { "eyeSpacing": 128 },
  "notes": "where this came from"
}
```

Cases may carry full `landmarks` instead of `ratios`. Ground truth may
be partial — only listed sliders are scored. The report gives a
headline score `100 * (1 - MAE/255)`, MAE/RMSE in slider units,
% within ±16 / ±32, coverage (% sliders mapped vs defaulted), worst
sliders, and a per-source breakdown so synthetic and real cases are
never conflated. `data/baseline.json` records floors the regression
test enforces; update it deliberately when anchors or data change.

## Calibration (the actual work ahead)

1. **Collect ground truth.** Best sources: (a) faces made by hand in
   the creator from a reference photo, sliders recorded (r/SoulsSliders
   style, but paired with the reference); (b) our own faces: dial in a
   likeness, record sliders + photo landmarks. Each pair becomes a
   `photo-pair` eval case.
2. **Fit anchors.** For each mapped slider, regress slider value on its
   ratio across cases; set anchor points from the fit. Watch worst-
   slider MAE, not just the headline.
3. **Verify directions in-game.** Several v0 curves assume slider
   direction; check each in the creator and flip anchors if wrong.
4. **Phase 2 (optimization loop).** Start from this engine's guess,
   render, compare against the photo (identity embedding + landmark
   distance), adjust sliders iteratively. Needs a renderer or a
   surrogate model trained on (sliders → screenshot) pairs. This is
   also how depth/protrusion sliders and Bone Structure selection get
   solved.

## Roadmap

- [x] Frontend upload page (MediaPipe in-browser, GitHub Pages)
- [ ] Portfolio project page linking to the tool
- [ ] In-game schema/direction verification
- [ ] Calibration dataset v1 (photo+slider pairs)
- [x] 3D preview (approximate + exact FaceGen BYO-files mode)
- [ ] Verify FaceGen mode against real extracted Elden Ring files
- [ ] DS3 / Bloodborne profiles (mapping + preview deformation + FaceGen table)
- [ ] Phase-2 optimization loop

## License

MIT. Not affiliated with FromSoftware or Bandai Namco.
