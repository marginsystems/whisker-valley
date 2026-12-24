# Wizard

A free browser game where you cast spells with your own hand. Your webcam follows your fingers: point and flick for a fireball, slam a fist for a meteor, pinch and drag to slice a stone tower in half. There is nothing to install and no controller, and a mouse or a touch screen works too.

[![A wizard in a purple hat watches a storybook village blow apart](docs/wizard.jpg)](https://openwebarcade.com/games/wizard)

**[Play Wizard in your browser](https://openwebarcade.com/games/wizard)** (or [full screen](https://wizard.openwebarcade.com))

It is built with Three.js, Rapier physics and Google's MediaPipe hand tracking. If you like it, [a star](https://github.com/marginsystems/wizard-game) helps other people find it.

## Cast with your hand

1. Pick **Play with hand tracking** and allow the camera.
2. Raise your casting hand so that the camera sees all of it. It is the right hand unless you change it in the menu.
3. Make a sign, hold it for a moment, then move. To walk, pinch and drag with your other hand.

| Spell | With your hand | Mouse and keys | What it does |
| --- | --- | --- | --- |
| Cleave | Pinch 👌, drag a wide line in slow motion, let go | 1, or hold left click and drag | Cuts a building exactly where you drew |
| Fireball | Point ☝, then flick forward | 2 or right click | Blasts through walls |
| Force Push | Open palm 🖐, then push at the camera | 3 or E | Throws everything in front of you |
| Meteor | Fist ✊, then slam it down | 4 or Q | Digs a crater |
| Zenith | Hold a peace sign ✌, then let go | Hold 5 or F, then let go | Lifts you up under a small sun, then throws it |
| Lightning | Horns 🤘, then flick | 6, G or middle click | Jumps from one target to the next |
| Black Hole | Hold a thumbs up 👍 | 7 or B | Pulls things in. Push it or walk into it to change worlds |

Twelve landmarks stand in the valley, from the cottage to the stone bridge. The label with the name of the world counts what is left, golden light rises over the last three, and once all of them are down a black hole takes you to a fresh one.

There are three worlds with their own gravity, sheep to shear, and a stone guardian that wakes up when you hit it.

## Other controls

- **Keys:** WASD or arrows to walk, Shift to run, Space to jump, V for first or third person, T for the sky, R to restore the valley, M for sound, Esc for the menu. With hand tracking, H changes the size of the webcam picture and J swaps the casting hand.
- **Phone or tablet:** the left thumb walks, the right thumb looks around, and the spells are buttons. Hold the sun to charge Zenith. Hold the blade and drag to draw a cut.
- **Score:** every piece you break without a pause of 2.4 seconds adds to one chain. Your longest chain is your score, and on Open Web Arcade it goes on the leaderboard.

## Your camera

The hand tracking runs on your own device. The game does not record, save or send the picture.

MediaPipe, the library that finds the hand, reports usage figures such as timings to Google, without pictures. Open Web Arcade blocks that. A copy you host yourself sends them unless you block `odml.pa.googleapis.com`.

If the game follows the wrong hand, your camera mirrors its own picture: press J to swap.

## Run it yourself

```bash
npm install
npm run dev
```

Open http://localhost:8793. A browser only gives a page the camera on `localhost` or over `https`. `npm test` runs the tests, `npm run build` writes the game to `dist/`, and [perf/](perf/README.md) measures the frame rate and photographs every screen.

## Remix it

Make it your own: tell your coding agent "remix this game, but make the sheep cats". [REMIX.md](REMIX.md) tells it how the game is built and where the fun parts are, and `src/remix.config.ts` holds the numbers, colors and words worth changing first. Then [put your remix on Open Web Arcade](https://openwebarcade.com/games/wizard/remix).

## How it is made

- `src/hand/`: `tracker.ts` finds both hands in the webcam picture, `gestures.ts` turns the casting hand into spells, `steer.ts` turns the other one into walking, `startup.ts` downloads the tracker and says what went wrong, and `synthetic.ts` is a pretend hand for tests (`window.__wizard.gesture('cleave')`).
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
