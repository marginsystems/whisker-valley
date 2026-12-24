import type {
  BounceBox,
  BounceColor,
  BounceGroundGrid,
  BounceLightSource,
  BounceScene,
} from '../three-kit/bounce-light/index.ts';
import type { PlanetId, SkyMood } from '../world/sky.ts';
import { REMIX } from '../remix.config.ts';
import {
  PATHS,
  STREAM,
  STREAM_HALF_WIDTH,
  WATER_RIBBON_HALF_WIDTH,
  pathDistance,
  staticHeightAt,
  streamInfo,
} from '../world/terrain.ts';

export type ValleyBounceTheme = 'meadow' | 'sunset' | 'twilight' | 'mars' | 'aether';

export function resolveValleyBounceTheme(mood: SkyMood, planet: PlanetId): ValleyBounceTheme {
  return planet === 'meadow' ? mood : planet;
}

export const VALLEY_BOUNCE_LANDMARKS = {
  streetlamps: [
    [-6.5, 13.5],
    [-11.5, -8.5],
    [6.5, -23.0],
    [16.5, -7.5],
    [-22.5, 3.5],
  ] as readonly (readonly [number, number])[],
  candles: [
    [21, -2],
    [29, -6],
    [33, 11],
  ] as readonly (readonly [number, number])[],
  waystones: [
    [-3.4, 30],
    [3.6, 28],
    [-3.8, 20],
    [3.6, 17],
    [-4.2, 8],
    [3.4, 5],
  ] as readonly (readonly [number, number])[],
  crystals: [
    [18, -3],
    [13, 3],
    [-5, -5],
    [-19, 3],
    [5, -18],
  ] as readonly (readonly [number, number])[],
  toadstools: REMIX.toadstools.spots as readonly (readonly [number, number])[],
  stargate: {
    x: 25,
    z: -4,
    rotY: -0.42,
    portalOffsetY: 4.35,
  } as const,
  aqueduct: {
    z: -76,
    startX: -52,
    span: 12,
    piers: 9,
    brokenPierIndex: 4,
    bridgeOffsetY: 15.8,
  } as const,
  astrolabePylons: [
    [43, -68],
    [89, -68],
  ] as readonly (readonly [number, number])[],
} as const;

export const VALLEY_BOUNCE_SCENE = {
  bounds: { minX: -72, maxX: 72, minZ: -84, maxZ: 56 } as const,
  groundCols: 73,
  groundRows: 71,
  pageMetres: 10,
  innerCells: 8,
  dirInnerCells: 4,
  heights: [0.45, 1.85, 4.5, 10.0] as readonly [number, number, number, number],
  topFade: [12.0, 20.0] as readonly [number, number],
  maxMemoryBytes: 512 * 1024,
  maxIrradiance: 10.0,
  softening: 1.35,
  surfaceLift: 0.10,
  streetlampHeight: 3.76,
  candleHeight: 0.45,
  waystoneHeight: 1.72,
  crystalHeight: 1.52,
  toadstoolHeight: 1.15,
  meadowArea: { minX: -64, maxX: 64, minZ: -72, maxZ: 48, cellSize: 8 } as const,
  meadowMaxMergeCells: 2,
  meadowMaxElevStep: 1.25,
  streamSampleStep: 4.5,
  pathSampleStep: 5.0,
  ridgeArea: { minX: -72, maxX: 72, minZ: -84, maxZ: 56, cellSize: 4.0 } as const,
  ridgeMinDrop: 1.55,
  ridgeBottomPad: 0.8,
  emitterClearanceXZ: 1.8,
  emitterClearanceY: 0.5,
  autoFloorLift: 0.10,
  autoFloorAlbedo: 0.30,
  autoWallAlbedo: 0.26,
  autoBounceReach: 13.0,
  autoSoftening: 1.75,
} as const;

interface ThemePalette {
  readonly lampColor: BounceColor;
  readonly lampPower: number;
  readonly lampReach: number;
  readonly candleColor: BounceColor;
  readonly candlePower: number;
  readonly candleReach: number;
  readonly stargatePrimary: BounceColor;
  readonly stargateAccent: BounceColor;
  readonly stargatePower: number;
  readonly stargateReach: number;
  readonly waystoneColor: BounceColor;
  readonly waystonePower: number;
  readonly waystoneReach: number;
  readonly aqueductBridgeColor: BounceColor;
  readonly aqueductBridgePower: number;
  readonly aqueductBridgeReach: number;
  readonly crystalColor: BounceColor;
  readonly crystalPower: number;
  readonly crystalReach: number;
  readonly toadstoolColor: BounceColor;
  readonly toadstoolPower: number;
  readonly toadstoolReach: number;
  readonly grassColor: BounceColor;
  readonly grassPowerPerUnit: number;
  readonly grassReach: number;
  readonly pathColor: BounceColor;
  readonly pathPower: number;
  readonly pathReach: number;
  readonly streamColor: BounceColor;
  readonly streamPower: number;
  readonly streamReach: number;
}

const THEME_PALETTES: Record<ValleyBounceTheme, ThemePalette> = {
  meadow: {
    lampColor: [1.0, 0.54, 0.16],
    lampPower: 2.6,
    lampReach: 10.5,
    candleColor: [1.0, 0.48, 0.12],
    candlePower: 0.9,
    candleReach: 4.5,
    stargatePrimary: [0.14, 0.74, 1.0],
    stargateAccent: [0.62, 0.22, 1.0],
    stargatePower: 18.5,
    stargateReach: 21.5,
    waystoneColor: [0.20, 0.80, 1.0],
    waystonePower: 2.2,
    waystoneReach: 8.2,
    aqueductBridgeColor: [0.22, 0.80, 1.0],
    aqueductBridgePower: 16.0,
    aqueductBridgeReach: 24.0,
    crystalColor: [0.84, 0.26, 1.0],
    crystalPower: 4.4,
    crystalReach: 10.5,
    toadstoolColor: [1.0, 0.38, 0.54],
    toadstoolPower: 3.4,
    toadstoolReach: 8.8,
    grassColor: [0.38, 0.84, 0.18],
    grassPowerPerUnit: 1.32,
    grassReach: 14.5,
    pathColor: [0.94, 0.72, 0.36],
    pathPower: 4.5,
    pathReach: 11.0,
    streamColor: [0.10, 0.84, 0.92],
    streamPower: 9.2,
    streamReach: 14.0,
  },
  sunset: {
    lampColor: [1.0, 0.52, 0.14],
    lampPower: 7.4,
    lampReach: 13.5,
    candleColor: [1.0, 0.46, 0.10],
    candlePower: 1.5,
    candleReach: 4.8,
    stargatePrimary: [0.16, 0.72, 1.0],
    stargateAccent: [0.66, 0.22, 1.0],
    stargatePower: 20.5,
    stargateReach: 22.0,
    waystoneColor: [0.22, 0.82, 1.0],
    waystonePower: 3.0,
    waystoneReach: 9.0,
    aqueductBridgeColor: [0.26, 0.80, 1.0],
    aqueductBridgePower: 17.5,
    aqueductBridgeReach: 25.0,
    crystalColor: [0.86, 0.26, 1.0],
    crystalPower: 5.4,
    crystalReach: 11.5,
    toadstoolColor: [1.0, 0.38, 0.52],
    toadstoolPower: 4.0,
    toadstoolReach: 9.2,
    grassColor: [0.86, 0.54, 0.18],
    grassPowerPerUnit: 0.78,
    grassReach: 13.5,
    pathColor: [1.0, 0.56, 0.24],
    pathPower: 3.2,
    pathReach: 10.5,
    streamColor: [0.52, 0.72, 0.66],
    streamPower: 5.8,
    streamReach: 12.5,
  },
  twilight: {
    lampColor: [1.0, 0.48, 0.10],
    lampPower: 13.8,
    lampReach: 14.5,
    candleColor: [1.0, 0.44, 0.10],
    candlePower: 1.8,
    candleReach: 4.8,
    stargatePrimary: [0.12, 0.74, 1.0],
    stargateAccent: [0.66, 0.20, 1.0],
    stargatePower: 24.5,
    stargateReach: 23.5,
    waystoneColor: [0.22, 0.84, 1.0],
    waystonePower: 4.4,
    waystoneReach: 10.2,
    aqueductBridgeColor: [0.24, 0.82, 1.0],
    aqueductBridgePower: 19.5,
    aqueductBridgeReach: 26.0,
    crystalColor: [0.90, 0.24, 1.0],
    crystalPower: 7.4,
    crystalReach: 12.8,
    toadstoolColor: [1.0, 0.36, 0.56],
    toadstoolPower: 5.2,
    toadstoolReach: 10.8,
    grassColor: [0.14, 0.24, 0.44],
    grassPowerPerUnit: 0.055,
    grassReach: 10.0,
    pathColor: [0.20, 0.24, 0.38],
    pathPower: 0.24,
    pathReach: 8.0,
    streamColor: [0.10, 0.48, 0.78],
    streamPower: 1.35,
    streamReach: 10.5,
  },
  mars: {
    lampColor: [1.0, 0.46, 0.14],
    lampPower: 7.2,
    lampReach: 13.5,
    candleColor: [1.0, 0.44, 0.12],
    candlePower: 1.6,
    candleReach: 4.8,
    stargatePrimary: [1.0, 0.46, 0.14],
    stargateAccent: [1.0, 0.74, 0.22],
    stargatePower: 20.5,
    stargateReach: 22.0,
    waystoneColor: [1.0, 0.56, 0.16],
    waystonePower: 3.2,
    waystoneReach: 9.2,
    aqueductBridgeColor: [1.0, 0.54, 0.14],
    aqueductBridgePower: 17.5,
    aqueductBridgeReach: 25.0,
    crystalColor: [1.0, 0.38, 0.72],
    crystalPower: 5.4,
    crystalReach: 11.5,
    toadstoolColor: [1.0, 0.44, 0.14],
    toadstoolPower: 4.2,
    toadstoolReach: 9.4,
    grassColor: [0.94, 0.38, 0.14],
    grassPowerPerUnit: 1.05,
    grassReach: 14.0,
    pathColor: [0.98, 0.48, 0.22],
    pathPower: 3.8,
    pathReach: 10.5,
    streamColor: [0.90, 0.44, 0.20],
    streamPower: 5.2,
    streamReach: 12.0,
  },
  aether: {
    lampColor: [1.0, 0.62, 0.26],
    lampPower: 9.8,
    lampReach: 14.5,
    candleColor: [1.0, 0.54, 0.20],
    candlePower: 1.8,
    candleReach: 5.0,
    stargatePrimary: [0.18, 0.92, 1.0],
    stargateAccent: [0.88, 0.24, 1.0],
    stargatePower: 24.5,
    stargateReach: 23.5,
    waystoneColor: [0.82, 0.32, 1.0],
    waystonePower: 4.6,
    waystoneReach: 10.8,
    aqueductBridgeColor: [0.82, 0.34, 1.0],
    aqueductBridgePower: 19.5,
    aqueductBridgeReach: 26.0,
    crystalColor: [0.92, 0.26, 1.0],
    crystalPower: 7.6,
    crystalReach: 13.0,
    toadstoolColor: [0.20, 0.90, 1.0],
    toadstoolPower: 5.4,
    toadstoolReach: 11.0,
    grassColor: [0.16, 0.70, 0.88],
    grassPowerPerUnit: 0.38,
    grassReach: 12.5,
    pathColor: [0.30, 0.50, 0.84],
    pathPower: 1.45,
    pathReach: 9.5,
    streamColor: [0.18, 0.92, 1.0],
    streamPower: 4.6,
    streamReach: 12.5,
  },
};

export interface ValleyBounceSceneOptions {
  readonly mood?: SkyMood;
  readonly planet?: PlanetId;
  readonly theme?: ValleyBounceTheme;
  readonly crystalAlive?: readonly boolean[];
  readonly getHeight?: (x: number, z: number) => number;
}

function defaultGroundHeight(x: number, z: number): number {
  const h = staticHeightAt(x, z);
  const s = streamInfo(x, z);
  return s.d <= WATER_RIBBON_HALF_WIDTH && s.level > h ? s.level : h;
}

function buildGroundGrid(getHeight: (x: number, z: number) => number): BounceGroundGrid {
  const { minX, maxX, minZ, maxZ } = VALLEY_BOUNCE_SCENE.bounds;
  const cols = VALLEY_BOUNCE_SCENE.groundCols;
  const rows = VALLEY_BOUNCE_SCENE.groundRows;
  const spanX = maxX - minX;
  const spanZ = maxZ - minZ;
  const heights = new Float32Array(cols * rows);
  for (let row = 0; row < rows; row += 1) {
    const wz = minZ + (row / (rows - 1)) * spanZ;
    for (let col = 0; col < cols; col += 1) {
      const wx = minX + (col / (cols - 1)) * spanX;
      heights[row * cols + col] = getHeight(wx, wz);
    }
  }
  return { minX, minZ, spanX, spanZ, cols, rows, heights };
}

function collectAqueductBlockers(
  getHeight: (x: number, z: number) => number,
  blockers: BounceBox[],
): void {
  const { z: aqZ, startX, span, piers, brokenPierIndex } = VALLEY_BOUNCE_LANDMARKS.aqueduct;
  for (let i = 0; i < piers; i += 1) {
    const px = startX + i * span;
    const gy = getHeight(px, aqZ);
    const broken = i === brokenPierIndex;
    const h = broken ? 8 : 19;
    // Stepped stone plinth abutting the terrain below and pier shaft above (zero gap).
    blockers.push({
      minX: px - 1.7,
      maxX: px + 1.7,
      minY: gy - 1.7,
      maxY: gy + 0.5,
      minZ: aqZ - 2.0,
      maxZ: aqZ + 2.0,
    });
    // Solid fluted pier shaft overlapping the plinth cleanly.
    blockers.push({
      minX: px - 1.2,
      maxX: px + 1.2,
      minY: gy - 1.8,
      maxY: gy + h - 1.8,
      minZ: aqZ - 1.55,
      maxZ: aqZ + 1.55,
    });
    if (i < piers - 1 && i !== brokenPierIndex - 1 && i !== brokenPierIndex) {
      const nextY = getHeight(px + span, aqZ);
      const topY = Math.max(gy, nextY) + 16.0;
      // Continuous overhead channel deck overlapping flanking piers (zero gap).
      blockers.push({
        minX: px - 0.2,
        maxX: px + span + 0.2,
        minY: topY - 0.9,
        maxY: topY + 1.7,
        minZ: aqZ - 1.6,
        maxZ: aqZ + 1.6,
      });
    }
  }
}

function collectStargateBlockers(
  getHeight: (x: number, z: number) => number,
  blockers: BounceBox[],
): void {
  const { x: cx, z: cz, rotY, portalOffsetY } = VALLEY_BOUNCE_LANDMARKS.stargate;
  const ruinsY = getHeight(cx, cz);
  const centerY = ruinsY + portalOffsetY;
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  const toWorld = (lx: number, lz: number): readonly [number, number] => [
    cx + lx * cos + lz * sin,
    cz - lx * sin + lz * cos,
  ];

  // Stepped stone plinth beneath the open Stargate aperture, segmented along the gate axis with overlap (zero gap).
  const plinthMinY = ruinsY - 0.6;
  const plinthMaxY = centerY - 2.8;
  const plinthSegs = 4;
  const halfPlinth = 2.8;
  for (let i = 0; i < plinthSegs; i += 1) {
    const u0 = -halfPlinth + (i / plinthSegs) * (halfPlinth * 2);
    const u1 = -halfPlinth + ((i + 1) / plinthSegs) * (halfPlinth * 2);
    const um = (u0 + u1) * 0.5;
    const [wx, wz] = toWorld(um, 0);
    const segHalf = (halfPlinth * 2) / plinthSegs * 0.58;
    blockers.push({
      minX: wx - segHalf - 0.35,
      maxX: wx + segHalf + 0.35,
      minY: plinthMinY,
      maxY: plinthMaxY,
      minZ: wz - segHalf - 0.35,
      maxZ: wz + segHalf + 0.35,
    });
  }

  // Left and right outer stone ring piers abutting the plinth below and crown above, leaving the portal aperture open.
  const pierBottomY = plinthMaxY;
  const pierTopY = centerY + 2.85;
  for (const side of [-1, 1] as const) {
    const [px, pz] = toWorld(side * 3.25, 0);
    blockers.push({
      minX: px - 0.48,
      maxX: px + 0.48,
      minY: pierBottomY,
      maxY: pierTopY,
      minZ: pz - 0.56,
      maxZ: pz + 0.56,
    });
  }

  // Carved stone arch crown spanning atop both piers (zero gap).
  const crownBottomY = pierTopY;
  const crownTopY = centerY + 3.65;
  for (let i = 0; i < plinthSegs; i += 1) {
    const u0 = -3.3 + (i / plinthSegs) * 6.6;
    const u1 = -3.3 + ((i + 1) / plinthSegs) * 6.6;
    const um = (u0 + u1) * 0.5;
    const [wx, wz] = toWorld(um, 0);
    const segHalf = (6.6 / plinthSegs) * 0.58;
    blockers.push({
      minX: wx - segHalf - 0.25,
      maxX: wx + segHalf + 0.25,
      minY: crownBottomY,
      maxY: crownTopY,
      minZ: wz - segHalf - 0.25,
      maxZ: wz + segHalf + 0.25,
    });
  }
}

function collectAstrolabeBlockers(
  getHeight: (x: number, z: number) => number,
  blockers: BounceBox[],
): void {
  for (const [px, pz] of VALLEY_BOUNCE_LANDMARKS.astrolabePylons) {
    const gy = getHeight(px, pz);
    blockers.push({
      minX: px - 2.6,
      maxX: px + 2.6,
      minY: gy - 1.0,
      maxY: 36.2,
      minZ: pz - 2.6,
      maxZ: pz + 2.6,
    });
  }
}

function collectTerrainRidgeBlockers(
  getHeight: (x: number, z: number) => number,
  emitterSpots: readonly (readonly [number, number, number])[],
  blockers: BounceBox[],
): void {
  const { minX, maxX, minZ, maxZ, cellSize } = VALLEY_BOUNCE_SCENE.ridgeArea;
  const cols = Math.floor((maxX - minX) / cellSize);
  const rows = Math.floor((maxZ - minZ) / cellSize);
  const clearXZ = VALLEY_BOUNCE_SCENE.emitterClearanceXZ;
  const clearY = VALLEY_BOUNCE_SCENE.emitterClearanceY;

  for (let row = 0; row < rows; row += 1) {
    const z0 = minZ + row * cellSize;
    const cz = z0 + cellSize * 0.5;
    for (let col = 0; col < cols; col += 1) {
      const x0 = minX + col * cellSize;
      const cx = x0 + cellSize * 0.5;
      const h = getHeight(cx, cz);
      const minNeighbor = Math.min(
        getHeight(cx + cellSize, cz),
        getHeight(cx - cellSize, cz),
        getHeight(cx, cz + cellSize),
        getHeight(cx, cz - cellSize),
      );
      if (h - minNeighbor < VALLEY_BOUNCE_SCENE.ridgeMinDrop) continue;
      let maxY = h;
      const minY = minNeighbor - VALLEY_BOUNCE_SCENE.ridgeBottomPad;
      for (const [ex, ey, ez] of emitterSpots) {
        if (
          ex >= x0 - clearXZ &&
          ex <= x0 + cellSize + clearXZ &&
          ez >= z0 - clearXZ &&
          ez <= z0 + cellSize + clearXZ
        ) {
          maxY = Math.min(maxY, ey - clearY);
        }
      }
      if (maxY <= minY + 0.25) continue;
      blockers.push({
        minX: x0,
        maxX: x0 + cellSize,
        minY,
        maxY,
        minZ: z0,
        maxZ: z0 + cellSize,
      });
    }
  }
}

function collectLandmarkLights(
  palette: ThemePalette,
  getHeight: (x: number, z: number) => number,
  crystalAlive: readonly boolean[] | undefined,
  lights: BounceLightSource[],
  emitterSpots: (readonly [number, number, number])[],
): void {
  // 5 Indestructible Gothic streetlamps.
  for (const [lx, lz] of VALLEY_BOUNCE_LANDMARKS.streetlamps) {
    const ly = getHeight(lx, lz) + VALLEY_BOUNCE_SCENE.streetlampHeight;
    emitterSpots.push([lx, ly, lz]);
    lights.push({
      kind: 'point',
      position: [lx, ly, lz],
      color: palette.lampColor,
      power: palette.lampPower,
      reach: palette.lampReach,
    });
  }

  // 3 Indestructible candle clusters.
  for (const [cx, cz] of VALLEY_BOUNCE_LANDMARKS.candles) {
    const cy = getHeight(cx, cz) + VALLEY_BOUNCE_SCENE.candleHeight;
    emitterSpots.push([cx, cy, cz]);
    lights.push({
      kind: 'point',
      position: [cx, cy, cz],
      color: palette.candleColor,
      power: palette.candlePower,
      reach: palette.candleReach,
    });
  }

  // Indestructible Ancient Dimensional Stargate portal (front + back aperture rects + violet accent rim).
  {
    const { x: sx, z: sz, rotY, portalOffsetY } = VALLEY_BOUNCE_LANDMARKS.stargate;
    const sy = getHeight(sx, sz) + portalOffsetY;
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    // Front normal points along Three.js local +Z: (sin(rotY), 0, cos(rotY)).
    const fnx = sin;
    const fnz = cos;
    // Local +X across the portal aperture: (cos(rotY), 0, -sin(rotY)).
    const ux = cos * 3.6;
    const uz = -sin * 3.6;
    emitterSpots.push([sx, sy, sz]);
    for (const dir of [1, -1] as const) {
      lights.push({
        kind: 'rect',
        center: [sx + fnx * 0.65 * dir, sy - 0.3, sz + fnz * 0.65 * dir],
        axisU: [ux, 0, uz],
        axisV: [0, 4.2, 0],
        color: palette.stargatePrimary,
        power: palette.stargatePower * 0.78,
        reach: palette.stargateReach,
        samplesU: 2,
        samplesV: 2,
        facing: {
          normal: [fnx * dir, 0, fnz * dir],
          frontBias: 0.25,
          backCutoff: -0.35,
        },
      });
    }
    lights.push({
      kind: 'point',
      position: [sx, sy + 0.55, sz],
      color: palette.stargateAccent,
      power: palette.stargatePower * 0.44,
      reach: palette.stargateReach * 0.88,
    });
  }

  // 6 Indestructible path waystone prisms.
  for (const [wx, wz] of VALLEY_BOUNCE_LANDMARKS.waystones) {
    const wy = getHeight(wx, wz) + VALLEY_BOUNCE_SCENE.waystoneHeight;
    emitterSpots.push([wx, wy, wz]);
    lights.push({
      kind: 'point',
      position: [wx, wy, wz],
      color: palette.waystoneColor,
      power: palette.waystonePower,
      reach: palette.waystoneReach,
    });
  }

  // Aqueduct crystal energy bridge spanning the shattered central arch gap.
  {
    const { z: aqZ, startX, span, brokenPierIndex, bridgeOffsetY } = VALLEY_BOUNCE_LANDMARKS.aqueduct;
    const gapX = startX + brokenPierIndex * span;
    const gapY = getHeight(gapX, aqZ) + bridgeOffsetY;
    emitterSpots.push([gapX, gapY, aqZ]);
    lights.push({
      kind: 'line',
      start: [gapX - 10.5, gapY, aqZ],
      end: [gapX + 10.5, gapY, aqZ],
      color: palette.aqueductBridgeColor,
      power: palette.aqueductBridgePower,
      reach: palette.aqueductBridgeReach,
      samples: 5,
    });
  }

  // 5 Volatile Arcane Mana Crystals driven by live crystalAlive state.
  VALLEY_BOUNCE_LANDMARKS.crystals.forEach(([cx, cz], idx) => {
    const alive = crystalAlive === undefined ? true : crystalAlive[idx] !== false;
    if (!alive) return;
    const cy = getHeight(cx, cz) + VALLEY_BOUNCE_SCENE.crystalHeight;
    emitterSpots.push([cx, cy, cz]);
    lights.push({
      kind: 'point',
      position: [cx, cy, cz],
      color: palette.crystalColor,
      power: palette.crystalPower,
      reach: palette.crystalReach,
    });
  });

  // 3 Giant Enchanted Fairy Toadstools.
  for (const [tx, tz] of VALLEY_BOUNCE_LANDMARKS.toadstools) {
    const ty = getHeight(tx, tz) + VALLEY_BOUNCE_SCENE.toadstoolHeight;
    emitterSpots.push([tx, ty, tz]);
    lights.push({
      kind: 'point',
      position: [tx, ty, tz],
      color: palette.toadstoolColor,
      power: palette.toadstoolPower,
      reach: palette.toadstoolReach,
    });
  }
}

function insideCore(x: number, z: number): boolean {
  const { minX, maxX, minZ, maxZ } = VALLEY_BOUNCE_SCENE.meadowArea;
  return x >= minX && x <= maxX && z >= minZ && z <= maxZ;
}

function collectSurfaceRadiosityLights(
  palette: ThemePalette,
  getHeight: (x: number, z: number) => number,
  lights: BounceLightSource[],
): void {
  const lift = VALLEY_BOUNCE_SCENE.surfaceLift;
  const upwardFacing = {
    normal: [0, 1, 0] as const,
    frontBias: 0.14,
    backCutoff: -0.10,
  };

  // 1. Sunlit meadow grass upward radiosity (merged grid over the playable valley core).
  const { minX, maxX, minZ, maxZ, cellSize } = VALLEY_BOUNCE_SCENE.meadowArea;
  const cols = Math.floor((maxX - minX) / cellSize);
  const rows = Math.floor((maxZ - minZ) / cellSize);
  const heights: (number | null)[] = Array.from({ length: cols * rows }, () => null);
  for (let row = 0; row < rows; row += 1) {
    const cz = minZ + (row + 0.5) * cellSize;
    for (let col = 0; col < cols; col += 1) {
      const cx = minX + (col + 0.5) * cellSize;
      if (streamInfo(cx, cz).d < STREAM_HALF_WIDTH + 0.6) continue;
      if (pathDistance(cx, cz) < 1.15) continue;
      heights[row * cols + col] = getHeight(cx, cz);
    }
  }

  const used = new Uint8Array(cols * rows);
  const maxSpan = VALLEY_BOUNCE_SCENE.meadowMaxMergeCells;
  const maxStep = VALLEY_BOUNCE_SCENE.meadowMaxElevStep;

  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const idx = row * cols + col;
      if (used[idx] === 1) continue;
      const seedY = heights[idx];
      if (seedY === null || seedY === undefined) continue;

      let width = 1;
      while (width < maxSpan && col + width < cols) {
        const nIdx = row * cols + (col + width);
        const ny = heights[nIdx];
        if (used[nIdx] === 1 || ny === null || ny === undefined || Math.abs(ny - seedY) > maxStep) break;
        width += 1;
      }

      let depthSpan = 1;
      while (depthSpan < maxSpan && row + depthSpan < rows) {
        let rowOk = true;
        for (let dx = 0; dx < width; dx += 1) {
          const nIdx = (row + depthSpan) * cols + (col + dx);
          const ny = heights[nIdx];
          if (used[nIdx] === 1 || ny === null || ny === undefined || Math.abs(ny - seedY) > maxStep) {
            rowOk = false;
            break;
          }
        }
        if (!rowOk) break;
        depthSpan += 1;
      }

      let sumY = 0;
      const count = width * depthSpan;
      for (let dz = 0; dz < depthSpan; dz += 1) {
        for (let dx = 0; dx < width; dx += 1) {
          const cIdx = (row + dz) * cols + (col + dx);
          used[cIdx] = 1;
          sumY += heights[cIdx] ?? seedY;
        }
      }

      const avgY = sumY / count;
      const spanX = width * cellSize;
      const spanZ = depthSpan * cellSize;
      const rootArea = Math.sqrt(spanX * spanZ);
      const centerX = minX + (col + width * 0.5) * cellSize;
      const centerZ = minZ + (row + depthSpan * 0.5) * cellSize;

      lights.push({
        kind: 'rect',
        center: [centerX, avgY + lift, centerZ],
        axisU: [spanX, 0, 0],
        axisV: [0, 0, spanZ],
        color: palette.grassColor,
        power: rootArea * palette.grassPowerPerUnit,
        reach: palette.grassReach,
        samplesU: 2,
        samplesV: 2,
        facing: upwardFacing,
      });
    }
  }

  // 2. Packed dirt path upward radiosity patches sampled along PATHS inside the playable valley core.
  let pathCarry = 0;
  for (const path of PATHS) {
    pathCarry = VALLEY_BOUNCE_SCENE.pathSampleStep * 0.5;
    for (let i = 1; i < path.length; i += 1) {
      const a = path[i - 1]!;
      const b = path[i]!;
      const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (segLen < 1e-4) continue;
      pathCarry += segLen;
      if (pathCarry < VALLEY_BOUNCE_SCENE.pathSampleStep) continue;
      pathCarry = 0;
      const mx = (a[0] + b[0]) * 0.5;
      const mz = (a[1] + b[1]) * 0.5;
      if (!insideCore(mx, mz)) continue;
      if (streamInfo(mx, mz).d < STREAM_HALF_WIDTH + 1.2) continue;
      const tx = (b[0] - a[0]) / segLen;
      const tz = (b[1] - a[1]) / segLen;
      const my = getHeight(mx, mz);
      lights.push({
        kind: 'rect',
        center: [mx, my + lift, mz],
        axisU: [tx * 3.8, 0, tz * 3.8],
        axisV: [-tz * 2.2, 0, tx * 2.2],
        color: palette.pathColor,
        power: palette.pathPower,
        reach: palette.pathReach,
        samplesU: 2,
        samplesV: 1,
        facing: upwardFacing,
      });
    }
  }

  // 3. Turquoise stream upward radiosity patches sampled along STREAM inside the playable valley core.
  let streamCarry = VALLEY_BOUNCE_SCENE.streamSampleStep * 0.5;
  for (let i = 1; i < STREAM.length; i += 1) {
    const a = STREAM[i - 1]!;
    const b = STREAM[i]!;
    const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (segLen < 1e-4) continue;
    streamCarry += segLen;
    if (streamCarry < VALLEY_BOUNCE_SCENE.streamSampleStep) continue;
    streamCarry = 0;
    const mx = (a[0] + b[0]) * 0.5;
    const mz = (a[1] + b[1]) * 0.5;
    if (!insideCore(mx, mz)) continue;
    const tx = (b[0] - a[0]) / segLen;
    const tz = (b[1] - a[1]) / segLen;
    const waterY = Math.max(getHeight(mx, mz), streamInfo(mx, mz).level);
    lights.push({
      kind: 'rect',
      center: [mx, waterY + lift, mz],
      axisU: [tx * 4.4, 0, tz * 4.4],
      axisV: [-tz * (STREAM_HALF_WIDTH * 1.9), 0, tx * (STREAM_HALF_WIDTH * 1.9)],
      color: palette.streamColor,
      power: palette.streamPower,
      reach: palette.streamReach,
      samplesU: 2,
      samplesV: 2,
      facing: upwardFacing,
    });
  }
}

export function buildValleyBounceScene(options: ValleyBounceSceneOptions = {}): BounceScene {
  const theme: ValleyBounceTheme =
    options.theme ?? resolveValleyBounceTheme(options.mood ?? 'meadow', options.planet ?? 'meadow');
  const palette = THEME_PALETTES[theme];
  const getHeight = options.getHeight ?? defaultGroundHeight;

  const ground = buildGroundGrid(getHeight);
  const blockers: BounceBox[] = [];
  const lights: BounceLightSource[] = [];
  const emitterSpots: (readonly [number, number, number])[] = [];

  collectLandmarkLights(palette, getHeight, options.crystalAlive, lights, emitterSpots);
  collectSurfaceRadiosityLights(palette, getHeight, lights);

  // Indestructible-only blockers (zero destructible buildings/props so carving never leaves stale shadows).
  collectAqueductBlockers(getHeight, blockers);
  collectStargateBlockers(getHeight, blockers);
  collectAstrolabeBlockers(getHeight, blockers);
  collectTerrainRidgeBlockers(getHeight, emitterSpots, blockers);

  return {
    lights,
    blockers,
    settings: {
      bounds: VALLEY_BOUNCE_SCENE.bounds,
      ground,
      pageMetres: VALLEY_BOUNCE_SCENE.pageMetres,
      innerCells: VALLEY_BOUNCE_SCENE.innerCells,
      dirInnerCells: VALLEY_BOUNCE_SCENE.dirInnerCells,
      heights: VALLEY_BOUNCE_SCENE.heights,
      topFade: VALLEY_BOUNCE_SCENE.topFade,
      maxMemoryBytes: VALLEY_BOUNCE_SCENE.maxMemoryBytes,
      maxIrradiance: VALLEY_BOUNCE_SCENE.maxIrradiance,
      softening: VALLEY_BOUNCE_SCENE.softening,
      includeAutoBounce: true,
      autoBounce: {
        floorLift: VALLEY_BOUNCE_SCENE.autoFloorLift,
        floorAlbedo: VALLEY_BOUNCE_SCENE.autoFloorAlbedo,
        wallAlbedo: VALLEY_BOUNCE_SCENE.autoWallAlbedo,
        bounceReach: VALLEY_BOUNCE_SCENE.autoBounceReach,
        softening: VALLEY_BOUNCE_SCENE.autoSoftening,
      },
    },
  };
}
