/**
 * The sound of a unique drop (6765, sotn_muspah_unique_loot_02): the newer bosses play it to the player whose loot holds
 * one of their uniques, in the tick the loot comes. Which bosses, which items and the delay are in
 * data/unique-drop-sounds.json; sources and counts are in docs/unique-drop-sounds.md.
 *
 * NpcDrops tells of a kill's loot on the ground ("npc-drops:placed") and of loot a boss hands over itself at its corpse
 * ("npc-drops:report": Araxxor, the Royal Titans). A boss that does neither for a player's share (the Hueycoatl, a
 * helper's at Scurrius) emits "unique-drops:given" { player, npcId, drops }.
 */
const { sound: SOUND, bosses: BOSSES } = require("./data/unique-drop-sounds.json");

let core = null;
/** NPC name -> { delay, items: Set of item ids }. */
let uniquesOf = null;

function init(api) {
  core = api.core;
  uniquesOf = new Map(BOSSES.flatMap(({ npcs, delay, items }) => {
    const ids = new Set(items.map((name) => {
      const id = core.ItemIdentifiers[name];
      if (!Number.isInteger(id)) throw new Error(`unique-drop-sounds.json: no item ${name}`);
      return id;
    }));
    return npcs.map((name) => [name, { delay, items: ids }]);
  }));
}

function given({ player, npcId, drops }) {
  const boss = uniquesOf.get(core.NpcDefinition.forId(npcId)?.getName?.());
  if (!boss || !drops.some((drop) => boss.items.has(drop.itemId))) return;
  player.getPacketSender().sendSoundEffect(SOUND, 1, boss.delay);
}

/** A kill's loot: only what the player got. Loot lost with a player who died in the fight is not among `items`. */
function placed({ player, npcId, items }) {
  given({ player, npcId, drops: items.map((pile) => ({ itemId: pile.getItem().getId() })) });
}

module.exports = {
  name: "UniqueDropSounds",
  description: "Plays the unique-drop sound when a boss released since the Phantom Muspah drops one of its uniques.",
  members: true,
  register(api) {
    init(api);
    api.onCustomEvent("npc-drops:placed", placed);
    api.onCustomEvent("npc-drops:report", given);
    api.onCustomEvent("unique-drops:given", given);
  },
};
