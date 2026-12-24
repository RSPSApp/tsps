"use strict";

/**
 * The moon key's loop half, found while mining (crashed stars too), chopping trees and fishing in Varlamore (Wiki, Loop half
 * of key (moon key)): 1 in floor(base / 150), base being what the same rock, tree or fish has for its skill's pet and clues
 * (Mod Ash). Hunter and the Vale Totems give none, and neither do Neypotzli's bream: none of them send these events. The two
 * fishing spots with a table of their own (Civitas illa Fortis's park, the Stranglewood's dock) have it on that table.
 */
const { inVarlamore } = require("../../skills/Varlamore");

const BASE_PER_CHANCE = 150;
/** rsprox 1102 t6172 (an iron rock) and 1161 t35025 (a shark), rev 237: a spam line after the catch's own, the half in the same tick. */
const FOUND = "You find a key half!";
/** The loop half, 30107; `varlamore_key_half_1` is the tooth half. */
const LOOP_HALF = "varlamore_key_half_2";

let core = null;

function init(api) {
  core = api.core;
}

/** "mining:success", "woodcutting:success" and "fishing:success" { player, petBase }. */
function gathered({ player, petBase }) {
  const chance = Math.floor(petBase / BASE_PER_CHANCE);
  if (!(chance > 0) || !inVarlamore(player.getLocation()) || Math.random() * chance >= 1) return;
  // A full inventory leaves it at the player's feet (Wiki).
  player.getInventory().forceAdd(player, new core.Item(core.CacheDefinitions.getObjId(LOOP_HALF), 1));
  player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, FOUND);
}

const EVENTS = ["mining:success", "woodcutting:success", "fishing:success"];

function attach(api) {
  for (const event of EVENTS) api.onCustomEvent(event, gathered);
}

module.exports = { init, attach, gathered, FOUND };
