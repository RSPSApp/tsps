const BANK_SETTINGS_BUTTON_IDS = new Set([32503, 32512, 32513]);
const BANK_MAIN_BUTTON_IDS = new Set([
  50013,
  5386,
  5387,
  8130,
  8131,
  50004,
  50007,
  5384,
  50001,
  50010,
]);
const BANK_TAB_SELECT_START = 50070;
const BANK_SETTINGS_INTERFACE_ID = 32500;
const BANK_OPEN_DEBOUNCE_TICKS = 1;
const lastBankOpenAt = new WeakMap();

function isBankTabSelectButton(api, buttonId) {
  if (!Number.isInteger(buttonId) || buttonId < BANK_TAB_SELECT_START) {
    return false;
  }
  const offset = buttonId - BANK_TAB_SELECT_START;
  if (offset % 4 !== 0) {
    return false;
  }
  const bankTab = offset / 4;
  return bankTab >= 0 && bankTab < api.core.Bank.TOTAL_BANK_TABS;
}

function isBankButtonForInterface(api, interfaceId, buttonId) {
  if (interfaceId === BANK_SETTINGS_INTERFACE_ID) {
    return BANK_SETTINGS_BUTTON_IDS.has(buttonId);
  }
  if (interfaceId === api.core.Bank.MAIN_INTERFACE_ID) {
    return (
      BANK_MAIN_BUTTON_IDS.has(buttonId) || isBankTabSelectButton(api, buttonId)
    );
  }
  return false;
}

function openBank(api, player) {
  const { Bank, PlayerStatus, World } = api.core;
  if (!player) {
    return false;
  }
  const now = World.getProcessCycle();
  const lastOpenAt = lastBankOpenAt.get(player) ?? -Infinity;
  if (now - lastOpenAt < BANK_OPEN_DEBOUNCE_TICKS) {
    return true;
  }
  lastBankOpenAt.set(player, now);

  if (
    Bank.isOpen(player)
  ) {
    return true;
  }

  player.getBank(player.getCurrentBankTab()).open();
  return true;
}

function handleBankButton(api, player, buttonId) {
  if (!player) {
    return false;
  }
  if (!Number.isInteger(buttonId)) {
    return false;
  }
  const interfaceId = player.getInterfaceId?.();
  if (!isBankButtonForInterface(api, interfaceId, buttonId)) {
    return false;
  }
  return api.core.Bank.handleButton(player, buttonId, 0) === true;
}

function handleBankInterfaceAction(api, player, buttonId, action) {
  if (!player) {
    return false;
  }
  if (!Number.isInteger(buttonId) || !Number.isInteger(action)) {
    return false;
  }
  const interfaceId = player.getInterfaceId?.();
  if (!isBankButtonForInterface(api, interfaceId, buttonId)) {
    return false;
  }
  return api.core.Bank.handleButton(player, buttonId, action) === true;
}

function openBankFromInteraction(api, { player }) {
  return openBank(api, player);
}

/**
 * A booth's Bank, unless the content that owns it says nobody serves there yet ("bank:booth-closed"
 * { player, object, closed }: Burgh de Rott's booth before In Aid of the Myreque's banker). A closed
 * booth is left to that content's own handler.
 */
function openBankFromBooth(api, event) {
  const request = { player: event.player, object: event.object, objectId: event.objectId, closed: false };
  api.emitCustomEvent("bank:booth-closed", request);
  if (request.closed) return false;
  return openBankFromInteraction(api, event);
}

/** Bank tables and the Bank buffalo, which the name registrations above do not cover. */
function openBankFromBankObject(api, event) {
  const option = event.definition?.getInteractions?.()?.[event.clickType - 1];
  const name = String(event.definition?.getName?.() ?? "").replace(/<[^>]*>/g, "").toLowerCase();
  if ((name !== "bank table" && name !== "bank buffalo") || (option !== "Bank" && option !== "Use")) return;
  event.handled = true;
  openBankFromBooth(api, event);
}

function talkToBanker(api, event) {
  const request = { ...event, variant: "standard-dialogue", handled: false };
  api.emitCustomEvent("npc-dialogue:start", request);
  return request.handled;
}

/** "I'd like to access my bank account, please." from any NPC that banks (Gnome, Ghost, Nardah, Sirsal bankers...). */
function bankerDialogueAction(api, event) {
  if (event.handled || event.action !== "open_interface" || event.target !== "Bank") return;
  const definition = event.definition;
  if (definition?.getName?.() !== "Banker" && !definition?.getActions?.()?.includes?.("Bank")) return;
  event.handled = true;
  // Changing the current dialogue also tells transcript playback not to close the bank.
  event.player.getDialogueManager().reset();
  openBank(api, event.player);
}

function bankButton(api, event) {
  if (handleBankButton(api, event.player, event.buttonId)) event.handled = true;
}

function bankInterfaceAction(api, event) {
  if (handleBankInterfaceAction(api, event.player, event.buttonId, event.action)) event.handled = true;
}

// OSRS Wiki Platinum_token and the official Boss Room Counters & Platinum Tokens
// update: use currency on a banker, booth or chest; exchange as much as fits.
const COINS_PER_TOKEN = 1000;
const MAX_STACK = 0x7fffffff;
const BANK_OBJECT_NAMES = new Set(["Bank booth", "Bank Booth", "Bank chest", "Bank Chest"]);

/** A loc's definition as the player sees it: Sophanem's booths and others are named and given options by a varbit. */
const objectDefinition = (event) => event.definition ?? event.object?.getDefinition?.();

/**
 * Whether items are used on this loc as on a bank, by the options the player sees on it: Bank (booths, counters, tables,
 * bank animals), Use beside Collect (Sleeping Giants' "Big chest"), or either of the two on a booth or a chest by name.
 * One with none of them (a shut chest, a booth nobody uses) is no bank.
 */
function isBankObject(event) {
  if (!event.object) return false;
  const definition = objectDefinition(event);
  const options = definition?.getInteractions?.() ?? [];
  const [use, collect] = [options.includes("Use"), options.includes("Collect")];
  return options.includes("Bank") || (use && collect) || (BANK_OBJECT_NAMES.has(definition?.getName?.()) && (use || collect));
}

const npcDefinition = (event) => event.definition ?? event.target?.getDefinition?.();

/** Bankers who charge to open the bank: no source says whether they exchange notes, or for how much, so they are left alone. */
const CHARGING_BANKERS = new Set(["Eniola", "Odovacar"]);

/** A banker, by that name or one of their own (Gnome banker, Nardah Banker, Jade): an NPC with a banker's Bank and Collect. */
function isBanker(event) {
  const definition = npcDefinition(event);
  const name = definition?.getName?.();
  const options = definition?.getActions?.() ?? [];
  return name === "Banker" || (options.includes("Bank") && options.includes("Collect") && !CHARGING_BANKERS.has(name));
}

const banksForItems = (event, definition) => isBankObject(event) || definition?.getName?.() === "Banker"
  || (event.target && definition?.getActions?.()?.includes?.("Bank"));

/**
 * Any item used on a booth, a chest or a banker where nobody serves yet: the same question as a booth's Bank
 * ("bank:booth-closed", here with the `item` and, at a banker, the `npc`). The content that answers gives its own
 * `message`, or sets `answered` when it has told the player itself (a talk); nothing is taken or exchanged. Heard before
 * every handler below.
 */
function refuseWhereClosed(api, event) {
  const definition = event.object ? objectDefinition(event) : event.definition ?? event.target?.getDefinition?.();
  if (!banksForItems(event, definition)) return;
  const request = { player: event.player, object: event.object, objectId: event.objectId, npc: event.target, item: event.item, closed: false, message: null, answered: false };
  api.emitCustomEvent("bank:booth-closed", request);
  if (!request.closed) return;
  event.handled = true;
  if (!request.answered) event.player.sendMessage(request.message ?? "Nothing interesting happens.");
}

/** What the bank says about an item used on it: a banker says it himself, a booth or a chest shows it in a plain box. */
function bankSays(api, event, text, expression) {
  const { DialogueChainBuilder, NpcDialogue, StatementDialogue } = api.core;
  const npcId = event.npcId ?? event.target?.getId?.() ?? api.core.CacheDefinitions.getNpcId("banker1_new");
  event.player.getDialogueManager().startDialogues(new DialogueChainBuilder()
    .add(event.object ? new StatementDialogue(0, text) : new NpcDialogue(0, npcId, text, npcDefinition(event)?.getName?.() ?? "Banker", expression)));
}

/**
 * For a bank's question: whether the player is still at the bank that asked when they answer. Walking off closes the
 * question; this covers any other way of leaving, and a booth or a chest that is no longer there.
 */
function askedAt(api, { player, object }) {
  const from = player.getLocation().clone();
  return () => player.getLocation().equals(from)
    && (!object || api.core.MapObjects.stillStands(player, object.getId(), object.getLocation(), object, true));
}

/**
 * An unnoted item used on a booth, a chest or a banker, for the content whose item it is
 * ("bank:item-used" { player, item, slot, handled }: a fish crate), before the banker's own answers.
 */
function useItemAtBank(api, event, definition, slot) {
  const item = banksForItems(event, definition) && event.player.getInventory().getItems()[slot];
  if (!item || item.getId() !== event.itemId) return;
  const request = { player: event.player, item, slot, handled: false };
  api.emitCustomEvent("bank:item-used", request);
  if (request.handled) event.handled = true;
}

function inventorySignature(items) {
  return JSON.stringify(items.map(item => [item.getId(), item.getAmount(), item.getMeta()]));
}

function exchangeItems(api, inventory, itemId, slot) {
  const { COINS, PLATINUM_TOKEN } = api.core.ItemIdentifiers;
  if (itemId !== COINS && itemId !== PLATINUM_TOKEN) return null;
  const items = inventory.getCopiedItems();
  const source = items[slot];
  if (!source || source.getId() !== itemId || source.getMeta() != null) return null;
  const held = source.getAmount();
  if (!Number.isSafeInteger(held) || held <= 0 || held > MAX_STACK) return null;
  const toTokens = itemId === COINS;
  const targetId = toTokens ? PLATINUM_TOKEN : COINS;
  const targetSlot = items.findIndex(item => item.getId() === targetId && item.getMeta() == null);
  const targetAmount = targetSlot < 0 ? 0 : items[targetSlot].getAmount();
  if (!Number.isSafeInteger(targetAmount) || targetAmount < 0 || targetAmount > MAX_STACK) return null;
  const count = Math.min(toTokens ? Math.floor(held / COINS_PER_TOKEN) : held,
    Math.floor((MAX_STACK - targetAmount) / (toTokens ? 1 : COINS_PER_TOKEN)));
  if (count <= 0) return null;
  const remaining = held - count * (toTokens ? COINS_PER_TOKEN : 1);
  const emptySlot = items.findIndex(item => item.getId() <= 0 || item.getAmount() <= 0);
  const destination = targetSlot >= 0 ? targetSlot : remaining === 0 ? slot : emptySlot;
  if (destination < 0) return null;
  items[slot] = remaining ? source.setAmount(remaining) : new api.core.Item(-1, 0);
  items[destination] = new api.core.Item(targetId, targetAmount + count * (toTokens ? 1 : COINS_PER_TOKEN));
  return items;
}

function confirmExchange(api, event, slot) {
  const { player, itemId } = event;
  const inventory = player.getInventory();
  const { COINS, PLATINUM_TOKEN } = api.core.ItemIdentifiers;
  if (itemId !== COINS && itemId !== PLATINUM_TOKEN || !Number.isInteger(slot)
    || inventory.forSlot(slot)?.getId() !== itemId) return;
  event.handled = true;
  const replacement = exchangeItems(api, inventory, itemId, slot);
  if (!replacement) {
    // Recorded on a booth (rsprox 226/01647 tick 15, a box) and at a banker (226/01646 tick 24, with chatsad2, 611).
    if (itemId === COINS && inventory.getAmount(COINS) < COINS_PER_TOKEN) {
      bankSays(api, event, "You need at least 1,000 coins to exchange them for platinum tokens.", 611);
    } else player.sendMessage("You don't have room to exchange that currency.");
    return;
  }
  const stillHere = askedAt(api, event);
  const signature = inventorySignature(inventory.getItems());
  const manager = player.getDialogueManager();
  let consumed = false;
  const dialogue = new api.core.OptionDialogue(0, { executeOption: option => {
    if (consumed || manager.getCurrent() !== dialogue) return;
    if (option !== 1 && option !== 2) return;
    consumed = true;
    player.getPacketSender().sendInterfaceRemoval();
    if (option !== 1 || !stillHere() || inventorySignature(inventory.getItems()) !== signature) return;
    // Publish the fully validated inventory in one mutation. Container.add clamps
    // overflowing stacks, so delete/add would silently destroy currency here.
    inventory.setItems(replacement);
    inventory.refreshItems();
    // rsprox_transcripts/226/01645.txt: a mesbox (objectbox_double) with coins_1000 (1003) and the token model (3991).
    manager.startDialogues(new api.core.DialogueChainBuilder().add(new api.core.DoubleItemStatementDialogue(0, 1003, 3991,
      itemId === COINS ? "The bank exchanges your coins for platinum tokens." : "The bank exchanges your platinum tokens for coins.")));
  } }, "Yes", "No").setTitle(itemId === COINS
    ? "Exchange your coins for platinum tokens?" : "Exchange your platinum tokens for coins?");
  manager.startDialogues(new api.core.DialogueChainBuilder().add(dialogue));
}

function useCurrencyOnBanker(api, event) {
  if (!isBanker(event)) return;
  const { COINS, PLATINUM_TOKEN } = api.core.ItemIdentifiers;
  if (event.itemId === COINS || event.itemId === PLATINUM_TOKEN) confirmExchange(api, event, event.slot);
}

/** Any other unnoted item, after every item's own use on that banker. */
function useItemOnBanker(api, event) {
  const { COINS, PLATINUM_TOKEN } = api.core.ItemIdentifiers;
  if (!isBanker(event) || event.itemId === COINS || event.itemId === PLATINUM_TOKEN) return;
  // rsprox_transcripts/226/01645.txt (tick 4882, a Mort myre pear): any other unnoted item gets the banker's line.
  event.handled = true;
  // Recorded with chatsad2 (611, DialogueExpression.VERY_SAD): rsprox 226/01645 tick 4882, 234/03299.
  bankSays(api, event, "Hand me a banknote, and I'll try to convert it to an item.", 611);
}

/** How many of the notes in `slot` the inventory can take unnoted: the free slots, and the note's own once it empties. */
function unnoteCount(inventory, slot) {
  const held = inventory.forSlot(slot)?.getAmount() ?? 0;
  const free = inventory.getFreeSlots();
  return held <= free + 1 ? held : free;
}

const NO_ROOM = "You don't have any inventory space.";

function unnoteOnBanker(api, event) {
  if (isBanker(event)) unnote(api, event, event.slot);
}

/** A booth or a chest exchanges notes as its banker does (Wiki: Bank note). Ours: with no room, his words in a plain box. */
function unnoteOnBankObject(api, event) {
  if (isBankObject(event)) unnote(api, event, event.itemSlot);
}

/**
 * A banknote used on a banker (rsprox_transcripts/226/01645.txt), a booth or a chest: "Un-note the banknotes?" Yes/No
 * ("the banknote?" for a single one, 229/910944.txt tick 187), then as many as the inventory can take come back unnoted
 * with "The bank exchanges your banknotes for items." ("your banknote for an item." for one). With no room, only that line. No
 * PIN is asked for, and Ultimate Ironmen may (Wiki: Bank note, Ultimate Ironman Mode), so this does not ask onCanBank. A
 * note of no item is left alone.
 */
function unnote(api, event, slot) {
  const { player, itemId } = event;
  const { ItemDefinition, DialogueChainBuilder, ItemStatementDialogue } = api.core;
  const definition = ItemDefinition.forId(itemId);
  const inventory = player.getInventory();
  if (!definition?.isNoted?.() || !Number.isInteger(slot) || inventory.forSlot(slot)?.getId() !== itemId) return;
  const unnoted = definition.unNote();
  if (unnoted === itemId) return;
  event.handled = true;
  if (unnoteCount(inventory, slot) <= 0) {
    // Recorded with chatsad1 (610, DialogueExpression.SLIGHTLY_SAD): rsprox 226/01645.
    bankSays(api, event, NO_ROOM, 610);
    return;
  }
  const stillHere = askedAt(api, event);
  api.sendMultiChatboxPrompt(player, inventory.forSlot(slot).getAmount() === 1 ? "Un-note the banknote?" : "Un-note the banknotes?", "Yes", () => {
    if (!stillHere() || inventory.forSlot(slot)?.getId() !== itemId) return;
    const count = unnoteCount(inventory, slot);
    if (count <= 0) return;
    // From the clicked stack, and with its data: a mark on the note (UnpaidWeapons.js) goes along to the item.
    const items = inventory.forSlot(slot).clone().setId(unnoted).setAmount(count);
    inventory.deleteAtSlot(slot, count);
    inventory.addItem(items);
    inventory.refreshItems();
    // "bank:unnoted" { player, itemId, count }: notes exchanged for items at a bank (Deadman's eating block hears it).
    api.emitCustomEvent("bank:unnoted", { player, itemId: unnoted, count });
    const text = count === 1 ? "The bank exchanges your banknote for an item." : "The bank exchanges your banknotes for items.";
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ItemStatementDialogue(0, unnoted, text)));
  }, "No", () => {});
}

// OSRS Wiki Rune_pouch_note: used on a banker or bank booth the note becomes one Rune pouch, or
// "You already have one of those." when the player owns a pouch. Noted-ness is not filtered: the
// note shares a cache noteId link with item 24588, so the noted hooks must not see it first.
function ownsRunePouch(api, player) {
  const { RUNE_POUCH, RUNE_POUCH_L_, DIVINE_RUNE_POUCH, DIVINE_RUNE_POUCH_L_ } = api.core.ItemIdentifiers;
  const ids = [RUNE_POUCH, RUNE_POUCH_L_, DIVINE_RUNE_POUCH, DIVINE_RUNE_POUCH_L_];
  // By amount: an empty bank placeholder keeps the pouch's id with amount 0 and is not a pouch.
  const held = (container) => ids.some((id) => container.getAmount(id) > 0);
  return held(player.getInventory())
    || player.getBanks().some((bank, index) => bank && index !== api.core.Bank.BANK_SEARCH_TAB_INDEX && held(bank));
}

/** Carried or banked, open or closed: LootingBag answers. */
function ownsLootingBag(api, player) {
  const request = { player, owned: false };
  api.emitCustomEvent("looting-bag:owned", request);
  return request.owned === true;
}

/** The Rune pouch note, and the Looting bag note, which its Wiki page has exchanged at the same places. */
function exchangeRunePouchNote(api, event, slot) {
  const { player, itemId } = event;
  const { RUNE_POUCH_NOTE, RUNE_POUCH, LOOTING_BAG_NOTE, LOOTING_BAG } = api.core.ItemIdentifiers;
  const inventory = player.getInventory();
  const bagNote = itemId === LOOTING_BAG_NOTE;
  if ((itemId !== RUNE_POUCH_NOTE && !bagNote) || !Number.isInteger(slot) || inventory.forSlot(slot)?.getId() !== itemId) return false;
  event.handled = true;
  if (bagNote ? ownsLootingBag(api, player) : ownsRunePouch(api, player)) {
    player.sendMessage("You already have one of those.");
    return true;
  }
  // A single note frees its own slot; a stack needs a free one for the pouch.
  if (inventory.forSlot(slot).getAmount() > 1 && inventory.getFreeSlots() <= 0) {
    player.sendMessage("You don't have enough inventory space.");
    return true;
  }
  inventory.deleteAtSlot(slot, 1, false);
  inventory.add(new api.core.Item(bagNote ? LOOTING_BAG : RUNE_POUCH, 1), false);
  inventory.refreshItems();
  player.sendMessage("You exchange the promissory note.");
  return true;
}

function useRunePouchNoteOnBanker(api, event) {
  if (isBanker(event)) exchangeRunePouchNote(api, event, event.slot);
}

function useRunePouchNoteOnBankObject(api, event) {
  if (isBankObject(event)) exchangeRunePouchNote(api, event, event.itemSlot);
}

function useCurrencyOnBankObject(api, event) {
  if (isBankObject(event)) confirmExchange(api, event, event.itemSlot);
}

/** Any other unnoted item on a booth (rsprox 1647 tick 21, a tinderbox; also a Colosseum bank, 4110 tick 49): a box, nothing taken. */
function useItemOnBankObject(api, event) {
  if (!isBankObject(event)) return;
  event.handled = true;
  bankSays(api, event, "Use a banknote on the bank to convert it to an item.");
}

module.exports = {
  name: "BankBooths",
  description: "Opens the bank from bank booths, bank chests and Banker NPCs, and handles the bank tab and settings buttons.",
  handleBankButton,
  handleBankInterfaceAction,
  register(api) {
    api.onObjectInteraction("Bank booth", { Bank: openBankFromBooth.bind(null, api), Use: openBankFromBooth.bind(null, api) });
    // Burgh de Rott's booth (12798) is named "Bank Booth" in the cache.
    api.onObjectInteraction("Bank Booth", { Bank: openBankFromBooth.bind(null, api) });
    api.onObjectInteraction("Bank chest", { Use: openBankFromInteraction.bind(null, api) });
    api.onObjectInteraction("Bank Chest", { Use: openBankFromInteraction.bind(null, api) });
    // Sleeping Giants' foundry chest (43866), the only "Big chest" with options: Use banks
    // (rsprox captures 1001431, 1001436, 1001438: bankmain on the arrival tick).
    api.onObjectInteraction("Big chest", { Use: openBankFromInteraction.bind(null, api) });
    api.onObjectInteraction(openBankFromBankObject.bind(null, api));
    api.onNpcInteraction("Banker", { "Talk-to": talkToBanker.bind(null, api), Bank: openBankFromInteraction.bind(null, api) });
    api.onCustomEvent("npc-dialogue:action", bankerDialogueAction.bind(null, api));
    api.onItemOnNpc(refuseWhereClosed.bind(null, api));
    api.onItemOnObject(refuseWhereClosed.bind(null, api));
    api.onItemOnNpc(useRunePouchNoteOnBanker.bind(null, api));
    api.onItemOnObject(useRunePouchNoteOnBankObject.bind(null, api));
    api.onItemOnNpc((event) => useItemAtBank(api, event, event.definition ?? event.target?.getDefinition?.(), event.slot), { noted: false });
    api.onItemOnObject((event) => useItemAtBank(api, event, objectDefinition(event), event.itemSlot), { noted: false });
    api.onItemOnNpc(useCurrencyOnBanker.bind(null, api), { noted: false });
    api.onItemOnNpc(unnoteOnBanker.bind(null, api), { noted: true });
    api.onItemOnObject(useCurrencyOnBankObject.bind(null, api), { noted: false });
    api.onItemOnObject(unnoteOnBankObject.bind(null, api), { noted: true });
    // After every item's own use there (Dream Mentor, a fish crate).
    api.onItemOnNpc(useItemOnBanker.bind(null, api), { noted: false, fallback: true });
    api.onItemOnObject(useItemOnBankObject.bind(null, api), { noted: false, fallback: true });
    api.onButtonClick(bankButton.bind(null, api));
    api.onInterfaceActionClick(bankInterfaceAction.bind(null, api));
  },
};
