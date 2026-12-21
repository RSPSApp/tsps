/**
 * What an item adds to a PvM death's losses as it goes (`extraDrops` in `onPlayerDeathItemDrop`: a looting bag's
 * contents, a charged bracelet of ethereum, an imbue's coins), for an item retrieval service that takes a death's items
 * one by one in that hook. The extras never pass it, so such a service calls this from `onPlayerDeathDrops`. A service
 * that takes all of `items` there has them already.
 */

/** Takes the extras of a death not caused by a player out of what goes to the grave or the floor, and returns them. */
function takeExtras({ player, killer, items, extras }) {
  if ((killer && killer !== player) || !extras?.length) return [];
  const taken = items.filter((item) => extras.includes(item));
  for (const item of taken) items.splice(items.indexOf(item), 1);
  return taken;
}

module.exports = { takeExtras };
