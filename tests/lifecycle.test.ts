import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createGameLifecycle, disposeSceneResources } from '../src/lifecycle.ts';
import { SHADOW_FRUSTUM_SPAN, setupSky, shadowMapConfig } from '../src/world/sky.ts';
import { bloomResolution, createPost, type Post } from '../src/fx/post.ts';
import { Sfx } from '../src/audio.ts';
import { Physics } from '../src/physics.ts';
import { Effects } from '../src/fx/effects.ts';
import { createFieldUniforms } from '../src/world/grass.ts';
import { Spells } from '../src/spells.ts';
import { ValleyCreatures } from '../src/world/creatures.ts';
import { Input } from '../src/input.ts';
import { TouchControls } from '../src/touch.ts';
import { readFileSync } from 'node:fs';

class FakeEventTarget extends EventTarget {
  added: string[] = [];
  removed: string[] = [];
  override addEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    options?: boolean | AddEventListenerOptions,
  ): void {
    this.added.push(type);
    super.addEventListener(type, listener, options);
  }
  override removeEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    options?: boolean | EventListenerOptions,
  ): void {
    this.removed.push(type);
    super.removeEventListener(type, listener, options);
  }
}

class FakeDoc extends FakeEventTarget {
  hidden = false;
}

function makeRafHarness() {
  let nextId = 1;
  const pending = new Map<number, FrameRequestCallback>();
  let requests = 0;
  let cancels = 0;
  return {
    requestAnimationFrame(cb: FrameRequestCallback): number {
      const id = nextId++;
      requests++;
      pending.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id: number): void {
      cancels++;
      pending.delete(id);
    },
    flushOne(nowMs = 16): number {
      const entries = [...pending.entries()];
      pending.clear();
      for (const [, cb] of entries) cb(nowMs);
      return entries.length;
    },
    get pendingCount() { return pending.size; },
    get requests() { return requests; },
    get cancels() { return cancels; },
  };
}

function makeMockRenderer(width: number, height: number, dpr = 1): THREE.WebGLRenderer {
  let curW = width;
  let curH = height;
  let curDpr = dpr;
  return {
    getSize(target: THREE.Vector2) { return target.set(curW, curH); },
    setSize(w: number, h: number) { curW = w; curH = h; },
    getPixelRatio() { return curDpr; },
    setPixelRatio(r: number) { curDpr = r; },
    getClearColor(target: THREE.Color) { return target.setRGB(0, 0, 0); },
    getClearAlpha() { return 1; },
    getRenderTarget() { return null; },
    setRenderTarget() {},
    shadowMap: { enabled: true, autoUpdate: false, needsUpdate: false },
    dispose() {},
  } as unknown as THREE.WebGLRenderer;
}

test('single-RAF pause/resume never stacks duplicate RAF chains across repeated visibility cycles', () => {
  const win = new FakeEventTarget();
  const doc = new FakeDoc();
  const canvas = new FakeEventTarget();
  const raf = makeRafHarness();
  let frames = 0;
  let clockResets = 0;
  let hides = 0;

  const lifecycle = createGameLifecycle({
    onFrame: () => { frames++; },
    onResetClock: () => { clockResets++; },
    onHide: () => { hides++; },
    env: {
      win: win as unknown as Window,
      doc: doc as unknown as Document,
      canvas,
      requestAnimationFrame: raf.requestAnimationFrame,
      cancelAnimationFrame: raf.cancelAnimationFrame,
    },
  });

  // No beforeunload listener should ever be attached (preserves bfcache).
  assert.equal(win.added.includes('beforeunload'), false);
  assert.equal(win.added.includes('pagehide'), true);
  assert.equal(win.added.includes('pageshow'), true);

  lifecycle.start();
  assert.equal(raf.pendingCount, 1);
  assert.notEqual(lifecycle.rafId, null);
  assert.equal(clockResets, 1);

  // Redundant visible events while already running must not stack RAFs or reset the clock.
  doc.dispatchEvent(new Event('visibilitychange'));
  doc.dispatchEvent(new Event('visibilitychange'));
  win.dispatchEvent(new Event('pageshow'));
  assert.equal(raf.pendingCount, 1);
  assert.equal(clockResets, 1);

  // Running one tick executes exactly one frame and schedules exactly one next RAF.
  assert.equal(raf.flushOne(16), 1);
  assert.equal(frames, 1);
  assert.equal(raf.pendingCount, 1);

  // Hide cancels pending RAF and triggers onHide (touch.reset()).
  doc.hidden = true;
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(lifecycle.rafId, null);
  assert.equal(raf.pendingCount, 0);
  assert.equal(hides, 1);

  // Show resets clock and schedules exactly one RAF.
  doc.hidden = false;
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(raf.pendingCount, 1);
  assert.notEqual(lifecycle.rafId, null);
  assert.equal(clockResets, 2);

  // Rapid hide/show/hide/show/show cycling still keeps a single RAF chain.
  for (let i = 0; i < 4; i++) {
    doc.hidden = true;
    doc.dispatchEvent(new Event('visibilitychange'));
    assert.equal(raf.pendingCount, 0);
    doc.hidden = false;
    doc.dispatchEvent(new Event('visibilitychange'));
    doc.dispatchEvent(new Event('visibilitychange'));
    assert.equal(raf.pendingCount, 1);
  }
  assert.equal(raf.flushOne(32), 1);
  assert.equal(frames, 2);
  assert.equal(raf.pendingCount, 1);

  lifecycle.disposeAll();
});

test('hidden start defers RAF until visible or pageshow without duplicates', () => {
  const win = new FakeEventTarget();
  const doc = new FakeDoc();
  doc.hidden = true;
  const raf = makeRafHarness();
  let frames = 0;
  let clockResets = 0;

  const lifecycle = createGameLifecycle({
    onFrame: () => { frames++; },
    onResetClock: () => { clockResets++; },
    env: {
      win: win as unknown as Window,
      doc: doc as unknown as Document,
      requestAnimationFrame: raf.requestAnimationFrame,
      cancelAnimationFrame: raf.cancelAnimationFrame,
    },
  });

  lifecycle.start();
  assert.equal(lifecycle.rafId, null);
  assert.equal(raf.pendingCount, 0);
  assert.equal(clockResets, 0);

  // pageshow while still hidden must stay paused.
  win.dispatchEvent(new Event('pageshow'));
  assert.equal(raf.pendingCount, 0);
  assert.equal(clockResets, 0);

  // Becoming visible resumes with a clock reset and single RAF.
  doc.hidden = false;
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(raf.pendingCount, 1);
  assert.equal(clockResets, 1);

  // Subsequent pageshow does not duplicate RAF.
  win.dispatchEvent(new Event('pageshow'));
  assert.equal(raf.pendingCount, 1);
  assert.equal(clockResets, 1);

  raf.flushOne(48);
  assert.equal(frames, 1);
  assert.equal(raf.pendingCount, 1);

  lifecycle.disposeAll();
});

test('webglcontextlost pauses RAF and webglcontextrestored rebuilds sky env, flags shadows, and resumes only when visible', () => {
  const win = new FakeEventTarget();
  const doc = new FakeDoc();
  const canvas = new FakeEventTarget();
  const raf = makeRafHarness();
  let frames = 0;
  let clockResets = 0;
  let envRebuilds = 0;
  let lostCount = 0;
  let restoredCount = 0;
  const renderer = {
    shadowMap: { needsUpdate: false },
    dispose() {},
  };

  const lifecycle = createGameLifecycle({
    onFrame: () => { frames++; },
    onResetClock: () => { clockResets++; },
    onContextLost: () => { lostCount++; },
    onContextRestored: () => { restoredCount++; },
    targets: {
      renderer,
      sky: {
        rebuildEnvironment() { envRebuilds++; },
        dispose() {},
      },
    },
    env: {
      win: win as unknown as Window,
      doc: doc as unknown as Document,
      canvas,
      requestAnimationFrame: raf.requestAnimationFrame,
      cancelAnimationFrame: raf.cancelAnimationFrame,
    },
  });

  lifecycle.start();
  assert.equal(raf.pendingCount, 1);
  assert.equal(clockResets, 1);

  // webglcontextlost calls preventDefault, marks contextLost, cancels RAF.
  const lostEv = new Event('webglcontextlost', { cancelable: true });
  canvas.dispatchEvent(lostEv);
  assert.equal(lostEv.defaultPrevented, true);
  assert.equal(lifecycle.contextLost, true);
  assert.equal(lifecycle.rafId, null);
  assert.equal(raf.pendingCount, 0);
  assert.equal(lostCount, 1);

  // visibilitychange and pageshow must NOT resume while context is lost.
  doc.dispatchEvent(new Event('visibilitychange'));
  win.dispatchEvent(new Event('pageshow'));
  assert.equal(raf.pendingCount, 0);

  // webglcontextrestored while visible rebuilds PMREM sky, flags shadow update, resets clock, and resumes single RAF.
  canvas.dispatchEvent(new Event('webglcontextrestored'));
  assert.equal(lifecycle.contextLost, false);
  assert.equal(envRebuilds, 1);
  assert.equal(renderer.shadowMap.needsUpdate, true);
  assert.equal(restoredCount, 1);
  assert.equal(clockResets, 2);
  assert.equal(raf.pendingCount, 1);
  raf.flushOne(64);
  assert.equal(frames, 1);

  // Context lost + restored while hidden must NOT resume RAF until page becomes visible again.
  renderer.shadowMap.needsUpdate = false;
  doc.hidden = true;
  doc.dispatchEvent(new Event('visibilitychange'));
  canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
  canvas.dispatchEvent(new Event('webglcontextrestored'));
  assert.equal(lifecycle.contextLost, false);
  assert.equal(envRebuilds, 2);
  assert.equal(renderer.shadowMap.needsUpdate, true);
  assert.equal(raf.pendingCount, 0);

  doc.hidden = false;
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(raf.pendingCount, 1);
  assert.equal(clockResets, 3);

  lifecycle.disposeAll();
});

test('bfcache pagehide(persisted: true) pauses without disposing; non-persisted pagehide runs idempotent disposeAll', async () => {
  const win = new FakeEventTarget();
  const doc = new FakeDoc();
  const canvas = new FakeEventTarget();
  const raf = makeRafHarness();
  const calls: string[] = [];
  let loseContextCalls = 0;
  let timerFired = false;

  const scene = new THREE.Scene();
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const mat = new THREE.MeshBasicMaterial();
  let geoDisposes = 0;
  let matDisposes = 0;
  const origGeoDispose = geo.dispose.bind(geo);
  geo.dispose = () => { geoDisposes++; origGeoDispose(); };
  const origMatDispose = mat.dispose.bind(mat);
  mat.dispose = () => { matDisposes++; origMatDispose(); };
  scene.add(new THREE.Mesh(geo, mat));

  const lifecycle = createGameLifecycle({
    onFrame: () => {},
    onResetClock: () => { calls.push('resetClock'); },
    onHide: () => { calls.push('hide'); },
    targets: {
      scene,
      bounce: { dispose: () => { calls.push('bounce'); } },
      post: { dispose: () => { calls.push('post'); } },
      sky: { rebuildEnvironment: () => {}, dispose: () => { calls.push('sky'); } },
      audio: { dispose: () => { calls.push('audio'); } },
      physics: { dispose: () => { calls.push('physics'); } },
      effects: { dispose: () => { calls.push('effects'); } },
      onCleanup: () => { calls.push('cleanup'); },
      renderer: {
        dispose: () => { calls.push('renderer'); },
        getContext: () => ({
          isContextLost: () => false,
          getExtension: (name: string) => name === 'WEBGL_lose_context'
            ? { loseContext: () => { loseContextCalls++; } }
            : null,
        }),
      },
    },
    env: {
      win: win as unknown as Window,
      doc: doc as unknown as Document,
      canvas,
      requestAnimationFrame: raf.requestAnimationFrame,
      cancelAnimationFrame: raf.cancelAnimationFrame,
    },
  });

  lifecycle.start();
  lifecycle.setTimeout(() => { timerFired = true; }, 10);
  assert.equal(raf.pendingCount, 1);

  // Persisted pagehide (bfcache) pauses RAF + calls onHide without disposing anything.
  const persistedHide = Object.assign(new Event('pagehide'), { persisted: true });
  win.dispatchEvent(persistedHide);
  assert.equal(lifecycle.disposed, false);
  assert.equal(raf.pendingCount, 0);
  assert.deepEqual(calls, ['resetClock', 'hide']);
  assert.equal(geoDisposes, 0);
  assert.equal(loseContextCalls, 0);

  // Returning from bfcache via pageshow resumes cleanly.
  const persistedShow = Object.assign(new Event('pageshow'), { persisted: true });
  win.dispatchEvent(persistedShow);
  assert.equal(raf.pendingCount, 1);
  assert.deepEqual(calls, ['resetClock', 'hide', 'resetClock']);

  // Non-persisted pagehide performs full teardown once.
  const unloadHide = Object.assign(new Event('pagehide'), { persisted: false });
  win.dispatchEvent(unloadHide);
  assert.equal(lifecycle.disposed, true);
  assert.equal(raf.pendingCount, 0);
  assert.deepEqual(calls, [
    'resetClock', 'hide', 'resetClock',
    'cleanup', 'bounce', 'post', 'sky', 'audio', 'physics', 'effects', 'renderer',
  ]);
  assert.equal(geoDisposes, 1);
  assert.equal(matDisposes, 1);
  assert.equal(loseContextCalls, 1);

  // Calling disposeAll again or dispatching late events is a complete no-op.
  lifecycle.disposeAll();
  win.dispatchEvent(unloadHide);
  win.dispatchEvent(persistedShow);
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(geoDisposes, 1);
  assert.equal(matDisposes, 1);
  assert.equal(loseContextCalls, 1);
  assert.equal(raf.pendingCount, 0);

  // Tracked timer scheduled before disposeAll was cancelled and never fires.
  await new Promise((r) => setTimeout(r, 25));
  assert.equal(timerFired, false);
});

test('disposeAll catches errors thrown by WEBGL_lose_context.loseContext', () => {
  const lifecycle = createGameLifecycle({
    onFrame: () => {},
    targets: {
      renderer: {
        dispose() {},
        getContext: () => ({
          getExtension: () => ({
            loseContext() { throw new Error('already lost'); },
          }),
        }),
      },
    },
    env: {
      win: new FakeEventTarget() as unknown as Window,
      doc: new FakeDoc() as unknown as Document,
      requestAnimationFrame: () => 1,
      cancelAnimationFrame: () => {},
    },
  });

  assert.doesNotThrow(() => lifecycle.disposeAll());
  assert.equal(lifecycle.disposed, true);
});

test('main.ts does not attach an unconditional beforeunload listener', () => {
  const mainSrc = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
  assert.equal(mainSrc.includes('beforeunload'), false);
});

test('disposeSceneResources deduplicates shared geometries, materials, textures, uniforms, environment, and special meshes', () => {
  const scene = new THREE.Scene();

  const counts = new Map<string, number>();
  const track = <T extends { dispose(): void }>(label: string, obj: T): T => {
    const orig = obj.dispose.bind(obj);
    obj.dispose = () => {
      counts.set(label, (counts.get(label) ?? 0) + 1);
      orig();
    };
    return obj;
  };

  const sharedGeo = track('sharedGeo', new THREE.BoxGeometry(1, 1, 1));
  const uniqueGeo = track('uniqueGeo', new THREE.SphereGeometry(0.5, 8, 6));
  const extraGeo = track('extraGeo', new THREE.PlaneGeometry(1, 1));

  const sharedTex = track('sharedTex', new THREE.DataTexture(new Uint8Array(4), 1, 1));
  const envTex = track('envTex', new THREE.DataTexture(new Uint8Array(4), 1, 1));
  const bgTex = track('bgTex', new THREE.DataTexture(new Uint8Array(4), 1, 1));
  const uniformTex = track('uniformTex', new THREE.DataTexture(new Uint8Array(4), 1, 1));
  const arrayTex = track('arrayTex', new THREE.DataTexture(new Uint8Array(4), 1, 1));

  const sharedMat = track('sharedMat', new THREE.MeshStandardMaterial({ map: sharedTex, envMap: envTex }));
  const shaderMat = track('shaderMat', new THREE.ShaderMaterial({
    uniforms: {
      uMain: { value: uniformTex },
      uDup: { value: sharedTex },
      uArr: { value: [arrayTex, sharedTex] },
    },
  }));

  // Two meshes sharing the exact same geometry, material, and textures.
  scene.add(new THREE.Mesh(sharedGeo, sharedMat));
  scene.add(new THREE.Mesh(sharedGeo, sharedMat));
  // Multi-material mesh sharing sharedMat plus shaderMat.
  scene.add(new THREE.Mesh(uniqueGeo, [sharedMat, shaderMat]));
  // InstancedMesh sharing sharedGeo + sharedMat.
  const inst = track('instanced', new THREE.InstancedMesh(sharedGeo, sharedMat, 2));
  scene.add(inst);
  // BatchedMesh (its dispose also disposes its own geometry).
  const batched = track('batched', new THREE.BatchedMesh(2, 64, 128, sharedMat));
  const batchedGeo = track('batchedGeo', batched.geometry);
  scene.add(batched);
  // DirectionalLight.
  const light = track('light', new THREE.DirectionalLight(0xffffff, 1));
  scene.add(light);

  scene.environment = envTex;
  scene.background = bgTex;

  // Off-scene cached root sharing sharedGeo/sharedMat plus one unique extraGeo.
  const extraRoot = new THREE.Group();
  extraRoot.add(new THREE.Mesh(sharedGeo, sharedMat));
  extraRoot.add(new THREE.Mesh(extraGeo, sharedMat));

  const summary = disposeSceneResources(scene, [extraRoot]);
  assert.equal(summary.geometries, 4); // sharedGeo, uniqueGeo, extraGeo, batched
  assert.equal(summary.materials, 2);  // sharedMat, shaderMat
  assert.equal(summary.textures, 5);   // sharedTex, envTex, bgTex, uniformTex, arrayTex
  assert.equal(scene.environment, null);
  assert.equal(scene.background, null);

  for (const label of [
    'sharedGeo', 'uniqueGeo', 'extraGeo',
    'sharedTex', 'envTex', 'bgTex', 'uniformTex', 'arrayTex',
    'sharedMat', 'shaderMat', 'instanced', 'batched', 'batchedGeo', 'light',
  ]) {
    assert.equal(counts.get(label), 1, `${label} must be disposed exactly once`);
  }
  // Ensure BatchedMesh doesn't throw if disposeSceneResources is called a second time.
  assert.doesNotThrow(() => disposeSceneResources(scene, [extraRoot]));
  assert.equal(counts.get('batched'), 1);
  assert.equal(batchedGeo, batched.geometry);
});

test('shadowMapConfig and setupSky use 2048 desktop / 1024 mobile shadow maps with matching texel snap and clean dispose/rebuild', (t) => {
  assert.deepEqual(shadowMapConfig(false), { shadowSize: 2048, texel: SHADOW_FRUSTUM_SPAN / 2048 });
  assert.deepEqual(shadowMapConfig(true), { shadowSize: 1024, texel: SHADOW_FRUSTUM_SPAN / 1024 });

  const envTargets: THREE.WebGLRenderTarget[] = [];
  const envTargetDisposes: number[] = [];
  const envDomeGeoDisposes: number[] = [];
  const envDomeMatDisposes: number[] = [];

  t.mock.method(THREE.PMREMGenerator.prototype, 'fromScene', function (envScene: THREE.Scene) {
    const dome = envScene.children[0] as THREE.Mesh;
    const idx = envTargets.length;
    envDomeGeoDisposes.push(0);
    envDomeMatDisposes.push(0);
    const origG = dome.geometry.dispose.bind(dome.geometry);
    dome.geometry.dispose = () => { envDomeGeoDisposes[idx]!++; origG(); };
    const mat = dome.material as THREE.Material;
    const origM = mat.dispose.bind(mat);
    mat.dispose = () => { envDomeMatDisposes[idx]!++; origM(); };

    const rt = new THREE.WebGLRenderTarget(16, 16);
    envTargetDisposes.push(0);
    const origRt = rt.dispose.bind(rt);
    rt.dispose = () => { envTargetDisposes[idx]!++; origRt(); };
    envTargets.push(rt);
    return rt;
  });

  // Desktop sky
  const desktopScene = new THREE.Scene();
  const desktopRenderer = makeMockRenderer(1280, 720, 1);
  const desktopSky = setupSky(desktopScene, desktopRenderer, false);
  assert.equal(desktopSky.sun.shadow.mapSize.x, 2048);
  assert.equal(desktopSky.sun.shadow.mapSize.y, 2048);
  assert.equal(desktopScene.environment, envTargets[0]!.texture);
  assert.equal(envDomeGeoDisposes[0], 1, 'temporary envDome geometry must be disposed');
  assert.equal(envDomeMatDisposes[0], 1, 'temporary envDome material must be disposed');

  const dTexel = 136 / 2048;
  desktopSky.follow(new THREE.Vector3(1.23, 2, -4.56));
  assert.equal(desktopSky.sun.target.position.x, Math.round(1.23 / dTexel) * dTexel);
  assert.equal(desktopSky.sun.target.position.z, Math.round(-4.56 / dTexel) * dTexel);

  // rebuildEnvironment disposes previous PMREM target and replaces scene.environment
  desktopSky.rebuildEnvironment();
  assert.equal(envTargetDisposes[0], 1, 'previous PMREM target must be disposed on rebuild');
  assert.equal(desktopScene.environment, envTargets[1]!.texture);
  assert.equal(envDomeGeoDisposes[1], 1);
  assert.equal(envDomeMatDisposes[1], 1);

  // dispose() disposes sky dome, PMREM target, clears scene.environment, and is idempotent
  const skyMesh = desktopScene.children[0] as THREE.Mesh;
  let skyGeoDisposes = 0;
  let skyMatDisposes = 0;
  const origSkyG = skyMesh.geometry.dispose.bind(skyMesh.geometry);
  skyMesh.geometry.dispose = () => { skyGeoDisposes++; origSkyG(); };
  const skyMat = skyMesh.material as THREE.Material;
  const origSkyM = skyMat.dispose.bind(skyMat);
  skyMat.dispose = () => { skyMatDisposes++; origSkyM(); };

  desktopSky.dispose();
  desktopSky.dispose();
  assert.equal(skyGeoDisposes, 1);
  assert.equal(skyMatDisposes, 1);
  assert.equal(envTargetDisposes[1], 1);
  assert.equal(desktopScene.environment, null);
  assert.equal(desktopScene.children.length, 0);

  // Mobile sky
  const mobileScene = new THREE.Scene();
  const mobileSky = setupSky(mobileScene, desktopRenderer, true);
  assert.equal(mobileSky.sun.shadow.mapSize.x, 1024);
  assert.equal(mobileSky.sun.shadow.mapSize.y, 1024);
  const mTexel = 136 / 1024;
  mobileSky.follow(new THREE.Vector3(1.23, 2, -4.56));
  assert.equal(mobileSky.sun.target.position.x, Math.round(1.23 / mTexel) * mTexel);
  assert.equal(mobileSky.sun.target.position.z, Math.round(-4.56 / mTexel) * mTexel);
  assert.notEqual(desktopSky.sun.target.position.x, mobileSky.sun.target.position.x);
  mobileSky.dispose();
});

test('bloomResolution and createPost halve bloom on mobile with >= 2 floor, preserve desktop & uPixel, and dispose idempotently', (t) => {
  // Pure helper checks
  assert.deepEqual(bloomResolution(800, 600, false).toArray(), [800, 600]);
  assert.deepEqual(bloomResolution(800, 600, true).toArray(), [400, 300]);
  assert.deepEqual(bloomResolution(3, 1, true).toArray(), [2, 2]);
  assert.deepEqual(bloomResolution(0, 0, true).toArray(), [2, 2]);

  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = { innerWidth: 800, innerHeight: 600 };
  t.after(() => { (globalThis as { window?: unknown }).window = prevWindow; });

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, 800 / 600, 0.1, 100);

  // Desktop post
  const desktopRenderer = makeMockRenderer(800, 600, 1.25);
  const desktopPost = createPost(desktopRenderer, scene, camera, false);
  // Effective size = 1000x750; UnrealBloomPass bright RT is half of bloom size = 500x375.
  assert.equal(desktopPost.bloom.renderTargetBright.width, 500);
  assert.equal(desktopPost.bloom.renderTargetBright.height, 375);
  assert.deepEqual((desktopPost.impact.uniforms['uPixel']!.value as THREE.Vector2).toArray(), [1 / 800, 1 / 600]);

  // Mobile post (half bloom resolution right after composer.addPass(bloom)!)
  const mobileRenderer = makeMockRenderer(800, 600, 1.25);
  const mobilePost = createPost(mobileRenderer, scene, camera, true);
  // Bloom size = 500x375 -> bright RT is Math.round(500/2)=250 x Math.round(375/2)=188.
  assert.deepEqual(mobilePost.bloom.resolution.toArray(), [500, 375]);
  assert.equal(mobilePost.bloom.renderTargetBright.width, 250);
  assert.equal(mobilePost.bloom.renderTargetBright.height, 188);
  // FXAA / impact uPixel remains full resolution.
  assert.deepEqual((mobilePost.impact.uniforms['uPixel']!.value as THREE.Vector2).toArray(), [1 / 800, 1 / 600]);

  // Resize keeps mobile bloom halved and desktop bloom full, with full uPixel on both.
  desktopRenderer.setPixelRatio(1);
  mobileRenderer.setPixelRatio(1);
  desktopPost.resize(1200, 900);
  mobilePost.resize(1200, 900);
  assert.equal(desktopPost.bloom.renderTargetBright.width, 600);
  assert.equal(desktopPost.bloom.renderTargetBright.height, 450);
  assert.equal(mobilePost.composer.renderTarget1.width, 1200);
  assert.equal(mobilePost.composer.renderTarget1.height, 900);
  assert.equal(mobilePost.bloom.renderTargetBright.width, 300);
  assert.equal(mobilePost.bloom.renderTargetBright.height, 225);
  assert.deepEqual((mobilePost.impact.uniforms['uPixel']!.value as THREE.Vector2).toArray(), [1 / 1200, 1 / 900]);

  // Dispose checks: composer, bloom, materialHighPassFilter, afterimage, impact, output all disposed once.
  const counts: Record<string, number> = {
    composer: 0,
    bloom: 0,
    highPass: 0,
    afterimage: 0,
    impact: 0,
    output: 0,
  };
  const wrap = (key: string, obj: { dispose(): void }) => {
    const orig = obj.dispose.bind(obj);
    obj.dispose = () => { counts[key]!++; orig(); };
  };
  wrap('composer', mobilePost.composer);
  wrap('bloom', mobilePost.bloom);
  wrap('highPass', mobilePost.bloom.materialHighPassFilter);
  wrap('afterimage', mobilePost.afterimage);
  wrap('impact', mobilePost.impact);
  wrap('output', mobilePost.composer.passes[mobilePost.composer.passes.length - 1]!);

  mobilePost.dispose();
  mobilePost.dispose();
  assert.deepEqual(counts, { composer: 1, bloom: 1, highPass: 1, afterimage: 1, impact: 1, output: 1 });
  desktopPost.dispose();
});

test('Sfx.dispose stops active voices, closes AudioContext, guards late decodes, and is idempotent', async (t) => {
  const decodeGate = Promise.withResolvers<AudioBuffer>();
  let stoppedSources = 0;
  let disconnectedNodes = 0;
  let closeCalls = 0;
  let startedLoopsAfterDispose = 0;
  let disposedFlag = false;

  const makeParam = () => ({
    value: 1,
    cancelScheduledValues() {},
    setValueAtTime() {},
    setTargetAtTime() {},
    exponentialRampToValueAtTime() {},
    linearRampToValueAtTime() {},
  });
  const makeNode = () => ({
    gain: makeParam(),
    threshold: makeParam(),
    knee: makeParam(),
    ratio: makeParam(),
    attack: makeParam(),
    release: makeParam(),
    frequency: makeParam(),
    Q: makeParam(),
    connect(dest: unknown) { return dest; },
    disconnect() { disconnectedNodes++; },
  });

  class FakeAudioContext {
    sampleRate = 44100;
    currentTime = 0;
    state: AudioContextState = 'running';
    destination = makeNode();
    createDynamicsCompressor() { return makeNode(); }
    createGain() { return makeNode(); }
    createBiquadFilter() { return makeNode(); }
    createBuffer(_ch: number, len: number) {
      const data = new Float32Array(len);
      return { length: len, numberOfChannels: 1, sampleRate: 44100, duration: len / 44100, getChannelData: () => data };
    }
    createBufferSource() {
      return {
        buffer: null,
        loop: false,
        loopStart: 0,
        loopEnd: 0,
        playbackRate: makeParam(),
        onended: null as (() => void) | null,
        connect(dest: unknown) { return dest; },
        disconnect() { disconnectedNodes++; },
        start() { if (disposedFlag) startedLoopsAfterDispose++; },
        stop() { stoppedSources++; },
      };
    }
    createOscillator() {
      return {
        type: 'sine',
        frequency: makeParam(),
        connect(dest: unknown) { return dest; },
        disconnect() { disconnectedNodes++; },
        start() {},
        stop() { stoppedSources++; },
      };
    }
    decodeAudioData() { return decodeGate.promise; }
    resume() { return Promise.resolve(); }
    close() {
      closeCalls++;
      this.state = 'closed';
      return Promise.resolve();
    }
  }

  const prevAudioCtx = (globalThis as { AudioContext?: unknown }).AudioContext;
  (globalThis as { AudioContext?: unknown }).AudioContext = FakeAudioContext;
  t.mock.method(globalThis, 'fetch', async () => ({
    ok: true,
    arrayBuffer: async () => new ArrayBuffer(16),
  } as Response));
  t.after(() => { (globalThis as { AudioContext?: unknown }).AudioContext = prevAudioCtx; });

  const sfx = new Sfx();
  sfx.unlock();
  const stopFire = sfx.fireLoop();
  sfx.purr(1);

  disposedFlag = true;
  sfx.dispose();
  sfx.dispose();

  assert.equal(closeCalls, 1);
  assert.ok(stoppedSources >= 5, 'fireLoop + 4 purr sources should all be stopped');
  assert.ok(disconnectedNodes > 0, 'audio nodes should be disconnected');

  // Calling returned stop closure after dispose must not throw.
  assert.doesNotThrow(() => stopFire());

  // Late decode completing after dispose must not populate buffers or start music/ambience loops.
  decodeGate.resolve({
    length: 100,
    numberOfChannels: 1,
    sampleRate: 44100,
    duration: 100 / 44100,
    getChannelData: () => new Float32Array(100),
  } as unknown as AudioBuffer);
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(sfx.samplesReady, false);
  assert.equal(startedLoopsAfterDispose, 0);

  // unlock() after dispose must not recreate AudioContext.
  sfx.unlock();
  assert.equal(closeCalls, 1);
});

test('Physics.dispose clears maps, calls world.free() once, and is idempotent', () => {
  const physics = new Physics();
  let freeCalls = 0;
  physics.world = {
    free() { freeCalls++; },
    removeRigidBody() {},
    step() {},
  } as unknown as Physics['world'];

  const fakeRigidBody = {
    translation: () => ({ x: 0, y: 0, z: 0 }),
    rotation: () => ({ x: 0, y: 0, z: 0, w: 1 }),
    numColliders: () => 1,
    collider: () => ({ handle: 42 }),
  };
  physics.register({
    body: fakeRigidBody as never,
    object: new THREE.Object3D(),
    kind: 'prop',
    ref: null,
  });
  assert.equal(physics.bodies.size, 1);
  assert.notEqual(physics.bodyOfCollider(42), undefined);

  physics.dispose();
  physics.dispose();
  assert.equal(freeCalls, 1);
  assert.equal(physics.bodies.size, 0);
  assert.equal(physics.bodyOfCollider(42), undefined);
  assert.doesNotThrow(() => physics.step(0.016, () => {}));
});

test('Effects.dispose disposes particle buffers, scorch texture, active rings, decals, and flash lights idempotently', (t) => {
  const prevDocument = (globalThis as { document?: unknown }).document;
  (globalThis as { document?: unknown }).document = {
    createElement: () => ({
      width: 128,
      height: 128,
      getContext: () => ({
        createRadialGradient: () => ({ addColorStop() {} }),
        fillStyle: '',
        fillRect() {},
        beginPath() {},
        arc() {},
        fill() {},
      }),
    }),
  };
  t.after(() => { (globalThis as { document?: unknown }).document = prevDocument; });

  const scene = new THREE.Scene();
  const fakePost = {
    afterimage: { enabled: false, uniforms: { damp: { value: 0.14 } } },
    impact: { uniforms: {} },
  } as unknown as Post;
  const field = createFieldUniforms();
  const fx = new Effects(scene, fakePost, field);

  fx.ring(new THREE.Vector3(), new THREE.Vector3(0, 1, 0), 0xffaa00, 1, 4, 1);
  fx.scorch(new THREE.Vector3(0, 0, 0), 2);
  fx.blast(1, 2, 5, 1);

  let glowGeo = 0, smokeGeo = 0, ringGeo = 0, decalGeo = 0, scorchTex = 0;
  const origGlowG = fx.glow.points.geometry.dispose.bind(fx.glow.points.geometry);
  fx.glow.points.geometry.dispose = () => { glowGeo++; origGlowG(); };
  const origSmokeG = fx.smoke.points.geometry.dispose.bind(fx.smoke.points.geometry);
  fx.smoke.points.geometry.dispose = () => { smokeGeo++; origSmokeG(); };

  const meshes = scene.children.filter((c): c is THREE.Mesh => c instanceof THREE.Mesh);
  assert.equal(meshes.length, 2); // ring + scorch decal
  const origRingG = meshes[0]!.geometry.dispose.bind(meshes[0]!.geometry);
  meshes[0]!.geometry.dispose = () => { ringGeo++; origRingG(); };
  const origDecalG = meshes[1]!.geometry.dispose.bind(meshes[1]!.geometry);
  meshes[1]!.geometry.dispose = () => { decalGeo++; origDecalG(); };
  const scorchMap = (meshes[1]!.material as THREE.MeshBasicMaterial).map!;
  const origScorchTex = scorchMap.dispose.bind(scorchMap);
  scorchMap.dispose = () => { scorchTex++; origScorchTex(); };

  fx.dispose();
  fx.dispose();
  assert.equal(glowGeo, 1);
  assert.equal(smokeGeo, 1);
  assert.equal(ringGeo, 1);
  assert.equal(decalGeo, 1);
  assert.equal(scorchTex, 1);
  assert.equal(scene.children.length, 0);
});

test('createPost drops RT1 depthBuffer, disables depth on fullscreen passes, and resets ping-pong buffers before render', (t) => {
  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = { innerWidth: 800, innerHeight: 600 };
  t.after(() => { (globalThis as { window?: unknown }).window = prevWindow; });

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, 800 / 600, 0.1, 100);
  const renderer = makeMockRenderer(800, 600, 1);
  const post = createPost(renderer, scene, camera, false);

  assert.equal(post.composer.renderTarget1.depthBuffer, false);
  assert.equal(post.composer.renderTarget2.depthBuffer, true);
  assert.equal(post.impact.material.depthTest, false);
  assert.equal(post.impact.material.depthWrite, false);
  const outputPass = post.composer.passes[post.composer.passes.length - 1] as { material: THREE.Material };
  assert.equal(outputPass.material.depthTest, false);
  assert.equal(outputPass.material.depthWrite, false);

  // Even if readBuffer/writeBuffer were left swapped from a prior dynamic AfterimagePass frame,
  // composer.render resets Pass 0 to target renderTarget2 (with depth) before running passes.
  post.composer.readBuffer = post.composer.renderTarget1;
  post.composer.writeBuffer = post.composer.renderTarget2;
  let seenReadBuffer: THREE.WebGLRenderTarget | null = null;
  let seenWriteBuffer: THREE.WebGLRenderTarget | null = null;
  post.composer.passes = [{
    enabled: true,
    needsSwap: false,
    renderToScreen: true,
    render(_r: unknown, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget) {
      seenReadBuffer = readBuffer;
      seenWriteBuffer = writeBuffer;
    },
    setSize() {},
    dispose() {},
  } as never];
  post.composer.render(0.016);
  assert.equal(seenReadBuffer, post.composer.renderTarget2);
  assert.equal(seenWriteBuffer, post.composer.renderTarget1);

  post.dispose();
});

test('Effects keeps AfterimagePass disabled on initial exploration frames and enables it on slow-mo', (t) => {
  const prevDocument = (globalThis as { document?: unknown }).document;
  (globalThis as { document?: unknown }).document = {
    createElement: () => ({
      width: 128,
      height: 128,
      getContext: () => ({
        createRadialGradient: () => ({ addColorStop() {} }),
        fillStyle: '',
        fillRect() {},
        beginPath() {},
        arc() {},
        fill() {},
      }),
    }),
  };
  t.after(() => { (globalThis as { document?: unknown }).document = prevDocument; });

  const scene = new THREE.Scene();
  const fakePost = {
    afterimage: { enabled: false, uniforms: { damp: { value: 0.14 } } },
    impact: {
      uniforms: {
        uZoom: { value: 0 },
        uAberration: { value: 0 },
        uFlash: { value: 0 },
        uFlashColour: { value: new THREE.Color() },
        uTimeSlow: { value: 0 },
        uSolarGlow: { value: 0 },
        uWarp: { value: 0 },
        uTime: { value: 0 },
        uWetLens: { value: 0 },
      },
    },
  } as unknown as Post;
  const fx = new Effects(scene, fakePost, createFieldUniforms());
  const cam = new THREE.PerspectiveCamera();

  // Frames 1..3 at 60 Hz with no slow-mo/impact/warp must NOT accidentally trigger AfterimagePass.
  for (let i = 0; i < 3; i++) {
    fx.update(1 / 60, 1 / 60, cam);
    assert.equal(fakePost.afterimage.enabled, false);
  }

  // Triggering slow-mo smoothly activates AfterimagePass.
  fx.setSlowMo(1);
  for (let i = 0; i < 10; i++) fx.update(1 / 60, 1 / 60, cam);
  assert.equal(fakePost.afterimage.enabled, true);

  fx.dispose();
});

test('Sfx suspend/resume handles iOS interrupted state, lifecycle hide/show, and raw MP3 eviction without copying', async (t) => {
  const fetchedBuffers = new Set<ArrayBuffer>();
  const decodedBuffers: ArrayBuffer[] = [];
  let suspendCalls = 0;
  let resumeCalls = 0;

  const makeParam = () => ({
    value: 1,
    cancelScheduledValues() {},
    setValueAtTime() {},
    setTargetAtTime() {},
    exponentialRampToValueAtTime() {},
    linearRampToValueAtTime() {},
  });
  const makeNode = () => ({
    gain: makeParam(),
    threshold: makeParam(),
    knee: makeParam(),
    ratio: makeParam(),
    attack: makeParam(),
    release: makeParam(),
    frequency: makeParam(),
    Q: makeParam(),
    connect(dest: unknown) { return dest; },
    disconnect() {},
  });

  let activeCtx: { state: string } | null = null;
  class FakeIosAudioContext {
    sampleRate = 44100;
    currentTime = 0;
    state: string = 'running';
    destination = makeNode();
    constructor() { activeCtx = this; }
    createDynamicsCompressor() { return makeNode(); }
    createGain() { return makeNode(); }
    createBiquadFilter() { return makeNode(); }
    createBuffer(_ch: number, len: number) {
      const data = new Float32Array(len);
      return { length: len, numberOfChannels: 1, sampleRate: 44100, duration: len / 44100, getChannelData: () => data };
    }
    createBufferSource() {
      return {
        buffer: null,
        loop: false,
        loopStart: 0,
        loopEnd: 0,
        playbackRate: makeParam(),
        onended: null as (() => void) | null,
        connect(dest: unknown) { return dest; },
        disconnect() {},
        start() {},
        stop() {},
      };
    }
    decodeAudioData(buf: ArrayBuffer) {
      decodedBuffers.push(buf);
      return Promise.resolve({
        length: 64,
        numberOfChannels: 1,
        sampleRate: 44100,
        duration: 64 / 44100,
        getChannelData: () => new Float32Array(64),
      } as unknown as AudioBuffer);
    }
    suspend() {
      suspendCalls++;
      this.state = 'suspended';
      return Promise.resolve();
    }
    resume() {
      resumeCalls++;
      this.state = 'running';
      return Promise.resolve();
    }
    close() {
      this.state = 'closed';
      return Promise.resolve();
    }
  }

  const prevAudioCtx = (globalThis as { AudioContext?: unknown }).AudioContext;
  (globalThis as { AudioContext?: unknown }).AudioContext = FakeIosAudioContext;
  t.mock.method(globalThis, 'fetch', async () => {
    const ab = new ArrayBuffer(16);
    fetchedBuffers.add(ab);
    return { ok: true, arrayBuffer: async () => ab } as Response;
  });
  t.after(() => { (globalThis as { AudioContext?: unknown }).AudioContext = prevAudioCtx; });

  const sfx = new Sfx();
  const win = new FakeEventTarget();
  const doc = new FakeDoc();
  const raf = makeRafHarness();
  const lifecycle = createGameLifecycle({
    onFrame: () => {},
    targets: { audio: sfx },
    env: {
      win: win as unknown as Window,
      doc: doc as unknown as Document,
      requestAnimationFrame: raf.requestAnimationFrame,
      cancelAnimationFrame: raf.cancelAnimationFrame,
    },
  });
  lifecycle.start();
  sfx.unlock();
  await new Promise((r) => setTimeout(r, 20));

  // Raw MP3 buffers were passed directly to decodeAudioData (no .slice(0) copy) and evicted from raw map.
  assert.ok(decodedBuffers.length > 0);
  for (const buf of decodedBuffers) {
    assert.equal(fetchedBuffers.has(buf), true, 'decodeAudioData should receive raw ArrayBuffer without slice copy');
  }
  assert.equal((sfx as unknown as { raw: Map<string, unknown> }).raw.size, 0);

  // visibilitychange hide/show suspends and resumes audio.
  const initialResumes = resumeCalls;
  doc.hidden = true;
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(suspendCalls, 1);
  doc.hidden = false;
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(resumeCalls, initialResumes + 1);

  // bfcache pagehide(persisted: true) -> pageshow suspends and resumes audio.
  win.dispatchEvent(Object.assign(new Event('pagehide'), { persisted: true }));
  assert.equal(suspendCalls, 2);
  win.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
  assert.equal(resumeCalls, initialResumes + 2);

  // iOS non-standard 'interrupted' state is recovered by sfx.resume().
  activeCtx!.state = 'interrupted';
  sfx.resume();
  assert.equal(resumeCalls, initialResumes + 3);
  assert.equal(activeCtx!.state, 'running');

  // Redundant resume while already running is a no-op.
  sfx.resume();
  assert.equal(resumeCalls, initialResumes + 3);

  lifecycle.disposeAll();
});

test('Spells.cancelCarves and Spells.dispose cancel delayed Force Push timeouts', async () => {
  const scene = new THREE.Scene();
  const rock = new THREE.Group();
  const kit = new Map<string, THREE.Object3D>([['Rock_B', rock]]);
  let carves = 0;
  let rings = 0;
  let warps = 0;
  const fakeChunk = { alive: true, extent: 10 };
  const fakePhysics = {
    world: {
      castRay: () => ({ timeOfImpact: 4.2, collider: { handle: 7 } }),
    },
    bodyOfCollider: () => ({ kind: 'chunk' }),
  };
  const fakeChunks = {
    chunkOf: () => fakeChunk,
    carve: () => { carves++; },
    near: () => [],
  };
  const fakeProps = { bodiesNear: () => [], isLive: () => false };
  const fakeFx = {
    createSigil: () => ({ mesh: new THREE.Mesh(), mat: new THREE.ShaderMaterial() }),
    shake() {},
    punch() {},
    freeze() {},
    fogBurst() {},
    ring: () => { rings++; },
    sigil() {},
    dust() {},
    glow: { spawn() {} },
  };
  const fakeSfx = { whoosh() {}, boom() {} };

  const spells = new Spells(
    scene,
    fakePhysics as never,
    fakeProps as never,
    fakeChunks as never,
    fakeFx as never,
    fakeSfx as never,
    kit,
    () => ({} as never),
  );
  const installHole = (): void => {
    (spells as unknown as { activeHole: { pos: THREE.Vector3; swallowed: number; triggerWarp(): void; close(): void } | null }).activeHole = {
      pos: new THREE.Vector3(0, 1, -10),
      swallowed: 1,
      triggerWarp: () => { warps++; },
      close: () => {},
    };
  };

  const castReq = {
    spell: 'push' as const,
    origin: new THREE.Vector3(0, 1, 0),
    aim: new THREE.Vector3(0, 0, -1),
    target: new THREE.Vector3(0, 1, -10),
    camRight: new THREE.Vector3(1, 0, 0),
    camUp: new THREE.Vector3(0, 1, 0),
    screenDir: { x: 1, y: 0 },
    power: 0.5,
    eye: new THREE.Vector3(0, 1, 0),
    cut: { plane: new THREE.Plane(), ray: new THREE.Vector3(0, 0, -1), along: new THREE.Vector3(1, 0, 0) },
  };

  // Positive control: without cancellation, Force Push fires its delayed carve, 3 rings, and warp timers.
  installHole();
  spells.cast(castReq);
  await new Promise((r) => setTimeout(r, 280));
  assert.equal(carves, 1);
  assert.equal(rings, 3);
  assert.equal(warps, 1);

  // cancelCarves() cancels only the delayed wall carve timer while non-carve timers still fire.
  carves = 0;
  rings = 0;
  warps = 0;
  installHole();
  spells.cast(castReq);
  spells.cancelCarves();
  await new Promise((r) => setTimeout(r, 280));
  assert.equal(carves, 0);
  assert.equal(rings, 3);
  assert.equal(warps, 1);

  // dispose() cancels all remaining delayed timers (rings, warp, wall-carve) and is idempotent.
  rings = 0;
  warps = 0;
  carves = 0;
  installHole();
  spells.cast(castReq);
  spells.dispose();
  spells.dispose();
  await new Promise((r) => setTimeout(r, 280));
  assert.equal(carves, 0);
  assert.equal(rings, 0);
  assert.equal(warps, 0);
});

test('ValleyCreatures.dispose cancels delayed crystal chain-detonation timers', async () => {
  const fakeFx = { glow: { spawn() {} }, smoke: { spawn() {} }, sparks() {}, ring() {}, shake() {} };
  const fakeSfx = { crystalNova() {}, meow() {}, shearPoof() {}, purr() {} };
  const creatures = new ValleyCreatures(fakeFx as never, fakeSfx as never);
  // Meteor centre ~8 m from crystal [18, -3] (inside the 14 m hit radius) and ~15.8 m from crystal [13, 3],
  // which is only ~7.8 m from the first, so the second is reached solely by the delayed 140 ms chain timer.
  const castMeteor = (c: ValleyCreatures) => c.onSpell('meteor', new THREE.Vector3(23.1, 5, -9.1), new THREE.Vector3(23.1, 1, -9.1), 5, new THREE.Vector3(0, 1, 0));

  // Control: without dispose, the delayed chain timer detonates the second crystal.
  const control = new ValleyCreatures(fakeFx as never, fakeSfx as never);
  let controlNovas = 0;
  control.onCrystalNova = () => { controlNovas++; };
  castMeteor(control);
  assert.equal(controlNovas, 1);
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(controlNovas, 2);
  control.dispose();

  let novas = 0;
  creatures.onCrystalNova = () => { novas++; };
  castMeteor(creatures);
  const novasAtTrigger = novas;
  assert.equal(novasAtTrigger, 1);

  // Immediately dispose so any chained 140 ms setTimeout is cancelled and never fires.
  creatures.dispose();
  creatures.dispose();
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(novas, novasAtTrigger);
});

test('Input and TouchControls tear down listeners and retry timers when AbortSignal aborts', async (t) => {
  const win = new FakeEventTarget();
  const doc = new FakeEventTarget();
  const prevAdd = globalThis.addEventListener;
  const prevRemove = globalThis.removeEventListener;
  const prevDoc = (globalThis as { document?: unknown }).document;
  globalThis.addEventListener = win.addEventListener.bind(win) as typeof globalThis.addEventListener;
  globalThis.removeEventListener = win.removeEventListener.bind(win) as typeof globalThis.removeEventListener;
  (globalThis as { document?: unknown }).document = doc;
  t.after(() => {
    globalThis.addEventListener = prevAdd;
    globalThis.removeEventListener = prevRemove;
    (globalThis as { document?: unknown }).document = prevDoc;
  });

  let lockRequests = 0;
  const canvas = Object.assign(new FakeEventTarget(), {
    requestPointerLock() { lockRequests++; },
    setPointerCapture() {},
    style: {} as Record<string, string>,
  });
  const abort = new AbortController();
  const input = new Input(canvas as unknown as HTMLCanvasElement, abort.signal);
  input.active = true;
  input.lock();
  assert.equal(lockRequests, 1);

  // Trigger a pointerlockerror retry (450 ms timer), then abort before it fires.
  doc.dispatchEvent(new Event('pointerlockerror'));
  abort.abort();

  // After abort, keydown listeners are detached and retry timer never fires.
  win.dispatchEvent(Object.assign(new Event('keydown'), { code: 'KeyW', repeat: false }));
  assert.equal(input.held('KeyW'), false);
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(lockRequests, 1);

  // TouchControls also detaches canvas listeners on AbortSignal.
  const touchAbort = new AbortController();
  let touchTriggered = 0;
  const touchCanvas = Object.assign(new FakeEventTarget(), { setPointerCapture() {} });
  const stickEl = { style: {} as Record<string, string> };
  const buttons = { querySelectorAll: () => [] };
  new TouchControls(
    input,
    touchCanvas as unknown as HTMLCanvasElement,
    stickEl as unknown as HTMLElement,
    buttons as unknown as HTMLElement,
    () => { touchTriggered++; },
    touchAbort.signal,
  );
  touchAbort.abort();
  touchCanvas.dispatchEvent(Object.assign(new Event('pointerdown'), { pointerType: 'touch', pointerId: 1, clientX: 50, clientY: 50 }));
  assert.equal(touchTriggered, 0);
});

test('boot and static invariants: depth:false, scene.matrixAutoUpdate=false, lazy mediapipe import, unused GLBs removed', () => {
  const mainSrc = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
  assert.match(mainSrc, /depth:\s*false/);
  assert.match(mainSrc, /scene\.matrixAutoUpdate\s*=\s*false/);
  assert.equal(mainSrc.includes('assets/props/forest.glb'), false);
  assert.equal(mainSrc.includes('assets/props/watchtower.glb'), false);
  assert.equal(mainSrc.includes('assets/props/ground_cover.glb'), false);
  assert.match(mainSrc, /activeSpells\?\.dispose\(\)/);
  assert.match(mainSrc, /activeCreatures\?\.dispose\(\)/);

  const trackerSrc = readFileSync(new URL('../src/hand/tracker.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(trackerSrc, /^import\s+\{[^}]*\}\s+from\s+['"]@mediapipe\/tasks-vision['"]/m);
  assert.match(trackerSrc, /import\s+type\s+\{[^}]*\}\s+from\s+['"]@mediapipe\/tasks-vision['"]/);
  assert.match(trackerSrc, /import\(['"]@mediapipe\/tasks-vision['"]\)/);
});
