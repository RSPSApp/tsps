"use strict";

// The Wardens. First their obelisk is struck down between the blades and the balls of energy; then the Warden that rose, with the style its
// form gives way to, and its core with melee whenever it is out, while the obelisk's beams, wheel and skulls go by; and last (`lastTurn`)
// the other one, on the half of the floor it does not slam, with its siphons broken by all and the floor falling away.

const { act, from, gap, inside, key, keepUp, landing, rank, shareOut } = require("../raid/Stage.BotScripts");
const { style: volley } = require("./Volleys.BotScripts");

const BLADE_COST = 20;
const STRIKE_COST = 25;
/** Of a ball of energy that is better shared, or better not. */
const BALL_COST = 4;
/** To stand where lightning may strike as the obelisk opens, or where a Warden can slam. */
const CLOSE_COST = 3;
/** Whatever is one tick off lands on whoever is late. */
const near = (on, at) => Math.abs(on - at) <= 1;

/** Outside it with the others, or ready: each of them says so once. */
function ready({ room, known, write, npcs }) {
  if (known.ready) return;
  const guide = npcs.find(({ id }) => id === room.ready.npc);
  if (!guide) return;
  known.ready = true;
  write.interactNpc(guide.index, room.ready.option);
}

/** What the blades and the balls of energy cost. */
function charges({ room, known, locs, projectiles, players, me, tick }) {
  const { blades, balls } = room;
  const floors = locs.filter(({ id }) => blades.ids.includes(id)).map(({ x, y }) => ({ minX: x, maxX: x + blades.size - 1, minY: y, maxY: y + blades.size - 1 }));
  if (!floors.length) known.blades = undefined;
  else known.blades ??= tick;
  const flying = projectiles.filter(({ id, tick: since }) => balls.styles[id] && tick <= since + balls.lands);
  const apart = flying.some(({ id }) => balls.styles[id] === "apart");
  const together = flying.some(({ id }) => balls.styles[id] === "together");
  const first = [me, ...players].sort((a, b) => a.index - b.index)[0];
  return (on, at) => {
    const runs = on >= known.blades + blades.first && on <= known.blades + blades.last;
    let sum = runs && floors.some((box) => inside(box, at)) ? BLADE_COST : 0;
    if (apart) sum += BALL_COST * players.filter((one) => gap(one, at) <= 1).length;
    if (together && first !== me && gap(first, at) > 1) sum += BALL_COST;
    return sum;
  };
}

/** What the obelisk's three attacks cost, and the stone the Warden throws. */
function obelisk({ room, graphics, projectiles, known }) {
  const { middle, beam, wheel, skulls } = room.obelisk;
  const opened = graphics.filter(({ id }) => id === beam.warns).map(landing);
  // The first of its lightning tells when; the rest of it follows for two ticks.
  for (const at of opened) if (known.beam === undefined || at > known.beam + beam.warnTicks) known.beam = at;
  const spokes = new Map();
  for (const one of graphics) if (one.id === wheel.graphic) spokes.set(key(one.x, one.y), Math.max(spokes.get(key(one.x, one.y)) ?? 0, one.tick + wheel.lands));
  const shadows = graphics.filter(({ id }) => id === skulls.shadow);
  const bombs = new Set(projectiles.filter(({ id, to }) => id === skulls.projectile && to).map(({ to }) => key(to.x, to.y)));
  return (on, { x, y }) => {
    const [dx, dy] = [Math.abs(x - middle.x), Math.abs(y - middle.y)];
    let sum = Math.max(dx, dy) <= room.obelisk.lightning ? CLOSE_COST : 0;
    for (const line of beam.lines) {
      const [along, across] = line.upright ? [dy, dx] : [dx, dy];
      const step = line.reach - (along - across);
      if (along > across && across <= step && near(on, known.beam + line.first + step)) sum += STRIKE_COST;
    }
    if (near(on, spokes.get(key(x, y)) ?? -Infinity)) sum += STRIKE_COST;
    for (const at of shadows) {
      const [ax, ay] = [Math.abs(at.x - x), Math.abs(at.y - y)];
      const reach = Math.max(ax, ay);
      if (reach > (bombs.has(key(at.x, at.y)) ? skulls.reach : 0)) continue;
      const spared = Math.min(ax, ay) === 0 && reach > 0 && reach < skulls.reach;
      if (!spared && near(on, at.tick + skulls.lands + (reach === skulls.reach ? 1 : 0))) sum += STRIKE_COST;
    }
    return sum;
  };
}

function turn(stage) {
  const { room, npcs, known, tick } = stage;
  // Their forms in the fight tell a script started in the middle of it that nobody is waited for.
  const fought = [room.obelisk.id, ...Object.keys(room.styles).map(Number), ...room.down, ...room.cores];
  if (known.began === undefined && !npcs.some(({ id }) => fought.includes(id))) {
    ready(stage);
    return;
  }
  const find = (ids) => npcs.find(({ id, hitpoints }) => ids.includes(id) && hitpoints > 0);
  const stone = npcs.find(({ id }) => id === room.obelisk.id);
  if (stone) {
    keepUp(stage, { protect: null, target: stone.id });
    const cost = charges(stage);
    act(stage, { target: stone, style: "melee", floor: room.floor, cost: (ahead, x, y) => cost(tick + ahead + 1, { x, y }) });
    return;
  }
  const core = find(room.cores);
  const body = npcs.find(({ id }) => room.styles[id] || room.down.includes(id));
  const style = core ? "melee" : room.styles[body?.id] ?? stage.known.style ?? "ranged";
  known.style = style;
  keepUp(stage, { protect: volley(stage), style, target: core?.id });
  const strikes = obelisk(stage);
  act(stage, {
    target: core ?? (body && room.styles[body.id] ? body : null), style, floor: room.floor,
    cost: (ahead, x, y) => strikes(tick + ahead + 1, { x, y }) + (!core && body && from({ x, y }, body) <= 1 ? CLOSE_COST : 0),
  });
}

/** The last of them, with the phantoms of those already beaten. */
function lastTurn(stage) {
  const { room, npcs, graphics, players, me, tick, known } = stage;
  const { falls, phantom } = room;
  const siphons = npcs.filter(({ id, hitpoints }) => id === room.siphon && hitpoints > 0);
  const body = npcs.find(({ id }) => room.forms.includes(id));
  const ghost = npcs.find(({ id, animation }) => id === phantom.npc && phantom.styles[animation]);
  if (ghost) known.volley = phantom.styles[ghost.animation];
  const target = siphons.length ? shareOut(me, players, siphons) ?? [...siphons].sort((a, b) => from(me, a) - from(me, b))[rank(stage) % siphons.length] : body;
  keepUp(stage, { protect: volley(stage), style: "melee", target: target?.id });
  const lands = new Map();
  for (const one of graphics) {
    const after = falls[one.id];
    if (after === undefined) continue;
    const at = after === null ? landing(one) : one.tick + after;
    if (at >= tick) lands.set(key(one.x, one.y), [...(lands.get(key(one.x, one.y)) ?? []), at]);
  }
  act(stage, {
    target, style: "melee", floor: room.floor,
    cost: (ahead, x, y) => (lands.get(key(x, y)) ?? []).filter((at) => near(tick + ahead + 1, at)).length * STRIKE_COST,
  });
}

module.exports = { lastTurn, turn };
