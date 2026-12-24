/**
 * The numbers, colors and words that are the most fun to change. The game reads them from here and nowhere else.
 * REMIX.md says how to change everything that is not a number: looks, sounds, buildings, worlds.
 *
 * Distances are metres, times are seconds, speeds are metres a second. A spot is [x, z]: the player starts at [0, 36]
 * and looks toward smaller z, the town is around [0, -15], and x grows to the right.
 * Plain values only, no logic. Every group and every key is needed: change values, do not delete keys.
 */

/** A place on the ground: [x, z]. The game finds the height. Stay within 60 of [0, 0]. */
type Spot = [x: number, z: number];
/** Red, green and blue, each 0 to 1. */
type Rgb = [r: number, g: number, b: number];

export const REMIX = {
  player: {
    /** Metres a second. How fast the wizard walks. 2 to 10. */
    walkSpeed: 4.8,
    /** Metres a second. With Shift, or the touch stick pushed all the way. 4 to 16, more than walkSpeed. */
    runSpeed: 8.8,
    /** Metres a second, straight up. Height of a jump: 9.4 is about 1.7 m in the first world. 5 to 20. */
    jumpSpeed: 9.4,
    /** Metres a second, every second. How hard the wizard falls. Each world multiplies it. 8 to 40. */
    gravity: 26,
    /** Red, green, blue. Tint over the robe. */
    robeColor: [0.62, 0.52, 0.95] as Rgb,
    /** Red, green, blue. The pointed hat. */
    hatColor: [0.3, 0.2, 0.62] as Rgb,
    /** Red, green, blue. The metal band around the hat. */
    hatBandColor: [0.95, 0.75, 0.3] as Rgb,
  },

  /**
   * The seven spells. `name` is on the button and in the middle of the screen, `colour` is a CSS color for both, and
   * `cooldown` is the seconds before the same spell is ready again (0.1 to 5; under 0.3 a long fight gets heavy).
   */
  spells: {
    cleave: { name: 'Cleave', colour: '#8fd8ff', cooldown: 0.28 },
    fireball: { name: 'Fireball', colour: '#ff9b4d', cooldown: 0.32 },
    push: { name: 'Force Push', colour: '#c9a2ff', cooldown: 0.55 },
    meteor: { name: 'Meteor', colour: '#ffcf6a', cooldown: 1.05 },
    zenith: { name: 'Zenith', colour: '#ffe066', cooldown: 2.4 },
    bolt: { name: 'Lightning', colour: '#78d8ff', cooldown: 0.38 },
    blackhole: { name: 'Black Hole', colour: '#c47dff', cooldown: 1.5 },
  },
  spellPower: {
    /** Metres a second. How fast a fireball flies. 15 to 90. */
    fireballSpeed: 46,
    /** Metres. How far a fireball breaks things. 3 to 12. */
    fireballRadius: 6.5,
    /** Metres. How far Force Push reaches. 8 to 40. */
    pushRange: 20,
    /** Metres. Size of the meteor's blast and crater. 5 to 14. */
    meteorRadius: 9,
    /** Metres. Size of the blast of the thrown sun. 8 to 20. */
    zenithRadius: 14.5,
  },

  /** The cats of the first world. */
  cats: {
    /** One cat for each spot. Add or remove lines, 1 to 30 of them. */
    spots: [
      [-6, 22], [-9, 19], [-4, 17], [4, 17], [14.5, 25], [6, 11],
      [-18, 10], [-21, 6], [-16, 1], [15, 7], [18, 3], [12, -2],
      [-2, -4], [7, -11],
    ] as Spot[],
    /** Which of the spots, counted from 0, has the rare golden one. -1 for none. */
    goldenOne: 3,
    /** Metres a second. A calm stroll. 0.5 to 2. */
    walkSpeed: 1.25,
    /** Metres a second. Running away. Over runSpeed nobody catches one. 3.5 to 10. */
    fleeSpeed: 5.4,
    /** Metres a second. The same with a fresh haircut. 3.5 to 12. */
    shornFleeSpeed: 6.8,
    /** Metres. They run when the wizard comes this close. 2 to 12. */
    scareDistance: 5.2,
    /** Metres. The same when the wizard runs. 4 to 20. */
    scareDistanceRunning: 9,
    /** Seconds until the fur is back. 3 to 60. */
    regrowSeconds: 14,
    /**
     * The coats, given out in this order, again from the first one when there are more cats than coats. Hex colors:
     * `fur`, `stripe`, `pale` (muzzle, chest, paws), `patch` and `eyes`. From 0 to 1: how strong the `stripes` are, how
     * much of the cat the `patches` cover, how much of it is pale (`paleness`), and how far the stripe color reaches
     * into face, ears, legs and tail (`points`).
     */
    coats: [
      { fur: 0xd9853b, stripe: 0x9c4a1c, pale: 0xfff1dc, patch: 0xffffff, eyes: 0x9fd34a, stripes: 1, patches: 0, paleness: 0.8, points: 0 },
      { fur: 0x2b2a31, stripe: 0x17161b, pale: 0xfaf7f0, patch: 0xffffff, eyes: 0xb8e04a, stripes: 0.3, patches: 0, paleness: 1, points: 0 },
      { fur: 0x8f959e, stripe: 0x4a4f5a, pale: 0xf4f3ef, patch: 0xffffff, eyes: 0xe8b83a, stripes: 1, patches: 0, paleness: 0.7, points: 0 },
      { fur: 0xfaf2e2, stripe: 0xd98a42, pale: 0xfffaf0, patch: 0xd07a34, eyes: 0x6fc0e8, stripes: 0, patches: 0.5, paleness: 0.6, points: 0 },
      { fur: 0xeadcc4, stripe: 0x4a3428, pale: 0xf3e9d6, patch: 0xffffff, eyes: 0x58b4f0, stripes: 0, patches: 0, paleness: 0.2, points: 1 },
      { fur: 0x8a6a48, stripe: 0x3f2c1e, pale: 0xe9d6b8, patch: 0xffffff, eyes: 0xc7d84a, stripes: 1, patches: 0, paleness: 0.6, points: 0 },
      { fur: 0xfbf6ec, stripe: 0x2f2b33, pale: 0xfffdf8, patch: 0x2f2b33, eyes: 0xe8b83a, stripes: 0, patches: 0.45, paleness: 0.5, points: 0 },
    ],
    /** Hex color of the golden one. */
    goldenColor: 0xf2ab1f,
    /** Words in the middle of the screen when Cleave gives one a haircut, and when the golden one is hit. */
    shearedText: 'LION CUT! ✂️',
    goldenText: 'GOLDEN CAT! ✨',
  },
  /** One animal for each spot, 1 to 20 of them. Chickens live in the first world. */
  chickens: {
    spots: [[-6, -7], [-11, -8], [-4, -10], [2, -9], [-14, -12], [5, -14], [-8, -3], [1, -5]] as Spot[],
  },
  /** The bouncing slimes of the second world. */
  slimes: {
    spots: [
      [-6, 22], [-9, 18], [-3, 15], [7, 21], [11, 17], [4, 11],
      [-17, 9], [-20, 4], [14, 7], [17, 1], [-3, -5], [6, -12],
    ] as Spot[],
  },
  /** The floating jellyfish of the third world. */
  jellyfish: {
    spots: [
      [-8, 20], [6, 22], [-16, 12], [14, 11], [0, 8],
      [-12, -2], [10, -4], [-4, -14], [18, -10], [-22, -4],
    ] as Spot[],
  },
  /** The glowing bunnies of the third world. */
  bunnies: {
    spots: [[-5, 23], [4, 19], [-11, 14], [9, 13], [-3, 4], [12, 2], [-9, -8], [5, -10]] as Spot[],
  },

  /** The giant cat that sleeps until a spell hits near it. It is the only thing that fights back. */
  giantCat: {
    /** Over its health bar. */
    name: 'OLD MOSSBACK',
    /** Where it sleeps. Keep it off the buildings and the stream. */
    spot: [9.5, 20.5] as Spot,
    /** Which way it lies, in radians: 0 looks toward larger z, where the player starts, and more turns it to larger x. */
    facing: -0.85,
    /** How many times as large as a small cat. 2 to 6. */
    size: 5,
    /** Hits it takes, one mark in the bar for each. Most spells take 1, a meteor 2, Zenith 5. A whole number, 1 to 9. */
    health: 5,
    /** Metres a second. How fast it comes. 1 to 8. */
    walkSpeed: 3.35,
    /** Metres. A spell that passes this close wakes it. One within 6 metres hits it too. 7 to 40. */
    wakeDistance: 8.5,
    /** Metres. Its paw throws the wizard back from this close. 6 to 20. */
    slamReach: 8.5,
    /** Seconds of rest between two swipes. 0.5 to 8. */
    slamPause: 3.2,
    /** Words in the middle of the screen when it wakes and when it is beaten, and in the hint beside the sleeping cat. */
    wakeText: 'YOU WOKE THE CAT!',
    fallText: 'BELLY RUB! 🐾',
    asleepText: 'Shh · Old Mossback is asleep',
  },

  /** The giant mushrooms that throw the wizard into the air. */
  toadstools: {
    /** One for each spot, 1 to 8 of them. Keep them on open ground. */
    spots: [[-5.5, 16.5], [-21, 11], [16, -19]] as Spot[],
    /** Metres a second, straight up. 10 to 35. */
    launchSpeed: 18.5,
    /** Words in the middle of the screen. */
    text: 'BOING! 🍄',
  },
  /** The floating purple crystals that blow up when a spell comes near. */
  crystals: {
    /** Seconds until one is back. 5 to 120. */
    respawnSeconds: 18,
  },

  /**
   * The three worlds, in the order the black hole visits them. In each: `name` and `pull` are on the label, `gravity`
   * multiplies the gravity of the player (0.3 to 1.5), `colour` is a CSS color for the label and the banner, `ground`
   * is a hex tint over the soil, `banner` shows on arrival, and `fur`, `stripe` and `moss` are the hex colors of the
   * giant cat there.
   */
  worlds: {
    meadow: {
      name: 'WHISKER MEADOW', pull: '1.0G', gravity: 1.0, colour: '#7ce8a0', ground: 0xffffff, banner: 'WHISKER MEADOW 🐾',
      fur: 0x8b9099, stripe: 0x43474f, moss: 0x4f7842,
    },
    mars: {
      name: 'CRIMSON ARES', pull: '0.68G', gravity: 0.68, colour: '#ff8a48', ground: 0xe68862, banner: 'CRIMSON ARES 🪐',
      fur: 0xb4623c, stripe: 0x4a1d18, moss: 0xd9861c,
    },
    aether: {
      name: 'AETHERIA PRIME', pull: '0.56G', gravity: 0.56, colour: '#78f2ff', ground: 0x6280c8, banner: 'AETHERIA PRIME ✨',
      fur: 0x7d78b8, stripe: 0x2c2560, moss: 0x7c48ff,
    },
  },

  town: {
    /** Hex colors of the three roofs: the cottage, the inn and the stone house. */
    roofColors: { cottage: 0xb23a26, inn: 0xc2552d, stoneHouse: 0x5a6a8a },
    /** Seconds until a broken barrel, crate or fence is back. 3 to 120. */
    propRespawnSeconds: 11,
    /** What the game calls the twelve things to bring down, in "Windmill down" and in the list of the last three. */
    landmarkNames: {
      cottage: 'Cottage',
      inn: 'Inn',
      stoneHouse: 'Stone house',
      stoneTower: 'Stone tower',
      windmill: 'Windmill',
      bellTower: 'Bell tower',
      temple: 'Temple',
      chapel: 'Chapel',
      crypt: 'Crypt',
      well: 'Well',
      bridge: 'Stone bridge',
      standingStones: 'Standing stones',
    },
    /** Words when the last of them is down. */
    allDownText: 'The valley is yours',
  },

  /** Loudness, 0 to 1. */
  sound: {
    /** Everything together. */
    master: 0.9,
    /** The music. */
    music: 0.22,
    /** Birds and wind. */
    ambience: 0.3,
  },
};
