/**
 * Whether a league character stands in a bank (data/league-shattered.json `bank`): where Shattered
 * Relics' fragments change (Fragments, Wiki /Fragments) and quest packs auto-complete (Unlocks, the
 * league's launch news: "you can only auto-complete quests while in a Bank"), and, asked over
 * `league:near-bank` { player, distance?, chestDistance?, chests?, except? } -> { near } with a tighter distance, where Demonic
 * Pacts' item relics unlock (LeagueRelics' Unlock). `chests: false` leaves bank chests out, for an item the
 * Wiki says most bank chests don't serve (scaly blue dragonhide); `except` names bankers who don't count, and
 * `chestDistance` is for bank chests and bankers where booths keep `distance` (both the meat pouch's). A player on a boat's deck is where the boat is, and so is a banker on one.
 */
const Common = require("./Common.LeagueMode");
const { data } = require("./Shattered.LeagueMode");

function config() {
  return data.bank;
}

/** A loc that banks: one with a Bank option (booths, counters, tables), or a bank chest you can use unless `chests` is false. */
function banksAt(object, chests = true) {
  const definition = object.getDefinition?.();
  const actions = definition?.getActions?.() ?? [];
  const { bankAction, bankChests } = config();
  const chest = bankChests.includes(definition?.getName?.());
  if (chest) return chests && actions.some(Boolean);
  return actions.includes(bankAction);
}

/** Where an actor is in the main world: on a deck, the tile under them. */
function worldTile(mobile) {
  return mobile.getArea ? Common.core.BoatManager.rootLocation(mobile) : mobile.getLocation();
}

/**
 * A loc that banks, or an NPC with a Bank option who isn't in `except`, within `distance` (`bank.distance` unless given) on the
 * character's plane; bank chests and NPCs within `chestDistance`, the same unless given.
 */
function nearBank(player, { distance = config().distance, chestDistance = distance, chests = true, except = [] } = {}) {
  const { bankAction } = config();
  const { MapObjects, RegionManager } = Common.core;
  const here = worldTile(player);
  const [x, y, z] = [here.getX(), here.getY(), here.getZ()];
  RegionManager.loadMapFiles(x, y);
  for (let dx = -distance; dx <= distance; dx++) {
    for (let dy = -distance; dy <= distance; dy++) {
      const objects = MapObjects.mapObjects.get(MapObjects.getHash(x + dx, y + dy, z)) ?? [];
      const inChestReach = Math.max(Math.abs(dx), Math.abs(dy)) <= chestDistance;
      if (objects.some((object) => banksAt(object, chests && inChestReach))) return true;
    }
  }
  const list = player.getLocalNpcs?.();
  const npcs = Array.isArray(list) ? list : list ? [...list.values()] : [];
  return npcs.some((npc) => (npc?.getDefinition?.()?.getActions?.() ?? []).includes(bankAction)
    && !except.includes(npc.getDefinition().getName()) && worldTile(npc).getZ() === z && here.getDistance(worldTile(npc)) <= chestDistance);
}

/** `league:near-bank`: the answer for another plugin. */
function answerNearBank(query) {
  if (query?.player) query.near = nearBank(query.player, query);
}

module.exports = function attach(api) {
  api.onCustomEvent("league:near-bank", answerNearBank);
};

Object.assign(module.exports, { nearBank, banksAt });
