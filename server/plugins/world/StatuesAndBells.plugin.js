/**
 * Varlamore's statues of Ates (Activate) and the Tower of Voices' bells in Prifddinas (Ring), which
 * nothing answered (https://oldschool.runescape.wiki/w/Statue_(Ates), /Bell_(Prifddinas)). Each
 * distinct one a player has used is remembered:
 * - "ates-statue:activated" { player, statue (loc id), total }
 * - "prifddinas-bell:rung" { player, total }
 * ponytail: the statue keeps its dormant model, the bells are silent and the Aldarin icon is not
 * asked for; the chat lines are ours.
 */
const STATUES = [54545, 54548, 54551, 54554, 56919, 56922];
const BELL = 36553;
const STATUES_ATTRIBUTE = "ates-statues:activated";
const BELLS_ATTRIBUTE = "prifddinas-bells:rung";

let api;

/** Adds `key` to the player's set under `attribute`; the size after. */
function remember(player, attribute, key) {
  const seen = new Set(player.getAttribute(attribute) ?? []);
  seen.add(key);
  player.setAttribute(attribute, [...seen]);
  return seen.size;
}

function use(event) {
  const { player, objectId, object } = event;
  const option = String(event.option ?? "").toLowerCase();
  if (option === "activate" && STATUES.includes(objectId)) {
    player.sendMessage("You activate the statue.");
    const total = remember(player, STATUES_ATTRIBUTE, objectId);
    api.emitCustomEvent("ates-statue:activated", { player, statue: objectId, total });
  } else if (option === "ring" && objectId === BELL) {
    player.sendMessage("You ring the bell.");
    const at = object.getLocation();
    const total = remember(player, BELLS_ATTRIBUTE, `${at.getX()},${at.getY()},${at.getZ()}`);
    api.emitCustomEvent("prifddinas-bell:rung", { player, total });
  } else {
    return;
  }
  event.handled = true;
}

module.exports = {
  name: "StatuesAndBells",
  description: "Activates Varlamore's statues of Ates and rings the Prifddinas bells.",
  register(pluginApi) {
    api = pluginApi;
    api.persistAttribute(STATUES_ATTRIBUTE, []);
    api.persistAttribute(BELLS_ATTRIBUTE, []);
    api.onObjectInteraction(use);
  },
};
