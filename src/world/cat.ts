import * as THREE from 'three';
import { BONE, BONES, JOINTS, PARENT, TAIL_BONES, buildCatModel, type CatShape } from './cat-model.ts';
import { MOOD, ROW, COAT, createCatMaterial, writeCoat, writeMoss, type Coat, type CatPaint } from './cat-material.ts';

/**
 * How a cat moves. A pose is a short list of numbers (how low the hips are, how far the tail curls, how wide the eyes
 * are). The game says which pose a cat should be in; every number swings there on its own spring, so a cat never
 * jumps from one to the next. Steps are laid on top: the paws stand still on the ground while the body passes over
 * them, and each leg bends to reach its paw.
 *
 * Angles are radians. Turning around x by a positive angle lowers the nose and lifts the tail; around y, it turns left.
 */

const KEYS = [
  'hipX', 'hipY', 'hipZ', 'pitch', 'yaw', 'roll',
  'spinePitch', 'spineYaw', 'chestPitch', 'chestYaw', 'chestRoll',
  'neckPitch', 'neckYaw', 'headPitch', 'headYaw', 'headRoll',
  'tailPitch', 'tailCurl', 'tailYaw', 'tailWrap',
  'earBack', 'earOut', 'jaw',
  // Each paw, from where it stands: left and right, up, forward. Front left, front right, back left, back right.
  'x0', 'y0', 'z0', 'x1', 'y1', 'z1', 'x2', 'y2', 'z2', 'x3', 'y3', 'z3',
  /** 0: the paws stand on the ground. 1: the legs hang on the body. */
  'air', 'paw',
  'lid', 'anger', 'pupil', 'smile', 'fluff', 'shorn', 'breath', 'tall',
] as const;
export type PoseKey = typeof KEYS[number];
export type Pose = Partial<Record<PoseKey, number>>;
const N = KEYS.length;
const I = Object.fromEntries(KEYS.map((k, i) => [k, i])) as Record<PoseKey, number>;
const REST = new Float32Array(N);
REST[I.pupil] = 0.55; REST[I.fluff] = 1; REST[I.tall] = 1;

export const POSES = {
  stand: { tailPitch: 1.05, tailCurl: 0.1, pupil: 0.6 },
  walk: { hipY: -0.025, neckPitch: 0.12, headPitch: -0.12, tailPitch: 1.0, tailCurl: 0.12, pupil: 0.5 },
  run: { hipY: -0.045, neckPitch: 0.3, headPitch: -0.3, tailPitch: 0.25, tailCurl: 0.02, earBack: 0.75, pupil: 0.95, fluff: 1.12 },
  sit: {
    hipY: -0.27, hipZ: 0.12, pitch: -0.72, spinePitch: 0.02, chestPitch: 0.1, neckPitch: 0.28, headPitch: 0.3,
    tailPitch: 0.74, tailCurl: 0.0, tailYaw: -0.35, tailWrap: -0.42, x2: 0.05, z2: 0.2, x3: -0.05, z3: 0.2, z0: 0.0, z1: 0.0, pupil: 0.45,
  },
  groom: {
    hipY: -0.27, hipZ: 0.12, pitch: -0.72, spinePitch: 0.1, chestPitch: 0.2, neckPitch: 0.35, headPitch: 0.55, headYaw: 0.22, headRoll: 0.22,
    tailPitch: 0.74, tailYaw: -0.35, tailWrap: -0.42, x0: -0.05, y0: 0.4, z0: 0.24, x2: 0.05, z2: 0.2, x3: -0.05, z3: 0.2, lid: 0.86, smile: 0.4,
  },
  loaf: {
    hipY: -0.27, pitch: -0.04, chestPitch: 0.03, neckPitch: -0.12, headPitch: 0.1, tailPitch: -0.02, tailCurl: -0.02, tailYaw: -0.5, tailWrap: -0.46,
    x0: -0.05, x1: 0.05, z0: 0.03, z1: 0.03, z2: 0.16, z3: 0.16, x2: 0.04, x3: -0.04, lid: 0.62, smile: 0.7, pupil: 0.35,
  },
  stretch: {
    hipY: 0.0, hipZ: -0.08, pitch: 0.42, spinePitch: -0.12, chestPitch: -0.14, neckPitch: -0.3, headPitch: -0.2, tailPitch: 0.75, tailCurl: 0.16,
    z0: 0.2, z1: 0.2, z2: -0.04, z3: -0.04, lid: 0.8, smile: 0.6, earBack: 0.35,
  },
  tumble: {
    air: 1, spinePitch: 0.12, chestPitch: 0.1, headPitch: -0.2, tailPitch: 0.5, tailCurl: 0.16, x0: 0.1, z0: 0.14, y0: 0.06, x1: -0.1, z1: 0.16, y1: 0.03,
    x2: 0.09, z2: -0.14, y2: 0.03, x3: -0.09, z3: -0.12, y3: 0.06, pupil: 1, earBack: 0.6, fluff: 1.5, jaw: 0.75,
  },
  land: { hipY: -0.17, neckPitch: 0.1, headPitch: -0.15, tailPitch: 0.7, x0: 0.05, x1: -0.05, x2: 0.05, x3: -0.05, pupil: 1, earBack: 0.5, fluff: 1.35, tall: 0.92 },

  // ---- The giant cat ----
  sleep: {
    hipY: -0.33, hipZ: 0.1, yaw: -0.85, roll: 0.12, spineYaw: 0.55, chestYaw: 0.6, chestPitch: 0.06, neckYaw: 0.5, neckPitch: 0.56, headYaw: 0.25, headPitch: 0.08, headRoll: 0.12,
    tailPitch: 0.06, tailCurl: -0.012, tailYaw: -0.75, tailWrap: -0.34, air: 0.9, x0: 0.0, y0: 0.22, z0: 0.1, x1: 0.08, y1: 0.21, z1: 0.14, x2: 0.03, y2: 0.22, z2: 0.2, x3: 0.06, y3: 0.22, z3: 0.2,
    lid: 1, smile: 0, fluff: 1.15, pupil: 0.2,
  },
  rise: {
    hipY: 0.03, hipZ: 0.02, pitch: 0.06, spinePitch: -0.5, chestPitch: 0.62, neckPitch: 0.3, headPitch: 0.0, tailPitch: 1.5, tailCurl: -0.1, z0: -0.1, z1: -0.1, z2: 0.1, z3: 0.1,
    lid: 0.0, anger: 1, earBack: 0.95, jaw: 1, pupil: 0.25, fluff: 1.55,
  },
  prowl: { hipY: -0.045, pitch: 0.06, neckPitch: 0.3, headPitch: -0.24, tailPitch: 0.35, tailCurl: 0.12, anger: 0.85, earBack: 0.45, pupil: 0.2, fluff: 1.15, lid: 0.02 },
  crouch: {
    hipY: -0.03, pitch: 0.24, chestPitch: 0.05, neckPitch: 0.12, headPitch: -0.28, tailPitch: 0.75, tailCurl: 0.1, z0: 0.07, z1: 0.07, anger: 1, earBack: 0.75, pupil: 0.75, jaw: 0.35, fluff: 1.25,
  },
  // One paw up beside the ear, the weight on the other three.
  liftLeft: {
    hipY: -0.13, hipZ: -0.04, pitch: -0.74, spineYaw: -0.08, chestYaw: -0.14, chestRoll: -0.22, chestPitch: -0.12, neckPitch: 0.42, headPitch: 0.58, headYaw: 0.1, headRoll: 0.12, tailPitch: 0.75, tailCurl: 0.14,
    x0: 0.26, y0: 1.02, z0: 0.2, x1: -0.02, y1: 0.28, z1: 0.12, z2: 0.1, z3: 0.04, x2: 0.05, x3: -0.05, paw: -0.8, anger: 1, earBack: 1, jaw: 1, pupil: 0.95, fluff: 1.35,
  },
  slapLeft: {
    hipY: -0.06, hipZ: 0.12, pitch: 0.2, spineYaw: -0.12, chestYaw: -0.12, chestRoll: -0.12, chestPitch: 0.08, neckPitch: 0.1, headPitch: -0.2, tailPitch: 0.3, tailCurl: 0.2,
    x0: -0.1, y0: 0, z0: 0.4, z1: -0.02, z2: -0.06, z3: -0.1, anger: 1, earBack: 1, jaw: 0.8, pupil: 0.8, fluff: 1.3,
  },
  flinch: {
    hipY: -0.09, hipZ: -0.1, pitch: -0.12, chestPitch: 0.16, neckPitch: -0.22, headPitch: 0.38, headRoll: 0.25, tailPitch: 1.0, tailCurl: 0.02, x0: 0.05, x1: -0.05,
    lid: 0.92, smile: 1, earBack: 1.1, jaw: 0.7, fluff: 1.6, anger: 0.3,
  },
  // Beaten: it sways, drops on its side and rolls over, paws in the air.
  dizzy: { hipY: -0.05, neckPitch: -0.1, headPitch: 0.1, headRoll: 0.3, tailPitch: 0.4, x0: 0.07, x1: -0.07, x2: 0.05, x3: -0.05, lid: 0.35, pupil: 1, earOut: 0.5, jaw: 0.3 },
  belly: {
    hipX: 0.05, hipY: -0.25, roll: 1.95, spineYaw: 0.1, chestYaw: 0.12, chestRoll: 0.35, neckPitch: 0.42, neckYaw: 0.12, headPitch: 0.48, headRoll: -0.8, tailPitch: 0.1, tailCurl: 0.02, tailYaw: 0.3, tailWrap: 0.2,
    air: 1, x0: 0.02, y0: 0.12, z0: 0.1, x1: 0.0, y1: 0.16, z1: 0.06, x2: 0.05, y2: 0.06, z2: 0.05, x3: 0.0, y3: 0.05, z3: -0.02, paw: 1.0, lid: 1, smile: 1, fluff: 1.2, jaw: 0.0, earOut: 0.2,
  },
} satisfies Record<string, Pose>;

const vec = (): THREE.Vector3 => new THREE.Vector3();
const joint = JOINTS.map((j) => new THREE.Vector3(...j));
const bone = JOINTS.map((j, i) => (PARENT[i]! < 0 ? new THREE.Vector3(...j) : new THREE.Vector3(...j).sub(joint[PARENT[i]!]!)));
const X = new THREE.Vector3(1, 0, 0);
const eul = new THREE.Euler(0, 0, 0, 'YXZ'), tailTurn = new THREE.Euler(0, 0, 0, 'XYZ'), qa = new THREE.Quaternion();
const S = vec(), T = vec(), E = vec(), W = vec(), D = vec(), P = vec(), va = vec(), vb = vec();
const wq = JOINTS.map(() => new THREE.Quaternion()), wp = JOINTS.map(() => vec());
const rootM = new THREE.Matrix4(), scaleV = vec();

/** When each paw leaves the ground, as a share of a stride, walking and running. Front left, front right, back left, back right. */
const WALK = [0.25, 0.75, 0, 0.5], RUN = [0.55, 0.67, 0, 0.1];

export class Cat {
  readonly pos = vec();
  readonly quat = new THREE.Quaternion();
  scale = 1;
  shown = true;
  /** Where every number of the pose is now, how fast it moves, and where it is going. */
  private now = Float32Array.from(REST);
  private speed = new Float32Array(N);
  private aim = Float32Array.from(REST);
  /** How quickly the pose follows: 5 is lazy, 20 is a flinch. */
  haste = 8;
  /** Metres a second over the ground, in the cat's own size. The steps follow it. */
  pace = 0;
  private going = 0;
  private running = 0;
  stride = 0;
  /** Small signs of life on top of the pose. */
  sway = 0.12;
  swaySpeed = 1.6;
  breathe = 0.006;
  breatheSpeed = 2.4;
  glow = 0;
  flash = 0;
  moss = 0;
  /** Where it looks: left and up, -1 to 1. */
  gazeX = 0;
  gazeY = 0;
  private blink = 1 + Math.random() * 4;
  private twitch = Math.random() * 5;
  private twitchSide = 0;
  private time = Math.random() * 50;
  readonly headAt = vec();

  private pack: CatPack;
  readonly index: number;
  readonly seed: number;
  constructor(pack: CatPack, index: number, seed: number) { this.pack = pack; this.index = index; this.seed = seed; }

  /** The pose to go to, and small changes to it. */
  go(pose: Pose, ...more: Pose[]): void {
    this.aim.set(REST);
    for (const p of [pose, ...more]) for (const k in p) this.aim[I[k as PoseKey]] = p[k as PoseKey]!;
  }
  /** Changes some numbers of the pose it is going to. */
  tune(p: Pose): void { for (const k in p) this.aim[I[k as PoseKey]] = p[k as PoseKey]!; }
  /** A push: the number starts to move at this speed and swings back. */
  kick(k: PoseKey, v: number): void { this.speed[I[k]] = this.speed[I[k]]! + v; }
  at(k: PoseKey): number { return this.now[I[k]]!; }
  /** Straight into the pose, for a cat nobody has seen yet. */
  snap(): void { this.now.set(this.aim); this.speed.fill(0); this.going = this.pace > 0.05 ? 1 : 0; }

  animate(dt: number): void {
    this.time += dt;
    const { now, speed, aim } = this;
    for (let i = 0; i < N; i++) {
      // A spring that arrives without swinging past; face and ears are quicker than the body.
      const w = i >= I.lid && i <= I.pupil ? this.haste * 1.6 : this.haste;
      const e = Math.exp(-w * dt), y = now[i]! - aim[i]!, t = (speed[i]! + w * y) * dt;
      now[i] = aim[i]! + (y + t) * e;
      speed[i] = (speed[i]! - w * t) * e;
    }
    this.going += ((this.pace > 0.05 ? 1 : 0) - this.going) * (1 - Math.exp(-10 * dt));
    const fast = THREE.MathUtils.smoothstep(this.pace, 2.1, 3.4);
    this.running += (fast - this.running) * (1 - Math.exp(-7 * dt));
    this.stride += (this.pace / (0.62 + 1.08 * this.running)) * dt;
    this.blink -= dt;
    if (this.blink < -0.16) this.blink = 1.5 + Math.random() * 5;
    this.twitch -= dt;
    if (this.twitch < -0.3) { this.twitch = 1.5 + Math.random() * 6; this.twitchSide = Math.random() < 0.5 ? 0 : 1; }
    this.flash = Math.max(0, this.flash - dt * 3.2);
  }

  /** Works the bones out and writes them where the shader reads them. */
  write(): void {
    const { rows } = this.pack.paint, n = this.now, base = this.index * ROW * 4, v = (k: PoseKey): number => n[I[k]]!;
    const { time, going, running, stride } = this, walk = going * (1 - running), run = going * running;
    const wave = stride * Math.PI * 2, st = this.sway, rest = 1 - going;
    // The body rises and falls twice a stride at a walk, and once, a lot, at a run.
    const bob = walk * Math.sin(wave * 2 + 0.6) * 0.012 + run * (Math.sin(wave - 0.9) * 0.075 + 0.045);
    const flex = run * Math.sin(wave + 0.5);
    const breath = Math.sin(time * this.breatheSpeed);
    const set = (b: number, x: number, y: number, z: number): void => {
      wq[b]!.setFromEuler((b >= BONE.tail && b < BONE.legs ? tailTurn : eul).set(x, y, z));
      const p = PARENT[b]!;
      if (p < 0) return;
      wq[b]!.premultiply(wq[p]!);
      wp[b]!.copy(bone[b]!).applyQuaternion(wq[p]!).add(wp[p]!);
    };
    wp[0]!.set(v('hipX') + walk * Math.sin(wave) * 0.012, v('hipY') + bob, v('hipZ')).add(joint[0]!);
    set(BONE.hips, v('pitch') - flex * 0.26, v('yaw') + walk * Math.sin(wave) * 0.09, v('roll') + walk * Math.cos(wave) * 0.05);
    set(BONE.spine, v('spinePitch') + flex * 0.3, v('spineYaw') - walk * Math.sin(wave) * 0.08, 0);
    set(BONE.chest, v('chestPitch') + flex * 0.24, v('chestYaw') - walk * Math.sin(wave) * 0.08, v('chestRoll') - walk * Math.cos(wave) * 0.07);
    set(BONE.neck, v('neckPitch') - flex * 0.16 + walk * Math.sin(wave * 2 + 1.4) * 0.04, v('neckYaw') + walk * Math.sin(wave) * 0.04, 0);
    set(BONE.head, v('headPitch') - flex * 0.14 - walk * Math.sin(wave * 2 + 1.2) * 0.035, v('headYaw'), v('headRoll'));
    const tw = this.twitch < 0 ? Math.sin((-this.twitch / 0.3) * Math.PI * 3) * 0.3 * (1 + this.twitch / 0.3) : 0;
    for (const [b, side] of [[BONE.earL, 1], [BONE.earR, -1]] as const) {
      const t = (side > 0 ? 0 : 1) === this.twitchSide ? tw : 0;
      set(b, -v('earBack') * 0.55 - flex * 0.1, side * (v('earBack') * 1.1 + t), side * (-v('earBack') * 0.55 - v('earOut') + t * 0.4));
    }
    set(BONE.jaw, v('jaw') * 0.62, 0, 0);
    // A wave runs down the tail.
    for (let i = 0; i < TAIL_BONES; i++) {
      const lag = time * this.swaySpeed - i * 0.55 + this.seed * 9, far = 0.35 + i * 0.22;
      const swing = Math.sin(lag) * st * far + walk * Math.sin(wave - i * 0.7) * 0.09 * far;
      set(BONE.tail + i, (i ? v('tailCurl') : v('tailPitch')) + Math.cos(lag * 0.7) * st * 0.35 * far + run * Math.sin(wave - 0.8 - i * 0.6) * 0.16, (i ? v('tailWrap') : v('tailYaw')) + swing, 0);
    }

    // Legs: each paw has its place, the leg folds to reach it.
    const air = v('air'), duty = 0.64 - 0.36 * running, reach = (0.62 + 1.08 * running) * duty * 0.5;
    for (let k = 0; k < 4; k++) {
      const f = BONE.legs + k * 3, back = k > 1, parent = PARENT[f]!;
      let phase = (stride + WALK[k]! + (RUN[k]! - WALK[k]!) * running) % 1;
      if (phase < 0) phase += 1;
      let sz: number, sy = 0, tilt = 0;
      if (phase < duty) sz = reach * (1 - (2 * phase) / duty);
      else {
        const s = (phase - duty) / (1 - duty), ease = s * s * (3 - 2 * s);
        sz = -reach + 2 * reach * ease;
        sy = Math.sin(Math.PI * s) * (0.075 + 0.085 * running);
        tilt = Math.sin(Math.PI * Math.min(1, s * 1.5)) * (0.9 + 0.4 * running);
      }
      if (running > 0) sz += running * (back ? 0.1 : 0.03);
      T.copy(joint[f + 2]!);
      T.x += n[I.x0 + k * 3]!; T.y += n[I.y0 + k * 3]! + sy * going * (1 - air); T.z += n[I.z0 + k * 3]! + sz * going * (1 - air);
      if (air > 0.001) {
        va.copy(T).sub(joint[parent]!).applyQuaternion(wq[parent]!).add(wp[parent]!);
        T.lerp(va, air);
      }
      S.copy(bone[f]!).applyQuaternion(wq[parent]!).add(wp[parent]!);
      const a = bone[f + 1]!.length(), b = bone[f + 2]!.length(), most = (a + b) * 0.992;
      D.copy(T).sub(S);
      let d = D.length();
      D.divideScalar(d || 1);
      // A shoulder slides a little to let the leg reach further.
      if (d > most) { const slide = Math.min(d - most, 0.06); S.addScaledVector(D, slide); d = Math.min(most, d - slide); }
      d = Math.max(d, Math.abs(a - b) + 0.03);
      W.copy(S).addScaledVector(D, d);
      P.set(0, 0, back ? 1 : -1).applyQuaternion(wq[parent]!);
      P.addScaledVector(D, -P.dot(D));
      if (P.lengthSq() < 1e-5) P.set(0, 1, 0);
      P.normalize();
      const x = (a * a - b * b + d * d) / (2 * d), y = Math.sqrt(Math.max(0, a * a - x * x));
      E.copy(S).addScaledVector(D, x).addScaledVector(P, y);
      wp[f]!.copy(S); wp[f + 1]!.copy(E); wp[f + 2]!.copy(W);
      va.copy(bone[f + 1]!).normalize().applyQuaternion(wq[parent]!); vb.copy(E).sub(S).normalize();
      wq[f]!.setFromUnitVectors(va, vb).multiply(wq[parent]!);
      va.copy(bone[f + 2]!).normalize().applyQuaternion(wq[f]!); vb.copy(W).sub(E).normalize();
      wq[f + 1]!.setFromUnitVectors(va, vb).multiply(wq[f]!);
      qa.setFromAxisAngle(X, tilt * going * (1 - air) + (back ? 0 : v('paw')));
      wq[f + 2]!.copy(qa).slerp(wq[f + 1]!, air * 0.8);
    }

    // Squash keeps the volume.
    const tall = v('tall'), wide = 1 / Math.sqrt(Math.max(0.3, tall)), s = this.shown ? this.scale : 0;
    rootM.compose(this.pos, this.quat, scaleV.set(s * wide, s * tall, s * wide));
    const R = rootM.elements;
    for (let b = 0; b < BONES; b++) {
      const q = wq[b]!, p = wp[b]!, j = joint[b]!;
      const { x, y, z, w } = q, x2 = x + x, y2 = y + y, z2 = z + z;
      const m00 = 1 - (y * y2 + z * z2), m01 = x * y2 - w * z2, m02 = x * z2 + w * y2;
      const m10 = x * y2 + w * z2, m11 = 1 - (x * x2 + z * z2), m12 = y * z2 - w * x2;
      const m20 = x * z2 - w * y2, m21 = y * z2 + w * x2, m22 = 1 - (x * x2 + y * y2);
      const tx = p.x - (m00 * j.x + m01 * j.y + m02 * j.z), ty = p.y - (m10 * j.x + m11 * j.y + m12 * j.z), tz = p.z - (m20 * j.x + m21 * j.y + m22 * j.z);
      let o = base + b * 12;
      for (let r = 0; r < 3; r++) {
        const a = R[r]!, c = R[r + 4]!, e = R[r + 8]!;
        rows[o++] = a * m00 + c * m10 + e * m20;
        rows[o++] = a * m01 + c * m11 + e * m21;
        rows[o++] = a * m02 + c * m12 + e * m22;
        rows[o++] = a * tx + c * ty + e * tz + R[r + 12]!;
      }
    }
    this.headAt.set(0, 0.06, 0.05).applyQuaternion(wq[BONE.head]!).add(wp[BONE.head]!).applyMatrix4(rootM);

    let o = base + MOOD * 4;
    const blink = this.blink < 0 ? Math.sin((-this.blink / 0.16) * Math.PI) : 0;
    rows[o++] = v('fluff'); rows[o++] = Math.min(1, Math.max(0, v('shorn'))); rows[o++] = Math.min(1, Math.max(0, v('lid'), blink)); rows[o++] = Math.max(0, v('anger'));
    rows[o++] = Math.min(1, Math.max(0, v('pupil'))); rows[o++] = Math.min(1, Math.max(0, v('jaw') * 1.6)); rows[o++] = this.flash; rows[o++] = this.seed;
    rows[o++] = breath * this.breathe * rest + v('breath'); rows[o++] = this.moss; rows[o++] = this.gazeX; rows[o++] = this.gazeY;
    rows[o] = Math.min(1, Math.max(0, v('smile')));
    rows[base + (COAT + 4) * 4 + 3] = this.glow;
  }
}

/** All cats of one shape: one mesh, one draw call. */
export class CatPack {
  readonly mesh: THREE.Mesh;
  readonly paint: CatPaint;
  readonly cats: Cat[];
  readonly triangles: number;

  constructor(shape: CatShape, coats: readonly Coat[]) {
    const { geometry, face, triangles } = buildCatModel(shape, coats.length);
    this.triangles = triangles;
    this.paint = createCatMaterial(coats.length, face);
    this.mesh = new THREE.Mesh(geometry, this.paint.material);
    this.mesh.name = 'cats';
    this.mesh.customDepthMaterial = this.paint.shadow;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    // The bones say where the cats are; the mesh itself stays at the origin.
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.cats = coats.map((coat, i) => {
      writeCoat(this.paint.rows, i, coat);
      return new Cat(this, i, ((i * 0.618034) % 1) * 0.98 + 0.01);
    });
  }

  coat(i: number, coat: Coat): void { writeCoat(this.paint.rows, i, coat); }
  moss(i: number, hex: number): void { writeMoss(this.paint.rows, i, hex); }

  /** Once a frame, after the cats have moved. */
  sync(): void {
    for (const c of this.cats) c.write();
    this.paint.texture.needsUpdate = true;
  }
}
