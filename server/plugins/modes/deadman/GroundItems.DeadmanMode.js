"use strict";

/**
 * Iterations: permanent Deadman (world 345) and Annihilation. What a Deadman character drops by hand outside the
 * Wilderness shows to everyone at once and stays the usual three minutes; on other worlds it is the dropper's for a
 * minute first. The Wiki says it of chinchompas only (Deadman Mode, changes of 14 September 2017 and 22 February 2018;
 * Black chinchompa; Deadman: Reborn). The rest is from recordings of world 345 (rsprox, revision 241):
 * - Outside the towns: other players' vials in Edgeville, on the tick they landed (911427 ticks 2405 to 3174).
 * - In the guarded towns too: another player's iron arrow in Varrock, on the tick it landed (911426 tick 6963), and a
 *   plant pot in Falador (911423 tick 7424). The recorder's own buckets and pots in Lumbridge Castle came back into view
 *   as `ownership=other` within their first minute (911424 tick 4258). On other worlds that happens in the Wilderness,
 *   where a drop shows at once; elsewhere they come back as `ownership=self`.
 * - A drink in a guarded town as any item: a beer in Lumbridge (911423 ticks 11325 and 11342).
 * - Food outside them never shows to others, for the usual three minutes: anchovies in Lumbridge Swamp (911424 tick
 *   6172, `despawn=300, ownership=self, neverturnpublic=true`).
 * Annihilation: another player's noted oak logs in Lumbridge, on world 678 on 5 February 2026 (236/03915 tick 220).
 *
 * Not recorded, so as on other worlds: food in a guarded town, a drink outside one, raw food, the Ferox Enclave and
 * instances. Wilderness ground is the Wilderness plugin's. Only a drop by hand sends "item:dropping"; what a monster or
 * a death leaves has its own rules.
 */
const { isSafeLocation: isFerox } = require("../../areas/ferox/Bounds.FeroxEnclave");
const { isSupply } = require("../../areas/wilderness/SupplyDrops.Wilderness");
const Common = require("./Common.DeadmanMode");
const Safezones = require("./Safezones.DeadmanMode");

const PUBLIC = { public: true };
const OWNER_ONLY = { public: false, goesGlobal: false };

/** How this item lies on the floor, or null where nothing sets a Deadman world apart. */
function floorOf(core, player, itemId) {
  if (!isSupply(core, itemId)) return PUBLIC;
  const options = core.CacheDefinitions.getItem(itemId)?.inventoryActions ?? [];
  const inTown = Safezones.zoneAt(player.getLocation()) !== null;
  if (inTown && options.includes("Drink")) return PUBLIC;
  if (!inTown && options.includes("Eat")) return OWNER_ONLY;
  return null;
}

module.exports = function attach(api) {
  if (!Common.enabled(api)) return;
  api.onCustomEvent("item:dropping", (event) => {
    const { player, itemId } = event;
    if (!Common.participant(player) || event.inWilderness || isFerox(player.getLocation()) || player.getPrivateArea()) return;
    // A stack another plugin keeps for the dropper (a juggled clue) stays so.
    if (event.ground?.goesGlobal === false) return;
    const floor = floorOf(api.core, player, itemId);
    if (floor) event.ground = { ...floor, ...event.ground };
  });
};
