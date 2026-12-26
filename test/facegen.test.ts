import { describe, expect, it } from "vitest";
import {
  FaceGenParseError,
  parseCtl,
  parseEgm,
  parseTri,
  sniffFaceGenFile,
} from "../src/facegen/parse.js";
import {
  coefficientsFromSliders,
  createFaceGenModel,
  getAge,
  getCaricature,
  getGender,
  guiToInternal,
  internalToGui,
  reconstruct,
  slidersFromCoefficients,
} from "../src/facegen/math.js";
import type { GameProfile } from "../src/types.js";

/**
 * Synthetic FaceGen fixtures: small binaries with known geometry, built
 * byte-by-byte per the FaceGen SDK format spec. This verifies parsers +
 * math exactly without any copyrighted game files.
 *
 * Model: V=4 render verts (+K=1 stat morph), GS=4 sym modes, GA=2,
 * TS=3, TA=1. Shape controls are basis vectors e0/e1/e2; age axis is
 * 2*e3 (offset 30), gender axis e2 (offset 0) — wait, gender sharing e2
 * with a shape control is intentional: age/gender joint solve must still
 * land exactly. Race mean 0, geo density identity.
 */

class Writer {
  bytes: number[] = [];
  private buf = new DataView(new ArrayBuffer(8));
  raw(s: string) {
    for (const c of s) this.bytes.push(c.charCodeAt(0));
    return this;
  }
  u32(v: number) {
    this.buf.setUint32(0, v, true);
    return this.push(4);
  }
  i32(v: number) {
    this.buf.setInt32(0, v, true);
    return this.push(4);
  }
  f32(v: number) {
    this.buf.setFloat32(0, v, true);
    return this.push(4);
  }
  i16(v: number) {
    this.buf.setInt16(0, v, true);
    return this.push(2);
  }
  private push(n: number) {
    for (let i = 0; i < n; i++) this.bytes.push(this.buf.getUint8(i));
    return this;
  }
  zeros(n: number) {
    for (let i = 0; i < n; i++) this.bytes.push(0);
    return this;
  }
  floats(vs: number[]) {
    vs.forEach((v) => this.f32(v));
    return this;
  }
  label(s: string) {
    this.u32(s.length);
    return this.raw(s);
  }
  build(): ArrayBuffer {
    return Uint8Array.from(this.bytes).buffer;
  }
}

const MEAN_VERTS = [
  -1, 1, 0, // v0
  1, 1, 0, // v1
  1, -1, 0, // v2
  -1, -1, 0, // v3
  0, 0, 5, // stat-morph extra (K)
];

function makeTri(): ArrayBuffer {
  const w = new Writer();
  w.raw("FRTRI003");
  w.i32(4).i32(2).i32(1); // V T Q
  w.i32(1).i32(0); // LV LS
  w.i32(0).i32(1); // X=0, ext: per-vertex UVs
  w.i32(0).i32(1).i32(1); // Md Ms K
  w.zeros(16);
  w.floats(MEAN_VERTS);
  w.i32(0).i32(1).i32(2).i32(0).i32(2).i32(3); // triangles
  w.i32(0).i32(1).i32(2).i32(3); // quad
  w.i32(2).label("nose"); // labelled vertex
  w.floats([0, 0, 1, 0, 1, 1, 0, 1]); // per-vertex UVs
  // stat morph: label, L=1, vertex index 0
  w.label("stat0").i32(1).i32(0);
  return w.build();
}

function makeEgm(): ArrayBuffer {
  const w = new Writer();
  w.raw("FREGM002");
  w.u32(5).u32(4).u32(2).u32(7); // V+K, GS, GA, basis version
  w.zeros(40);
  // Symmetric modes: scale 0.01; mode0 moves v0 +x by 100*0.01=1 per unit s0;
  // mode1 moves all verts +y 0.5/unit; mode2 v2 +z 2/unit; mode3 zero.
  const sym: Record<number, Record<number, [number, number, number]>> = {
    0: { 0: [100, 0, 0] },
    1: { 0: [0, 50, 0], 1: [0, 50, 0], 2: [0, 50, 0], 3: [0, 50, 0], 4: [0, 50, 0] },
    2: { 2: [0, 0, 200] },
    3: {},
  };
  for (let m = 0; m < 4; m++) {
    w.f32(0.01);
    for (let v = 0; v < 5; v++) {
      const d = sym[m]![v] ?? [0, 0, 0];
      w.i16(d[0]).i16(d[1]).i16(d[2]);
    }
  }
  for (let m = 0; m < 2; m++) {
    w.f32(0.01);
    for (let v = 0; v < 5; v++) w.i16(0).i16(0).i16(0);
  }
  return w.build();
}

function makeCtl(): ArrayBuffer {
  const GS = 4, GA = 2, TS = 3, TA = 1;
  const w = new Writer();
  w.raw("FRCTL001");
  w.u32(7).u32(9); // geo/tex basis versions
  w.u32(GS).u32(GA).u32(TS).u32(TA);
  const linCtrls = (basis: number, ctrls: Array<[number[], string]>) => {
    w.u32(ctrls.length);
    for (const [coeff, label] of ctrls) {
      w.floats(coeff);
      w.label(label);
    }
    void basis;
  };
  linCtrls(GS, [
    [[1, 0, 0, 0], "nose"],
    [[0, 1, 0, 0], "jaw"],
    [[0, 0, 1, 0], "cheek"],
  ]);
  linCtrls(GA, [[[1, 0], "asym0"]]);
  linCtrls(TS, [[[1, 0, 0], "tex0"]]);
  linCtrls(TA, []);
  // Age/gender per race (All first): age axis 2*e3 offset 30, gender e2 offset 0.
  for (let race = 0; race < 5; race++) {
    w.floats([0, 0, 0, 2]).f32(30).floats([0, 0, 0]).f32(0); // age geo+tex
    w.floats([0, 0, 1, 0]).f32(0).floats([0, 0, 0]).f32(0); // gender geo+tex
  }
  for (let i = 0; i < 20; i++) w.zeros((GS + TS) * 4 + 4); // race morphs
  // Densities per race: combined mean (GS+TS), combined (GS+TS)^2,
  // geo GS^2 (identity), tex TS^2.
  for (let race = 0; race < 5; race++) {
    w.floats(new Array(GS + TS).fill(0));
    w.floats(new Array((GS + TS) * (GS + TS)).fill(0));
    const ident = new Array(GS * GS).fill(0);
    for (let i = 0; i < GS; i++) ident[i * GS + i] = 1;
    w.floats(ident);
    w.floats(new Array(TS * TS).fill(0));
  }
  return w.build();
}

const profile: GameProfile = {
  id: "synthetic-souls",
  name: "Synthetic Souls",
  sliders: [],
  mapping: {},
  schemaSource: "synthetic fixture",
  facegen: {
    files: { tri: "x.tri", egm: "x.egm", ctl: "si.ctl" },
    controls: {
      apparentAge: { control: 10, internalMin: 15, internalMax: 60 },
      facialAesthetic: { control: 20, internalMin: -4, internalMax: 4 },
      formEmphasis: { control: 30, internalMin: 0, internalMax: 2 },
      noseSize: { control: 100, internalMin: 10, internalMax: -10 }, // reversed
      jawWidth: { control: 101, internalMin: -10, internalMax: 10 },
    },
    sequence: ["apparentAge", "facialAesthetic", "noseSize", "jawWidth", "formEmphasis"],
  },
};

function makeModel() {
  return createFaceGenModel(profile, {
    tri: makeTri(),
    egm: makeEgm(),
    ctl: makeCtl(),
  });
}

describe("FaceGen parsers (synthetic fixtures)", () => {
  it("sniffs kinds by magic", () => {
    expect(sniffFaceGenFile(makeTri())).toBe("tri");
    expect(sniffFaceGenFile(makeEgm())).toBe("egm");
    expect(sniffFaceGenFile(makeCtl())).toBe("ctl");
    expect(sniffFaceGenFile(new ArrayBuffer(4))).toBeNull();
  });

  it("parses TRI exactly", () => {
    const tri = parseTri(makeTri());
    expect(tri.vertexCount).toBe(4);
    expect(tri.statMorphVertexCount).toBe(1);
    expect(Array.from(tri.vertices)).toEqual(MEAN_VERTS);
    expect(Array.from(tri.triangles)).toEqual([0, 1, 2, 0, 2, 3]);
    expect(Array.from(tri.quads)).toEqual([0, 1, 2, 3]);
    expect(tri.uvs?.length).toBe(8);
  });

  it("parses EGM with scale applied", () => {
    const egm = parseEgm(makeEgm());
    expect(egm.vertexCount).toBe(5);
    expect(egm.symModes).toBe(4);
    expect(egm.geoBasisVersion).toBe(7);
    // mode0, v0, x = 100 * 0.01 = 1
    expect(egm.symDeltas[0]).toBeCloseTo(1, 6);
    // mode2, v2, z = 200 * 0.01 = 2
    expect(egm.symDeltas[(2 * 5 + 2) * 3 + 2]).toBeCloseTo(2, 6);
  });

  it("parses CTL controls, age/gender, mean, density", () => {
    const ctl = parseCtl(makeCtl());
    expect(ctl.GS).toBe(4);
    expect(ctl.shapeControls.map((c) => c.label)).toEqual(["nose", "jaw", "cheek"]);
    expect(Array.from(ctl.races[0]!.ageCoeff)).toEqual([0, 0, 0, 2]);
    expect(ctl.races[0]!.ageOffset).toBe(30);
    expect(ctl.races[0]!.geoDensity[0]).toBe(1);
    expect(ctl.races[0]!.geoDensity[5]).toBe(1);
  });

  it("fails loudly: bad magic, truncation, size mismatch, trailing bytes", () => {
    const bad = new Uint8Array(makeTri());
    bad[0] = 0x58;
    expect(() => parseTri(bad.buffer)).toThrow(FaceGenParseError);
    expect(() => parseTri(makeTri().slice(0, 40))).toThrow(/truncated/);
    expect(() => parseEgm(makeEgm().slice(0, -2))).toThrow(/size mismatch/);
    const ctl = new Uint8Array(makeCtl().byteLength + 3);
    ctl.set(new Uint8Array(makeCtl()));
    expect(() => parseCtl(ctl.buffer)).toThrow(/trailing bytes/);
  });

  it("rejects mismatched file sets", () => {
    const egm = makeEgm();
    const ctl = makeCtl();
    // Corrupt CTL geo basis version (offset 8) to mismatch EGM.
    new DataView(ctl).setUint32(8, 99, true);
    expect(() =>
      createFaceGenModel(profile, { tri: makeTri(), egm, ctl }),
    ).toThrow(/basis version mismatch/);
  });
});

describe("FaceGen math", () => {
  it("GUI<->internal conversion incl. reversed ranges", () => {
    expect(guiToInternal(0, 10, -10)).toBe(10);
    expect(guiToInternal(255, 10, -10)).toBe(-10);
    expect(guiToInternal(255, 15, 60)).toBe(60);
    expect(internalToGui(-10, 10, -10)).toBe(255);
    expect(internalToGui(37.5, 15, 60)).toBe(128);
  });

  it("zero coefficients reconstruct the mean mesh", () => {
    const model = makeModel();
    const pos = reconstruct(model, new Float32Array(4));
    expect(Array.from(pos)).toEqual(MEAN_VERTS.slice(0, 12));
  });

  it("linear slider round-trips exactly and moves known vertices", () => {
    const model = makeModel();
    // noseSize GUI 255 -> internal -10 (reversed) -> s = -10*e0.
    const s = coefficientsFromSliders(model, { noseSize: 255 });
    expect(s[0]).toBeCloseTo(-10, 6);
    expect(slidersFromCoefficients(model, s).noseSize).toBe(255);
    const pos = reconstruct(model, s);
    // v0.x = -1 + (-10)*1 = -11; other verts untouched by mode0.
    expect(pos[0]).toBeCloseTo(-11, 5);
    expect(pos[3]).toBeCloseTo(1, 6);
  });

  it("age+gender joint solve lands both exactly without interference", () => {
    const model = makeModel();
    // Age GUI 255 -> 60; gender GUI 255 -> +4.
    const s = coefficientsFromSliders(model, {
      apparentAge: 255,
      facialAesthetic: 255,
    });
    expect(getAge(model, s)).toBeCloseTo(60, 5);
    expect(getGender(model, s)).toBeCloseTo(4, 5);
    const back = slidersFromCoefficients(model, s);
    expect(back.apparentAge).toBe(255);
    expect(back.facialAesthetic).toBe(255);
  });

  it("caricature rescales deviation from race mean", () => {
    const model = makeModel();
    // jawWidth GUI 255 -> internal 10 -> s=10*e1. Deviation rest excludes
    // age/gender subspace (e2/e3), so rest=10*e1, M=I, q=10/sqrt(2).
    const s0 = coefficientsFromSliders(model, { jawWidth: 255 });
    expect(getCaricature(model, s0)).toBeCloseTo(10 / Math.sqrt(2), 5);
    // formEmphasis GUI for internal 1.0 is 128 (0..2 range -> 255/2=127.5).
    const s = coefficientsFromSliders(model, { jawWidth: 255, formEmphasis: 128 });
    expect(getCaricature(model, s)).toBeCloseTo(guiToInternal(128, 0, 2), 4);
    // Age/gender components preserved by caricature scaling.
    const s2 = coefficientsFromSliders(model, {
      apparentAge: 255,
      jawWidth: 255,
      formEmphasis: 64,
    });
    expect(getAge(model, s2)).toBeCloseTo(60, 4);
  });

  it("coefficient clip applies when specced", () => {
    const clipped: GameProfile = {
      ...profile,
      facegen: { ...profile.facegen!, coefficientClip: [-3, 3] },
    };
    const model = createFaceGenModel(clipped, {
      tri: makeTri(),
      egm: makeEgm(),
      ctl: makeCtl(),
    });
    const s = coefficientsFromSliders(model, { noseSize: 255 });
    expect(s[0]).toBe(-3);
  });
});
