/**
 * Rune pouch: what a death does with its runes (the storage items' death hook decides when;
 * docs/rune-pouch.md). Emptied, the runes leave the pouch's slots as plain runes. A PvP death
 * destroys an unkept pouch: it is neither dropped nor given back (Wiki: Items Kept on Death). A
 * locked one is only emptied: it stays whole with its owner, at any Wilderness level, and costs
 * nothing (Wiki: Rune pouch, Divine rune pouch, "unless it has been locked").
 */
const { PlayerDeathTask } = require("../../../src/main/typescript/elvarg/game/task/impl/PlayerDeath");
const Pouch = require("./Common.RunePouch");

const container = {
  holds: Pouch.isPouch,
  varbit: "emptyondeath_runepouch",
  empty(player) {
    const runes = Pouch.slots(player).filter(Boolean);
    if (runes.length > 0) Pouch.setSlots(player, Array.from({ length: Pouch.SLOTS }, () => null));
    return runes;
  },
};

function deathContainers(query) {
  query.containers.push(container);
}

function lostOnPvpDeath(event) {
  const { player, killer, item } = event;
  if (event.kept || event.shouldDropItems === false || !Pouch.isPouch(item) || Pouch.isLocked(item)) return;
  if (PlayerDeathTask.costsAsPvp(player, killer)) event.handled = true;
}

/** `items:lost-to-pvp-killer` { item, wildernessLevel, lost }: what lostOnPvpDeath takes. */
function answerLostToPvpKiller(query) {
  if (Pouch.isPouch(query.item) && !Pouch.isLocked(query.item)) query.lost = true;
}

module.exports = function attach(api) {
  api.onCustomEvent("storage:death-containers", deathContainers);
  api.onPlayerDeathItemDrop(lostOnPvpDeath);
  api.onCustomEvent("items:lost-to-pvp-killer", answerLostToPvpKiller);
};
