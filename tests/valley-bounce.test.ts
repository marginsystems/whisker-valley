import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  bakeBounceLight,
  buildBlockerGrid,
  isInsideBlocker,
  sampleBounceVolume,
  segmentVisible,
  type BounceVolumeData,
} from '../src/three-kit/bounce-light/index.ts';
import {
  VALLEY_BOUNCE_CONFIG,
  VALLEY_BOUNCE_UNIFORMS,
  createValleyBounceController,
  patchValleyLambertMaterial,
  patchValleyStandardMaterial,
} from '../src/render/valley-bounce.ts';
import {
  VALLEY_BOUNCE_LANDMARKS,
  VALLEY_BOUNCE_SCENE,
  buildValleyBounceScene,
  resolveValleyBounceTheme,
} from '../src/render/valley-bounce-scene.ts';
import { createFieldUniforms, createMeadow } from '../src/world/grass.ts';
import { staticHeightAt, streamInfo } from '../src/world/terrain.ts';
import { restingCutMaterial, shardMaterial } from '../src/slice.ts';

function compileMaterialShader(
  material: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial,
  lib: 'standard' | 'lambert',
): { vertexShader: string; fragmentShader: string; uniforms: Record<string, THREE.IUniform<unknown>> } {
  const base = THREE.ShaderLib[lib];
  const shader = {
    vertexShader: base.vertexShader,
    fragmentShader: base.fragmentShader,
    uniforms: THREE.UniformsUtils.clone(base.uniforms) as Record<string, THREE.IUniform<unknown>>,
  };
  material.onBeforeCompile(
    shader as unknown as THREE.WebGLProgramParametersWithUniforms,
    {} as THREE.WebGLRenderer,
  );
  return shader;
}

function countFragmentSamplers(fragmentShader: string, extraBuiltInSamplers = 0): number {
  const matches = fragmentShader.match(/\buniform\s+(?:lowp\s+|mediump\s+|highp\s+)?(?:sampler2D|sampler3D|samplerCube|sampler2DArray)\b/g);
  return (matches?.length ?? 0) + extraBuiltInSamplers;
}

const meadowScene = buildValleyBounceScene({ theme: 'meadow' });
const twilightScene = buildValleyBounceScene({ theme: 'twilight' });
const meadowVolume: BounceVolumeData = bakeBounceLight(meadowScene);
const twilightVolume: BounceVolumeData = bakeBounceLight(twilightScene);

test('destructible buildings and props are excluded from permanent blockers', () => {
  const grid = buildBlockerGrid(meadowScene.blockers);
  const destructibleCenters: readonly [string, number, number, number][] = [
    ['hamlet cottage', -9, -13, 2.2],
    ['inn cottage', 11, -27, 2.2],
    ['forest stone house', -46, -30, 3.0],
    ['watchtower', -20, -24, 5.0],
    ['windmill', -29, 4, 4.5],
    ['stone bridge', 38, -23, 1.5],
    ['stone monolith', -13, 15, 2.4],
    ['ruins front column', 25 - 6.4 * Math.cos(-0.42), -4 + 6.4 * Math.sin(-0.42), 3.0],
  ];
  for (const [label, x, z, lift] of destructibleCenters) {
    const y = staticHeightAt(x, z) + lift;
    assert.equal(isInsideBlocker(grid, x, y, z), false, `${label} must NOT be baked as an opaque blocker`);
  }
});

test('indestructible Aqueduct, Stargate frame, and Astrolabe pylons occlude cleanly with zero gap', () => {
  const grid = buildBlockerGrid(meadowScene.blockers);

  // Aqueduct pier 0 at (-52, -76) and deck between piers 0 and 1 (-46, -76).
  const aqZ = VALLEY_BOUNCE_LANDMARKS.aqueduct.z;
  const pier0Y = staticHeightAt(-52, aqZ);
  assert.equal(isInsideBlocker(grid, -52, pier0Y + 0.2, aqZ), true, 'Aqueduct plinth should be solid');
  assert.equal(isInsideBlocker(grid, -52, pier0Y + 8.0, aqZ), true, 'Aqueduct pier shaft should be solid');
  assert.equal(
    segmentVisible(grid, -52, pier0Y + 3.0, aqZ - 3.5, -52, pier0Y + 3.0, aqZ + 3.5),
    false,
    'Aqueduct pier must block light across Z with zero bleed',
  );
  const deckTop = Math.max(pier0Y, staticHeightAt(-40, aqZ)) + 16.0;
  assert.equal(
    segmentVisible(grid, -46, deckTop - 2.5, aqZ, -46, deckTop + 3.0, aqZ),
    false,
    'Aqueduct deck must block vertical light cleanly',
  );
  // Open archway beneath deck between piers 0 and 1 remains passable.
  assert.equal(
    segmentVisible(grid, -46, pier0Y + 4.0, aqZ - 4.0, -46, pier0Y + 4.0, aqZ + 4.0),
    true,
    'Aqueduct arch opening must stay passable',
  );

  // Dimensional Stargate plinth, piers, and crown block light while aperture stays open.
  const { x: sx, z: sz, rotY, portalOffsetY } = VALLEY_BOUNCE_LANDMARKS.stargate;
  const ruinsY = staticHeightAt(sx, sz);
  const centerY = ruinsY + portalOffsetY;
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  const leftPierX = sx - 3.25 * cos;
  const leftPierZ = sz + 3.25 * sin;
  const rightPierX = sx + 3.25 * cos;
  const rightPierZ = sz - 3.25 * sin;

  assert.equal(isInsideBlocker(grid, sx, ruinsY + 0.5, sz), true, 'Stargate plinth must be solid');
  assert.equal(isInsideBlocker(grid, leftPierX, centerY, leftPierZ), true, 'Stargate left pier must be solid');
  assert.equal(isInsideBlocker(grid, rightPierX, centerY, rightPierZ), true, 'Stargate right pier must be solid');
  assert.equal(isInsideBlocker(grid, sx, centerY + 3.2, sz), true, 'Stargate crown must be solid');
  assert.equal(isInsideBlocker(grid, sx, centerY, sz), false, 'Stargate portal aperture must stay open');
  assert.equal(
    segmentVisible(
      grid,
      leftPierX - sin * 2.5,
      centerY,
      leftPierZ - cos * 2.5,
      leftPierX + sin * 2.5,
      centerY,
      leftPierZ + cos * 2.5,
    ),
    false,
    'Stargate stone pier must occlude rays passing through it',
  );

  // Astrolabe pylons at (43, -68) and (89, -68).
  for (const [px, pz] of VALLEY_BOUNCE_LANDMARKS.astrolabePylons) {
    assert.equal(isInsideBlocker(grid, px, 14, pz), true, `Astrolabe pylon (${px}, ${pz}) must be solid`);
  }
});

test('baked valley volume stays under 512 KB and delivers accurate directional colored bounce', () => {
  assert.ok(meadowVolume.stats.pageCount > 0, 'meadow volume should pack lit pages');
  assert.ok(twilightVolume.stats.pageCount > 0, 'twilight volume should pack lit pages');
  assert.ok(
    meadowVolume.stats.textureBytes <= VALLEY_BOUNCE_SCENE.maxMemoryBytes,
    `meadow textureBytes (${meadowVolume.stats.textureBytes}) must stay <= 512 KB`,
  );
  assert.ok(
    twilightVolume.stats.textureBytes <= VALLEY_BOUNCE_SCENE.maxMemoryBytes,
    `twilight textureBytes (${twilightVolume.stats.textureBytes}) must stay <= 512 KB`,
  );

  // Every upward radiosity patch lift must be strictly below heights[0] (0.45 m).
  assert.ok(VALLEY_BOUNCE_SCENE.surfaceLift < VALLEY_BOUNCE_SCENE.heights[0]);
  assert.ok(VALLEY_BOUNCE_SCENE.autoFloorLift < VALLEY_BOUNCE_SCENE.heights[0]);

  // 1. Stargate cyan/violet directional bounce in front of the portal.
  const { x: sx, z: sz, rotY } = VALLEY_BOUNCE_LANDMARKS.stargate;
  const fnx = Math.sin(rotY);
  const fnz = Math.cos(rotY);
  const probeX = sx + fnx * 3.8;
  const probeZ = sz + fnz * 3.8;
  const probeY = staticHeightAt(probeX, probeZ) + 2.4;
  const facingPortal = sampleBounceVolume(twilightVolume, probeX, probeY, probeZ, -fnx, 0, -fnz);
  const facingAway = sampleBounceVolume(twilightVolume, probeX, probeY, probeZ, fnx, 0, fnz);
  assert.ok(facingPortal.diffuse[2] > facingPortal.diffuse[0] * 1.4, 'Stargate bounce should be cyan/violet (B >> R)');
  assert.ok(
    facingPortal.diffuse[2] > facingAway.diffuse[2] * 1.5,
    'Surface facing the Stargate must receive stronger directional bounce than one facing away',
  );

  // 2. Gothic streetlamp warm amber bounce in twilight vs meadow.
  const [lx, lz] = VALLEY_BOUNCE_LANDMARKS.streetlamps[1]!; // (-11.5, -8.5)
  const lampProbeX = lx + 2.2;
  const lampProbeZ = lz;
  const lampProbeY = staticHeightAt(lampProbeX, lampProbeZ) + 1.8;
  const lampTwilight = sampleBounceVolume(twilightVolume, lampProbeX, lampProbeY, lampProbeZ, -0.8, 0.6, 0);
  const lampMeadow = sampleBounceVolume(meadowVolume, lampProbeX, lampProbeY, lampProbeZ, -0.8, 0.6, 0);
  assert.ok(lampTwilight.diffuse[0] > lampTwilight.diffuse[2] * 1.8, 'Streetlamp bounce must be warm amber (R >> B)');
  assert.ok(
    lampTwilight.irradiance[0] > lampMeadow.irradiance[0],
    'Streetlamp irradiance should step up strongly in twilight',
  );

  // 3. Sunlit meadow grass upward green bounce in meadow vs dimmed twilight (open meadow away from waystones).
  const mx = -28;
  const mz = 30;
  const my = staticHeightAt(mx, mz) + 1.6;
  const meadowDown = sampleBounceVolume(meadowVolume, mx, my, mz, 0, -1, 0);
  const meadowUp = sampleBounceVolume(meadowVolume, mx, my, mz, 0, 1, 0);
  const twilightDown = sampleBounceVolume(twilightVolume, mx, my, mz, 0, -1, 0);
  assert.ok(
    meadowDown.diffuse[1] > meadowDown.diffuse[0] && meadowDown.diffuse[1] > meadowDown.diffuse[2],
    'Sunlit meadow upward bounce should read fresh green (G > R, G > B)',
  );
  assert.ok(
    meadowDown.diffuse[1] > meadowUp.diffuse[1] * 1.5,
    'Downward-facing surfaces should catch stronger upward meadow bounce than upward-facing surfaces',
  );
  assert.ok(
    twilightDown.diffuse[1] < meadowDown.diffuse[1] * 0.4,
    'Twilight should dim sunlit meadow bounce so lamps and portals lead',
  );

  // 4. Turquoise stream upward bounce under the Stone Arch Bridge at (38, -23).
  const bx = 38;
  const bz = -23;
  const streamY = Math.max(staticHeightAt(bx, bz), streamInfo(bx, bz).level) + 1.1;
  const bridgeUnder = sampleBounceVolume(meadowVolume, bx, streamY, bz, 0, -1, 0);
  assert.ok(
    bridgeUnder.diffuse[1] > bridgeUnder.diffuse[0] * 1.3 && bridgeUnder.diffuse[2] > bridgeUnder.diffuse[0] * 1.3,
    'Stream under the stone bridge should bounce cool turquoise cyan upward',
  );
});

test('Arcane Mana Crystal detonation removes its emitter and respawn restores it', () => {
  const allAliveScene = buildValleyBounceScene({
    theme: 'twilight',
    crystalAlive: [true, true, true, true, true],
  });
  const blastedScene = buildValleyBounceScene({
    theme: 'twilight',
    crystalAlive: [true, true, true, false, true], // crystal 3 at (-19, 3) isolated from Stargate
  });
  assert.equal(blastedScene.lights.length, allAliveScene.lights.length - 1);

  const [cx, cz] = VALLEY_BOUNCE_LANDMARKS.crystals[3]!;
  const cy = staticHeightAt(cx, cz) + 1.5;
  const volAlive = bakeBounceLight(allAliveScene);
  const volDead = bakeBounceLight(blastedScene);
  const sampleAlive = sampleBounceVolume(volAlive, cx + 1.4, cy, cz, -1, 0, 0);
  const sampleDead = sampleBounceVolume(volDead, cx + 1.4, cy, cz, -1, 0, 0);
  assert.ok(
    sampleAlive.irradiance[2] > sampleDead.irradiance[2] * 2.5,
    'Detonating a crystal must eliminate its magenta-violet bounce pool until respawn',
  );
});

test('mood and planet resolution updates emitters for all 5 themes', () => {
  assert.equal(resolveValleyBounceTheme('meadow', 'meadow'), 'meadow');
  assert.equal(resolveValleyBounceTheme('sunset', 'meadow'), 'sunset');
  assert.equal(resolveValleyBounceTheme('twilight', 'meadow'), 'twilight');
  assert.equal(resolveValleyBounceTheme('meadow', 'mars'), 'mars');
  assert.equal(resolveValleyBounceTheme('twilight', 'aether'), 'aether');

  const marsVol = bakeBounceLight(buildValleyBounceScene({ mood: 'meadow', planet: 'mars' }));
  const aetherVol = bakeBounceLight(buildValleyBounceScene({ mood: 'meadow', planet: 'aether' }));
  const mx = 4;
  const mz = 22;
  const my = staticHeightAt(mx, mz) + 1.6;
  const marsSample = sampleBounceVolume(marsVol, mx, my, mz, 0, -1, 0);
  const aetherSample = sampleBounceVolume(aetherVol, mx, my, mz, 0, -1, 0);
  assert.ok(marsSample.diffuse[0] > marsSample.diffuse[2] * 2.0, 'Crimson Ares should bounce warm terracotta red-orange');
  assert.ok(aetherSample.diffuse[2] > aetherSample.diffuse[0] * 1.4, 'Aetheria Prime should bounce cool cyan-indigo');
});

test('MeshStandardMaterial, MeshLambertMaterial, grass ShaderMaterial, and shardMaterial preserve hooks, cache keys, and <= 16 sampler budget', () => {
  // 1. MeshStandardMaterial chaining (trim + cut-glow + restingCut + shardMaterial inheritance).
  let trimHookRan = false;
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 });
  trimMat.onBeforeCompile = (sh) => {
    trimHookRan = true;
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n// trim-hook');
  };
  trimMat.customProgramCacheKey = () => 'trim';
  patchValleyStandardMaterial(trimMat);
  patchValleyStandardMaterial(trimMat); // idempotent
  assert.equal(trimMat.customProgramCacheKey(), 'trim|bounce-light');
  const compiledStd = compileMaterialShader(trimMat, 'standard');
  assert.equal(trimHookRan, true, 'existing Standard onBeforeCompile hook must run');
  assert.ok(compiledStd.vertexShader.includes('vBounceWorld'), 'Standard vertex shader should declare vBounceWorld');
  assert.ok(compiledStd.vertexShader.includes('USE_BATCHING'), 'Standard vertex shader should support USE_BATCHING');
  assert.ok(compiledStd.vertexShader.includes('USE_INSTANCING'), 'Standard vertex shader should support USE_INSTANCING');
  assert.ok(compiledStd.fragmentShader.includes('sampleBounceVolumeGpu('), 'Standard fragment shader should sample bounce volume');
  assert.ok(compiledStd.fragmentShader.includes('// trim-hook'), 'existing trim shader edit must survive bounce patch');
  // Standard material with map + normalMap + envMap + shadowMap = 4 built-in + 4 bounce = 8 <= 16.
  assert.ok(countFragmentSamplers(compiledStd.fragmentShader, 4) <= 16, 'Standard sampler count must stay <= 16');

  const shard = shardMaterial(trimMat);
  assert.equal(shard.customProgramCacheKey(), 'trim|bounce-light', 'shardMaterial must inherit bounce cache key');
  assert.ok(
    restingCutMaterial().customProgramCacheKey().endsWith('|bounce-light'),
    'restingCut must be bounce-patched',
  );

  // 2. MeshLambertMaterial chaining (foliage sway + wildflower sway).
  let foliageHookRan = false;
  const foliageMat = new THREE.MeshLambertMaterial({ color: 0x55aa44, side: THREE.DoubleSide });
  foliageMat.onBeforeCompile = (sh) => {
    foliageHookRan = true;
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <aomap_fragment>',
      '#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= vec3(0.98, 1.04, 1.11);',
    );
  };
  foliageMat.customProgramCacheKey = () => 'foliage0.012-true';
  patchValleyLambertMaterial(foliageMat);
  patchValleyLambertMaterial(foliageMat); // idempotent
  assert.equal(foliageMat.customProgramCacheKey(), 'foliage0.012-true|bounce-light-lambert');
  const compiledLambert = compileMaterialShader(foliageMat, 'lambert');
  assert.equal(foliageHookRan, true, 'existing Lambert foliage onBeforeCompile hook must run');
  assert.ok(compiledLambert.vertexShader.includes('vBounceWorld'), 'Lambert vertex shader should declare vBounceWorld');
  assert.ok(compiledLambert.vertexShader.includes('USE_BATCHING'), 'Lambert vertex shader should support USE_BATCHING');
  assert.ok(compiledLambert.vertexShader.includes('USE_INSTANCING'), 'Lambert vertex shader should support USE_INSTANCING');
  assert.ok(compiledLambert.fragmentShader.includes('sampleBounceVolumeGpu('), 'Lambert fragment shader should sample bounce volume');
  assert.ok(compiledLambert.fragmentShader.includes('material.diffuseColor'), 'Lambert fragment shader should use material.diffuseColor');
  assert.ok(compiledLambert.fragmentShader.includes('vec3(0.98, 1.04, 1.11)'), 'foliage indirect scatter hook must survive bounce patch');
  assert.ok(countFragmentSamplers(compiledLambert.fragmentShader, 3) <= 16, 'Lambert sampler count must stay <= 16');

  // 3. grass.ts ShaderMaterial (near, far, flowers).
  const field = createFieldUniforms();
  const heightTex = new THREE.DataTexture(new Uint16Array(4 * 4 * 2), 4, 4, THREE.RGFormat, THREE.HalfFloatType);
  const meadow = createMeadow(heightTex, field);
  assert.equal(meadow.group.children.length, 3);
  for (const child of meadow.group.children) {
    assert.ok(child instanceof THREE.Mesh);
    const mat = child.material as THREE.ShaderMaterial;
    assert.ok(mat.fragmentShader.includes('sampleValleyBounce('), 'grass/flower shader must call sampleValleyBounce');
    assert.ok(mat.fragmentShader.includes('sampleBounceVolumeGpu('), 'grass/flower shader must include sampleBounceVolumeGpu');
    for (const [name, uniform] of Object.entries(VALLEY_BOUNCE_UNIFORMS)) {
      assert.equal(mat.uniforms[name], uniform, `grass uniform ${name} must share live VALLEY_BOUNCE_UNIFORMS ref`);
    }
    assert.ok(countFragmentSamplers(mat.fragmentShader, 1) <= 16, 'grass fragment sampler count must stay <= 16');
  }
  heightTex.dispose();
});

test('valley bounce controller manages arrival ramp, instant setEnabled toggle, rebake cancellation, and dispose', async () => {
  const controller = createValleyBounceController(meadowScene, { useWorker: false });
  const initialStats = await controller.ready;
  assert.ok(initialStats !== null);
  assert.ok(initialStats.pageCount > 0);
  assert.ok(initialStats.textureBytes <= VALLEY_BOUNCE_SCENE.maxMemoryBytes);

  // Arrival ramp over VALLEY_BOUNCE_CONFIG.arrivalSeconds (0.65 s).
  controller.update(10.0);
  assert.equal(VALLEY_BOUNCE_UNIFORMS.uBounceStrength.value, 0);
  controller.update(10.0 + VALLEY_BOUNCE_CONFIG.arrivalSeconds * 0.5);
  assert.ok(
    VALLEY_BOUNCE_UNIFORMS.uBounceStrength.value > 0.45 && VALLEY_BOUNCE_UNIFORMS.uBounceStrength.value < 0.55,
    'midpoint arrival strength should be ~0.5',
  );
  controller.update(10.0 + VALLEY_BOUNCE_CONFIG.arrivalSeconds + 0.05);
  assert.equal(VALLEY_BOUNCE_UNIFORMS.uBounceStrength.value, 1);

  // Instant setEnabled(false -> true) without resetting arrival.
  controller.setEnabled(false);
  assert.equal(VALLEY_BOUNCE_UNIFORMS.uBounceStrength.value, 0);
  assert.equal(controller.stats()?.enabled, false);
  controller.setEnabled(true);
  assert.equal(VALLEY_BOUNCE_UNIFORMS.uBounceStrength.value, 1, 're-enabling must restore strength immediately without re-ramping');
  assert.equal(controller.stats()?.enabled, true);

  // Overlapping rebakes cancel the stale bake cleanly and preserve arrived strength.
  const stalePromise = controller.rebake(buildValleyBounceScene({ theme: 'sunset' }));
  const finalPromise = controller.rebake(twilightScene);
  const [staleStats, finalStats] = await Promise.all([stalePromise, finalPromise]);
  assert.equal(staleStats, null, 'superseded in-flight bake must resolve to null');
  assert.ok(finalStats !== null, 'latest rebake must install cleanly');
  assert.equal(VALLEY_BOUNCE_UNIFORMS.uBounceStrength.value, 1, 'rebake after arrival must keep arrived strength without flashing to 0');

  // Dispose clears GPU volume and stats.
  controller.dispose();
  assert.equal(VALLEY_BOUNCE_UNIFORMS.uBounceStrength.value, 0);
  assert.equal(controller.stats(), null);
});
