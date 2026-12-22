/**
 * For the item retrieval services that take a death's items one by one in `onPlayerDeathItemDrop`: what that hook never
 * gives them, taken in `onPlayerDeathDrops`.
 *
 * What an item adds to a PvM death's losses as it goes (`extraDrops` in `onPlayerDeathItemDrop`: a looting bag's
 * contents, a charged bracelet of ethereum, an imbue's coins) never passes the hook, and an untradeable passes it as not
 * `dropEligible`. A service that takes all of `items` and `untradeables` itself has them already.
 *
 * `item-retrieval:unsafe-death` { player }: an unsafe death that isn't the engine's own (a Theatre of Blood, Fractured
 * Archive or Gauntlet death, a Tombs of Amascut raid that failed for good). Every service loses what it holds, as `onPlayerDeathDrops` makes it do for
 * the engine's (Wiki, Items Kept on Death: "Items already in any Item Retrieval Service anywhere in Gielinor are deleted
 * upon any unsafe death"). Yama's Voice isn't a service and doesn't answer it: it only
 * gives back what older saves left with it, which no death takes.
 */
const StorageDeaths = require("../../items/storage/Events.StorageItems");
const UNSAFE_DEATH_EVENT = "item-retrieval:unsafe-death";

/** Takes the extras of a death not caused by a player out of what goes to the grave or the floor, and returns them. */
function takeExtras({ player, killer, items, extras }) {
  if ((killer && killer !== player) || !extras?.length) return [];
  const taken = items.filter((item) => extras.includes(item));
  for (const item of taken) items.splice(items.indexOf(item), 1);
  return taken;
}

/**
 * Takes everything a death not caused by a player still loses (Wiki, Items Kept on Death: "All non-protected items are
 * stored in that associated interface"): the untradeables, a container's contents that leave it, then the extras.
 */
function takeLost(event) {
  const { player, killer, items, untradeables } = event;
  if (killer && killer !== player) return [];
  // The containers' own hook may run after the service's, and would send their contents to the grave.
  StorageDeaths.deathDrops(event);
  const extras = takeExtras(event);
  return [...items.splice(0), ...untradeables.splice(0), ...extras];
}

module.exports = { takeLost, UNSAFE_DEATH_EVENT };
