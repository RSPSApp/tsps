"use strict";

/**
 * Duly Noted: "Mithril dragons drop mithril bars in banknote form while killed on assignment" (Wiki, Slayer Rewards
 * 15419203; the unlock's own text in the cache). The assignment may be mithril dragons or metal dragons: the cache
 * names the first, the Wiki's Mithril dragon page (15351490) the second. A bonus that only counts the dragon as on
 * task is no assignment. The drops roll before Tasks.Slayer.js counts the kill, so the last one of a task is noted too.
 */
const UNLOCK = "Duly Noted";
const MITHRIL_DRAGON = "Mithril dragon";

let api = null;

const name = (npc) => (npc?.getCurrentDefinition?.() ?? npc?.getDefinition?.())?.getName?.();

function hasUnlock(player) {
  const request = { player, name: UNLOCK, unlocked: false };
  api.emitCustomEvent("slayer:has-unlock", request);
  return request.unlocked;
}

function assigned(player, npc) {
  const request = { player, npc, assignedOnly: true, onTask: false };
  api.emitCustomEvent("slayer:on-task", request);
  return request.onTask;
}

function noteMithrilBars({ player, npc, drops }) {
  if (player?.isPlayer?.() !== true || name(npc) !== MITHRIL_DRAGON) return;
  if (!hasUnlock(player) || !assigned(player, npc)) return;
  for (const drop of drops) {
    if (drop.itemId === api.core.ItemIdentifiers.MITHRIL_BAR) drop.noted = true;
  }
}

function attach(pluginApi) {
  api = pluginApi;
  api.onCustomEvent("npc-drops:roll", noteMithrilBars);
}

module.exports = { attach };
