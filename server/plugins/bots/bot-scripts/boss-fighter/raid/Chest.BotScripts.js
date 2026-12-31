"use strict";

// What a fight pays out in a chest (`interface`, its `inventory` and the components `bankAll` and `takeAll`): what is left in it when the
// player leaves is lost or has to be fetched, so nobody leaves before it is empty.

/** With the chest open: everything in it to the bank, or into the bag once the bank takes no more. It is done (`visit.emptied`) when the chest shows empty, never before. */
function empty(sdk, chest, visit, tick, fight, whose) {
  const { read, write } = sdk.client;
  const left = read.getWidgetItems(chest.inventory).reduce((sum, { amount }) => sum + amount, 0);
  if (left === 0) {
    visit.emptied = true;
    write.closeModal();
    return;
  }
  if (!fight.clickDue(visit, "empty", tick)) return;
  const last = visit.emptying;
  const moved = !last || left < last.left;
  if (!moved && last.into === "takeAll") throw new Error(`The bank and the bag are full: the rest of ${whose} rewards are still in the chest.`);
  const into = moved ? last?.into ?? "bankAll" : "takeAll";
  visit.emptying = { into, left };
  write.clickComponent((chest.interface << 16) | chest[into]);
}

/** Whether the game has said since then that there is nothing in the chest (`empty`). */
const saysEmpty = (sdk, chest, since) => sdk.client.read.getChat({ types: ["game"], limit: 10 }).some((line) => line.text === chest.empty && line.tick > since);

module.exports = { empty, saysEmpty };
