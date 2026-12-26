import * as THREE from "three";
import type { GameProfile } from "../src/types.js";
import {
  BASE_FACES,
  BASE_VERTEX_COUNT,
  deformMesh,
  type SliderValues,
} from "../src/preview/deform.js";
import {
  coefficientsFromSliders,
  reconstruct,
  type FaceGenModel,
} from "../src/facegen/math.js";

/**
 * Three.js preview renderer: deforms the shared base face mesh by a game
 * profile's PreviewSpec and renders it with skin-ish material + simple
 * lighting. Game-agnostic — all per-game knowledge lives in the profile's
 * deformation map. Approximation only; not a game render.
 */

// Static vertex-color regions (MediaPipe landmark indices).
const LIP_VERTS = new Set([
  0, 13, 14, 17, 37, 39, 40, 61, 78, 80, 81, 82, 84, 87, 88, 91, 95, 146,
  178, 181, 185, 191, 267, 269, 270, 291, 308, 310, 311, 312, 314, 317, 318,
  321, 324, 375, 402, 405, 409, 415,
]);
const BROW_VERTS = new Set([
  46, 52, 53, 55, 63, 65, 66, 70, 105, 107, 276, 282, 283, 285, 293, 295,
  296, 300, 334, 336,
]);
const EYE_VERTS = new Set([
  7, 33, 133, 144, 145, 153, 154, 155, 157, 158, 159, 160, 161, 163, 173,
  246, 249, 263, 362, 373, 374, 380, 381, 382, 384, 385, 386, 387, 388, 390,
  398, 466,
]);

const SKIN = new THREE.Color(0xc79b7d);
const LIP = new THREE.Color(0x9e5f56);
const BROW = new THREE.Color(0x5a4636);
const SOCKET = new THREE.Color(0xa87f63);

/** Ordered boundary loop of the base mesh (edges used by one triangle). */
function boundaryLoop(): number[] {
  const counts = new Map<string, number>();
  const directed = new Map<number, number>();
  for (let i = 0; i < BASE_FACES.length; i += 3) {
    const tri = [BASE_FACES[i]!, BASE_FACES[i + 1]!, BASE_FACES[i + 2]!];
    for (let e = 0; e < 3; e++) {
      const a = tri[e]!;
      const b = tri[(e + 1) % 3]!;
      const key = a < b ? `${a}_${b}` : `${b}_${a}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
      directed.set(a, b);
    }
  }
  const boundary = new Set<number>();
  for (const [key, n] of counts) {
    if (n === 1) {
      const [a, b] = key.split("_").map(Number);
      boundary.add(a!);
      boundary.add(b!);
    }
  }
  // Chain directed edges that lie on the boundary into a loop.
  const next = new Map<number, number>();
  for (let i = 0; i < BASE_FACES.length; i += 3) {
    const tri = [BASE_FACES[i]!, BASE_FACES[i + 1]!, BASE_FACES[i + 2]!];
    for (let e = 0; e < 3; e++) {
      const a = tri[e]!;
      const b = tri[(e + 1) % 3]!;
      const key = a < b ? `${a}_${b}` : `${b}_${a}`;
      if (counts.get(key) === 1) next.set(a, b);
    }
  }
  const start = boundary.values().next().value as number;
  const loop = [start];
  let cur = next.get(start);
  while (cur !== undefined && cur !== start && loop.length <= boundary.size) {
    loop.push(cur);
    cur = next.get(cur);
  }
  return loop;
}

/**
 * One midpoint-subdivision pass over the base mesh (468 -> ~1.8k verts)
 * so smooth shading doesn't read as low-poly facets. Original vertices
 * keep their indices; midpoints are appended. Deformation still happens
 * on the 468 base vertices, midpoints average their edge endpoints.
 */
function subdivision(): { edges: Array<[number, number]>; index: number[] } {
  const edgeIndex = new Map<string, number>();
  const edges: Array<[number, number]> = [];
  const mid = (a: number, b: number) => {
    const key = a < b ? `${a}_${b}` : `${b}_${a}`;
    let idx = edgeIndex.get(key);
    if (idx === undefined) {
      idx = BASE_VERTEX_COUNT + edges.length;
      edgeIndex.set(key, idx);
      edges.push([a, b]);
    }
    return idx;
  };
  const index: number[] = [];
  for (let i = 0; i < BASE_FACES.length; i += 3) {
    const a = BASE_FACES[i]!, b = BASE_FACES[i + 1]!, c = BASE_FACES[i + 2]!;
    const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
    index.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
  }
  return { edges, index };
}

export class FacePreview {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private group = new THREE.Group();
  private geometry = new THREE.BufferGeometry();
  private loop = boundaryLoop();
  private subdivEdges: Array<[number, number]> = [];
  private shellStart = BASE_VERTEX_COUNT;
  private eyeRight: THREE.Group;
  private eyeLeft: THREE.Group;
  private yaw = 0;
  private pitch = 0;
  private baseYaw = 0;
  /** Exact FaceGen mode (user-supplied game files); null = approximate. */
  private facegenModel: FaceGenModel | null = null;
  private facegenMesh: THREE.Mesh | null = null;
  private facegenCenter = new THREE.Vector3();
  private facegenScale = 1;
  private profile: GameProfile;
  private values: SliderValues = {};
  private raf = 0;
  private disposed = false;

  constructor(private canvas: HTMLCanvasElement, profile: GameProfile) {
    this.profile = profile;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.scene.background = new THREE.Color(0x171512);
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 200);
    this.camera.position.set(0, -0.3, 44);
    this.camera.lookAt(0, -0.5, 0);

    this.scene.add(new THREE.HemisphereLight(0xfff2e0, 0x2a241d, 0.95));
    const key = new THREE.DirectionalLight(0xffe8c8, 1.6);
    key.position.set(14, 18, 30);
    this.scene.add(key);
    const fill = new THREE.DirectionalLight(0xbcc8e0, 0.45);
    fill.position.set(-20, 4, 24);
    this.scene.add(fill);
    const rim = new THREE.DirectionalLight(0xd4af69, 0.7);
    rim.position.set(0, 10, -26);
    this.scene.add(rim);

    // Geometry: base face + extruded back-of-head shell so it reads as a
    // head, not a floating mask. Shell vertices derive from the deformed
    // boundary each update.
    const subdiv = subdivision();
    this.subdivEdges = subdiv.edges;
    const subdivCount = BASE_VERTEX_COUNT + subdiv.edges.length;
    const total = subdivCount + this.loop.length + 1;
    this.shellStart = subdivCount;
    this.geometry.setAttribute(
      "position",
      new THREE.BufferAttribute(new Float32Array(total * 3), 3),
    );
    const colors = new Float32Array(total * 3);
    const colorOf = (v: number) =>
      LIP_VERTS.has(v) ? LIP : BROW_VERTS.has(v) ? BROW : EYE_VERTS.has(v) ? SOCKET : SKIN;
    for (let v = 0; v < BASE_VERTEX_COUNT; v++) {
      const c = colorOf(v);
      colors.set([c.r, c.g, c.b], v * 3);
    }
    subdiv.edges.forEach(([a, b], i) => {
      const ca = colorOf(a);
      const cb = colorOf(b);
      colors.set(
        [(ca.r + cb.r) / 2, (ca.g + cb.g) / 2, (ca.b + cb.b) / 2],
        (BASE_VERTEX_COUNT + i) * 3,
      );
    });
    for (let v = subdivCount; v < total; v++) {
      colors.set([SKIN.r, SKIN.g, SKIN.b], v * 3);
    }
    this.geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    const index: number[] = [...subdiv.index];
    const backStart = subdivCount;
    const centerIdx = subdivCount + this.loop.length;
    for (let i = 0; i < this.loop.length; i++) {
      const a = this.loop[i]!;
      const b = this.loop[(i + 1) % this.loop.length]!;
      const aBack = backStart + i;
      const bBack = backStart + ((i + 1) % this.loop.length);
      index.push(a, bBack, b, a, aBack, bBack);
      index.push(aBack, centerIdx, bBack);
    }
    this.geometry.setIndex(index);

    const material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.62,
      metalness: 0.0,
    });
    this.group.add(new THREE.Mesh(this.geometry, material));

    this.eyeRight = this.makeEye();
    this.eyeLeft = this.makeEye();
    this.group.add(this.eyeRight, this.eyeLeft);
    this.scene.add(this.group);

    this.attachDrag();
    this.resize();
    this.update({});
    this.loopRender();
  }

  private makeEye(): THREE.Group {
    const g = new THREE.Group();
    const white = new THREE.Mesh(
      new THREE.SphereGeometry(1.02, 24, 18),
      new THREE.MeshStandardMaterial({ color: 0xe8e2d6, roughness: 0.35 }),
    );
    const iris = new THREE.Mesh(
      new THREE.CircleGeometry(0.5, 24),
      new THREE.MeshStandardMaterial({ color: 0x2c2018, roughness: 0.4 }),
    );
    iris.position.z = 0.98;
    g.add(white, iris);
    return g;
  }

  setProfile(profile: GameProfile) {
    this.profile = profile;
    this.update(this.values);
  }

  get exactMode(): boolean {
    return this.facegenModel !== null;
  }

  /**
   * Switch to exact FaceGen geometry from user-supplied game files
   * (null returns to the approximate base-mesh preview).
   */
  setFaceGenModel(model: FaceGenModel | null) {
    if (this.facegenMesh) {
      this.group.remove(this.facegenMesh);
      this.facegenMesh.geometry.dispose();
      this.facegenMesh = null;
    }
    this.facegenModel = model;
    this.baseYaw = 0;
    const approxVisible = !model;
    for (const child of this.group.children) child.visible = approxVisible;
    if (model) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute(
        "position",
        new THREE.BufferAttribute(new Float32Array(model.vertexCount * 3), 3),
      );
      geo.setIndex(Array.from(model.indices));
      const mat = new THREE.MeshStandardMaterial({
        color: SKIN,
        roughness: 0.62,
        side: THREE.DoubleSide,
      });
      this.facegenMesh = new THREE.Mesh(geo, mat);
      this.group.add(this.facegenMesh);

      // Fit to the approximate preview's framing: center bbox, scale to
      // canonical face height. Front heuristic: the nose side protrudes
      // furthest from the bulk of the head; if that's -z, face the mesh
      // around. (Unverified against real files; drag to rotate anyway.)
      const mean = reconstruct(model, new Float32Array(model.ctl.GS));
      const min = new THREE.Vector3(Infinity, Infinity, Infinity);
      const max = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
      const zs: number[] = [];
      for (let i = 0; i < mean.length; i += 3) {
        min.x = Math.min(min.x, mean[i]!);
        max.x = Math.max(max.x, mean[i]!);
        min.y = Math.min(min.y, mean[i + 1]!);
        max.y = Math.max(max.y, mean[i + 1]!);
        min.z = Math.min(min.z, mean[i + 2]!);
        max.z = Math.max(max.z, mean[i + 2]!);
        zs.push(mean[i + 2]!);
      }
      this.facegenCenter.addVectors(min, max).multiplyScalar(0.5);
      const height = Math.max(1e-6, max.y - min.y);
      this.facegenScale = 17.7 / height;
      zs.sort((a, b) => a - b);
      const p10 = zs[Math.floor(zs.length * 0.1)]!;
      const p90 = zs[Math.floor(zs.length * 0.9)]!;
      if (p10 - min.z > max.z - p90) this.baseYaw = Math.PI;
    }
    this.applyRotation();
    this.update(this.values);
  }

  /** Re-deform and render with new slider values. */
  update(values: SliderValues) {
    this.values = { ...values };
    if (this.facegenModel && this.facegenMesh) {
      const coeffs = coefficientsFromSliders(this.facegenModel, values);
      const raw = reconstruct(this.facegenModel, coeffs);
      const attr = this.facegenMesh.geometry.getAttribute(
        "position",
      ) as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      const c = this.facegenCenter;
      const k = this.facegenScale;
      for (let i = 0; i < raw.length; i += 3) {
        arr[i] = (raw[i]! - c.x) * k;
        arr[i + 1] = (raw[i + 1]! - c.y) * k;
        arr[i + 2] = (raw[i + 2]! - c.z) * k;
      }
      attr.needsUpdate = true;
      this.facegenMesh.geometry.computeVertexNormals();
      this.renderOnce();
      return;
    }
    const pos = deformMesh(this.profile, values);
    const attr = this.geometry.getAttribute("position") as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    arr.set(pos);
    // Subdivision midpoints average their edge endpoints.
    this.subdivEdges.forEach(([a, b], i) => {
      const dst = (BASE_VERTEX_COUNT + i) * 3;
      for (let axis = 0; axis < 3; axis++) {
        arr[dst + axis] = (pos[a * 3 + axis]! + pos[b * 3 + axis]!) / 2;
      }
    });
    // Back shell: boundary pushed back and slightly in.
    for (let i = 0; i < this.loop.length; i++) {
      const src = this.loop[i]! * 3;
      const dst = (this.shellStart + i) * 3;
      arr[dst] = pos[src]! * 0.8;
      arr[dst + 1] = pos[src + 1]! * 0.97 - 0.4;
      arr[dst + 2] = pos[src + 2]! - 8.5;
    }
    const c = (this.shellStart + this.loop.length) * 3;
    arr[c] = 0;
    arr[c + 1] = -0.6;
    arr[c + 2] = -9.5;
    attr.needsUpdate = true;
    this.geometry.computeVertexNormals();

    const placeEye = (eye: THREE.Group, inner: number, outer: number, top: number, bottom: number) => {
      const cx = (pos[inner * 3]! + pos[outer * 3]!) / 2;
      const cy = (pos[top * 3 + 1]! + pos[bottom * 3 + 1]!) / 2;
      const cz = (pos[inner * 3 + 2]! + pos[outer * 3 + 2]!) / 2;
      eye.position.set(cx, cy, cz - 0.35);
    };
    placeEye(this.eyeRight, 133, 33, 159, 145);
    placeEye(this.eyeLeft, 362, 263, 386, 374);
    this.renderOnce();
  }

  resetView() {
    this.yaw = 0;
    this.pitch = 0;
    this.applyRotation();
  }

  private applyRotation() {
    this.group.rotation.set(this.pitch, this.baseYaw + this.yaw, 0);
    this.renderOnce();
  }

  private attachDrag() {
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    this.canvas.style.touchAction = "none";
    this.canvas.style.cursor = "grab";
    this.canvas.addEventListener("pointerdown", (e) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      this.canvas.setPointerCapture(e.pointerId);
      this.canvas.style.cursor = "grabbing";
    });
    this.canvas.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      this.yaw = THREE.MathUtils.clamp(
        this.yaw + (e.clientX - lastX) * 0.008, -0.95, 0.95,
      );
      this.pitch = THREE.MathUtils.clamp(
        this.pitch + (e.clientY - lastY) * 0.006, -0.45, 0.45,
      );
      lastX = e.clientX;
      lastY = e.clientY;
      this.applyRotation();
    });
    const end = () => {
      dragging = false;
      this.canvas.style.cursor = "grab";
    };
    this.canvas.addEventListener("pointerup", end);
    this.canvas.addEventListener("pointercancel", end);
  }

  resize() {
    const w = this.canvas.clientWidth || 480;
    const h = this.canvas.clientHeight || 420;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderOnce();
  }

  private renderOnce() {
    if (!this.disposed) this.renderer.render(this.scene, this.camera);
  }

  private loopRender = () => {
    if (this.disposed) return;
    this.renderOnce();
    this.raf = requestAnimationFrame(this.loopRender);
  };

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.renderer.dispose();
  }
}
