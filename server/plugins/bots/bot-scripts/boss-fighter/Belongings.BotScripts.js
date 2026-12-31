"use strict";

// What a death in a boss's lair leaves with its item retrieval service (a chest, a priest: the boss's `retrieval`): the
// lair stays shut until that is empty. A player who has its gear again already throws the rest away; one who has not
// pays the fee, takes everything and puts its gear back on.

const Supplies = require("./Supplies.BotScripts");

const SERVICE = "gravestone_retrieval";
/** The cache inventory its interface shows. */
const SERVICE_ITEMS = "gravestone";
const OPEN_TRIES = 4;
const WAIT_TICKS = 10;
const WEAR_TICKS = 30;
/** An item's Take option in the service's list. */
const TAKE_OP = 2;

const component = (sdk, name) => sdk.client.read.componentId(`${SERVICE}:${name}`);
const serviceOpen = (sdk) => sdk.client.read.isInterfaceOpen(component(sdk, "items") >>> 16);

async function until(sdk, holds) {
  for (let tick = 0; tick < WAIT_TICKS; tick++) {
    if (holds()) return true;
    await sdk.client.actions.waitForTicks(1);
  }
  return holds();
}

/** Clicks the keeper until its interface is up; false when it holds nothing. */
async function open(sdk, { object, option }) {
  const { read, write } = sdk.client;
  for (let attempt = 0; attempt < OPEN_TRIES; attempt++) {
    const at = read.findNearbyLoc(object, { option });
    if (at) write.interactLoc(at.x, at.y, at.id, option);
    if (await until(sdk, () => serviceOpen(sdk) || !!read.getDialog())) return serviceOpen(sdk);
  }
  return false;
}

/** Answers the question that comes up with the option that starts like this. */
async function answer(sdk, start) {
  const { read, write } = sdk.client;
  const option = () => (read.getDialog()?.options ?? []).findIndex((text) => text.startsWith(start));
  if (!await until(sdk, () => option() >= 0)) return false;
  write.clickDialog(option());
  await sdk.client.actions.waitForTicks(1);
  return true;
}

/** Throws away what the service holds. */
async function discard(sdk, retrieval) {
  if (!await open(sdk, retrieval)) return;
  sdk.client.write.clickComponent(component(sdk, "discard"));
  if (await answer(sdk, "Yes, discard")) await answer(sdk, "Yes, REALLY");
  await sdk.client.actions.waitForTicks(1);
  sdk.client.write.closeModal();
}

/** Pays the fee, takes everything that is held and wears its gear again; whether it has the gear. */
async function collect(sdk, retrieval, worn) {
  const { read, write, actions } = sdk.client;
  if (!await open(sdk, retrieval)) return false;
  write.clickComponent(component(sdk, "button"));
  if (!await answer(sdk, "Yes, pay") || !await until(sdk, () => serviceOpen(sdk))) return false;
  // What it wore first, and on with it: with the food out before it there would be no room.
  for (const item of read.getWidgetItems(sdk.data.cache.inv(SERVICE_ITEMS)).filter(({ name }) => worn.includes(name))) {
    write.clickComponentWithOption(component(sdk, "items"), TAKE_OP, item.slot, item.id);
  }
  await actions.waitForTicks(2);
  write.closeModal();
  for (let tick = 0; tick < WEAR_TICKS && Supplies.wearAgain(sdk, worn); tick++) await actions.waitForTicks(1);
  if (await open(sdk, retrieval)) {
    write.clickComponent(component(sdk, "button"));
    await actions.waitForTicks(2);
    write.closeModal();
  }
  const names = read.getEquipment().map((item) => item.name);
  return worn.every((name) => names.includes(name));
}

module.exports = { discard, collect };
