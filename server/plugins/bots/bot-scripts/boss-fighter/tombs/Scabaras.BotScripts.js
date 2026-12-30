"use strict";

// The Path of Scabaras: half of the team takes the northern way and half the southern, each past two chambers whose puzzles open the other
// way's gates, to the two boards of tiles at the end. One of each half does the puzzle of a chamber, the rest keep the scarabs off outside it.

const { act, gap, inside, keepUp, key } = require("../raid/Stage.BotScripts");
const { plain } = require("../raid/Party.BotScripts");

const CLICK_TICKS = 4;
const LINES = 40;
/** To stand on a plate that is not asked for. */
const WRONG_COST = 100;
/** A click on an obelisk that came to nothing by then is made again. */
const STRIKE_TICKS = 10;
/** After the last plate, how long until it counts as done wrong. */
const PATIENCE_TICKS = 5;
const STEPS = Object.freeze([-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => [dx, dy])).filter(([dx, dy]) => dx || dy));

const tileOf = ({ base }, [dx, dy]) => ({ x: base.x + dx, y: base.y + dy });
const boxOf = ({ base }, { chamber: { minDx, maxDx, minDy, maxDy } }) => ({ minX: base.x + minDx, maxX: base.x + maxDx, minY: base.y + minDy, maxY: base.y + maxDy });

/** Clicks the object on a tile by its first option, or the one asked for. */
function click({ write, locs, known, tick }, { x, y }, ids) {
  const id = key(x, y);
  if (known.click?.id === id && tick - known.click.tick < CLICK_TICKS) return;
  const loc = locs.find((one) => one.x === x && one.y === y && ids.includes(one.id));
  if (!loc) return;
  known.click = { id, tick };
  write.interactLoc(x, y, loc.id, loc.options[0]);
}

/** The fewest steps from the player to where `done(at)`, `{ x, y, sum }`, over the tiles of `floor`; `enter(x, y, sum)`: the sum there, null when it may not be. The first step, or null. */
function firstStep({ me, queries, read }, floor, enter, done, sum = 0) {
  const start = { x: me.x, y: me.y, sum, first: null };
  const seen = new Set([`${start.x},${start.y},${sum}`]);
  for (let line = [start]; line.length; ) {
    const next = [];
    for (const at of line) for (const [dx, dy] of STEPS) {
      const [x, y] = [at.x + dx, at.y + dy];
      if (!inside(floor, { x, y }) || queries.tileBlocked(read.self(), { x, y, z: me.z })) continue;
      if (dx && dy && (queries.tileBlocked(read.self(), { x, y: at.y, z: me.z }) || queries.tileBlocked(read.self(), { x: at.x, y, z: me.z }))) continue;
      const total = enter(x, y, at.sum);
      if (total === null || seen.has(`${x},${y},${total}`)) continue;
      seen.add(`${x},${y},${total}`);
      const reached = { x, y, sum: total, first: at.first ?? { x, y } };
      if (done(reached)) return reached.first;
      next.push(reached);
    }
    line = next;
  }
  return null;
}

/** Plates in a ring, each turning itself and those beside it: which are to be stepped on once more, by whether each is lit. */
function presses(lit) {
  const count = lit.length;
  for (let mask = 0; mask < 1 << count; mask++) {
    const on = (i) => (mask >> ((i + count) % count)) & 1;
    if (lit.every((one, i) => (Number(one) + on(i - 1) + on(i) + on(i + 1)) % 2 === 1)) return [...lit.keys()].filter(on);
  }
  return [];
}

/** The rocks still to land. */
const rocksOf = ({ room: { rocks }, graphics, tick }) => graphics.filter((one) => one.id === rocks.graphic && tick <= one.tick + rocks.lands + 1);

/** Off a tile rocks are about to fall on. */
function dodge(stage, floor) {
  const { me, write } = stage;
  const falls = rocksOf(stage);
  const on = ({ x, y }) => falls.some((one) => one.x === x && one.y === y);
  if (!on(me)) return false;
  const out = firstStep(stage, floor, () => 0, (at) => !on(at));
  if (out) write.walk(out.x, out.y);
  return true;
}

const PUZZLES = Object.freeze({
  lights(stage, chamber, floor) {
    const { room: { lights }, locs, me, write } = stage;
    const plates = lights.offsets.map((offset) => tileOf(chamber, offset));
    const wanted = presses(plates.map(({ x, y }) => locs.some((one) => one.id === lights.lit && one.x === x && one.y === y))).map((i) => plates[i]);
    const plate = (x, y) => plates.some((one) => one.x === x && one.y === y);
    const goal = (x, y) => wanted.some((one) => one.x === x && one.y === y);
    const step = firstStep(stage, floor, (x, y) => (plate(x, y) && !goal(x, y) ? null : 0), ({ x, y }) => goal(x, y) && (x !== me.x || y !== me.y));
    if (step) write.walk(step.x, step.y);
  },

  sum(stage, chamber, floor) {
    const { room: { sums }, read, me, write, known, graphics, tick } = stage;
    const memory = known.sum ??= { total: 0, at: null, since: tick };
    const values = new Map(sums.offsets.flatMap((tiles, i) => tiles.map((offset) => { const { x, y } = tileOf(chamber, offset); return [key(x, y), i + 1]; })));
    const goal = read.getChat({ types: ["game", "typed"], limit: LINES }).map((line) => (line.tick >= known.since ? /number .*?(\d+)<\/col>/.exec(line.text) : null)).findLast(Boolean)?.[1];
    if (goal === undefined) {
      click(stage, tileOf(chamber, sums.tablet.offset), [sums.tablet.loc]);
      return;
    }
    // Somebody else's steps count too: with the sum not what it was thought to be, too much of it begins it again.
    const fell = graphics.some((one) => one.id === sums.fails && one.tick >= memory.since && one.x === me.x && one.y === me.y);
    if (fell) Object.assign(memory, { total: 0, at: null, since: tick, reached: undefined });
    if (memory.total === Number(goal)) memory.reached ??= tick;
    if (tick - memory.reached > PATIENCE_TICKS) {
      const on = firstStep(stage, floor, () => 0, ({ x, y }) => values.has(key(x, y)));
      if (on) write.walk(on.x, on.y);
      return;
    }
    const add = (x, y, total) => { const next = total + (values.get(key(x, y)) ?? 0); return next > Number(goal) ? null : next; };
    if (memory.at && (memory.at.x !== me.x || memory.at.y !== me.y)) memory.total = add(me.x, me.y, memory.total) ?? 0;
    memory.at = { x: me.x, y: me.y };
    const step = firstStep(stage, floor, add, ({ sum }) => sum === Number(goal), memory.total);
    if (step) write.walk(step.x, step.y);
  },

  memory(stage, chamber, floor) {
    const { room: { memory: { offsets, shown, button } }, locs, me, known, tick } = stage;
    const plates = offsets.map((offset) => tileOf(chamber, offset));
    const seen = known.order ??= { tiles: [], step: 0, last: null };
    if (seen.tiles.length < button.shows) {
      for (const { id, x, y } of locs) if (id === shown && plates.some((one) => one.x === x && one.y === y) && !seen.tiles.some((one) => one.x === x && one.y === y)) seen.tiles.push({ x, y, tick });
      if (!seen.tiles.length) click(stage, tileOf(chamber, button.offset), [button.loc]);
      else if (tick - seen.tiles.at(-1).tick > PATIENCE_TICKS) known.order = undefined;
      if (seen.tiles.length < button.shows) return;
    }
    if (me.x === seen.tiles[seen.step]?.x && me.y === seen.tiles[seen.step].y) {
      seen.step += 1;
      seen.last = tick;
    }
    const next = seen.tiles[seen.step];
    if (!next) {
      if (tick - seen.last > PATIENCE_TICKS) known.order = undefined;
      return;
    }
    act(stage, {
      floor, far: (x, y) => gap({ x, y }, next),
      cost: (_, x, y) => (plates.some((one) => one.x === x && one.y === y) && (x !== next.x || y !== next.y) ? WRONG_COST : 0),
    });
  },

  obelisks(stage, chamber, floor) {
    const { room: { obelisks }, npcs, me, known, tick, write } = stage;
    const memory = known.obelisks ??= { order: [], wrong: new Set(), struck: null };
    const all = npcs.filter(({ id, x, y }) => [obelisks.dark, obelisks.lit].includes(id) && inside(floor, { x, y }));
    const lit = (index) => all.some((one) => one.index === index && one.id === obelisks.lit);
    const { struck } = memory;
    if (struck && lit(struck.index)) {
      if (!memory.order.includes(struck.index)) {
        memory.order.push(struck.index);
        memory.wrong.clear();
      }
      memory.struck = null;
    } else if (struck && rocksOf(stage).some((one) => one.tick > struck.tick)) {
      // Rocks come down on whoever strikes the wrong one, and all go dark again.
      memory.wrong.add(struck.index);
      memory.struck = null;
    } else if (struck && tick - struck.tick > STRIKE_TICKS) memory.struck = null;
    if (dodge(stage, floor) || rocksOf(stage).length || memory.struck) return;
    // The last of those that show it lit from the start is no part of it.
    const next = memory.order.find((index) => !lit(index)) ?? all.filter(({ index, id }) => id === obelisks.dark && !memory.wrong.has(index) && !memory.order.includes(index)).sort((a, b) => gap(a, me) - gap(b, me))[0]?.index;
    if (next === undefined) {
      memory.wrong.clear();
      return;
    }
    memory.struck = { index: next, tick };
    write.interactNpc(next, obelisks.option);
  },
});

/** Which puzzle a chamber holds, by what stands in it. */
function puzzleOf({ room, locs, npcs }, box) {
  const has = (ids) => locs.some((one) => ids.includes(one.id) && inside(box, one));
  if (has([room.lights.plate])) return "lights";
  if (has(room.sums.plates)) return "sum";
  if (has([room.memory.plate])) return "memory";
  return npcs.some((one) => [room.obelisks.dark, room.obelisks.lit].includes(one.id) && inside(box, one)) ? "obelisks" : null;
}

/** The two boards: turns a tile of a side none of whose tiles is up, one that pairs with what the other shows if that is known. */
function boards(stage) {
  const { room: { match }, locs, me, players, known } = stage;
  const faces = known.faces ??= new Map();
  const matched = known.matched ??= new Set();
  const up = [new Map(), new Map()];
  const sideAt = ({ y }) => (y > match.middle ? 1 : 0);
  const tiles = locs.filter(({ id }) => (id >= match.down && id < match.down + match.count) || (id >= match.up && id < match.up + match.count));
  for (const tile of tiles) {
    if (tile.id < match.up) continue;
    faces.set(key(tile.x, tile.y), tile.id - match.up);
    up[sideAt(tile)].set(tile.id - match.up, tile);
  }
  for (const face of up[0].keys()) if (up[1].has(face)) matched.add(face);
  const here = [me, ...players].filter(({ x }) => x > match.from).sort((a, b) => a.index - b.index);
  for (const side of [0, 1]) {
    const first = here.find((who) => sideAt(who) === side) ?? here[0];
    const shows = [...up[side].keys()].find((face) => !matched.has(face));
    if (first !== me || shows !== undefined) continue;
    const other = [...up[1 - side].keys()].find((face) => !matched.has(face));
    const own = tiles.filter((tile) => sideAt(tile) === side && !matched.has(faces.get(key(tile.x, tile.y)))).sort((a, b) => gap(a, me) - gap(b, me) || a.x - b.x || a.y - b.y);
    const faceOf = (tile) => faces.get(key(tile.x, tile.y));
    // Both sides turn one at the same moment: of the pairs known, both take the first.
    const across = new Set(tiles.filter((tile) => sideAt(tile) !== side).map(faceOf));
    const wanted = other ?? own.map(faceOf).filter((face) => face !== undefined && across.has(face)).sort((a, b) => a - b)[0];
    const pick = own.find((tile) => wanted !== undefined && faceOf(tile) === wanted) ?? own.find((tile) => faceOf(tile) === undefined) ?? own[0];
    if (pick) click(stage, pick, [pick.id]);
    return;
  }
}

function turn(stage) {
  const { room, me, read, npcs, locs, known, write, tick } = stage;
  const { chambers, raiders, slot, crossings, match } = room;
  keepUp(stage, { protect: "ranged", boost: false });
  const done = new Set(read.getChat({ types: ["game", "typed"], limit: LINES }).filter((line) => line.tick >= known.since).map((line) => /Puzzle (\d) has been completed/.exec(plain(line.text))?.[1]).filter(Boolean).map((one) => Number(one) - 1));
  known.done = new Set([...(known.done ?? []), ...done]);
  const mine = Math.max(0, raiders.indexOf(slot));
  // On their own, whoever is left takes them one after another, from one way to the other.
  const own = raiders.length === 1 ? chambers.map((_, i) => i) : chambers.map((_, i) => i).filter((i) => i % 2 === mine % 2);
  const next = own.find((i) => !known.done.has(i));
  const scarab = npcs.filter(({ id, hitpoints }) => id === room.scarab && hitpoints > 0).sort((a, b) => gap(a, me) - gap(b, me))[0];
  const cross = (y) => {
    const way = crossings.find(({ x }) => me.x <= x) ?? crossings.at(-1);
    if ((y > match.middle) === (me.y > match.middle)) return false;
    const loc = locs.find(({ id }) => id === way.loc);
    if (loc) click(stage, loc, [way.loc]);
    else write.walk(way.x, me.y);
    return true;
  };
  if (next === undefined) {
    if (me.x > match.from) boards(stage);
    else write.walk(match.from + 2, me.y);
    return;
  }
  const chamber = chambers[next];
  if (me.x > room.stairs.x && cross(chamber.base.y)) return;
  const box = boxOf(chamber, room);
  const floor = { ...box, minX: chamber.base.x - 1, maxX: box.maxX + 1 };
  const works = raiders.length === 1 || mine < 2;
  const stand = { x: chamber.base.x - 3, y: chamber.base.y + 3 };
  if (!works && dodge(stage, { ...floor, minX: chamber.base.x - 5 })) return;
  if (!works && scarab) {
    if (stage.fight.attackDue(stage.sdk, stage.visit, me, scarab, tick)) write.interactNpc(scarab.index, "Attack");
    return;
  }
  if (!works || !inside({ ...floor, minX: chamber.base.x - 3 }, me)) {
    if (gap(me, stand) > 1) write.walk(stand.x, stand.y);
    return;
  }
  if (known.at !== next) Object.assign(known, { at: next, sum: undefined, order: undefined, obelisks: undefined });
  const puzzle = puzzleOf(stage, box);
  if (puzzle) PUZZLES[puzzle](stage, chamber, { ...floor, minX: chamber.base.x - 3 });
}

module.exports = { presses, turn };
