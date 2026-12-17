"use strict";

// The one trigger plans use to fill a place with bots (sdk.plan): "while a real player stands in this area, log bots in
// until it holds the row's count; when no real player is left, the bots that are not in a game leave". A plan names it
// and gives its arguments in its own JSON, so a new minigame plan needs no code:
//
//   "trigger": { "id": "fill-areas", "ask": true, "question": "Fill Soul Wars with bots?", "args": {
//     "areas": [ { "box": [2190, 2838, 2199, 2846], "plane": 0, "minimum": { "config": "SoulWars:minPlayers", "game": 20, "floor": 2 } } ]
//   } }
//
// An area: `box` [x0, y0, x1, y1] (and `plane`, any plane when left out) is the place that is filled; `match` ({ param: value })
// picks the plan's rows it fills (all rows when left out; a row of count 0 is left alone); `at` is where its bots log in
// (the row's own place when left out); `perTick` (1-20, default 1) how many log in a tick; `playing` a list of { box, plane? }
// where a bot is in a game (it is not counted as coming and never leaves, and a real player there keeps the area in use); a
// `countPlaying: true` counts the bots in those places as part of the crowd (and lets them leave when nobody is left): Bounty Hunter's crater; a bot that is in an instance is never in the way; `minimum` { config, game, floor } caps the
// target at the game's own minimum players (a world config value, `game` when it is not set, never below `floor`). With
// several rows an area fills the one least full first (count against bots in it).
// `scope`: "area" (default) fills an area while a real player is in that area; "plan" fills every area while a real
// player is in any of them (Castle Wars: one question for both teams). Triggers are about when, never about how a bot plays:
// a script picks its own role or style when it starts.

const Triggers = require("./Triggers.PlayerSdk");

const MAX_AREAS = 16;
const MAX_PER_TICK = 20;

function fail(message) {
  throw new Error(message);
}

function checkBox(box, where) {
  if (!Array.isArray(box) || box.length !== 4 || !box.every(Number.isInteger) || box[0] > box[2] || box[1] > box[3]) fail(`${where}: box is [x0, y0, x1, y1]`);
}

function checkPlane(plane, where) {
  if (plane !== undefined && plane !== null && !(Number.isInteger(plane) && plane >= 0 && plane <= 3)) fail(`${where}: plane is 0-3`);
}

/** Throws unless `args` are fill-areas arguments. */
function check(args) {
  const areas = args?.areas;
  if (!Array.isArray(areas) || !areas.length || areas.length > MAX_AREAS) fail(`fill-areas needs 1-${MAX_AREAS} areas`);
  if (args.scope !== undefined && args.scope !== "area" && args.scope !== "plan") fail("fill-areas scope is area or plan");
  areas.forEach((area, index) => {
    const where = `fill-areas area ${index + 1}`;
    checkBox(area?.box, where);
    checkPlane(area.plane, where);
    if (area.match !== undefined && (!area.match || typeof area.match !== "object" || Array.isArray(area.match))) fail(`${where}: match is an object of row params`);
    if (area.at !== undefined && !(area.at && Number.isInteger(area.at.x) && Number.isInteger(area.at.y))) fail(`${where}: at is { x, y, z }`);
    if (area.perTick !== undefined && !(Number.isInteger(area.perTick) && area.perTick >= 1 && area.perTick <= MAX_PER_TICK)) fail(`${where}: perTick is 1-${MAX_PER_TICK}`);
    for (const place of area.playing ?? []) {
      checkBox(place?.box, `${where} playing`);
      checkPlane(place.plane, `${where} playing`);
    }
    const minimum = area.minimum;
    if (minimum !== undefined && !(minimum && typeof minimum.config === "string" && Number.isInteger(minimum.game) && Number.isInteger(minimum.floor ?? 0))) fail(`${where}: minimum is { config, game, floor }`);
  });
}

const matches = (row, match) => !match || Object.entries(match).every(([name, value]) => row.params?.[name] === value);

function run(t) {
  const args = t.args;
  if (!args.areas) return; // named without its areas: nothing to fill
  const areas = args.areas.map((area) => ({ ...area, rows: t.rows.filter((row) => row.count > 0 && matches(row, area.match)), every: t.rows.filter((row) => matches(row, area.match)) }));
  const bots = t.bots();
  const waitingBoxes = areas.map((area) => ({ box: area.box, plane: area.plane }));
  const inPlace = (at, place) => t.inBox(at, place.box, place.plane ?? undefined);
  const inWaiting = (at) => waitingBoxes.some((place) => inPlace(at, place));
  /** A bot that is in a game (an instance, or a place that is not a waiting area) is not idle. */
  const idleOf = (area) => {
    const own = new Set(area.every.map((row) => row.index));
    return bots.filter((bot) => own.has(bot.row) && !bot.instanced && (area.countPlaying || !(bot.at && !inWaiting(bot.at) && (area.playing ?? []).some((place) => inPlace(bot.at, place)))));
  };
  const realIn = (area) => [{ box: area.box, plane: area.plane }, ...(area.playing ?? [])].some((place) => t.realPlayersIn(place.box, place.plane ?? undefined).length > 0);
  const anyUse = areas.some(realIn);
  const planScope = args.scope === "plan";
  const allWaiting = planScope ? areas.flatMap((area) => t.playersIn(area.box, area.plane ?? undefined)) : [];
  if (planScope && anyUse && !t.wants(allWaiting)) return;
  for (const area of areas) {
    const idle = idleOf(area);
    if (!(planScope ? anyUse : realIn(area))) {
      for (const bot of idle) t.remove(bot.name);
      continue;
    }
    const waiting = t.playersIn(area.box, area.plane ?? undefined);
    if (!planScope && !t.wants(waiting)) continue;
    if (!area.rows.length) continue;
    let target = area.rows.reduce((sum, row) => sum + row.count, 0);
    if (area.minimum) {
      const configured = Number(t.config(area.minimum.config, area.minimum.game)) || area.minimum.game;
      target = Math.min(target, Math.max(area.minimum.floor ?? 0, Math.min(area.minimum.game, configured)));
    }
    const coming = idle.filter((bot) => !(bot.at && t.inBox(bot.at, area.box, area.plane ?? undefined))).length;
    const missing = Math.min(area.perTick ?? 1, target - waiting.length - coming);
    const filled = new Map(area.rows.map((row) => [row, idle.filter((bot) => bot.row === row.index).length]));
    for (let added = 0; added < missing; added++) {
      const row = area.rows.reduce((best, next) => (filled.get(next) / next.count < filled.get(best) / best.count ? next : best));
      if (!t.deploy({ row: row.index, at: area.at ?? null })) break;
      filled.set(row, filled.get(row) + 1);
    }
  }
}

const fillAreas = Triggers.defineTrigger({
  id: "fill-areas",
  name: "A player waits in an area",
  description: "While a real player stands in an area (or in any area, with scope plan), bots log in until it holds the rows' count (the game's own minimum at most, when the area names one); with no real player there, its bots that are not in a game leave. The areas are the plan's own arguments.",
  question: "Fill the game with bots?",
  check,
  run,
});

Triggers.registerTrigger(fillAreas);

/**
 * A plan's own trigger, defined in its JSON: `{ id, name, description?, uses: "fill-areas", ask?, question?, args }`. Registered under its
 * id (castle-wars-waiting) so a plan, a script run or ::bots can name it; the machinery is this file's.
 */
function derive(spec) {
  check(spec.args);
  return Triggers.registerTrigger(Triggers.defineTrigger({
    id: spec.id, name: spec.name, description: spec.description ?? "", question: spec.question || fillAreas.question, check, args: spec.args, run,
  }));
}

module.exports = { fillAreas, check, run, derive };
