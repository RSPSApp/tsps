"use strict";

/**
 * "Eating and drinking potions is blocked for 3 seconds (5 ticks) after banking or un-noting outside of a safezone"
 * (Wiki: Deadman Mode#Other disabled content and restrictions). A withdrawal (`bank:withdrawn-items`), closing the bank or a banker
 * un-noting (`bank:unnoted`) outside the safezones starts the block; `onCanEat` and `onCanDrink` refuse during it.
 * The refusal is the usual "You cannot eat here." (the Wiki gives no line).
 */
const Safezones = require("./Safezones.DeadmanMode");

const PROFILE = "deadman";
const CONFIG = "DeadmanMode:enabled";
const Common = {
  enabled: (api) => api.getPluginConfig(CONFIG, false) === true,
  participant: (player) => player?.getProfile?.() === PROFILE,
};
const BLOCK_TICKS = 5;
const ATTRIBUTE = "deadman:no-consume-until";

let core;

function started({ player }) {
  if (!Common.participant(player) || Safezones.zoneAt(player.getLocation())) return;
  player.setAttribute(ATTRIBUTE, core.World.getProcessCycle() + BLOCK_TICKS);
}

function blocked(event) {
  const until = event.player?.getAttribute?.(ATTRIBUTE);
  if (Common.participant(event.player) && Number.isFinite(until) && core.World.getProcessCycle() < until) event.allow = false;
}

module.exports = function attach(api) {
  if (!Common.enabled(api)) return;
  core = api.core;
  api.onCustomEvent("bank:withdrawn-items", started);
  api.onCustomEvent("bank:unnoted", started);
  // Wiki, update history (27 October 2021): the delay runs from closing the bank, by any route.
  api.onCustomEvent("interface:closed", ({ player, interfaceId }) => {
    if (interfaceId === core.Bank.MAIN_INTERFACE_ID) started({ player });
  });
  api.onCanEat(blocked);
  api.onCanDrink(blocked);
};
module.exports._test = { BLOCK_TICKS };
