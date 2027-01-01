const { ItemIdentifiers } = require("../../src/main/typescript/elvarg/util/ItemIdentifiers");
const { ItemOnGroundManager } = require("../../src/main/typescript/elvarg/game/entity/impl/grounditem/ItemOnGroundManager");
const { Wilderness } = require("../../src/main/typescript/elvarg/game/content/wilderness/Wilderness");
const { Item } = require("../../src/main/typescript/elvarg/game/model/Item");
const { ItemDefinition } = require("../../src/main/typescript/elvarg/game/definition/ItemDefinition");
const { Bank } = require("../../src/main/typescript/elvarg/game/model/container/impl/Bank");
const Food = require("./Food.plugin");
const Potions = require("./Potions.plugin");
const { GameObject } = require("../../src/main/typescript/elvarg/game/entity/impl/object/GameObject");
const { ObjectManager } = require("../../src/main/typescript/elvarg/game/entity/impl/object/ObjectManager");
const { Location } = require("../../src/main/typescript/elvarg/game/model/Location");
const { PlayerStatus } = require("../../src/main/typescript/elvarg/game/model/PlayerStatus");
const { PlayerDeathTask } = require("../../src/main/typescript/elvarg/game/task/impl/PlayerDeath");
const { ObjectIdentifiers } = require("../../src/main/typescript/elvarg/util/ObjectIdentifiers");
const { World } = require("../../src/main/typescript/elvarg/game/World");

const KEY_IDS = Object.freeze([ItemIdentifiers.LOOT_KEY, ItemIdentifiers.LOOT_KEY_2, ItemIdentifiers.LOOT_KEY_3, ItemIdentifiers.LOOT_KEY_4, ItemIdentifiers.LOOT_KEY_5]);
const KEY_ID_SET = new Set(KEY_IDS);
const KEY_DATA = "lootKey";
const MAX_KEYS = 5;
/** headicons_pk frames 8-12 are a skull with one to five keys, 15-19 the Forinthry surge's (Wiki: Skull (status)). */
const LOOT_KEY_SKULL_ICON_BASE = 7;
const SURGE_KEY_SKULL_ICON_BASE = 14;
const UNLOCK_ATTRIBUTE = "loot-keys-unlocked";
const ENABLED_ATTRIBUTE = "loot-keys-enabled";
const SETTINGS_ATTRIBUTE = "loot-key-settings";
const CHEST_ATTRIBUTE = "loot-chest-contents";
const CHEST_TAB_ATTRIBUTE = "loot-chest-tab";
/** What Skully reports: { keys, value, destroyed }, counted since this was added. */
const CLAIMED_ATTRIBUTE = "loot-keys-claimed";

const validItem = (item) => Number.isInteger(item?.id) && item.id > 0 && Number.isInteger(item?.amount) && item.amount > 0;
const isLootKey = (item) => KEY_ID_SET.has(item?.getId?.());
const serialiseItem = (item) => validItem({ id: item?.getId?.(), amount: item?.getAmount?.() }) ? { id: item.getId(), amount: item.getAmount(), meta: item.getMeta?.() ?? null } : null;
const keyItems = (key) => (key?.getMetaValue?.(KEY_DATA)?.items ?? []).filter(validItem);
const createKey = (items, index = 0) => new Item(KEY_IDS[Math.max(0, Math.min(MAX_KEYS - 1, index))], 1, { [KEY_DATA]: { items: items.map(serialiseItem).filter(Boolean) } });
const reindexKey = (key, index) => new Item(KEY_IDS[Math.max(0, Math.min(MAX_KEYS - 1, index))], 1, key?.getMeta?.());
/**
 * "loot-keys:disabled" { player, disabled, skullyVariant? }: a world mode may turn loot keys off (Raging Echoes, Demonic
 * Pacts, Deadman), and name the variant of Skully's transcript in which he says so.
 */
const lootKeysStatus = (player) => {
  const request = { player, disabled: false };
  pluginApi?.emitCustomEvent("loot-keys:disabled", request);
  return request;
};
const lootKeysDisabled = (player) => lootKeysStatus(player).disabled === true;
const hasEnabledLootKeys = (player) => player?.getAttribute?.(ENABLED_ATTRIBUTE) === true && !lootKeysDisabled(player);
// Legacy saves only wrote this boolean after buying keys (including disabling them).
const hasUnlockedLootKeys = (player) => player?.getAttribute?.(UNLOCK_ATTRIBUTE) === true ||
  typeof player?.getAttribute?.(ENABLED_ATTRIBUTE) === "boolean";
const setLootKeysEnabled = (player, enabled) => {
  if (enabled || hasUnlockedLootKeys(player)) player?.setAttribute?.(UNLOCK_ATTRIBUTE, true);
  player?.setAttribute?.(ENABLED_ATTRIBUTE, enabled === true);
};
const countKeys = (player) => (player?.getInventory?.()?.getValidItems?.() ?? []).filter(isLootKey).length;
let pluginApi;

function initialize(api) {
  pluginApi = api;
}

/** Draws the keys on the player's skull. A risk skull or the Fight Pits champion's stays; the keys are drawn once it goes. */
function syncLootKeySkull(player) {
  if (player?.hasFixedSkullIcon?.()) return;
  const keyCount = countKeys(player);
  const surged = keyCount > 0 && player.getSkullType?.() === pluginApi?.core?.SkullType.FORINTHRY_SURGE;
  player?.setSkullIconOverride?.(keyCount ? (surged ? SURGE_KEY_SKULL_ICON_BASE : LOOT_KEY_SKULL_ICON_BASE) + keyCount : null);
}

function getSettings(player) {
  const settings = player?.getAttribute?.(SETTINGS_ATTRIBUTE);
  return { includeSupplies: settings?.includeSupplies !== false, floorValue: Math.max(0, Math.trunc(Number(settings?.floorValue) || 0)) };
}

function setSettings(player, settings) {
  player?.setAttribute?.(SETTINGS_ATTRIBUTE, {
    includeSupplies: settings?.includeSupplies !== false,
    floorValue: Math.max(0, Math.trunc(Number(settings?.floorValue) || 0)),
  });
}

function isEligibleKill(killer, victim) {
  return isPvpKill(killer, victim) && hasEnabledLootKeys(killer) && countKeys(killer) < MAX_KEYS;
}

/**
 * A player-versus-player kill whose victim's loot keys go to the killer. Wiki (Loot key, Death and key transfer):
 * "the existing loot keys will be transferred to an eligible opponent even if the opponent does not have loot keys
 * enabled"; past five, "some loot keys will be deleted". The victim dying in the Wilderness is what counts: the killer
 * may have walked or teleported out while the death ran. That such a killer still is an "eligible opponent" is our
 * reading; one who disengaged before is not (keyTaker).
 */
function isPvpKill(killer, victim) {
  if (!(killer && victim && killer !== victim && killer.isPlayer?.() && victim.isPlayer?.())) return false;
  if (Wilderness.isIn(victim)) return true;
  const request = { killer, victim, allowed: false };
  pluginApi?.emitCustomEvent("loot-keys:eligible-kill", request);
  return request.allowed === true;
}

function itemValue(item) {
  // Loot wealth reads as market value, falling back to the store value.
  const price = ItemDefinition.forId(item?.id ?? item?.getId?.())?.getGrandExchangeValue?.() ?? 0;
  return price * (item?.amount ?? item?.getAmount?.() ?? 0);
}

const totalValue = (items) => items.reduce((total, item) => total + itemValue(item), 0);
const isSupply = (item) => Food.isFoodItem(item?.getId?.() ?? item?.id) || Potions.isPotionItem(item?.getId?.() ?? item?.id);
const shouldStoreItem = (player, item) => {
  const settings = getSettings(player);
  return (settings.includeSupplies || !isSupply(item)) && (settings.floorValue <= 0 || itemValue(item) < settings.floorValue);
};
const describeKey = (key) => {
  const items = keyItems(key);
  const value = totalValue(items);
  return { items, value, description: `${items.length} item${items.length === 1 ? "" : "s"} (${Math.floor(value).toLocaleString("en-US")} coins)` };
};

const chestItems = (player) => (player?.getAttribute?.(CHEST_ATTRIBUTE) ?? []).filter(validItem);
const setChestItems = (player, items) => player?.setAttribute?.(CHEST_ATTRIBUTE, items.filter(validItem));
const chestTab = (player) => Math.max(0, Math.min(MAX_KEYS - 1, Math.trunc(Number(player?.getAttribute?.(CHEST_TAB_ATTRIBUTE)) || 0)));
const setChestTab = (player, tab) => player?.setAttribute?.(CHEST_TAB_ATTRIBUTE, Math.max(0, Math.min(MAX_KEYS - 1, Math.trunc(Number(tab) || 0))));

/**
 * Skully's totals. Ours: a key is claimed when it is opened at the chest or destroyed with its own Destroy, so one that
 * is lost to a killer or dropped never counts, nor (Wiki, Loot key) does "disposing of the key through other means than
 * the default Destroy option"; loot destroyed in the chest counts as destroyed too.
 */
function claimedLoot(player) {
  const { keys = 0, value = 0, destroyed = 0 } = player?.getAttribute?.(CLAIMED_ATTRIBUTE) ?? {};
  return { keys, value, destroyed };
}
function countClaimed(player, { keys = 0, value = 0, destroyed = 0 }) {
  const total = claimedLoot(player);
  player?.setAttribute?.(CLAIMED_ATTRIBUTE,
    { keys: total.keys + keys, value: total.value + value, destroyed: total.destroyed + destroyed });
}

function openKey(player, slot, expectedKey = null) {
  const key = player?.getInventory?.()?.getItems?.()?.[slot];
  if (!isLootKey(key) || (expectedKey && key !== expectedKey) || chestItems(player).length) return false;
  const items = keyItems(key);
  if (!items.length) {
    player.sendMessage("This Loot key has no recoverable loot and was not consumed.");
    return false;
  }
  const tab = KEY_IDS.indexOf(key.getId());
  player.getInventory().deleteAtSlot(slot, 1);
  syncLootKeySkull(player);
  setChestItems(player, items);
  setChestTab(player, tab);
  countClaimed(player, { keys: 1, value: totalValue(items) });
  pluginApi?.emitCustomEvent("loot-keys:opened", { player, value: totalValue(items) });
  return true;
}

function hasSameItem(container, item) {
  return container.getValidItems().some((existing) => existing.getId() === item.id && JSON.stringify(existing.getMeta?.() ?? null) === JSON.stringify(item.meta ?? null));
}

function bankForItem(player, item) {
  for (let tab = 0; tab < Bank.TOTAL_BANK_TABS; tab++) {
    if (tab !== Bank.BANK_SEARCH_TAB_INDEX && hasSameItem(player.getBank(tab), item)) return player.getBank(tab);
  }
  const preferred = player.getBank(Bank.getTabForItem(player, item.id));
  if (preferred.getFreeSlots() > 0) return preferred;
  for (let tab = 0; tab < Bank.TOTAL_BANK_TABS; tab++) {
    if (tab !== Bank.BANK_SEARCH_TAB_INDEX && player.getBank(tab).getFreeSlots() > 0) return player.getBank(tab);
  }
  return null;
}

function noteId(item) {
  const definition = ItemDefinition.forId(item.id);
  const id = definition.getNoteId?.() ?? -1;
  const note = id >= 0 ? ItemDefinition.forId(id) : null;
  return note?.isNoted?.() && note.getName?.().toLowerCase() === definition.getName?.().toLowerCase() ? id : item.id;
}

/** Any Ironman mode (Setup.Ironman answers "ironman:mode"; "none" for a normal account). */
function isIronman(player) {
  const query = { player, mode: "none" };
  pluginApi?.emitCustomEvent?.("ironman:mode", query);
  return query.mode != null && query.mode !== "none";
}

// Wiki (Loot key, Ironman Mode): an Ironman can "unlock and receive loot keys, but they may not retrieve the loot
// themselves"; they "preview the looted items with the Loot Chest with the only option to destroy them". The Wiki
// gives no message for the refused take, so this one is ours.
const IRONMAN_REFUSAL = "As an Ironman, you can't take loot from a loot key; you can only destroy it.";

function takeChestItem(player, index, destination, asNotes = false, requestedAmount = Number.MAX_SAFE_INTEGER) {
  const items = chestItems(player);
  const item = items[index];
  if (!item) return false;
  if (isIronman(player)) {
    player.sendMessage(IRONMAN_REFUSAL);
    return true;
  }
  const amount = Math.max(1, Math.min(item.amount, Math.trunc(Number(requestedAmount) || 0)));
  const moved = { ...item, id: destination === "bank" ? ItemDefinition.forId(item.id).unNote() : asNotes ? noteId(item) : item.id, amount };
  // What a full stack has no room for stays in the chest.
  const room = (container) => container.getAddableAmount(new Item(moved.id, amount, moved.meta));
  if (destination === "inventory") {
    const inventory = player.getInventory();
    const stackable = ItemDefinition.forId(moved.id).isStackable?.() === true;
    if (stackable) moved.amount = room(inventory);
    if (moved.amount <= 0 || (!stackable && inventory.getFreeSlots() < amount)) {
      player.sendMessage("You don't have enough inventory space.");
      return true;
    }
    inventory.add(new Item(moved.id, moved.amount, moved.meta), false);
    inventory.refreshItems();
  } else {
    const bank = bankForItem(player, moved);
    moved.amount = bank ? room(bank) : 0;
    if (moved.amount <= 0) {
      player.sendMessage("You need more space in your bank.");
      return true;
    }
    bank.add(new Item(moved.id, moved.amount, moved.meta), false);
  }
  item.amount -= moved.amount;
  if (item.amount <= 0) items.splice(index, 1);
  setChestItems(player, items);
  return true;
}

const takeAllChestItems = (player, destination, asNotes) => {
  if (chestItems(player).length && isIronman(player)) {
    player.sendMessage(IRONMAN_REFUSAL);
    return true;
  }
  for (let index = chestItems(player).length - 1; index >= 0; index--) takeChestItem(player, index, destination, asNotes);
  return true;
};
const destroyChestItem = (player, index, amount = Number.MAX_SAFE_INTEGER) => {
  const items = chestItems(player);
  if (!items[index] || !Number.isSafeInteger(amount) || amount <= 0) return false;
  const destroyed = Math.min(items[index].amount, amount);
  countClaimed(player, { destroyed: itemValue({ id: items[index].id, amount: destroyed }) });
  items[index].amount -= destroyed;
  if (items[index].amount === 0) items.splice(index, 1);
  setChestItems(player, items);
  return true;
};

const LootKeys = { CHEST_ATTRIBUTE, CHEST_TAB_ATTRIBUTE, ENABLED_ATTRIBUTE, KEY_IDS, MAX_KEYS, SETTINGS_ATTRIBUTE, UNLOCK_ATTRIBUTE, chestItems, chestTab, countKeys, createKey, describeKey, destroyChestItem, getSettings, hasEnabledLootKeys, hasUnlockedLootKeys, isEligibleKill, isLootKey, isPvpKill, isSupply, keyItems, openKey, reindexKey, setChestItems, setChestTab, setLootKeysEnabled, setSettings, shouldStoreItem, takeAllChestItems, takeChestItem, totalValue };

const pendingLoot = new WeakMap();
const recentlyDefeated = new WeakMap();
const warnedAtKeyLimit = new WeakSet();
const UNLOCK_COST = 1_000_000;
const RECENT_DEATH_WINDOW_TICKS = 10;
/** Wiki (Loot key, Death and key transfer): "more than 30 ticks (18 seconds)". */
const DISENGAGED_AFTER_TICKS = 30;
const DESTROY_VALUE_LIMIT = 1_000_000;

function pending(victim) {
  let state = pendingLoot.get(victim);
  if (!state) pendingLoot.set(victim, state = { drops: [], keys: [] });
  return state;
}

function killerCannotReceiveKey(killer) {
  if (killer?.isDyingReturn?.() === true) return true;
  const defeatedAt = recentlyDefeated.get(killer);
  return defeatedAt !== undefined && World.getProcessCycle() - defeatedAt < RECENT_DEATH_WINDOW_TICKS;
}

/**
 * Who a player kill's loot keys go to, or null. Wiki (Loot key, Death and key transfer): "In case player A has disengaged
 * from combat with player B, and is consequently finished off by player C, the loot key will go to player C if more than 30
 * ticks (18 seconds) have passed since the moment of disengagement, even if player B has dealt a majority of the damage
 * total" (Mod Ash, 27 February 2023: "I think ~18 secs"). So a killer who disengaged gets none, and the finisher does if
 * they have not disengaged too; else nobody is eligible. The finisher is the player whose attack landed last, also when
 * someone else's burn deals the last damage.
 *
 * Our reading: disengagement is a player's last attack that landed on the victim (a splash or a 0 counts), up to the
 * killing blow. What the victim did, and poison or burns still running, don't hold it off.
 */
function keyTaker(killer, victim) {
  const fight = victim?.__recentDeathFight; // PlayerDeathTask's
  // Without an entry their damage was already running out of the record.
  const disengaged = (player) => fight != null && !(fight.sinceAttack.get(player) <= DISENGAGED_AFTER_TICKS);
  if (!killer || !disengaged(killer)) return killer ?? null;
  return fight.finisher && !disengaged(fight.finisher) ? fight.finisher : null;
}

function neverKeepLootKey(event) {
  if (LootKeys.isLootKey(event.item)) event.keep = false;
}

/** For the Items Kept on Death screen: a PvM death removes the keys, a player's kill passes them on. */
function answerNeverKept(query) {
  if (!query.playerKill && LootKeys.isLootKey(query.item)) query.neverKept = true;
}

function answerLostToPvpKiller(query) {
  if (LootKeys.isLootKey(query.item)) query.lost = true;
}

function queueDrop(event) {
  const state = pending(event.player);
  if (LootKeys.isLootKey(event.item)) {
    state.keys.push(event.item);
    event.handled = true; // Keys are never kept on the defeated player.
    return;
  }
  const taker = keyTaker(event.killer, event.player);
  if (!LootKeys.isEligibleKill(taker, event.player) || killerCannotReceiveKey(taker)) return;
  // Loot that would fall to the floor for the top damager: an Ironman finisher takes none of it either.
  if (taker !== event.killer && PlayerDeathTask.lootOwner(event.player, taker) !== taker) return;
  if (!LootKeys.shouldStoreItem(taker, event.item)) return;
  state.drops.push(event);
  event.suppressDefaultDrop = true;
}

/**
 * The key goes in the killer's inventory, or lies where the victim died, for the killer alone: with no room, or while
 * they trade (Wiki, Loot key, 1 March 2023: "Players can no longer receive a loot key if they are in a trade screen. The
 * key will now be dropped where the player died."). It lies in the victim's area, not in an instance the killer went to.
 */
function giveKey(killer, key, victim) {
  const receivedKey = LootKeys.reindexKey(key, LootKeys.countKeys(killer));
  if (!killer.hasLeftWorld?.() && killer.getStatus?.() !== PlayerStatus.TRADING && killer.getInventory().getFreeSlots() > 0) {
    killer.getInventory().addItem(receivedKey);
    syncLootKeySkull(killer);
    return true;
  }
  ItemOnGroundManager.registerLocation(killer, receivedKey, victim.getLocation().clone(), victim.getPrivateArea(), { goesGlobal: false });
  return false;
}

function createLootKey({ killer: topDamager, victim }) {
  const killer = keyTaker(topDamager, victim);
  const state = pendingLoot.get(victim);
  pendingLoot.delete(victim);
  recentlyDefeated.set(victim, World.getProcessCycle());
  if (!state || !LootKeys.isPvpKill(killer, victim) || killerCannotReceiveKey(killer)) return;

  // Later hooks can change eligibility, including the bot's selected equipment drops. Only a killer with loot keys
  // on (and room under five) turns the victim's loot into a key; their keys transfer either way.
  const drops = !LootKeys.isEligibleKill(killer, victim) ? [] : state.drops
    .filter((entry) => entry.dropEligible === true && !entry.handled && entry.item?.isValid?.()).map((entry) => entry.item);
  const candidates = drops.length ? [LootKeys.createKey(drops, LootKeys.countKeys(killer))] : [];
  candidates.push(...state.keys.sort((left, right) => LootKeys.describeKey(right).value - LootKeys.describeKey(left).value));
  const available = LootKeys.MAX_KEYS - LootKeys.countKeys(killer);
  const received = candidates.slice(0, available).map((key) => giveKey(killer, key, victim));
  if (received.includes(true)) pluginApi?.emitCustomEvent("persistence:save", { players: [victim, killer], reason: "loot-key" });
  if (!drops.length) return;
  if (received[0]) killer.sendMessage("Your opponent's loot has been placed in a Loot key.");
  // Ours: no recording has a key dropped for a trade.
  else if (killer.getStatus?.() === PlayerStatus.TRADING) killer.sendMessage("As you are trading, your loot key was dropped to the floor.");
  // The wording is rsprox_transcripts/243/922282.txt tick 417's, where a player is told it as they die, with no kill of
  // theirs; that a killer is told the same is our reading.
  else killer.sendMessage("As your inventory is full, your loot key was dropped to the floor.");
}

/**
 * Where a key over the limit is not destroyed: the Wilderness, a PvP world's ground off its safe zones, and ground its content
 * claims with `loot-keys:dangerous-ground` { player, dangerous } (Bounty Hunter's crater). Wiki (Loot key): the ground around
 * the Ferox Enclave is not safe for this either. Deadman worlds have no loot keys.
 */
function onDangerousGround(player) {
  const request = { player, dangerous: Wilderness.isIn(player) };
  pluginApi?.emitCustomEvent("loot-keys:dangerous-ground", request);
  return request.dangerous === true;
}

/** Wiki (Loot key): on dangerous ground only a key with less than 1,000,000 coins of loot is destroyed; in safety any. */
function refusesDestroy(player, key) {
  if (LootKeys.describeKey(key).value < DESTROY_VALUE_LIMIT || !onDangerousGround(player)) return false;
  player.sendMessage("The loot is worth too much for you to destroy it here. Go somewhere safe first.");
  return true;
}

function checkOrDestroy(api, event) {
  if (!LootKeys.isLootKey(event.item)) return;
  const option = String(event.option ?? "").toLowerCase();
  if (option === "check") {
    event.player.sendMessage(`This Loot key contains ${LootKeys.describeKey(event.item).description}.`);
    event.handled = true;
    return;
  }
  if (option !== "destroy") return;
  event.handled = true;
  if (refusesDestroy(event.player, event.item)) return;
  const key = event.item;
  api.sendMultiChatboxPrompt(event.player, "Destroy Loot key? The loot inside will be destroyed.", "Destroy", () => {
    const slot = event.player.getInventory().getItems().indexOf(key);
    // Again at the answer: a walk that was already going carries on under the question, and may have left safety.
    if (slot >= 0 && !refusesDestroy(event.player, key)) {
      const { value } = LootKeys.describeKey(key); // before the delete, which empties it
      event.player.getInventory().deleteAtSlot(slot, 1);
      syncLootKeySkull(event.player);
      countClaimed(event.player, { keys: 1, value, destroyed: value });
    }
  }, "Cancel", () => {});
}

function setFloorValue(player) {
  player.setEnteredAmountAction({ execute: (amount) => {
    if (!Number.isInteger(amount) || amount < 0) return;
    LootKeys.setSettings(player, { ...LootKeys.getSettings(player), floorValue: amount });
    player.sendMessage(`Items worth ${amount.toLocaleString("en-US")} coins or more will drop to the floor.`);
  }});
  player.getPacketSender().sendEnterAmountPrompt("Set Loot Key floor-value threshold (0 to disable)");
}

const KEYS_OFF = "That isn't available on this world.";

/** Never sells what the mode turned off: he says so in his own words where his transcript has them. */
function skullyRefuses(api, { player, npc, npcId }) {
  const { disabled, skullyVariant } = lootKeysStatus(player);
  if (disabled !== true) return false;
  const talk = { player, npc, npcId, variant: { page: "Skully", variant: skullyVariant }, exact: true, handled: false };
  if (skullyVariant) api.emitCustomEvent("npc-dialogue:start", talk);
  if (!talk.handled) player.sendMessage(KEYS_OFF);
  return true;
}

/** Skully's enchantment for 1,000,000 coins; false when nothing was sold. */
function buyLootKeys(player) {
  if (lootKeysDisabled(player) || LootKeys.hasUnlockedLootKeys(player)) return false;
  if (player.getInventory().getAmount(ItemIdentifiers.COINS) < UNLOCK_COST) return false;
  player.getInventory().delete(ItemIdentifiers.COINS, UNLOCK_COST);
  LootKeys.setLootKeysEnabled(player, true);
  return true;
}

/** `npc` is Skully, for the answer to what was claimed; a prompt shows five options, so it takes the explanation's place. */
function openSkullyPrompt(api, player, npc) {
  const enabled = LootKeys.hasEnabledLootKeys(player);
  const settings = LootKeys.getSettings(player);
  api.sendMultiChatboxPrompt(
    player, "Skully's Loot Keys",
    enabled ? "Disable Loot Keys" : LootKeys.hasUnlockedLootKeys(player) ? "Enable Loot Keys" : "Unlock Loot Keys (1,000,000 coins)", () => {
      if (lootKeysDisabled(player)) return player.sendMessage(KEYS_OFF);
      if (LootKeys.hasEnabledLootKeys(player)) {
        LootKeys.setLootKeysEnabled(player, false);
        player.sendMessage("You will now receive normal PvP loot piles.");
      } else if (!LootKeys.hasUnlockedLootKeys(player) && player.getInventory().getAmount(ItemIdentifiers.COINS) < UNLOCK_COST) {
        player.sendMessage("You need 1,000,000 coins to unlock Loot Keys.");
      } else {
        if (!buyLootKeys(player)) LootKeys.setLootKeysEnabled(player, true);
        player.sendMessage("You will now receive Loot keys for Wilderness and Bounty Hunter player kills.");
      }
    },
    `Supplies in keys: ${settings.includeSupplies ? "On" : "Off"}`, () => {
      LootKeys.setSettings(player, { ...settings, includeSupplies: !settings.includeSupplies });
      openSkullyPrompt(api, player, npc);
    },
    `Floor-value threshold: ${settings.floorValue.toLocaleString("en-US")}`, () => setFloorValue(player),
    ...LootKeys.hasUnlockedLootKeys(player) ? [SKULLY_CLAIMED, () => tellClaimed(api, player, npc)] : ["What are Loot Keys?", () => player.sendMessage("Loot Keys hold a defeated player's dropped items in one inventory slot. Open them at a Loot Chest.")],
    "Never mind", () => {}
  );
}

/**
 * An Ironman gets Skully's own transcript for them ("I know you Iron people are weird about taking other people's
 * stuff"). Its menu shows one difference here: one who has the enchantment is offered the settings (his ordinary
 * transcript's question) in place of buying it again.
 */
const SKULLY_IRONMAN = { page: "Skully", variant: "ironman-dialogue" };
const SKULLY_ACCESS = "Can I have access to the chest?";
const SKULLY_CLAIMED = "How much loot have I claimed?";
const SKULLY_SETTINGS = "Can I change how these loot keys work?";
const SETTINGS_STEP = "loot-keys-settings";
const isSkully = (npcId) => pluginApi.core.CacheDefinitions.getNpc(npcId)?.name === "Skully";

function skullyMenu(menu) {
  if (!isSkully(menu.npcId) || !menu.options.some((option) => option.text === SKULLY_CLAIMED)) return;
  menu.options = menu.options.map((option) =>
    option.text === SKULLY_ACCESS && LootKeys.hasUnlockedLootKeys(menu.player)
      ? { text: SKULLY_SETTINGS, steps: [{ player: SKULLY_SETTINGS }, { type: "action", action: SETTINGS_STEP }] } : option);
}

function skullyCondition({ player, npcId, text }) {
  if (!isSkully(npcId)) return null;
  const paid = player.getInventory().getAmount(ItemIdentifiers.COINS) >= UNLOCK_COST;
  if (text === "With 1 million coins in the inventory:") return paid;
  if (text === "Without 1 million coins in the inventory:") return !paid;
  const answer = CLAIMED_ANSWERS[text];
  return answer ? answer(claimedLoot(player)) : null;
}

const allDestroyed = ({ value, destroyed }) => destroyed > 0 && destroyed >= value;
const someDestroyed = ({ value, destroyed }) => destroyed > 0 && destroyed < value;
/** His transcript has no answer for one key partly destroyed: ours is the answer for several, with "1 key" in it. */
const CLAIMED_ANSWERS = {
  "If no loot keys have been claimed:": ({ keys }) => keys === 0,
  "If one loot key has been claimed and nothing has been destroyed:": ({ keys, destroyed }) => keys === 1 && destroyed === 0,
  "If one loot key has been claimed and everything has been destroyed:": (total) => total.keys === 1 && allDestroyed(total),
  "If more than one loot key has been claimed and nothing has been destroyed:": ({ keys, destroyed }) => keys > 1 && destroyed === 0,
  "If more than one loot key has been claimed and some of it has been destroyed:": (total) => total.keys > 0 && someDestroyed(total),
  "If more than one loot key has been claimed and everything has been destroyed:": (total) => total.keys > 1 && allDestroyed(total),
};

/** Puts the totals in "You've claimed [number] keys, containing loot worth about [number]gp. You've destroyed [number]gp worth of it." */
function skullyLine(line) {
  if (!line.text?.startsWith("You've claimed ") || !isSkully(line.npcId)) return;
  const { keys, value, destroyed } = claimedLoot(line.player);
  const number = (amount) => Math.floor(amount).toLocaleString("en-US");
  line.text = line.text.replace("[number] keys", keys === 1 ? "1 key" : `${number(keys)} keys`)
    .replace("[number]gp", `${number(value)}gp`).replace("[number]gp", `${number(destroyed)}gp`);
}

/** The question alone, from his ordinary transcript; its answers go back to a menu that this talk does not have. */
function claimedSteps(steps) {
  const asked = steps.flatMap((step) => step.options ?? []).find((option) => option.text === SKULLY_CLAIMED);
  return (asked?.steps ?? []).map((step) => step.steps
    ? { ...step, steps: [...step.steps.filter((inner) => inner.type !== "jump"), { type: "end" }] } : step);
}

function tellClaimed(api, player, npc) {
  api.emitCustomEvent("npc-dialogue:start", {
    player, npc, npcId: npc.getId(), variant: { page: "Skully", variant: "standard-dialogue" }, exact: true,
    select: claimedSteps, handled: false,
  });
}

function skullyAction(api, event) {
  if (!isSkully(event.npcId)) return;
  if (event.action === SETTINGS_STEP) {
    event.handled = event.end = true;
    openSkullyPrompt(api, event.player, event.npc);
  } else if (event.action === "give" && event.text === "1 million coins") {
    event.handled = true;
    event.end = !buyLootKeys(event.player);
  }
}

function talkToSkully(api, event) {
  if (skullyRefuses(api, event)) return true;
  const talk = { player: event.player, npc: event.npc, npcId: event.npcId, variant: SKULLY_IRONMAN, exact: true, handled: false };
  if (isIronman(event.player)) api.emitCustomEvent("npc-dialogue:start", talk);
  if (!talk.handled) openSkullyPrompt(api, event.player, event.npc);
  return true;
}

/** Skully's "Settings" (Wiki, Loot key): the same settings as his talk, for a player who has bought the enchantment. */
const SKULLY_NOT_BOUGHT = { page: "Skully", variant: "standard-dialogue-using-settings-option-without-loot-keys-access" };

function skullySettings(api, event) {
  const { player, npc, npcId } = event;
  if (skullyRefuses(api, event)) return true;
  if (LootKeys.hasUnlockedLootKeys(player)) openSkullyPrompt(api, player, npc);
  else api.emitCustomEvent("npc-dialogue:start", { player, npc, npcId, variant: SKULLY_NOT_BOUGHT, exact: true, handled: false });
  return true;
}

// Loot Chest
const CHEST_NAME = "Loot Chest";
const GROUP_ID = 742;
const MAIN_MODAL_UID = (161 << 16) | 16;
const TABS_UID = (GROUP_ID << 16) | 4;
const SET_TAB_VALUE_SCRIPT = 8013; // Sets the text child at 742:4, index 10 + tab.
const CONTENT_UID = (GROUP_ID << 16) | 5;
const INVENTORY_IDS = [558, 559, 560, 561, 562];
const WITHDRAW_ALL_INVENTORY_UID = (GROUP_ID << 16) | 27;
const WITHDRAW_ALL_BANK_UID = (GROUP_ID << 16) | 34;
const DESTROY_UID = (GROUP_ID << 16) | 12;
const DESTROY_CONFIRM_UID = (GROUP_ID << 16) | 43;
const DESTROY_CANCEL_UID = (GROUP_ID << 16) | 44;
const ITEM_MODE_UID = (GROUP_ID << 16) | 16;
const NOTE_MODE_UID = (GROUP_ID << 16) | 21;
const ALL_ACTION_FLAGS = (1 << 11) - 2;
const FEROX_CHEST = { x: 3138, y: 3626, z: 0, type: 10, face: 2 };
const FEROX_REGION_ID = ((FEROX_CHEST.x >> 6) << 8) | (FEROX_CHEST.y >> 6);
const uiState = new WeakMap();
let feroxChestInstalled = false;

function installFeroxChest({ regionId }) {
  if (regionId !== FEROX_REGION_ID || feroxChestInstalled) return;
  feroxChestInstalled = true;
  ObjectManager.register(new GameObject(ObjectIdentifiers.LOOT_CHEST,
    new Location(FEROX_CHEST.x, FEROX_CHEST.y, FEROX_CHEST.z), FEROX_CHEST.type, FEROX_CHEST.face, null), true);
}

function stateFor(player) {
  let state = uiState.get(player);
  if (!state) uiState.set(player, state = { notes: false });
  return state;
}

function inventoryKeys(player) {
  return (player.getInventory().getItems() ?? []).map((item, slot) => ({ item, slot }))
    .filter(({ item }) => LootKeys.isLootKey(item));
}

function nativeInventories(player) {
  const tab = LootKeys.chestTab(player);
  const slots = LootKeys.chestItems(player).slice(0, 28).map((item, slot) => ({ slot, itemId: item.id, quantity: item.amount }));
  return Object.fromEntries(INVENTORY_IDS.map((id, index) => [id, { capacity: 28, slots: index === tab ? slots : [] }]));
}

function sendNativeState(player) {
  const tab = LootKeys.chestTab(player);
  player.getPacketSender().sendInterfaceScript(0, [], undefined, { 4842: tab, 4843: stateFor(player).notes ? 1 : 0 }, nativeInventories(player));
}

function sendActionFlags(player) {
  player.getPacketSender().sendInterfaceFlagsRange(TABS_UID, 0, MAX_KEYS - 1, 1 << 1);
  player.getPacketSender().sendInterfaceFlagsRange(CONTENT_UID, 0, 139, ALL_ACTION_FLAGS);
  [WITHDRAW_ALL_INVENTORY_UID, WITHDRAW_ALL_BANK_UID, DESTROY_UID, DESTROY_CONFIRM_UID, DESTROY_CANCEL_UID, ITEM_MODE_UID, NOTE_MODE_UID]
    .forEach((uid) => player.getPacketSender().sendInterfaceFlagsRange(uid, -1, -1, 1 << 1));
}

function refreshChest(player) {
  const tab = LootKeys.chestTab(player);
  sendActionFlags(player);
  player.getPacketSender().sendInterfaceScript(8006, [], undefined, { 4842: tab, 4843: stateFor(player).notes ? 1 : 0 }, nativeInventories(player));
  const chest = LootKeys.chestItems(player), carried = inventoryKeys(player);
  // Script 8006 recreates the dynamic text children, so write their values afterwards.
  for (let index = 0; index < MAX_KEYS; index++) {
    const items = index === tab && chest.length ? chest
      : LootKeys.keyItems(carried.find(({ item }) => item.getId() === KEY_IDS[index])?.item);
    player.getPacketSender().sendClientScript(SET_TAB_VALUE_SCRIPT, index, items.length ? formatTabValue(LootKeys.totalValue(items)) : "");
  }
}

function formatTabValue(value) {
  if (value >= 1_000_000) return `${Math.floor(value / 1_000_000)}M`;
  if (value >= 1_000) return `${Math.floor(value / 1_000)}K`;
  return String(Math.floor(value));
}

function openChest(player) {
  sendNativeState(player);
  player.setInterfaceId(GROUP_ID);
  player.getPacketSender().sendSubInterface(MAIN_MODAL_UID, GROUP_ID, 0);
  refreshChest(player);
  return true;
}

function openChestKey(player, slot, key) {
  return LootKeys.openKey(player, slot, key) && openChest(player);
}

function useKeyOnChest(event) {
  if (!LootKeys.isLootKey(event.item)) return false;
  const { player } = event;
  // The Bank PIN guards this (Wiki: Bank_PIN); a locked PIN asks first, then reopens it.
  const pin = { player, feature: "loot-chest", resume: () => useKeyOnChest(event) };
  pluginApi.emitCustomEvent("bank-pin:guard", pin);
  if (pin.locked) return true;
  if (LootKeys.chestItems(event.player).length) openChest(event.player);
  else openChestKey(event.player, event.itemSlot, event.item);
  return true;
}

function openKeySelection(api, player) {
  // The Bank PIN guards this (Wiki: Bank_PIN); a locked PIN asks first, then reopens it.
  const pin = { player, feature: "loot-chest", resume: () => openKeySelection(api, player) };
  api.emitCustomEvent("bank-pin:guard", pin);
  if (pin.locked) return true;
  if (LootKeys.chestItems(player).length) return openChest(player);
  const keys = inventoryKeys(player);
  if (!keys.length) {
    player.sendMessage("You do not currently have any Loot Keys. For more information, speak to Skully in the Ferox Enclave.");
    return true;
  }
  if (keys.length === 1) return openChestKey(player, keys[0].slot, keys[0].item);
  api.sendMultiChatboxPrompt(player, "Choose a Loot key", ...keys.flatMap(({ item, slot }, index) => [
    `Loot key ${index + 1}: ${LootKeys.describeKey(item).description}`,
    () => openChestKey(player, slot, item),
  ]));
  return true;
}

function amountFor(action, item) {
  return ({ 1: 1, 2: 5, 3: 10, 5: item.amount, 7: item.amount }[action]);
}

function handleContentAction(player, event) {
  if (player.getInterfaceId() !== GROUP_ID || event.buttonId !== CONTENT_UID || !Number.isInteger(event.slot)) return false;
  const tab = Math.floor(event.slot / 28);
  const index = event.slot % 28;
  if (tab !== LootKeys.chestTab(player)) return false;
  const item = LootKeys.chestItems(player)[index];
  if (!item) return true;
  const state = stateFor(player);
  if (event.action === 4 || event.action === 6 || event.action === 8) {
    const destination = event.action === 6 ? "bank" : "inventory";
    player.setEnteredAmountAction({ execute: (amount) => {
      if (player.getInterfaceId() !== GROUP_ID || LootKeys.chestItems(player)[index] !== item) return;
      if (Number.isInteger(amount) && amount > 0) {
        if (event.action === 8) LootKeys.destroyChestItem(player, index, amount);
        else LootKeys.takeChestItem(player, index, destination, destination === "inventory" && state.notes, amount);
        refreshChest(player);
      }
    }});
    player.getPacketSender().sendEnterAmountPrompt(event.action === 8 ? "How many would you like to destroy?" : "How many would you like to withdraw?");
    return true;
  }
  if (event.action === 9) LootKeys.destroyChestItem(player, index);
  else {
    const amount = amountFor(event.action, item);
    if (amount === undefined) return event.action === 10;
    LootKeys.takeChestItem(player, index, event.action >= 6 ? "bank" : "inventory", event.action < 6 && state.notes, amount);
  }
  refreshChest(player);
  return true;
}

function handleChestInterfaceAction(player, event) {
  if (player.getInterfaceId() !== GROUP_ID) return false;
  if (event.buttonId === TABS_UID) {
    if (event.action !== 1 || !Number.isInteger(event.slot) || event.slot < 0 || event.slot >= MAX_KEYS) return true;
    const key = inventoryKeys(player).find(({ item }) => item.getId() === KEY_IDS[event.slot]);
    if (key && LootKeys.chestItems(player).length) {
      player.sendMessage("Empty the current loot chest before opening another Loot key.");
    } else if (key) {
      if (openChestKey(player, key.slot, key.item)) return true;
    }
    refreshChest(player);
    return true;
  }
  if (handleContentAction(player, event)) return true;
  const state = stateFor(player);
  switch (event.buttonId) {
    case ITEM_MODE_UID: state.notes = false; break;
    case NOTE_MODE_UID: state.notes = true; break;
    case WITHDRAW_ALL_INVENTORY_UID: LootKeys.takeAllChestItems(player, "inventory", state.notes); break;
    case WITHDRAW_ALL_BANK_UID: LootKeys.takeAllChestItems(player, "bank", false); break;
    case DESTROY_UID:
    case DESTROY_CANCEL_UID: return true;
    case DESTROY_CONFIRM_UID:
      countClaimed(player, { destroyed: LootKeys.totalValue(LootKeys.chestItems(player)) });
      LootKeys.setChestItems(player, []);
      player.getPacketSender().sendInterfaceRemoval();
      return true;
    default: return false;
  }
  refreshChest(player);
  return true;
}

function handleDeathItemDrop(event) {
  const taker = keyTaker(event.killer, event.player);
  if (LootKeys.countKeys(taker) < LootKeys.MAX_KEYS) warnedAtKeyLimit.delete(taker);
  if (LootKeys.hasEnabledLootKeys(taker) && LootKeys.countKeys(taker) >= LootKeys.MAX_KEYS && !warnedAtKeyLimit.has(taker)) {
    warnedAtKeyLimit.add(taker);
    taker.sendMessage("You have reached the limit of 5 loot keys.");
  }
  queueDrop(event);
}

module.exports = {
  name: "LootKeys",
  description: "Adds Wilderness loot keys dropped by player kills, which hold the victim's loot until opened at the loot chest, with the settings and unlock interface.",
  // Potions is read-only classification data; depending on its lifecycle would
  // defer this named Talk-to handler behind the generic NpcDialogues fallback.
  dependsOn: ["Wilderness", "Food"],
  register(api) {
    initialize(api);
    api.persistAttribute(LootKeys.UNLOCK_ATTRIBUTE);
    api.persistAttribute(LootKeys.ENABLED_ATTRIBUTE);
    api.persistAttribute(LootKeys.SETTINGS_ATTRIBUTE);
    api.persistAttribute(LootKeys.CHEST_ATTRIBUTE);
    api.persistAttribute(LootKeys.CHEST_TAB_ATTRIBUTE);
    api.persistAttribute(CLAIMED_ATTRIBUTE);
    api.onPlayerLogin(({ player }) => syncLootKeySkull(player));
    // ponytail: scan the 28-slot inventory per tick; use inventory-change hooks if this becomes hot.
    api.onPlayerProcess(({ player }) => syncLootKeySkull(player));
    api.onCustomEvent("forinthry-surge:skull-changed", ({ player }) => syncLootKeySkull(player));

    api.onPlayerDefeated((event) => { warnedAtKeyLimit.delete(event.victim); createLootKey(event); });
    // A key never takes a kept slot: the death drop hands it over, and a kept copy would come back to the victim too.
    api.onShouldKeepItemOnDeath(neverKeepLootKey);
    api.onCustomEvent("items:never-kept-on-death", answerNeverKept);
    api.onCustomEvent("items:lost-to-pvp-killer", answerLostToPvpKiller);
    api.onCanBankItem((event) => {
      if (LootKeys.isLootKey(event.item)) {
        event.player.sendMessage("Loot keys cannot be banked.");
        event.allow = false;
      }
    });
    api.onItemAction((event) => checkOrDestroy(api, event));
    api.onNpcDialogueCondition(skullyCondition);
    api.onCustomEvent("npc-dialogue:menu", skullyMenu);
    api.onCustomEvent("npc-dialogue:line", skullyLine);
    api.onCustomEvent("npc-dialogue:action", skullyAction.bind(null, api));
    api.onNpcInteraction("Skully", { "Talk-to": talkToSkully.bind(null, api), Settings: skullySettings.bind(null, api) });
    api.onRegionLoaded(installFeroxChest);
    api.onObjectInteraction(CHEST_NAME, { Loot: ({ player }) => openKeySelection(api, player) });
    api.onItemOnObject("Loot key", CHEST_NAME, useKeyOnChest);
    api.onInterfaceActionClick((event) => {
      if (handleChestInterfaceAction(event.player, event)) event.handled = true;
    });
  },
  // Conversion/destruction owners resolve the actual loot item before its settings/value filter.
  registerDeferred(api) {
    api.onPlayerDeathItemDrop(handleDeathItemDrop);
  },
  ...LootKeys,
  _test: { LootKeys, createLootKey, queueDrop, handleInterfaceAction: handleChestInterfaceAction, nativeInventories, open: openChest, openKeySelection },
};
