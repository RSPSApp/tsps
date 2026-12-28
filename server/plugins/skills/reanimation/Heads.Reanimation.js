"use strict";

/**
 * Where an ensouled head can be reanimated (docs/arceuus-reanimation.md). A head has two items: `_initial`, as a
 * monster drops it, and the plain one the bank, a trade, the price checker and the Grand Exchange hold.
 * Wiki (Ensouled head): a head can be reanimated within 15 tiles in each direction of where its monster dropped it,
 * picked up or not; once it has been banked, offered or price checked, only within range of the Dark Altar.
 */
const REFUSAL = "That creature cannot be reanimated so far from where it died, but the power of the crystals by the dark altar will increase the potency of the spell.";
const KINDS = ["goblin", "monkey", "imp", "minotaur", "scorpion", "bear", "unicorn", "dog", "chaosdruid", "giant", "ogre", "elf",
  "troll", "horror", "kalphite", "dagannoth", "bloodveld", "tzhaar", "demon", "aviansie", "abyssal", "dragon", "hellhound"];
/** Item meta of a fresh head: { x, y } where it dropped. */
const DROPPED_AT = "reanimation:dropped-at";
const REACH = 15;
/** The Dark Altar's range of influence: the map on the Wiki's Reanimation spells page. */
const ALTAR = { x1: 1664, y1: 3871, x2: 1746, y2: 3897 };
/** How long a fresh head lies there (every one in the recordings: rsprox 1463, 1844). Untradeable, it never shows to others. */
const DESPAWN_TICKS = 200;

let core = null;
/** Plain head -> its fresh form, and back. */
const freshOf = new Map();
const plainOf = new Map();

function buildForms() {
  for (const kind of KINDS) {
    const plain = core.CacheDefinitions.getObjId(`arceuus_corpse_${kind}`);
    const fresh = core.CacheDefinitions.getObjId(`arceuus_corpse_${kind}_initial`);
    if (!(plain >= 0 && fresh >= 0)) throw new Error(`No ensouled ${kind} head in the cache`);
    freshOf.set(plain, fresh);
    plainOf.set(fresh, plain);
    core.ItemDefinition.setPlainForm(fresh, plain, DROPPED_AT);
  }
}

/**
 * "npc-drops:landing": a monster's head falls in its fresh form. A boss's falls plain, as recorded for the Dagannoth
 * Kings, the Kalphite Queen, Obor and Bryophyta (rsprox 1856, 545, 91, 569).
 */
function headLands({ boss, drops, location, area }) {
  if (boss) return;
  for (const drop of drops) {
    if (drop.noted || !freshOf.has(drop.itemId)) continue;
    drop.itemId = freshOf.get(drop.itemId);
    drop.meta = { ...drop.meta, [DROPPED_AT]: { x: location.getX(), y: location.getY() } };
    if (area?.groundItemDespawnDelay?.() == null) drop.ground = { despawnDelay: DESPAWN_TICKS, ...drop.ground };
  }
}

function byDarkAltar(location) {
  return location.getX() >= ALTAR.x1 && location.getX() <= ALTAR.x2 && location.getY() >= ALTAR.y1 && location.getY() <= ALTAR.y2;
}

function nearDrop(location, item) {
  const at = item?.getMetaValue(DROPPED_AT);
  return at != null && Math.abs(location.getX() - at.x) <= REACH && Math.abs(location.getY() - at.y) <= REACH;
}

/** "reanimation:may-cast" { player, item, refused }: asked before the head and runes are spent. */
function mayCastHere(request) {
  const location = request.player.getLocation();
  if (request.refused || byDarkAltar(location) || nearDrop(location, request.item)) return;
  request.refused = true;
  request.player.sendMessage(REFUSAL);
}

/** "player-death:components": a fresh head lost to a player is lost as the plain one, so it drops for them (ours). */
function lostToPlayer({ item, components }) {
  const plain = plainOf.get(item.getId());
  if (plain !== undefined && components.length === 0) components.push(new core.Item(plain, item.getAmount()));
}

/** `items:lost-to-pvp-killer` { item, wildernessLevel, lost }: what lostToPlayer drops for them. */
function answerLostToPvpKiller(query) {
  if (query.wildernessLevel > 0 && plainOf.has(query.item.getId())) query.lost = true;
}

function attach(api) {
  core = api.core;
  api.onServerStartup(buildForms);
  api.onCustomEvent("npc-drops:landing", headLands);
  api.onCustomEvent("reanimation:may-cast", mayCastHere);
  api.onCustomEvent("player-death:components", lostToPlayer);
  api.onCustomEvent("items:lost-to-pvp-killer", answerLostToPvpKiller);
}

module.exports = { attach, REFUSAL, DROPPED_AT, KINDS, ALTAR };
