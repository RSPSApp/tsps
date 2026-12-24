/**
 * What the game keeps of the medallion: whether the journal was read (motd_journal_read) and whether the medallion was
 * put together (motd_crafted). Both are varbits in the cache, sent at login and when they change.
 */
const { ownsAnywhere } = require("../../quests/OwnedItems.Quests");

const READ = { attribute: "medallion-of-the-deep:journal-read", varbit: "motd_journal_read" };
const CRAFTED = { attribute: "medallion-of-the-deep:crafted", varbit: "motd_crafted" };

let api;

function core() {
  return api.core;
}

/** The eight fragments' ids, first to last. */
function fragments() {
  return [1, 2, 3, 4, 5, 6, 7, 8].map((number) => core().CacheDefinitions.getObjId(`motd_frag_${number}`));
}

function is(player, flag) {
  return player.getAttribute(flag.attribute) === true;
}

function sendFlag(player, flag) {
  player.getPacketSender().sendVarbit(core().CacheDefinitions.getVarbitId(flag.varbit), is(player, flag) ? 1 : 0);
}

/** The client is told both at login. */
function sendFlags({ player }) {
  sendFlag(player, READ);
  sendFlag(player, CRAFTED);
}

function set(player, flag) {
  if (is(player, flag)) return;
  player.setAttribute(flag.attribute, true);
  sendFlag(player, flag);
}

function owns(player, itemId) {
  return ownsAnywhere(api, player, itemId);
}

/** Wiki: a fragment is there for a player who doesn't have it and hasn't made the medallion yet. */
function isDue(player, itemId) {
  return !is(player, CRAFTED) && !owns(player, itemId);
}

/** `medallion-of-the-deep:fragment-due` { player, itemId, due }: for a place another plugin runs (the crab monument). */
function answerDue(query) {
  query.due = isDue(query.player, query.itemId);
}

/** One of the medallion's items into the pack, with its collection log entry. False with no free slot. */
function give(player, itemId) {
  const inventory = player.getInventory();
  if (inventory.isFull()) return false;
  inventory.adds(itemId, 1);
  api.emitCustomEvent("collection-log:obtain", { player, itemId, amount: 1 });
  return true;
}

/** The crab monument's line for a full pack; no other fragment's was recorded. */
function noRoom(player) {
  player.sendMessage("You don't have enough inventory space.");
}

/** A box, with the item beside the text when there is one. */
function box(player, text, itemId = null) {
  const { DialogueChainBuilder, ItemStatementDialogue, StatementDialogue } = core();
  player.getDialogueManager().startDialogues(new DialogueChainBuilder()
    .add(itemId === null ? new StatementDialogue(0, text) : new ItemStatementDialogue(0, itemId, text)));
}

/** The units of this plugin reach the core and the events through here. */
function bindApi(pluginApi) {
  api = pluginApi;
}

function attach(pluginApi) {
  bindApi(pluginApi);
  pluginApi.persistAttribute(READ.attribute, false);
  pluginApi.persistAttribute(CRAFTED.attribute, false);
  pluginApi.onPlayerLogin(sendFlags);
  pluginApi.onCustomEvent("medallion-of-the-deep:fragment-due", answerDue);
}

module.exports = { attach, core, fragments, is, set, owns, isDue, give, noRoom, box, READ, CRAFTED };
