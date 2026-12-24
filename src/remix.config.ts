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

  /** The animals of the first world. */
  sheep: {
    /** One sheep for each spot. Add or remove lines, 1 to 30 of them. */
    spots: [
      [-6, 22], [-9, 19], [-4, 17], [7, 21], [10, 18], [5, 13],
      [-18, 10], [-21, 6], [-16, 1], [15, 7], [18, 3], [12, -2],
      [-2, -4], [7, -11],
    ] as Spot[],
    /** Which of the spots, counted from 0, has the rare golden one. -1 for none. */
    goldenOne: 3,
    /** Metres a second. A calm stroll. 0.5 to 3. */
    walkSpeed: 1.45,
    /** Metres a second. Running away. Over runSpeed nobody catches one. 3.5 to 10. */
    fleeSpeed: 5.4,
    /** Metres a second. The same without its wool. 3.5 to 12. */
    shornFleeSpeed: 6.8,
    /** Metres. They run when the wizard comes this close. 2 to 12. */
    scareDistance: 5.8,
    /** Metres. The same when the wizard runs. 4 to 20. */
    scareDistanceRunning: 9.5,
    /** Seconds until sheared wool is back. 3 to 60. */
    regrowSeconds: 14,
    /** Hex colors: the wool, the golden wool, the skin under the wool, and the face, ears and legs. */
    woolColor: 0xf6f3ea,
    goldenColor: 0xffd84d,
    skinColor: 0xffb3c1,
    faceColor: 0x26232a,
    /** Words in the middle of the screen when Cleave shears one, and when the golden one is hit. */
    shearedText: 'SHEEP SHEARED!',
    goldenText: 'GOLDEN FLEECE! ✨',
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

  /** The stone giant that sleeps until a spell hits near it. It is the only thing that fights back. */
  guardian: {
    /** Over its health bar. */
    name: 'ANCIENT STONE GUARDIAN',
    /** Where it sleeps. Keep it off the buildings and the stream. */
    spot: [15, -10] as Spot,
    /** Hits it takes, one mark in the bar for each. Most spells take 1, a meteor 2, Zenith 5. A whole number, 1 to 9. */
    health: 5,
    /** Metres a second. How fast it comes. 1 to 8. */
    walkSpeed: 3.35,
    /** Metres. A spell this close wakes it. 6 to 40. */
    wakeDistance: 19,
    /** Metres. Its slam throws the wizard back from this close. 6 to 20. */
    slamReach: 8.5,
    /** Seconds of rest between two slams. 0.5 to 8. */
    slamPause: 3.2,
    /** Words in the middle of the screen when it wakes and when it falls. */
    wakeText: 'ANCIENT GUARDIAN AWAKENED!',
    fallText: 'GUARDIAN FELLED!',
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
   * is a hex tint over the soil, `banner` shows on arrival, and `stone` and `moss` are the hex colors of the guardian.
   */
  worlds: {
    meadow: {
      name: 'VERDANT MEADOW', pull: '1.0G', gravity: 1.0, colour: '#7ce8a0', ground: 0xffffff, banner: 'VERDANT MEADOW 🌿',
      stone: 0x6f7276, moss: 0x4f7842,
    },
    mars: {
      name: 'CRIMSON ARES', pull: '0.68G', gravity: 0.68, colour: '#ff8a48', ground: 0xe68862, banner: 'CRIMSON ARES 🪐',
      stone: 0x3a2522, moss: 0xd44b1c,
    },
    aether: {
      name: 'AETHERIA PRIME', pull: '0.56G', gravity: 0.56, colour: '#78f2ff', ground: 0x6280c8, banner: 'AETHERIA PRIME ✨',
      stone: 0x282448, moss: 0x7c48ff,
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
