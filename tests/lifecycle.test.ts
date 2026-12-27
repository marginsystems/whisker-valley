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
