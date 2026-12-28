/**
 * The Rebel Scouts keep what a death in Song of the Elves' battles loses, for 80,000 coins (Wiki: Item Retrieval
 * Service; Rebel Scout; rsprox 236/911325): the one by Lletya's entrance for Arianwyn, the one by the Underground Pass'
 * cave for the dwarven camp's siege, Essyllt and the Fragment of Seren. A player with items at a scout is stopped on
 * the way back to the battle (t4761, t5361, t5430); once they have nothing there, the cave leads back to it (the quest's
 * `back`).
 */
const { createItemRetrieval } = require("../../bosses/itemretrieval/Service.ItemRetrieval");
const { keepReachable } = require("../../bosses/itemretrieval/Keeper.ItemRetrieval");

const FEE = 80000;
/** The recorded cave a scout stops the player at. */
const CAVE = { id: 3222, x: 2150, y: 4545, z: 1 };
const LINE = {
  wait: "Wait! Before you return to the battle, I have some things for you.",
  holding: "I've managed to retrieve some of your things. I'm guessing you'll want them back.",
  // Not recorded: what the other keepers say (Transcript:Torfinn), without a name.
  nothing: "I'm afraid I don't have anything for you. If I did have any of your items, but you died before collecting them, they'll now be lost.",
};
const SCOUTS = {
  lletya: { npc: "sote_lletya_gravestone", form: 8965, tile: { x: 2303, y: 3197, z: 0 }, states: { unpaid: 19, paid: 20 }, place: "in Lletya" },
  pass: { npc: "sote_upass_gravestone", form: 8966, tile: { x: 2153, y: 4546, z: 1 }, states: { unpaid: 21, paid: 22 }, place: "in the Underground Pass" },
};

/**
 * @param {{ battle: (player) => "lletya" | "pass" | null, back: (player) => boolean }} quest which scout's battle the
 *   player is in, and the cave's way back to it (true when it took them)
 */
module.exports = function registerSongOfTheElvesRetrieval(api, { battle, back }) {
  const { ActionDialogue, CacheDefinitions, DialogueChainBuilder, NpcDialogue } = api.core;

  function say(player, npcId, text, then) {
    const chain = new DialogueChainBuilder().add(new NpcDialogue(0, npcId, text));
    if (then) chain.add(new ActionDialogue(1, { execute: then }));
    player.getDialogueManager().startDialogues(chain);
  }

  const scouts = new Map(Object.entries(SCOUTS).map(([name, { npc, form, tile, states, place }]) => {
    const service = createItemRetrieval({
      attribute: `quest-retrieval:song-of-the-elves-${name}`,
      fee: FEE,
      states,
      inside: (player) => battle(player) === name,
      // Recorded for the Underground Pass; Lletya's is ours.
      retrieved: `An elven rebel has retrieved some of your items. You can collect them from him ${place}.`,
      // Ours, after the lines recorded for the other services.
      reminder: `<col=ff3045>You have items stored in an item retrieval service. Please visit the rebel scout ${place}. If you die again before retrieving them, they will be lost.</col>`,
    });
    service.attach(api);
    keepReachable(api, { service, kind: "npc", parent: CacheDefinitions.getNpcId(npc), form, tile });
    return [name, { service, form }];
  }));

  /** Stops a player whose items the scout has; true when it did. */
  function warn(player, name) {
    const { service, form } = scouts.get(name);
    if (!service.held(player)) return false;
    say(player, form, LINE.wait);
    return true;
  }

  const scoutOf = ({ player, npc, npcId }) => [...scouts.values()].find(({ form }) => form === (npcId ?? npc.getContentId(player)));

  api.onNpcInteraction("Rebel Scout", {
    "Talk-to": (event) => {
      const scout = scoutOf(event);
      if (!scout) return false;
      if (scout.service.held(event.player)) say(event.player, scout.form, LINE.holding, () => scout.service.open(event.player));
      else say(event.player, scout.form, LINE.nothing);
      return true;
    },
    Collect: (event) => {
      const scout = scoutOf(event);
      if (!scout) return false;
      if (scout.service.held(event.player)) scout.service.open(event.player);
      else say(event.player, scout.form, LINE.nothing);
      return true;
    },
  });
  api.onBeforeObjectInteraction((event) => {
    const at = event.object?.getLocation?.();
    if (event.objectId !== CAVE.id || at?.getX() !== CAVE.x || at.getY() !== CAVE.y || at.getZ() !== CAVE.z) return;
    if (warn(event.player, "pass") || back(event.player)) event.handled = true;
  });
  return { warn };
};
