"use strict";

// One tick beside a boss that sleeps until it is fed (`boss.brew`: Duke Sucellus): what goes into the brew is picked, mined and
// ground, left to ferment in a vat and fed to it, round what comes up out of the floor in the meantime.

const Cues = require("./Cues.BotScripts");
const Supplies = require("./Supplies.BotScripts");
const Timed = require("./Timed.BotScripts");

const SIGHT = 32;
/** A job that shows no progress for so long is clicked again. */
const IDLE_TICKS = { take: 4, gather: 12, grind: 5, fill: 4, collect: 4, feed: 4 };

const exactly = (name) => new RegExp(`^${name}$`, "i");
const apart = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

/** How much one mushroom or lump of salt gives at a level. */
const yieldAt = (yields, level) => yields.findLast(([from]) => level >= from)?.[1] ?? yields[0][1];

/** The tiles beside something, its south-west tile and size given. */
function beside({ x, y }, [width, height]) {
  const tiles = [];
  for (let along = 0; along < width; along++) tiles.push([x + along, y - 1], [x + along, y + height]);
  for (let along = 0; along < height; along++) tiles.push([x - 1, y + along], [x + width, y + along]);
  return new Set(tiles.map(([tx, ty]) => `${tx},${ty}`));
}

/**
 * What to do now, the nearest first of what there is to fetch: `{ kind, loc?, goals, option? }`, or null with nothing to do but wait.
 * `count` tells how many of an item the bag holds, `levels` the player's skills, `fed` how many doses it has had.
 */
function decide(brew, { me, locs, timers, sleeper, count, levels, fed, walk }) {
  const at = (id) => locs.filter((loc) => loc.id === id);
  const job = (kind, loc, size, option) => ({ kind, loc, goals: beside(loc, size), option });
  const nearest = (jobs) => jobs.sort((a, b) => walk(a) - walk(b))[0] ?? null;
  const { vat } = brew;
  const left = brew.doses - fed;
  const doses = count(brew.potion);
  if (doses >= left) return { kind: "feed", npc: sleeper, goals: beside(sleeper, [sleeper.size, sleeper.size]), option: brew.feed };
  const ready = nearest(at(vat.ready).map((loc) => job("collect", loc, vat.size, vat.collect)));
  if (ready) return ready;
  const tool = nearest(brew.tools.filter(({ item, like }) => !count(item, like)).flatMap(({ object, size }) => at(object).map((loc) => job("take", loc, size, "Take"))));
  if (tool) return tool;
  const brewing = at(vat.object).filter((loc) => timers.some((npc) => npc.x === loc.x && npc.y === loc.y));
  const short = left - doses - brewing.length;
  if (short <= 0) return brewing.length ? { kind: "wait", goals: beside(brewing[0], vat.size) } : null;
  const needs = brew.parts.map((part) => {
    const raw = part.raw ? count(part.raw) : 0;
    const gives = yieldAt(part.yields, levels[part.skill] ?? 1);
    return { part, raw, lacks: brew.amount * short - count(part.item), enough: count(part.item) >= brew.amount, coming: raw * gives };
  });
  // What is picked is ground where it stands, once there is enough of it.
  const toGrind = needs.find(({ raw, lacks, coming }) => raw > 0 && lacks > 0 && coming >= lacks);
  if (toGrind) return { kind: "grind", item: toGrind.part.raw, tool: brew.tools[0].item, goals: null };
  const fetch = nearest(needs.filter(({ lacks, coming }) => lacks > coming).flatMap(({ part }) => at(part.object).map((loc) => job("gather", loc, part.size, part.option))));
  if (fetch) return fetch;
  if (!needs.every(({ enough }) => enough)) return null;
  return nearest(at(vat.object).filter((loc) => !brewing.includes(loc)).map((loc) => job("fill", loc, vat.size, vat.fill)));
}

/** Clicks the job unless it is already at it. */
function doJob(sdk, visit, act, { tick, progress }) {
  const { read, write } = sdk.client;
  const job = `${act.kind} ${act.loc ? `${act.loc.x},${act.loc.y}` : act.item ?? ""}`;
  if (visit.job !== job || visit.progress !== progress) visit.workedAt = tick;
  const due = visit.job !== job || visit.disturbed || tick - visit.workedAt >= IDLE_TICKS[act.kind];
  Object.assign(visit, { job, progress });
  if (!due) return;
  visit.workedAt = tick;
  visit.disturbed = false;
  if (act.kind === "grind") {
    const slotOf = (name) => read.getInventory().find((held) => exactly(name).test(held.name))?.slot;
    write.useItemOnItem(slotOf(act.tool), slotOf(act.item));
  } else if (act.npc) write.interactNpc(act.npc.index, act.option);
  else write.interactLoc(act.loc.x, act.loc.y, act.loc.id, act.option);
}

const sleeperOf = (sdk, { brew }) => brew && sdk.client.read.getNearbyNpcs({ radius: SIGHT }).find((npc) => npc.id === brew.asleep);

/** Plays one tick while it sleeps. `fight` is Fight.BotScripts, whose way of placing the lair and leaving it this shares. */
function turn(ctx, onMap, skill, fight, random = Math.random) {
  const { sdk, state, params, log } = ctx;
  const { read, write, queries } = sdk.client;
  const boss = fight.placed(sdk, onMap);
  const { brew } = boss;
  const { visit } = state;
  const tick = read.tick();
  const me = read.getPlayer();
  if (me.hitpoints <= 0) return;
  const npcs = read.getNearbyNpcs({ radius: SIGHT });
  const sleeper = npcs.find((npc) => npc.id === brew.asleep);
  // One that rises again is the same body: no longer the dead one.
  visit.deadIndex = null;
  visit.wounded = false;
  if (!visit.brewing) visit.brewing = { fed: 0, held: 0, walls: new Map() };
  const { brewing } = visit;
  const count = (name, like) => read.countInventoryItems(like ? new RegExp(`${like}$`, "i") : exactly(name));
  const doses = count(brew.potion);
  if (doses < brewing.held) brewing.fed += brewing.held - doses;
  brewing.held = doses;

  const lair = { ...boss, floor: brew.floor, marks: brew.marks, fallingGraphics: brew.fallingGraphics, walls: undefined, cover: undefined, animations: undefined };
  Cues.remember(visit.memory, lair, {
    tick, myIndex: me.index, projectiles: [], graphics: read.getGraphics(), me, markers: npcs.filter((npc) => brew.marks[npc.id]),
  }, skill, random);
  fight.pray(sdk, state, { style: null, fighting: false }, "melee", skill);
  if (me.hitpoints <= Math.min(me.maxHitpoints * 0.75, Math.max(boss.safeHitpoints, me.maxHitpoints * skill.eatAtRatio))) Supplies.eat(sdk);
  if (!visit.leaving) Supplies.keepRunning(sdk);

  const why = visit.leaving ?? fight.reasonToLeave({
    fighting: false, looting: false, hurt: me.hitpoints < me.maxHitpoints * skill.eatAtRatio, food: Supplies.foodCount(sdk), minFood: params.minFood,
    enoughKills: params.kills > 0 && state.kills >= params.kills,
  });
  if (why) {
    if (!visit.leaving) log(`Leaving: ${why}`);
    visit.leaving = why;
    fight.clickExit(sdk, boss, visit, me, tick);
    return;
  }
  const open = (x, y) => {
    const key = `${x},${y}`;
    if (!brewing.walls.has(key)) {
      const { minX, maxX, minY, maxY } = brew.floor;
      brewing.walls.set(key, x < minX || x > maxX || y < minY || y > maxY || queries.tileBlocked(read.self(), { x, y, z: me.z }));
    }
    return !brewing.walls.get(key);
  };
  const levels = Object.fromEntries(brew.parts.map(({ skill: name }) => [name, read.getSkill(name)?.level ?? 1]));
  const locs = read.getNearbyLocs({ radius: SIGHT });
  const act = decide(brew, {
    me, locs, sleeper, count, levels, fed: brewing.fed, timers: npcs.filter((npc) => npc.id === brew.vat.timer), walk: ({ loc }) => apart(me, loc),
  });
  const here = `${me.x},${me.y}`;
  const goals = act?.goals ?? new Set([here]);
  if (!goals.has(here) || !Timed.safeFor(visit.memory, me, tick)) {
    const next = Timed.step(visit.memory, { me, goals, now: tick, open });
    visit.disturbed = true;
    if (next && (next.x !== me.x || next.y !== me.y)) write.walk(next.x, next.y, true);
    return;
  }
  if (act && act.kind !== "wait") doJob(sdk, visit, act, { tick, progress: brew.parts.map(({ item, raw }) => `${count(item)} ${raw ? count(raw) : ""}`).join() + ` ${doses}` });
}

/** What it learnt of a brew is no use for the next one: the boss is up. */
function over(visit) {
  visit.brewing = null;
  visit.job = null;
}

module.exports = { turn, decide, sleeperOf, over };
