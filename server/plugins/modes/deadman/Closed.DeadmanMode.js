"use strict";

/**
 * Iteration: permanent Deadman (world 345) only (the Wiki notes Nightmare Zone is "unintentionally completely
 * disabled" there). The minigames permanent Deadman closes (Wiki: Deadman Mode#Minigames: "The following minigames and their reward
 * shops (if any) are not available to players in Deadman Mode": Castle Wars, Clan Wars, Fight Pits, Last Man
 * Standing, Nightmare Zone, Soul Wars, Trouble Brewing, Volcanic Mine), refused at the way in, before the minigame
 * hears the click. Built for the entrances found in the plugins: the Castle Wars portals, Clan Wars' challenge portal,
 * the Soul Wars portal, Nightmare Zone's Dominic Onion, Last Man Standing's Lisa and Trouble Brewing's three
 * helpers, Fight Pits' city door (HOT_VENT_DOOR_3: the only way to the waiting area, so the zone is never entered), and
 * the Volcanic Mine entrance hole (loc 31031) and Petrified Pete (npc 7776), both from plugins/minigames/data/volcanic-mine.json.
 * The refusal line is ours (the Wiki gives none).
 */
const PROFILE = "deadman";
const CONFIG = "DeadmanMode:enabled";
const Common = {
  enabled: (api) => api.getPluginConfig(CONFIG, false) === true,
  participant: (player) => player?.getProfile?.() === PROFILE,
};

const REFUSAL = "That isn't available on this world.";
const OBJECT_NAMES = new Set(["Challenge portal", "Soul Wars Portal"]);
const NPC_NAMES = new Set(["Dominic Onion", "Lisa", "San Fan", "Fancy Dan", "Honest Jimmy"]);

const VOLCANIC_ENTRANCE = 31031;
const PETE = 7776;
let byId = null;

function closedObject(event) {
  const name = event.definition?.getName?.();
  return OBJECT_NAMES.has(name) || byId.has(event.objectId);
}

function closedNpc(event) {
  const name = event.definition?.getName?.() ?? event.npc?.getDefinition?.()?.getName?.();
  return NPC_NAMES.has(name) || event.npcId === PETE;
}

module.exports = function attach(api) {
  if (!Common.enabled(api)) return;
  const O = api.core.ObjectIdentifiers;
  byId = new Set([O.ZAMORAK_PORTAL, O.SARADOMIN_PORTAL, O.GUTHIX_PORTAL, O.HOT_VENT_DOOR_3, VOLCANIC_ENTRANCE]);
  const refuse = (closed) => (event) => {
    if (!Common.participant(event.player) || !closed(event)) return;
    event.player.sendMessage(REFUSAL);
    event.handled = true;
  };
  api.onBeforeObjectInteraction(refuse(closedObject));
  api.onBeforeNpcInteraction(refuse(closedNpc));
};
module.exports._test = { REFUSAL };
