import * as THREE from 'three';
import { BONES, type Face } from './cat-model.ts';

/**
 * How cats are drawn: all cats of one shape in one draw call, and one more for their shadows. A small float texture
 * holds a row for each cat: its bones, then its coat, then its mood (how wide the eyes are, how much fur is left).
 * The coat is painted in the shader, from where a point sits on the standing cat, so it is sharp from any distance
 * and stretches with the skin.
 */

/** Numbers in a row after the bones, four to a texel. */
export const COAT = BONES * 3;
export const MOOD = COAT + 6;
export const ROW = MOOD + 4;

export interface Coat {
  /** The fur, its stripes, its pale parts and its second patch: hex colors. */
  fur: number; stripe: number; pale: number; patch: number;
  /** 0 to 1: how strong the stripes are, how much of the cat is patched, how much is pale, how dark the points. */
  stripes: number; patches: number; paleness: number; points: number;
  eyes: number;
  /** Extra light from the fur itself. */
  shine?: number;
}

const HEAD = /* glsl */ `
  uniform highp sampler2D uCats;
  attribute vec4 catBone; attribute vec4 catWeight; attribute vec4 catMark; attribute vec4 catFur; attribute float catKind;
  flat varying int vCat; varying vec3 vRest; varying vec4 vMark; varying vec4 vFur; varying float vKind;
  vec4 catRow(int x) { return texelFetch(uCats, ivec2(x, gl_InstanceID), 0); }
  mat4 catSkin() {
    vec4 a = vec4(0.0), b = vec4(0.0), c = vec4(0.0);
    for (int i = 0; i < 4; i++) {
      if (catWeight[i] <= 0.0) continue;
      int at = int(catBone[i] + 0.5) * 3;
      a += catWeight[i] * catRow(at); b += catWeight[i] * catRow(at + 1); c += catWeight[i] * catRow(at + 2);
    }
    return mat4(a.x, b.x, c.x, 0.0, a.y, b.y, c.y, 0.0, a.z, b.z, c.z, 0.0, a.w, b.w, c.w, 1.0);
  }
  vec3 catShape(vec3 p, vec3 n) {
    vec4 m0 = catRow(${MOOD}), m1 = catRow(${MOOD + 1}), m2 = catRow(${MOOD + 2});
    // Fur: how far it stands out. Lightning makes it stand in points.
    float point = fract(sin(dot(floor(p * 34.0), vec3(12.99, 78.23, 37.72))) * 43758.5453);
    float puff = max(0.0, m0.x - 1.0);
    p += n * catFur.x * (mix(m0.x - 1.0, -0.92, m0.y * catFur.y) + puff * (point - 0.35) * 1.5);
    p += n * catFur.w * m2.x;
    // An open mouth is deep.
    if (catKind < 0.5 && m1.y > 0.001) {
      vec2 lip = (p.xy - uMouth.xy) / vec2(0.066, 0.016);
      p.z -= m1.y * 0.085 * (1.0 - smoothstep(0.35, 1.1, dot(lip, lip))) * step(uMouth.z - 0.12, p.z);
    }
    return p;
  }
`;
const PAINT = /* glsl */ `
  uniform highp sampler2D uCats; uniform vec3 uMouth; uniform vec3 uNose;
  flat varying int vCat; varying vec3 vRest; varying vec4 vMark; varying vec4 vFur; varying float vKind;
  float catGlow; float catSoft; vec3 catLight;
  vec4 catAt(int x) { return texelFetch(uCats, ivec2(x, vCat), 0); }
  float catHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float catNoise(vec3 x) {
    vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(catHash(i), catHash(i + vec3(1, 0, 0)), f.x), mix(catHash(i + vec3(0, 1, 0)), catHash(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(catHash(i + vec3(0, 0, 1)), catHash(i + vec3(1, 0, 1)), f.x), mix(catHash(i + vec3(0, 1, 1)), catHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
  vec3 catCoat(vec3 p, vec4 mark, vec4 fur) {
    vec4 c0 = catAt(${COAT}), c1 = catAt(${COAT + 1}), c2 = catAt(${COAT + 2}), c3 = catAt(${COAT + 3}), c5 = catAt(${COAT + 5});
    vec4 m0 = catAt(${MOOD}), m1 = catAt(${MOOD + 1}), m2 = catAt(${MOOD + 2});
    float seed = m1.w * 17.0;
    float warp = catNoise(p * vec3(9.0, 9.0, 7.0) + seed) - 0.5, wisp = catNoise(p * vec3(60.0, 60.0, 34.0)) - 0.5;
    vec3 col = c0.rgb;
    // Patches of the second color, large and round.
    float patchy = catNoise(p * vec3(4.6, 4.2, 3.7) + seed * 3.1) + warp * 0.22 + wisp * 0.05;
    col = mix(col, c3.rgb, smoothstep(0.62, 0.65, patchy + c1.w * 0.32 - 0.1) * step(0.01, c1.w));
    // Stripes: soft at the edge, thicker in some places than in others.
    float band = abs(fract(mark.x + warp * 0.55 + 0.5) - 0.5) * 2.0;
    float stripe = 1.0 - smoothstep(0.36, 0.56, band + (0.5 - mark.y) * 0.34 + wisp * 0.34);
    col = mix(col, c1.rgb, stripe * mark.y * c0.w);
    col = mix(col, c1.rgb, smoothstep(0.25, 0.95, mark.w + wisp * 0.3) * c3.w);
    col = mix(col, c2.rgb, smoothstep(0.42, 0.56, mark.z * c2.w * 1.25 + warp * 0.12 + wisp * 0.24));
    // Fine strands, a little lighter and darker.
    float strands = catNoise(p * vec3(120.0, 90.0, 46.0)) * 0.6 + catNoise(p * vec3(230.0, 160.0, 90.0)) * 0.4 - 0.5;
    col *= 1.0 + strands * 0.2 + warp * 0.08;
    // What grew on a cat that has slept for a hundred years.
    float green = smoothstep(0.5, 0.62, fur.z * 0.62 + warp * 0.5 + wisp * 0.25) * m2.y;
    col = mix(col, c5.rgb * (0.8 + 0.5 * catNoise(p * 90.0)), green);
    // Shorn: warm skin with the faintest shadow of the stripes.
    vec3 skin = mix(vec3(0.93, 0.58, 0.52), col, 0.16) * (1.0 + strands * 0.05);
    return mix(col, skin, smoothstep(0.35, 0.65, m0.y * fur.y + wisp * 0.1) * m0.y);
  }
  /** The eye, with lids that close over it. */
  vec3 catEye(vec2 e, float side, vec3 fur) {
    vec4 eye = catAt(${COAT + 4}), m0 = catAt(${MOOD}), m1 = catAt(${MOOD + 1}), m2 = catAt(${MOOD + 2}), m3 = catAt(${MOOD + 3});
    float lid = m0.z, anger = m0.w, smile = m3.x, edge = fwidth(e.y) + 0.02;
    vec2 q = vec2(e.x * side, e.y) - vec2(m2.z, m2.w) * 0.2;
    float r = length(e);
    vec3 iris = eye.rgb * (0.72 + 0.6 * smoothstep(0.9, -0.7, e.y)) * (1.0 - 0.45 * smoothstep(0.6, 0.95, r));
    vec2 pq = q / vec2(mix(0.15, 0.74, m1.x), 0.8);
    float pupil = 1.0 - smoothstep(0.86, 1.0, length(pq));
    vec3 col = mix(iris, vec3(0.012, 0.01, 0.018), pupil);
    float glint = 1.0 - smoothstep(0.2, 0.27, length(vec2(e.x * side, e.y) - vec2(-0.3, 0.42)));
    glint = max(glint, 0.55 * (1.0 - smoothstep(0.09, 0.14, length(vec2(e.x * side, e.y) - vec2(0.27, -0.36)))));
    glint *= smoothstep(0.75, 0.4, lid);
    col = mix(col, vec3(0.03, 0.02, 0.03), smoothstep(0.8, 0.88, r));
    float shut = mix(-0.42 + 0.34 * e.x * e.x, 0.12 - 0.62 * e.x * e.x, smile);
    float hi = mix(1.06, shut, lid) - anger * (0.44 - 0.5 * e.x) * (1.0 - lid);
    float lo = mix(-1.06, shut - 0.02, smoothstep(0.35, 1.0, lid)) + anger * 0.16 * (1.0 - lid);
    float open = smoothstep(-edge, edge, hi - e.y) * smoothstep(-edge, edge, e.y - lo);
    float line = 1.0 - smoothstep(0.07, 0.07 + edge * 1.5, min(abs(e.y - hi), abs(e.y - lo)));
    line *= smoothstep(0.98, 0.86, r) * step(lo - 0.2, e.y);
    col += glint;
    catGlow = eye.w * open * (1.0 - pupil) * smoothstep(0.9, 0.7, r);
    catLight = eye.rgb;
    catSoft = mix(1.0, 0.12, open);
    vec3 out_ = mix(fur, col, open);
    return mix(out_, vec3(0.035, 0.022, 0.03), line * mix(0.95, 1.0, lid));
  }
  /** The mouth: a line that opens. */
  vec3 catFace(vec3 col, vec3 p) {
    vec4 m1 = catAt(${MOOD + 1}), m3 = catAt(${MOOD + 3});
    if (p.z < uMouth.z - 0.075 || abs(p.x) > 0.13 || abs(p.y - uMouth.y) > 0.1) return col;
    float ax = abs(p.x), smile = m3.x, w = 0.0042 + fwidth(p.x) * 0.4;
    // From under the nose down, then out to both sides.
    float top = uMouth.y + 0.004;
    float curve = top - 0.013 * sin(3.1416 * pow(min(ax / 0.062, 1.2), 0.85)) + smile * 0.012 * smoothstep(0.02, 0.07, ax);
    float d = max(abs(p.y - curve), (ax - 0.064 - smile * 0.012) * 0.8);
    float stem = max(ax, max(p.y - uNose.y, top - p.y));
    float ink = 1.0 - smoothstep(w * 0.6, w * 1.5, min(d, stem));
    col = mix(col, vec3(0.13, 0.055, 0.06), ink * 0.85);
    vec2 lip = (p.xy - vec2(0.0, uMouth.y)) / vec2(0.066, 0.0165);
    float mouth = (1.0 - smoothstep(0.7, 1.0, dot(lip, lip))) * smoothstep(0.02, 0.12, m1.y);
    vec3 inside = mix(vec3(0.16, 0.02, 0.035), vec3(0.86, 0.3, 0.34), smoothstep(-0.15, -0.55, lip.y) * smoothstep(0.75, 0.45, abs(lip.x)));
    catSoft = mix(catSoft, 0.4, mouth);
    col = mix(col, inside, mouth);
    // Dots where the whiskers grow.
    vec2 dots = (vec2(ax, p.y) - vec2(0.05, uMouth.y + 0.026)) / 0.017;
    vec2 cell = fract(dots) - 0.5;
    float dotted = (1.0 - smoothstep(0.13, 0.22, length(cell))) * step(0.0, dots.x) * step(dots.x, 2.0) * step(0.0, dots.y) * step(dots.y, 2.0);
    return mix(col, col * 0.45, dotted * 0.7 * (1.0 - mouth));
  }
  vec3 catColour() {
    catGlow = 0.0; catSoft = 1.0; catLight = vec3(0.0);
    if (vKind < 0.5) return catFace(catCoat(vRest, vMark, vFur), vRest);
    if (vKind < 1.5) return catEye(vMark.xy, vMark.z, catCoat(vRest, vec4(0.0, 0.0, 0.0, 0.85), vec4(0.0)));
    if (vKind < 2.5) { catSoft = 0.45; return mix(vec3(0.8, 0.28, 0.32), vec3(0.09, 0.05, 0.06), smoothstep(0.5, 0.75, catAt(${COAT + 3}).w)) * (0.8 + 0.3 * vMark.y); }
    if (vKind < 3.5) {
      vec3 fur = catCoat(vRest, vec4(0.0, 0.0, 0.0, 1.0), vec4(0.0));
      float rim = smoothstep(0.62, 0.92, max(abs(vMark.x), vMark.y));
      return mix(vec3(0.88, 0.47, 0.46) * mix(0.62, 1.0, vMark.y), fur, rim);
    }
    if (vKind < 4.5) return vec3(0.96, 0.93, 0.87);
    if (vKind < 5.5) return mix(vec3(0.98, 0.97, 1.0), vMark.x > 1.5 ? vec3(0.62, 0.5, 0.95) : vMark.x > 0.5 ? vec3(0.98, 0.62, 0.72) : vec3(0.98), 0.85) * (0.75 + 0.25 * vMark.y);
    return vec3(1.0, 0.74, 0.16);
  }
`;

export interface CatPaint { material: THREE.MeshStandardMaterial; shadow: THREE.MeshDepthMaterial; texture: THREE.DataTexture; rows: Float32Array }

export function createCatMaterial(count: number, face: Face): CatPaint {
  const rows = new Float32Array(ROW * count * 4);
  const texture = new THREE.DataTexture(rows, ROW, count, THREE.RGBAFormat, THREE.FloatType);
  texture.needsUpdate = true;
  const uniforms = { uCats: { value: texture }, uMouth: { value: face.mouth }, uNose: { value: face.nose } };
  const head = HEAD.replace('uniform highp sampler2D uCats;', 'uniform highp sampler2D uCats; uniform vec3 uMouth;');

  const material = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0 });
  material.name = 'cat';
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${head}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        mat4 catM = catSkin();
        vCat = gl_InstanceID; vRest = position; vMark = catMark; vFur = catFur; vKind = catKind;
        objectNormal = normalize(mat3(catM) * normal);`)
      .replace('#include <begin_vertex>', 'vec3 transformed = (catM * vec4(catShape(position, normal), 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${PAINT}`)
      .replace('#include <color_fragment>', 'diffuseColor.rgb = catColour();')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.1, roughnessFactor, catSoft);')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          vec4 catM1 = catAt(${MOOD + 1}), catC2 = catAt(${COAT + 5});
          // Light catches in the tips of the fur along the outline.
          float catRim = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 2.6) * step(vKind, 0.5);
          diffuseColor.rgb = mix(diffuseColor.rgb, min(diffuseColor.rgb * 1.7 + 0.05, vec3(1.0)), catRim * 0.65);
          totalEmissiveRadiance += catLight * catGlow + diffuseColor.rgb * (catC2.w + catM1.z * (0.6 + 2.0 * catRim));
        }`);
  };
  material.customProgramCacheKey = () => 'cat';

  const shadow = new THREE.MeshDepthMaterial();
  shadow.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${head}`)
      .replace('#include <begin_vertex>', 'vec3 transformed = (catSkin() * vec4(catShape(position, normal), 1.0)).xyz;');
  };
  shadow.customProgramCacheKey = () => 'cat-shadow';
  return { material, shadow, texture, rows };
}

const c = new THREE.Color();
/** Writes a coat into the row of a cat. */
export function writeCoat(rows: Float32Array, cat: number, k: Coat): void {
  let o = (cat * ROW + COAT) * 4;
  for (const [hex, w] of [[k.fur, k.stripes], [k.stripe, k.patches], [k.pale, k.paleness], [k.patch, k.points], [k.eyes, 0]] as const) {
    c.setHex(hex);
    rows[o++] = c.r; rows[o++] = c.g; rows[o++] = c.b; rows[o++] = w;
  }
  rows[o + 3] = k.shine ?? 0;
}
export function writeMoss(rows: Float32Array, cat: number, hex: number): void {
  const o = (cat * ROW + COAT + 5) * 4;
  c.setHex(hex);
  rows[o] = c.r; rows[o + 1] = c.g; rows[o + 2] = c.b;
}
