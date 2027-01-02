import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { heightAt } from './terrain.ts';
import type { PlanetId } from './sky.ts';
import { mulberry32, damp } from '../util.ts';
import type { Effects } from '../fx/effects.ts';
import { randomInSphere } from '../fx/effects.ts';
import type { Sfx } from '../audio.ts';
import type { SpellKind } from '../hand/gestures.ts';
import { MeadowCats, lerpAngle, type MeadowCat } from './meadow-cats.ts';
import { GiantCat } from './giant-cat.ts';
import { REMIX } from '../remix.config.ts';

export interface CreatureEvent {
  banner: string;
  colour: string;
}

export type CreatureAimKind = 'boss' | 'crystal' | 'creature' | null;

interface Toadstool {
  root: THREE.Group;
  cap: THREE.Group;
  pos: THREE.Vector3;
  bounceAnim: number;
  cooldown: number;
}

interface ArcaneCrystal {
  root: THREE.Group;
  gem: THREE.Mesh;
  halo: THREE.Mesh;
  pos: THREE.Vector3;
  alive: boolean;
  respawnAt: number;
  phase: number;
}

interface MarsSlime {
  root: THREE.Group;
  body: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  home: THREE.Vector3;
  rotY: number;
  hopPhase: number;
  flying: boolean;
  scale: number;
}

interface CosmicJelly {
  root: THREE.Group;
  bell: THREE.Mesh;
  tentacles: THREE.Mesh[];
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  home: THREE.Vector3;
  phase: number;
  baseAlt: number;
}

interface MoonBunny {
  root: THREE.Group;
  ears: THREE.Group;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  home: THREE.Vector3;
  rotY: number;
  hopPhase: number;
}

interface Chicken {
  root: THREE.Group;
  leftWing: THREE.Mesh;
  rightWing: THREE.Mesh;
  head: THREE.Group;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rotY: number;
  home: THREE.Vector3;
  target: THREE.Vector3;
  state: 'peck' | 'walk' | 'flutter';
  timer: number;
  flapPhase: number;
  cluckCooldown: number;
}

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();

/**
 * Everything alive in the valley, and the toys that grow there:
 *  - The cats of the meadow (src/world/meadow-cats.ts), one of them golden.
 *  - Old Mossback, the giant cat that sleeps beside the path (src/world/giant-cat.ts).
 *  - Village chickens, the slimes of the second world, the jellyfish and bunnies of the third.
 *  - Giant toadstools that throw the wizard into the air, and crystals that set each other off.
 */
export class ValleyCreatures {
  readonly group = new THREE.Group();
  onEvent: ((ev: CreatureEvent) => void) | null = null;
  onPlayerLaunch: ((vel: THREE.Vector3, featherSec?: number) => void) | null = null;
  onPlayerPush: ((dx: number, dz: number) => void) | null = null;
  onCrystalNova: ((at: THREE.Vector3) => void) | null = null;
  onCrystalsChanged: ((alive: boolean[]) => void) | null = null;
  private meadowGroup = new THREE.Group();
  private marsGroup = new THREE.Group();
  private aetherGroup = new THREE.Group();
  private planet: PlanetId = 'meadow';
  private meadowCats: MeadowCats;
  private chickens: Chicken[] = [];
  private slimes: MarsSlime[] = [];
  private jellies: CosmicJelly[] = [];
  private bunnies: MoonBunny[] = [];
  private toadstools: Toadstool[] = [];
  private toadCapMat!: THREE.MeshStandardMaterial;
  private crystals: ArcaneCrystal[] = [];
  readonly giant: GiantCat;
  private time = 0;
  private ambientTimer = 4.5;
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private disposed = false;

  private fx: Effects;
  private sfx: Sfx;

  constructor(fx: Effects, sfx: Sfx) {
    this.fx = fx;
    this.sfx = sfx;
    this.group.name = 'creatures';
    this.group.add(this.meadowGroup, this.marsGroup, this.aetherGroup);
    this.marsGroup.visible = false;
    this.aetherGroup.visible = false;
    for (const g of [this.group, this.meadowGroup, this.marsGroup, this.aetherGroup]) {
      g.updateMatrix();
      g.matrixAutoUpdate = false;
    }
    const rand = mulberry32(2026);
    const say = (banner: string, colour: string): void => this.onEvent?.({ banner, colour });
    this.meadowCats = new MeadowCats(fx, sfx, say, rand);
    this.meadowGroup.add(this.meadowCats.pack.mesh);
    this.spawnChickens(rand);
    this.spawnMarsSlimes(rand);
    this.spawnAetherLife(rand);
    this.spawnToadstools(rand);
    this.spawnCrystals(rand);
    this.giant = new GiantCat(fx, sfx, say);
    this.group.add(this.giant.pack.mesh);
    this.syncCats();
  }

  /** The small cats. */
  get cats(): MeadowCat[] { return this.meadowCats.list; }

  /** Once a frame, after everything has moved: hands the bones of the cats to the shader. */
  syncCats(): void {
    if (this.planet === 'meadow') this.meadowCats.pack.sync();
    this.giant.pack.sync();
  }

  /** The life of another world comes in, and the giant cat and the toadstools change their colors. */
  setPlanet(p: PlanetId): void {
    this.planet = p;
    this.meadowGroup.visible = p === 'meadow';
    this.marsGroup.visible = p === 'mars';
    this.aetherGroup.visible = p === 'aether';
    if (p === 'meadow') {
      this.toadCapMat.color.setHex(0xe8435b); this.toadCapMat.emissive.setHex(0x520b24);
    } else if (p === 'mars') {
      this.toadCapMat.color.setHex(0xff7426); this.toadCapMat.emissive.setHex(0xa82a08);
    } else {
      this.toadCapMat.color.setHex(0x38d8ff); this.toadCapMat.emissive.setHex(0x2850e8);
    }
    this.giant.setPlanet(p);
    this.reset(true);
  }

  /** The giant cat, for the bar on the screen. */
  giantStatus(): { awake: boolean; hp: number; maxHp: number; beaten: boolean } {
    const g = this.giant;
    return { awake: g.awake, hp: Math.max(0, g.hp), maxHp: g.maxHp, beaten: g.state === 'beaten' };
  }

  /** Current alive mask of the 5 Arcane Mana Crystals (drives live bounce emitters). */
  crystalAliveStates(): boolean[] {
    return this.crystals.map((cr) => cr.alive);
  }

  /** Fast ray check so the crosshair subtly reacts when aiming at the giant cat, a crystal, or a creature. */
  aimQuery(origin: THREE.Vector3, dir: THREE.Vector3, maxDist = 48): CreatureAimKind {
    const hitSphere = (p: THREE.Vector3, yOff: number, radius: number): boolean => {
      _v1.set(p.x, p.y + yOff, p.z);
      const t = _v2.subVectors(_v1, origin).dot(dir);
      if (t <= 1 || t >= maxDist) return false;
      _v3.copy(origin).addScaledVector(dir, t);
      return _v1.distanceToSquared(_v3) < radius * radius;
    };
    const g = this.giant;
    if (g.state !== 'beaten' && hitSphere(g.pos, REMIX.giantCat.size * (g.asleep ? 0.32 : 0.6), REMIX.giantCat.size * 0.55)) return 'boss';
    for (const cr of this.crystals) {
      if (cr.alive && hitSphere(cr.pos, 1.3, 1.05)) return 'crystal';
    }
    for (const s of this.cats) {
      if (hitSphere(s.pos, 0.6, 0.85)) return 'creature';
    }
    for (const c of this.chickens) {
      if (hitSphere(c.pos, 0.4, 0.55)) return 'creature';
    }
    return null;
  }

  // ---- Giant Enchanted Bouncy Fairy Toadstools -----------------------------

  private spawnToadstools(rand: () => number): void {
    const stemMat = new THREE.MeshStandardMaterial({ color: 0xf7eedd, roughness: 0.82 });
    const capMat = new THREE.MeshStandardMaterial({ color: 0xe8435b, emissive: 0x520b24, emissiveIntensity: 0.35, roughness: 0.45 });
    this.toadCapMat = capMat;
    const gillMat = new THREE.MeshStandardMaterial({ color: 0xffd6b0, emissive: 0xffa86a, emissiveIntensity: 0.45, roughness: 0.7 });
    const spotMat = new THREE.MeshStandardMaterial({ color: 0xfff8e6, emissive: 0xffefb8, emissiveIntensity: 0.85, roughness: 0.4 });
    const ringCapMat = new THREE.MeshStandardMaterial({ color: 0xb47dff, emissive: 0x6236cc, emissiveIntensity: 0.65, roughness: 0.4 });

    // Three scenic launch pads in open meadow clearings: near spawn path, by the windmill, and before the stone bridge!
    const spots = REMIX.toadstools.spots;
    for (const [x, z] of spots) {
      const root = new THREE.Group();
      const y = heightAt(x, z);
      root.position.set(x, y, z);

      // Plump curved stem
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.62, 1.05, 10), stemMat);
      stem.position.y = 0.5;
      stem.castShadow = stem.receiveShadow = true;
      root.add(stem);

      // Oversized bouncy cartoon spotted cap
      const cap = new THREE.Group();
      cap.position.y = 1.0;
      const dome = new THREE.Mesh(new THREE.SphereGeometry(1.52, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), capMat);
      dome.scale.set(1, 0.62, 1);
      dome.castShadow = dome.receiveShadow = true;
      const gills = new THREE.Mesh(new THREE.CylinderGeometry(1.44, 0.45, 0.16, 16), gillMat);
      gills.position.y = 0.04;
      cap.add(dome, gills);

      // Merge all 8 glowing cream toadstool spots into ONE mesh (1 draw call instead of 8!)
      const spotGeos: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + rand() * 0.3;
        const r = i === 0 ? 0.15 : 0.62 + (i % 2) * 0.42;
        const sg = new THREE.SphereGeometry(i === 0 ? 0.24 : 0.16 + (i % 2) * 0.05, 7, 5);
        sg.scale(1, 0.42, 1);
        const h = Math.sqrt(Math.max(0.05, 1 - (r / 1.52) ** 2)) * 1.52 * 0.62;
        sg.translate(Math.cos(a) * r, h + 0.02, Math.sin(a) * r);
        spotGeos.push(sg);
      }
      const mergedSpots = mergeGeometries(spotGeos);
      for (const sg of spotGeos) sg.dispose();
      const spotsMesh = new THREE.Mesh(mergedSpots, spotMat);
      cap.add(spotsMesh);
      for (const child of [dome, gills, spotsMesh]) {
        child.updateMatrix();
        child.matrixAutoUpdate = false;
      }
      root.add(cap);

      // Merge the 6 tiny fairy-ring mushroom stems & caps into 2 draw calls total!
      const miniStems: THREE.BufferGeometry[] = [];
      const miniCaps: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + rand() * 0.4;
        const r = 2.15 + rand() * 0.55;
        const mx = Math.cos(a) * r, mz = Math.sin(a) * r;
        const my = heightAt(x + mx, z + mz) - y;
        const ms = new THREE.CylinderGeometry(0.06, 0.09, 0.24, 6);
        ms.translate(mx, my + 0.12, mz);
        miniStems.push(ms);
        const mc = new THREE.SphereGeometry(0.2, 7, 5, 0, Math.PI * 2, 0, Math.PI * 0.55);
        mc.scale(1, 0.65, 1);
        mc.translate(mx, my + 0.22, mz);
        miniCaps.push(mc);
      }
      const miniStemsMesh = new THREE.Mesh(mergeGeometries(miniStems), stemMat);
      const miniCapsMesh = new THREE.Mesh(mergeGeometries(miniCaps), ringCapMat);
      root.add(miniStemsMesh, miniCapsMesh);
      for (const g of miniStems) g.dispose();
      for (const g of miniCaps) g.dispose();

      root.updateMatrix();
      root.updateMatrixWorld(true);
      root.matrixAutoUpdate = false;
      for (const s of [stem, miniStemsMesh, miniCapsMesh]) {
        s.matrixAutoUpdate = false;
        s.matrixWorldAutoUpdate = false;
      }
      this.group.add(root);
      this.toadstools.push({ root, cap, pos: new THREE.Vector3(x, y, z), bounceAnim: 0, cooldown: 0 });
    }
  }

  // ---- Planet 2 (Crimson Ares / Mars): 12 Bouncy Martian Jelly-Slimes! -----

  private spawnMarsSlimes(rand: () => number): void {
    const coralMat = new THREE.MeshStandardMaterial({ color: 0xff6b38, emissive: 0xd83214, emissiveIntensity: 0.72, roughness: 0.2, transparent: true, opacity: 0.88 });
    const amberMat = new THREE.MeshStandardMaterial({ color: 0xffb636, emissive: 0xe66e14, emissiveIntensity: 0.78, roughness: 0.2, transparent: true, opacity: 0.88 });
    const eyeWhite = new THREE.MeshBasicMaterial({ color: 0xfff8e8 });
    const pupilMat = new THREE.MeshBasicMaterial({ color: 0x160a10 });
    const spots = REMIX.slimes.spots;
    const domeGeo = new THREE.SphereGeometry(0.58, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.68);
    domeGeo.scale(1.12, 0.92, 1.12);
    const eyeGeo = new THREE.SphereGeometry(0.11, 8, 6);
    const pupilGeo = new THREE.SphereGeometry(0.06, 6, 6);

    spots.forEach(([x, z], idx) => {
      const root = new THREE.Group();
      const body = new THREE.Mesh(domeGeo, idx % 3 === 0 ? amberMat : coralMat);
      body.position.y = 0.08;
      body.castShadow = true;
      for (const s of [-1, 1]) {
        const ew = new THREE.Mesh(eyeGeo, eyeWhite);
        ew.position.set(s * 0.2, 0.34, 0.48);
        const ep = new THREE.Mesh(pupilGeo, pupilMat);
        ep.position.set(0, 0, 0.075);
        ew.add(ep);
        body.add(ew);
      }
      root.add(body);
      const y = heightAt(x, z);
      const pos = new THREE.Vector3(x, y, z);
      root.position.copy(pos);
      const sc = 0.85 + rand() * 0.55;
      root.scale.setScalar(sc);
      this.marsGroup.add(root);
      this.slimes.push({
        root, body, pos, vel: new THREE.Vector3(), home: pos.clone(),
        rotY: rand() * Math.PI * 2, hopPhase: rand() * Math.PI * 2, flying: false, scale: sc,
      });
    });
  }

  // ---- Planet 3 (Aetheria Prime): Cosmic Jellyfish + Glowing Moon-Bunnies! -

  private spawnAetherLife(rand: () => number): void {
    const cyanBell = new THREE.MeshStandardMaterial({ color: 0x58f8ff, emissive: 0x22c8ff, emissiveIntensity: 1.4, roughness: 0.15, transparent: true, opacity: 0.82 });
    const magBell = new THREE.MeshStandardMaterial({ color: 0xff78ff, emissive: 0xd82eff, emissiveIntensity: 1.4, roughness: 0.15, transparent: true, opacity: 0.82 });
    const tentMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 2.8, 3.6), transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false });
    const bellGeo = new THREE.SphereGeometry(0.75, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58);
    const tentGeo = new THREE.CylinderGeometry(0.035, 0.012, 1.5, 5);
    tentGeo.translate(0, -0.75, 0);

    const jellySpots = REMIX.jellyfish.spots;
    jellySpots.forEach(([x, z], idx) => {
      const root = new THREE.Group();
      const bell = new THREE.Mesh(bellGeo, idx % 2 === 0 ? cyanBell : magBell);
      root.add(bell);
      const tentacles: THREE.Mesh[] = [];
      for (let t = 0; t < 4; t++) {
        const a = (t / 4) * Math.PI * 2;
        const tm = new THREE.Mesh(tentGeo, tentMat);
        tm.position.set(Math.cos(a) * 0.34, 0.05, Math.sin(a) * 0.34);
        root.add(tm);
        tentacles.push(tm);
      }
      const baseAlt = 2.6 + rand() * 3.8;
      const pos = new THREE.Vector3(x, heightAt(x, z) + baseAlt, z);
      root.position.copy(pos);
      root.scale.setScalar(0.85 + rand() * 0.5);
      this.aetherGroup.add(root);
      this.jellies.push({ root, bell, tentacles, pos, vel: new THREE.Vector3(), home: pos.clone(), phase: rand() * Math.PI * 2, baseAlt });
    });

    // 8 Glowing Moon-Bunnies bounding in dreamy low-gravity arcs!
    const bunnyMat = new THREE.MeshStandardMaterial({ color: 0xe8d8ff, emissive: 0x8d6bff, emissiveIntensity: 0.95, roughness: 0.4 });
    const earTipMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 3.2, 3.8) });
    const bunnySpots = REMIX.bunnies.spots;
    const bBodyGeo = new THREE.SphereGeometry(0.28, 10, 8);
    const bEarGeo = new THREE.CapsuleGeometry(0.055, 0.32, 4, 6);
    bEarGeo.translate(0, 0.22, 0);
    for (const [x, z] of bunnySpots) {
      const root = new THREE.Group();
      const b = new THREE.Mesh(bBodyGeo, bunnyMat);
      b.scale.set(0.95, 0.9, 1.25);
      b.position.y = 0.28;
      const ears = new THREE.Group();
      ears.position.set(0, 0.46, 0.14);
      for (const s of [-1, 1]) {
        const ear = new THREE.Mesh(bEarGeo, earTipMat);
        ear.position.x = s * 0.1;
        ear.rotation.z = -s * 0.22;
        ears.add(ear);
      }
      root.add(b, ears);
      const pos = new THREE.Vector3(x, heightAt(x, z), z);
      root.position.copy(pos);
      this.aetherGroup.add(root);
      this.bunnies.push({ root, ears, pos, vel: new THREE.Vector3(), home: pos.clone(), rotY: rand() * Math.PI * 2, hopPhase: rand() * Math.PI * 2 });
    }
  }

  // ---- Volatile Arcane Mana Crystals (chain-reaction novas!) ---------------

  private spawnCrystals(rand: () => number): void {
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x5c606b, roughness: 0.9, flatShading: true });
    const gemMat = new THREE.MeshStandardMaterial({
      color: 0xf4a8ff,
      emissive: 0xc238ff,
      emissiveIntensity: 1.25,
      roughness: 0.16,
      metalness: 0.25,
      flatShading: true,
    });
    const haloMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.4, 1.1, 4.2),
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    // Placed near landmarks & crate clusters for explosive chain reactions!
    const spots: [number, number][] = [
      [18, -3], [13, 3], [-5, -5], [-19, 3], [5, -18],
    ];
    for (const [x, z] of spots) {
      const root = new THREE.Group();
      const y = heightAt(x, z);
      root.position.set(x, y, z);

      const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.62, 0.68, 6), stoneMat);
      pedestal.position.y = 0.34;
      pedestal.castShadow = pedestal.receiveShadow = true;
      root.add(pedestal);

      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 0), gemMat);
      gem.scale.set(0.75, 1.55, 0.75);
      gem.position.y = 1.52;
      gem.castShadow = true;
      root.add(gem);

      const halo = new THREE.Mesh(new THREE.RingGeometry(0.68, 0.82, 24), haloMat);
      halo.position.y = 1.52;
      root.add(halo);

      root.updateMatrix();
      root.updateMatrixWorld(true);
      root.matrixAutoUpdate = false;
      pedestal.matrixAutoUpdate = false;
      pedestal.matrixWorldAutoUpdate = false;
      this.group.add(root);
      this.crystals.push({
        root, gem, halo,
        pos: new THREE.Vector3(x, y, z),
        alive: true,
        respawnAt: 0,
        phase: rand() * Math.PI * 2,
      });
    }
  }

  // ---- Chickens ------------------------------------------------------------

  private spawnChickens(rand: () => number): void {
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xfff8eb, roughness: 0.9 });
    const rustMat = new THREE.MeshStandardMaterial({ color: 0xc97b42, roughness: 0.9 });
    const redMat = new THREE.MeshStandardMaterial({ color: 0xe63232, roughness: 0.65 });
    const beakMat = new THREE.MeshStandardMaterial({ color: 0xffaa24, roughness: 0.6 });

    const spots = REMIX.chickens.spots;
    spots.forEach(([x, z], idx) => {
      const root = new THREE.Group();
      const bodyMat = idx % 3 === 0 ? rustMat : whiteMat;
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), bodyMat);
      body.scale.set(0.85, 0.85, 1.2);
      body.position.y = 0.32;
      body.castShadow = true;
      root.add(body);

      const tail = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.25, 6), bodyMat);
      tail.position.set(0, 0.44, -0.26);
      tail.rotation.x = -0.65;
      root.add(tail);

      const head = new THREE.Group();
      head.position.set(0, 0.52, 0.22);
      const skull = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 8), bodyMat);
      const comb = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.11, 0.14), redMat);
      comb.position.set(0, 0.12, 0);
      const beak = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.12, 5), beakMat);
      beak.rotation.x = Math.PI / 2;
      beak.position.set(0, -0.01, 0.14);
      const wattle = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 6), redMat);
      wattle.position.set(0, -0.09, 0.1);
      head.add(skull, comb, beak, wattle);
      root.add(head);

      const wingGeo = new THREE.BoxGeometry(0.05, 0.16, 0.26);
      const leftWing = new THREE.Mesh(wingGeo, bodyMat);
      leftWing.position.set(-0.22, 0.34, 0);
      const rightWing = new THREE.Mesh(wingGeo, bodyMat);
      rightWing.position.set(0.22, 0.34, 0);
      root.add(leftWing, rightWing);

      const y = heightAt(x, z);
      const pos = new THREE.Vector3(x, y, z);
      root.position.copy(pos);
      const rotY = rand() * Math.PI * 2;
      root.rotation.y = rotY;
      this.meadowGroup.add(root);

      this.chickens.push({
        root, leftWing, rightWing, head,
        pos, vel: new THREE.Vector3(), rotY,
        home: pos.clone(), target: pos.clone(),
        state: 'peck', timer: 1 + rand() * 3,
        flapPhase: rand() * Math.PI * 2,
        cluckCooldown: 2 + rand() * 6,
      });
    });
  }

  /** Everybody back home. `atOnce` when nobody can see it, behind the flash of a new world. */
  reset(atOnce = false): void {
    for (const id of this.timers) clearTimeout(id);
    this.timers.clear();
    this.meadowCats.reset(atOnce);
    this.giant.reset(atOnce);
    for (const c of this.chickens) {
      c.pos.copy(c.home);
      c.vel.set(0, 0, 0);
      c.state = 'peck';
      c.root.position.copy(c.pos);
    }
    let crystalsRestored = false;
    for (const cr of this.crystals) {
      if (!cr.alive) crystalsRestored = true;
      cr.alive = true;
      cr.respawnAt = 0;
      cr.gem.visible = true;
      cr.halo.visible = true;
      cr.gem.scale.set(0.75, 1.55, 0.75);
    }
    if (crystalsRestored) this.onCrystalsChanged?.(this.crystalAliveStates());
    for (const m of this.toadstools) {
      m.bounceAnim = 0;
      m.cooldown = 0;
      m.cap.scale.set(1, 1, 1);
    }
  }

  /** React hilariously to ANY cast spell! */
  onSpell(spell: SpellKind, origin: THREE.Vector3, target: THREE.Vector3, radius: number, playerPos: THREE.Vector3): void {
    const centre = spell === 'push' ? origin.clone().lerp(target, 0.35) : target;
    const hitR = spell === 'zenith' ? 28 : spell === 'meteor' ? 18 : spell === 'cleave' ? 14 : Math.max(8, radius);

    if (this.planet === 'meadow') this.meadowCats.onSpell(spell, centre, hitR, playerPos, (p) => distPointToSegment(p, origin, target));

    // ---- Volatile Arcane Mana Crystal chain-detonations! ----
    for (const cr of this.crystals) {
      if (!cr.alive) continue;
      const cp = cr.pos.clone().add(new THREE.Vector3(0, 1.3, 0));
      const dc = Math.min(cp.distanceTo(centre), distPointToSegment(cp, origin, target));
      if (dc < (spell === 'zenith' ? 24 : spell === 'meteor' ? 14 : 6.2)) {
        this.detonateCrystal(cr, playerPos, false);
      }
    }

    // ---- Giant Fairy Toadstool neon spore burst when blasted! ----
    for (const m of this.toadstools) {
      const dm = Math.min(m.pos.distanceTo(centre), distPointToSegment(m.pos, origin, target));
      if (dm < Math.min(12, hitR * 0.85)) {
        m.bounceAnim = 1;
        this.spawnSpores(m.pos.clone().add(new THREE.Vector3(0, 1.4, 0)), 34);
      }
    }

    // ---- Chicken feather panics (Earth Meadow) ----
    if (this.planet === 'meadow') for (const c of this.chickens) {
      const d = Math.min(c.pos.distanceTo(centre), distPointToSegment(c.pos, origin, target));
      if (d > hitR * 1.1) continue;
      const out = c.pos.clone().sub(centre).setY(0);
      if (out.lengthSq() < 0.01) out.set(Math.random() - 0.5, 0, Math.random() - 0.5);
      out.normalize();
      c.vel.set(out.x * (5 + Math.random() * 5), 6.5 + Math.random() * 4.5, out.z * (5 + Math.random() * 5));
      c.state = 'flutter';
      c.timer = 2.6;
      if (c.cluckCooldown <= 0) {
        this.sfx.chickenCluck(true, c.pos);
        c.cluckCooldown = 0.8;
      }
      // Burst of floating white feathers!
      for (let i = 0; i < 14; i++) {
        this.fx.smoke.spawn({
          pos: c.pos.clone().add(new THREE.Vector3(0, 0.5, 0)),
          vel: randomInSphere(new THREE.Vector3(), 3.8).add(new THREE.Vector3(0, 3, 0)),
          life: 1.8 + Math.random() * 0.8,
          size: 0.22, sizeEnd: 0.14, colour: new THREE.Color(1, 0.98, 0.94), alpha: 0.95, gravity: 0.7, drag: 2.2,
        });
      }
    }

    // ---- Martian Jelly-Slime reactions (Crimson Ares) ----
    if (this.planet === 'mars') {
      let slimed = false;
      for (const sl of this.slimes) {
        const d = Math.min(sl.pos.distanceTo(centre), distPointToSegment(sl.pos, origin, target));
        if (d > hitR) continue;
        const out = sl.pos.clone().sub(centre).setY(0);
        if (out.lengthSq() < 0.01) out.set(Math.random() - 0.5, 0, Math.random() - 0.5);
        out.normalize();
        const fall = 1 - Math.min(1, d / hitR);
        sl.vel.set(out.x * (8 + 14 * fall), 11 + 10 * fall, out.z * (8 + 14 * fall));
        sl.flying = true;
        if (!slimed) {
          slimed = true;
          this.sfx.slimeBloop(sl.pos);
          if (spell === 'cleave') this.onEvent?.({ banner: 'SLIME SPLIT! 🟠', colour: '#ff9648' });
        }
        this.fx.sparks(sl.pos.clone().add(new THREE.Vector3(0, 0.5, 0)), new THREE.Color(4.4, 1.8, 0.4), 16, 9, 0.28, 7);
      }
    }

    // ---- Cosmic Jellyfish & Moon-Bunny reactions (Aetheria Prime) ----
    if (this.planet === 'aether') {
      let blooped = false;
      for (const j of this.jellies) {
        const d = Math.min(j.pos.distanceTo(centre), distPointToSegment(j.pos, origin, target));
        if (d > hitR * 1.15) continue;
        const out = j.pos.clone().sub(centre).normalize();
        j.vel.copy(out.multiplyScalar(14)).add(new THREE.Vector3(0, 6, 0));
        if (!blooped) { blooped = true; this.sfx.slimeBloop(j.pos); }
        this.fx.sparks(j.pos, new THREE.Color(0.9, 3.6, 5.4), 22, 10, 0.28, 1.5);
        this.fx.sparks(j.pos, new THREE.Color(4.2, 1.1, 4.8), 16, 8, 0.24, 1.2);
      }
      for (const b of this.bunnies) {
        const d = Math.min(b.pos.distanceTo(centre), distPointToSegment(b.pos, origin, target));
        if (d > hitR) continue;
        const out = b.pos.clone().sub(centre).setY(0).normalize();
        b.vel.set(out.x * 11, 13, out.z * 11);
        this.fx.sparks(b.pos.clone().add(new THREE.Vector3(0, 0.4, 0)), new THREE.Color(1.4, 3.4, 5.2), 14, 7, 0.22, 3);
      }
    }

    // ---- The giant cat ----
    const g = this.giant, dg = Math.min(g.pos.distanceTo(centre), distPointToSegment(g.pos.clone().add(new THREE.Vector3(0, 2, 0)), origin, target));
    g.onSpell(dg, spell === 'zenith' ? 22 : spell === 'meteor' ? 12 : 6.2, spell === 'zenith' ? 5 : spell === 'meteor' ? 2 : 1, centre, playerPos);
  }

  private detonateCrystal(cr: ArcaneCrystal, playerPos: THREE.Vector3, chained: boolean): void {
    if (!cr.alive) return;
    cr.alive = false;
    cr.respawnAt = this.time + REMIX.crystals.respawnSeconds;
    cr.gem.visible = false;
    cr.halo.visible = false;
    this.onCrystalsChanged?.(this.crystalAliveStates());
    const at = cr.pos.clone().add(new THREE.Vector3(0, 1.4, 0));
    this.sfx.crystalNova(at);
    this.onCrystalNova?.(at);
    this.onEvent?.({ banner: chained ? 'ARCANE CHAIN!! ⚡' : 'ARCANE NOVA! ✨', colour: '#e296ff' });
    if (this.planet === 'meadow') this.meadowCats.scatter(at, 11, 19, 17, true);
    if (this.giant.pos.distanceTo(at) < 11.5) this.giant.hurt(2, at);
    // Chain-detonate any other crystal within 12m after a juicy staggered 140ms beat!
    for (const other of this.crystals) {
      if (other !== cr && other.alive && other.pos.distanceTo(cr.pos) < 12.5) {
        const id = setTimeout(() => {
          this.timers.delete(id);
          if (this.disposed) return;
          this.detonateCrystal(other, playerPos, true);
        }, 140);
        this.timers.add(id);
      }
    }
  }

  /** Cancels any pending crystal chain-detonation timers on teardown. Idempotent. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const id of this.timers) clearTimeout(id);
    this.timers.clear();
  }

  private spawnSpores(at: THREE.Vector3, count: number): void {
    const cols = [
      new THREE.Color(4.5, 1.3, 3.2),
      new THREE.Color(1.2, 4.4, 3.0),
      new THREE.Color(4.6, 3.6, 0.8),
      new THREE.Color(2.2, 1.6, 5.0),
    ];
    for (let i = 0; i < count; i++) {
      this.fx.glow.spawn({
        pos: at.clone().add(randomInSphere(new THREE.Vector3(), 0.9)),
        vel: randomInSphere(new THREE.Vector3(), 4.5).add(new THREE.Vector3(0, 3.8 + Math.random() * 4, 0)),
        life: 0.9 + Math.random() * 0.9,
        size: 0.28 + Math.random() * 0.22,
        sizeEnd: 0,
        colour: cols[i % cols.length]!,
        gravity: 1.8,
        drag: 1.5,
      });
    }
  }

  update(dt: number, playerPos: THREE.Vector3, playerSpeed: number, blackHolePos: THREE.Vector3 | null = null): void {
    this.time += dt;
    if (this.planet === 'meadow') {
      this.meadowCats.update(dt, playerPos, playerSpeed, blackHolePos, this.giant);
      this.updateChickens(dt, playerPos);
    } else if (this.planet === 'mars') {
      this.updateMarsSlimes(dt, playerPos, blackHolePos);
    } else {
      this.updateAetherLife(dt, playerPos, blackHolePos);
    }
    this.updateToadstools(dt, playerPos);
    this.updateCrystals(dt);
    this.giant.update(dt, playerPos, (v) => this.onPlayerLaunch?.(v, 1.4), (at) => { if (this.planet === 'meadow') this.meadowCats.scatter(at, 10, 11, 11, false); });
    this.keepOffTheCat(dt, playerPos);

    // Occasional cozy ambient creature call so every planet feels alive!
    this.ambientTimer -= dt;
    if (this.ambientTimer <= 0) {
      this.ambientTimer = 6.5 + Math.random() * 7;
      if (this.planet === 'meadow') {
        if (Math.random() < 0.65) {
          this.meadowCats.chat(playerPos);
        } else {
          const c = this.chickens[Math.floor(Math.random() * this.chickens.length)];
          if (c && c.pos.distanceTo(playerPos) < 24 && c.cluckCooldown <= 0) { this.sfx.chickenCluck(false, c.pos); c.cluckCooldown = 4; }
        }
      } else if (this.planet === 'mars') {
        const sl = this.slimes[Math.floor(Math.random() * this.slimes.length)];
        if (sl && sl.pos.distanceTo(playerPos) < 26) this.sfx.slimeBloop(sl.pos);
      } else {
        const j = this.jellies[Math.floor(Math.random() * this.jellies.length)];
        if (j && j.pos.distanceTo(playerPos) < 30) this.sfx.slimeBloop(j.pos);
      }
    }
  }

  private updateMarsSlimes(dt: number, playerPos: THREE.Vector3, hole: THREE.Vector3 | null): void {
    for (const sl of this.slimes) {
      // Spiral toward an open Black Hole!
      if (hole) {
        const toH = hole.clone().sub(sl.pos);
        const d = toH.length();
        if (d < 22 && d > 1.8) {
          sl.flying = true;
          const dir = toH.divideScalar(d);
          sl.vel.addScaledVector(dir, (1 - d / 22) * 28 * dt);
        }
      }
      if (sl.flying) {
        sl.vel.y -= 13.5 * dt; // Low Martian gravity!
        sl.pos.addScaledVector(sl.vel, dt);
        const g = heightAt(sl.pos.x, sl.pos.z);
        if (sl.pos.y <= g) {
          sl.pos.y = g;
          if (Math.abs(sl.vel.y) > 3.5) {
            sl.vel.y = Math.abs(sl.vel.y) * 0.58; // Super bouncy jelly rebound!
            sl.vel.x *= 0.72; sl.vel.z *= 0.72;
            this.sfx.slimeBloop(sl.pos);
          } else {
            sl.vel.set(0, 0, 0);
            sl.flying = false;
          }
        }
        sl.body.scale.set(0.85, 1.25, 0.85);
        sl.root.position.copy(sl.pos);
        continue;
      }
      const dP = sl.pos.distanceTo(playerPos);
      const flee = dP < 7.5;
      sl.hopPhase += dt * (flee ? 6.2 : 3.4);
      const hop = Math.max(0, Math.sin(sl.hopPhase));
      const squish = Math.cos(sl.hopPhase);
      if (flee) {
        const away = sl.pos.clone().sub(playerPos).setY(0).normalize();
        sl.rotY = lerpAngle(sl.rotY, Math.atan2(away.x, away.z), 6 * dt);
      } else if (Math.sin(sl.hopPhase) < -0.95) {
        const toHome = sl.home.clone().sub(sl.pos).setY(0);
        sl.rotY = toHome.length() > 7 ? Math.atan2(toHome.x, toHome.z) : sl.rotY + (Math.random() - 0.5) * 1.4;
      }
      if (hop > 0.05) {
        const spd = flee ? 4.4 : 1.9;
        sl.pos.x += Math.sin(sl.rotY) * spd * dt;
        sl.pos.z += Math.cos(sl.rotY) * spd * dt;
      }
      sl.pos.y = heightAt(sl.pos.x, sl.pos.z);
      sl.root.position.set(sl.pos.x, sl.pos.y + hop * (flee ? 1.15 : 0.65), sl.pos.z);
      sl.root.rotation.y = sl.rotY;
      // Cartoon squash & stretch jelly bounce!
      sl.body.scale.set(1 - squish * 0.18, 1 + squish * 0.24, 1 - squish * 0.18);
    }
  }

  private updateAetherLife(dt: number, playerPos: THREE.Vector3, hole: THREE.Vector3 | null): void {
    // 10 Giant Hovering Cosmic Jellyfish!
    for (const j of this.jellies) {
      j.phase += dt * 1.65;
      const pulse = Math.sin(j.phase);
      if (hole) {
        const toH = hole.clone().sub(j.pos);
        const d = toH.length();
        if (d < 24 && d > 2.0) j.vel.addScaledVector(toH.divideScalar(d), (1 - d / 24) * 20 * dt);
      }
      // Gently drift back toward home orbit + bob vertically with pulsing bell!
      const tx = j.home.x + Math.cos(this.time * 0.28 + j.phase) * 5.2;
      const tz = j.home.z + Math.sin(this.time * 0.22 + j.phase) * 5.2;
      const ty = heightAt(tx, tz) + j.baseAlt + Math.sin(j.phase) * 0.75;
      j.vel.x += (tx - j.pos.x) * 0.5 * dt;
      j.vel.y += (ty - j.pos.y) * 0.8 * dt;
      j.vel.z += (tz - j.pos.z) * 0.5 * dt;
      j.vel.multiplyScalar(Math.exp(-2.2 * dt));
      j.pos.addScaledVector(j.vel, dt);
      j.root.position.copy(j.pos);
      j.bell.scale.set(1 + pulse * 0.16, 1 - pulse * 0.14, 1 + pulse * 0.16);
      j.tentacles.forEach((tm, idx) => {
        tm.rotation.x = Math.sin(j.phase * 1.5 + idx) * 0.28;
        tm.rotation.z = Math.cos(j.phase * 1.3 + idx) * 0.24;
      });
    }
    // 8 Glowing Moon-Bunnies bounding in low-gravity arcs!
    for (const b of this.bunnies) {
      b.hopPhase += dt * 3.8;
      const dP = b.pos.distanceTo(playerPos);
      if (dP < 6.5) {
        const away = b.pos.clone().sub(playerPos).setY(0).normalize();
        b.rotY = lerpAngle(b.rotY, Math.atan2(away.x, away.z), 7 * dt);
      }
      const hop = Math.max(0, Math.sin(b.hopPhase));
      b.vel.y -= 11.5 * dt; // Dreamy low Aether gravity!
      if (hop > 0.1) {
        b.pos.x += Math.sin(b.rotY) * (dP < 6.5 ? 5.2 : 2.4) * dt;
        b.pos.z += Math.cos(b.rotY) * (dP < 6.5 ? 5.2 : 2.4) * dt;
      }
      b.pos.addScaledVector(b.vel, dt);
      const g = heightAt(b.pos.x, b.pos.z);
      if (b.pos.y < g) { b.pos.y = g; b.vel.multiplyScalar(0.5); b.vel.y = 0; }
      b.root.position.set(b.pos.x, Math.max(b.pos.y, g + hop * 1.35), b.pos.z);
      b.root.rotation.y = b.rotY;
      b.ears.rotation.x = -0.25 + hop * 0.4;
    }
  }

  private updateToadstools(dt: number, playerPos: THREE.Vector3): void {
    for (const m of this.toadstools) {
      m.cooldown = Math.max(0, m.cooldown - dt);
      if (m.bounceAnim > 0) {
        m.bounceAnim = Math.max(0, m.bounceAnim - dt * 2.4);
        const w = Math.sin(m.bounceAnim * Math.PI * 3) * m.bounceAnim * 0.28;
        m.cap.scale.set(1 + w, 1 - w * 1.15, 1 + w);
      } else {
        m.cap.scale.set(1, 1, 1);
      }
      // Subtle ambient floating neon fairy spores around each mushroom
      if (Math.random() < dt * 2.2) {
        const a = Math.random() * Math.PI * 2;
        this.fx.glow.spawn({
          pos: m.pos.clone().add(new THREE.Vector3(Math.cos(a) * 1.5, 0.7 + Math.random() * 0.9, Math.sin(a) * 1.5)),
          vel: new THREE.Vector3(0, 0.55 + Math.random() * 0.4, 0),
          life: 1.4, size: 0.14, sizeEnd: 0,
          colour: Math.random() < 0.5 ? new THREE.Color(4.0, 1.5, 3.2) : new THREE.Color(1.4, 4.2, 3.2),
          drag: 0.8,
        });
      }
      // Step or jump onto the giant toadstool cap -> BOING skyward!!
      if (m.cooldown <= 0) {
        const dx = playerPos.x - m.pos.x;
        const dz = playerPos.z - m.pos.z;
        const dy = playerPos.y - (m.pos.y + 1.1);
        if (dx * dx + dz * dz < 1.65 * 1.65 && dy > -0.7 && dy < 2.2) {
          m.cooldown = 0.85;
          m.bounceAnim = 1;
          this.sfx.boing(m.pos);
          this.spawnSpores(m.pos.clone().add(new THREE.Vector3(0, 1.5, 0)), 42);
          this.fx.ring(m.pos.clone().add(new THREE.Vector3(0, 1.2, 0)), new THREE.Vector3(0, 1, 0), new THREE.Color(4.0, 1.4, 3.2), 0.5, 4.5, 0.45, 0.25);
          this.fx.shake(0.28);
          this.onPlayerLaunch?.(new THREE.Vector3(dx * 2.4, REMIX.toadstools.launchSpeed, dz * 2.4), 3.4);
          this.onEvent?.({ banner: REMIX.toadstools.text, colour: '#ff8ec7' });
        }
      }
    }
  }

  private updateCrystals(dt: number): void {
    let respawned = false;
    for (const cr of this.crystals) {
      if (!cr.alive) {
        if (this.time >= cr.respawnAt) {
          cr.alive = true;
          cr.gem.visible = true;
          cr.halo.visible = true;
          cr.gem.scale.set(0.1, 0.1, 0.1);
          this.fx.sparks(cr.pos.clone().add(new THREE.Vector3(0, 1.4, 0)), new THREE.Color(3.2, 1.4, 4.8), 16, 6, 0.22);
          respawned = true;
        }
        continue;
      }
      const hover = 1.52 + Math.sin(this.time * 2.4 + cr.phase) * 0.14;
      cr.gem.position.y = hover;
      cr.gem.rotation.y += dt * 1.4;
      const sx = damp(cr.gem.scale.x, 0.75, 8, dt);
      const sy = damp(cr.gem.scale.y, 1.55, 8, dt);
      cr.gem.scale.set(sx, sy, sx);
      cr.halo.position.y = hover;
      cr.halo.rotation.z -= dt * 2.1;
      cr.halo.rotation.x = Math.PI * 0.36 + Math.sin(this.time * 1.8 + cr.phase) * 0.22;
      if (Math.random() < dt * 3.5) {
        this.fx.glow.spawn({
          pos: cr.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.8, hover, (Math.random() - 0.5) * 0.8)),
          vel: new THREE.Vector3(0, 0.8, 0), life: 0.7, size: 0.15, sizeEnd: 0,
          colour: new THREE.Color(3.4, 1.3, 4.8), drag: 1,
        });
      }
    }
    if (respawned) this.onCrystalsChanged?.(this.crystalAliveStates());
  }

  /** The giant cat is soft, but it is not air: the wizard slides around it. */
  private keepOffTheCat(dt: number, playerPos: THREE.Vector3): void {
    const { pos, radius } = this.giant, dx = playerPos.x - pos.x, dz = playerPos.z - pos.z, d = Math.hypot(dx, dz) || 0.01;
    if (d >= radius || playerPos.y - pos.y > 4) return;
    const push = Math.min(radius - d, dt * 9) / d;
    this.onPlayerPush?.(dx * push, dz * push);
  }

  private updateChickens(dt: number, playerPos: THREE.Vector3): void {
    for (const c of this.chickens) {
      c.cluckCooldown = Math.max(0, c.cluckCooldown - dt);
      const dPlayer = c.pos.distanceTo(playerPos);
      if (dPlayer < 4.5 && c.state !== 'flutter') {
        const away = _v1.subVectors(c.pos, playerPos).setY(0).normalize();
        c.vel.set(away.x * 5.2, 5.2, away.z * 5.2);
        c.state = 'flutter';
        c.timer = 1.8;
        if (c.cluckCooldown <= 0) { this.sfx.chickenCluck(true, c.pos); c.cluckCooldown = 1.4; }
      }

      if (c.state === 'flutter') {
        // Gentle chicken glide-gravity!
        c.vel.y -= 9.5 * dt;
        c.pos.addScaledVector(c.vel, dt);
        c.rotY = Math.atan2(c.vel.x, c.vel.z);
        const g = heightAt(c.pos.x, c.pos.z);
        c.flapPhase += dt * 28;
        c.leftWing.rotation.z = 0.6 + Math.sin(c.flapPhase) * 0.85;
        c.rightWing.rotation.z = -0.6 - Math.sin(c.flapPhase) * 0.85;
        if (c.pos.y <= g) {
          c.pos.y = g;
          c.vel.set(0, 0, 0);
          c.state = 'walk';
          c.timer = 2.0;
          const a = Math.random() * Math.PI * 2;
          c.target.set(c.home.x + Math.cos(a) * 5, 0, c.home.z + Math.sin(a) * 5);
        }
        c.root.position.copy(c.pos);
        c.root.rotation.y = c.rotY;
        continue;
      }

      c.timer -= dt;
      c.leftWing.rotation.z = damp(c.leftWing.rotation.z, 0.1, 10, dt);
      c.rightWing.rotation.z = damp(c.rightWing.rotation.z, -0.1, 10, dt);
      if (c.state === 'walk') {
        const toT = _v1.subVectors(c.target, c.pos).setY(0);
        if (toT.lengthSq() < 0.25 || c.timer <= 0) {
          c.state = 'peck';
          c.timer = 1.5 + Math.random() * 2.5;
        } else {
          c.rotY = lerpAngle(c.rotY, Math.atan2(toT.x, toT.z), 8 * dt);
          c.pos.x += Math.sin(c.rotY) * 1.9 * dt;
          c.pos.z += Math.cos(c.rotY) * 1.9 * dt;
        }
        c.head.rotation.x = Math.sin(this.time * 14 + c.flapPhase) * 0.2;
      } else {
        // Bobbing peck!
        c.head.rotation.x = Math.max(0, Math.sin(this.time * 9 + c.flapPhase)) * 0.78;
        if (c.timer <= 0) {
          c.state = 'walk';
          c.timer = 2 + Math.random() * 3;
          const a = Math.random() * Math.PI * 2, r = 1.5 + Math.random() * 5;
          c.target.set(c.home.x + Math.cos(a) * r, 0, c.home.z + Math.sin(a) * r);
        }
      }
      c.pos.y = heightAt(c.pos.x, c.pos.z);
      c.root.position.copy(c.pos);
      c.root.rotation.y = c.rotY;
    }
  }

}

function distPointToSegment(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): number {
  const ab = b.clone().sub(a);
  const lenSq = ab.lengthSq();
  if (lenSq < 1e-4) return p.distanceTo(a);
  const t = Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / lenSq));
  return p.distanceTo(a.clone().addScaledVector(ab, t));
}
