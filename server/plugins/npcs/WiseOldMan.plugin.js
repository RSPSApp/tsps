/**
 * The Wise Old Man's Recycling Centre (Wiki: Wise Old Man/Recycling Centre).
 *
 * Talk-to is the Wiki transcript. This unit answers the world conditions in its
 * "More..." menu and runs the cleanup option, which the transcript exports as
 * `open_interface` "Wise Old Man's Recycling Center". The cache interface is 371
 * (`wom_recycling.if3`); its All/Free/Members tabs and item grid are client scripts
 * that read the inventory, worn and bank containers, so the bank snapshot is sent
 * before the interface opens.
 *
 * The junk catalogue is the cache's own: enums 2074/2075 map each item enum to the
 * quest DB row it belongs to, and that item enum lists the item ids. An item is
 * offered only when its quest is complete. "Remove All" clears those items from the
 * inventory and every bank tab, matching the interface's own display.
 */
const QuestRuntime = require("../quests/QuestRuntime");

const RECYCLING_INTERFACE = 371;
const RECYCLING_TARGET = "Wise Old Man's Recycling Center";
const WISE_OLD_MAN = "Wise Old Man";
const FREE_QUEST_ENUM = 2074;
const MEMBERS_QUEST_ENUM = 2075;
const TAB_VARBIT = "wom_interface_tab";
const REMOVE_ALL_BUTTON = (RECYCLING_INTERFACE << 16) | 26;
const CONFIRM_BUTTON = (RECYCLING_INTERFACE << 16) | 33;
const DECLINE_BUTTON = (RECYCLING_INTERFACE << 16) | 34;

let pluginApi;

function isMembersWorld() {
  return pluginApi.core.WorldDefinition?.isMembersWorld?.() !== false;
}

/** The transcript's non-quest conditions in the subsequent dialogue. */
function answerCondition(event) {
  if (event?.definition?.getName?.() !== WISE_OLD_MAN || typeof event.text !== "string") return null;
  if (/^If the player is in a F2P world:$/i.test(event.text)) return !isMembersWorld();
  if (/^If the player is in a members world:$/i.test(event.text)) return isMembersWorld();
  return null;
}

/** The quest a junk-item enum belongs to, from its cache DB row's own quest title. */
function questForRow(dbrowRef) {
  const cache = pluginApi.core.CacheDefinitions;
  const id = typeof dbrowRef === "number" ? dbrowRef : cache.getDbRowId?.(String(dbrowRef));
  if (!Number.isInteger(id)) return null;
  const row = cache.getDbRow?.(id);
  const candidates = [typeof dbrowRef === "string" ? dbrowRef.replace(/^quest_/i, "") : ""];
  if (row) {
    for (const values of row.columns.values()) {
      for (const value of values) if (typeof value === "string") candidates.push(value);
    }
  }
  for (const candidate of candidates) {
    const quest = candidate ? QuestRuntime.questNamed(candidate) : null;
    if (quest) return quest;
  }
  return null;
}

function questComplete(player, quest) {
  const request = { player, key: quest.key, complete: false };
  pluginApi.emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
}

/** Item ids the Wise Old Man may clear for this player. */
function junkItemIds(player) {
  const cache = pluginApi.core.CacheDefinitions;
  const ids = new Set();
  for (const questEnum of [FREE_QUEST_ENUM, MEMBERS_QUEST_ENUM]) {
    for (const [itemEnum, dbrowRef] of cache.getEnumValues(questEnum)) {
      const quest = questForRow(dbrowRef);
      if (!quest || !questComplete(player, quest)) continue;
      for (const item of cache.getEnumValues(Number(itemEnum)).values()) {
        const id = Number(item);
        if (Number.isInteger(id) && id > 0) ids.add(id);
      }
    }
  }
  return ids;
}

function clearItems(player, ids) {
  let removed = 0;
  const inventory = player.getInventory();
  for (const id of ids) {
    const amount = inventory.getAmount(id);
    if (amount > 0) {
      inventory.deleteNumber(id, amount);
      removed += amount;
    }
  }
  for (const bank of player.getBanks()) {
    if (!bank) continue;
    for (const id of ids) {
      const amount = bank.getAmount(id);
      if (amount > 0) {
        bank.deleteNumber(id, amount);
        removed += amount;
      }
    }
  }
  if (removed > 0) {
    inventory.refreshItems();
    player.getBank(0)?.refreshItems();
  }
  return removed;
}

function removeJunk(player) {
  const removed = clearItems(player, junkItemIds(player));
  player.sendMessage(removed > 0
    ? `The Wise Old Man clears ${removed} junk item${removed === 1 ? "" : "s"} from your possessions.`
    : "You have no junk items for the Wise Old Man to clear.");
  return removed;
}

function openRecycling(player) {
  const sender = player.getPacketSender();
  const tab = pluginApi.core.CacheDefinitions.getVarbitId(TAB_VARBIT);
  if (Number.isInteger(tab)) sender.sendVarbit(tab, 0);
  player.getInventory().refreshItems();
  sender.sendBankSnapshot();
  sender.sendInterface(RECYCLING_INTERFACE);
  player.setInterfaceId?.(RECYCLING_INTERFACE);
}

/** The transcript's cleanup option. */
function handleDialogueAction(event) {
  if (event?.definition?.getName?.() !== WISE_OLD_MAN) return;
  if (event.action === "open_interface" && event.target === RECYCLING_TARGET) {
    openRecycling(event.player);
    event.handled = true;
  }
}

function handleRecyclingButton(event) {
  if (!event?.player) return false;
  if (event.buttonId === REMOVE_ALL_BUTTON || event.buttonId === CONFIRM_BUTTON) {
    removeJunk(event.player);
    openRecycling(event.player);
    return true;
  }
  if (event.buttonId === DECLINE_BUTTON) {
    openRecycling(event.player);
    return true;
  }
  return false;
}

/** The Remove op on one item graphic: clear every copy of that junk item. */
function handleRecyclingItem(event) {
  if (!event?.player || event.groupId !== RECYCLING_INTERFACE) return false;
  const itemId = event.itemId ?? event.targetItemId ?? event.sourceItemId;
  if (!Number.isInteger(itemId) || (event.opId ?? event.action) !== 1) return false;
  if (!junkItemIds(event.player).has(itemId)) return false;
  const removed = clearItems(event.player, [itemId]);
  if (removed > 0) {
    event.player.sendMessage(`The Wise Old Man clears ${removed} junk item${removed === 1 ? "" : "s"} from your possessions.`);
    openRecycling(event.player);
  }
  return removed > 0;
}

function attachWiseOldMan(api) {
  pluginApi = api;
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:action", handleDialogueAction);
  api.onInterfaceActionButton([REMOVE_ALL_BUTTON, CONFIRM_BUTTON, DECLINE_BUTTON], handleRecyclingButton);
  api.onInterfaceActionClick(handleRecyclingItem);
}

module.exports = {
  name: "WiseOldMan",
  description: "The Wise Old Man's world conditions and Recycling Centre cleanup.",
  members: true,
  register(api) {
    attachWiseOldMan(api);
  },
};

module.exports._test = {
  answerCondition, questForRow, junkItemIds, clearItems, removeJunk, openRecycling,
  handleDialogueAction, handleRecyclingButton, handleRecyclingItem,
};
