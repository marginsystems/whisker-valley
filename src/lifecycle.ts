import * as THREE from 'three';

export interface Disposable {
  dispose(): void;
}

export interface SkyLifecycleTarget extends Disposable {
  rebuildEnvironment(): void;
}

export interface AudioLifecycleTarget extends Disposable {
  suspend?(): void;
  resume?(): void;
}

export interface RendererLike {
  shadowMap?: { needsUpdate: boolean };
  dispose(): void;
  getContext?(): {
    isContextLost?(): boolean;
    getExtension?(name: string): { loseContext?(): void } | null;
  } | null;
}

export interface LifecycleTargets {
  scene?: THREE.Scene | null;
  extraRoots?: () => Iterable<THREE.Object3D> | undefined;
  renderer?: RendererLike | null;
  bounce?: Disposable | null;
  post?: Disposable | null;
  sky?: SkyLifecycleTarget | null;
  audio?: AudioLifecycleTarget | null;
  physics?: Disposable | null;
  effects?: Disposable | null;
  onCleanup?: () => void;
}

export interface LifecycleEnv {
  win?: Pick<Window, 'addEventListener' | 'removeEventListener'>;
  doc?: Pick<Document, 'addEventListener' | 'removeEventListener' | 'hidden'>;
  canvas?: Pick<EventTarget, 'addEventListener' | 'removeEventListener'> | null;
  requestAnimationFrame?: (cb: FrameRequestCallback) => number;
  cancelAnimationFrame?: (id: number) => void;
}

export interface LifecycleOptions {
  /** Frame callback invoked once per animation frame while active. */
  onFrame: (nowMs: number) => void;
  /** Reset the frame delta clock before resuming from a pause or context restore. */
  onResetClock?: () => void;
  /** Called whenever the page hides or pauses into bfcache. */
  onHide?: () => void;
  /** Called whenever the page returns from hidden or bfcache pause. */
  onShow?: () => void;
  /** Called on webglcontextlost after preventing default and cancelling RAF. */
  onContextLost?: () => void;
  /** Called on webglcontextrestored after rebuilding sky env and flagging shadows. */
  onContextRestored?: () => void;
  /** Mutable subsystem refs (may be populated progressively during async startup). */
  targets?: LifecycleTargets;
  /** Injectable DOM/RAF environment (defaults to browser globals). */
  env?: LifecycleEnv;
}

export interface GameLifecycle {
  readonly disposed: boolean;
  readonly contextLost: boolean;
  readonly rafId: number | null;
  readonly targets: LifecycleTargets;
  /** Begin the single-RAF loop (no-op if already started, disposed, hidden, or context-lost). */
  start(): void;
  /** Schedule a tracked timeout that auto-cancels on disposeAll(). */
  setTimeout(fn: () => void, ms: number): ReturnType<typeof globalThis.setTimeout>;
  /** Cancel a tracked timeout early. */
  clearTimeout(id: ReturnType<typeof globalThis.setTimeout> | undefined): void;
  /** Idempotent full teardown: cancels RAF, clears timers, disposes subsystems, scene, renderer, and loses WebGL context. */
  disposeAll(): void;
}

const disposedSpecialMeshes = new WeakSet<THREE.Object3D>();

function collectTexturesFromValue(value: unknown, textures: Set<THREE.Texture>): void {
  if (value instanceof THREE.Texture) {
    textures.add(value);
  } else if (Array.isArray(value)) {
    for (const item of value) {
      if (item instanceof THREE.Texture) textures.add(item);
    }
  }
}

/**
 * Traverses a Three.js scene (and optional off-scene roots) and disposes every unique
 * geometry, material, texture, instanced/batched mesh buffer, skeleton, light shadow map,
 * and scene environment/background at most once.
 */
export function disposeSceneResources(
  scene: THREE.Scene,
  extraRoots?: Iterable<THREE.Object3D>,
): { geometries: number; materials: number; textures: number } {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  const batchedMeshes = new Set<THREE.BatchedMesh>();
  const instancedMeshes = new Set<THREE.InstancedMesh>();
  const skeletons = new Set<THREE.Skeleton>();
  const lights = new Set<THREE.Light>();

  const visit = (obj: THREE.Object3D): void => {
    if (obj instanceof THREE.BatchedMesh) {
      batchedMeshes.add(obj);
    } else if (obj instanceof THREE.InstancedMesh) {
      instancedMeshes.add(obj);
    }
    if (obj instanceof THREE.SkinnedMesh && obj.skeleton) {
      skeletons.add(obj.skeleton);
    }
    if (obj instanceof THREE.Light) {
      lights.add(obj);
    }
    const maybeGeo = (obj as { geometry?: unknown }).geometry;
    if (maybeGeo instanceof THREE.BufferGeometry && !(obj instanceof THREE.BatchedMesh)) {
      geometries.add(maybeGeo);
    }
    const maybeMat = (obj as { material?: unknown }).material;
    if (maybeMat) {
      const list = Array.isArray(maybeMat) ? maybeMat : [maybeMat];
      for (const m of list) {
        if (m instanceof THREE.Material) materials.add(m);
      }
    }
  };

  scene.traverse(visit);
  if (extraRoots) {
    for (const root of extraRoots) root.traverse(visit);
  }

  if (scene.overrideMaterial instanceof THREE.Material) {
    materials.add(scene.overrideMaterial);
    scene.overrideMaterial = null;
  }
  if (scene.environment instanceof THREE.Texture) {
    textures.add(scene.environment);
    scene.environment = null;
  }
  if (scene.background instanceof THREE.Texture) {
    textures.add(scene.background);
    scene.background = null;
  }

  for (const mat of materials) {
    for (const value of Object.values(mat)) {
      collectTexturesFromValue(value, textures);
    }
    const uniforms = (mat as { uniforms?: Record<string, THREE.IUniform<unknown>> }).uniforms;
    if (uniforms && typeof uniforms === 'object') {
      for (const uniform of Object.values(uniforms)) {
        if (uniform && typeof uniform === 'object' && 'value' in uniform) {
          collectTexturesFromValue(uniform.value, textures);
        }
      }
    }
  }

  // BatchedMesh.dispose() disposes its own geometry; remove it from geometries so it is never disposed twice.
  for (const bm of batchedMeshes) {
    geometries.delete(bm.geometry);
    if (!disposedSpecialMeshes.has(bm)) {
      disposedSpecialMeshes.add(bm);
      bm.dispose();
    }
  }
  for (const im of instancedMeshes) {
    if (!disposedSpecialMeshes.has(im)) {
      disposedSpecialMeshes.add(im);
      im.dispose();
    }
  }
  for (const skel of skeletons) skel.dispose();
  for (const light of lights) light.dispose();
  for (const tex of textures) tex.dispose();
  for (const mat of materials) mat.dispose();
  for (const geo of geometries) geo.dispose();

  return {
    geometries: geometries.size + batchedMeshes.size,
    materials: materials.size,
    textures: textures.size,
  };
}

/**
 * Coordinates the game's single-RAF loop, visibility pause/resume, WebGL context loss/restore,
 * bfcache-safe non-persisted pagehide teardown, tracked timeouts, and idempotent full disposal.
 */
export function createGameLifecycle(options: LifecycleOptions): GameLifecycle {
  const {
    onFrame,
    onResetClock,
    onHide,
    onShow,
    onContextLost: onContextLostHook,
    onContextRestored: onContextRestoredHook,
  } = options;
  const targets: LifecycleTargets = options.targets ?? {};
  const win = options.env?.win ?? (typeof window !== 'undefined' ? window : undefined);
  const doc = options.env?.doc ?? (typeof document !== 'undefined' ? document : undefined);
  const canvas = options.env?.canvas ?? null;
  const requestFrame = options.env?.requestAnimationFrame ?? ((cb: FrameRequestCallback) => globalThis.requestAnimationFrame(cb));
  const cancelFrame = options.env?.cancelAnimationFrame ?? ((id: number) => globalThis.cancelAnimationFrame(id));

  let rafId: number | null = null;
  let started = false;
  let disposed = false;
  let contextLost = false;
  let inFrame = false;
  let pausedByHide = false;
  const timers = new Set<ReturnType<typeof globalThis.setTimeout>>();

  const isHidden = (): boolean => Boolean(doc?.hidden);
  const canRun = (): boolean => started && !disposed && !contextLost && !isHidden();

  const cancel = (): void => {
    if (rafId === null) return;
    const id = rafId;
    rafId = null;
    cancelFrame(id);
  };

  const step = (nowMs: number): void => {
    rafId = null;
    if (!canRun()) return;
    // Request the next frame before running the callback so a throwing onFrame cannot stop the loop.
    rafId = requestFrame(step);
    inFrame = true;
    try {
      onFrame(nowMs);
    } finally {
      inFrame = false;
    }
  };

  const schedule = (): void => {
    if (!canRun() || rafId !== null || inFrame) return;
    rafId = requestFrame(step);
  };

  const resumeIfPaused = (): void => {
    if (!canRun() || rafId !== null || inFrame) return;
    onResetClock?.();
    schedule();
  };

  const onVisibilityChange = (): void => {
    if (disposed) return;
    if (isHidden()) {
      cancel();
      pausedByHide = true;
      onHide?.();
      targets.audio?.suspend?.();
    } else {
      if (pausedByHide) {
        pausedByHide = false;
        onShow?.();
        targets.audio?.resume?.();
      }
      resumeIfPaused();
    }
  };

  const onContextLost = (e: Event): void => {
    if (disposed) return;
    e.preventDefault();
    contextLost = true;
    cancel();
    onContextLostHook?.();
  };

  const onContextRestored = (): void => {
    if (disposed) return;
    contextLost = false;
    targets.sky?.rebuildEnvironment();
    if (targets.renderer?.shadowMap) targets.renderer.shadowMap.needsUpdate = true;
    onContextRestoredHook?.();
    resumeIfPaused();
  };

  const onPageHide = (e: Event): void => {
    if (disposed) return;
    if ((e as PageTransitionEvent).persisted) {
      cancel();
      pausedByHide = true;
      onHide?.();
      targets.audio?.suspend?.();
      return;
    }
    disposeAll();
  };

  const onPageShow = (e: Event): void => {
    if (disposed) return;
    if (!isHidden() && (pausedByHide || (e as PageTransitionEvent).persisted)) {
      pausedByHide = false;
      onShow?.();
      targets.audio?.resume?.();
    }
    resumeIfPaused();
  };

  doc?.addEventListener('visibilitychange', onVisibilityChange);
  win?.addEventListener('pagehide', onPageHide);
  win?.addEventListener('pageshow', onPageShow);
  canvas?.addEventListener('webglcontextlost', onContextLost);
  canvas?.addEventListener('webglcontextrestored', onContextRestored);

  const disposeAll = (): void => {
    if (disposed) return;
    disposed = true;
    cancel();

    for (const id of timers) globalThis.clearTimeout(id);
    timers.clear();

    doc?.removeEventListener('visibilitychange', onVisibilityChange);
    win?.removeEventListener('pagehide', onPageHide);
    win?.removeEventListener('pageshow', onPageShow);
    canvas?.removeEventListener('webglcontextlost', onContextLost);
    canvas?.removeEventListener('webglcontextrestored', onContextRestored);

    // Run every teardown step even if an earlier one throws; rethrow the first error afterwards.
    const failures: unknown[] = [];
    const attempt = (fn: () => void): void => {
      try {
        fn();
      } catch (e) {
        failures.push(e);
      }
    };

    attempt(() => targets.onCleanup?.());
    attempt(() => targets.bounce?.dispose());
    attempt(() => targets.post?.dispose());
    attempt(() => targets.sky?.dispose());
    attempt(() => targets.audio?.dispose());
    attempt(() => targets.physics?.dispose());
    attempt(() => targets.effects?.dispose());
    attempt(() => {
      if (targets.scene) disposeSceneResources(targets.scene, targets.extraRoots?.());
    });
    // Always release the renderer and its WebGL context, even if a previous step threw.
    attempt(() => {
      const renderer = targets.renderer;
      if (!renderer) return;
      try {
        renderer.dispose();
      } finally {
        // Release the context even if renderer.dispose() threw.
        try {
          const gl = renderer.getContext?.();
          if (gl && !gl.isContextLost?.()) {
            gl.getExtension?.('WEBGL_lose_context')?.loseContext?.();
          }
        } catch {
          /* WebGL context already lost or unavailable */
        }
      }
    });

    if (failures.length > 0) throw failures[0];
  };

  return {
    get disposed() { return disposed; },
    get contextLost() { return contextLost; },
    get rafId() { return rafId; },
    targets,
    start() {
      if (started || disposed) return;
      started = true;
      resumeIfPaused();
    },
    setTimeout(fn, ms) {
      if (disposed) return 0 as unknown as ReturnType<typeof globalThis.setTimeout>;
      const id = globalThis.setTimeout(() => {
        timers.delete(id);
        if (disposed) return;
        fn();
      }, ms);
      timers.add(id);
      return id;
    },
    clearTimeout(id) {
      if (id === undefined) return;
      timers.delete(id);
      globalThis.clearTimeout(id);
    },
    disposeAll,
  };
}
