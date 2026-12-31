"use strict";

// Sol Heredit, the Fortis Colosseum's last wave. All he does he winds up for, in patterns that go by where the player stands when the blow
// lands: the player reads the wind-up and plans the next ticks tile by tile, to be off every pattern, beam and pool of molten sand when it
// matters and beside him with a blow ready the rest of the time.

const Cues = require("./Cues.BotScripts");
const Supplies = require("./Supplies.BotScripts");

const SIGHT = 30;
/** How far ahead it plans, and how far it runs in a tick. */
const PLAN_TICKS = 8;
const STRIDE = 2;
/** What it reckons a blow of his, a beam and a tick on molten sand to cost, a step, and what a blow of its own is worth. */
const BLOW_COST = 60;
const BEAM_COST = 90;
const SAND_COST = 15;
const STEP_COST = 0.2;
const BLOW_WORTH = 12;
/** What a tick ends as far as that from him costs. */
const FAR_COST = 0.3;
const EVERY = 5;
const DIRECTIONS = { N: [0, 1], E: [1, 0], S: [0, -1], W: [-1, 0] };

const key = (x, y) => x * 16384 + y;
const outside = (value, from, size) => Math.max(from - value, 0, value - (from + size - 1));

/** The arena's four corner tiles (`corners`), which neither his spear nor his shield takes. */
const inCorner = ({ arena, corners }, x, y) => corners && (x === arena.minX || x === arena.maxX) && (y === arena.minY || y === arena.maxY);

/** Whether his spear, thrust from where he stands, takes a player on the tile: it goes the way the player is. */
function speared(sol, him, x, y, second) {
  if (inCorner(sol, x, y)) return false;
  const { size, line, spear, diagonal } = sol;
  const dx = outside(x, him.x, size) * Math.sign(x - him.x);
  const dy = outside(y, him.y, size) * Math.sign(y - him.y);
  if (!dx && !dy) return true;
  const which = second ? "second" : "first";
  if (dx && dy) {
    // From his corner outward: how far along each way.
    const [outX, outY] = [Math.abs(dx), Math.abs(dy)];
    return diagonal[which].some((offset) => {
      const step = offset >= 0 ? outX : outY;
      return step >= 1 && step <= diagonal.length && (offset >= 0 ? outY === step - offset : outX === step + offset);
    });
  }
  const { strip: [fromX, fromY, toX, toY], [which]: starts } = spear[dy ? (dy > 0 ? "N" : "S") : dx > 0 ? "E" : "W"];
  if (x >= him.x + fromX && x < him.x + toX && y >= him.y + fromY && y < him.y + toY) return true;
  const [alongX, alongY] = DIRECTIONS[dy ? (dy > 0 ? "N" : "S") : dx > 0 ? "E" : "W"];
  return starts.some(([startX, startY]) => {
    const step = alongX ? (x - him.x - startX) * alongX : (y - him.y - startY) * alongY;
    return step >= 0 && step < line && (alongX ? y === him.y + startY : x === him.x + startX);
  });
}

/** Whether his shield, slammed down where he stands, takes a player on the tile: everywhere but on one ring round him. */
function slammed(sol, him, x, y, second) {
  if (inCorner(sol, x, y)) return false;
  const middle = (sol.size - 1) / 2;
  const ring = Math.max(Math.abs(x - him.x - middle), Math.abs(y - him.y - middle));
  return ring <= sol.shield.reach && ring !== sol.shield.safe[second ? 1 : 0];
}

/** What it knows of the fight: which way he swings next of two alike, and what is under way. */
function watch(memory, sol, him, { tick, chat, graphics, pools }) {
  const kind = sol.animations[him.animation];
  if (kind && him.animationTick !== memory.seenAt) {
    memory.seenAt = him.animationTick;
    if (kind === "spear" || kind === "shield") {
      memory.second = memory.last === kind && !memory.second;
      memory.last = kind;
      memory.blow = { kind, second: memory.second, him: { x: him.x, y: him.y }, lands: him.animationTick + sol.aoe.landsAfter };
    } else Object.assign(memory, { last: null, second: false });
    if (sol.triple[kind]) memory.parries = sol.triple[kind].map((after) => him.animationTick + after);
  }
  const call = chat.find((line) => line.tick > (memory.calledAt ?? -Infinity) && sol.grapple.slots.some(({ says }) => line.text.includes(says)));
  if (call) {
    memory.calledAt = call.tick;
    memory.grapple = { slot: sol.grapple.slots.find(({ says }) => call.text.includes(says)).slot, lands: call.tick + sol.grapple.window };
  }
  memory.beams = graphics.filter(({ id }) => sol.laser.charges.includes(id)).map(({ x, y, tick: at }) => ({ x, y, from: at + sol.laser.enragedAfter, to: at + sol.laser.after }));
  memory.sand = [...pools.map(({ x, y }) => ({ x, y, from: 0 })), ...graphics.filter(({ id }) => id === sol.sand.beam).map(({ x, y, tick: at }) => ({ x, y, from: at + sol.sand.landsAfter }))];
  if (memory.blow && memory.blow.lands <= tick) memory.blow = null;
}

/** What it costs to be on each tile as each of the next ticks ends. */
function dangers(memory, sol, tick) {
  const sand = new Map(memory.sand.map(({ x, y, from }) => [key(x, y), from]).reverse());
  return (ahead, x, y) => {
    const at = tick + ahead;
    let cost = sand.has(key(x, y)) && at + 1 >= sand.get(key(x, y)) ? SAND_COST : 0;
    const { blow, beams } = memory;
    // It is judged as the next tick begins, before the player has moved.
    if (blow && blow.lands === at + 1 && (blow.kind === "spear" ? speared : slammed)(sol, blow.him, x, y, blow.second)) cost += BLOW_COST;
    for (const beam of beams) if (beam.x === x && beam.y === y && at + 1 >= beam.from && at + 1 <= beam.to) cost += BEAM_COST;
    return cost;
  };
}

/** Where one tick's run gets to from a tile, `{ x, y, steps }`: at most two steps, none of them through or past the corner of what is in the way. */
function strides(open, fromX, fromY) {
  const found = new Map([[key(fromX, fromY), { x: fromX, y: fromY, steps: 0 }]]);
  let edge = [found.values().next().value];
  for (let steps = 1; steps <= STRIDE; steps++) {
    const next = [];
    for (const at of edge) {
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const to = { x: at.x + dx, y: at.y + dy, steps };
          const id = key(to.x, to.y);
          if (found.has(id) || !open.has(id) || (dx && dy && !(open.has(key(at.x + dx, at.y)) && open.has(key(at.x, at.y + dy))))) continue;
          found.set(id, to);
          next.push(to);
        }
      }
    }
    edge = next;
  }
  return [...found.values()];
}

/**
 * The next tick's move against `prey`: `{ attack: true }`, or the tile to run to (its own to stay). `hits`: from where a blow reaches it (beside
 * it), `far`: how many tiles short of that a tile is, `every` and `worth`: the ticks between two blows and what one is worth.
 */
function plan({ arena }, prey, me, { waits, cost, blocked, every = EVERY, worth = BLOW_WORTH, late = 0, ...how }) {
  const { size } = prey;
  const beside = how.hits ?? ((x, y) => outside(x, prey.x, size) + outside(y, prey.y, size) === 1);
  const far = how.far ?? ((x, y) => Math.abs(outside(x, prey.x, size) + outside(y, prey.y, size) - 1));
  const tiles = [];
  // Where it stands is always open, on top of something or not.
  const stands = (x, y) => x === me.x && y === me.y;
  for (let x = arena.minX; x <= arena.maxX; x++) for (let y = arena.minY; y <= arena.maxY; y++) if (stands(x, y) || !blocked(x, y)) tiles.push([x, y]);
  if (!tiles.some(([x, y]) => stands(x, y))) tiles.push([me.x, me.y]);
  const open = new Set(tiles.map(([x, y]) => key(x, y)));
  const reached = new Map();
  const near = (x, y) => {
    const id = key(x, y);
    if (!reached.has(id)) reached.set(id, strides(open, x, y));
    return reached.get(id);
  };
  let row = new Map([[key(me.x, me.y) * 8 + Math.min(waits, 7), { x: me.x, y: me.y, waits, total: 0, first: null }]]);
  for (let ahead = 1; ahead <= PLAN_TICKS; ahead++) {
    const next = new Map();
    const costs = new Map(tiles.map(([x, y]) => [key(x, y), cost(ahead, x, y) + far(x, y) * FAR_COST]));
    const put = (state) => {
      const id = key(state.x, state.y) * 8 + Math.min(state.waits, 7);
      const known = next.get(id);
      if (!known || state.total < known.total) next.set(id, state);
    };
    for (const at of row.values()) {
      const left = Math.max(0, at.waits - 1);
      if (at.waits <= 0 && beside(at.x, at.y)) put({ x: at.x, y: at.y, waits: every - 1, total: at.total + (costs.get(key(at.x, at.y)) ?? 0) - worth, first: at.first ?? { attack: true } });
      for (const { x, y, steps } of near(at.x, at.y)) {
        put({ x, y, waits: left, total: at.total + costs.get(key(x, y)) + steps * STEP_COST, first: at.first ?? { x, y } });
      }
    }
    row = next;
  }
  let best = null;
  // A blow put off is one less in the end (`late`: what each tick of waiting left over costs).
  const over = (state) => state.total + state.waits * late;
  for (const state of row.values()) if (!best || over(state) < over(best)) best = state;
  return best.first;
}

/** One tick against him; `totem`: what heals him; `map`: the arena's; `others`: the style whoever else is there strikes with next tick. */
function turn(ctx, boss, skill, fight, me, tick, { him, totem, map, others, hurt, dire, drift }) {
  const { sdk, state } = ctx;
  const { read, write, queries } = sdk.client;
  const { visit } = state;
  const { sol, sand: pools } = boss.colosseum;
  const memory = (visit.sol ??= {});
  watch(memory, sol, him, {
    tick, chat: Cues.told(sdk, 10).filter((line) => tick - line.tick <= sol.grapple.window), graphics: read.getGraphics(),
    pools: read.getNearbyLocs({ radius: SIGHT }).filter(({ id }) => pools.includes(id)),
  });
  const own = "melee";
  Supplies.dressFor(sdk, own);
  // Of his own only a prayer clicked on the very tick a blow lands stops it, and none may be on the tick before.
  const parries = (at) => !!memory.parries?.includes(at);
  fight.pray(sdk, state, { style: parries(tick + 1) ? "melee" : parries(tick + 2) ? null : others, fighting: !skill.flicks || queries.attackDelay(read.self()) <= 1 }, own, skill);
  if (memory.grapple?.lands === tick + 1) {
    write.useEquipmentItem(sdk.data.server.slots[memory.grapple.slot]);
    memory.grapple = null;
  }
  Supplies.sustain(sdk, own, hurt, dire);
  if (fight.clickDue(visit, "style", tick, fight.STYLE_TICKS)) Supplies.pickStyle(sdk, him.id);
  if (fight.clickDue(visit, "vial", tick)) Supplies.dropVial(sdk);
  // What heals him goes first.
  const prey = totem ?? him;
  const danger = dangers(memory, sol, tick);
  const next = plan(sol, prey, me, { waits: queries.attackDelay(read.self()), cost: (ahead, x, y) => danger(ahead, x, y) + drift(x, y, ahead), blocked: map.blocked });
  if (next.attack) write.interactNpc(prey.index, "Attack");
  // A click on its own tile stops the chase after him that a blow leaves it on.
  else if (next.x !== me.x || next.y !== me.y || me.targetIndex >= 0) write.walk(next.x, next.y, true);
}

module.exports = { turn, speared, slammed, watch, plan };
