/**
 * The Chasm of Fire's lifts (https://oldschool.runescape.wiki/w/Lift_(Chasm_of_Fire)): Enter rides
 * one floor, 30258 down and 30259 up, as the cache stacks them (lesser demons on plane 2, black
 * demons on plane 0, the third level). ponytail: no ride or soldiers' dialogue; the player keeps
 * their tile on the floor they arrive on.
 * "chasm-of-fire:floor-entered" { player, plane }.
 */
const STEP = { 30258: -1, 30259: 1 };

let api;
let core;

function ride(event) {
  const step = STEP[event.objectId];
  if (!step || String(event.option ?? "").toLowerCase() !== "enter") return;
  event.handled = true;
  const { player } = event;
  const at = player.getLocation();
  const plane = at.getZ() + step;
  if (plane < 0 || plane > 2) return;
  player.moveTo(new core.Location(at.getX(), at.getY(), plane));
  api.emitCustomEvent("chasm-of-fire:floor-entered", { player, plane });
}

module.exports = {
  name: "ChasmOfFireLifts",
  description: "Rides the Chasm of Fire's lifts between its three floors.",
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    api.onObjectInteraction(ride);
  },
};
