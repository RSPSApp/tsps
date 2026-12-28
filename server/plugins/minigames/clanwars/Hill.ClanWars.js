/**
 * King of the Hill. "King of the Hill points are earned when one team has more players within the highlighted King of
 * the Hill area" (Wiki, Clan Wars rev 15379109): "a square area", in the holders' colour (Wiki, the update of 21 January
 * 2026). The markers, their two strengths and their colours are the cache's (clanwars_hill_*, by clanwars_myteam). No
 * recording shows where the squares lie, how big they are or how fast they pay: one 7x7 square on each arena's middle
 * and a point a tick are TSPS choices.
 */
const C = require("./Common.ClanWars");
const Rules = require("./Rules.ClanWars");
const Layout = require("./Layout.ClanWars");

const RADIUS = Layout.HILL_RADIUS;
const POINTS_PER_TICK = 1;
const MARKER_TYPE = 10;
const NEUTRAL = "clanwars_hill_neutral";
const TEAMS = Object.freeze(["firstteam", "secondteam"]);

function applies(game) { return Rules.hillTarget(game.rules) > 0; }
/** Held: "majority" with more fighters inside, "domination" with nobody of the other team inside. */
function marker(counts) {
  if (counts[0] === counts[1]) return NEUTRAL;
  const side = counts[0] > counts[1] ? 0 : 1;
  return `clanwars_hill_${TEAMS[side]}_${counts[1 - side] === 0 ? "domination" : "majority"}`;
}
/** The square's outline, where a marker can lie: on open ground with no scenery of its shape. */
function outline(game) {
  const [x, y, level] = game.layout.middle, tiles = [];
  for (let dx = -RADIUS; dx <= RADIUS; dx++) for (let dy = -RADIUS; dy <= RADIUS; dy++) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) !== RADIUS) continue;
    const at = game.area.at([x + dx, y + dy, level]);
    if (game.area.contains(at) && !C.core.RegionManager.blocked(at, game.area)
      && !game.area.getTemplateObject(at, MARKER_TYPE)) tiles.push(at);
  }
  return tiles;
}
function show(game, name) {
  const hill = game.hill;
  if (hill.shown === name) return;
  hill.shown = name;
  const id = C.loc(name);
  hill.markers = hill.tiles.map((at, index) => {
    const next = new C.core.GameObject(id, at, MARKER_TYPE, 0, game.area), last = hill.markers[index];
    if (last) C.core.ObjectManager.replaceInPlace(last, next);
    else C.core.ObjectManager.register(next, true);
    return next;
  });
}
function prepare(game) {
  if (!applies(game)) return;
  game.hill = { shown: null, markers: [], tiles: outline(game) };
  show(game, NEUTRAL);
}
function inside(game, player) {
  const at = player.getLocation(), middle = game.area.at(game.layout.middle);
  return at.getZ() === middle.getZ() && Math.max(Math.abs(at.getX() - middle.getX()), Math.abs(at.getY() - middle.getY())) <= RADIUS;
}
function tick(game) {
  if (!applies(game)) return;
  const counts = [0, 0];
  for (const [player, side] of game.fighters) if (C.fighting(game, player) && inside(game, player)) counts[side]++;
  show(game, marker(counts));
  if (counts[0] === counts[1]) return;
  const side = counts[0] > counts[1] ? 0 : 1;
  game.points[side] += POINTS_PER_TICK;
  if (game.points[side] >= Rules.hillTarget(game.rules)) game.finish(side);
}

module.exports = { prepare, tick };
