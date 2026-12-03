/**
 * The Chasm of Fire's lifts (https://oldschool.runescape.wiki/w/Lift_(Chasm_of_Fire)): the ride itself
 * is world/LocTeleports' recorded one; this only reports the floor landed on.
 * "chasm-of-fire:floor-entered" { player, plane }.
 */
const LIFTS = new Set([30258, 30259]);

let api;

function arrived({ player, objectId }) {
  if (LIFTS.has(objectId)) api.emitCustomEvent("chasm-of-fire:floor-entered", { player, plane: player.getLocation().getZ() });
}

module.exports = {
  name: "ChasmOfFireLifts",
  description: "Reports which Chasm of Fire floor a lift ride ends on.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    api.onCustomEvent("loc-teleports:arrived", arrived);
  },
};
