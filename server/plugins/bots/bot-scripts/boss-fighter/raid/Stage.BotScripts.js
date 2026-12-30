"use strict";

// What the rooms of a raid have in common: what the player sees of the room this tick (`stage`), and the move it makes
// there: a tile out of harm's way that its next blow reaches from, with the weapon that blow asks for.

const Gear = require("../../pvp-fighter/Gear.BotScripts");
const Cues = require("../Cues.BotScripts");
const { plan } = require("../SolHeredit.BotScripts");
const Supplies = require("../Supplies.BotScripts");

/** A raid's room is seen whole. */
const SIGHT = 32;
const GRAPHIC_TICKS = 40;
const CYCLES_PER_TICK = 30;
/** Ticks between two blows of what the team brings, and what one is worth in hitpoints. */
const SWING_TICKS = 5;
const SWING_WORTH = 25;
/** At so much of its hitpoints it takes a bite beside its brew. */
const DIRE_RATIO = 0.45;

const key = (x, y) => `${x},${y}`;
const gap = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
const inside = (box, { x, y }) => x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY;
/** Tiles from a tile to a body (0 on it). */
const from = (at, body) => Cues.distanceTo(at, body, body.size ?? 1).tiles;
/** The tick a graphic or a hit with this delay shows on. */
const landing = ({ tick, delay = 0 }) => tick + Math.floor(delay / CYCLES_PER_TICK);

/** What the player sees of the room it is in. */
function stage(ctx, room, known, { skill, fight, safeHitpoints }) {
  const { sdk, state } = ctx;
  const { read, write, queries } = sdk.client;
  const tick = read.tick();
  const me = read.getPlayer();
  const { style: own, distance: reach = 1 } = queries.attackReach(read.self());
  const hurt = me.hitpoints <= Math.min(me.maxHitpoints * 0.75, Math.max(safeHitpoints, me.maxHitpoints * skill.eatAtRatio));
  return {
    ctx, sdk, state, visit: state.visit, read, write, queries, room, known, skill, fight, tick, me, own, reach, hurt,
    npcs: read.getNearbyNpcs({ radius: SIGHT }), players: read.getNearbyPlayers({ radius: SIGHT }), locs: read.getNearbyLocs({ radius: SIGHT }),
    graphics: read.getGraphics({ sinceTick: tick - GRAPHIC_TICKS }), projectiles: read.getProjectiles({ sinceTick: tick - GRAPHIC_TICKS }),
  };
}

/** Prays, eats and drinks for a tick of the fight; `style` is what it fights with here and `target` (an NPC id) whom. `boost`: with the prayer that adds to its blows, too. `above`: one blow here takes this much, so it stays over that. */
function keepUp({ sdk, state, me, fight, skill, hurt, own, tick }, { protect, style = own, target = null, boost = true, above = 0 }) {
  const low = hurt || me.hitpoints <= Math.min(above, me.maxHitpoints * 0.75);
  fight.pray(sdk, state, { style: protect, fighting: boost }, own, skill);
  if (!Supplies.curePoison(sdk)) Supplies.sustain(sdk, style, low, low && me.hitpoints <= me.maxHitpoints * DIRE_RATIO);
  Supplies.keepRunning(sdk);
  Supplies.dropVial(sdk);
  if (skill.picksStyle && target && fight.clickDue(state.visit, "style", tick, fight.STYLE_TICKS)) Supplies.pickStyle(sdk, target);
}

/** Draws the weapon of a style that strikes fastest or, as a rule, hardest, and puts on what goes with it. True once it is in hand. */
function arm({ sdk, read, own }, style, fast) {
  const strength = ({ bonuses = [] }) => bonuses[style === "magic" ? 12 : style === "ranged" ? 11 : 10] ?? 0;
  const better = (a, b) => (fast ? a.attackSpeed - b.attackSpeed || strength(b) - strength(a) : b.attackSpeed - a.attackSpeed || strength(b) - strength(a));
  const held = read.getEquipment().map(({ id }) => sdk.data.db.item(id)).find((item) => item?.attackSpeed);
  const best = Gear.weaponsFor(sdk, style).sort(better)[0];
  if (best && (own !== style || !held || better(best, held) < 0)) Gear.equip(sdk, best.id);
  Gear.equipStyleGear(sdk, style);
  return own === style;
}

/**
 * Makes this tick's move: against `target` with `style`, on the tile of `floor` that costs least (`cost(ahead, x, y)`, judged as the tick after
 * that one begins). Without a target it only keeps out of the way; `far` draws it somewhere. `chase`: nothing to keep out of, so it just goes for its target.
 */
function act(stage, { target = null, style = stage.own, floor, cost = () => 0, blocked = () => false, hits, far, worth = SWING_WORTH, every = SWING_TICKS, fast = false, chase = false }) {
  const { sdk, read, write, queries, visit, fight, tick, me, own, reach } = stage;
  const armed = own !== null && arm(stage, style, fast);
  if (chase && target && armed) {
    if (fight.attackDue(sdk, visit, me, target, tick)) write.interactNpc(target.index, "Attack");
    return;
  }
  const prey = target ?? { x: me.x, y: me.y, size: 1 };
  const strikes = (x, y) => !!target && armed && Cues.inReach({ x, y }, prey, prey.size ?? 1, reach) && (!hits || hits(x, y));
  const step = plan({ arena: floor }, { ...prey, size: prey.size ?? 1 }, me, {
    waits: queries.attackDelay(read.self()), every, worth, cost,
    blocked: (x, y) => blocked(x, y) || queries.tileBlocked(read.self(), { x, y, z: me.z }),
    hits: strikes,
    far: far ?? ((x, y) => (target ? Math.max(0, from({ x, y }, prey) - reach) : 0)),
  });
  if (!step) return;
  if (!step.attack && (step.x !== me.x || step.y !== me.y)) write.walk(step.x, step.y, true);
  else if (strikes(me.x, me.y)) {
    if (fight.attackDue(sdk, visit, me, target, tick)) write.interactNpc(target.index, "Attack");
  } else if (me.targetIndex >= 0) write.walk(me.x, me.y, true);
}

/** The player's place among those of the team in view, in the order they all agree on. */
const rank = ({ me, players }) => players.filter(({ index }) => index < me.index).length;

/** How often the weapon in hand strikes and what one of its blows is worth beside the slow ones, for `act`. */
function pace({ sdk, read }) {
  const every = read.getEquipment().map(({ id }) => sdk.data.db.item(id)?.attackSpeed).find(Boolean) ?? SWING_TICKS;
  return { every, worth: (SWING_WORTH * every) / SWING_TICKS };
}

/** Each of a team its own side of a body: how far a tile is from there, on the floor there is. */
function side({ me, players, floor }, body, reach) {
  const all = players.length + 1;
  const turn = (2 * Math.PI * rank({ me, players })) / all;
  const half = ((body.size ?? 1) - 1) / 2;
  const clamp = (value, low, high) => Math.min(high, Math.max(low, Math.round(value)));
  const spot = { x: clamp(body.x + half + Math.cos(turn) * (half + reach), floor.minX, floor.maxX), y: clamp(body.y + half + Math.sin(turn) * (half + reach), floor.minY, floor.maxY) };
  return (x, y) => gap(spot, { x, y });
}

/** Who goes to which: the nearest pair first, each of them once. */
function shareOut(me, players, spots) {
  const left = [...spots];
  const free = [me, ...players];
  while (left.length && free.length) {
    let best = null;
    for (const who of free) for (const spot of left) {
      const tiles = gap(who, spot);
      if (!best || tiles < best.tiles || (tiles === best.tiles && who.index < best.who.index)) best = { who, spot, tiles };
    }
    if (best.who === me) return best.spot;
    free.splice(free.indexOf(best.who), 1);
    left.splice(left.indexOf(best.spot), 1);
  }
  return null;
}

module.exports = { pace, side, shareOut, stage, keepUp, act, rank, key, gap, inside, from, landing, CYCLES_PER_TICK, SWING_WORTH };
