"use strict";

// What each sea hazard does to a boat without the parts for it, and to those aboard (docs/sailing.md,
// Sea hazards; rsprox recordings, the Wiki's Sailing hazards page where it says otherwise).

const RED = "<col=ff3045>";
const SOUND_DAMAGE = 10700;
const SOUND_CRYSTALS = 3821;
const SOUND_PROFANE = 10454;
const NPC_LIGHTNING = 15492; // sailing_sea_stormy_lightning_strike_boat
const SPOTANIM_CRYSTALS = 3333; // crystal_flecked_shatter_spotanim
const PROFANE_DAMAGE = 5;
/** Wiki: the profane waters hit harder once the player has no Prayer left. */
const PROFANE_DAMAGE_NO_PRAYER = 7;
const PROFANE_PRAYER_DRAIN = 5;
/** Wiki, the hazards table (recorded in the beta, 381 and 1001238: 12, 3, 7 and a 0). */
const MIN_THIRST_DAMAGE = 1;
const MAX_THIRST_DAMAGE = 13;
const SPOTANIM_FROZEN = 369; // ice_barrage_impact

// Ours, until a recording shows them: the Wiki says "soon", "every few ticks" and "increasing damage".
// Recorded boats left fetid water after 7 ticks and icy seas after 15 with only the warning, and the
// warning of the sunbaked seas, the one timed (beta 1001238), runs 18.
const GRACE_TICKS = 18;
const FEW_TICKS = 6;
/** Eternal cold's second hit hadn't come 13 ticks in (951): as often as the reefs'. */
const ETERNAL_COLD_TICKS = 15;
/** The varp value most recorded diseases start at (docs: Disease.plugin.js). */
const FETID_DISEASE = 20;
const COLD_STEP = 2;
const COLD_MAX = 10;
const ETERNAL_COLD_FACTOR = 2;

const FETID_DAMAGE = 5; // Wiki
const KELP_DAMAGE = 4; // Wiki
const ETERNAL_COLD_DAMAGE = 50; // rsprox 951, Wiki
const SCALDING_PLAYER_DAMAGE = 4; // Wiki
const SCALDING_SHIP_DAMAGE = 10; // Wiki

/** The cold bites harder each time: 2, 4, 6... */
function coldDamage(hit) {
  return Math.min(COLD_MAX, hit * COLD_STEP);
}

/**
 * Each hazard, by its name in data/sea-hazards.json:
 * - `resistance`: the boat stat (BoatParts.Sailing.js) that protects from it from 1 up; none, nothing does.
 * - `slows`: the boat is held to half a tile a tick.
 * - `interval`: ticks between its effects, the first as the boat enters.
 * - `message`, `sound`, `spotanim`: sent with each effect.
 * - `deckNpc`: stands on the deck a moment with each effect.
 * - `ship(area, hit)`, `player(prayer, hit)`: the damage to the boat and to everyone aboard; `hit`
 *   counts the effects, from 1.
 * - `grace`: ticks from entering to the first effect, after `warning` if it has one.
 * - `freezesCrew`: the crew are frozen rather than panicking. `freezes`: so is everyone else aboard.
 * - `disease`, `burns`: the sickness or burn it gives everyone aboard.
 * - `then`: a second effect with a count of its own.
 */
const KINDS = Object.freeze({
  stormy: {
    resistance: "stormResistance",
    slows: false,
    interval: 12,
    message: "The sails are not strong enough to withstand the lightning in these stormy seas!",
    sound: SOUND_DAMAGE,
    deckNpc: NPC_LIGHTNING,
    ship: () => 10,
  },
  jagged: {
    slows: true,
    interval: 15,
    message: "The jagged reefs here shred the underside of the boat! No hull nor keel can withstand them!",
    sound: SOUND_DAMAGE,
    ship: (area) => area.damage,
  },
  crystalFlecked: {
    resistance: "crystalFleckedResistance",
    slows: true,
    interval: 6,
    message: "The keel is not strong enough to withstand the sharp crystals floating in the water!",
    sound: SOUND_CRYSTALS,
    spotanim: SPOTANIM_CRYSTALS,
    ship: () => 20,
  },
  profane: {
    slows: true,
    interval: 12,
    message: "No boat can withstand these profane waters!",
    sound: SOUND_PROFANE,
    ship: () => PROFANE_DAMAGE,
    player: (prayer) => (prayer > 0 ? PROFANE_DAMAGE : PROFANE_DAMAGE_NO_PRAYER),
    prayerDrain: PROFANE_PRAYER_DRAIN,
    blocksPrayer: true,
  },
  sunbaked: {
    slows: true,
    interval: 18,
    grace: 18,
    warning: "The heat of the sunbaked seas builds around you. You will soon start to die of thirst!",
    message: "You feel yourself dying of thirst due to the heat of the sunbaked seas!",
    /** With water or the like along, which doesn't help here (Wiki). */
    heatMessage: "You can't quench your thirst against the heat of the sunbaked seas!",
    player: () => MIN_THIRST_DAMAGE + Math.floor(Math.random() * (MAX_THIRST_DAMAGE - MIN_THIRST_DAMAGE + 1)),
  },
  fetid: {
    resistance: "fetidWaterResistance",
    slows: true,
    interval: FEW_TICKS,
    grace: GRACE_TICKS,
    warning: "Without an inoculation station, the acrid environment will soon start to infect you!",
    message: "Without an inoculation station, the acrid environment infects you with disease!",
    player: () => FETID_DAMAGE,
    disease: FETID_DISEASE,
  },
  tangledKelp: {
    resistance: "tangledKelpResistance",
    slows: true,
    interval: FEW_TICKS,
    message: "The helm is not strong enough to move through the tangled kelp in these waters!",
    sound: SOUND_DAMAGE,
    ship: () => KELP_DAMAGE,
  },
  icy: {
    resistance: "icySeasResistance",
    slows: true,
    interval: FEW_TICKS,
    grace: GRACE_TICKS,
    warning: "Without a brazier's warmth, the icy seas will soon freeze you to your core!",
    message: "Without a brazier's warmth, the icy seas freeze you to your core, locking you in place!",
    sound: SOUND_DAMAGE,
    freezesCrew: true,
    freezes: true,
    ship: (_area, hit) => coldDamage(hit),
    player: (_prayer, hit) => coldDamage(hit),
  },
  eternalCold: {
    slows: true,
    interval: ETERNAL_COLD_TICKS,
    message: "You feel the warmth sap from your body. No boat can withstand these waters!",
    sound: SOUND_DAMAGE,
    freezesCrew: true,
    ship: () => ETERNAL_COLD_DAMAGE,
    then: {
      interval: FEW_TICKS,
      grace: GRACE_TICKS,
      message: "The endless winter freezes you in place. No boat can withstand these waters!",
      freezes: true,
      player: (_prayer, hit) => coldDamage(hit) * ETERNAL_COLD_FACTOR,
    },
  },
  scalding: {
    slows: true,
    interval: 1,
    message: "The scalding seas sear your flesh. No boat can withstand these waters!",
    sound: SOUND_DAMAGE,
    ship: () => SCALDING_SHIP_DAMAGE,
    player: () => SCALDING_PLAYER_DAMAGE,
    burns: true,
  },
});

module.exports = { KINDS, RED, SPOTANIM_FROZEN };
