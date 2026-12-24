"use strict";

/**
 * Patchy, Mos Le'Harmless (https://oldschool.runescape.wiki/w/Patchy): Sew, and Talk-to's "Let me
 * see what you can do.", open his sewing interface (patchy). As captured (rsprox.net recording
 * 1039, rev 235, ticks 302-1384; facts in docs/patchy.md):
 * - the open: varp if1 = -1, script toplevel_mainmodal_open (-1, -1), the patchy modal, then
 *   if_setevents patchy:list -1..-1 IF_SCRIPT_TRIGGER, and varbit busy = 1 (cleared on close);
 * - the list is drawn by the client from the cache's patchy_data table. A pick arrives as a script
 *   trigger on patchy:list with the row's id (-1 for none), which the server sets in if1;
 * - Confirm without every ingredient: "Patchy needs the following items: <col=ef1020>A</col> &
 *   <col=ef1020>B</col>" (game message, every ingredient listed, the modal stays open);
 * - with them: the ingredients and 500 coins go, the costume piece comes, sounds 2592 and 2114
 *   (delay 10), a mesbox chat line, the modal closes for an objectbox "<name>:<br><br>Patchy takes 500 coins and sews
 *   your items together."; its Continue opens the interface again, nothing picked.
 *
 * A sewn piece used on Patchy plays his transcript's "using-a-sewn-item-on-him" (normal-world
 * rsprox_transcripts/231/03030.txt, rev 231, ticks 9400-9481 and 9511-9514): "You want me te
 * separate these two for ye?", Yes/No. No: "No.", "Fair enough. See you around!". Yes: "Yes.";
 * on its Continue 600 coins go, the first ingredient takes the piece's slot and the second a free
 * one, and the chat closes with no game message. Without 600 coins (ticks 9598-9606) Yes is
 * followed by "I charge 600 coins te separate items, so if you don't have it you'll have to come
 * back later!" and nothing changes: the transcript's "has 600 coins" condition, judged here.
 */

const { triggerInts } = require("../interface/widgetGroup");

const INTERFACE = "patchy";
const LIST = "patchy:list";
const CONFIRM = "patchy:confirm";
const TABLE = "patchy_data";
const SELECTION_VARP = "if1";
const BUSY_VARBIT = "busy";
const MAINMODAL_OPEN_SCRIPT = 2524;
const COINS = 995;
const SEW_COST = 500;
const SEPARATE_COST = 600;
const SEPARATE_VARIANT = "using-a-sewn-item-on-him";
/** Yes's two conditions: the paid branch, and the refusal ("I charge 600 coins ..."). */
const HAS_COINS_CONDITION = "If the player has 600 coins in their inventory:";
const NO_COINS_CONDITION = "If the player does not have 600 coins in their inventory:";
/** The paid branch's two action steps: "give 600 coins", then "receive the two items, separated". */
const SEPARATE_PAY_STEP = "ykUZ8R";
const SEPARATE_RECEIVE_STEP = "kibiuX";
/**
 * Not separated here: the Wiki says Patchy warns before splitting dark flippers (it doesn't quote
 * the warning) and keeps the dark claw, so the cache row's two ingredients would be wrong.
 */
const UNSEPARATED = new Set(["Dark flippers"]);
const SEW_SOUND = 2592;
const SNIP_SOUND = 2114;
const SNIP_SOUND_DELAY = 10;
const IF_SCRIPT_TRIGGER = 1 << 23;
/** The Talk-to transcript's action for "Let me see what you can do." */
const DIALOGUE_TARGET = "Patchy";

let api = null;
let core = null;
let recipes = null;
/** The row each player last picked, while the interface is open (interface state, not saved). */
const picked = new WeakMap();
/** The piece (recipe and slot) a player used on Patchy, while his separation question plays. */
const separating = new WeakMap();

function cache() {
  return core.CacheDefinitions;
}

function required(value, what) {
  if (value === null || value === undefined) throw new Error(`Patchy: the cache has no ${what}`);
  return value;
}

/** patchy_data rows by their id column: the combined piece and its two ingredients. */
function loadRecipes() {
  if (recipes) return recipes;
  const table = required(cache().getDbTableId(TABLE), `${TABLE} table`);
  const column = (name) => required(cache().getDbColumn(table, name), `${TABLE}.${name} column`);
  const id = column("id"), combined = column("combined"), ingredients = column("ingredients");
  recipes = new Map();
  for (const row of cache().getDbTableRows(table)) {
    recipes.set(row.int(id, -1), { combined: row.int(combined, -1), ingredients: row.column(ingredients).map(Number) });
  }
  return recipes;
}

function interfaceId() {
  return required(cache().getInterfaceId(INTERFACE), `${INTERFACE} interface`);
}

function component(name) {
  return required(cache().getComponentId(name), `${name} component`);
}

function busyVarbit() {
  return required(cache().getVarbitId(BUSY_VARBIT), `${BUSY_VARBIT} varbit`);
}

function selectionVarp() {
  return required(cache().getVarpId(SELECTION_VARP), `${SELECTION_VARP} varp`);
}

function itemName(id) {
  return core.ItemDefinition.forId(id).getName();
}

function openSewing(player) {
  const sender = player.getPacketSender();
  picked.delete(player);
  sender.sendConfig(selectionVarp(), -1);
  sender.sendClientScript(MAINMODAL_OPEN_SCRIPT, -1, -1);
  sender.sendInterface(interfaceId());
  sender.sendInterfaceFlagsRange(component(LIST), -1, -1, IF_SCRIPT_TRIGGER);
  sender.sendVarbit(busyVarbit(), 1);
}

/**
 * Live clears busy when the interface is closed (rec 1039, Close). It keeps it through the sew's
 * objectbox; here it drops with the modal there, since an objectbox walked away from reports no
 * close and the flag would stay set.
 */
function closed({ player, interfaceId: closedId }) {
  if (closedId !== interfaceId()) return;
  picked.delete(player);
  player.getPacketSender().sendVarbit(busyVarbit(), 0);
}

function isOpen(player) {
  return player.getInterfaceId() === interfaceId();
}

/** The client's pick: the row's id, or -1 when it clears it. */
function pick(event) {
  const { player } = event;
  if (!event.scriptTrigger || !isOpen(player)) return;
  event.handled = true;
  const [row] = triggerInts(event.argsData);
  const selected = loadRecipes().has(row) ? row : -1;
  if (selected < 0) picked.delete(player);
  else picked.set(player, selected);
  player.getPacketSender().sendConfig(selectionVarp(), selected);
}

function sew(player, recipe) {
  const inventory = player.getInventory();
  for (const id of recipe.ingredients) inventory.delete(id, 1);
  inventory.delete(COINS, SEW_COST);
  inventory.adds(recipe.combined, 1);
  const sender = player.getPacketSender();
  sender.sendSound(SEW_SOUND, 1, 0);
  sender.sendSound(SNIP_SOUND, 1, SNIP_SOUND_DELAY);
  sender.sendInterfaceRemoval();
  const { DialogueChainBuilder, ItemStatementDialogue, ActionDialogue } = core;
  const text = `${itemName(recipe.combined)}:<br><br>Patchy takes ${SEW_COST} coins and sews your items together.`;
  // The chat history gets the box's text as a mesbox line, the breaks as spaces (rec 1039, tick 1380).
  player.getDialogueManager().startDialogues(new DialogueChainBuilder()
    .add(new ItemStatementDialogue(0, recipe.combined, text))
    .add(new ActionDialogue(1, { execute: () => reopen(player) })));
}

/** The objectbox's Continue opens the interface again, as captured. */
function reopen(player) {
  player.getDialogueManager().reset();
  player.getPacketSender().sendInterfaceRemoval();
  openSewing(player);
}

function confirm(event) {
  const { player } = event;
  if (!isOpen(player)) return;
  event.handled = true;
  const recipe = loadRecipes().get(picked.get(player));
  // Ours: Confirm with nothing picked does nothing (no capture; the client draws it unselected).
  if (!recipe) return;
  const inventory = player.getInventory();
  if (!recipe.ingredients.every((id) => inventory.contains(id))) {
    const names = recipe.ingredients.map((id) => `<col=ef1020>${itemName(id)}</col>`).join(" & ");
    player.sendMessage(`Patchy needs the following items: ${names}`);
    return;
  }
  if (inventory.getAmount(COINS) < SEW_COST) {
    // Ours: no capture or Wiki line for the ingredients carried without the coins.
    player.sendMessage(`Patchy needs <col=ef1020>${SEW_COST} coins</col> to sew those together.`);
    return;
  }
  sew(player, recipe);
}

function recipeFor(combined) {
  for (const recipe of loadRecipes().values()) if (recipe.combined === combined) return recipe;
  return null;
}

function isPatchy(event) {
  return (event.definition ?? event.target?.getDefinition?.())?.getName?.() === DIALOGUE_TARGET;
}

/** A sewn piece used on Patchy: his separation question. */
function useOnPatchy(event) {
  if (event.handled || !isPatchy(event)) return;
  const recipe = recipeFor(event.itemId);
  if (!recipe || UNSEPARATED.has(itemName(recipe.combined))) return;
  const request = {
    player: event.player, npc: event.target, npcId: event.npcId ?? event.target?.getId?.(),
    variant: SEPARATE_VARIANT, exact: true, handled: false,
  };
  api.emitCustomEvent("npc-dialogue:start", request);
  if (!request.handled) return;
  event.handled = true;
  separating.set(event.player, { recipe, slot: event.slot });
}

/**
 * Yes's two conditions: with 600 coins the paid branch, without them Patchy's refusal (rec
 * 231/03030 ticks 9598-9606), which ends the conversation with nothing taken.
 */
function separateCondition(event) {
  if (!isPatchy(event)) return null;
  const coins = event.player.getInventory().getAmount(COINS);
  if (event.text === HAS_COINS_CONDITION) return coins >= SEPARATE_COST;
  if (event.text === NO_COINS_CONDITION) return coins < SEPARATE_COST;
  return null;
}

/**
 * The paid branch's "give 600 coins" pays and separates; its "receive" step is that same change.
 * Ours (not recorded): with the coins but no free slot (paying the whole stack frees one), the
 * standard "Not enough space in your inventory." is sent and the conversation ends with nothing
 * taken; a piece no longer in its slot ends it silently.
 */
function separateAction(event) {
  if (event.stepId === SEPARATE_RECEIVE_STEP) {
    if (separating.has(event.player)) event.handled = true;
    separating.delete(event.player);
    return;
  }
  if (event.stepId !== SEPARATE_PAY_STEP) return;
  const { player } = event;
  const pending = separating.get(player);
  if (!pending) return;
  event.handled = true;
  const { recipe, slot } = pending;
  const inventory = player.getInventory();
  const [first, second] = recipe.ingredients;
  const coins = inventory.getAmount(COINS);
  if (inventory.getItems()[slot]?.getId() !== recipe.combined || coins < SEPARATE_COST) {
    separating.delete(player);
    event.end = true;
    return;
  }
  if (inventory.getFreeSlots() < 1 && coins > SEPARATE_COST) {
    separating.delete(player);
    inventory.full();
    event.end = true;
    return;
  }
  inventory.delete(COINS, SEPARATE_COST);
  inventory.setItem(slot, new core.Item(first, 1));
  inventory.adds(second, 1);
  inventory.refreshItems();
}

function sewOption({ player }) {
  openSewing(player);
  return true;
}

/**
 * Talk-to's "Let me see what you can do." ends in the transcript's open_interface "Patchy". The
 * conversation closes the chatbox as it ends, so the interface opens the tick after.
 */
function dialogueOpen(event) {
  if (event.handled || event.action !== "open_interface" || event.target !== DIALOGUE_TARGET) return;
  event.handled = true;
  event.end = true;
  const { player } = event;
  core.TaskManager.submit(new (class extends core.Task {
    constructor() {
      super(1, player.getIndex(), false);
    }
    execute() {
      this.stop();
      if (player.isRegistered() && !player.getDialogueManager().isActive()) openSewing(player);
    }
  })());
}

/** His transcript actions: Talk-to's open_interface and the separation's Yes. */
function dialogueAction(event) {
  dialogueOpen(event);
  separateAction(event);
}

function start(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
}

module.exports = {
  name: "Patchy",
  description: "Patchy's sewing interface on Mos Le'Harmless: Sew and Talk-to open it, Confirm sews the picked costume piece for 500 coins, and a sewn piece used on him is separated for 600.",
  members: true,
  register(pluginApi) {
    start(pluginApi);
    pluginApi.onNpcInteraction("Patchy", { Sew: sewOption });
    pluginApi.onCustomEvent("npc-dialogue:action", dialogueAction);
    pluginApi.onNpcDialogueCondition(separateCondition);
    pluginApi.onItemOnNpc(useOnPatchy);
    pluginApi.onInterfaceActionButton(component(LIST), pick);
    pluginApi.onInterfaceActionButton(component(CONFIRM), confirm);
    pluginApi.onCustomEvent("interface:closed", closed);
  },
  _test: { start, openSewing, pick, confirm, closed, dialogueOpen, loadRecipes, picked, useOnPatchy, separateCondition, separateAction },
};
