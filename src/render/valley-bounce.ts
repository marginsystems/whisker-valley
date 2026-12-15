import * as THREE from 'three';
import {
  BOUNCE_FRAGMENT_HEADER,
  BOUNCE_SHADER,
  BOUNCE_VERTEX_BODY,
  BOUNCE_VERTEX_DECLARATION,
  createBounceArrival,
  type BounceScene,
  type BounceStats,
} from '../three-kit/bounce-light/index.ts';
import {
  BOUNCE_THREE,
  clearBounceVolume,
  createBounceUniforms,
  installBounceVolume,
  patchStandardMaterial,
  setBounceStrength,
  setBounceWetness,
  type BounceGpuVolume,
  type BounceShaderTarget,
  type BounceUniforms,
} from '../three-kit/bounce-light/three-adapter.ts';
import {
  bakeBounceLightAsync,
  type BounceBakeAsyncOptions,
} from '../three-kit/bounce-light/worker-client.ts';

export const VALLEY_BOUNCE_CONFIG = {
  arrivalSeconds: 0.65,
  diffuseGain: 2.10,
  ambientFloor: 0.12,
  specularGain: 0.48,
  wetSpecularBoost: 1.0,
  wetRoadSheen: 0.0,
  clearcoatGain: 0.35,
  wetness: 0.0,
  customHorizontalOffset: 0.55,
  customVerticalOffset: 0.28,
  reciprocalPi: 0.318309886,
  lambertProgramKey: 'bounce-light-lambert',
  lambertOutgoingAnchor: 'vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;',
} as const;

export const VALLEY_BOUNCE_UNIFORMS: BounceUniforms = createBounceUniforms({
  diffuseGain: VALLEY_BOUNCE_CONFIG.diffuseGain,
  ambientFloor: VALLEY_BOUNCE_CONFIG.ambientFloor,
  specularGain: VALLEY_BOUNCE_CONFIG.specularGain,
  wetSpecularBoost: VALLEY_BOUNCE_CONFIG.wetSpecularBoost,
  wetRoadSheen: VALLEY_BOUNCE_CONFIG.wetRoadSheen,
  clearcoatGain: VALLEY_BOUNCE_CONFIG.clearcoatGain,
});

const CUSTOM_BOUNCE_HEADER = BOUNCE_FRAGMENT_HEADER.replace(/^varying vec3 vBounceWorld;\n/, '');

export const VALLEY_BOUNCE_CUSTOM_GLSL: string = [
  CUSTOM_BOUNCE_HEADER,
  'vec3 sampleValleyBounce( vec3 worldPos, vec3 geoN, vec3 worldN, vec3 albedo ) {',
  `  if ( uBounceStrength <= ${BOUNCE_SHADER.minStrength.toFixed(3)} ) return vec3( 0.0 );`,
  '  vec3 gN = normalize( geoN );',
  '  vec3 wN = normalize( worldN );',
  `  vec3 sampleAt = worldPos + gN * mix( ${VALLEY_BOUNCE_CONFIG.customHorizontalOffset.toFixed(2)}, ${VALLEY_BOUNCE_CONFIG.customVerticalOffset.toFixed(2)}, abs( gN.y ) );`,
  '  vec4 irradTap;',
  '  vec4 dirTap;',
  '  float topAtten = sampleBounceVolumeGpu( sampleAt, irradTap, dirTap );',
  `  if ( topAtten <= ${BOUNCE_SHADER.minTopAtten.toFixed(4)} ) return vec3( 0.0 );`,
  '  vec3 irrad = irradTap.rgb * irradTap.rgb * uBounceParams.y * topAtten;',
  '  vec3 dirVec = clamp( ( dirTap.rgb * 255.0 - 128.0 ) / 127.0, -1.0, 1.0 );',
  '  float dirLen = min( length( dirVec ), 1.0 );',
  `  vec3 dominant = dirLen > ${BOUNCE_SHADER.minDirLen.toFixed(3)} ? dirVec / dirLen : vec3( 0.0, 1.0, 0.0 );`,
  '  float facing = max( 0.0, dot( wN, dominant ) );',
  `  float wrap = max( uBounceFadeGains.w, irradTap.a * ${BOUNCE_SHADER.bounceWrap.toFixed(2)} );`,
  '  float diffWeight = mix( wrap, 1.0, mix( 1.0 - dirLen, facing, dirLen ) );',
  `  return irrad * diffWeight * albedo * ( ${VALLEY_BOUNCE_CONFIG.reciprocalPi.toFixed(9)} * uBounceFadeGains.z ) * uBounceStrength;`,
  '}',
].join('\n');

export const VALLEY_LAMBERT_FRAGMENT_BODY: string = [
  `if ( uBounceStrength > ${BOUNCE_SHADER.minStrength.toFixed(3)} ) {`,
  '  vec3 bounceGeoN = normalize( ( vec4( nonPerturbedNormal, 0.0 ) * viewMatrix ).xyz );',
  '  vec3 bounceWorldN = normalize( ( vec4( geometryNormal, 0.0 ) * viewMatrix ).xyz );',
  `  vec3 bounceSampleAt = vBounceWorld + bounceGeoN * mix( ${BOUNCE_SHADER.sampleOffset.toFixed(2)}, ${BOUNCE_SHADER.groundSampleOffset.toFixed(2)}, abs( bounceGeoN.y ) );`,
  '  vec4 bounceIrradTap;',
  '  vec4 bounceDirTap;',
  '  float bounceTop = sampleBounceVolumeGpu( bounceSampleAt, bounceIrradTap, bounceDirTap );',
  `  if ( bounceTop > ${BOUNCE_SHADER.minTopAtten.toFixed(4)} ) {`,
  '    vec3 bounceIrrad = bounceIrradTap.rgb * bounceIrradTap.rgb * uBounceParams.y * bounceTop;',
  '    vec3 bounceDirVec = clamp( ( bounceDirTap.rgb * 255.0 - 128.0 ) / 127.0, -1.0, 1.0 );',
  '    float bounceDirLen = min( length( bounceDirVec ), 1.0 );',
  `    vec3 bounceDominant = bounceDirLen > ${BOUNCE_SHADER.minDirLen.toFixed(3)} ? bounceDirVec / bounceDirLen : vec3( 0.0, 1.0, 0.0 );`,
  '    float bounceFacing = max( 0.0, dot( bounceWorldN, bounceDominant ) );',
  `    float bounceWrap = max( uBounceFadeGains.w, bounceIrradTap.a * ${BOUNCE_SHADER.bounceWrap.toFixed(2)} );`,
  '    float bounceDiffuseWeight = mix( bounceWrap, 1.0, mix( 1.0 - bounceDirLen, bounceFacing, bounceDirLen ) );',
  '    vec3 bounceDiffuse = bounceIrrad * bounceDiffuseWeight * material.diffuseColor * ( RECIPROCAL_PI * uBounceFadeGains.z );',
  '    reflectedLight.indirectDiffuse += bounceDiffuse * uBounceStrength;',
  '  }',
  '}',
].join('\n');

export function attachValleyBounceUniforms(target: Record<string, THREE.IUniform>): void {
  for (const [name, uniform] of Object.entries(VALLEY_BOUNCE_UNIFORMS)) {
    target[name] = uniform;
  }
}

export function patchValleyStandardMaterial(material: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  return patchStandardMaterial(material, VALLEY_BOUNCE_UNIFORMS);
}

export function patchValleyLambertShader(shader: BounceShaderTarget, uniforms: BounceUniforms): void {
  for (const [name, uniform] of Object.entries(uniforms)) shader.uniforms[name] = uniform;
  if (shader.fragmentShader.includes('sampleBounceVolumeGpu(')) return;
  if (!shader.vertexShader.includes(BOUNCE_THREE.vertexCommon) || !shader.vertexShader.includes(BOUNCE_THREE.vertexProject)) {
    throw new Error('The lambert vertex shader lacks the bounce-light anchors');
  }
  if (!shader.fragmentShader.includes(BOUNCE_THREE.fragmentCommon) || !shader.fragmentShader.includes(VALLEY_BOUNCE_CONFIG.lambertOutgoingAnchor)) {
    throw new Error('The lambert fragment shader lacks the bounce-light anchors');
  }
  shader.vertexShader = shader.vertexShader
    .replace(BOUNCE_THREE.vertexCommon, `${BOUNCE_THREE.vertexCommon}\n${BOUNCE_VERTEX_DECLARATION}`)
    .replace(BOUNCE_THREE.vertexProject, `${BOUNCE_THREE.vertexProject}\n${BOUNCE_VERTEX_BODY}`);
  shader.fragmentShader = shader.fragmentShader
    .replace(BOUNCE_THREE.fragmentCommon, `${BOUNCE_THREE.fragmentCommon}\n${BOUNCE_FRAGMENT_HEADER}`)
    .replace(VALLEY_BOUNCE_CONFIG.lambertOutgoingAnchor, `${VALLEY_LAMBERT_FRAGMENT_BODY}\n${VALLEY_BOUNCE_CONFIG.lambertOutgoingAnchor}`);
}

interface PatchedLambertBinding {
  uniforms: BounceUniforms;
}

const patchedLambertMaterials = new WeakMap<THREE.MeshLambertMaterial, PatchedLambertBinding>();

export function patchValleyLambertMaterial(
  material: THREE.MeshLambertMaterial,
  uniforms: BounceUniforms = VALLEY_BOUNCE_UNIFORMS,
): THREE.MeshLambertMaterial {
  const existing = patchedLambertMaterials.get(material);
  if (existing !== undefined) {
    if (existing.uniforms !== uniforms) {
      existing.uniforms = uniforms;
      material.needsUpdate = true;
    }
    return material;
  }
  const binding: PatchedLambertBinding = { uniforms };
  patchedLambertMaterials.set(material, binding);
  const previous = material.onBeforeCompile.bind(material);
  const baseKey = material.customProgramCacheKey();
  const nextKey = baseKey === '' ? VALLEY_BOUNCE_CONFIG.lambertProgramKey : `${baseKey}|${VALLEY_BOUNCE_CONFIG.lambertProgramKey}`;
  material.onBeforeCompile = (shader: THREE.WebGLProgramParametersWithUniforms, renderer: THREE.WebGLRenderer): void => {
    previous(shader, renderer);
    patchValleyLambertShader(shader, binding.uniforms);
  };
  material.customProgramCacheKey = (): string => nextKey;
  return material;
}

export function patchValleyMaterial(material: THREE.Material): THREE.Material {
  if (material instanceof THREE.MeshStandardMaterial) return patchValleyStandardMaterial(material);
  if (material instanceof THREE.MeshLambertMaterial) return patchValleyLambertMaterial(material);
  return material;
}

export function applyValleyBounce(root: THREE.Object3D): void {
  root.traverse((object: THREE.Object3D): void => {
    if (!(object instanceof THREE.Mesh)) return;
    const held: unknown = object.material;
    const list: readonly unknown[] = Array.isArray(held) ? held : [held];
    for (const material of list) {
      if (material instanceof THREE.Material) patchValleyMaterial(material);
    }
  });
}

export interface ValleyBounceStats extends BounceStats {
  readonly strength: number;
  readonly enabled: boolean;
}

export interface ValleyBounceController {
  readonly ready: Promise<BounceStats | null>;
  update(timeSec: number): void;
  setEnabled(on: boolean): void;
  rebake(scene: BounceScene): Promise<BounceStats | null>;
  stats(): ValleyBounceStats | null;
  dispose(): void;
}

let activeOwner: symbol | null = null;
let activeGpu: BounceGpuVolume | null = null;

export function createValleyBounceController(
  initialScene: BounceScene,
  options?: Pick<BounceBakeAsyncOptions, 'useWorker' | 'createWorker'>,
): ValleyBounceController {
  const owner = Symbol('valley-bounce');
  activeOwner = owner;
  clearBounceVolume(VALLEY_BOUNCE_UNIFORMS, activeGpu);
  activeGpu = null;

  const arrival = createBounceArrival({ seconds: VALLEY_BOUNCE_CONFIG.arrivalSeconds });
  let arrivalToken = arrival.begin();
  let bakeGeneration = 0;
  let activeAbort: AbortController | null = null;
  let installedStats: BounceStats | null = null;
  let hasInstalled = false;
  let disposed = false;
  let enabled = true;

  const startBake = (scene: BounceScene): Promise<BounceStats | null> => {
    if (disposed || activeOwner !== owner) return Promise.resolve(null);
    activeAbort?.abort();
    const abort = new AbortController();
    activeAbort = abort;
    bakeGeneration += 1;
    const generation = bakeGeneration;
    const token = arrivalToken;

    return bakeBounceLightAsync(scene, {
      signal: abort.signal,
      ...(options?.useWorker === undefined ? {} : { useWorker: options.useWorker }),
      ...(options?.createWorker === undefined ? {} : { createWorker: options.createWorker }),
    })
      .then((volume): BounceStats | null => {
        if (disposed || activeOwner !== owner || generation !== bakeGeneration || volume === null) return null;
        const wasInstalled = hasInstalled;
        const prevStrength = arrival.currentStrength();
        activeGpu = installBounceVolume(VALLEY_BOUNCE_UNIFORMS, volume, activeGpu);
        setBounceWetness(VALLEY_BOUNCE_UNIFORMS, VALLEY_BOUNCE_CONFIG.wetness);
        installedStats = volume.stats;
        hasInstalled = true;
        if (!wasInstalled) {
          arrival.markReady(token);
        } else {
          setBounceStrength(VALLEY_BOUNCE_UNIFORMS, enabled ? prevStrength : 0);
        }
        return volume.stats;
      })
      .catch((): null => null);
  };

  let latestReady: Promise<BounceStats | null> = startBake(initialScene);

  return {
    get ready(): Promise<BounceStats | null> {
      return latestReady;
    },
    update(timeSec: number): void {
      if (disposed || activeOwner !== owner || !arrival.isReady()) return;
      const arrived = arrival.update(1, timeSec);
      setBounceStrength(VALLEY_BOUNCE_UNIFORMS, enabled ? arrived : 0);
    },
    setEnabled(on: boolean): void {
      enabled = on;
      if (disposed || activeOwner !== owner) return;
      if (!enabled) {
        setBounceStrength(VALLEY_BOUNCE_UNIFORMS, 0);
      } else if (arrival.isReady()) {
        setBounceStrength(VALLEY_BOUNCE_UNIFORMS, arrival.currentStrength());
      }
    },
    rebake(scene: BounceScene): Promise<BounceStats | null> {
      if (disposed || activeOwner !== owner) return Promise.resolve(null);
      if (!hasInstalled) {
        arrivalToken = arrival.begin();
      }
      latestReady = startBake(scene);
      return latestReady;
    },
    stats(): ValleyBounceStats | null {
      if (installedStats === null) return null;
      return {
        ...installedStats,
        strength: VALLEY_BOUNCE_UNIFORMS.uBounceStrength.value,
        enabled,
      };
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      activeAbort?.abort();
      activeAbort = null;
      arrival.reset();
      if (activeOwner !== owner) return;
      activeOwner = null;
      clearBounceVolume(VALLEY_BOUNCE_UNIFORMS, activeGpu);
      activeGpu = null;
      installedStats = null;
      hasInstalled = false;
    },
  };
}
