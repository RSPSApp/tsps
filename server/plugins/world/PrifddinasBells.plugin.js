/**
 * The Tower of Voices' bells in Prifddinas (https://oldschool.runescape.wiki/w/Bell_(Prifddinas)).
 *
 * Ring plays the bell's note at the bell itself and at the seven others, so a player beside any of
 * them hears it. The bell's loc is swapped for its mechanism and back on the same tick, and no
 * message is sent (rsprox_transcripts/237/01105.txt ticks 1262-1540, all eight bells). That
 * recording is from a league world; the Wiki gives the same notes and reach. The varbit it also
 * sets, league_priff_bells_rang, is the league task's and is not sent.
 *
 * Each distinct bell a player has rung is remembered: "prifddinas-bell:rung" { player, total }.
 */
const BELL = 36553;
const BELL_MECHANISM = 36554;
const ATTRIBUTE = "prifddinas-bells:rung";
const SOUND_RADIUS = 10;
/** Who is sent the loc swap: roughly the three zones round a player that live sends. */
const SWAP_RADIUS = 24;
/** Clockwise from Meilyr: C D E F G A B C. */
const BELLS = [
  { x: 3280, y: 6128, sound: 4176 }, // Meilyr
  { x: 3309, y: 6099, sound: 4143 }, // Crwys
  { x: 3309, y: 6065, sound: 4192 }, // Cadarn
  { x: 3280, y: 6037, sound: 4189 }, // Trahaearn
  { x: 3246, y: 6037, sound: 4191 }, // Iorwerth
  { x: 3218, y: 6065, sound: 4164 }, // Ithell
  { x: 3218, y: 6099, sound: 4151 }, // Amlodd
  { x: 3246, y: 6128, sound: 4152 }, // Hefin
];

let api;

function play(player, object, at) {
  const rung = BELLS.find((bell) => bell.x === at.getX() && bell.y === at.getY());
  if (!rung) return;
  const { GameObject, Sounds, World } = api.core;
  const mechanism = new GameObject(BELL_MECHANISM, at.clone(), object.getType(), object.getFace(), null);
  for (const viewer of World.getPlayers()) {
    if (viewer.getPrivateArea() !== player.getPrivateArea()) continue;
    if (viewer.getLocation().getZ() !== at.getZ() || viewer.getLocation().getDistance(at) > SWAP_RADIUS) continue;
    viewer.getPacketSender().sendObject(mechanism);
    viewer.getPacketSender().sendObject(object);
  }
  for (const bell of [rung, ...BELLS.filter((other) => other !== rung)]) {
    Sounds.playAreaSound({ soundId: rung.sound, x: bell.x, y: bell.y, level: at.getZ(), radius: SOUND_RADIUS, source: player });
  }
}

function ring({ player, objectId, object }) {
  if (objectId !== BELL) return false;
  const at = object.getLocation();
  const seen = new Set(player.getAttribute(ATTRIBUTE) ?? []);
  seen.add(`${at.getX()},${at.getY()},${at.getZ()}`);
  player.setAttribute(ATTRIBUTE, [...seen]);
  play(player, object, at);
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
