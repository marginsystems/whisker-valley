import * as THREE from 'three';
import { heightAt, STREAM_HALF_WIDTH, streamInfo } from './terrain.ts';
import { Cat, CatPack, POSES, type Pose } from './cat.ts';
import { SMALL_CAT } from './cat-model.ts';
import type { Coat } from './cat-material.ts';
import type { Effects } from '../fx/effects.ts';
import { randomInSphere } from '../fx/effects.ts';
import type { Sfx } from '../audio.ts';
import type { SpellKind } from '../hand/gestures.ts';
import { REMIX } from '../remix.config.ts';

type IdlePose = 'stand' | 'sit' | 'groom' | 'loaf' | 'stretch';

export interface MeadowCat {
  body: Cat;
  golden: boolean;
  /** The color of the fur that flies when it is shorn. */
  tuft: THREE.Color;
  /** On the ground, or in the air: the same vector the body stands at. */
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rotY: number;
  /** Turning in the air: an axis, as long as the radians a second. */
  spin: THREE.Vector3;
  home: THREE.Vector3;
  target: THREE.Vector3;
  state: 'idle' | 'wander' | 'flee' | 'flying' | 'land';
  idle: IdlePose;
  timer: number;
  shearedUntil: number;
  electroUntil: number;
  meowCooldown: number;
  /** Seconds the mouth stays open. */
  talking: number;
  /** Which way round an obstacle, and for how long. */
  detour: number;
  detourFor: number;
  slope: number;
  mood: Pose;
}

const UP = new THREE.Vector3(0, 1, 0), RIGHT = new THREE.Vector3(1, 0, 0);
const q = new THREE.Quaternion(), upright = new THREE.Quaternion(), v = new THREE.Vector3(), axis = new THREE.Vector3();
const EASE = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);

export function lerpAngle(cur: number, target: number, k: number): number {
  return cur + Math.atan2(Math.sin(target - cur), Math.cos(target - cur)) * Math.min(1, k);
}

/**
 * The cats of the first world. Left alone they sit, wash, doze and stroll around their own spot. They run from the
 * wizard and from each other's fright; a spell sends them flying, and they land on their feet. Cleave gives one a lion
 * cut, lightning makes the fur stand on end.
 */
export class MeadowCats {
  readonly list: MeadowCat[] = [];
  readonly pack: CatPack;
  private time = 0;
  private frame = 0;

  private fx: Effects;
  private sfx: Sfx;
  private say: (banner: string, colour: string) => void;

  constructor(fx: Effects, sfx: Sfx, say: (banner: string, colour: string) => void, rand: () => number) {
    this.fx = fx;
    this.sfx = sfx;
    this.say = say;
    const { spots, coats, goldenOne, goldenColor } = REMIX.cats;
    const gold: Coat = { fur: goldenColor, stripe: 0xb8690c, pale: 0xffe9a8, patch: 0xffffff, eyes: 0x4fd6c0, stripes: 0.8, patches: 0, paleness: 0.7, points: 0, shine: 0.14 };
    let next = 0;
    const worn = spots.map((_, i): Coat => (i === goldenOne ? gold : coats[next++ % coats.length]!));
    this.pack = new CatPack(SMALL_CAT, worn);
    spots.forEach(([x, z], i) => {
      const body = this.pack.cats[i]!, pos = body.pos.set(x, heightAt(x, z), z), rotY = rand() * Math.PI * 2;
      body.scale = 0.94 + rand() * 0.16;
      const cat: MeadowCat = {
        body, golden: i === goldenOne, tuft: new THREE.Color(worn[i]!.fur), pos, vel: new THREE.Vector3(), rotY, spin: new THREE.Vector3(),
        home: pos.clone(), target: pos.clone(), state: rand() < 0.6 ? 'idle' : 'wander', idle: rand() < 0.5 ? 'sit' : 'loaf', timer: 1 + rand() * 6,
        shearedUntil: 0, electroUntil: 0, meowCooldown: 2 + rand() * 8, talking: 0, detour: 0, detourFor: 0, slope: 0, mood: {},
      };
      body.quat.setFromAxisAngle(UP, rotY);
      body.go(POSES[cat.idle]);
      body.snap();
      this.list.push(cat);
    });
  }

  private meow(c: MeadowCat, panicked: boolean, rest: number): void {
    if (c.meowCooldown > 0) return;
    this.sfx.meow(panicked, c.pos, 0.88 + c.body.seed * 0.28);
    c.talking = panicked ? 0.5 : 0.6;
    c.meowCooldown = rest;
  }

  /** One of them, near the listener, has something to say. */
  chat(playerPos: THREE.Vector3): void {
    const c = this.list[Math.floor(Math.random() * this.list.length)];
    if (c && c.pos.distanceTo(playerPos) < 28) this.meow(c, false, 4);
  }

  /** Up in the air and tumbling. */
  launch(c: MeadowCat, vx: number, vy: number, vz: number): void {
    c.vel.set(vx, vy, vz);
    c.spin.set((Math.random() - 0.5) * 16, (Math.random() - 0.5) * 9, (Math.random() - 0.5) * 16);
    c.state = 'flying';
    c.timer = 3.5;
  }

  /** The ones around a blast, outwards. */
  scatter(at: THREE.Vector3, reach: number, out: number, up: number, falloff: boolean): void {
    for (const c of this.list) {
      const d = c.pos.distanceTo(at);
      if (d >= reach) continue;
      v.copy(c.pos).sub(at).setY(0).normalize();
      const k = falloff ? 1 - d / reach : 1;
      this.launch(c, v.x * out * (0.45 + 0.55 * k), up * (0.55 + 0.45 * k), v.z * out * (0.45 + 0.55 * k));
      this.meow(c, true, 1);
    }
  }

  onSpell(spell: SpellKind, centre: THREE.Vector3, hitR: number, playerPos: THREE.Vector3, segment: (p: THREE.Vector3) => number): void {
    let sheared = false;
    for (const c of this.list) {
      const dTarget = c.pos.distanceTo(centre);
      const d = spell === 'cleave' || spell === 'bolt' || spell === 'push' ? Math.min(dTarget, segment(c.pos)) : dTarget;
      if (d > hitR) continue;
      if (spell === 'cleave' && d < 6.5 && this.time > c.shearedUntil) {
        c.shearedUntil = this.time + REMIX.cats.regrowSeconds;
        const away = v.copy(c.pos).sub(playerPos).setY(0).normalize();
        this.launch(c, away.x * 5, 5, away.z * 5);
        c.spin.multiplyScalar(0.25);
        this.sfx.shearPoof(c.pos);
        c.talking = 0.5;
        c.meowCooldown = 0.9;
        const colour = c.golden ? new THREE.Color(4.5, 3.2, 0.5) : c.tuft;
        for (let i = 0; i < 24; i++) {
          this.fx.smoke.spawn({
            pos: c.pos.clone().add(new THREE.Vector3(0, 0.5, 0)).add(randomInSphere(new THREE.Vector3(), 0.45)),
            vel: randomInSphere(new THREE.Vector3(), 3.4).add(new THREE.Vector3(0, 3, 0)),
            life: 1.6 + Math.random() * 0.9, size: 0.38, sizeEnd: 0.16, colour, alpha: 0.9, gravity: 1.5, drag: 1.8,
          });
        }
        if (c.golden) this.fireworks(c.pos);
        else if (!sheared) { sheared = true; this.say(REMIX.cats.shearedText, '#ffb3c1'); }
        continue;
      }
      if (spell === 'bolt' && d < 10) {
        c.electroUntil = this.time + 6;
        this.fx.sparks(c.pos.clone().add(new THREE.Vector3(0, 0.6, 0)), new THREE.Color(1.4, 3.0, 6.2), 26, 9, 0.25, 4);
      }
      const fall = 1 - Math.min(1, d / hitR), out = v.copy(c.pos).sub(centre).setY(0);
      if (out.lengthSq() < 0.01) out.set(Math.random() - 0.5, 0, Math.random() - 0.5);
      out.normalize();
      const power = spell === 'zenith' ? 24 : spell === 'meteor' ? 18 : spell === 'push' ? 16 : 13;
      this.launch(c, out.x * (6 + power * fall), 7 + power * 0.85 * fall, out.z * (6 + power * fall));
      this.meow(c, true, 0.9);
      if (c.golden) this.fireworks(c.pos);
      // Fright spreads.
      for (const other of this.list) {
        if (other === c || other.state === 'flying' || other.pos.distanceTo(c.pos) >= 9.5) continue;
        other.state = 'flee';
        other.timer = 3.2 + Math.random() * 1.5;
        if (Math.random() < 0.45) this.meow(other, false, 1.8);
      }
    }
  }

  private fireworks(at: THREE.Vector3): void {
    this.sfx.fanfare();
    this.say(REMIX.cats.goldenText, '#ffe066');
    const cols = [new THREE.Color(5, 3.8, 0.5), new THREE.Color(4.5, 1.2, 3.5), new THREE.Color(0.8, 3.5, 5.0), new THREE.Color(1.2, 4.5, 1.8)];
    for (let i = 0; i < 65; i++) {
      this.fx.glow.spawn({
        pos: at.clone().add(new THREE.Vector3(0, 1.2, 0)), vel: randomInSphere(new THREE.Vector3(), 9).add(new THREE.Vector3(0, 10, 0)),
        life: 0.9 + Math.random() * 0.7, size: 0.45, sizeEnd: 0, colour: cols[i % cols.length]!, gravity: 7, drag: 1.2,
      });
    }
  }

  /**
   * The valley is put back. Seen by the player, the cats walk home and their fur grows in; behind the flash of a new
   * world they are simply there.
   */
  reset(atOnce: boolean): void {
    for (const c of this.list) {
      c.shearedUntil = c.electroUntil = 0;
      if (atOnce) {
        c.pos.copy(c.home);
        c.vel.set(0, 0, 0);
        c.state = 'idle';
        c.timer = 1 + Math.random() * 4;
        c.body.quat.setFromAxisAngle(UP, c.rotY);
        c.body.pace = 0;
        c.body.go(POSES[c.idle]);
        c.body.snap();
      } else if (c.state !== 'flying') {
        c.target.copy(c.home);
        c.state = 'wander';
        c.timer = 20;
      }
    }
  }

  private settle(c: MeadowCat): void {
    c.state = 'idle';
    const r = Math.random();
    c.idle = r < 0.34 ? 'sit' : r < 0.56 ? 'groom' : r < 0.8 ? 'loaf' : r < 0.9 ? 'stretch' : 'stand';
    c.timer = c.idle === 'stretch' ? 1.6 : 3.5 + Math.random() * 6;
  }

  update(dt: number, playerPos: THREE.Vector3, playerSpeed: number, hole: THREE.Vector3 | null, giant: { pos: THREE.Vector3; radius: number }): void {
    this.time += dt;
    this.frame++;
    const { cats } = REMIX;
    for (let i = 0; i < this.list.length; i++) {
      const c = this.list[i]!, { body, pos } = c;
      c.meowCooldown = Math.max(0, c.meowCooldown - dt);
      c.talking = Math.max(0, c.talking - dt);
      const shorn = this.time < c.shearedUntil, electric = this.time < c.electroUntil;
      if (hole) {
        const to = v.copy(hole).sub(pos), d = to.length();
        if (d < 22 && d > 1.8) {
          if (c.state !== 'flying') c.spin.set(4, 6, -4);
          c.state = 'flying';
          to.divideScalar(d);
          const pull = (1 - d / 22) * 32 * dt;
          c.vel.addScaledVector(to, pull).addScaledVector(axis.set(-to.z, 0.35, to.x).normalize(), pull * 0.65);
          this.meow(c, true, 1.6);
        }
      }
      if (electric && Math.random() < dt * 10) {
        this.fx.glow.spawn({
          pos: pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.8, 0.6, (Math.random() - 0.5) * 0.8)), vel: randomInSphere(new THREE.Vector3(), 1.8),
          life: 0.22, size: 0.16, sizeEnd: 0, colour: new THREE.Color(1.2, 2.8, 5.5), drag: 3,
        });
      }
      if (c.golden && !shorn && Math.random() < dt * 5) {
        this.fx.glow.spawn({
          pos: pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.7, 0.7, (Math.random() - 0.5) * 0.7)), vel: new THREE.Vector3(0, 0.9, 0),
          life: 0.7, size: 0.14, sizeEnd: 0, colour: new THREE.Color(4.5, 3.2, 0.5), drag: 1,
        });
      }
      // What lies on top of any pose.
      const mood = c.mood;
      mood.shorn = shorn ? 1 : 0;
      mood.jaw = c.talking > 0.08 ? 0.75 : 0;
      mood.headYaw = 0;
      body.sway = 0.12;
      body.gazeX = body.gazeY = 0;

      if (c.state === 'flying') {
        c.vel.y -= 20 * dt;
        pos.addScaledVector(c.vel, dt);
        const ground = heightAt(pos.x, pos.z), above = pos.y - ground;
        // It tumbles on the way up. On the way down it finds its feet, as cats do.
        const right = c.vel.y < 1 ? THREE.MathUtils.clamp(1.1 - above / 5, 0.15, 1) : 0;
        const turn = c.spin.length() * (1 - right) * dt;
        if (turn > 1e-5) body.quat.premultiply(q.setFromAxisAngle(axis.copy(c.spin).normalize(), turn));
        if (right > 0) {
          if (c.vel.x * c.vel.x + c.vel.z * c.vel.z > 1) c.rotY = lerpAngle(c.rotY, Math.atan2(c.vel.x, c.vel.z), 6 * dt);
          body.quat.slerp(upright.setFromAxisAngle(UP, c.rotY), EASE(10 * right, dt));
        }
        body.haste = 12;
        body.pace = 0;
        mood.fluff = electric ? 2.3 : 1.5;
        mood.jaw = c.talking > 0 ? 0.9 : 0.25;
        body.go(right > 0.75 ? POSES.land : POSES.tumble, mood);
        if (right > 0.75) body.tune({ hipY: 0.03, air: 0 });
        if (pos.y <= ground) {
          pos.y += (ground - pos.y) * EASE(30, dt);
          const fell = -c.vel.y;
          c.state = 'land';
          c.timer = 0.32;
          body.kick('hipY', -Math.min(3.2, fell * 0.22));
          body.kick('tall', -Math.min(2.4, fell * 0.16));
          if (streamInfo(pos.x, pos.z).d < STREAM_HALF_WIDTH + 0.6) {
            this.sfx.splash(0.85, pos);
            for (let k = 0; k < 14; k++) {
              this.fx.smoke.spawn({
                pos: pos.clone().add(new THREE.Vector3(0, 0.3, 0)), vel: randomInSphere(new THREE.Vector3(), 2.6).add(new THREE.Vector3(0, 5.5, 0)),
                life: 0.7, size: 0.32, sizeEnd: 0.75, colour: new THREE.Color(0.85, 0.96, 1), alpha: 0.75, gravity: 14, drag: 1,
              });
            }
          } else if (fell > 4) this.fx.dust(pos, 0.9, 6);
        }
        body.animate(dt);
        continue;
      }

      const dPlayer = pos.distanceTo(playerPos);
      let speed = 0, want = c.rotY, turn = 4;
      if (c.state === 'land') {
        // The last of the speed slides out under the paws.
        c.timer -= dt;
        c.vel.multiplyScalar(Math.exp(-7 * dt));
        pos.x += c.vel.x * dt; pos.z += c.vel.z * dt;
        body.haste = 16;
        body.go(POSES.land, mood);
        body.tune({ fluff: electric ? 2.3 : 1.35 });
        if (c.timer <= 0) { c.state = 'flee'; c.timer = 3.2; }
      } else {
        const scare = playerSpeed > 5.5 ? cats.scareDistanceRunning : cats.scareDistance;
        if (dPlayer < scare && c.state !== 'flee') {
          c.state = 'flee';
          c.timer = 2.8 + Math.random() * 1.5;
          this.meow(c, false, 2.5);
        }
        c.timer -= dt;
        if (c.state === 'flee') {
          want = Math.atan2(pos.x - playerPos.x, pos.z - playerPos.z);
          turn = 8;
          speed = shorn ? cats.shornFleeSpeed : cats.fleeSpeed;
          if (c.timer <= 0 && dPlayer > 11) this.settle(c);
          body.haste = 11;
          body.go(POSES.run, mood);
          body.tune({ fluff: electric ? 2.3 : 1.12 });
        } else if (c.state === 'wander') {
          v.copy(c.target).sub(pos).setY(0);
          if (v.length() < 0.7 || c.timer <= 0) this.settle(c);
          else { want = Math.atan2(v.x, v.z); speed = cats.walkSpeed * (v.length() > 12 ? 2.6 : 1); }
          body.haste = 8;
          body.go(speed > 2 ? POSES.run : POSES.walk, mood);
          if (electric) body.tune({ fluff: 2.3 });
        } else {
          if (c.timer <= 0) {
            c.state = 'wander';
            c.timer = 4 + Math.random() * 5;
            const a = Math.random() * Math.PI * 2, r = 2 + Math.random() * 7;
            c.target.set(c.home.x + Math.cos(a) * r, 0, c.home.z + Math.sin(a) * r);
          }
          body.haste = 5.5;
          // Awake, it keeps an eye on the wizard.
          if ((c.idle === 'sit' || c.idle === 'stand') && dPlayer < 18) {
            const to = Math.atan2(playerPos.x - pos.x, playerPos.z - pos.z) - c.rotY, side = Math.atan2(Math.sin(to), Math.cos(to));
            if (Math.abs(side) < 2) { mood.headYaw = THREE.MathUtils.clamp(side * 0.75, -0.9, 0.9); body.gazeX = THREE.MathUtils.clamp(side, -1, 1); body.gazeY = 0.3; }
          }
          body.go(POSES[c.idle], mood);
          if (c.idle === 'groom') {
            // Lick, lick, and over the ear.
            const lick = Math.sin(this.time * 7 + c.body.seed * 20), over = Math.max(0, Math.sin(this.time * 1.1 + c.body.seed * 9));
            body.tune({ headPitch: 0.5 + lick * 0.1 + over * 0.12, y0: 0.4 + over * 0.14, z0: 0.24 - over * 0.03, x0: -0.05 + over * 0.06, headRoll: 0.2 + over * 0.2 });
          }
          if (electric) body.tune({ fluff: 2.3 });
          body.sway = c.idle === 'sit' ? 0.09 : 0.13;
        }
      }

      // Nobody stands inside anybody else.
      for (let j = i + 1; j < this.list.length; j++) {
        const o = this.list[j]!, dx = pos.x - o.pos.x, dz = pos.z - o.pos.z, d2 = dx * dx + dz * dz;
        if (d2 > 0.64 || o.state === 'flying') continue;
        const d = Math.sqrt(d2) || 0.01, push = (0.8 - d) * Math.min(1, dt * 4) * 0.5 / d;
        pos.x += dx * push; pos.z += dz * push; o.pos.x -= dx * push; o.pos.z -= dz * push;
      }
      const gx = pos.x - giant.pos.x, gz = pos.z - giant.pos.z, gd = Math.hypot(gx, gz);
      if (gd < giant.radius) {
        const k = (giant.radius - gd) * Math.min(1, dt * 5) / (gd || 0.01);
        pos.x += gx * k; pos.z += gz * k;
        if (speed > 0 && c.detourFor <= 0) { c.detour = Math.atan2(gx, gz) + 0.9 * Math.sign(Math.sin(want - Math.atan2(gx, gz)) || 1); c.detourFor = 0.7; }
      }

      if (c.detourFor > 0) { c.detourFor -= dt; if (speed > 0) want = c.detour; }
      if (speed > 0) {
        c.rotY = lerpAngle(c.rotY, want, turn * dt);
        const nx = pos.x + Math.sin(c.rotY) * speed * dt, nz = pos.z + Math.cos(c.rotY) * speed * dt;
        // Cats and water: along the bank, not through it.
        if (streamInfo(nx, nz).d > STREAM_HALF_WIDTH + 0.8 || streamInfo(pos.x, pos.z).d < STREAM_HALF_WIDTH + 0.6) { pos.x = nx; pos.z = nz; }
        else { c.detour = c.rotY + 1.9; c.detourFor = 0.8; speed *= 0.3; }
      }
      // The ground can open or close under a cat: it follows quickly, but it does not jump.
      const step = heightAt(pos.x, pos.z) - pos.y, stride = (speed + 1) * dt;
      pos.y += Math.abs(step) <= stride ? step : step * EASE(12, dt);
      if ((this.frame + i) % 5 === 0) {
        const sx = Math.sin(c.rotY) * 0.35, sz = Math.cos(c.rotY) * 0.35;
        c.slope = Math.atan2(heightAt(pos.x - sx, pos.z - sz) - heightAt(pos.x + sx, pos.z + sz), 0.7);
      }
      upright.setFromAxisAngle(UP, c.rotY).multiply(q.setFromAxisAngle(RIGHT, c.slope * 0.8));
      body.quat.slerp(upright, EASE(c.state === 'land' ? 18 : 12, dt));
      body.pace += (speed / body.scale - body.pace) * EASE(9, dt);
      if (speed === 0 && body.pace < 0.05) body.pace = 0;
      body.animate(dt);
    }
  }
}
