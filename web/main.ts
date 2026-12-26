import "./style.css";
import { getProfile, translate } from "../src/index.js";
import { syntheticFace } from "../src/eval/synthetic.js";
import type { LandmarkSet, TranslationResult } from "../src/types.js";
import {
  confidenceLabel,
  formatJson,
  formatText,
  groupSliders,
  headlineStats,
  type ValueOverrides,
} from "./format.js";
import { FacePreview } from "./preview.js";
import { sniffFaceGenFile, type FaceGenFileKind } from "../src/facegen/parse.js";
import { createFaceGenModel } from "../src/facegen/math.js";
import { FaceDetectionError, mediaPipeExtractor } from "./mediapipe.js";

const GAME_ID = "elden-ring";

const $ = <T extends HTMLElement>(id: string) =>
  document.getElementById(id) as T;

const dropzone = $("dropzone");
const fileInput = $<HTMLInputElement>("file-input");
const statusEl = $("status");
const errorEl = $("error");
const resultsEl = $("results");
const canvas = $<HTMLCanvasElement>("preview");
const overlayToggle = $<HTMLInputElement>("overlay-toggle");

let currentResult: TranslationResult | null = null;
let currentImage: HTMLImageElement | null = null;
let currentLandmarks: LandmarkSet | null = null;
/** Values as generated from the photo, and user tweaks on top. */
let generatedValues: Record<string, number> = {};
let tweaks: ValueOverrides = {};
let facePreview: FacePreview | null = null;
const rowControls = new Map<
  string,
  { range: HTMLInputElement; num: HTMLInputElement; delta: HTMLElement }
>();

function currentValues(): Record<string, number> {
  return { ...generatedValues, ...tweaks };
}

function refreshTweakUi() {
  const n = Object.keys(tweaks).length;
  const count = $("tweak-count");
  count.hidden = n === 0;
  count.textContent = n ? `${n} tweaked` : "";
  ($("reset-sliders") as HTMLButtonElement).hidden = n === 0;
}

function applyTweak(id: string, value: number) {
  if (value === generatedValues[id]) delete tweaks[id];
  else tweaks[id] = value;
  const controls = rowControls.get(id);
  if (controls) {
    controls.range.value = String(value);
    controls.num.value = String(value);
    const d = value - (generatedValues[id] ?? value);
    controls.delta.hidden = d === 0;
    controls.delta.textContent = d > 0 ? `+${d}` : String(d);
    controls.delta.title = `generated: ${generatedValues[id]}`;
  }
  refreshTweakUi();
  facePreview?.update(currentValues());
}

function ensurePreview() {
  if (!facePreview) {
    facePreview = new FacePreview(
      $<HTMLCanvasElement>("face-preview"),
      getProfile(GAME_ID),
    );
    window.addEventListener("resize", () => facePreview?.resize());
  }
  facePreview.resize();
  facePreview.update(currentValues());
}

function setStatus(msg: string) {
  statusEl.textContent = msg;
}
function setError(msg: string | null) {
  errorEl.hidden = !msg;
  errorEl.textContent = msg ?? "";
}

async function handleFile(file: File) {
  setError(null);
  if (!file.type.startsWith("image/")) {
    setError("That file isn't an image. Upload a JPG or PNG portrait.");
    return;
  }
  setStatus("Loading photo…");
  const url = URL.createObjectURL(file);
  const img = new Image();
  try {
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("could not decode image"));
      img.src = url;
    });
  } catch {
    setStatus("");
    setError("Could not read that image file. Try a different photo (JPG/PNG).");
    URL.revokeObjectURL(url);
    return;
  }

  setStatus("Detecting face (first run downloads the model)…");
  try {
    const { landmarks, facesFound } =
      await mediaPipeExtractor.extractDetailed(img);
    currentImage = img;
    const note =
      facesFound > 1
        ? `Found ${facesFound} faces — used the largest one.`
        : "";
    showResult(landmarks, note);
    setStatus("");
  } catch (err) {
    setStatus("");
    setError(
      err instanceof FaceDetectionError
        ? err.message
        : `Something went wrong: ${err instanceof Error ? err.message : String(err)}`,
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

function showResult(landmarks: LandmarkSet, note = "") {
  currentLandmarks = landmarks;
  const profile = getProfile(GAME_ID);
  currentResult = translate(landmarks, profile);
  generatedValues = Object.fromEntries(
    currentResult.sliders.map((s) => [s.id, s.value]),
  );
  tweaks = {};
  renderResult(currentResult, profile.name, note);
  ensurePreview();
  refreshTweakUi();
  drawPreview();
}

function renderResult(
  result: TranslationResult,
  gameName: string,
  note: string,
) {
  const stats = headlineStats(result);
  $("stat-coverage").textContent = `${stats.coveragePct}%`;
  $("stat-mapped").textContent = `${stats.mapped}/${stats.total}`;

  const warnings = [...result.warnings];
  if (note) warnings.unshift(note);
  const warnEl = $("warnings");
  warnEl.hidden = warnings.length === 0;
  warnEl.textContent = warnings.join(" ");

  const container = $("slider-groups");
  container.replaceChildren();
  for (const group of groupSliders(result.sliders)) {
    const section = document.createElement("section");
    section.className = "group";
    const h = document.createElement("h2");
    h.textContent = group.group;
    section.append(h);
    for (const s of group.sliders) {
      const row = document.createElement("div");
      row.className = "slider-row";

      const name = document.createElement("span");
      name.className = "slider-name";
      name.textContent = s.name;

      const range = document.createElement("input");
      range.type = "range";
      range.className = `slider-range ${s.status}`;
      range.min = "0";
      range.max = "255";
      range.step = "1";
      range.value = String(s.value);
      range.setAttribute("aria-label", `${s.name} value`);

      const valueWrap = document.createElement("span");
      valueWrap.className = "slider-value-wrap";
      const num = document.createElement("input");
      num.type = "number";
      num.className = "slider-num";
      num.min = "0";
      num.max = "255";
      num.step = "1";
      num.value = String(s.value);
      num.setAttribute("aria-label", `${s.name} value (number)`);
      const delta = document.createElement("span");
      delta.className = "slider-delta";
      delta.hidden = true;
      valueWrap.append(num, delta);
      rowControls.set(s.id, { range, num, delta });

      range.addEventListener("input", () =>
        applyTweak(s.id, Number(range.value)),
      );
      num.addEventListener("change", () => {
        const v = Math.max(0, Math.min(255, Math.round(Number(num.value) || 0)));
        applyTweak(s.id, v);
      });

      const badge = document.createElement("span");
      badge.className = `badge ${s.status}`;
      badge.textContent = s.status === "mapped" ? "mapped" : "default";
      if (s.status === "defaulted" && s.reason) badge.title = s.reason;

      const conf = document.createElement("span");
      const label = confidenceLabel(s.confidence);
      conf.className = `confidence ${label}`;
      conf.textContent = label;
      conf.title = `confidence ${Math.round(s.confidence * 100)}%`;

      row.append(name, range, valueWrap, badge, conf);
      if (s.status === "defaulted" && s.reason) {
        const reason = document.createElement("span");
        reason.className = "reason";
        reason.textContent = s.reason;
        row.append(reason);
      }
      section.append(row);
    }
    container.append(section);
  }

  resultsEl.hidden = false;
  resultsEl.scrollIntoView({ behavior: "smooth", block: "start" });
  void gameName;
}

function drawPreview() {
  if (!currentLandmarks) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const W = 640;
  const aspect = currentImage
    ? currentImage.naturalHeight / currentImage.naturalWidth
    : 1;
  canvas.width = W;
  canvas.height = Math.round(W * aspect);
  ctx.fillStyle = "#171512";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (currentImage) {
    ctx.drawImage(currentImage, 0, 0, canvas.width, canvas.height);
  }
  if (overlayToggle.checked) {
    ctx.fillStyle = "rgba(212, 175, 105, 0.85)";
    for (const p of currentLandmarks.points) {
      ctx.beginPath();
      ctx.arc(p.x * canvas.width, p.y * canvas.height, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

async function copyText(text: string, btn: HTMLButtonElement) {
  try {
    await navigator.clipboard.writeText(text);
    const old = btn.textContent;
    btn.textContent = "Copied";
    setTimeout(() => (btn.textContent = old), 1500);
  } catch {
    setError("Clipboard blocked by the browser — use Download instead.");
  }
}

function download(filename: string, text: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

// --- wiring ---------------------------------------------------------------

dropzone.addEventListener("click", () => fileInput.click());
dropzone.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    fileInput.click();
  }
});
fileInput.addEventListener("change", () => {
  const file = fileInput.files?.[0];
  if (file) void handleFile(file);
  fileInput.value = "";
});
for (const evt of ["dragenter", "dragover"]) {
  dropzone.addEventListener(evt, (e) => {
    e.preventDefault();
    dropzone.classList.add("dragging");
  });
}
for (const evt of ["dragleave", "drop"]) {
  dropzone.addEventListener(evt, (e) => {
    e.preventDefault();
    dropzone.classList.remove("dragging");
  });
}
dropzone.addEventListener("drop", (e) => {
  const file = e.dataTransfer?.files?.[0];
  if (file) void handleFile(file);
});

$("demo-btn").addEventListener("click", () => {
  setError(null);
  setStatus("");
  currentImage = null;
  showResult(
    syntheticFace(),
    "Synthetic demo face (generated landmarks, no photo). Upload yours for real values.",
  );
});

overlayToggle.addEventListener("change", drawPreview);

$("copy-text").addEventListener("click", (e) => {
  if (currentResult)
    void copyText(
      formatText(currentResult, getProfile(GAME_ID).name, tweaks),
      e.currentTarget as HTMLButtonElement,
    );
});
$("copy-json").addEventListener("click", (e) => {
  if (currentResult)
    void copyText(formatJson(currentResult, tweaks), e.currentTarget as HTMLButtonElement);
});
$("download-text").addEventListener("click", () => {
  if (currentResult)
    download(
      "elden-ring-sliders.txt",
      formatText(currentResult, getProfile(GAME_ID).name, tweaks),
    );
});

$("reset-sliders").addEventListener("click", () => {
  for (const id of Object.keys(tweaks)) applyTweak(id, generatedValues[id]!);
});
$("reset-view").addEventListener("click", () => facePreview?.resetView());

// --- FaceGen exact-preview file loading ---------------------------------

const facegenBuffers: Partial<Record<FaceGenFileKind, ArrayBuffer>> = {};
const facegenNames: Partial<Record<FaceGenFileKind, string>> = {};

function setFacegenStatus(msg: string) {
  $("facegen-status").textContent = msg;
}

async function handleFacegenFiles(files: FileList | File[]) {
  setError(null);
  for (const file of Array.from(files)) {
    const buf = await file.arrayBuffer();
    const kind = sniffFaceGenFile(buf);
    if (!kind) {
      setFacegenStatus(
        `${file.name}: not a FaceGen .TRI/.EGM/.CTL file (bad magic — ` +
          `still packed/compressed?). Skipped.`,
      );
      continue;
    }
    facegenBuffers[kind] = buf;
    facegenNames[kind] = file.name;
  }
  const have = (["tri", "egm", "ctl"] as const).filter(
    (k) => facegenBuffers[k],
  );
  if (have.length < 3) {
    setFacegenStatus(
      `Loaded ${have.map((k) => facegenNames[k]).join(", ") || "nothing"} — ` +
        `still need: ${(["tri", "egm", "ctl"] as const)
          .filter((k) => !facegenBuffers[k])
          .map((k) => "." + k)
          .join(", ")}`,
    );
    return;
  }
  try {
    ensurePreview();
    const model = createFaceGenModel(getProfile(GAME_ID), {
      tri: facegenBuffers.tri!,
      egm: facegenBuffers.egm!,
      ctl: facegenBuffers.ctl!,
    });
    facePreview!.setFaceGenModel(model);
    facePreview!.update(currentValues());
    $("preview-mode-note").textContent =
      "Exact geometry from your game files (FaceGen). Drag to rotate. " +
      "Tweak any slider below and watch it update.";
    setFacegenStatus(
      `Exact mode on: ${model.vertexCount} vertices, ` +
        `${model.egm.symModes} symmetric modes, ` +
        `${model.ctl.shapeControls.length} shape controls. ` +
        `Files stayed on your device.`,
    );
    ($("facegen-clear") as HTMLButtonElement).hidden = false;
  } catch (err) {
    setFacegenStatus(
      `Couldn't load those files: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

const fgDrop = $("facegen-dropzone");
const fgInput = $<HTMLInputElement>("facegen-input");
fgDrop.addEventListener("click", () => fgInput.click());
fgDrop.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    fgInput.click();
  }
});
fgInput.addEventListener("change", () => {
  if (fgInput.files?.length) void handleFacegenFiles(fgInput.files);
  fgInput.value = "";
});
for (const evt of ["dragenter", "dragover"]) {
  fgDrop.addEventListener(evt, (e) => {
    e.preventDefault();
    fgDrop.classList.add("dragging");
  });
}
for (const evt of ["dragleave", "drop"]) {
  fgDrop.addEventListener(evt, (e) => {
    e.preventDefault();
    fgDrop.classList.remove("dragging");
  });
}
fgDrop.addEventListener("drop", (e) => {
  if (e.dataTransfer?.files.length)
    void handleFacegenFiles(e.dataTransfer.files);
});
$("facegen-clear").addEventListener("click", () => {
  facePreview?.setFaceGenModel(null);
  facePreview?.update(currentValues());
  for (const k of Object.keys(facegenBuffers) as FaceGenFileKind[]) {
    delete facegenBuffers[k];
    delete facegenNames[k];
  }
  $("preview-mode-note").textContent =
    "Approximate preview on a generic base face — not a game render. " +
    "Drag to rotate. Tweak any slider below and watch it update.";
  setFacegenStatus("");
  ($("facegen-clear") as HTMLButtonElement).hidden = true;
});

// Console/testing hook (also handy for calibration scoring sessions).
(window as unknown as { __soulsSlider: unknown }).__soulsSlider = {
  applyTweak,
  setValues(values: Record<string, number>) {
    for (const [id, v] of Object.entries(values)) applyTweak(id, v);
  },
  currentValues,
  generated: () => ({ ...generatedValues }),
  tweaks: () => ({ ...tweaks }),
  exactMode: () => facePreview?.exactMode ?? false,
};
