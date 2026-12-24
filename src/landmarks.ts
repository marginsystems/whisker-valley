/** The landmarks of the valley: what there is to bring down, and which of them still stand. */
import { REMIX } from './remix.config.ts';

const CALLED = REMIX.town.landmarkNames;
/** Their names, and the buildings each one is made of (src/world/town.ts). The floor of the temple lies flat already. */
const NAMES: [string, RegExp][] = [
  [CALLED.cottage, /^house -9,/],
  [CALLED.inn, /^house 11,/],
  [CALLED.stoneHouse, /^house -46,/],
  [CALLED.stoneTower, /^stone tower$/],
  [CALLED.windmill, /^windmill$/],
  [CALLED.bellTower, /^Monument$/],
  [CALLED.temple, /^ruins_(col|lintel|tie)_/],
  [CALLED.chapel, /^Chapel_/],
  [CALLED.crypt, /^Mausoleum$/],
  [CALLED.well, /^Well_/],
  [CALLED.bridge, /^stone_bridge$/],
  [CALLED.standingStones, /^monolith_/],
];
/** With less than this share of its walls left standing, a landmark is down. */
const DOWN = 0.5;
/** This few are left: time to say which, and to show where. */
export const FEW = 3;

export interface Landmark<B> { name: string; buildings: B[]; standing: boolean }

/** How much of a building stands, and how much there was of it, in any one unit (src/chunks.ts measures its surface). */
export interface Measure<B> { whole(b: B): number; standing(b: B): number }

export class Landmarks<B extends { name: string }> {
  readonly all: Landmark<B>[];
  private measure: Measure<B>;
  private whole: Map<Landmark<B>, number>;

  constructor(buildings: B[], measure: Measure<B>) {
    this.measure = measure;
    this.all = NAMES.map(([name, is]) => ({ name, buildings: buildings.filter((b) => is.test(b.name)), standing: true })).filter((l) => l.buildings.length > 0);
    this.whole = new Map(this.all.map((l) => [l, l.buildings.reduce((sum, b) => sum + measure.whole(b), 0)]));
  }

  get left(): Landmark<B>[] { return this.all.filter((l) => l.standing); }

  /** Look again after something broke or was put back. Returns the ones that have come down since the last look. */
  look(): Landmark<B>[] {
    const fallen: Landmark<B>[] = [];
    for (const l of this.all) {
      const standing = l.buildings.reduce((sum, b) => sum + this.measure.standing(b), 0) >= this.whole.get(l)! * DOWN;
      if (l.standing && !standing) fallen.push(l);
      l.standing = standing;
    }
    return fallen;
  }
}
