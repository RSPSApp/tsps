/**
 * The Leagues Tutor's Collect-items (a cache-read league with a `tutor`, Demonic Pacts), as recorded
 * (237/01098, 1107): the player asks "Do I have any League items to collect?" (chatquiz1); on
 * Continue the item box "You receive some items from the Tutor." and the items into the inventory.
 * The Tutor offers missing starter supplies and items from chosen relics (including Reloaded).
 * Carried, equipped and banked items count as owned, in any form: a closed Knapsack is the Knapsack
 * (storage:owned), so it isn't owed again. The Dramen staff alone is given on every ask (`always`),
 * as every recorded one does. The Talk-to transcript uses the same handover.
 */
const Common = require("./Common.LeagueRelics");
const Unlock = require("./Unlock.LeagueRelics");

/** The relics the character holds: one a chosen tier, and Reloaded's extra pick. */
function heldRelics(player, type) {
  const held = Object.entries(Common.chosen(player)).map(([tier, slot]) => Common.relic(type, Number(tier), slot));
  const extra = Common.reloadedPick(player, type);
  if (extra) held.push(extra);
  return held.filter(Boolean);
}

/** Carried, worn or banked, or another form of the same container; a bank placeholder (amount 0) isn't owning it. */
function owns(player, itemId) {
  if (Common.core.Bank.owns(player, itemId)) return true;
  const query = { player, itemId, owned: false };
  Common.api.emitCustomEvent("storage:owned", query);
  return query.owned;
}

/** The data of whoever gives a league's items: its `sage`, or a cache-read league's `tutor`. */
function giver(type) {
  return Common.data.leagues[String(type)]?.sage ?? Common.cacheLeague(type)?.tutor;
}

/** The `areaItems` of the league's Sage or tutor for `areaId`: items the region's unlock hands out (ice gloves in the Fremennik Province). */
function areaItems(type, areaId) {
  return Unlock.grantedItems({ grants: giver(type)?.areaItems?.[areaId] });
}

/**
 * The unlock's own handover: into the bank at once, unless the character has one already, with the
 * recorded line for the unlock's second half (`lines`). A bank without room takes nothing; the
 * tutor then owes it (`owed`).
 */
function bankAreaItems({ player, league, area, lines }) {
  const { Bank, Item, ItemDefinition } = Common.core;
  for (const id of areaItems(league, area).filter((item) => !owns(player, item))) {
    const bank = player.getBank(Bank.getTabForItem(player, id));
    const item = new Item(id, 1);
    const fits = bank.getAddableAmount(item) > 0;
    if (fits) bank.add(item, false);
    lines?.push(Common.message(fits ? "areaItemBanked" : "areaItemNoRoom", { item: ItemDefinition.forId(id).getName() }, league));
  }
}

function unlockedAreaItems(player, type) {
  const query = { player, unlocked: [] };
  Common.api.emitCustomEvent("league:areas", query);
  return query.unlocked.flatMap((areaId) => areaItems(type, areaId));
}

/** Starter supplies, relic items and unlocked regions' items the character owns none of, and the giver's `always`, each once. */
function owed(player, type) {
  const supplies = Common.cacheLeague(type)?.tutor?.starterSupplies ?? [];
  const ids = supplies.map((name) => Common.core.CacheDefinitions.getObjId(name)).filter(Number.isInteger);
  // A league's Sage hands out more than the relics' items; his own come first, the Dramen staff before all (as recorded).
  ids.push(...Unlock.grantedItems({ grants: Common.data.leagues[String(type)]?.sage?.items }));
  ids.push(...heldRelics(player, type).flatMap((relic) => Unlock.grantedItems(relic)));
  ids.push(...unlockedAreaItems(player, type));
  const always = Unlock.grantedItems({ grants: giver(type)?.always });
  return [...new Set(ids)].filter((id) => always.includes(id) || !owns(player, id));
}

/** The box for the items given: one item's, or the first two of more (rsprox 227/00551 t13702, 227/01718 t1480, 237/01098 t300). */
function receivedBox(given, text) {
  const { ItemStatementDialogue, DoubleItemStatementDialogue } = Common.core;
  return given.length > 1 ? new DoubleItemStatementDialogue(0, given[0], given[1], text) : new ItemStatementDialogue(0, given[0], text);
}

/** Hands over what fits, then the recorded item box, or ours when nothing is owed. */
function handOver(player, type, npcId) {
  const items = owed(player, type);
  const { DialogueChainBuilder, NpcDialogue, StatementDialogue } = Common.core;
  const manager = player.getDialogueManager();
  if (items.length === 0) {
    manager.startDialogues(new DialogueChainBuilder().add(new NpcDialogue(0, npcId, Common.message("collectNothing", {}, type))));
    return;
  }
  const inventory = player.getInventory();
  const given = [];
  for (const id of items) {
    if (inventory.getFreeSlots() < 1) break;
    inventory.adds(id, 1);
    given.push(id);
  }
  if (given.length === 0) {
    manager.startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, Common.message("collectFull", {}, type))));
    return;
  }
  manager.startDialogues(new DialogueChainBuilder().add(receivedBox(given, Common.message(given.length === 1 ? "collectReceivedOne" : "collectReceived", {}, type))));
  if (given.length < items.length) player.sendMessage(Common.message("collectFull", {}, type));
}

function tutorLeague(player, npcId) {
  const type = Common.leagueOf(player);
  const tutor = Common.cacheLeague(type)?.tutor;
  return tutor && npcId === Common.core.CacheDefinitions.getNpcId(tutor.npc) ? type : null;
}

/** Collect-items: the recorded question, then the items on Continue. */
function collectItems({ player, npcId }) {
  const type = tutorLeague(player, npcId);
  if (type === null) return false;
  const { DialogueChainBuilder, PlayerDialogue, ActionDialogue, CacheDefinitions } = Common.core;
  const chathead = CacheDefinitions.getSeqId("chatquiz1") ?? undefined;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder()
    .add(new PlayerDialogue(0, Common.message("collectAsk", {}, type), chathead))
    .add(new ActionDialogue(1, { execute: () => handOver(player, type, npcId) })));
  return true;
}

function collectFromDialogue(event) {
  if (event.text !== "Player receives missing items") return;
  const type = tutorLeague(event.player, event.npcId);
  if (type === null) return;
  event.handled = true;
  handOver(event.player, type, event.npcId);
}

module.exports = function attach(api) {
  api.onCustomEvent("league:area-unlocked", bankAreaItems);
  api.onNpcInteraction("Leagues Tutor", { "Collect-items": collectItems });
  api.onCustomEvent("npc-dialogue:action", collectFromDialogue);
};

Object.assign(module.exports, { owed, receivedBox });
