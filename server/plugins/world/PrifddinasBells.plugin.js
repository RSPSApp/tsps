/**
 * The Tower of Voices' bells in Prifddinas (Ring), which nothing answered
 * (https://oldschool.runescape.wiki/w/Bell_(Prifddinas)). Each distinct one a player has rung is
 * remembered: "prifddinas-bell:rung" { player, total }. Live says nothing on Ring (rsprox 1105).
 * ponytail: each bell's area sound and the league_priff_bells_rang varbit are not sent.
 */
const BELL = 36553;
const ATTRIBUTE = "prifddinas-bells:rung";

let api;

function ring({ player, objectId, object }) {
  if (objectId !== BELL) return false;
  const at = object.getLocation();
  const seen = new Set(player.getAttribute(ATTRIBUTE) ?? []);
  seen.add(`${at.getX()},${at.getY()},${at.getZ()}`);
  player.setAttribute(ATTRIBUTE, [...seen]);
  api.emitCustomEvent("prifddinas-bell:rung", { player, total: seen.size });
  return true;
}

module.exports = {
  name: "PrifddinasBells",
  description: "Rings the Prifddinas bells, remembering each distinct one.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    api.persistAttribute(ATTRIBUTE, []);
    api.onObjectInteraction("Bell", { Ring: ring });
  },
};
