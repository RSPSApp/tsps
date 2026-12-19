/**
 * The Wise Old Man's Recycling Centre (Wiki: Wise Old Man/Recycling Centre); his item tasks are
 * wiseoldman/Tasks.WiseOldMan.js.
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
 * offered only when its quest is complete. "Remove All" shows the confirmation layer;
 * Confirm then clears those items from every bank tab, as the Wiki and recording 559
 * show. The members quest enum is skipped on a free-to-play world.
 */
const QuestRuntime = require("../quests/QuestRuntime");
const Tasks = require("./wiseoldman/Tasks.WiseOldMan");

const RECYCLING_INTERFACE = 371;
const RECYCLING_TARGET = "Wise Old Man's Recycling Center";
const WISE_OLD_MAN = "Wise Old Man";
const FREE_QUEST_ENUM = 2074;
const MEMBERS_QUEST_ENUM = 2075;
const TAB_VARBIT = "wom_interface_tab";
const CONFIRM_LAYER_COMPONENT = 16;
const REMOVE_ALL_BUTTON = (RECYCLING_INTERFACE << 16) | 26;
const CONFIRM_BUTTON = (RECYCLING_INTERFACE << 16) | 33;
const DECLINE_BUTTON = (RECYCLING_INTERFACE << 16) | 34;
const CONFIRM_LAYER = (RECYCLING_INTERFACE << 16) | CONFIRM_LAYER_COMPONENT;
const REMOVE_SOUND = 1181;
const CAPE_OPTION = /another hood for my Quest Point Cape|buy a Quest Point Cape/i;
const MORE_OPTION = /^more(?:\.\.\.|\u2026)?$/i;

let pluginApi;

function isMembersWorld() {
  return pluginApi.core.WorldDefinition?.isMembersWorld?.() !== false;
}

/** The transcript's non-quest conditions in the subsequent dialogue. */
function answerCondition(event) {
  if (event?.definition?.getName?.() !== WISE_OLD_MAN || typeof event.text !== "string") return null;
  if (/^If the player is in a F2P world:$/i.test(event.text)) return !isMembersWorld();
  if (/^If the player is in a members world:$/i.test(event.text)) return isMembersWorld();
  // "If the player has completed A [but not B]:" / "hasn't completed A:", over the quest's own state: nothing else
  // answered them, so the first branch played for everybody (the Sphinx lines for a player without Icthlarin's Little Helper).
  const quest = /^If the player (has|hasn't) completed (.+?)(?: but not (.+?))?:$/i.exec(event.text);
  if (!quest) return null;
  const [, has, done, notDone] = quest;
  const done_ = QuestRuntime.questNamed(done);
  const notDone_ = notDone ? QuestRuntime.questNamed(notDone) : null;
  if (!done_ || (notDone && !notDone_)) return null;
  const complete = questComplete(event.player, done_) && !(notDone_ && questComplete(event.player, notDone_));
  return has.toLowerCase() === "has" ? complete : !complete;
}

/**
 * QuestCape is members-only, so on a free-to-play world this unit hides the two cape
 * options its menu filter would otherwise remove. With no cape option left, the More
 * option is taken directly, as the recordings show the cleanup menu without a page turn.
 */
function filterCapeOptions(notice) {
  if (isMembersWorld() || notice?.definition?.getName?.() !== WISE_OLD_MAN || !Array.isArray(notice.options)) return;
  const before = notice.options.length;
  notice.options = notice.options.filter((option) => !CAPE_OPTION.test(String(option?.text ?? "")));
  if (notice.options.length < before && notice.options.length === 1 && MORE_OPTION.test(String(notice.options[0]?.text ?? "").trim())) {
    notice.direct = true;
  }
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
  const questEnums = isMembersWorld() ? [FREE_QUEST_ENUM, MEMBERS_QUEST_ENUM] : [FREE_QUEST_ENUM];
  for (const questEnum of questEnums) {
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

/** Clears every junk stack from the player's banks; returns the number of stacks removed. */
function clearBankItems(player, ids) {
  let removed = 0;
  for (const bank of player.getBanks()) {
    if (!bank) continue;
    for (const id of ids) {
      const amount = bank.getAmount(id);
      if (amount > 0) {
        bank.deleteNumber(id, amount);
        removed++;
      }
    }
  }
  if (removed > 0) player.getBank(0)?.refreshItems();
  return removed;
}

/** Confirm on the recycling interface: the Wiki and recording 559 clear the bank only. */
function confirmRecycling(player) {
  const removed = clearBankItems(player, junkItemIds(player));
  const sender = player.getPacketSender();
  if (removed > 0) {
    player.sendMessage(`You have removed ${removed} item${removed === 1 ? "" : "s"}.`);
    sender.sendSound(REMOVE_SOUND, 1, 0);
  }
  sender.sendInterfaceDisplayState(CONFIRM_LAYER, true);
  return removed;
}

function openRecycling(player) {
  // The Wiki's Changes section: the Wise Old Man respects a set Bank PIN before his
  // menu deletes anything. A locked PIN asks first, then reopens through `resume`.
  const pin = { player, feature: "wise-old-man", resume: () => openRecycling(player) };
  pluginApi.emitCustomEvent("bank-pin:guard", pin);
  if (pin.locked) return;
  const sender = player.getPacketSender();
  const tab = pluginApi.core.CacheDefinitions.getVarbitId(TAB_VARBIT);
  if (Number.isInteger(tab)) sender.sendVarbit(tab, 0);
  player.getInventory().refreshItems();
  sender.sendBankSnapshot();
  sender.sendInterface(RECYCLING_INTERFACE);
  sender.sendInterfaceDisplayState(CONFIRM_LAYER, true);
  player.setInterfaceId?.(RECYCLING_INTERFACE);
}

/** Runs after the current dialogue step; the chatbox must close before a PIN keypad opens. */
function later(player, ticks, action) {
  const { TaskManager, CountdownTask } = pluginApi.core;
  if (!TaskManager || !CountdownTask) {
    action();
    return;
  }
  TaskManager.submit(new CountdownTask(player, ticks, action));
}

/** The transcript's cleanup option. */
function handleDialogueAction(event) {
  if (event?.definition?.getName?.() !== WISE_OLD_MAN) return;
  if (event.action === "open_interface" && event.target === RECYCLING_TARGET) {
    event.handled = true;
    event.end = true;
    later(event.player, 1, () => openRecycling(event.player));
  }
}

function handleRecyclingButton(event) {
  if (!event?.player || event.player.getInterfaceId?.() !== RECYCLING_INTERFACE) return false;
  const sender = event.player.getPacketSender();
  if (event.buttonId === REMOVE_ALL_BUTTON) {
    // Recording 559: Remove All only reveals the confirmation layer.
    sender.sendInterfaceDisplayState(CONFIRM_LAYER, false);
    return true;
  }
  if (event.buttonId === CONFIRM_BUTTON) {
    confirmRecycling(event.player);
    return true;
  }
  if (event.buttonId === DECLINE_BUTTON) {
    sender.sendInterfaceDisplayState(CONFIRM_LAYER, true);
    return true;
  }
  return false;
}

/** The Remove op on one item graphic: clear every bank copy of that junk item. */
function handleRecyclingItem(event) {
  if (!event?.player || event.player.getInterfaceId?.() !== RECYCLING_INTERFACE || event.groupId !== RECYCLING_INTERFACE) return false;
  const itemId = event.itemId ?? event.targetItemId ?? event.sourceItemId;
  if (!Number.isInteger(itemId) || (event.opId ?? event.action) !== 1) return false;
  if (!junkItemIds(event.player).has(itemId)) return false;
  const removed = clearBankItems(event.player, [itemId]);
  if (removed > 0) {
    event.player.sendMessage(`You have removed ${removed} item${removed === 1 ? "" : "s"}.`);
  }
  return removed > 0;
}

function attachWiseOldMan(api) {
  pluginApi = api;
  Tasks.attach(api);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:menu", filterCapeOptions);
  api.onCustomEvent("npc-dialogue:action", handleDialogueAction);
  api.onInterfaceActionButton([REMOVE_ALL_BUTTON, CONFIRM_BUTTON, DECLINE_BUTTON], handleRecyclingButton);
  api.onInterfaceActionClick(handleRecyclingItem);
}

module.exports = {
  name: "WiseOldMan",
  description: "The Wise Old Man's item tasks (members), world conditions and Recycling Centre cleanup.",
  register(api) {
    attachWiseOldMan(api);
  },
};

module.exports._test = {
  answerCondition, filterCapeOptions, questForRow, junkItemIds, clearBankItems, confirmRecycling, openRecycling,
  handleDialogueAction, handleRecyclingButton, handleRecyclingItem, CONFIRM_LAYER, REMOVE_SOUND,
};
