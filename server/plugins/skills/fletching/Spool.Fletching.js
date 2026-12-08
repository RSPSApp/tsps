/**
 * The bow string spool (Wiki, Bow string spool): bow strings stored on the account, not the item,
 * so a lost spool keeps its strings. Bow strings or their notes used on it, or its Fill option,
 * add them; Empty takes them back as items or notes; a carried spool strings bows by itself, so an
 * inventory holds 27 bows instead of 14, and it fills with bow strings as they are spun from flax.
 *
 * Capacity: 250 strings, more for each spare spool used on it (500, 2,000, 5,000, 10,000 and
 * 100,000 at six spools). The client shows varbit bowstring_spool_charges on the buff bar while a
 * spool is carried (cache script 5923); bowstring_spool_size holds the spare spools added.
 * Chat is Transcript:Bow string spool. A full spool, and flax spun onto one, have no line there.
 */
const Shared = require("./Shared.Fletching");

const CHARGES_ATTRIBUTE = "fletching:spool-charges";
const SPARES_ATTRIBUTE = "fletching:spool-spares";
const CAPACITY_BY_SPARES = [250, 500, 2000, 5000, 10000, 100000];

let core = null;
let spoolId = null;
let bowStringId = null;
let notedBowStringId = null;

function charges(player) {
  return Number(player.getAttribute(CHARGES_ATTRIBUTE)) || 0;
}

function spares(player) {
  return Number(player.getAttribute(SPARES_ATTRIBUTE)) || 0;
}

function capacity(player) {
  return CAPACITY_BY_SPARES[Math.min(spares(player), CAPACITY_BY_SPARES.length - 1)];
}

/** The noted bow string, read once the item definitions are loaded. */
function notedBowString() {
  notedBowStringId ??= core.ItemDefinition.forId(bowStringId).getNoteId();
  return notedBowStringId;
}

function sendVarbits(player) {
  player.getPacketSender().sendVarbit(Shared.varbitId("bowstring_spool_charges"), charges(player));
  player.getPacketSender().sendVarbit(Shared.varbitId("bowstring_spool_size"), spares(player));
}

function setCharges(player, value) {
  player.setAttribute(CHARGES_ATTRIBUTE, value);
  sendVarbits(player);
}

function carriesSpool(player) {
  return player.getInventory().contains(spoolId);
}

/** The spool as a source of bow strings for stringing, while it is carried. */
const SOURCE = {
  count: (player) => (carriesSpool(player) ? charges(player) : 0),
  take(player, amount) {
    if (!carriesSpool(player)) return 0;
    const taken = Math.min(amount, charges(player));
    if (taken > 0) setCharges(player, charges(player) - taken);
    return taken;
  },
};

/** Transcript amounts are written with thousands separators (2,000, 10,000, 100,000). */
function count(amount) {
  return String(amount).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** {{tbox}} on the spool: the item box, whose text also goes to the chat. */
function itemBox(player, text) {
  const { DialogueChainBuilder, ItemStatementDialogue } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new ItemStatementDialogue(0, spoolId, text),
  ));
}

/** Wiki (Bow string spool): noted strings need a bank. The same check the reagent pouch uses. */
function nearBank(player) {
  const query = { player };
  Shared.getApi().emitCustomEvent("league:near-bank", query);
  return query.near === true;
}

function checkSpool({ player }) {
  player.sendMessage(`Your spool has ${count(charges(player))} of ${count(capacity(player))} strings.`);
}

/** Moves bow strings and their notes from the inventory onto the spool, up to its capacity. */
function fill(player) {
  const inventory = player.getInventory();
  let room = capacity(player) - charges(player);
  let held = 0;
  for (const id of [bowStringId, notedBowString()]) held += inventory.getAmount(id);
  if (held <= 0) {
    player.sendMessage("You have no bow strings to add.");
    return;
  }
  // A full spool has no line in the transcript.
  if (room <= 0) return;
  let added = 0;
  for (const id of [bowStringId, notedBowString()]) {
    const moved = Math.min(room, inventory.getAmount(id));
    if (moved <= 0) continue;
    inventory.deleteNumber(id, moved);
    room -= moved;
    added += moved;
  }
  if (added <= 0) return;
  setCharges(player, charges(player) + added);
  // `fletching:spool-filled` { player, added, stored } (a league's "Store some / 10,000 bowstrings in a spool").
  Shared.getApi().emitCustomEvent("fletching:spool-filled", { player, added, stored: charges(player) });
  player.sendMessage(added === 1
    ? "You add a string to your spool."
    : `You add ${count(added)} strings to your spool.`);
}

function fillSpool({ player }) {
  fill(player);
}

/** How many of `requested` the inventory can take: a note stack, or one unnoted string per free slot. */
function roomFor(player, noted, requested) {
  const inventory = player.getInventory();
  if (requested <= 0) return 0;
  if (noted) return inventory.getAddableAmount(new core.Item(notedBowString(), requested));
  return Math.min(requested, inventory.getFreeSlots());
}

/** Puts `requested` strings back, as notes or items, and returns how many moved. Nothing moved says nothing. */
function give(player, noted, requested) {
  const taken = Math.min(charges(player), roomFor(player, noted, requested));
  if (taken <= 0) return 0;
  player.getInventory().addItem(new core.Item(noted ? notedBowString() : bowStringId, taken));
  setCharges(player, charges(player) - taken);
  return taken;
}

function took(player, taken) {
  player.sendMessage(taken === 1
    ? "You take a string from your spool."
    : `You take ${count(taken)} strings from your spool.`);
}

function takeOne(player, noted) {
  const taken = give(player, noted, 1);
  if (taken !== 1) return;
  took(player, taken);
  player.sendMessage("One bow string is put into inventory.");
}

function takeAll(player, noted) {
  const taken = give(player, noted, charges(player));
  if (taken <= 0) return;
  took(player, taken);
  player.sendMessage("As many bow strings are put into your inventory as fits.");
}

function takeSome(player, noted) {
  player.setEnteredAmountAction({
    execute(amount) {
      const taken = give(player, noted, amount);
      if (taken <= 0) return;
      took(player, taken);
      player.sendMessage("X amount of bow strings put into inventory as long as they fit.");
    },
  });
  player.getPacketSender().sendEnterAmountPrompt("Enter amount:");
}

/**
 * Empty's cache submenu is Strings, then Notes. One stored string skips the menu. More than one
 * asks Take one / Take all / Take X (only at three or more) / Cancel.
 */
function emptySpool(event) {
  const { player, subOption } = event;
  if (subOption !== "Strings" && subOption !== "Notes") return false;
  const noted = subOption === "Notes";
  if (noted && !nearBank(player)) {
    itemBox(player, "You must be in a bank to take noted strings.");
    return;
  }
  const stored = charges(player);
  if (stored <= 0) {
    itemBox(player, "The spool has no string on it.");
    return;
  }
  // One left: no menu, only the action line.
  if (stored === 1) {
    const taken = give(player, noted, 1);
    if (taken === 1) player.sendMessage("One bow string is put into inventory.");
    return;
  }
  const { DialogueChainBuilder, OptionDialogue } = core;
  const options = ["Take one.", "Take all."];
  if (stored >= 3) options.push("Take X.");
  options.push("Cancel.");
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new OptionDialogue(0, {
      executeOption(option) {
        player.getPacketSender().sendInterfaceRemoval();
        const choice = Number(option);
        if (choice === 1) takeOne(player, noted);
        else if (choice === 2) takeAll(player, noted);
        else if (choice === 3 && stored >= 3) takeSome(player, noted);
      },
    }, ...options).setTitle(`Your spool has ${count(stored)} of ${count(capacity(player))} strings.`),
  ));
}

function stringsOnSpool(event) {
  fill(event.player);
  event.handled = true;
}

/** A spare spool used on a spool raises its capacity, up to six spools. */
function combineSpools(event) {
  const { player } = event;
  event.handled = true;
  if (player.getInventory().getAmount(spoolId) < 2) return;
  if (spares(player) >= CAPACITY_BY_SPARES.length - 1) {
    itemBox(player, "The spool can't be made any bigger.");
    return;
  }
  player.getInventory().deleteNumber(spoolId, 1);
  player.setAttribute(SPARES_ATTRIBUTE, spares(player) + 1);
  sendVarbits(player);
  const held = ["500", "2,000", "5,000", "10,000", "100,000"][spares(player) - 1];
  itemBox(player, `You combine the spools. Your spool can now hold ${held} strings.`);
}

/** "crafting:spun" { player, itemId, amount }: spun bow strings go onto a carried spool. */
function absorbSpun(event) {
  const { player, itemId, amount } = event;
  if (itemId !== bowStringId || !carriesSpool(player)) return;
  const stored = Math.min(amount, capacity(player) - charges(player), player.getInventory().getAmount(bowStringId));
  if (stored <= 0) return;
  player.getInventory().deleteNumber(bowStringId, stored);
  setCharges(player, charges(player) + stored);
  // Spun strings are stored as hand-filled ones are (`fletching:spool-filled`).
  Shared.getApi().emitCustomEvent("fletching:spool-filled", { player, added: stored, stored: charges(player) });
}

function login({ player }) {
  sendVarbits(player);
}

function init(api) {
  core = api.core;
  spoolId = Shared.itemId("BOW_STRING_SPOOL");
  bowStringId = Shared.itemId("BOW_STRING");
  Shared.registerVirtualMaterial(bowStringId, SOURCE);
  Shared.addTriggerAlias(spoolId, bowStringId);
}

function attach(api) {
  api.persistAttribute(CHARGES_ATTRIBUTE, 0);
  api.persistAttribute(SPARES_ATTRIBUTE, 0);
  api.onPlayerLogin(login);
  api.onItemAction("Bow string spool", { Fill: fillSpool, Check: checkSpool, Empty: emptySpool });
  api.onItemOnItem("Bow string", "Bow string spool", stringsOnSpool);
  api.onItemOnItem("Bow string spool", "Bow string spool", combineSpools, { noted: false });
  api.onCustomEvent("crafting:spun", absorbSpun);
}

module.exports = { init, attach, CAPACITY_BY_SPARES, CHARGES_ATTRIBUTE };
