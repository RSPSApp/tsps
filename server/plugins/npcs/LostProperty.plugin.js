/**
 * The Lost Property shop (https://oldschool.runescape.wiki/w/Lost_Property_shop), run by Perdu
 * and Chris: it sells back quest, miniquest, diary and activity rewards, each only to a player
 * who has unlocked it. Trade opens the cache's lost_property interface (557), as live does
 * (rsprox 1000372 t5822, 3178): its init script (lost_property_init, 226) draws enum 767's
 * entries and enum 768's prices, and the server only sends which entries show (two masks) and
 * which one was just bought. This plugin decides what one player sees, from
 * ./data/lost-property.json.
 *
 * - An entry shows once one of its rows is unlocked, and only while the player owns none of the
 *   item (inventory, worn or bank), except for the Wiki's exceptions list ("multiples").
 * - Buy takes the entry's price and hands over one item, then reopens the list with that entry
 *   picked (rsprox 1000372 t5825-5827). Short of coins: "That costs <n> coins."; no room:
 *   "You don't have space to take that." (rsprox 3178 t8143, t8310).
 * - Entries that stand for several items (god capes, imbued god capes, Ava's devices) close the
 *   list for a "Select an option" menu of the unlocked ones (rsprox 3178 t9651, t11359); the
 *   god capes then ask "How many would you like?" (t9654).
 * - A "multiples" item already owned asks "You already own this item." first, with "Buy more,
 *   and don't ask me again." (rsprox 3178 t11348).
 * - The diary entries sell the highest claimed tier of their diary's reward.
 *
 * The fee comes out of the inventory first, then the bank, when the inventory is short (Wiki:
 * "taken directly from the player's bank"). Not done: items kept in the player-owned house
 * counting as owned, and Perdu's owed quest experience (greeting, below).
 */
const DATA = require("./data/lost-property.json");

const DIARY_TIERS = ["elite", "hard", "medium", "easy"];

let pluginApi;
let core;
/** Stock item id -> its row, with ids resolved. */
let rows = null;

function itemId(name) {
  const id = core.ItemIdentifiers[name];
  if (typeof id !== "number") throw new Error(`lost-property.json: unknown item ${name}`);
  return id;
}

function rowsByItem() {
  if (rows) return rows;
  rows = new Map();
  for (const entry of DATA.items) {
    rows.set(itemId(entry.item), {
      ...entry,
      id: itemId(entry.item),
      display: entry.display ? itemId(entry.display) : null,
      owned: (entry.owned ?? [entry.item]).map(itemId),
      tiers: entry.tiers?.map(itemId) ?? null,
      carrying: entry.carrying ? itemId(entry.carrying) : null,
    });
  }
  return rows;
}

/** Carried, worn or banked; a bank placeholder is not the item. */
const owns = (player, ids) => core.Bank.owns(player, ids);

/** Answered by the quest runtime; a quest this server doesn't have is null, and keeps the row hidden. */
function questState(player, name, event, field) {
  const request = { player, name, [field]: null };
  pluginApi.emitCustomEvent(event, request);
  return request[field] === true;
}

/** The stock id of the highest diary tier this player claimed, or null. */
function claimedTier(player, row) {
  for (const tier of DIARY_TIERS) {
    const request = { player, diary: row.diary, tier, claimed: null };
    pluginApi.emitCustomEvent("diary:is-reward-claimed", request);
    if (request.claimed === true) return row.tiers[3 - DIARY_TIERS.indexOf(tier)];
  }
  return null;
}

function unlocked(player, row) {
  if (row.quest && !questState(player, row.quest, "quest:is-complete", "complete")) return false;
  if (row.questStarted && !questState(player, row.questStarted, "quest:is-started", "started")) return false;
  if (row.diary && claimedTier(player, row) === null) return false;
  if (row.mageArenaCape) {
    const request = { player, received: null };
    pluginApi.emitCustomEvent("mage-arena:cape-received", request);
    if (request.received !== true) return false;
  }
  if (row.logged) {
    const request = { player, itemId: row.owned[0], count: 0 };
    pluginApi.emitCustomEvent("collection-log:obtained", request);
    if (!(request.count > 0)) return false;
  }
  if (row.level && player.getSkillManager().getMaxLevel(core.Skill[row.level.skill]) < row.level.level) return false;
  if (row.carrying !== null && !player.getInventory().contains(row.carrying)) return false;
  return true;
}

function available(player, itemId) {
  const row = rowsByItem().get(itemId);
  if (!row || !player) return false;
  return unlocked(player, row) && (row.multiples === true || !owns(player, row.owned));
}


const LIST_SCRIPT = 226; // lost_property_init
const MAINMODAL_OPEN_SCRIPT = 2524;
const ITEMS_ENUM = 767;
const PRICES_ENUM = 768;
const ENTRY_COUNT = 52; // lost_property_init draws entries 0-51
const LIST_EVENTS = (1 << 1) | (1 << 10); // OP1 Buy, OP10 Examine (rsprox 1000372 t5822)
const NO_WARNING_ATTRIBUTE = "lost-property:no-owned-warning";
const NO_SPACE = "You don't have space to take that.";
const QUANTITY_MODE = 20; // skillmulti_setup's first argument (rsprox 3178 t9654)
const QUANTITY_MAX = 28;

let ids = null;

function cache() {
  if (ids) return ids;
  const c = core.CacheDefinitions;
  const group = c.getInterfaceId("lost_property");
  const list = c.getComponentId("lost_property:list");
  if (group == null || list == null) throw new Error("lost_property interface missing from the cache");
  const items = c.getEnumValues(ITEMS_ENUM), prices = c.getEnumValues(PRICES_ENUM);
  const entries = [];
  for (let index = 0; index < ENTRY_COUNT; index++) {
    const display = items.get(index), price = prices.get(index);
    const members = [...rowsByItem().values()].filter((row) => (row.display ?? row.id) === display);
    entries.push({ index, display, price: Number(price), rows: members });
  }
  ids = { group, list, entries };
  return ids;
}

function entryOf(index) {
  return Number.isInteger(index) ? cache().entries[index] ?? null : null;
}

/** lost_property_init's two masks: entries 0-31, then 32-51. */
function masks(player) {
  const result = [0, 0];
  for (const entry of cache().entries) {
    if (!entry.rows.some((row) => available(player, row.id))) continue;
    result[entry.index >> 5] |= 1 << (entry.index & 31);
  }
  return result;
}

function open(player, picked = -1) {
  if (!player || player.getHitpoints?.() <= 0) return;
  const { group, list } = cache();
  const sender = player.getPacketSender();
  sender.sendInterfaceScript(MAINMODAL_OPEN_SCRIPT, [-1, -1]); // toplevel_mainmodal_open, before every open
  sender.sendInterface(group);
  sender.sendInterfaceFlagsRange(list, 0, ENTRY_COUNT * 2 - 1, LIST_EVENTS);
  sender.sendClientScript(LIST_SCRIPT, ...masks(player), picked);
}

function trade(event) {
  const { player } = event;
  if (event.npcId !== core.NpcIdentifiers.PERDU && event.npcId !== core.NpcIdentifiers.CHRIS) return false;
  open(player);
  return true;
}

/**
 * Talk-to's "Show me what you've found/got." ends in the transcript's open_shop step. Live opens
 * the list as the player's line is continued (rsprox 3178 t6636); here it opens the
 * tick after, once the dialogue has closed the chatbox.
 */
function fromDialogue(request) {
  if (request.action !== "open_shop" || request.target !== "Lost Property shop") return;
  request.handled = true;
  request.end = true;
  const { player, npc } = request;
  const { Task, TaskManager } = core;
  // Keyed by the player's index, so a walk (walkToReset) drops it; logout cancels tasks keyed by
  // the Player object, not this one. Whatever the player started in the meantime (another
  // interface or conversation, a teleport away) wins over the list.
  TaskManager.submit(new (class extends Task {
    constructor() { super(1, player.getIndex()); }
    execute() {
      this.stop();
      if (player.getInterfaceId() !== -1 || player.getDialogueManager?.()?.isActive?.()) return;
      if (npc?.getLocation && !player.getLocation().isWithinDistance(npc.getLocation(), 2)) return;
      open(player);
    }
  })());
}

/**
 * Perdu's first line (Wiki: Transcript:Perdu). Live offers the experience owed for quests finished before
 * their rewards were raised (30 November 2022, 3 November 2026). Our saves keep no record of the
 * experience a quest paid, so nobody is known to be owed any: he greets everyone with his shop, as the
 * Lumbridge Guide skips the same offer (lumbridgeguide/Dialogue.LumbridgeGuide.js).
 */
function greeting({ pages, text }) {
  if (!pages?.some(({ page }) => page === "Perdu")) return null;
  if (text === "If the player has experience to claim:") return false;
  if (text === "If the player does not have experience to claim:") return true;
  return null;
}

function listOpen(player) {
  return player.getInterfaceId() === cache().group && player.getHitpoints?.() > 0;
}

function click(event) {
  const { player } = event;
  const { list } = cache();
  if (event.buttonId !== list) return;
  event.handled = true;
  if (!listOpen(player)) return;
  const op = event.opId ?? event.action;
  // The list draws each entry as an item (even child) and its price (odd child).
  const entry = event.slot % 2 === 0 ? entryOf(event.slot / 2) : null;
  if (!entry) return;
  if (op === 10) {
    player.sendMessage(core.ItemDefinition.forId(entry.display)?.getExamine?.() ?? "");
    return;
  }
  if (op !== 1) return;
  const rows = entry.rows.filter((row) => available(player, row.id));
  if (rows.length === 0) return;
  if (entry.rows.length === 1) {
    choose(player, entry, rows[0]);
    return;
  }
  player.getPacketSender().sendInterfaceRemoval();
  pluginApi.sendMultiChatboxPrompt(player, "Select an option",
    ...rows.flatMap((row) => [row.label ?? itemName(row.id), () => choose(player, entry, row)]),
    // rsprox 3178 t10447-10448: Cancel reopens the list with the entry picked.
    "Cancel", () => open(player, entry.index));
}

function itemName(id) {
  return core.CacheDefinitions.getItem(id)?.name ?? "null";
}

function choose(player, entry, row) {
  if (!available(player, row.id)) return;
  if (row.multiples === true && owns(player, row.owned) && player.getAttribute(NO_WARNING_ATTRIBUTE) !== true) {
    player.getPacketSender().sendInterfaceRemoval();
    pluginApi.sendMultiChatboxPrompt(player, "You already own this item.",
      `Buy more for ${entry.price.toLocaleString("en-US")} coins.`, () => amount(player, entry, row),
      "Buy more, and don't ask me again.", () => {
        player.setAttribute(NO_WARNING_ATTRIBUTE, true);
        amount(player, entry, row);
      },
      // Ours (not recorded): as Cancel on the choice menu, the list comes back.
      "Don't buy any more.", () => open(player, entry.index));
    return;
  }
  amount(player, entry, row);
}

function amount(player, entry, row) {
  if (row.quantity !== true) {
    buy(player, entry, row, 1);
    return;
  }
  player.getPacketSender().sendCreationMenu(new core.CreationMenu("How many would you like?", [row.id], {
    execute: (_item, count) => buy(player, entry, row, count),
  }, { mode: QUANTITY_MODE, maxAmount: QUANTITY_MAX, labels: [itemName(row.id)] }));
}

function buy(player, entry, row, count) {
  const wanted = Math.max(1, Math.min(QUANTITY_MAX, Math.floor(Number(count) || 1)));
  let bought = 0;
  for (let n = 0; n < wanted; n++) {
    if (!available(player, row.id)) break;
    const deliver = row.diary ? claimedTier(player, row) ?? row.id : row.id;
    const item = new core.Item(deliver, 1);
    // Ours: which refusal comes first when both apply isn't recorded; space is checked first.
    if (player.getInventory().getAddableAmount(item) < 1) {
      if (bought === 0) player.sendMessage(NO_SPACE);
      break;
    }
    if (!pay(player, entry.price)) {
      if (bought === 0) player.sendMessage(`That costs ${entry.price.toLocaleString("en-US")} coins.`);
      break;
    }
    // Vorkath's head goes with the coins (rsprox 227/910530 t34186).
    if (row.carrying !== null) player.getInventory().deleteNumber(row.carrying, 1);
    player.getInventory().add(item);
    bought++;
  }
  if (bought > 0) open(player, entry.index);
  else if (!listOpen(player)) open(player);
}

function bankCoins(player) {
  const coins = core.ItemIdentifiers.COINS;
  let total = 0;
  for (let tab = 0; tab < core.Bank.BANK_SEARCH_TAB_INDEX; tab++) {
    total += player.getBank(tab).getAmount(coins);
  }
  return total;
}

/** Inventory coins, then the bank. */
function pay(player, price) {
  const coins = core.ItemIdentifiers.COINS;
  const due = Math.max(0, Math.floor(Number(price) || 0));
  const inventory = player.getInventory();
  const fromInventory = Math.min(due, inventory.getAmount(coins));
  let rest = due - fromInventory;
  if (rest > bankCoins(player)) return false;
  if (fromInventory > 0) inventory.deleteNumber(coins, fromInventory);
  for (let tab = 0; tab < core.Bank.BANK_SEARCH_TAB_INDEX && rest > 0; tab++) {
    const bank = player.getBank(tab);
    const taken = Math.min(rest, bank.getAmount(coins));
    if (taken <= 0) continue;
    bank.delete(coins, taken);
    bank.refreshItems?.();
    rest -= taken;
  }
  return true;
}

module.exports = {
  name: "LostProperty",
  description: "Adds the Lost Property interface of Perdu and Chris, which sells back quest and diary rewards only to players who have unlocked them.",
  register(api) {
    pluginApi = api;
    core = api.core;
    api.persistAttribute(NO_WARNING_ATTRIBUTE, false);
    api.onNpcsInteraction(["Perdu", "Chris"], { Trade: trade });
    api.onInterfaceActionClick(click);
    api.onNpcDialogueCondition(greeting);
    api.onCustomEvent("npc-dialogue:action", fromDialogue);
  },
  _test: { available, rowsByItem, claimedTier, masks, open, trade, fromDialogue, setApi(value) { pluginApi = value; core = value.core; rows = null; ids = null; } },
};
