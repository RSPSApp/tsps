/**
 * Banker's Note (https://oldschool.runescape.wiki/w/Banker's_Note_(Trailblazer_Reloaded_League)),
 * Trailblazer Reloaded's tier 3 and Raging Echoes' tier 6 relic: an item used on the banker's
 * note becomes banknotes, or a note becomes its items. Activate repeats the last item used on it
 * (Wiki: an item must be used on it first). The cache's options:
 * - Note-Quantity and Un-note-Quantity set how many each use notes or unnotes (ours: all by
 *   default; the Wiki says only that it can be set).
 * - Toggle switches Activate between noting and unnoting that item (ours: the Wiki does not say
 *   what Toggle does).
 * Noting and unnoting stop at the inventory's room (and a stack's limit). Not here: Guardians of the Rift's essence rule (its
 * guardian essence has no note in this cache).
 */
const Common = require("./Common.LeagueRelics");
// Preset copies (PvP presets on a league world) carry no meta into notes or back: only plain copies convert.
const { plainAmount, takePlain, plainCopies, PRESET_TEXT } = require("../../items/PoweredStaff");

const STATE_ATTRIBUTE = "league:bankers-note";
/** turn's answer when only preset copies are held. */
const PRESET_ONLY = -2;

let core;
let effect;

function active(player) {
  return Common.effectActive(player, effect);
}

function stateOf(player) {
  const saved = player.getAttribute(STATE_ATTRIBUTE);
  return { itemId: null, mode: "note", noteQuantity: null, unnoteQuantity: null, ...(saved && typeof saved === "object" ? saved : {}) };
}

function save(player, changes) {
  player.setAttribute(STATE_ATTRIBUTE, { ...stateOf(player), ...changes });
}

function isNote(itemId) {
  return core.ItemDefinition.forId(itemId)?.isNoted?.() === true;
}

/** The unnoted item for a note, or the item itself. */
function base(itemId) {
  return isNote(itemId) ? core.ItemDefinition.forId(itemId).getNoteId() : itemId;
}

function name(itemId) {
  return core.ItemDefinition.forId(itemId)?.getName?.() ?? "items";
}

/** `count` of `from` become `to`, each with its own data (a mark: UnpaidWeapons.js). False when they don't all fit. */
function convertPlain(inventory, from, to, count) {
  const items = plainCopies(inventory, from, count).map((item) => item.setId(to));
  takePlain(inventory, from, count);
  return items.every((item) => {
    if (inventory.getAddableAmount(item) < item.getAmount()) return false;
    inventory.addItem(item);
    return true;
  });
}

/** The most of `from`, up to `limit`, that fit as `to` in the free slots and those they leave: tried on a copy of the inventory. */
function room(player, from, to, limit) {
  const inventory = player.getInventory();
  const slots = inventory.getItems().filter((item) => item?.getId() === from).length + inventory.getFreeSlots();
  for (let count = Math.min(limit, slots); count > 0; count--) {
    if (convertPlain(new core.Inventory(player).setItems(inventory.getCopiedItems()), from, to, count)) return count;
  }
  return 0;
}

/** Turns up to `limit` of `from` into `to`, as many as the inventory holds; the count turned (-1: none held). */
function turn(player, from, to, limit) {
  const inventory = player.getInventory();
  const plain = plainAmount(inventory, from);
  if (plain <= 0 && inventory.getAmount(from) > 0) return PRESET_ONLY;
  const wanted = Math.min(plain, limit ?? Infinity);
  if (wanted <= 0) return -1;
  const count = room(player, from, to, wanted);
  if (count > 0) convertPlain(inventory, from, to, count);
  return count;
}

/** Notes up to `limit` of the item (turn's answers; 0 too when it has no note). */
function note(player, itemId, limit) {
  const noted = Common.noted(itemId);
  return noted === itemId || isNote(itemId) ? 0 : turn(player, itemId, noted, limit);
}

/** Unnotes up to `limit` of the note (turn's answers; 0 too when it is no note). */
function unnote(player, noteId, limit) {
  const itemId = base(noteId);
  return itemId === noteId ? 0 : turn(player, noteId, itemId, limit);
}

/** Notes or unnotes the item (its own form says which), remembering it for Activate. */
function convert(player, itemId, mode = isNote(itemId) ? "unnote" : "note") {
  const state = stateOf(player);
  const done = mode === "note" ? note(player, base(itemId), state.noteQuantity) : unnote(player, Common.noted(base(itemId)), state.unnoteQuantity);
  save(player, { itemId: base(itemId), mode });
  if (done === PRESET_ONLY) {
    player.sendMessage(PRESET_TEXT);
    return 0;
  }
  if (done > 0) player.sendMessage(Common.message(mode === "note" ? "bankersNoteNoted" : "bankersNoteUnnoted", { amount: done, item: name(base(itemId)) }));
  else if (done < 0) player.sendMessage(Common.message("bankersNoteNothing"));
  else player.getInventory().full();
  return Math.max(0, done);
}

function noteId() {
  return core.ItemIdentifiers.BANKERS_NOTE;
}

function useOn(event) {
  const { player, usedItem, usedWithItem } = event;
  const other = usedItem?.getId?.() === noteId() ? usedWithItem : usedWithItem?.getId?.() === noteId() ? usedItem : null;
  if (!other || !active(player)) return false;
  event.handled = true;
  const itemId = other.getId();
  if (Common.noted(base(itemId)) === base(itemId)) {
    player.sendMessage(Common.message("bankersNoteCannot"));
    return;
  }
  convert(player, itemId);
}

function activate({ player }) {
  if (!active(player)) return false;
  const state = stateOf(player);
  if (!state.itemId) {
    player.sendMessage(Common.message("bankersNoteFirst"));
    return;
  }
  convert(player, state.itemId, state.mode);
}

function askQuantity(key, prompt) {
  return ({ player }) => {
    if (!active(player)) return false;
    player.setEnteredAmountAction({
      execute: (amount) => {
        const quantity = Math.floor(Number(amount));
        if (Number.isSafeInteger(quantity) && quantity > 0) save(player, { [key]: quantity });
      },
    });
    player.getPacketSender().sendEnterAmountPrompt(prompt);
  };
}

function toggle({ player }) {
  if (!active(player)) return false;
  const mode = stateOf(player).mode === "note" ? "unnote" : "note";
  save(player, { mode });
  player.sendMessage(Common.message(mode === "note" ? "bankersNoteToggleNote" : "bankersNoteToggleUnnote"));
}

module.exports = function attach(api) {
  core = api.core;
  effect = Common.data.effects.bankersNote;
  api.persistAttribute(STATE_ATTRIBUTE, {});
  api.onItemOnItem(useOn);
  api.onItemAction(effect.toolName, {
    Activate: activate,
    "Note-Quantity": askQuantity("noteQuantity", "How many would you like to note each time?"),
    "Un-note-Quantity": askQuantity("unnoteQuantity", "How many would you like to unnote each time?"),
    Toggle: toggle,
  });
};

module.exports.STATE_ATTRIBUTE = STATE_ATTRIBUTE;
