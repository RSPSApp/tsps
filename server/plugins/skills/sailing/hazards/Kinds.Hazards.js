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

/**
 * Each hazard, by its name in data/sea-hazards.json:
 * - `resistance`: the boat stat (BoatParts.Sailing.js) that protects from it from 1 up; none, nothing does.
 * - `slows`: the boat is held to half a tile a tick.
 * - `interval`: ticks between its effects, the first as the boat enters.
 * - `message`, `sound`, `spotanim`: sent with each effect.
 * - `deckNpc`: stands on the deck a moment with each effect.
 * - `ship(area)`, `player(player)`: the damage to the boat and to everyone aboard.
 * - `warning`: the first effect only says this.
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
    warning: "The heat of the sunbaked seas builds around you. You will soon start to die of thirst!",
    message: "You feel yourself dying of thirst due to the heat of the sunbaked seas!",
    /** With water or the like along, which doesn't help here (Wiki). */
    heatMessage: "You can't quench your thirst against the heat of the sunbaked seas!",
    player: () => MIN_THIRST_DAMAGE + Math.floor(Math.random() * (MAX_THIRST_DAMAGE - MIN_THIRST_DAMAGE + 1)),
  },
});

module.exports = { KINDS, RED };
