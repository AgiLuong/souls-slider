/**
 * Parsers for FaceGen binary formats (.TRI / .EGM / .CTL), used by the
 * bring-your-own-game-files exact preview. Files are supplied by the user
 * from their own game copy and parsed client-side; nothing is uploaded
 * and no game assets ship with this project.
 *
 * Layouts per the FaceGen SDK manual "File Formats"
 * (facegen.com/dl/sdk/doc/manual/fileformats.html, fetched 2026-12-26):
 * all little-endian; "unsigned long" read as uint32 (Windows ABI, as in
 * the SDK's x86/amd64 data files). Cross-checked against the FaceSouls
 * project's documented behavior. NOT yet verified against real Elden
 * Ring files: parsers validate magic, counts, and exact sizes and fail
 * loudly with diagnostics instead of rendering garbage.
 */

export class FaceGenParseError extends Error {
  constructor(
    message: string,
    readonly fileKind: string,
    readonly offset?: number,
  ) {
    super(offset !== undefined ? `${message} (at byte ${offset})` : message);
    this.name = "FaceGenParseError";
  }
}

const MAX_COUNT = 10_000_000;

class Reader {
  private view: DataView;
  offset = 0;
  constructor(
    private buf: ArrayBuffer,
    private kind: string,
  ) {
    this.view = new DataView(buf);
  }
  get length() {
    return this.buf.byteLength;
  }
  get remaining() {
    return this.length - this.offset;
  }
  private need(n: number, what: string) {
    if (this.offset + n > this.length) {
      throw new FaceGenParseError(
        `${this.kind}: truncated while reading ${what}: need ${n} bytes, ` +
          `${this.remaining} remain of ${this.length}`,
        this.kind,
        this.offset,
      );
    }
  }
  magic(expected: string) {
    this.need(8, "magic");
    const got = String.fromCharCode(
      ...new Uint8Array(this.buf, this.offset, 8),
    );
    this.offset += 8;
    if (got !== expected) {
      throw new FaceGenParseError(
        `${this.kind}: bad magic ${JSON.stringify(got)}, expected ` +
          `${JSON.stringify(expected)} — wrong file type or compressed ` +
          `(e.g. still DCX/BND-packed; extract the raw file first)`,
        this.kind,
        0,
      );
    }
  }
  u32(what: string): number {
    this.need(4, what);
    const v = this.view.getUint32(this.offset, true);
    this.offset += 4;
    return v;
  }
  i32(what: string): number {
    this.need(4, what);
    const v = this.view.getInt32(this.offset, true);
    this.offset += 4;
    return v;
  }
  f32(what: string): number {
    this.need(4, what);
    const v = this.view.getFloat32(this.offset, true);
    this.offset += 4;
    return v;
  }
  count(what: string, signed = false): number {
    const v = signed ? this.i32(what) : this.u32(what);
    if (!Number.isInteger(v) || v < 0 || v > MAX_COUNT) {
      throw new FaceGenParseError(
        `${this.kind}: implausible ${what} count ${v} — file may be ` +
          `big-endian, a different format version, or corrupt`,
        this.kind,
        this.offset - 4,
      );
    }
    return v;
  }
  skip(n: number, what: string) {
    this.need(n, what);
    this.offset += n;
  }
  floats(n: number, what: string): Float32Array {
    this.need(n * 4, what);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = this.view.getFloat32(this.offset + i * 4, true);
    this.offset += n * 4;
    return out;
  }
  ints(n: number, what: string): Int32Array {
    this.need(n * 4, what);
    const out = new Int32Array(n);
    for (let i = 0; i < n; i++) out[i] = this.view.getInt32(this.offset + i * 4, true);
    this.offset += n * 4;
    return out;
  }
  shorts(n: number, what: string): Int16Array {
    this.need(n * 2, what);
    const out = new Int16Array(n);
    for (let i = 0; i < n; i++) out[i] = this.view.getInt16(this.offset + i * 2, true);
    this.offset += n * 2;
    return out;
  }
  /** Length-prefixed label: uint32 L, char[L] (may be NUL-terminated). */
  label(what: string): string {
    const len = this.count(`${what} label length`);
    if (len > 4096) {
      throw new FaceGenParseError(
        `${this.kind}: implausible ${what} label length ${len}`,
        this.kind,
        this.offset - 4,
      );
    }
    this.need(len, `${what} label`);
    const bytes = new Uint8Array(this.buf, this.offset, len);
    this.offset += len;
    return new TextDecoder("ascii").decode(bytes).replace(/\0+$/, "");
  }
  expectEnd(allowExtraFloats = 0) {
    const extra = this.remaining;
    if (extra === 0) return;
    if (allowExtraFloats > 0 && extra === allowExtraFloats * 4) {
      this.offset += extra;
      return;
    }
    throw new FaceGenParseError(
      `${this.kind}: ${extra} unexpected trailing bytes after parsing ` +
        `(file size ${this.length}) — format version may differ from spec`,
      this.kind,
      this.offset,
    );
  }
}

export type FaceGenFileKind = "tri" | "egm" | "ctl";

/** Detect file kind by magic bytes; null if not a FaceGen file. */
export function sniffFaceGenFile(buf: ArrayBuffer): FaceGenFileKind | null {
  if (buf.byteLength < 8) return null;
  const magic = String.fromCharCode(...new Uint8Array(buf, 0, 8));
  if (magic === "FRTRI003") return "tri";
  if (magic === "FREGM002") return "egm";
  if (magic === "FRCTL001") return "ctl";
  return null;
}

// ---------------------------------------------------------------- TRI

export interface TriFile {
  /** Render vertices V. */
  vertexCount: number;
  /** Stat-morph vertices K (extra vertices after the render ones). */
  statMorphVertexCount: number;
  /** (V+K) * 3 mean vertex positions. */
  vertices: Float32Array;
  /** Triangle indices into vertices (< V). */
  triangles: Int32Array;
  /** Quad indices, 4 per quad. */
  quads: Int32Array;
  /** Per-vertex UVs if present (V*2 or X*2). */
  uvs: Float32Array | null;
  labelledVertexCount: number;
  labelledSurfacePointCount: number;
}

export function parseTri(buf: ArrayBuffer): TriFile {
  const r = new Reader(buf, "TRI");
  r.magic("FRTRI003");
  const V = r.count("vertex", true);
  const T = r.count("triangle", true);
  const Q = r.count("quad", true);
  const LV = r.count("labelled vertex", true);
  const LS = r.count("labelled surface point", true);
  const X = r.count("texture coordinate", true);
  const ext = r.i32("extension info");
  const Md = r.count("labelled difference morph", true);
  const Ms = r.count("labelled stat morph", true);
  const K = r.count("stat morph vertex", true);
  r.skip(16, "reserved");
  if (V === 0) throw new FaceGenParseError("TRI: zero vertices", "TRI");

  const vertices = r.floats((V + K) * 3, "vertices");
  const triangles = r.ints(T * 3, "triangles");
  const quads = r.ints(Q * 4, "quads");
  for (const [name, idx] of [["triangle", triangles], ["quad", quads]] as const) {
    for (let i = 0; i < idx.length; i++) {
      if (idx[i]! < 0 || idx[i]! >= V + K) {
        throw new FaceGenParseError(
          `TRI: ${name} index ${idx[i]} out of range (V+K=${V + K})`,
          "TRI",
        );
      }
    }
  }
  // Labelled vertices / surface points (spec order: before texcoords).
  for (let i = 0; i < LV; i++) {
    r.i32("labelled vertex index");
    r.label("labelled vertex");
  }
  for (let i = 0; i < LS; i++) {
    r.i32("labelled surface point index");
    r.skip(12, "labelled surface point barycentric");
    r.label("labelled surface point");
  }
  let uvs: Float32Array | null = null;
  if (ext & 0x01) {
    if (X === 0) {
      uvs = r.floats(V * 2, "per-vertex UVs");
    } else {
      uvs = r.floats(X * 2, "per-facet UVs");
      r.skip(T * 3 * 4, "triangle UV indices");
      r.skip(Q * 4 * 4, "quad UV indices");
    }
  }
  // Labelled difference morphs: label, float scale, short deltas * V.
  for (let i = 0; i < Md; i++) {
    r.label("difference morph");
    r.f32("difference morph scale");
    r.skip(V * 3 * 2, "difference morph deltas");
  }
  // Labelled stat morphs: label, int L, int[L] vertex indices.
  let statTotal = 0;
  for (let i = 0; i < Ms; i++) {
    r.label("stat morph");
    const L = r.count("stat morph affected vertices", true);
    statTotal += L;
    r.skip(L * 4, "stat morph vertex indices");
  }
  if (Ms > 0 && statTotal !== K) {
    throw new FaceGenParseError(
      `TRI: stat morph vertex lists sum to ${statTotal}, header K=${K}`,
      "TRI",
    );
  }
  r.expectEnd();
  return {
    vertexCount: V,
    statMorphVertexCount: K,
    vertices,
    triangles,
    quads,
    uvs,
    labelledVertexCount: LV,
    labelledSurfacePointCount: LS,
  };
}

// ---------------------------------------------------------------- EGM

export interface EgmFile {
  vertexCount: number; // should equal TRI V+K
  symModes: number; // GS, typically 50
  asymModes: number; // GA, typically 30
  geoBasisVersion: number;
  /** Symmetric mode deltas: symModes * vertexCount * 3, scale applied. */
  symDeltas: Float32Array;
  /** Asymmetric mode deltas (parsed for validation; unused by creator). */
  asymDeltas: Float32Array;
}

function parseModes(r: Reader, modes: number, verts: number, what: string) {
  const out = new Float32Array(modes * verts * 3);
  for (let m = 0; m < modes; m++) {
    const scale = r.f32(`${what} mode ${m} scale`);
    const raw = r.shorts(verts * 3, `${what} mode ${m} deltas`);
    const base = m * verts * 3;
    for (let i = 0; i < raw.length; i++) out[base + i] = raw[i]! * scale;
  }
  return out;
}

export function parseEgm(buf: ArrayBuffer): EgmFile {
  const r = new Reader(buf, "EGM");
  r.magic("FREGM002");
  const V = r.count("vertex");
  const S = r.count("symmetric mode");
  const A = r.count("asymmetric mode");
  const geoBasisVersion = r.u32("geometry basis version");
  r.skip(40, "reserved");
  if (V === 0 || S === 0) {
    throw new FaceGenParseError(
      `EGM: implausible counts V=${V} S=${S} A=${A}`,
      "EGM",
    );
  }
  const expected = 8 + 16 + 40 + (S + A) * (4 + V * 3 * 2);
  if (expected !== buf.byteLength) {
    throw new FaceGenParseError(
      `EGM: size mismatch — header implies ${expected} bytes ` +
        `(V=${V}, S=${S}, A=${A}), file is ${buf.byteLength} bytes`,
      "EGM",
    );
  }
  const symDeltas = parseModes(r, S, V, "symmetric");
  const asymDeltas = parseModes(r, A, V, "asymmetric");
  r.expectEnd();
  return {
    vertexCount: V,
    symModes: S,
    asymModes: A,
    geoBasisVersion,
    symDeltas,
    asymDeltas,
  };
}

// ---------------------------------------------------------------- CTL

export interface LinearControl {
  /** Control vector c (unit length for shape controls). */
  coeff: Float32Array;
  label: string;
}

export interface RaceData {
  name: string;
  ageCoeff: Float32Array; // GS
  ageOffset: number;
  genderCoeff: Float32Array; // GS
  genderOffset: number;
  /** Race mean in coefficient space (GS). */
  mean: Float32Array;
  /** Geo density matrix M (GS*GS, row-major) for caricature. */
  geoDensity: Float32Array;
}

export interface CtlFile {
  geoBasisVersion: number;
  texBasisVersion: number;
  GS: number;
  GA: number;
  TS: number;
  TA: number;
  /** Geometry-symmetric linear controls (slider controls 100+i). */
  shapeControls: LinearControl[];
  races: RaceData[]; // All, Afro, Asia, Eind, Euro
}

const RACE_NAMES = ["All", "Afro", "Asia", "Eind", "Euro"];

function parseLinCtrls(r: Reader, basisSize: number, what: string) {
  const n = r.count(`${what} linear control`);
  const out: LinearControl[] = [];
  for (let i = 0; i < n; i++) {
    const coeff = r.floats(basisSize, `${what} control ${i} coefficients`);
    const label = r.label(`${what} control ${i}`);
    out.push({ coeff, label });
  }
  return out;
}

export function parseCtl(buf: ArrayBuffer): CtlFile {
  const r = new Reader(buf, "CTL");
  r.magic("FRCTL001");
  const geoBasisVersion = r.u32("geometry basis version");
  const texBasisVersion = r.u32("texture basis version");
  const GS = r.count("geometry symmetric basis size");
  const GA = r.count("geometry asymmetric basis size");
  const TS = r.count("texture symmetric basis size");
  const TA = r.count("texture asymmetric basis size");
  if (GS === 0) throw new FaceGenParseError("CTL: GS basis size is 0", "CTL");

  const shapeControls = parseLinCtrls(r, GS, "geometry-symmetric");
  parseLinCtrls(r, GA, "geometry-asymmetric"); // validated, unused
  parseLinCtrls(r, TS, "texture-symmetric");
  parseLinCtrls(r, TA, "texture-asymmetric");

  // Age/gender offset linear controls per race (geometry + texture).
  const races: RaceData[] = RACE_NAMES.map((name) => ({
    name,
    ageCoeff: new Float32Array(GS),
    ageOffset: 0,
    genderCoeff: new Float32Array(GS),
    genderOffset: 0,
    mean: new Float32Array(GS),
    geoDensity: new Float32Array(GS * GS),
  }));
  for (const race of races) {
    race.ageCoeff = r.floats(GS, `${race.name} age coefficients`);
    race.ageOffset = r.f32(`${race.name} age offset`);
    r.skip(TS * 4 + 4, `${race.name} texture age control`);
    race.genderCoeff = r.floats(GS, `${race.name} gender coefficients`);
    race.genderOffset = r.f32(`${race.name} gender offset`);
    r.skip(TS * 4 + 4, `${race.name} texture gender control`);
  }
  // Race morphing controls: 20 ordered pairs, validated + skipped.
  for (let i = 0; i < 20; i++) {
    r.skip((GS + TS) * 4 + 4, `race morph control ${i}`);
  }
  // Densities per race: combined (mean + (GS+TS)^2), geo GS^2, tex TS^2.
  // Combined mean's first GS entries are the geometry mean we need.
  for (const race of races) {
    const combinedMean = r.floats(GS + TS, `${race.name} combined mean`);
    race.mean = combinedMean.slice(0, GS);
    r.skip((GS + TS) * (GS + TS) * 4, `${race.name} combined density`);
    race.geoDensity = r.floats(GS * GS, `${race.name} geo density`);
    r.skip(TS * TS * 4, `${race.name} tex density`);
  }
  // Newer CTL versions append 2 combined densities (male/female).
  r.expectEnd(2 * (GS + TS) * (GS + TS));
  return {
    geoBasisVersion,
    texBasisVersion,
    GS,
    GA,
    TS,
    TA,
    shapeControls,
    races,
  };
}
