# Whisker Valley

A free browser game about a wizard in a valley full of cats. Seven spells cut, burn and blow up a storybook village, and fourteen cats have opinions about it. A giant one sleeps beside the path with flowers on its back. Let it sleep, or do not. Mouse and keys, or touch.

![A giant grey cat with moss on its back swings a paw at a small wizard in a purple hat](docs/whisker-valley.jpg)

Whisker Valley is a remix of [Wizard](https://github.com/marginsystems/wizard-game) ([play the original](https://openwebarcade.com/games/wizard)). The valley, the spells and the physics are Wizard's. The cats, their voices and their manners are new. AI helped make it.

It is built with Three.js and Rapier physics.

## The cats

- **The small ones** sit, wash, doze and stroll. They run from you, and fright spreads from one to the next. Whatever sends them into the air, they land on their feet. One of them is golden.
- **Old Mossback** is asleep to the right of where you start. A spell close by wakes it. It takes five hits, and it has a paw the size of a cart. Beaten, it rolls over and purrs.

## The spells

| Spell | Keys | What it does | What it does to a cat |
| --- | --- | --- | --- |
| Cleave | 1, or hold left click and drag | Cuts a building exactly where you drew | A lion cut. The fur grows back |
| Fireball | 2 or right click | Blasts through walls | A flight |
| Force Push | 3 or E | Throws everything in front of you | A longer flight |
| Meteor | 4 or Q | Digs a crater | A very long flight |
| Zenith | Hold 5 or F, then let go | Lifts you up under a small sun, then throws it | The same, for the whole meadow |
| Lightning | 6, G or middle click | Jumps from one target to the next | Every hair stands on end |
| Black Hole | 7 or B | Pulls things in. Walk into it to change worlds | A ride |

Twelve landmarks stand in the valley, from the cottage to the stone bridge. The label with the name of the world counts what is left, golden light rises over the last three, and once all of them are down a black hole takes you to a fresh one. There are three worlds with their own gravity and their own animals. Old Mossback sleeps in all of them.

## Other controls

- **Keys:** WASD or arrows to walk, Shift to run, Space to jump, V for first or third person, T for the sky, R to restore the valley, M for sound, Esc for the menu.
- **Phone or tablet:** the left thumb walks, the right thumb looks around, and the spells are buttons. Hold the sun to charge Zenith. Hold the blade and drag to draw a cut.
- **Score:** every piece you break without a pause of 2.4 seconds adds to one chain. Your longest chain is your score.

## Run it yourself

```bash
npm install
npm run dev
```

Open http://localhost:8793. `npm test` runs the tests, `npm run build` writes the game to `dist/`, and [perf/](perf/README.md) measures the frame rate and photographs every screen.

## Remix it

Make it your own. [REMIX.md](REMIX.md) tells your coding agent how the game is built and where the fun parts are, and `src/remix.config.ts` holds the numbers, colors and words worth changing first, the coats of the cats among them.

## How it is made

- `src/world/cat-model.ts`, `cat-material.ts` and `cat.ts`: the cats. One soft skin around a handful of shapes, a coat painted in the shader, and poses that swing on springs while each leg bends to reach its paw. `meadow-cats.ts` and `giant-cat.ts` say what they do.
- `src/hand/`: Wizard can also be played by hand in front of a webcam. This remix leaves that out of its menu, but the code is still here. `tracker.ts` finds both hands in the webcam picture, `gestures.ts` turns the casting hand into spells, `steer.ts` turns the other one into walking, `startup.ts` downloads the tracker and says what went wrong, and `synthetic.ts` is a pretend hand for tests (`window.__wizard.gesture('cleave')`).
- `src/spells.ts`: the seven spells.
- `src/slice.ts`: exact cutting. Triangles that cross the cut are clipped with every attribute interpolated, and each cut face gets a cap that glows and cools.
- `src/chunks.ts`: everything after it first breaks. A building is one mesh, fixed until it is cut. A cut leaves the grounded part standing and slides the loose part off, explosions carve a box out and shatter it, and every piece can be cut again.
- `src/destructibles.ts`: barrels, crates and fences, and where they stand.
- `src/chain.ts`: the chain, which is the score. `src/landmarks.ts`: what there is to bring down, and what still stands.
- `src/coach.ts`: one tip at a time. The first things to do, then any spell this player has never cast, then what is left of the valley.
- `src/touch.ts`: the thumb stick, looking around and the spell buttons on a phone.
- `src/words.ts` and `src/segments.ts`: words that change without a jump, and the menu's choices.
- `src/downloads.ts`: loads each model and picture once, however many things use it.
- `src/world/`: the valley. Ground with craters, grass that follows the camera, sky, water, trees, the town and its creatures.
- `src/fx/`: particles, screen shake, bloom and the impact flash.

## Licence

The code is under the [MIT licence](LICENSE). Third-party models, textures and other assets keep their own terms, listed in Credits below.

## Credits

The hand model in `public/assets/models` is Google's [MediaPipe Hand Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker) (float16, version 1), Apache License 2.0. It is the unchanged `hand_landmarker.task` file, renamed to `.bin` so game hosts that check file types accept it.

Trees, bushes, flowers, ferns, rocks and pebbles in `public/assets/nature` are from Quaternius' [Stylized Nature MegaKit](https://quaternius.com/packs/stylizednaturemegakit.html) (free Standard version, CC0 1.0; see `LICENSE-Quaternius.txt` there). The glTF files are unchanged except that normal maps were dropped and textures downscaled to 512 or 1024 px and saved as WebP.

The path and riverbank use the colour and OpenGL normal maps from [Rocky Trail 02 by Amal Kumar, Poly Haven](https://polyhaven.com/a/rocky_trail_02), CC0 1.0.

The grass shading follows SimonDev's [Quick_Grass](https://github.com/simondevyoutube/Quick_Grass) (MIT License, Copyright (c) 2023 simondevyoutube): curved multi-segment blades, normals rounded across the blade and blended toward the sky, wrap lighting, back-scatter, and view-space thickening of edge-on blades.

The other 3D models in `public/assets` come from Movement Lab's kits: CC0 1.0 or made for that project (`character.glb` slimmed by `tools/slim-character.mjs`; Quaternius rig and animations, MakeHuman clothing, ambientCG and Poly Haven sources). The trim atlas texture is CC0. Sound effects, the meadow ambience and the music in `public/assets/audio` were generated with the ElevenLabs sound effects and music APIs. If a sound effect fails to load, the game falls back to WebAudio synthesis; the ambience and music have no synthesized fallback and stay silent if their file fails to load.

Whisker Valley is a remix of [Wizard](https://github.com/marginsystems/wizard-game) by Marat Arguinbaev / Margin Systems, made with [Mergestorm](https://mergestorm.ai/). The cats, their coats, their movement and their voices were made in code for this remix, with the help of AI, by Margin Systems.
