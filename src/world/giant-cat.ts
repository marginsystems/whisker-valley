import * as THREE from 'three';
import { heightAt } from './terrain.ts';
import type { PlanetId } from './sky.ts';
import { CatPack, POSES, type Cat, type Pose } from './cat.ts';
import { GIANT_CAT } from './cat-model.ts';
import type { Effects } from '../fx/effects.ts';
import { randomInSphere } from '../fx/effects.ts';
import type { Sfx } from '../audio.ts';
import { REMIX } from '../remix.config.ts';
import { lerpAngle } from './meadow-cats.ts';

const UP = new THREE.Vector3(0, 1, 0), RIGHT = new THREE.Vector3(1, 0, 0);
const q = new THREE.Quaternion(), want = new THREE.Quaternion(), v = new THREE.Vector3();
/** Seconds of a swipe: the paw goes up, comes down, and stays there for a moment. */
const LIFT = 0.7, HIT = 0.12, HOLD = 0.3;
const WAKE = 1.25;

/** The same pose with the other paw. */
function mirrored(p: Pose): Pose {
  const out: Pose = { ...p };
  for (const k of ['hipX', 'yaw', 'roll', 'spineYaw', 'chestYaw', 'chestRoll', 'neckYaw', 'headYaw', 'headRoll', 'tailYaw', 'tailWrap'] as const) if (p[k] !== undefined) out[k] = -p[k];
  for (const [a, b] of [['0', '1'], ['2', '3']] as const) {
    out[`x${a}` as 'x0'] = -(p[`x${b}` as 'x0'] ?? 0); out[`x${b}` as 'x0'] = -(p[`x${a}` as 'x0'] ?? 0);
    for (const c of ['y', 'z'] as const) { out[`${c}${a}` as 'y0'] = p[`${c}${b}` as 'y0'] ?? 0; out[`${c}${b}` as 'y0'] = p[`${c}${a}` as 'y0'] ?? 0; }
  }
  return out;
}
const LIFT_POSE = [POSES.liftLeft, mirrored(POSES.liftLeft)], SLAP_POSE = [POSES.slapLeft, mirrored(POSES.slapLeft)];

/**
 * The giant cat. It has slept so long that moss and flowers grow on its back. A spell close by wakes it: it arches its
 * back and hisses, stalks the wizard, and swings a paw that sends everybody flying. Out of health it sways, drops on
 * its side and rolls over, purring. Then it stays there: nobody hurts a cat with its belly up.
 */
export class GiantCat {
  readonly pack: CatPack;
  readonly body: Cat;
  readonly pos: THREE.Vector3;
  private home: THREE.Vector3;
  private vel = new THREE.Vector3();
  private rotY = REMIX.giantCat.facing;
  hp = REMIX.giantCat.health;
  readonly maxHp = REMIX.giantCat.health;
  state: 'sleep' | 'wake' | 'chase' | 'slam' | 'stagger' | 'beaten' | 'home' = 'sleep';
  private timer = 0;
  private pause = 0;
  private slammed = false;
  private paw = 0;
  private steps = 0;
  private slope = 0;
  private lean = 0;
  private flopped = false;
  private time = 0;
  private hearts = 0;

  private fx: Effects;
  private sfx: Sfx;
  private say: (banner: string, colour: string) => void;

  constructor(fx: Effects, sfx: Sfx, say: (banner: string, colour: string) => void) {
    this.fx = fx;
    this.sfx = sfx;
    this.say = say;
    const [x, z] = REMIX.giantCat.spot;
    this.pack = new CatPack(GIANT_CAT, [this.coatOf('meadow')]);
    this.pack.moss(0, REMIX.worlds.meadow.moss);
    this.body = this.pack.cats[0]!;
    this.body.scale = REMIX.giantCat.size;
    this.body.moss = 1;
    this.pos = this.body.pos.set(x, heightAt(x, z), z);
    this.home = this.pos.clone();
    this.tilt(1);
    this.body.go(POSES.sleep);
    this.body.snap();
  }

  private coatOf(p: PlanetId) {
    const { fur, stripe } = REMIX.worlds[p];
    return { fur, stripe, pale: 0xd8d5cc, patch: 0xffffff, stripes: 1, patches: 0, paleness: 0.75, points: 0.15, eyes: 0xffb52e };
  }
  setPlanet(p: PlanetId): void { this.pack.coat(0, this.coatOf(p)); this.pack.moss(0, REMIX.worlds[p].moss); }

  get asleep(): boolean { return this.state === 'sleep' || this.state === 'home'; }
  get awake(): boolean { return !this.asleep && this.state !== 'beaten'; }
  /** How far its body reaches from the middle, for those who walk around it. */
  get radius(): number { return REMIX.giantCat.size * (this.state === 'sleep' || this.state === 'beaten' ? 0.78 : 0.6); }

  private place(up: number): THREE.Vector3 { return this.pos.clone().setY(this.pos.y + up); }

  /** Behind the flash of a new world it simply lies there again. In sight it walks home and lies down. */
  reset(atOnce: boolean): void {
    this.hp = this.maxHp;
    this.pause = 0;
    this.flopped = false;
    if (atOnce || this.state === 'sleep') {
      this.state = 'sleep';
      this.pos.copy(this.home);
      this.rotY = REMIX.giantCat.facing;
      this.vel.set(0, 0, 0);
      this.body.pace = 0;
      this.tilt(1);
      this.body.go(POSES.sleep);
      if (atOnce) this.body.snap();
    } else {
      this.state = 'home';
      this.timer = 0.9;
    }
  }

  /** A spell came down: `d` metres away, close enough to count as a hit or not. */
  onSpell(d: number, reach: number, damage: number, centre: THREE.Vector3, playerPos: THREE.Vector3): void {
    if (this.state === 'beaten') {
      // It does not mind.
      if (d < reach && this.flopped) { for (const k of ['y0', 'y1', 'y2', 'y3'] as const) this.body.kick(k, 0.6 + Math.random()); this.body.kick('roll', -0.8); this.sfx.meow(false, this.pos, 0.5); }
      return;
    }
    if (d < reach) this.hurt(damage, centre);
    else if (this.asleep && d < REMIX.giantCat.wakeDistance) {
      this.state = 'wake';
      this.timer = WAKE;
      this.sfx.giantHiss(this.pos);
      this.fx.shakeAt(this.pos, playerPos, 0.45, 45);
      this.say(REMIX.giantCat.wakeText, '#ffae42');
    }
  }

  hurt(damage: number, from: THREE.Vector3): void {
    if (this.state === 'beaten') return;
    const slept = this.asleep, at = this.place(REMIX.giantCat.size * (this.asleep ? 0.35 : 0.65));
    this.hp -= damage;
    this.body.flash = 1;
    this.fx.sparks(at, new THREE.Color(4.2, 2.6, 0.8), 34, 12, 0.3, 7);
    // Tufts of fur, with a little moss.
    for (let i = 0; i < 22; i++) {
      this.fx.smoke.spawn({
        pos: at.clone().add(randomInSphere(new THREE.Vector3(), 1.5)), vel: randomInSphere(new THREE.Vector3(), 5).add(new THREE.Vector3(0, 3.5, 0)),
        life: 1.4 + Math.random(), size: 0.42, sizeEnd: 0.2, colour: i % 4 ? new THREE.Color(0.52, 0.55, 0.6) : new THREE.Color(0.2, 0.42, 0.14), alpha: 0.9, gravity: 2.2, drag: 1.7,
      });
    }
    if (this.hp <= 0) {
      this.state = 'beaten';
      this.timer = 0;
      this.flopped = false;
      this.paw = Math.random() < 0.5 ? 0 : 1;
      this.sfx.giantYowl(this.pos);
      this.sfx.fanfare();
      this.fx.shake(0.55);
      this.say(REMIX.giantCat.fallText, '#ffb3c1');
      return;
    }
    this.state = 'stagger';
    this.timer = 0.6;
    const knock = v.copy(this.pos).sub(from).setY(0).normalize();
    this.vel.set(knock.x * 8, 3.2, knock.z * 8);
    this.body.kick('tall', -1.8);
    this.sfx.giantHurt(this.pos);
    if (slept) this.say(REMIX.giantCat.wakeText, '#ffae42');
  }

  /** The ground under paws and tail: it lies along the hill, not across it. */
  private tilt(k: number): void {
    const r = REMIX.giantCat.size * 0.5, s = Math.sin(this.rotY) * r, c = Math.cos(this.rotY) * r, { x, z } = this.pos;
    this.slope = Math.atan2(heightAt(x - s, z - c) - heightAt(x + s, z + c), 2 * r);
    this.lean = Math.atan2(heightAt(x + c, z - s) - heightAt(x - c, z + s), 2 * r);
    want.setFromAxisAngle(UP, this.rotY).multiply(q.setFromAxisAngle(RIGHT, this.slope)).multiply(q.setFromAxisAngle(FORWARD, this.lean));
    this.body.quat.slerp(want, k);
  }

  /** `toss`: throws the wizard. `scatter`: throws the small cats. */
  update(dt: number, playerPos: THREE.Vector3, toss: (v: THREE.Vector3) => void, scatter: (at: THREE.Vector3) => void): void {
    const { body, pos } = this, cfg = REMIX.giantCat;
    this.time += dt;
    let speed = 0;
    const to = v.copy(playerPos).sub(pos).setY(0), dist = to.length(), toward = Math.atan2(to.x, to.z);
    body.breathe = 0.006; body.breatheSpeed = 2.4; body.sway = 0.1; body.swaySpeed = 1.4;
    let glow = 0.55;

    if (this.state === 'sleep') {
      // Slow breath, and now and then an ear.
      body.haste = 2.2;
      body.go(POSES.sleep);
      body.breathe = 0.021; body.breatheSpeed = 1.25; body.sway = 0.025; body.swaySpeed = 0.7;
      glow = 0;
    } else if (this.state === 'wake') {
      this.timer -= dt;
      this.rotY = lerpAngle(this.rotY, toward, 2.4 * dt);
      const t = WAKE - this.timer;
      body.haste = t < 0.3 ? 9 : 10;
      if (t < 0.3) { body.go(POSES.sleep); body.tune({ lid: 0.15, neckPitch: 0.1, earOut: -0.3, pupil: 0.9 }); }
      else body.go(POSES.rise);
      body.sway = 0.25; body.swaySpeed = 7;
      if (this.timer <= 0) this.state = 'chase';
    } else if (this.state === 'stagger') {
      this.timer -= dt;
      this.vel.y -= 18 * dt;
      pos.addScaledVector(this.vel, dt);
      const ground = heightAt(pos.x, pos.z);
      if (pos.y < ground) { pos.y += (ground - pos.y) * (1 - Math.exp(-14 * dt)); this.vel.multiplyScalar(Math.exp(-9 * dt)); this.vel.y = 0; }
      body.haste = 14;
      body.go(POSES.flinch);
      if (this.timer <= 0) this.state = 'chase';
    } else if (this.state === 'slam') {
      this.timer += dt;
      if (this.timer < LIFT) {
        body.haste = 9;
        body.go(LIFT_POSE[this.paw]!);
        this.rotY = lerpAngle(this.rotY, toward, 1.6 * dt);
        glow = 1.5 + Math.sin(this.time * 30) * 0.4;
        body.sway = 0.3; body.swaySpeed = 9;
      } else {
        body.haste = 26;
        body.go(SLAP_POSE[this.paw]!);
        if (this.timer > LIFT + HIT && !this.slammed) {
          this.slammed = true;
          const at = pos.clone().add(new THREE.Vector3(Math.sin(this.rotY), 0, Math.cos(this.rotY)).multiplyScalar(cfg.size * 0.62));
          at.y = heightAt(at.x, at.z) + 0.25;
          this.sfx.giantStomp(at);
          this.fx.ring(at, UP, new THREE.Color(4.0, 1.8, 0.4), 0.8, 9.5, 0.55, 0.28);
          this.fx.dust(at, 3.2, 34);
          this.fx.sparks(at.clone().setY(at.y + 0.4), new THREE.Color(4.5, 2.2, 0.5), 32, 12, 0.32, 8);
          this.fx.shakeAt(at, playerPos, 0.8, 34);
          scatter(at);
          if (dist < cfg.slamReach) toss(new THREE.Vector3(to.x / (dist || 1) * 11, 8.2, to.z / (dist || 1) * 11));
        }
        if (this.timer > LIFT + HIT + HOLD) { this.state = 'chase'; this.pause = cfg.slamPause; }
      }
    } else if (this.state === 'beaten') {
      this.timer += dt;
      if (this.timer < 1.1) {
        // Round and round.
        const t = this.timer;
        body.haste = 7;
        body.go(POSES.dizzy);
        body.tune({ headYaw: Math.sin(t * 9) * 0.5, headRoll: Math.cos(t * 9) * 0.35, roll: Math.sin(t * 6) * 0.13, hipX: Math.sin(t * 6) * 0.04 });
        glow = 0.2;
        if (Math.random() < dt * 40) {
          const a = this.time * 7 + Math.random(), h = body.headAt;
          this.fx.glow.spawn({ pos: new THREE.Vector3(h.x + Math.cos(a) * 1.8, h.y + 1.8, h.z + Math.sin(a) * 1.8), vel: new THREE.Vector3(0, 0.3, 0), life: 0.5, size: 0.3, sizeEnd: 0, colour: new THREE.Color(4.5, 3.4, 0.8), drag: 1 });
        }
      } else {
        const t = this.timer - 1.1;
        body.haste = 5.2;
        // On its side first, then over, with a stretch now and again.
        body.go(POSES.belly);
        const lazy = Math.max(0, Math.sin(this.time * 0.7)) ** 6;
        body.tune({ y0: 0.12 - lazy * 0.1, z0: 0.1 + lazy * 0.16, z2: 0.05 - lazy * 0.14, headRoll: -0.8 - lazy * 0.15, roll: 1.95 + Math.sin(this.time * 0.9) * 0.05 });
        body.breathe = 0.022; body.breatheSpeed = 1.6; body.sway = 0.12; body.swaySpeed = 1.1;
        glow = 0;
        if (t > 0.45 && !this.flopped) {
          this.flopped = true;
          body.kick('tall', -1.3);
          this.sfx.giantStomp(pos);
          this.fx.dust(pos, 3.4, 30);
          this.fx.shakeAt(pos, playerPos, 0.6, 40);
        }
        this.hearts -= dt;
        if (this.hearts <= 0 && this.flopped) {
          this.hearts = 0.45 + Math.random() * 0.5;
          this.fx.glow.spawn({
            pos: body.headAt.clone().add(new THREE.Vector3((Math.random() - 0.5) * 2.4, 0.9, (Math.random() - 0.5) * 2.4)), vel: new THREE.Vector3((Math.random() - 0.5) * 0.4, 0.9, (Math.random() - 0.5) * 0.4),
            life: 1.8, size: 0.2, sizeEnd: 0, colour: new THREE.Color(2.6, 0.7, 1.3), drag: 0.4,
          });
        }
      }
    } else if (this.state === 'home') {
      this.timer -= dt;
      const back = Math.hypot(this.home.x - pos.x, this.home.z - pos.z);
      body.haste = 5;
      body.go(POSES.walk);
      body.tune({ lid: 0.25, smile: 0.3 });
      glow = 0;
      if (this.timer <= 0) {
        if (back > 0.35) { this.rotY = lerpAngle(this.rotY, Math.atan2(this.home.x - pos.x, this.home.z - pos.z), 3 * dt); speed = Math.min(4.5, 1 + back * 1.5); }
        else {
          this.rotY = lerpAngle(this.rotY, cfg.facing, 3 * dt);
          if (Math.abs(Math.sin((this.rotY - cfg.facing) / 2)) < 0.06) this.state = 'sleep';
        }
      }
    } else {
      this.pause = Math.max(0, this.pause - dt);
      if (dist > 0.1) this.rotY = lerpAngle(this.rotY, toward, 3.2 * dt);
      if (dist > 5.8) {
        speed = cfg.walkSpeed;
        body.haste = 7;
        body.go(POSES.prowl);
      } else if (this.pause <= 0) {
        this.state = 'slam';
        this.timer = 0;
        this.slammed = false;
        this.paw = 1 - this.paw;
        this.sfx.giantGrowl(pos);
      } else {
        // Low in front, high behind, and the back end wriggles.
        body.haste = 8;
        body.go(POSES.crouch);
        const near = Math.min(1, Math.max(0, 1.6 - this.pause));
        body.tune({ hipX: Math.sin(this.time * 11) * 0.028 * near, roll: Math.sin(this.time * 11) * 0.07 * near });
      }
      body.sway = 0.28; body.swaySpeed = 5.5;
    }

    if (speed > 0) { pos.x += Math.sin(this.rotY) * speed * dt; pos.z += Math.cos(this.rotY) * speed * dt; }
    if (this.state !== 'stagger') pos.y += (heightAt(pos.x, pos.z) - pos.y) * (1 - Math.exp(-14 * dt));
    this.tilt(1 - Math.exp(-7 * dt));
    body.pace += (speed / body.scale - body.pace) * (1 - Math.exp(-7 * dt));
    if (speed === 0 && body.pace < 0.03) body.pace = 0;
    // Each front paw that lands is felt.
    const steps = Math.floor(body.stride * 2 + 0.5);
    if (steps !== this.steps) {
      this.steps = steps;
      if (body.pace > 0.4) {
        this.fx.dust(pos.clone(), 1.4, 8);
        this.fx.shakeAt(pos, playerPos, 0.2, 36);
        this.sfx.giantStep(pos);
      }
    }
    body.glow += (glow - body.glow) * (1 - Math.exp(-8 * dt));
    // The purr carries through the grass, asleep and beaten.
    this.sfx.purr(this.state === 'sleep' ? 0.75 : this.state === 'beaten' && this.flopped ? 1 : 0, pos);
    body.animate(dt);
  }
}
const FORWARD = new THREE.Vector3(0, 0, 1);
