"use strict";

/**
 * The minigames permanent Deadman closes (Wiki: Deadman Mode#Minigames: "The following minigames and their reward
 * shops (if any) are not available to players in Deadman Mode": Castle Wars, Clan Wars, Fight Pits, Last Man
 * Standing, Nightmare Zone, Soul Wars, Trouble Brewing, Volcanic Mine), refused at the way in, before the minigame
 * hears the click. Built for the entrances found in the plugins: the Castle Wars portals, Clan Wars' challenge portal,
 * the Soul Wars portal, Nightmare Zone's Dominic Onion, Last Man Standing's Lisa and Trouble Brewing's three
 * helpers. Not built: Fight Pits (entered by zone) and Volcanic Mine (no entrance handler of its own).
 * The refusal line is ours (the Wiki gives none).
 */
const Common = require("./Common.DeadmanMode");

const REFUSAL = "That isn't available on this world.";
const OBJECT_NAMES = new Set(["Challenge portal", "Soul Wars Portal"]);
const NPC_NAMES = new Set(["Dominic Onion", "Lisa", "San Fan", "Fancy Dan", "Honest Jimmy"]);

let castleWars = null;

function closedObject(event) {
  const name = event.definition?.getName?.();
  return OBJECT_NAMES.has(name) || castleWars.has(event.objectId);
}

function closedNpc(event) {
  const name = event.definition?.getName?.() ?? event.npc?.getDefinition?.()?.getName?.();
  return NPC_NAMES.has(name);
}

module.exports = function attach(api) {
  if (!Common.enabled(api)) return;
  const O = api.core.ObjectIdentifiers;
  castleWars = new Set([O.ZAMORAK_PORTAL, O.SARADOMIN_PORTAL, O.GUTHIX_PORTAL]);
  const refuse = (closed) => (event) => {
    if (!Common.participant(event.player) || !closed(event)) return;
    event.player.sendMessage(REFUSAL);
    event.handled = true;
  };
  api.onBeforeObjectInteraction(refuse(closedObject));
  api.onBeforeNpcInteraction(refuse(closedNpc));
};
module.exports._test = { REFUSAL };
