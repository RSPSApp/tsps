/**
 * Volf Olafson's Sunken treasure exchange (post-The Graveyard, NPC 16983 `olaf_volf_2op` in Rellekka)
 * and Sunken treasure's Inspect action (item 35033 `sunken_treasure`).
 *
 * Wiki sources (no public RSProx capture covers post-The Graveyard Volf or Sunken treasure):
 * - Volf Olafson & Transcript:Volf Olafson (after-the-graveyard): Talk-to offers to trade Sunken
 *   treasure 1:1 for Marks of Grace (`grace`, 11849), showing a Mark of Grace (`F95MOA`) and a
 *   double-item box (`v6LLHe`). Exchange-all performs the same 1:1 trade directly.
 * - Sunken treasure & Transcript:Sunken treasure: Inspect shows the item statement box.
 *
 * Chosen here (no capture): the "no sunken treasure" and "no space" lines on Exchange-all, and
 * singular wording ("1 sunken treasure for 1 mark of grace"). The Graveyard quest is not built,
 * so NPC 16983 is spawned directly at his post-quest Rellekka tile (2669, 3660, 0) while NPC 4489
 * remains at (2659, 3698, 0) for Olaf's Quest.
 */
const VOLF_GAMEVAL = "olaf_volf_2op";
const TREASURE_GAMEVAL = "sunken_treasure";
const MARK_GAMEVAL = "grace";

const PAGE = "Volf Olafson";
const VARIANT = "after-the-graveyard";
const COND_HAS_TREASURE = "YHDJT7";
const COND_NO_TREASURE = "Z2bb57";
const STEP_SHOW_MARK = "F95MOA";
const STEP_EXCHANGE = "v6LLHe";

const Text = Object.freeze({
  INSPECT: "Treasure recovered from an underwater cavern at the Graveyard north-east of Rellekka. Perhaps Volf would be interested in it?",
  LOCKED: "You need to complete The Graveyard to exchange sunken treasure.",
  NO_TREASURE: "You don't have any sunken treasure to exchange.",
  NO_SPACE: "You don't have enough inventory space for any more marks of grace.",
});

let core, pluginApi;
function completed(player) {
  const request = { player, key: "the_graveyard", complete: false };
  pluginApi.emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
}

function lockedTalk({ player, npcId }) {
  resolveIds();
  if (npcId !== volfId || completed(player)) return false;
  player.sendMessage(Text.LOCKED);
  return true;
}
let volfId = -1;
let treasureId = -1;
let markId = -1;

function resolveIds() {
  if (volfId < 0) volfId = core.CacheDefinitions.getNpcId(VOLF_GAMEVAL) ?? -1;
  if (treasureId < 0) treasureId = core.CacheDefinitions.getObjId(TREASURE_GAMEVAL) ?? -1;
  if (markId < 0) markId = core.CacheDefinitions.getObjId(MARK_GAMEVAL) ?? -1;
}

function exchangeLine(amount) {
  const marks = amount === 1 ? "mark of grace" : "marks of grace";
  return `You exchange ${amount} sunken treasure for ${amount} ${marks}.`;
}

/**
 * Plan the 1:1 Sunken treasure -> Mark of Grace swap on a copy of the inventory first
 * (OddOldMan's pattern): checks the inventory's actual addable capacity after removing the
 * debited treasure, so a full bag still swaps into the freed slot and a near-cap Marks stack
 * only debits what actually fits.
 */
function exchangeTreasure(player) {
  if (!completed(player)) return { exchanged: 0, reason: Text.LOCKED };
  resolveIds();
  const inventory = player.getInventory();
  const count = inventory.getAmount(treasureId);
  if (count <= 0) return { exchanged: 0, reason: Text.NO_TREASURE };
  const fullPlan = new core.Inventory(player).setItems(inventory.getCopiedItems());
  fullPlan.deleted(treasureId, count, false);
  const exchanged = Math.min(count, fullPlan.getAddableAmount(new core.Item(markId, count)));
  if (exchanged <= 0) return { exchanged: 0, reason: Text.NO_SPACE };
  if (exchanged < count) {
    const partialPlan = new core.Inventory(player).setItems(inventory.getCopiedItems());
    partialPlan.deleted(treasureId, exchanged, false);
    if (partialPlan.getAddableAmount(new core.Item(markId, exchanged)) < exchanged) {
      return { exchanged: 0, reason: Text.NO_SPACE };
    }
  }
  inventory.deleteNumber(treasureId, exchanged);
  inventory.adds(markId, exchanged);
  return { exchanged, reason: null };
}

function volfVariant({ npcId, player }) {
  resolveIds();
  return npcId === volfId && completed(player) ? { page: PAGE, variant: VARIANT } : null;
}

function volfCondition({ player, npcId, stepId, text }) {
  resolveIds();
  if (npcId !== volfId) return null;
  if (stepId === COND_HAS_TREASURE || text === "If the player is carrying sunken treasure:") {
    return player.getInventory().contains(treasureId);
  }
  if (stepId === COND_NO_TREASURE || text === "If the player is not carrying sunken treasure:") {
    return !player.getInventory().contains(treasureId);
  }
  return null;
}

function volfDialogueAction(event) {
  resolveIds();
  if (event.npcId !== volfId) return;
  if (event.stepId === STEP_SHOW_MARK) {
    event.box = { items: [markId] };
    return;
  }
  if (event.stepId === STEP_EXCHANGE) {
    const { exchanged, reason } = exchangeTreasure(event.player);
    if (exchanged > 0) {
      event.text = exchangeLine(exchanged);
      event.box = { items: [treasureId, markId] };
    } else {
      event.text = reason;
      event.box = { statement: true };
    }
  }
}

function exchangeAll({ player, npcId }) {
  resolveIds();
  if (npcId !== volfId) return false;
  const { DialogueChainBuilder, DoubleItemStatementDialogue, StatementDialogue } = core;
  const { exchanged, reason } = exchangeTreasure(player);
  const box = exchanged > 0
    ? new DoubleItemStatementDialogue(0, treasureId, markId, exchangeLine(exchanged))
    : new StatementDialogue(0, reason);
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(box));
  return true;
}

function inspectTreasure({ player, itemId }) {
  resolveIds();
  if (itemId !== treasureId) return false;
  const { DialogueChainBuilder, ItemStatementDialogue } = core;
  player.getDialogueManager().startDialogues(
    new DialogueChainBuilder().add(new ItemStatementDialogue(0, treasureId, Text.INSPECT))
  );
  return true;
}

module.exports = {
  name: "VolfOlafson",
  description: "Volf Olafson's post-The Graveyard Sunken treasure -> Marks of Grace exchange and Sunken treasure Inspect.",
  members: true,
  register(api) {
    pluginApi = api;
    core = api.core;
    api.onNpcDialogueVariant(volfVariant);
    api.onNpcDialogueCondition(volfCondition);
    api.onCustomEvent("npc-dialogue:action", volfDialogueAction);
    api.onNpcInteraction("Volf Olafson", { "Talk-to": lockedTalk, "Exchange-all": exchangeAll });
    api.onItemAction("Sunken treasure", { Inspect: inspectTreasure });
  },
};

module.exports._test = { Text, exchangeLine, exchangeTreasure };
