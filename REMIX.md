# Remix Whisker Valley

Whisker Valley is a sandbox in a storybook valley: the player walks around as a wizard and casts seven spells that cut, burn and blow up twelve landmarks, send fourteen cats flying (they land on their feet) and wake a giant cat with moss on its back. When all twelve landmarks are down, the game says "The valley is yours" and a black hole leads to the next of three worlds; there is no way to lose. It is itself a remix of [Wizard](https://github.com/marginsystems/wizard-game). It is built with TypeScript, Vite, Three.js and Rapier physics, and played with mouse and keys or by touch.

## Start here

Node 22.12 or newer. No key, no Blender and no other download is needed.

```bash
npm ci            # also copies the hand tracking files into public/mediapipe
npm run dev       # http://localhost:8793
npm test          # must stay green
npm run build     # type check, then the finished game in dist/ (a warning about large chunks is normal)
```

To publish, follow `https://openwebarcade.com/games/whisker-valley/remix.md`. Your `source_url` is your own copy.

## Change the numbers

They are all in `src/remix.config.ts`, with the unit and a sensible range next to each. Change values, never delete keys. The most fun ones:

| Value | What a player notices | Range |
| --- | --- | --- |
| `player.walkSpeed`, `player.runSpeed` | How fast the wizard is, in metres a second | 2 to 10, 4 to 16 |
| `player.jumpSpeed`, `player.gravity` | How high and how floaty a jump is | 5 to 20, 8 to 40 |
| `player.robeColor`, `player.hatColor`, `player.hatBandColor` | The clothes; red, green, blue | 0 to 1 each |
| `spells.cleave`, `spells.fireball`, `spells.push`, `spells.meteor`, `spells.zenith`, `spells.bolt`, `spells.blackhole` | `name`, `colour` and `cooldown` (seconds) of each spell | cooldown 0.1 to 5 |
| `spellPower.fireballSpeed`, `spellPower.fireballRadius`, `spellPower.pushRange`, `spellPower.meteorRadius`, `spellPower.zenithRadius` | Speed, reach and size of the blasts | in the config |
| `cats.spots`, `cats.goldenOne` | How many cats, where, and which one is golden | 1 to 30 spots; golden one: counted from 0, -1 for none |
| `cats.coats`, `cats.goldenColor` | The coats: colors, stripes, patches, pale parts, dark points, eyes | hex, and 0 to 1 |
| `cats.walkSpeed`, `cats.fleeSpeed`, `cats.shornFleeSpeed`, `cats.scareDistance`, `cats.scareDistanceRunning`, `cats.regrowSeconds` | How fast and how shy they are, how long a haircut lasts | in the config |
| `cats.shearedText`, `cats.goldenText` | The words when one gets a haircut or the golden one is hit | short |
| `chickens.spots`, `slimes.spots`, `jellyfish.spots`, `bunnies.spots` | The other animals: one for each spot | 1 to 20 |
| `giantCat.health`, `giantCat.walkSpeed`, `giantCat.slamReach`, `giantCat.slamPause` | How tough and fast the giant cat is, how far and how often it hits | 1 to 9, 1 to 8, 6 to 20, 0.5 to 8 |
| `giantCat.spot`, `giantCat.facing`, `giantCat.size`, `giantCat.wakeDistance` | Where and which way it sleeps, how large it is, how lightly it sleeps | size 2 to 6, distance 7 to 40 |
| `giantCat.name`, `giantCat.wakeText`, `giantCat.fallText`, `giantCat.asleepText` | Its name over the bar, its two lines, and the hint beside it while it sleeps | short |
| `toadstools.spots`, `toadstools.launchSpeed`, `toadstools.text` | The jumping mushrooms | 1 to 8 spots, 10 to 35 |
| `crystals.respawnSeconds`, `town.propRespawnSeconds` | When crystals, barrels and crates are back | 5 to 120, 3 to 120 |
| `worlds.meadow`, `worlds.mars`, `worlds.aether` | `name`, `gravity`, soil and label colors, and `fur`, `stripe` and `moss` of the giant cat in each world | gravity 0.3 to 1.5 |
| `town.roofColors`, `town.landmarkNames`, `town.allDownText` | Roofs, the names of the twelve landmarks, the last line | hex, short |
| `sound.master`, `sound.music`, `sound.ambience` | Loudness | 0 to 1 |

## Change what things are

The cats have files of their own, see below. Everything else alive is built from simple shapes in `src/world/creatures.ts`. One unit is a metre, y is up, models face +z, and y = 0 of a `root` is the ground under it.

| Thing | Look | What the animation needs | Sound in `src/audio.ts` |
| --- | --- | --- | --- |
| Cats | `buildCatModel` in `src/world/cat-model.ts` | see "The cats" | `meow`, `shearPoof` |
| Giant cat | the same, with the shape `GIANT_CAT` | `src/world/giant-cat.ts` | `giantHiss`, `giantGrowl`, `giantHurt`, `giantYowl`, `giantStomp`, `giantStep`, `purr` |
| Chickens | `spawnChickens` | `root`, `head`, `leftWing`, `rightWing` (turn on z) | `chickenCluck` |
| Slimes | `spawnMarsSlimes` | `body` (gets squashed) in `root` | `slimeBloop` |
| Jellyfish, bunnies | `spawnAetherLife` | `bell` and `tentacles`; `ears` | `slimeBloop` |
| Mushrooms, crystals | `spawnToadstools`, `spawnCrystals` | `cap`; `gem` and `halo` | `boing`, `crystalNova` |

- **The wizard**: `Player.load` in `src/player.ts` loads `public/assets/character.glb`, scales it to 1.8 m and plays the clips named there. The hat is in `dressUp`, the staff in `buildStylizedStaff` in `src/fp-staff.ts`. Keep the bones and clips; swapping what hangs on `DEF-head` and `DEF-hand` is the easy way to a new hero.
- **Spells**: one method each in `src/spells.ts` (`cleave`, `fireball`, `push`, `meteor`, `zenith`, `bolt`, `blackhole`). Their glow on the staff is `SPELL_HEX` in `src/player.ts` and `SPELL_GLOW` in `src/fp-staff.ts`, their icons are `ICONS` in `src/hud.ts`. The keys in the code (`fireball` and so on) stay; only the names change.
- **Barrels, crates, scarecrows**: `placeDestructibles` in `src/destructibles.ts` says what stands where. The names are pieces of the files in `public/assets/props/`.
- **Buildings**: `HOUSES`, `buildWindmill`, `stoneTower` and `buildTown` in `src/world/town.ts`. `src/landmarks.ts` finds each landmark by the name of its building, so keep those names, or change both.
- **A model of your own**: put a `.glb` with plain meshes (no skeleton) in `public/assets/props/`, add a line for it to `loadKits` in `src/main.ts`, and `piece(kit, 'Name of the top node')` gives you the object. Origin at the feet, facing +z, in metres. Keep it under 2 MB and 20,000 triangles.

### The cats

Every cat, small or giant, is one soft skin with 26 bones. No picture and no model file is behind it.

| File | What it does |
| --- | --- |
| `src/world/cat-model.ts` | The body. `shapesOf` lists the balls and limbs that the skin is drawn around; a `CatShape` says how round the body is, how large head, cheeks, ears and eyes are, how thick legs and tail. `SMALL_CAT` and `GIANT_CAT` are the two shapes. |
| `src/world/cat-material.ts` | The coat, painted in the shader: stripes, patches, pale parts, eyes with lids, the mouth, moss. A `Coat` is one entry of `cats.coats`. |
| `src/world/cat.ts` | The movement. `POSES` holds each pose as a few numbers. `Cat.go(pose)` swings a cat there on springs, so nothing ever jumps, and `pace` makes it walk or run with its paws planted. `CatPack` draws all cats of one shape in one draw call. |
| `src/world/meadow-cats.ts` | What the small cats do: sit, wash, doze, stroll, flee, tumble, land. |
| `src/world/giant-cat.ts` | The giant one: asleep, awake, on the prowl, a swipe, hit, beaten, on the way home. |

To add a pose, add an entry to `POSES` and pass it to `go`. The names of the numbers are in `KEYS` at the top of `src/world/cat.ts`; what is left out stays at rest. Keep the numbers of the bones in `BONE`: the skin hangs on them.

### Example: turn the cats into foxes

1. In `src/world/cat-model.ts` change the shape of the small ones: larger ears, a brush of a tail, a slimmer body.

```ts
export const SMALL_CAT: CatShape = { body: 0.92, head: 0.94, cheeks: 1.15, ears: 1.3, eyes: 0.85, legs: 0.9, tail: 2, grain: 1.13, flowers: 0, pads: 1 };
```

2. In `src/remix.config.ts` replace the list `cats.coats`. `points` runs the stripe color down the legs and into ears and tail.

```ts
    coats: [
      { fur: 0xc9581c, stripe: 0x2a1713, pale: 0xfff4e6, patch: 0xffffff, eyes: 0xe0a02c, stripes: 0, patches: 0, paleness: 1, points: 0.8 },
      { fur: 0xb8b4b0, stripe: 0x3a3c44, pale: 0xffffff, patch: 0xffffff, eyes: 0x8fc4e8, stripes: 0, patches: 0, paleness: 1, points: 0.6 },
    ],
```

3. In `src/audio.ts` replace the whole method `meow` with a bark (keep the name, others call it):

```ts
  meow(panicked = false, at?: THREE.Vector3, pitch = 1): void {
    const p = pitch * (panicked ? 1.3 : 1);
    for (const delay of panicked ? [0, 0.16, 0.32] : [0, 0.2]) this.voice([[0, 420 * p, 700, 1700], [0.25, 640 * p, 1100, 2200], [1, 300 * p, 500, 1200]], { seconds: 0.13, gain: 0.5, at, breath: 0.3, delay });
  }
```

4. Change the words: `cats.shearedText` and `cats.goldenText` in the config, `Waking the cats` in `src/main.ts`, and the lines that say "cats" in `index.html` and `src/coach.ts`.

## Change the look, the sound and the levels

- **Sky and light**: `MOODS` in `src/world/sky.ts` (meadow, sunset, twilight, mars, aether). Clouds and stars are in the shader `SKY_FRAG` there.
- **Grass and flowers**: `PLANET_GRASS` in `src/world/grass.ts`. Water: `src/world/water.ts`. Ground: `groundColours` in `src/world/terrain.ts`. Trees and rocks: `src/world/scatter.ts`. Butterflies and birds: `src/world/life.ts`.
- **Shape of the valley**: `PATHS`, `STREAM` and `baseHeight` in `src/world/terrain.ts`. The far castle and the stargate: `src/world/monuments.ts`.
- **Light that bounces off things**: `src/render/valley-bounce-scene.ts` has its own list of lamps and crystals. If you move one, move it there too.
- **Music and sounds**: replace the files in `public/assets/audio/` under the same name, or edit `BANK` in `src/audio.ts`. Sounds without a file are made in code.
- **Words**: give your remix its own title, and point the `og:image` line in `index.html` at your own picture: it shows the `cover.png` of this copy. Title, menu and first loading line in `index.html` (`h1`, `.sub`, `.load-title`, `<title>` and the `meta` lines), tips in `src/coach.ts` (its test checks some of them), the names of the skies in `src/main.ts`. The look of the menu: `src/style.css`.

## How the code is laid out

`src/main.ts` loads, wires everything together and runs the frame loop. `src/chunks.ts` and `src/slice.ts` cut and break things, `src/physics.ts` wraps Rapier, `src/fx/` holds particles and camera shake, `src/hud.ts` draws the interface, `src/input.ts` and `src/touch.ts` read keys, mouse and fingers, `src/hand/` is the camera play of the original, which this copy leaves out of the menu, and `src/chain.ts` counts the score. The README says more.

## Keep it working

- **Paths stay relative** (`assets/...`, never `/assets/...`): the game runs from a subfolder. No requests to other servers, so no fonts, scripts or pictures from a CDN.
- **No camera**, and no multiplayer server: a remix on the arcade gets neither. Mouse, keys and touch do everything. The menu no longer offers to play by hand (the last lines of `src/style.css`), but the elements for it are still in `index.html`. Do not delete them: the code looks them up by id.
- **Saves work** on the arcade: it keeps `localStorage` for each game and player. Wrap every use in `try`, as the code does.
- **Phones**: the spell bar becomes buttons and the left thumb walks. Look at your remix at 390 x 844 too.
- **Looks unused, is needed**: `tools/copy-mediapipe.mjs` (runs after `npm ci`), `public/assets/models/hand_landmarker.bin`, `src/render/bounce-worker.ts`, and `window.__wizard` in `src/main.ts` (test hooks).

## Check your remix

1. `npm test` and `npm run build` pass.
2. `npx vite preview` prints an address. Open it (a browser of your own: start it with `--mute-audio`; the menu also has a Sound switch) and press "Play". Walk with WASD, press 1 to 7 for the spells. The cats are ahead on both sides of the path. Hit one with Cleave (1), wake the giant cat that sleeps to the right of the start, beat it, and bring all landmarks down to see the last line. The browser console stays free of errors.
3. For a script, wait until `window.__wizard` exists and `#loading` is gone, then use this. Angles are radians, yaw 0 looks toward smaller z, and a banner stays for about a second. Without a graphics card the game runs in slow motion, so wait for things to happen instead of counting seconds.

```js
const w = window.__wizard;
w.start(false);                       // play with mouse and keys
const a = w.creatures.cats[0].pos;    // also chickens, slimes, jellies, bunnies, and giant.pos
w.teleport(a.x - 1.5, a.z + 4);       // stand beside it, so the wizard does not hide it; it runs away, so take the picture soon
w.look(0, -0.3);                      // yaw, pitch
w.cast('cleave');                     // or fireball, push, meteor, zenith, bolt, blackhole
w.setPlanet('mars');                  // or meadow, aether
```

4. Get the uploader outside the repository and let it check the build:

```bash
curl -o ../openwebarcade.mjs https://openwebarcade.com/cli/openwebarcade.mjs
node ../openwebarcade.mjs check dist
```

## Credit

`LICENSE` (MIT) and every copyright line stay as they are. The Credits part of `README.md` stays, and `public/assets/nature/LICENSE-Quaternius.txt` stays in the build. Add your own name in a line of its own at the end of the Credits, not in their place. The line that says this is a remix of Wizard stays too. Please also keep the "Built by Mergestorm" line at the bottom of the menu (`#maker` in `index.html`) and add your own name beside it.
