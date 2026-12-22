/**
 * Raging Echoes' and Trailblazer Reloaded's tutor, the Sage, and Trailblazer (2020)'s Leagues Tutor (the cache's, not spawned; data/league-relics.json, league 5, 4 and 2 `sage`): the
 * Wiki's "The Sage (Raging Echoes League)" and "(Trailblazer Reloaded League)" stood in the Lumbridge Castle
 * courtyard on League worlds and gave back the items the character's relics hand out (Reloaded's also the
 * Dramen staff and the crystal of memories: the data's `items`). A world running either spawns it; the cache's NPC (14144) has only
 * Talk-to (the Sage was removed in January 2025), so Collect-items is the first choice of Talk-to here,
 * the other being the Sage's own transcript. What is owed is Collect's `owed`: each item the character's
 * relics hand out that it owns none of, carried, worn or banked, as many as the inventory takes.
 */
const Common = require("./Common.LeagueRelics");
const Collect = require("./Collect.LeagueRelics");

const LEAGUE_TYPE_CONFIG = "league:type";

/** A league's Sage (data `sage`), or null when it has none. */
function config(type) {
  return Common.data.leagues[String(type)]?.sage ?? null;
}

function isSage(npcId) {
  return [2, 4, 5].some((type) => config(type) !== null && Number(npcId) === config(type).npc);
}

/**
 * A league 2, 4 or 5 character talking to its league's Sage (2020's Leagues Tutor is the cache's Lumbridge tutor, multinpc
 * 317 shown as 316: nothing is spawned for it, and only an NPC within `nearDistance` of the data's `near` tile counts).
 */
function eligible(player, npcId, npc) {
  const type = Common.leagueOf(player);
  const sage = config(type);
  if (sage === null || Number(npcId) !== sage.npc) return false;
  if (!sage.nearDistance) return true;
  const [x, y, z] = sage.near ?? sage.spawn;
  const at = npc?.getLocation?.();
  return !!at && at.getZ() === z && Math.abs(at.getX() - x) <= sage.nearDistance && Math.abs(at.getY() - y) <= sage.nearDistance;
}

/** A world running Raging Echoes or Trailblazer Reloaded (plugin config `league:type`) has the Sage in Lumbridge; Trailblazer (2020) has no `spawn`: the cache's tutor serves it. */
function spawn() {
  const type = Number(Common.api.getPluginConfig(LEAGUE_TYPE_CONFIG, 0));
  if (!config(type)?.spawn) return;
  const [x, y, z] = config(type).spawn;
  Common.api.spawnNpc({ id: config(type).npc, x, y, z, wanderRadius: 0 });
}

function say(player, text) {
  const { DialogueChainBuilder, NpcDialogue } = Common.core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new NpcDialogue(0, config(Common.leagueOf(player)).npc, text)));
}

/** Hands over what is owed and fits, once each (a second ask finds the items owned). */
function handOver(player) {
  const { DialogueChainBuilder, StatementDialogue, ItemStatementDialogue } = Common.core;
  const type = Common.leagueOf(player);
  const messages = config(type).messages;
  const items = Collect.owed(player, type);
  if (items.length === 0) return say(player, messages.nothing);
  const inventory = player.getInventory();
  const given = [];
  for (const id of items) {
    if (inventory.getFreeSlots() < 1) break;
    inventory.adds(id, 1);
    given.push(id);
  }
  const manager = player.getDialogueManager();
  if (given.length === 0) {
    manager.startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, messages.full)));
    return;
  }
  manager.startDialogues(new DialogueChainBuilder().add(new ItemStatementDialogue(0, given[0], given.length === 1 ? (messages.receivedOne ?? messages.received) : messages.received)));
  if (given.length < items.length) player.sendMessage(messages.full);
}

const RECLAIM = "Can I reclaim a pet?";

/** Talk-to: the collect question, or the Sage's own transcript. */
function talk({ player, npc, npcId }) {
  if (!eligible(player, npcId, npc)) return false;
  const { DialogueChainBuilder, OptionDialogue } = Common.core;
  const manager = player.getDialogueManager();
  let chosen = false;
  const menu = new OptionDialogue(0, { executeOption: (option) => {
    if (chosen || manager.getCurrent() !== menu) return;
    chosen = true;
    if (option === 1) return handOver(player);
    player.getPacketSender().sendInterfaceRemoval();
    // Pet insurance is free and the tutor hands lost pets back (the Sage transcripts, "Let's talk about pets").
    if (option === 3) return Common.api.emitCustomEvent("pets:reclaim-open", { player, npc });
    Common.api.emitCustomEvent("npc-dialogue:start", { player, npc, npcId, variant: "standard-dialogue", handled: false });
  } }, config(Common.leagueOf(player)).messages.ask, "Talk.", RECLAIM);
  manager.startDialogues(new DialogueChainBuilder().add(menu));
  return true;
}

module.exports = function attach(api) {
  api.onServerStartup(spawn);
  api.onNpcInteraction("The Sage", { "Talk-to": talk });
  api.onNpcInteraction("Leagues Tutor", { "Talk-to": talk });
};

Object.assign(module.exports, { isSage, spawn, handOver });
