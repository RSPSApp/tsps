/**
 * The locked room of the Temple of Marimbo Dungeon, with the monkey zombies and the monkey skull
 * (https://oldschool.runescape.wiki/w/Temple_of_Marimbo_Dungeon): going in by its bamboo door needs the
 * hard Western Provinces Diary completed (not its reward claimed). Leaving is never stopped.
 *
 * The door is a pass-through gate of plugins/objects/Doors.plugin.js; this asks it to open. No recording or Wiki page
 * has a line for a player without the diary, so the refusal is ours, worded like the Falador shortcut's
 * ("You need to complete the hard tier of the Falador achievement diary to use this shortcut").
 */
const REFUSAL = "You need to complete the hard tier of the Western Provinces achievement diary to use this door.";
/** The door stands on the west edge of its tile: anything further west is the room. */
const DOOR_X = 2777;

let api;

function mayEnter(player) {
  const request = { player, diary: "western", tier: "hard", complete: false };
  api.emitCustomEvent("diary:is-complete", request);
  return request.complete === true;
}

function openDoor({ player, object, objectId }) {
  if (objectId !== api.core.CacheDefinitions.getLocId("mm_door_unopenable")) return false;
  const inside = player.getLocation().getX() < DOOR_X;
  if (inside || mayEnter(player)) api.emitCustomEvent("door:open", { player, object, handled: false });
  else player.sendMessage(REFUSAL);
  return true;
}

module.exports = {
  name: "TempleOfMarimbo",
  description: "The Temple of Marimbo Dungeon's locked room: its bamboo door lets players who have completed the hard Western Provinces Diary in, and everyone out.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    api.onObjectInteraction("Bamboo Door", { Open: openDoor });
  },
};
