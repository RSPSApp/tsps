"use strict";

const { api } = require("./Core.Construction");
const Ids = require("./Ids.Construction");

// Wiki (Heraldic crest): oak, teak and gilded wall decorations and the round, square and kite
// shields show the owner's family crest from Sir Renitee. A new crest shows from the next house
// load; a house already loaded keeps the old one (checked on live).
// Each piece is 16 cache locs in crest order, not a multiloc. furniture.json keeps the cache
// default (Arrav for the wall decorations, Dragon for the shields); drawing remaps from there.
// rsprox.com's loc database has no capture of these locs.

const CRESTS = [
  "arrav", "asgarnia", "dorgeshuun", "dragon", "fairy", "guthix", "ham", "horse",
  "jogre", "kandarin", "misthalin", "money", "saradomin", "skull", "varrock", "zamorak",
];

/** Sir Renitee's crest names, as `sir-renitee:crest` reports them, to the cache's keys. */
const CREST_KEYS = {
  "Shield of Arrav": "arrav", Asgarnia: "asgarnia", "Dorgeshuun symbol": "dorgeshuun", Dragon: "dragon",
  Fairy: "fairy", Guthix: "guthix", HAM: "ham", Horse: "horse", Jogre: "jogre", Kandarin: "kandarin",
  Misthalin: "misthalin", Money: "money", Saradomin: "saradomin", Skull: "skull", Varrock: "varrock", Zamorak: "zamorak",
};

const FAMILIES = {
  OAK_DECORATION: "poh_decor_oak",
  TEAK_DECORATION: "poh_decor_teak",
  GILDED_DECORATION: "poh_decor_mahogany",
  ROUND_SHIELD: "poh_round_shield",
  SQUARE_SHIELD: "poh_square_shield",
  KITE_SHIELD: "poh_kite_shield",
};

/** Cache DEFAULT: wall decorations are Arrav, shields are Dragon (Wiki infoboxes). */
const DEFAULT_INDEX = {
  OAK_DECORATION: 0, TEAK_DECORATION: 0, GILDED_DECORATION: 0,
  ROUND_SHIELD: 3, SQUARE_SHIELD: 3, KITE_SHIELD: 3,
};

const LOCS = Object.fromEntries(Object.entries(FAMILIES).map(([key, prefix]) => [
  key, CRESTS.map((crest) => Ids.loc(`${prefix}_${crest}`)),
]));
const ALL_LOCS = Object.values(LOCS).flat();

function crestIndex(player) {
  if (!player) return -1;
  const event = { player, crest: null };
  api.emitCustomEvent("sir-renitee:crest", event);
  const key = CREST_KEYS[event.crest];
  return key ? CRESTS.indexOf(key) : -1;
}

/** The loc this house draws for a heraldic piece, or null when the piece is not one. */
function drawnLoc(house, buildableKey) {
  const locs = LOCS[buildableKey];
  if (!locs) return null;
  const index = crestIndex(house?.owner);
  return locs[index >= 0 ? index : DEFAULT_INDEX[buildableKey]];
}

function isLoc(buildableKey, objectId) {
  return LOCS[buildableKey]?.includes(objectId) === true;
}

function locIds() {
  return ALL_LOCS;
}

Object.assign(module.exports, { drawnLoc, isLoc, locIds, CRESTS, FAMILIES });
