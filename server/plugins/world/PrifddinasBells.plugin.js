/**
 * The Tower of Voices' bells in Prifddinas (Ring)
 * (https://oldschool.runescape.wiki/w/Bell_(Prifddinas)). Each distinct one a player has rung is
 * remembered: "prifddinas-bell:rung" { player, total }. Live says nothing on Ring (rsprox 1105).
 *
 * The wiki's map pins and its C-major scale name the eight notes. The sound ids are the wiki's
 * sote_bell_* list. The model is under two tiles, so a pin within one tile of the loc is that bell,
 * and the ringer hears its note. How far that note carries to the other bells is not published.
 * league_priff_bells_rang is varbit 15651 (bits 8-16 of varp 4050). Nothing says what those bits
 * mean, so it is not sent.
 */
const BELL = 36553;
const ATTRIBUTE = "prifddinas-bells:rung";
/** Wiki map pins, clockwise from Meilyr, and the wiki sound ids for C D E F G A B C. */
const NOTES = [
  { x: 3280, y: 6128, sound: 4176 },
  { x: 3309, y: 6099, sound: 4143 },
  { x: 3309, y: 6065, sound: 4192 },
  { x: 3280, y: 6037, sound: 4189 },
  { x: 3246, y: 6037, sound: 4191 },
  { x: 3218, y: 6065, sound: 4164 },
  { x: 3218, y: 6099, sound: 4151 },
  { x: 3246, y: 6128, sound: 4152 },
];

let api;

function noteFor(at) {
  let best = null;
  let bestDistance = 2;
  for (const note of NOTES) {
    const distance = Math.max(Math.abs(at.getX() - note.x), Math.abs(at.getY() - note.y));
    if (distance < bestDistance) {
      best = note;
      bestDistance = distance;
    }
  }
  return best;
}

function ring({ player, objectId, object }) {
  if (objectId !== BELL) return false;
  const at = object.getLocation();
  const seen = new Set(player.getAttribute(ATTRIBUTE) ?? []);
  seen.add(`${at.getX()},${at.getY()},${at.getZ()}`);
  player.setAttribute(ATTRIBUTE, [...seen]);
  const note = noteFor(at);
  if (note) player.getPacketSender().sendSoundEffect(note.sound, 1, 0, 0);
  api.emitCustomEvent("prifddinas-bell:rung", { player, total: seen.size });
  return true;
}

module.exports = {
  name: "PrifddinasBells",
  description: "Rings the Prifddinas bells, remembering each distinct one.",
  members: true,
  _test: { noteFor, NOTES },
  register(pluginApi) {
    api = pluginApi;
    api.persistAttribute(ATTRIBUTE, []);
    api.onObjectInteraction("Bell", { Ring: ring });
  },
};
