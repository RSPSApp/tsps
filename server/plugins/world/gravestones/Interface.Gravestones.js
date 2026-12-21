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
/**
 * All Settings "Show confirmation when paying for items from gravestone" (192), varbit gravestone_disable_warning:
 * the retrieval services ask while it is 0. A grave doesn't: rsprox 241/911393 t1037 pays at the pay button at once
 * with it at 0 (a full login burst that never sends it).
 */
const PAY_CONFIRM_VARBIT = 13113;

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
  if (Grave.lootable(player)) Grave.loot(player);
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

/** The pay button: pays at once, the confirmation setting notwithstanding (see PAY_CONFIRM_VARBIT). */
function pay({ player }) {
  if (Grave.isOpen(player)) Grave.payOrTake(player);
}

function close({ player }) {
  Grave.close(player);
}

function attach(api) {
  Common.bind(api);
  api.onNpcRoute(reachGrave);
  api.onNpcInteraction("Grave", { Check: check, Loot: loot });
  api.onInterfaceActionButton([Common.COMPONENT.freeItems, Common.COMPONENT.payItems], clickItem);
  api.onInterfaceActionButton(Common.COMPONENT.freeButton, takeFree);
  api.onInterfaceActionButton(Common.COMPONENT.payButton, pay);
  api.onInterfaceActionButton(Common.COMPONENT.close, close);
}

module.exports = { attach, pay, PAY_CONFIRM_VARBIT };
