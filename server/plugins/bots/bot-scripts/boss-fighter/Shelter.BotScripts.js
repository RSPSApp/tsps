"use strict";

// A boss whose every blow kills but for what passes to and fro before it to stand behind (TzKal-Zuk and the Ancestral Glyph): when its blows
// fall, where the shield will be then, and which of those round it to shoot first. All by the facts (`finale`) and what is on screen.

/** What being caught in the open costs, of the hardest it does. */
const CAUGHT_SHARE = 0.6;
/** Before all else: what is shooting a worn shield. */
const URGENT_ORDER = -2;
const ORDER_SHARE = 0.01;
/** Next: the first of those it called, before the boss itself. */
const FIRST_ORDER = -0.5;
/** A shield with less than this of its health is worn: everything that shoots at it is turned on the player at once. */
const WORN_RATIO = 0.45;
/** What one shot may take off the boss, and how long its last part takes: with those it calls due sooner, it waits for them before it enrages it. */
const SHOT_HITPOINTS = 70;
const LAST_PART_TICKS = 190;
/** Enraged and with no more left than this, it is finished: those it calls then shoot at the shield, which stands longer than it does. */
const FINISH_HITPOINTS = 150;
/** From a shot at one that mends to what it sends next, at the latest. */
const SHOWS_TICKS = 6;
/** How far a weapon that is quick shoots. */
const TAG_TILES = 5;
/** Near enough to a wall for it to be as good as there. */
const NEAR_WALL_TILES = 3;
/** From a shot at the boss to those it calls being there. */
const LANDS_TICKS = 4;
/** How far ahead it looks for blows. */
const AHEAD_TICKS = 16;

/** Where the shield is, whither it goes and since when it stands at a wall, from tick to tick. */
function watchShield(memory, { shield }, npc, tick) {
  const known = memory.shield;
  if (!npc) {
    memory.shield = null;
    return;
  }
  const way = known && npc.x !== known.x ? Math.sign(npc.x - known.x) : known?.way ?? 0;
  const atWall = npc.x === shield.walls[0] || npc.x === shield.walls[1];
  memory.shield = { x: npc.x, way, since: atWall ? (known?.x === npc.x ? known.since : tick) : null };
}

/** A pair is a new one when none of it was seen for so long. */
const NEW_PAIR_TICKS = 10;
/**
 * When it next calls its pair (`paired`: whether one of them stands), as a player counts it. What else it calls, a Jad, has nothing to do
 * with that; and the count starts again when it is up, also if one of the last pair still stands and nobody new comes.
 */
function countSets(memory, { sets }, left, paired, tick) {
  memory.setAt ??= tick + sets.first;
  if (paired && tick - (memory.pairedAt ?? -Infinity) > NEW_PAIR_TICKS) memory.setAt = tick + sets.every;
  else if (tick > memory.setAt) memory.setAt += sets.every;
  if (paired) memory.pairedAt = tick;
  if (left > sets.late.below) return;
  if (!memory.late) memory.setAt += sets.late.by;
  memory.late = true;
  if (left >= sets.late.until) memory.setAt += 1;
}

/** Of those round the way of the shield the next to go by: the first it passes from here on, those it has left behind last. */
function nextBy(memory, { shield }, foes) {
  if (!memory.shield) return foes[0];
  const { x, way, since } = memory.shield;
  const turns = since !== null || (way > 0 ? shield.walls[1] - x : x - shield.walls[0]) <= NEAR_WALL_TILES;
  const sweep = (turns ? -way : way) || -1;
  const past = ({ npc }) => (x + (shield.size >> 1) - npc.x) * sweep > shield.reach + TAG_TILES;
  return foes.toSorted((a, b) => Number(past(a)) - Number(past(b)) || (a.npc.x - b.npc.x) * sweep)[0];
}

/** Where its south-west tile is on each of the next ticks. */
function pathOf(memory, { shield }, tick) {
  let { x, way, since } = memory.shield;
  const path = [x];
  for (let at = tick + 1; at <= tick + AHEAD_TICKS; at += 1) {
    if (way === 0) {
      if (at >= memory.metAt + shield.setsOff) way = -1;
    } else if (since !== null) {
      if (at >= since + shield.rests) {
        way = x === shield.walls[0] ? 1 : -1;
        since = null;
      }
    }
    if (way !== 0 && since === null) {
      x += way;
      if (shield.walls.includes(x)) since = at;
    }
    path.push(x);
  }
  return path;
}

/**
 * Whether the shield is by a wall as a shot sent now lands. Those that mend the boss come up all along its way: from a wall it passes them
 * all in one go, from the middle it has to come back for half of them.
 */
function byWall(memory, finale, tick) {
  if (!memory.shield) return false;
  const x = pathOf(memory, finale, tick)[LANDS_TICKS];
  return Math.min(...finale.shield.walls.map((wall) => Math.abs(wall - x))) <= NEAR_WALL_TILES;
}

/**
 * What it comes to this tick: `bad`, what being on a tile so many ticks from now costs; and on each of `foes` its place in the order (`order`), whether it minds
 * the player (`still`), whether it is better left alone for now (`leave`) and whether shooting it gets anywhere (`healed`).
 */
function shelter(visit, finale, { foes, tick, npcs, projectiles }) {
  const memory = (visit.finale ??= { metAt: tick, blowAt: tick + finale.first });
  memory.tick = tick;
  const boss = foes.find(({ npc }) => npc.id === finale.npc)?.npc;
  const shield = npcs.find(({ id, hitpoints }) => id === finale.shield.npc && hitpoints > 0);
  watchShield(memory, finale, shield, tick);
  // Its health shows only just after a hit, and it never mends: the least it has shown is what it has.
  if (shield) memory.left = Math.min(memory.left ?? 1, shield.hitpoints / shield.maxHitpoints);
  const worn = memory.left < WORN_RATIO;
  memory.enraged ||= foes.some(({ monster }) => monster.mends);
  if (boss?.animation === finale.animation) memory.blowAt = Math.max(memory.blowAt, boss.animationTick + (memory.enraged ? finale.enraged.every : finale.every));
  // What one that mends sends goes to the boss; once a shot has turned it on the player, to the floor before it.
  const { fire } = finale;
  const sent = projectiles.filter(({ id }) => id === fire.projectile);
  const sentBy = (npc) => sent.findLast(({ from }) => Math.max(Math.abs(from.x - npc.x), Math.abs(from.y - npc.y)) <= 1);
  // One shot at has turned, but it shows only as it next sends something.
  const turned = (npc) => (sentBy(npc) !== undefined && !sentBy(npc).target) || tick - (visit.fired?.get(npc.index) ?? -Infinity) <= SHOWS_TICKS;
  const mending = foes.some(({ npc, monster }) => monster.mends && !turned(npc));
  // Those it calls go for the shield until they are shot at: one after the other, or two of them shoot at once,
  // in the order they are killed in anywhere else.
  const called = foes.filter(({ npc, monster }) => npc !== boss && !monster.mends && !monster.draw);
  // They came up together and strike together, and the prayer is for the hardest hitter: with all of them on the player, the other goes first.
  const both = called.length > 1 && called.every(({ onMe }) => onMe);
  const [first] = called.toSorted((a, b) => Number(b.onMe) - Number(a.onMe) || (both ? a.hits - b.hits : 0) || a.monster.order - b.monster.order || a.npc.hitpoints - b.npc.hitpoints);
  if (boss) countSets(memory, finale, boss.hitpoints, called.some(({ npc }) => finale.sets.npcs.includes(npc.id)), tick);
  const waits = boss && !memory.enraged && boss.hitpoints <= finale.rages + SHOT_HITPOINTS && (called.length > 0 || memory.setAt - tick < LAST_PART_TICKS || !byWall(memory, finale, tick));
  memory.quick = !!boss && memory.enraged && mending;
  const finishing = !!boss && memory.enraged && !mending && boss.hitpoints <= FINISH_HITPOINTS;
  const turning = memory.quick ? nextBy(memory, finale, foes.filter(({ npc, monster }) => monster.mends && !turned(npc))) : null;
  for (const foe of foes) {
    const { npc, monster, onMe } = foe;
    if (npc === boss) foe.healed = mending;
    else if (!monster.mends) foe.still = !onMe;
    foe.leave = (npc === boss && waits) || (monster.mends && (turning ? foe !== turning : turned(npc))) || (called.includes(foe) && !onMe && (finishing || (!worn && foe !== first)));
    if (finishing && npc === boss) foe.order = URGENT_ORDER * 2;
    else if (worn && called.includes(foe) && !onMe) foe.order = URGENT_ORDER + monster.order * ORDER_SHARE;
    // Not one that others heal: they are drawn off it first.
    else if (foe === first && !monster.last) foe.order = FIRST_ORDER;
  }
  const { rows, reach, size } = finale.shield;
  const path = memory.shield ? pathOf(memory, finale, tick) : null;
  // Only its next blow: no one place is behind the shield for two of them.
  const blowAt = memory.blowAt;
  const open = (x, y, ahead) => y < rows[0] || y > rows[1] || Math.abs(x - (path[ahead] + (size >> 1))) > reach;
  const falling = sent.filter(({ target }) => !target).map(({ to, tick: from }) => ({ to, at: from + fire.landsAfter })).filter(({ at }) => at >= tick);
  return (x, y, ahead) => {
    const at = tick + ahead;
    // A blow goes by where the player is as its tick begins; it stays behind the shield through the tick itself too.
    let cost = path?.[ahead] !== undefined && (blowAt === at || blowAt === at + 1) && open(x, y, ahead) ? finale.hits * CAUGHT_SHARE : 0;
    for (const { to, at: lands } of falling) if ((lands === at || lands === at + 1) && Math.max(Math.abs(to.x - x), Math.abs(to.y - y)) <= fire.area) cost += fire.hits;
    return cost;
  };
}

module.exports = { shelter, pathOf };
