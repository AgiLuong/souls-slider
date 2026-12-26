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
} from "./format.js";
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
  renderResult(currentResult, profile.name, note);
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

      const bar = document.createElement("span");
      bar.className = "bar";
      const fill = document.createElement("span");
      fill.className = `bar-fill ${s.status}`;
      fill.style.width = `${(s.value / 255) * 100}%`;
      bar.append(fill);

      const value = document.createElement("span");
      value.className = "slider-value";
      value.textContent = String(s.value);

      const badge = document.createElement("span");
      badge.className = `badge ${s.status}`;
      badge.textContent = s.status === "mapped" ? "mapped" : "default";
      if (s.status === "defaulted" && s.reason) badge.title = s.reason;

      const conf = document.createElement("span");
      const label = confidenceLabel(s.confidence);
      conf.className = `confidence ${label}`;
      conf.textContent = label;
      conf.title = `confidence ${Math.round(s.confidence * 100)}%`;

      row.append(name, bar, value, badge, conf);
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
      formatText(currentResult, getProfile(GAME_ID).name),
      e.currentTarget as HTMLButtonElement,
    );
});
$("copy-json").addEventListener("click", (e) => {
  if (currentResult)
    void copyText(formatJson(currentResult), e.currentTarget as HTMLButtonElement);
});
$("download-text").addEventListener("click", () => {
  if (currentResult)
    download(
      "elden-ring-sliders.txt",
      formatText(currentResult, getProfile(GAME_ID).name),
    );
});
