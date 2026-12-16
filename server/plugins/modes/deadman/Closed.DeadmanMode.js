"use strict";

/**
 * The minigames permanent Deadman closes (Wiki: Deadman Mode#Minigames: "The following minigames and their reward
 * shops (if any) are not available to players in Deadman Mode": Castle Wars, Clan Wars, Fight Pits, Last Man
 * Standing, Nightmare Zone, Soul Wars, Trouble Brewing, Volcanic Mine), refused at the way in, before the minigame
 * hears the click. Built for the entrances found in the plugins: the Castle Wars portals, Clan Wars' challenge portal,
 * the Soul Wars portal, Nightmare Zone's Dominic Onion, Last Man Standing's Lisa and Trouble Brewing's three
 * helpers, Fight Pits' city door (HOT_VENT_DOOR_3: the only way to the waiting area, so the zone is never entered), and
 * the Volcanic Mine entrance hole (loc 31031) and Petrified Pete (npc 7776), both from plugins/minigames/data/volcanic-mine.json.
 *
 * An iteration may close more (data/iterations.json `closed`; Wiki: Deadman: Annihilation#Disabled content and
 * restrictions: Pest Control, Temple Trekking, Arceuus Library book turn-ins), and pickpocketing inside its guarded
 * zones (`pickpocketClosedInGuardedZones`, with the Wiki's message).
 * The refusal line is ours (the Wiki gives none).
 */
const Common = require("./Common.DeadmanMode");
const Zones = require("./Zones.DeadmanMode");

const GUARDED_PICKPOCKET = "You can't pickpocket whilst in a guarded area, it's guarded!";
/** What each `closed` key of data/iterations.json refuses: npc names, npc ids and object ids. */
const EXTRA = {
  "pest-control": (O) => ({ objects: [O.GANGPLANK_27, O.GANGPLANK_48, O.GANGPLANK_49] }),
  "temple-trekking": () => ({ npcIds: require("../../minigames/data/temple-trekking.json").followers.map((f) => f.id) }),
  "arceuus-library": () => ({ npcNames: ["Sam", "Professor Gracklebone", "Villia"] }),
};
const extra = { npcNames: new Set(), npcIds: new Set() };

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
  return NPC_NAMES.has(name) || event.npcId === PETE || extra.npcNames.has(name) || extra.npcIds.has(event.npcId);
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
  const { closed = [], pickpocketClosedInGuardedZones } = Common.iteration();
  extra.npcNames.clear();
  extra.npcIds.clear();
  for (const key of closed) {
    const { objects = [], npcIds = [], npcNames = [] } = EXTRA[key](O);
    for (const id of objects) byId.add(id);
    for (const id of npcIds) extra.npcIds.add(id);
    for (const name of npcNames) extra.npcNames.add(name);
  }
  if (pickpocketClosedInGuardedZones) api.onBeforeNpcInteraction((event) => {
    const { player } = event;
    if (event.handled || !Common.participant(player) || !Zones.inGuarded(player.getLocation())) return;
    if (event.definition?.getInteractions?.()?.[event.clickType - 1] !== "Pickpocket") return;
    player.sendMessage(GUARDED_PICKPOCKET);
    event.handled = true;
  });
  api.onBeforeObjectInteraction(refuse(closedObject));
  api.onBeforeNpcInteraction(refuse(closedNpc));
};
module.exports._test = { REFUSAL };
