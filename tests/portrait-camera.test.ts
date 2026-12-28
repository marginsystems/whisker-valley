import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { Player, fitPortraitFov } from '../src/player.ts';
import type { Physics } from '../src/physics.ts';

function makeMockPhysics(hitDistance: number | null = null): {
  physics: Physics;
  rays: Array<{ origin: { x: number; y: number; z: number }; dir: { x: number; y: number; z: number } }>;
} {
  const rays: Array<{ origin: { x: number; y: number; z: number }; dir: { x: number; y: number; z: number } }> = [];
  const physics = {
    world: {
      castRay(ray: { origin: { x: number; y: number; z: number }; dir: { x: number; y: number; z: number } }) {
        rays.push({
          origin: { x: ray.origin.x, y: ray.origin.y, z: ray.origin.z },
          dir: { x: ray.dir.x, y: ray.dir.y, z: ray.dir.z },
        });
        return hitDistance === null ? null : { timeOfImpact: hitDistance };
      },
    },
  } as unknown as Physics;
  return { physics, rays };
}

test('fitPortraitFov preserves desktop and landscape aspects unchanged', () => {
  for (const baseFov of [60, 68, 70, 74, 88]) {
    for (const aspect of [1, 4 / 3, 16 / 10, 16 / 9, 21 / 9]) {
      assert.equal(fitPortraitFov(baseFov, aspect), baseFov);
    }
  }
});

test('fitPortraitFov smoothly widens portrait vertical FOV and clamps cleanly at 84 degrees', () => {
  const f100 = fitPortraitFov(68, 1.0);
  const f090 = fitPortraitFov(68, 0.9);
  const f075 = fitPortraitFov(68, 0.75);
  const f916 = fitPortraitFov(68, 9 / 16);
  const fPhone = fitPortraitFov(68, 390 / 844);
  const fExtreme = fitPortraitFov(68, 0.2);

  assert.equal(f100, 68);
  assert.ok(f090 > f100 && f090 < f075, `expected monotonic widening: ${f090} vs ${f075}`);
  assert.ok(f075 < f916 && f916 <= 84, `expected 9:16 widened and <= 84: ${f916}`);
  assert.equal(fPhone, 84);
  assert.equal(fExtreme, 84);
  assert.equal(fitPortraitFov(74, 9 / 16), 84);
  assert.equal(fitPortraitFov(86, 9 / 16), 84);
});

test('fitPortraitFov handles invalid, zero, negative, and non-finite inputs safely', () => {
  for (const aspect of [0, -0.5, -1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    assert.equal(fitPortraitFov(68, aspect), 68);
    assert.equal(fitPortraitFov(70, aspect), 70);
  }
  assert.equal(fitPortraitFov(0, 0.5625), 0);
  assert.equal(fitPortraitFov(-10, 0.5625), -10);
  assert.ok(Number.isNaN(fitPortraitFov(Number.NaN, 0.5625)));
  assert.equal(fitPortraitFov(Number.POSITIVE_INFINITY, 0.5625), Number.POSITIVE_INFINITY);
});

test('Player.updateCamera adapts portrait FOV, preserves desktop FOV, and gates updateProjectionMatrix', () => {
  const { physics, rays } = makeMockPhysics();
  const player = new Player(physics);
  const shakeOffset = new THREE.Vector3(0.05, -0.02, 0.01);
  const shakeRot = new THREE.Euler(0.01, -0.02, 0.005);
  const origShakeOffset = shakeOffset.clone();
  const origShakeRot = shakeRot.clone();

  // Desktop 16:9 camera starts at initial 70 deg -> first updateCamera settles to 68 deg (1 projection update).
  const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 1500);
  let projUpdates = 0;
  const origUpdateProj = camera.updateProjectionMatrix.bind(camera);
  camera.updateProjectionMatrix = () => {
    projUpdates++;
    origUpdateProj();
  };

  player.updateCamera(camera, 1 / 60, shakeOffset, shakeRot, 0);
  assert.equal(camera.fov, 68);
  assert.equal(projUpdates, 1);

  // Subsequent steady frames must not call updateProjectionMatrix again.
  for (let i = 0; i < 10; i++) {
    player.updateCamera(camera, 1 / 60, shakeOffset, shakeRot, 0);
  }
  assert.equal(camera.fov, 68);
  assert.equal(projUpdates, 1);

  // Tiny drift within 1e-4 epsilon does not trigger updateProjectionMatrix.
  camera.fov = 68 + 5e-5;
  player.updateCamera(camera, 1 / 60, shakeOffset, shakeRot, 0);
  assert.equal(projUpdates, 1);

  // Drift exceeding 1e-4 triggers updateProjectionMatrix once.
  camera.fov = 68 + 2e-4;
  player.updateCamera(camera, 1 / 60, shakeOffset, shakeRot, 0);
  assert.equal(camera.fov, 68);
  assert.equal(projUpdates, 2);

  // Switching to upright portrait 9:16 widens FOV smoothly and updates projection once.
  camera.aspect = 9 / 16;
  const expected916 = fitPortraitFov(68, 9 / 16);
  player.updateCamera(camera, 1 / 60, shakeOffset, shakeRot, 0);
  assert.equal(camera.fov, expected916);
  assert.ok(camera.fov > 78 && camera.fov <= 84);
  assert.equal(projUpdates, 3);

  // Steady portrait frames skip redundant projection matrix rebuilds.
  player.updateCamera(camera, 1 / 60, shakeOffset, shakeRot, 0);
  player.updateCamera(camera, 1 / 60, shakeOffset, shakeRot, 0);
  assert.equal(projUpdates, 3);

  // Narrower phone aspect clamps resting FOV at 84 and updates projection once.
  camera.aspect = 390 / 844;
  player.updateCamera(camera, 1 / 60, shakeOffset, shakeRot, 0);
  assert.equal(camera.fov, 84);
  assert.equal(projUpdates, 4);

  // Dynamic gameplay FOV effects (fovKick, first-person, sprint) remain visibly active on portrait phones.
  player.updateCamera(camera, 1 / 60, shakeOffset, shakeRot, 0.2);
  assert.ok(Math.abs(camera.fov - (84 + 0.2 * 14)) < 1e-9, `expected portrait fovKick zoom above 84, got ${camera.fov}`);
  assert.equal(projUpdates, 5);

  // Extreme dynamic portrait combos cap cleanly at 98 degrees without distorting the lens.
  player.updateCamera(camera, 1 / 60, shakeOffset, shakeRot, 2.0);
  assert.equal(camera.fov, 98);
  assert.equal(projUpdates, 6);

  // Rotating back to desktop 16:9 restores exact desktop 68 deg FOV.
  camera.aspect = 16 / 9;
  player.updateCamera(camera, 1 / 60, shakeOffset, shakeRot, 0);
  assert.equal(camera.fov, 68);
  assert.equal(projUpdates, 7);

  // fovKick changes FOV and triggers updateProjectionMatrix.
  player.updateCamera(camera, 1 / 60, shakeOffset, shakeRot, 0.2);
  assert.ok(Math.abs(camera.fov - (68 + 0.2 * 14)) < 1e-9);
  assert.equal(projUpdates, 8);

  // External shake vectors are never mutated or aliased, and raycast received valid backward ray.
  assert.deepEqual(shakeOffset.toArray(), origShakeOffset.toArray());
  assert.equal(shakeRot.x, origShakeRot.x);
  assert.equal(shakeRot.y, origShakeRot.y);
  assert.equal(shakeRot.z, origShakeRot.z);
  assert.ok(rays.length > 0);
  assert.ok(Math.abs(Math.hypot(rays[0]!.dir.x, rays[0]!.dir.y, rays[0]!.dir.z) - 1) < 1e-6);
});

test('Player.feetInto writes in-place and hoisted raycast respects wall hits without aliasing', () => {
  const { physics: openPhysics } = makeMockPhysics(null);
  const { physics: wallPhysics } = makeMockPhysics(1.8);
  const openPlayer = new Player(openPhysics);
  const wallPlayer = new Player(wallPhysics);

  const out = new THREE.Vector3();
  const ret = openPlayer.feetInto(out);
  assert.equal(ret, out);
  assert.deepEqual(out.toArray(), openPlayer.feet().toArray());

  const zero = new THREE.Vector3();
  const zeroRot = new THREE.Euler();
  const openCam = new THREE.PerspectiveCamera(70, 9 / 16, 0.05, 1500);
  const wallCam = new THREE.PerspectiveCamera(70, 9 / 16, 0.05, 1500);
  openPlayer.updateCamera(openCam, 1 / 60, zero, zeroRot, 0);
  wallPlayer.updateCamera(wallCam, 1 / 60, zero, zeroRot, 0);

  // Wall hit at 1.8 m pulls camera closer to player than open follow distance (4.3 m).
  assert.ok(
    wallCam.position.distanceTo(wallPlayer.position) < openCam.position.distanceTo(openPlayer.position),
    'expected wall raycast hit to pull third-person camera closer',
  );
});

test('main.ts and portrait touch HUD CSS wire fitPortraitFov, 100dvh, touch-action, and safe areas', () => {
  const mainTs = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');

  assert.match(mainTs, /new THREE\.PerspectiveCamera\(fitPortraitFov\(/);
  assert.match(mainTs, /camera\.fov\s*=\s*fitPortraitFov\(/);
  assert.match(html, /viewport-fit=cover/);
  assert.match(css, /100dvh/);
  assert.match(css, /#hud\.touch[\s\S]*touch-action:\s*none/);
  assert.match(css, /body:has\(#hud\.touch\)\s*#game\s*\{\s*touch-action:\s*none;/);
  assert.match(css, /env\(safe-area-inset-bottom/);
  assert.match(css, /env\(safe-area-inset-top/);
  assert.match(css, /env\(safe-area-inset-right/);
  assert.match(css, /env\(safe-area-inset-left/);
});
