"use strict";

/**
 * The grave's options and its interface (gravestone_generic): Check opens it, Loot pays the fee
 * and takes everything, both from up to 7 tiles away. In the interface an item click takes it (Examine is
 * op 10), the free button takes every free item, the pay button pays the fee or, once paid,
 * takes the paid items.
 */
const Common = require("./Common.Gravestones");
const Grave = require("./Grave.Gravestones");
const Storage = require("./Storage.Gravestones");
const { examineItem } = require("../../../src/main/typescript/elvarg/game/content/ExaminePrice");

const EXAMINE_OP = 10;
/** All Settings "Show confirmation when paying for items from gravestone" (192), varbit
 * gravestone_disable_warning: asks while 0. The row's tick is inverted (struct param 1084), and live's retrieval
 * services set it to 1 for "don't ask me again" (rsprox 227/910463 t4123, 234/03279 t7919). */
const PAY_CONFIRM_VARBIT = 13113;
const PAY_CONFIRM_SETTING = 192;
let pluginApi = null;

function reachGrave(event) {
  if (Grave.owns(event.player, event.npc)) event.range = Grave.ACCESS_RANGE;
}

function check({ player, npc }) {
  if (!Grave.owns(player, npc)) return false;
  Grave.open(player);
  return true;
}

function loot({ player, npc }) {
  if (!Grave.owns(player, npc)) return false;
  if (!Grave.lootable(player)) return true;
  if (asksFirst(player)) ask(player, () => { if (reachable(player)) Grave.loot(player); });
  else Grave.loot(player);
  return true;
}

function clickItem(event) {
  const { player } = event;
  if (!Grave.isOpen(player)) return;
  const slot = Number.isInteger(event.slot) ? event.slot : -1;
  if ((event.opId ?? event.action) === EXAMINE_OP) {
    const entry = Storage.grave(player)?.items[slot];
    if (event.itemId > 0) examineItem(player, event.itemId, entry?.id === event.itemId ? entry.amount : 1);
    return;
  }
  Grave.takeSlot(player, slot);
}

function takeFree({ player }) {
  if (Grave.isOpen(player)) Grave.takeFree(player);
}

/** The pay button. Answering the question closes the grave's interface, so either answer brings it back. */
function pay({ player }) {
  if (!Grave.isOpen(player)) return;
  if (asksFirst(player)) ask(player, () => { if (reopen(player)) Grave.payOrTake(player); }, () => reopen(player));
  else Grave.payOrTake(player);
}

/**
 * Whether the confirmation comes before this grave's fee: as at the retrieval services, not when Death's Coffer covers
 * it alone (rsprox 243/980001 t723). A fee that can't be paid is refused without asking.
 */
function asksFirst(player) {
  const owed = Grave.fee(player);
  if (owed <= 0 || player.getPacketSender().getVarbit?.(PAY_CONFIRM_VARBIT) === 1) return false;
  const parts = Grave.quote(player);
  return parts != null && parts.coffer < owed;
}

/**
 * The retrieval services' question (227/910463 t4122, 234/03279). Ours at a grave: every recorded grave payment whose
 * settings are known had it off. Pays only while the fee is what was asked for.
 */
function ask(player, paying, declined = () => {}) {
  const owed = Grave.fee(player);
  const coins = `${owed.toLocaleString("en-US")} x Coins`;
  const answered = () => (Grave.fee(player) === owed ? paying() : declined());
  pluginApi.sendMultiChatboxPrompt(player, `Pay ${coins}?`,
    `Yes, pay ${coins}.`, answered,
    `Yes, pay ${coins} and don't ask me again..`, () => {
      pluginApi.emitCustomEvent("settings:set", { player, settingId: PAY_CONFIRM_SETTING, value: 1 });
      answered();
    },
    "No, don't pay.", declined);
}

function reachable(player) {
  const npc = Grave.npcOf(player);
  return npc != null && player.getLocation().isWithinDistance(npc.getLocation(), Grave.ACCESS_RANGE);
}

/** Opens the grave's interface again if the player can still reach the grave. */
function reopen(player) {
  if (!reachable(player)) return false;
  if (!Grave.isOpen(player)) Grave.open(player);
  return true;
}

function close({ player }) {
  Grave.close(player);
}

function attach(api) {
  pluginApi = api;
  Common.bind(api);
  api.onNpcRoute(reachGrave);
  api.onNpcInteraction("Grave", { Check: check, Loot: loot });
  api.onInterfaceActionButton([Common.COMPONENT.freeItems, Common.COMPONENT.payItems], clickItem);
  api.onInterfaceActionButton(Common.COMPONENT.freeButton, takeFree);
  api.onInterfaceActionButton(Common.COMPONENT.payButton, pay);
  api.onInterfaceActionButton(Common.COMPONENT.close, close);
}

module.exports = { attach, pay, PAY_CONFIRM_VARBIT };
