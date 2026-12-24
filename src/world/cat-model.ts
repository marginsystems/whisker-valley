import * as THREE from 'three';

/**
 * The body of a cat, made in code: one closed skin around a handful of soft shapes, so a shoulder flows into a leg and
 * a cheek into the neck. The shapes are a distance field; the skin is drawn around it once, while the game loads, and
 * every point of it remembers which bones it hangs on. src/world/cat.ts moves the bones, src/world/cat-material.ts
 * paints the coat.
 *
 * Units: metres for a small cat. It stands on y = 0 and faces +z; its left is +x.
 */

/** What makes one cat stockier than another. 1 is the small cat of the meadow. */
export interface CatShape {
  /** Girth of the body. */
  body: number;
  head: number;
  cheeks: number;
  ears: number;
  /** Width of the eyes. */
  eyes: number;
  /** Thickness of the legs and paws, and of the tail. */
  legs: number;
  tail: number;
  /** Size of the triangles: larger is coarser. */
  grain: number;
  /** Small flowers in the moss on its back. */
  flowers: number;
  /** How round the pads under the paws are: rings of triangles. */
  pads: number;
}

export const SMALL_CAT: CatShape = { body: 1, head: 1, cheeks: 1, ears: 1, eyes: 1, legs: 1, tail: 1.12, grain: 1.13, flowers: 0, pads: 1 };
export const GIANT_CAT: CatShape = { body: 1.24, head: 1.06, cheeks: 1.3, ears: 0.92, eyes: 0.84, legs: 1.34, tail: 1.45, grain: 0.78, flowers: 9, pads: 3 };

export const BONE = {
  hips: 0, spine: 1, chest: 2, neck: 3, head: 4, earL: 5, earR: 6, jaw: 7,
  tail: 8, // to 13
  legs: 14, // front left, front right, back left, back right: upper, lower and paw of each
} as const;
export const TAIL_BONES = 6;
export const BONES = 26;

type V3 = readonly [number, number, number];
/** Where each bone turns, in the standing cat. */
export const JOINTS: readonly V3[] = [
  [0, 0.5, -0.27], [0, 0.52, -0.06], [0, 0.53, 0.17], [0, 0.63, 0.33], [0, 0.73, 0.43],
  [0.15, 0.95, 0.46], [-0.15, 0.95, 0.46], [0, 0.72, 0.52],
  [0, 0.57, -0.45], [0, 0.6, -0.57], [0, 0.61, -0.69], [0, 0.615, -0.81], [0, 0.615, -0.93], [0, 0.615, -1.05],
  [0.125, 0.43, 0.26], [0.13, 0.245, 0.195], [0.13, 0.065, 0.25],
  [-0.125, 0.43, 0.26], [-0.13, 0.245, 0.195], [-0.13, 0.065, 0.25],
  [0.135, 0.44, -0.27], [0.145, 0.25, -0.2], [0.14, 0.065, -0.3],
  [-0.135, 0.44, -0.27], [-0.145, 0.25, -0.2], [-0.14, 0.065, -0.3],
];
export const PARENT: readonly number[] = [-1, 0, 1, 2, 3, 4, 4, 4, 0, 8, 9, 10, 11, 12, 2, 14, 15, 2, 17, 18, 0, 20, 21, 0, 23, 24];

/** What a point of the skin is, for the coat. */
export const KIND = { fur: 0, eye: 1, nose: 2, ear: 3, pale: 4, petal: 5, heart: 6 } as const;

interface Shape { bone: number; soft: number; d: (x: number, y: number, z: number) => number }

/** Between two balls of different size. */
function limb(a: V3, b: V3, ra: number, rb: number): Shape['d'] {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], ll = bx * bx + by * by + bz * bz;
  return (x, y, z) => {
    const px = x - a[0], py = y - a[1], pz = z - a[2];
    const t = Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / ll));
    return Math.hypot(px - bx * t, py - by * t, pz - bz * t) - (ra + (rb - ra) * t);
  };
}
function ball(c: V3, r: V3): Shape['d'] {
  return (x, y, z) => {
    const px = (x - c[0]) / r[0], py = (y - c[1]) / r[1], pz = (z - c[2]) / r[2];
    const k = Math.hypot(px, py, pz);
    if (k < 1e-4) return -Math.min(r[0], r[1], r[2]);
    return k * (k - 1) / Math.hypot(px / r[0], py / r[1], pz / r[2]);
  };
}

/** The mouth, the nose and the middle of an eye on the face. The coat paints around them. */
export interface Face { mouth: THREE.Vector3; nose: THREE.Vector3 }
export interface CatModel { geometry: THREE.InstancedBufferGeometry; triangles: number; face: Face }

function shapesOf(s: CatShape): Shape[] {
  const b = s.body, h = s.head, l = s.legs, out: Shape[] = [];
  const put = (bone: number, soft: number, d: Shape['d']): void => { out.push({ bone, soft, d }); };
  // Trunk: round behind, a little tucked in the middle, a full chest.
  put(0, 0.08, ball([0, 0.5, -0.27], [0.2 * b, 0.2 * b, 0.23 * b]));
  put(1, 0.08, ball([0, 0.485, -0.05], [0.195 * b, 0.195 * b, 0.25]));
  put(2, 0.08, ball([0, 0.505, 0.19], [0.185 * b, 0.2 * b, 0.21 * b]));
  put(3, 0.07, limb([0, 0.56, 0.27], [0, 0.72, 0.42], 0.165 * b, 0.15 * b));
  // Head: wide and low, with cheeks, two whisker pads and a small chin.
  const at = (x: number, y: number, z: number): V3 => [x * h, 0.8 + (y - 0.8) * h, 0.47 + (z - 0.47) * h];
  const r = (x: number, y: number, z: number): V3 => [x * h, y * h, z * h];
  put(4, 0.05, ball(at(0, 0.8, 0.47), r(0.262, 0.222, 0.215)));
  for (const side of [1, -1]) {
    put(4, 0.06, ball(at(side * 0.15 * (0.7 + 0.3 * s.cheeks), 0.735, 0.49), r(0.125 * s.cheeks, 0.11, 0.12)));
    put(4, 0.03, ball(at(side * 0.042, 0.742, 0.668), r(0.066, 0.05, 0.06)));
  }
  // Tufts on the cheeks and on the chest.
  for (const side of [1, -1]) {
    put(4, 0.04, limb(at(side * 0.19 * (0.6 + 0.4 * s.cheeks), 0.74, 0.46), at(side * 0.292 * (0.7 + 0.3 * s.cheeks), 0.665, 0.42), 0.055 * s.cheeks, 0.006));
    put(4, 0.03, limb(at(side * 0.17 * (0.6 + 0.4 * s.cheeks), 0.7, 0.47), at(side * 0.225 * (0.7 + 0.3 * s.cheeks), 0.605, 0.44), 0.05 * s.cheeks, 0.006));
  }
  put(2, 0.06, limb([0, 0.55, 0.3 + 0.04 * b], [0, 0.43, 0.4 + 0.06 * b], 0.085 * b, 0.012));
  put(4, 0.04, ball(at(0, 0.79, 0.655), r(0.05, 0.05, 0.05)));
  put(7, 0.025, ball(at(0, 0.692, 0.64), r(0.062, 0.042, 0.062)));
  // Tail: as thick as an arm, a round end.
  const thick = [0.052, 0.05, 0.05, 0.052, 0.054, 0.05, 0.042];
  for (let i = 0; i < TAIL_BONES; i++) {
    const a = JOINTS[8 + i]!, e: V3 = i < TAIL_BONES - 1 ? JOINTS[9 + i]! : [0, 0.615, -1.15];
    put(8 + i, i ? 0.02 : 0.05, limb(a, e, thick[i]! * s.tail, thick[i + 1]! * s.tail));
  }
  for (const [k, side] of [[0, 1], [1, -1]] as const) {
    const f = 14 + k * 3, q = 20 + k * 3;
    const [s0, e0, w0] = [JOINTS[f]!, JOINTS[f + 1]!, JOINTS[f + 2]!];
    put(f, 0.06, limb([s0[0], s0[1], s0[2]], e0, 0.095 * l, 0.066 * l));
    put(f + 1, 0.025, limb(e0, [w0[0], 0.075, w0[2]], 0.064 * l, 0.056 * l));
    put(f + 2, 0.03, ball([w0[0], 0.052 * l, w0[2] + 0.035], [0.072 * l, 0.052 * l, 0.095 * l]));
    const [h1, k1, a1] = [JOINTS[q]!, JOINTS[q + 1]!, JOINTS[q + 2]!];
    put(q, 0.07, ball([side * 0.125 * (0.6 + 0.4 * b), 0.4, -0.25], [0.105 * l, 0.165, 0.155]));
    put(q, 0.05, limb([h1[0], 0.36, -0.23], k1, 0.1 * l, 0.075 * l));
    put(q + 1, 0.03, limb(k1, [a1[0], 0.075, a1[2]], 0.072 * l, 0.055 * l));
    put(q + 2, 0.03, ball([a1[0], 0.05 * l, a1[2] + 0.055], [0.072 * l, 0.05 * l, 0.105 * l]));
  }
  return out;
}

const smooth = (a: number, b: number, v: number): number => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Lines of a grid that is finer where `step` is small. */
function lines(from: number, to: number, step: (v: number) => number): Float64Array {
  const out = [from];
  while (out[out.length - 1]! < to) out.push(out[out.length - 1]! + step(out[out.length - 1]!));
  return Float64Array.from(out);
}

class Skin {
  pos: number[] = []; nor: number[] = []; bone: number[] = []; weight: number[] = []; mark: number[] = []; fur: number[] = []; kind: number[] = [];
  index: number[] = [];
  get count(): number { return this.kind.length; }
  /** `mark`: where the point is along the stripes, how strong they are there, how white it may be, how dark its points. `fur`: length, shorn off, moss, breath. */
  add(p: V3, n: V3, bones: readonly [number, number][], kind: number, mark: readonly number[], fur: readonly number[]): number {
    this.pos.push(...p); this.nor.push(...n); this.kind.push(kind); this.mark.push(...mark); this.fur.push(...fur);
    for (let i = 0; i < 4; i++) { this.bone.push(bones[i]?.[0] ?? 0); this.weight.push(bones[i]?.[1] ?? 0); }
    return this.count - 1;
  }
}

/** Builds the skin of a cat. Every cat of one shape shares it: `instances` of them are drawn in one go. */
export function buildCatModel(shape: CatShape, instances: number): CatModel {
  const shapes = shapesOf(shape), skin = new Skin(), h = shape.head;
  const field = (x: number, y: number, z: number): number => {
    let d = 1e9;
    for (const s of shapes) {
      const e = s.d(x, y, z), k = s.soft;
      const m = Math.max(0, k - Math.abs(d - e)) / k;
      d = Math.min(d, e) - m * m * k * 0.25;
    }
    return d;
  };
  const E = 0.004;
  const normal = (x: number, y: number, z: number): [number, number, number] => {
    const nx = field(x + E, y, z) - field(x - E, y, z), ny = field(x, y + E, z) - field(x, y - E, z), nz = field(x, y, z + E) - field(x, y, z - E);
    const l = Math.hypot(nx, ny, nz) || 1;
    return [nx / l, ny / l, nz / l];
  };
  const lipY = 0.8 + (0.712 - 0.8) * h, lipZ = 0.47 + 0.24 * h;

  // ---- The skin around the shapes ----
  const g = shape.grain;
  const near = (v: number, c: number, r: number): number => 1 - smooth(r * 0.6, r * 1.6, Math.abs(v - c));
  const xs = lines(-0.46, 0.46, (v) => g * (0.036 - 0.014 * near(v, 0, 0.09)));
  const ys = lines(-0.07, 1.12, (v) => g * (0.038 - 0.024 * near(v, lipY, 0.02) - 0.004 * near(v, 0.8, 0.2)));
  const zs = lines(-1.27, 0.8, (v) => g * (0.044 - 0.014 * smooth(0.38, 0.6, v)));
  const nx = xs.length, ny = ys.length, nz = zs.length;
  const values = new Float32Array(nx * ny * nz);
  const at = (i: number, j: number, k: number): number => (k * ny + j) * nx + i;
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx;) {
    const d = values[at(i, j, k)] = field(xs[i]!, ys[j]!, zs[k]!);
    // Far from the skin the next points of the row cannot reach it either.
    let n = i + 1;
    while (n < nx && Math.abs(d) - (xs[n]! - xs[i]!) > 0.1) values[at(n++, j, k)] = d;
    i = n;
  }
  const cell = new Int32Array(nx * ny * nz).fill(-1);
  const corner = [0, 0, 0, 0, 0, 0, 0, 0];
  const tail = (bone: number): boolean => bone >= 8 && bone < 14;
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let inside = 0;
    for (let c = 0; c < 8; c++) { corner[c] = values[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))]!; if (corner[c]! < 0) inside++; }
    if (inside === 0 || inside === 8) continue;
    let px = 0, py = 0, pz = 0, n = 0;
    for (const [a, b] of EDGES) {
      const da = corner[a]!, db = corner[b]!;
      if (da < 0 === db < 0) continue;
      const t = da / (da - db), mix = (v: Float64Array, o: number, ba: number, bb: number): number => v[o + ba]! + (v[o + bb]! - v[o + ba]!) * t;
      px += mix(xs, i, a & 1, b & 1); py += mix(ys, j, (a >> 1) & 1, (b >> 1) & 1); pz += mix(zs, k, a >> 2, b >> 2); n++;
    }
    px /= n; py /= n; pz /= n;
    let nrm = normal(px, py, pz);
    for (let s = 0; s < 2; s++) { const d = field(px, py, pz); px -= nrm[0] * d; py -= nrm[1] * d; pz -= nrm[2] * d; }
    nrm = normal(px, py, pz);
    cell[at(i, j, k)] = pointAt(px, py, pz, nrm);
  }
  function pointAt(x: number, y: number, z: number, n: [number, number, number]): number {
    // The nearer a shape, the more the point hangs on its bone.
    const by = new Map<number, number>();
    let least = 1e9;
    const ds = shapes.map((s) => { const d = s.d(x, y, z); least = Math.min(least, d); return d; });
    shapes.forEach((s, i) => { const w = Math.exp((least - ds[i]!) * (s.bone < 4 ? 17 : 30)); by.set(s.bone, Math.max(by.get(s.bone) ?? 0, w)); });
    const inHead = z > 0.4 && y > 0.6;
    // The lower lip opens with the jaw, the upper one stays.
    if (by.has(7)) by.set(7, inHead && z > 0.55 ? smooth(lipY + 0.004, lipY - 0.004, y) * smooth(0.56, 0.64, z) * 4 : 0);
    const top = [...by].filter(([, w]) => w > 0.02).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = top.reduce((a, [, w]) => a + w, 0);
    const bones = top.map(([b, w]) => [b, w / sum] as [number, number]);
    const main = bones[0]![0], part = (b: number): number => (b < 4 ? 0 : tail(b) ? 1 : b < 8 ? 2 : b < 14 ? 1 : 3);
    const sure = smooth(0.62, 0.98, bones.reduce((a, [b, w]) => a + (part(b) === part(main) ? w : 0), 0));
    const fat = shape.body, high = y - 0.5;
    const isTail = tail(main), leg = main >= 14, paw = leg && (main - 14) % 3 === 2, head = main === 4 || main === 7;
    // Along the stripes: rings on legs and tail, bands on the body, an M on the brow.
    let along = z * 7.8, strong = smooth(-0.15, 0.04, high), white = 0, dark = 0, length = 0.045, shorn = 1, breath = 0;
    if (isTail) { along = -z * 7.6; strong = 1; dark = smooth(-0.5, -0.62, z); length = 0.026 * shape.tail; shorn = smooth(-0.98, -0.94, z); white = smooth(-1.06, -1.1, z) * 0.75; }
    else if (leg) {
      along = y * 13; strong = smooth(0.06, 0.16, y) * 0.8; dark = smooth(0.36, 0.14, y); white = smooth(0.2, 0.06, y);
      length = paw ? 0.004 : 0.018; shorn = smooth(0.13, 0.17, y);
    } else if (head) {
      const fx = Math.abs(x) / h, fy = (y - 0.8) / h, fz = (z - 0.47) / h;
      along = fx * 11.5 + 0.2; strong = smooth(0.09, 0.2, fy) * 0.9;
      const cheek = smooth(0.13, 0.22, fx) * smooth(0.06, -0.02, fy) * smooth(0.2, 0.02, fz);
      if (cheek > strong) { along = fy * 13 + fx * 2; strong = cheek * 0.85; }
      white = Math.max(1 - Math.hypot(fx * 1.15, (fy + 0.085) * 1.1, Math.max(0, 0.2 - fz)) / 0.17, 0) * 1.7;
      white = Math.max(white, smooth(-0.1, -0.17, fy) * 0.8, smooth(0.035, 0.0, fx) * smooth(0.12, 0.2, fz) * smooth(0.2, 0.0, fy) * 0.62);
      dark = smooth(0.24, 0.12, Math.hypot(fx, (fy + 0.05) * 1.05, 0.24 - fz));
      length = 0.03 * smooth(0.1, 0.24, fx) * smooth(0.12, -0.02, fy) * smooth(0.22, 0.05, fz) + 0.006;
      shorn = 0;
    } else {
      white = smooth(-0.04, -0.17, high) * 0.8 + smooth(0.3, 0.42, z) * smooth(0.12, -0.02, high) * 0.9;
      breath = smooth(-0.36, -0.12, z) * smooth(0.28, 0.02, z);
      length = 0.05 * fat;
      if (main === 3) { length = 0.045 * fat; shorn = smooth(0.34, 0.26, z); }
    }
    // Where two parts meet, their stripes run in different directions: let them fade there.
    strong *= sure;
    const moss = head || leg || isTail ? (head ? smooth(0.17, 0.24, (y - 0.8) / h) * 0.55 : 0) : smooth(0.35, 0.85, n[1]) * smooth(0.02, 0.14, high);
    return skin.add([x, y, z], n, bones, KIND.fur, [along, strong, white, dark], [length, shorn, moss, breath]);
  }
  // One quad for each grid line that goes through the skin.
  const quad = (a: number, b: number, c: number, d: number, flip: boolean): void => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) skin.index.push(a, c, b, a, d, c); else skin.index.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const v = values[at(i, j, k)]! < 0;
    if (v !== values[at(i + 1, j, k)]! < 0) quad(cell[at(i, j - 1, k - 1)]!, cell[at(i, j, k - 1)]!, cell[at(i, j, k)]!, cell[at(i, j - 1, k)]!, !v);
    if (v !== values[at(i, j + 1, k)]! < 0) quad(cell[at(i - 1, j, k - 1)]!, cell[at(i - 1, j, k)]!, cell[at(i, j, k)]!, cell[at(i, j, k - 1)]!, !v);
    if (v !== values[at(i, j, k + 1)]! < 0) quad(cell[at(i - 1, j - 1, k)]!, cell[at(i, j - 1, k)]!, cell[at(i, j, k)]!, cell[at(i - 1, j, k)]!, !v);
  }

  // ---- What sits on it ----
  /** Where a line from outside meets the skin. */
  const hit = (o: V3, d: V3): [number, number, number] => {
    let t = 0;
    for (let i = 0; i < 60; i++) t += Math.max(-0.05, field(o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t)) * 0.9;
    return [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];
  };
  const headBone: [number, number][] = [[BONE.head, 1]];
  const cross = (a: V3, b: V3): [number, number, number] => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = (a: V3): [number, number, number] => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const along3 = (p: V3, ...m: [V3, number][]): [number, number, number] => { const o: [number, number, number] = [...p]; for (const [v, k] of m) { o[0] += v[0] * k; o[1] += v[1] * k; o[2] += v[2] * k; } return o; };
  /** A small dome on the skin. */
  const dome = (c: V3, n: V3, rx: number, ry: number, rise: number, sink: number, kind: number, side: number, shapeOf = (_u: number, _v: number): number => 1, on = headBone, rings = 6, seg = 20): void => {
    const right = unit(cross(Math.abs(n[1]) > 0.8 ? [0, 0, 1] : [0, 1, 0], n)), up = cross(n, right);
    const pts: number[][] = [];
    for (let i = 0; i <= rings; i++) {
      const row: number[] = [];
      for (let s = 0; s < (i ? seg : 1); s++) {
        const a = (s / seg) * Math.PI * 2, r = i / rings, u = Math.cos(a) * r, v = Math.sin(a) * r, k = shapeOf(u, v);
        const p = along3(c, [right, u * rx * k], [up, v * ry * k], [n, rise * (1 - r * r) - sink * r * r]);
        const nn = unit(along3([0, 0, 0], [n, 1], [right, u * 1.1], [up, v * 1.1]));
        row.push(skin.add(p, nn, on, kind, [u * side, v, side, 0], [0, 0, 0, 0]));
      }
      pts.push(row);
    }
    for (let i = 0; i < rings; i++) for (let s = 0; s < seg; s++) {
      const t = (s + 1) % seg;
      if (i === 0) skin.index.push(pts[0]![0]!, pts[1]![s]!, pts[1]![t]!);
      else skin.index.push(pts[i]![s]!, pts[i + 1]![s]!, pts[i + 1]![t]!, pts[i]![s]!, pts[i + 1]![t]!, pts[i]![t]!);
    }
  };
  for (const side of [1, -1]) {
    const dir = unit([side * 0.6, 0.12, 1]);
    const from: V3 = [side * 0.055 * h + dir[0] * 0.5, 0.8 + 0.012 * h + dir[1] * 0.5, 0.5 + dir[2] * 0.5];
    const p = hit(from, [-dir[0], -dir[1], -dir[2]]), n = unit(along3([0, 0, 0], [normal(...p), 1], [[side * 0.1, 0, 0.5], 1]));
    dome(p, n, 0.068 * h * shape.eyes, 0.074 * h * shape.eyes, 0.017 * h, 0.016 * h, KIND.eye, side);
  }
  const noseAt = hit([0, 0.8 - 0.028 * h, 1.2], [0, 0, -1]);
  dome(noseAt, unit([0, 0.35, 1]), 0.036 * h, 0.026 * h, 0.014 * h, 0.01 * h, KIND.nose, 1, (u, v) => 1 + 0.25 * v - 0.15 * Math.abs(u) * v);

  // Pads under the paws: one large, four small.
  for (let k = 0; k < 4; k++) {
    const j = JOINTS[14 + k * 3 + 2]!, l = shape.legs, z0 = j[2] + (k < 2 ? 0.035 : 0.055), on: [number, number][] = [[14 + k * 3 + 2, 1]], seg = 4 + shape.pads * 3;
    const pad = (x: number, z: number, rx: number, rz: number): void => {
      const p = hit([j[0] + x * l, -0.4, z0 + z * l], [0, 1, 0]), n = normal(...p);
      dome(along3(p, [n, 0.001]), n, rx * l, rz * l, 0.006 * l, 0.003 * l, KIND.nose, 1, undefined, on, shape.pads, seg);
    };
    pad(0, -0.02, 0.029, 0.023);
    for (const [x, z] of [[-0.04, 0.02], [-0.015, 0.046], [0.015, 0.046], [0.04, 0.02]] as const) pad(x, z, 0.0125, 0.0145);
  }

  // Ears: a leaf bent into a cup, furry behind and pink inside.
  for (const side of [1, -1]) {
    const bone: [number, number][] = [[side > 0 ? BONE.earL : BONE.earR, 1]];
    const s = shape.ears, base: V3 = [side * 0.152 * h, 0.8 + 0.135 * h, 0.462], tip: V3 = [side * 0.222 * h, 0.8 + 0.135 * h + 0.225 * s, 0.445];
    const wide = 0.108 * s, U = 9, W = 8, outer: number[][] = [], inner: number[][] = [];
    const up = unit(along3(tip, [base, -1])), across = unit(cross(up, [side * 0.42, 0, 0.9])), face = cross(across, up);
    const height = Math.hypot(...along3(tip, [base, -1]));
    for (let i = 0; i <= U; i++) {
      const t = i / U, w = wide * Math.pow(1 - t, 0.72) * (1 + 0.22 * t) * (1 - 0.1 * smooth(0.2, 0, t)), rowO: number[] = [], rowI: number[] = [];
      for (let j = 0; j <= W; j++) {
        const u = (j / W) * 2 - 1, cup = (1 - u * u) * 0.055 * s * (1 - t * 0.75);
        const c = along3(base, [up, height * t - 0.02], [across, u * w], [face, -cup]);
        const nb = unit(along3([0, 0, 0], [face, -1], [across, u * 0.9], [up, 0.25]));
        const nf = unit(along3([0, 0, 0], [face, 1], [across, -u * 0.55], [up, 0.1]));
        const rim = Math.max(Math.abs(u), t);
        rowO.push(skin.add(along3(c, [face, -0.013 * s * (1 - rim * rim * rim)]), nb, bone, KIND.fur, [0, 0, 0, 1], [0.002, 0, 0, 0]));
        rowI.push(skin.add(c, nf, bone, KIND.ear, [u, t, 0, 1], [0, 0, 0, 0]));
      }
      outer.push(rowO); inner.push(rowI);
    }
    const right = cross(across, up)[2] * face[2] > 0;
    for (let i = 0; i < U; i++) for (let j = 0; j < W; j++) {
      const f = (r: number[][], flip: boolean): void => {
        const [a, b, c, d] = [r[i]![j]!, r[i]![j + 1]!, r[i + 1]![j + 1]!, r[i + 1]![j]!];
        if (flip) skin.index.push(a, c, b, a, d, c); else skin.index.push(a, b, c, a, c, d);
      };
      f(inner, !right); f(outer, right);
    }
    // A wisp of pale fur in the ear.
    for (const [u, len, lean] of [[-0.5, 0.085, 0.35], [-0.2, 0.1, 0.25]] as const) {
      const a = along3(base, [across, u * wide], [face, -0.012], [up, 0.0]), b = along3(a, [up, len * s], [across, lean * 0.1], [face, 0.03]);
      spike(a, b, 0.017 * s, bone, KIND.pale, 5);
    }
  }
  function spike(a: V3, b: V3, r: number, bone: [number, number][], kind: number, seg = 3, sag = 0): void {
    const d = unit(along3(b, [a, -1])), side = unit(cross(d, Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])), up = cross(side, d);
    const cut = sag ? 5 : 1, rows: number[][] = [];
    for (let i = 0; i <= cut; i++) {
      const t = i / cut, c = along3(a, [along3(b, [a, -1]), t], [[0, -1, 0], sag * t * t]), row: number[] = [];
      for (let s = 0; s < seg; s++) {
        const an = (s / seg) * Math.PI * 2, n = along3([0, 0, 0], [side, Math.cos(an)], [up, Math.sin(an)]);
        row.push(skin.add(along3(c, [n, r * (1 - t * 0.92)]), n, bone, kind, [0, 0, 0, 0], [0, 0, 0, 0]));
      }
      rows.push(row);
    }
    for (let i = 0; i < cut; i++) for (let s = 0; s < seg; s++) {
      const t = (s + 1) % seg;
      skin.index.push(rows[i]![s]!, rows[i]![t]!, rows[i + 1]![t]!, rows[i]![s]!, rows[i + 1]![t]!, rows[i + 1]![s]!);
    }
  }
  // Whiskers.
  for (const side of [1, -1]) for (const [dy, out, up] of [[0.012, 0.27, 0.05], [-0.003, 0.29, 0.0], [-0.018, 0.25, -0.05]] as const) {
    const a = hit([side * 0.075 * h, 0.8 + (-0.052 + dy) * h, 1.2], [0, 0, -1]);
    spike(along3(a, [[0, 0, 1], -0.01]), [side * (0.075 + out) * h, a[1] + up * h, a[2] - 0.05], 0.0036, headBone, KIND.pale, 3, 0.035);
  }
  // Teeth: they stand behind the lips, and only an open mouth shows them.
  for (const side of [1, -1]) {
    spike([side * 0.036 * h, lipY + 0.016, lipZ - 0.032 * h], [side * 0.032 * h, lipY - 0.036 * h, lipZ - 0.026 * h], 0.009 * h, headBone, KIND.pale, 6);
    spike([side * 0.03 * h, lipY - 0.014 * h, lipZ - 0.036 * h], [side * 0.028 * h, lipY + 0.014 * h, lipZ - 0.034 * h], 0.006 * h, [[BONE.jaw, 1]], KIND.pale, 6);
  }

  // Flowers that took root on the back.
  for (let i = 0; i < shape.flowers; i++) {
    const a = i * 2.4, z = -0.36 + 0.62 * ((i + 0.5) / shape.flowers), x = Math.sin(a) * 0.085;
    const p = hit([x, 1.2, z], [0, -1, 0]), n = normal(...p), on = pointAt(...p, n);
    const bones = [0, 1, 2, 3].map((k) => [skin.bone[on * 4 + k]!, skin.weight[on * 4 + k]!] as [number, number]);
    const up = unit(along3([Math.sin(a * 3) * 0.4, 0, Math.cos(a * 5) * 0.4], [n, 1])), right = unit(cross(up, [0, 0, 1])), ahead = cross(right, up);
    // The fur is thick here: stand above it.
    const c = along3(p, [up, 0.012]), r = 0.026 + 0.008 * Math.sin(a * 7), ring: number[] = [], none = [0.05 * shape.body, 0, 0, 0];
    const middle = skin.add(along3(c, [up, -0.004]), up, bones, KIND.petal, [i % 3, 0, 0, 0], none);
    for (let k = 0; k < 20; k++) {
      const t = (k / 20) * Math.PI * 2, w = r * (0.62 + 0.38 * Math.abs(Math.cos(t * 2.5)));
      ring.push(skin.add(along3(c, [right, Math.cos(t) * w], [ahead, Math.sin(t) * w], [up, 0.006]), up, bones, KIND.petal, [i % 3, 1, 0, 0], none));
    }
    ring.forEach((v, k) => skin.index.push(middle, ring[(k + 1) % 20]!, v));
    const eye = skin.add(along3(c, [up, 0.01]), up, bones, KIND.heart, none, none), seeds = [0, 1, 2, 3, 4, 5].map((k) => skin.add(along3(c, [right, Math.cos(k * 1.047) * r * 0.3], [ahead, Math.sin(k * 1.047) * r * 0.3], [up, 0.003]), up, bones, KIND.heart, none, none));
    seeds.forEach((v, k) => skin.index.push(eye, seeds[(k + 1) % 6]!, v));
  }

  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(skin.pos, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(skin.nor, 3));
  geometry.setAttribute('catBone', new THREE.BufferAttribute(new Uint8Array(skin.bone), 4));
  geometry.setAttribute('catWeight', new THREE.Float32BufferAttribute(skin.weight, 4));
  geometry.setAttribute('catMark', new THREE.Float32BufferAttribute(skin.mark, 4));
  geometry.setAttribute('catFur', new THREE.Float32BufferAttribute(skin.fur, 4));
  geometry.setAttribute('catKind', new THREE.Float32BufferAttribute(skin.kind, 1));
  geometry.setIndex(skin.index);
  geometry.instanceCount = instances;
  return {
    geometry, triangles: skin.index.length / 3,
    face: { mouth: new THREE.Vector3(0, lipY, lipZ), nose: new THREE.Vector3(...noseAt) },
  };
}

const EDGES: readonly [number, number][] = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
