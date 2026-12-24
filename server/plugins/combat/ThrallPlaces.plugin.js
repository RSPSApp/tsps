/**
 * Where thralls can't be resurrected (https://oldschool.runescape.wiki/w/Thrall#Restrictions), from
 * data/thrall-places.json. The spell asks `magic:can-resurrect-thrall` before the cast, so a refusal uses nothing up.
 * Content with a rule of its own answers the same event (the Prifddinas rabbit's cave).
 *
 * A thrall that is already up doesn't follow its owner (docs/arceuus-thralls.md), so it stays outside. Ours: while its
 * owner is in one of these places its attacks do nothing, so one raised before a fight starts can't take part in it.
 */
const PLACES = require("./data/thrall-places.json");

let core = null;
/** Place -> its outline as a boundary. */
let outlines = new Map();

function inBox(location, [minX, minY, maxX, maxY]) {
  const x = location.getX(), y = location.getY();
  return x >= minX && x <= maxX && y >= minY && y <= maxY;
}

/**
 * One of the place's bosses is near the player, in the same instance (or the same open world), and not another player's
 * own. All three conditions are ours: the Wiki only says "during the fight against".
 */
function inFight(player, ids) {
  return core.World.getNpcsNear(player.getLocation(), PLACES.fightRadius, player.getPrivateArea())
    .some((npc) => ids.includes(npc.getId()) && (!npc.isOwnerOnly?.() || npc.getOwner?.() === player));
}

function covers(place, player) {
  const location = player.getLocation();
  if (place.boxes?.some((box) => inBox(location, box)) && (place.plane === undefined || place.plane === location.getZ())) return true;
  if (outlines.get(place)?.inside(location)) return true;
  if (place.areas?.includes(player.getArea()?.getName?.())) return true;
  if (place.areaPlugins?.includes(player.getPrivateArea()?.pluginName)) return true;
  if (place.boat && core.BoatManager.getBoatAboard(player)) return true;
  return Boolean(place.npcs) && inFight(player, place.npcs);
}

/** The place `player` stands in where no thrall can be resurrected, or null. */
function placeOf(player) {
  return PLACES.places.find((place) => covers(place, player)) ?? null;
}

function refuseThrall(request) {
  if (!request.refusal && placeOf(request.player)) request.refusal = PLACES.refusal;
}

function stopAttack(attack) {
  if (!attack.cancelled && placeOf(attack.player)) attack.cancelled = true;
}

module.exports = {
  name: "ThrallPlaces",
  description: "The places where thralls can't be resurrected.",
  members: true,
  register(api) {
    core = api.core;
    outlines = new Map(PLACES.places.filter((place) => place.outline).map((place) => [place, new core.PolygonalBoundary(place.outline)]));
    api.onCustomEvent("magic:can-resurrect-thrall", refuseThrall);
    api.onCustomEvent("magic:thrall-attack", stopAttack);
  },
};
