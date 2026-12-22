const QuestRuntime = require("./QuestRuntime");

// Cache DB table 0 is `quest`; its columns identify the title, main quest type, point reward,
// subquest parent and storyline parent. Child chapters remain covered by their parent quest.
const QUEST_TABLE_ID = 0;
const QUEST_NAME_COLUMN = 1;
const QUEST_TYPE_COLUMN = 4;
const QUEST_POINTS_COLUMN = 17; // `questpoints_override` from rev 242
const HAS_SUBQUESTS_COLUMN = 22;
const PRICE = 99000;
const GATE_LOCATION = { x: 2727, y: 3349, z: 0 };
const WISE_OLD_MAN = "Wise Old Man";
const PURCHASED_ATTRIBUTE = "quest-cape:wise-old-man-purchased";
const SALE_NO_ROOM = "All skillcapes come with a hood - you're not going to be able to hold them now. Try again another time.";
const SALE_NO_COINS = "I'll have to come back another time.";
const SALE_NO_QUESTS = "You need to complete every quest before I can sell you a Quest point cape.";

let pluginApi;
let Items;
let requiredQuestNames;

function isCape(itemId) {
  return itemId === Items.QUEST_POINT_CAPE || itemId === Items.QUEST_POINT_CAPE_T_;
}

function canonicalQuestName(name) {
  const normalized = String(name)
    .trim()
    .replace(/,\s*(?:the|a|an)$/i, "")
    .replace(/^(?:the|a|an)\s+/i, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  return normalized === "perliousmoons" ? "perilousmoons" : normalized;
}

function getRequiredQuestNames() {
  if (requiredQuestNames) return requiredQuestNames;
  let rows;
  try {
    rows = pluginApi.core.CacheDefinitions.getDbTableRows(QUEST_TABLE_ID);
  } catch {
    return null;
  }
  const names = rows
    .filter((row) => row.int(QUEST_TYPE_COLUMN) === 0 && row.column(21).length === 0 &&
      (row.int(QUEST_POINTS_COLUMN) > 0 || row.int(HAS_SUBQUESTS_COLUMN) === 1))
    .map((row) => row.string(QUEST_NAME_COLUMN))
    .filter((name) => name && name !== ".");
  const keys = names.map(canonicalQuestName);
  if (!names.length || new Set(keys).size !== keys.length) return null;
  requiredQuestNames = names;
  return requiredQuestNames;
}

/**
 * Every main quest this server has is complete. Two kinds of quest don't count: a registered quest that
 * isn't a main quest in the cache (the miniquests), and a cache quest with no definition here, which
 * nobody can do. The latter counts from the day it is defined, as a new quest does on live.
 */
function allQuestsComplete(player) {
  const required = getRequiredQuestNames();
  if (!required) return false;
  const byCanonicalName = new Map();
  for (const quest of QuestRuntime.getRegisteredQuests()) {
    const name = canonicalQuestName(quest.name);
    if (!name || byCanonicalName.has(name)) return false;
    byCanonicalName.set(name, quest);
  }
  const quests = required.map((name) => byCanonicalName.get(canonicalQuestName(name))).filter(Boolean);
  if (!quests.length) return false;
  for (const quest of quests) {
    const request = { player, key: quest.key, complete: false };
    pluginApi.emitCustomEvent("quest:is-complete", request);
    if (request.complete !== true) return false;
  }
  return true;
}

/** A main quest in the cache, so one the cape needs; a miniquest isn't. */
function countsTowardsCape(quest) {
  const name = canonicalQuestName(quest?.name);
  return (getRequiredQuestNames() ?? []).some((required) => canonicalQuestName(required) === name);
}

function answerCapeRequirement(request) {
  if (request?.player) request.canUse = allQuestsComplete(request.player);
}

function allDiariesComplete(player) {
  const request = { player, complete: false };
  pluginApi.emitCustomEvent("diary:all-complete", request);
  return request.complete === true;
}

function coins(player) {
  return player.getInventory().getAmount(Items.COINS);
}

/** The cape and hood need two slots, one of which the coins free if they are all spent. */
function hasCapeRoom(player) {
  return player.getInventory().getFreeSlots() + (coins(player) === PRICE ? 1 : 0) >= 2;
}

function owns(player, ids) {
  const has = (container) => typeof container?.contains === "function" && ids.some((id) => container.contains(id));
  return has(player.getInventory()) || has(player.getEquipment()) || player.getBanks().some(has);
}

/** The wiki only offers another hood to a player who has owned the cape. */
function ownsCape(player) {
  return player.getAttribute?.(PURCHASED_ATTRIBUTE) === true ||
    owns(player, [Items.QUEST_POINT_CAPE, Items.QUEST_POINT_CAPE_T_]);
}

/** Sells the cape and free hood, returning the reason it could not when it fails. */
function sellCape(player) {
  if (!allQuestsComplete(player)) return "quests";
  const inventory = player.getInventory();
  if (coins(player) < PRICE) return "coins";
  if (!hasCapeRoom(player)) return "space";
  inventory.deleteNumber(Items.COINS, PRICE);
  inventory.adds(Items.QUEST_POINT_CAPE, 1);
  inventory.adds(Items.QUEST_POINT_HOOD, 1);
  inventory.refreshItems();
  player.setAttribute?.(PURCHASED_ATTRIBUTE, true);
  return null;
}

function buyCape(player) {
  const failure = sellCape(player);
  if (failure === "quests") {
    player.sendMessage("You need to complete every quest before I can sell you a Quest point cape.");
    return;
  }
  if (failure === "coins") {
    player.sendMessage("You need 99,000 coins to buy a Quest point cape and hood.");
    return;
  }
  if (failure === "space") {
    player.sendMessage("You need two free inventory spaces to buy the cape and hood.");
    return;
  }
  player.sendMessage("The Wise Old Man sells you a Quest point cape and hood for 99,000 coins.");
}

/** Which of the Wise Old Man's cape options this player may see. */
function filterCapeMenu(notice) {
  if (notice?.definition?.getName?.() !== WISE_OLD_MAN || !Array.isArray(notice.options)) return;
  const hasCape = ownsCape(notice.player);
  // The recordings offer one cape option at a time: the hood once the cape has been
  // owned, otherwise the purchase while every main quest is complete.
  const canBuy = !hasCape && allQuestsComplete(notice.player);
  let removed = false;
  notice.options = notice.options.filter((option) => {
    const text = String(option?.text ?? "");
    if (/another hood for my Quest Point Cape/i.test(text)) {
      if (!hasCape) removed = true;
      return hasCape;
    }
    if (/buy a Quest Point Cape/i.test(text)) {
      if (!canBuy) removed = true;
      return canBuy;
    }
    return true;
  });
  // With no cape option left the menu is only "More..."; take it directly so the
  // player sees the cleanup menu, as the recordings show.
  const only = notice.options.length === 1 ? String(notice.options[0]?.text ?? "").trim() : "";
  if (removed && /^more(?:\.\.\.|\u2026)?$/i.test(only)) notice.direct = true;
}

/** The transcript's cape conditions; the hand-outs themselves are actions below. */
function answerCapeCondition(event) {
  if (event?.definition?.getName?.() !== WISE_OLD_MAN || typeof event.text !== "string") return null;
  const text = event.text;
  // The check is played after the hand-out action, so the inventory alone cannot say
  // whether the hood was given: the action records its outcome here.
  if (/^If the player has no inventory space:$/i.test(text)) {
    if (refused.has(event.player)) {
      refused.delete(event.player);
      return true;
    }
    return false;
  }
  if (/^If the player only has one or no inventory space open:$/i.test(text)) return !hasCapeRoom(event.player);
  if (/^If the player doesn't have enough coins:$/i.test(text) || /^If the player does not have at least 99,000 coins:$/i.test(text)) {
    return coins(event.player) < PRICE;
  }
  return null;
}

/** Set by a hand-out that could not run; the transcript's own condition speaks the refusal. */
const refused = new WeakSet();

/** Hood reissue and cape sale, in place of the transcript's message-only hand-outs. */
function handleCapeAction(event) {
  if (event?.definition?.getName?.() !== WISE_OLD_MAN || typeof event.text !== "string") return;
  if (/hands you a free hood/i.test(event.text)) {
    if (event.player.getInventory().getFreeSlots() === 0) {
      // Skip the hand-out box; the transcript's "no inventory space" condition follows.
      refused.add(event.player);
      event.handled = true;
      return;
    }
    refused.delete(event.player);
    event.player.getInventory().adds(Items.QUEST_POINT_HOOD, 1);
    event.player.getInventory().refreshItems();
    event.box = { items: [Items.QUEST_POINT_HOOD] };
    return;
  }
  if (!/sells you a Quest Point Cape and a hood/i.test(event.text)) return;
  const failure = sellCape(event.player);
  if (failure) {
    refused.delete(event.player);
    // Skip the sale box and hand back the transcript's refusal line as speech.
    event.handled = true;
    event.steps = failure === "space"
      ? [{ npc: SALE_NO_ROOM }, { type: "end" }]
      : failure === "coins"
        ? [{ player: SALE_NO_COINS }, { type: "end" }]
        : [{ npc: SALE_NO_QUESTS }, { type: "end" }];
    return;
  }
  refused.delete(event.player);
  event.box = { items: [Items.QUEST_POINT_CAPE, Items.QUEST_POINT_HOOD] };
}

function trimCape({ player, item, itemId }) {
  if (itemId !== Items.QUEST_POINT_CAPE) return;
  // The wiki permits this diary-earned toggle even when a later quest blocks wearing the cape.
  if (!allDiariesComplete(player)) {
    player.sendMessage("You need to complete every Achievement Diary before trimming your Quest point cape.");
    return;
  }
  item.setId(itemId === Items.QUEST_POINT_CAPE ? Items.QUEST_POINT_CAPE_T_ : Items.QUEST_POINT_CAPE);
  player.getInventory().refreshItems();
  player.getEquipment().refreshItems();
}

function untrimCape({ player, item, itemId }) {
  if (itemId !== Items.QUEST_POINT_CAPE_T_) return;
  if (!allDiariesComplete(player)) {
    player.sendMessage("You need to complete every Achievement Diary before untrimming your Quest point cape.");
    return;
  }
  item.setId(Items.QUEST_POINT_CAPE);
  player.getInventory().refreshItems();
  player.getEquipment().refreshItems();
}

function teleport({ player, itemId }) {
  if (!isCape(itemId)) return;
  if (!allQuestsComplete(player)) {
    player.sendMessage("You need to complete every quest before using your Quest point cape.");
    return;
  }
  const { Location, TeleportHandler, TeleportType } = pluginApi.core;
  const destination = new Location(GATE_LOCATION.x, GATE_LOCATION.y, GATE_LOCATION.z);
  if (TeleportHandler.checkReqs(player, destination)) {
    TeleportHandler.confirm(player, destination, () => TeleportHandler.teleport(player, destination, TeleportType.NORMAL, false));
  }
}

function equipmentRequirementsApply(player) {
  return pluginApi.getPluginConfig("quests:equipment-requirements", true) !== false;
}

function canEquip(event) {
  const { player, item } = event;
  if (!isCape(item?.getId?.()) || !equipmentRequirementsApply(player) || allQuestsComplete(player)) return;
  event.allow = false;
  player.sendMessage("You need to complete every quest before you can wear your Quest point cape.");
}

function removeInvalidCape({ player }) {
  if (!equipmentRequirementsApply(player)) return;
  const { Equipment, EquipPacketListener } = pluginApi.core;
  const equipment = player.getEquipment();
  const cape = equipment.getItems()[Equipment.CAPE_SLOT];
  if (!cape || !isCape(cape.getId()) || allQuestsComplete(player)) return;
  if (EquipPacketListener.unequip(player, Equipment.CAPE_SLOT)) return;
  const isUltimateIronman = player.getAttribute?.("ironman:mode") === "ultimate";
  const bank = isUltimateIronman ? undefined : player.getBanks().find((tab) => tab?.getFreeSlots() > 0);
  if (bank) {
    bank.add(cape, true);
    equipment.set(Equipment.CAPE_SLOT, Equipment.NO_ITEM);
    bank.refreshItems();
    equipment.refreshItems();
    pluginApi.getBonusManager().update(player);
    player.getUpdateFlag().flag(pluginApi.core.Flag.APPEARANCE);
    return;
  }
  // If inventory and bank have no room (or this is an ultimate ironman), OSRS
  // destroys the cape rather than leaving it equipped without its requirement.
  equipment.set(Equipment.CAPE_SLOT, Equipment.NO_ITEM);
  equipment.refreshItems();
  pluginApi.getBonusManager().update(player);
  player.getUpdateFlag().flag(pluginApi.core.Flag.APPEARANCE);
}

function onQuestCompleted({ player, quest }) {
  // A miniquest finished after the last quest doesn't earn the cape again.
  if (player && countsTowardsCape(quest) && allQuestsComplete(player)) {
    player.sendMessage("You have completed every quest. Speak to the Wise Old Man to claim your Quest point cape.");
  }
}

function describeTeleports({ list }) {
  list.push({ path: ["Skillcapes", "Quest point cape"], key: "legends-guild", name: "Legends' Guild", tile: [GATE_LOCATION.x, GATE_LOCATION.y, GATE_LOCATION.z] });
}

module.exports = function attachQuestCape(api) {
  pluginApi = api;
  Items = api.core.ItemIdentifiers;
  api.persistAttribute(PURCHASED_ATTRIBUTE, false);
  api.onNpcDialogueCondition(answerCapeCondition);
  api.onCustomEvent("npc-dialogue:menu", filterCapeMenu);
  api.onCustomEvent("npc-dialogue:action", handleCapeAction);
  api.onItemAction("Quest point cape", { Trim: trimCape, Teleport: teleport });
  api.onItemAction("Quest point cape (t)", { Untrim: untrimCape, Teleport: teleport });
  api.onCanEquip(canEquip);
  api.onPlayerLogin(removeInvalidCape);
  api.onCustomEvent("quest:completed", onQuestCompleted);
  api.onCustomEvent("quest-cape:can-use", answerCapeRequirement);
  api.onCustomEvent("adminpanel:teleport-destinations", describeTeleports);
};

module.exports._test = {
  allQuestsComplete, allDiariesComplete, countsTowardsCape, onQuestCompleted, answerCapeRequirement, canEquip, buyCape, sellCape, ownsCape,
  filterCapeMenu, answerCapeCondition, handleCapeAction, trimCape, untrimCape, teleport, removeInvalidCape,
  canonicalQuestName, PURCHASED_ATTRIBUTE,
};
