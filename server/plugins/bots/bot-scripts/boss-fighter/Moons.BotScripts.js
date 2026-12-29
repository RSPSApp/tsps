"use strict";

// One tick against a Moon of Peril. A Moon never moves and its blows cannot be prayed against: the player stands on the
// glyph that is lit and hits it from there. Twice a round it does something else (`boss.moon`), which has its own answer.

const Cues = require("./Cues.BotScripts");
const Supplies = require("./Supplies.BotScripts");

const SIGHT = 20;
const FACE_TILES = 2;
/** How far to look for a tile behind the shield, and for one no storm comes over. */
const STEP_TILES = 4;
const STYLE_TICKS = 100;
/** A step clicked this many ticks before ice strikes is taken in time. */
const LAST_STEP_TICKS = 2;
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];

const key = (x, y) => `${x},${y}`;
const apart = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
const covers = (corner, size, tile) => tile.x >= corner.x && tile.x < corner.x + size && tile.y >= corner.y && tile.y < corner.y + size;
const nearest = (me, tiles) => tiles.sort((a, b) => apart(me, a) - apart(me, b) || Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y))[0] ?? null;

/** Beside a square body, where a melee weapon reaches it: not at a corner. */
const beside = (tile, corner, size) => SIDES.some(([dx, dy]) => covers(corner, size, { x: tile.x + dx, y: tile.y + dy })) && !covers(corner, size, tile);

/** Every tile round a square body that a melee weapon reaches it from. */
function sidesOf(corner, size) {
  const tiles = [];
  for (let i = 0; i < size; i++) {
    tiles.push({ x: corner.x + i, y: corner.y - 1 }, { x: corner.x + i, y: corner.y + size }, { x: corner.x - 1, y: corner.y + i }, { x: corner.x + size, y: corner.y + i });
  }
  return tiles;
}

/** What the visit remembers of the Moon: when each thing came into view, and when the player takes it in. */
function sighted(visit, id, { tick, skill, random }) {
  visit.sights ??= new Map();
  if (!visit.sights.has(id)) {
    const [min, max] = skill.reactionTicks;
    visit.sights.set(id, { at: tick, noticedAt: random() * 100 < skill.mistakePercent ? tick + max + 1 : tick + min + Math.floor(random() * (max - min + 1)) });
  }
  return visit.sights.get(id);
}

const sightOf = (npc) => `${npc.id} ${npc.index}:${npc.x},${npc.y}`;

/** Forgets what is out of view: the next one to appear can carry the same number. */
function forgetGone(visit, npcs) {
  const inView = new Set(npcs.map(sightOf));
  for (const id of visit.sights?.keys() ?? []) if (!inView.has(id)) visit.sights.delete(id);
}

/** The lit glyph, as the player last took it in: of two in view the newer one. */
function litGlyph(boss, visit, npcs, seen) {
  const lit = npcs.filter((npc) => npc.id === boss.glyphs.npc)
    .map((npc) => ({ x: npc.x, y: npc.y, ...sighted(visit, sightOf(npc), seen) }))
    .filter((glyph) => glyph.noticedAt <= seen.tick)
    .sort((a, b) => b.at - a.at)[0];
  return lit ?? null;
}

/** Where on a glyph to stand: beside the Moon. */
function glyphTile(boss, glyph, me) {
  const { corner, size } = boss.moon;
  return nearest(me, Cues.bodyTiles(glyph, boss.glyphs.size).map((tile) => ({ x: Number(tile.split(",")[0]), y: Number(tile.split(",")[1]) }))
    .filter((tile) => beside(tile, corner, size)));
}

/** Whether what a Moon sends out at the player meets the shield first: the line from its middle to the player crosses it. */
function shielded(moon, shield, tile) {
  const from = [moon.corner.x + moon.size / 2, moon.corner.y + moon.size / 2];
  const to = [tile.x + 0.5, tile.y + 0.5];
  const low = [shield.x, shield.y];
  let near = 0;
  let far = 1;
  for (const axis of [0, 1]) {
    const delta = to[axis] - from[axis];
    if (Math.abs(delta) < 1e-9) {
      if (from[axis] < low[axis] || from[axis] > low[axis] + moon.shield.size) return false;
      continue;
    }
    const [enter, leave] = [(low[axis] - from[axis]) / delta, (low[axis] + moon.shield.size - from[axis]) / delta].sort((a, b) => a - b);
    near = Math.max(near, enter);
    far = Math.min(far, leave);
  }
  return near <= far;
}

/** The nearest tile behind the shield, now and after the step it takes next. */
function behindShield(boss, visit, me, shield, blocked) {
  const { ring } = boss.moon.shield;
  const last = visit.shieldAt ?? shield;
  const next = { x: shield.x + Math.sign(shield.x - last.x), y: shield.y + Math.sign(shield.y - last.y) };
  visit.shieldAt = { x: shield.x, y: shield.y };
  let best = null;
  for (let dx = -STEP_TILES; dx <= STEP_TILES; dx++) for (let dy = -STEP_TILES; dy <= STEP_TILES; dy++) {
    const tile = { x: me.x + dx, y: me.y + dy, z: me.z };
    if (covers(ring.from, ring.size, tile) || blocked(tile)) continue;
    const score = Math.max(Math.abs(dx), Math.abs(dy)) + (Math.abs(dx) + Math.abs(dy)) / 10
      + (shielded(boss.moon, next, tile) ? 0 : 100) + (shielded(boss.moon, shield, tile) ? 0 : 10);
    if (!best || score < best.score) best = { tile, score };
  }
  return best.tile;
}

/** Which of the clones to turn to: of those that have yet to strike, the first that will. */
function cloneToFace(boss, visit, npcs, seen) {
  const { clones } = boss.moon;
  return npcs.filter((npc) => npc.id === clones.npc)
    .map((npc) => ({ npc, ...sighted(visit, sightOf(npc), seen) }))
    .filter((clone) => clone.noticedAt <= seen.tick && clone.at + clones.strikesAfter > seen.tick)
    .sort((a, b) => a.at - b.at)[0]?.npc ?? null;
}

/** Plays one tick of a Moon's fight, everything but eating and leaving: what to do now, as `{ walk }`, `{ attack }`, `{ use }` or null, and whether it is a time to pray for the player's own blows. */
function decide(sdk, boss, visit, { me, tick, skill, random, npcs, locs, blocked }) {
  const { read } = sdk.client;
  const { moon } = boss;
  const seen = { tick, skill, random };
  const memory = visit.memory;
  const body = npcs.find((npc) => npc.name === boss.npc) ?? null;
  const walkTo = (tile) => (tile && (tile.x !== me.x || tile.y !== me.y) ? { walk: Cues.cleanStep(memory, { me, to: { ...tile, z: me.z }, blocked }) } : null);
  const dodge = (corner, size) => {
    const step = Cues.dodgeTile(memory, { ...boss, size }, { tick, me, corner, reach: 1, blocked });
    return step && { walk: step };
  };

  if (moon.clones) {
    if (npcs.some((npc) => npc.id === moon.clones.npc)) {
      const clone = cloneToFace(boss, visit, npcs, seen);
      // Held in the middle: a step its way only turns the player to it.
      return { fighting: true, ...(clone && { walk: { x: me.x + Math.sign(clone.x - moon.corner.x) * FACE_TILES, y: me.y + Math.sign(clone.y - moon.corner.y) * FACE_TILES } }) };
    }
    const shield = npcs.find((npc) => npc.id === moon.shield.npc);
    if (shield) return { ...walkTo(behindShield(boss, visit, me, shield, blocked)) };
    visit.shieldAt = null;
  }
  if (moon.ice) {
    const blocks = moon.ice.blocks.map((corner) => ({ corner, npc: npcs.find((npc) => npc.id === corner.npc && npc.x === corner.x && npc.y === corner.y) }));
    if (blocks.some(({ npc }) => npc)) {
      const block = read.getVarbit(moon.ice.frozen) ? blocks[read.getVarbit(moon.ice.focus)] : null;
      const landsIn = Cues.landsOnIn(memory, me, tick);
      // Beside the block it stays for one more punch, and is off the ice a tick before it strikes.
      const away = landsIn > LAST_STEP_TICKS && block?.npc && beside(me, block.corner, moon.ice.size) ? null : dodge(block?.corner ?? null, moon.ice.size);
      if (away) return away;
      if (!block?.npc) return {};
      const sides = sidesOf(block.corner, moon.ice.size).filter((tile) => !blocked({ ...tile, z: me.z }));
      const lands = (tile) => Cues.landsOnIn(memory, tile, tick);
      // The attack click walks it back; while ice is still to strike round the block it picks the tile itself.
      if (beside(me, block.corner, moon.ice.size) || !sides.some(lands)) return { attack: block.npc };
      return { ...walkTo(nearest(me, sides.filter((tile) => lands(tile) === null))) };
    }
    const out = moon.braziers.filter((brazier) => read.getVarbit(brazier.out));
    if (out.length) {
      const brazier = nearest(me, out);
      const loc = locs.find((found) => found.id === brazier.object);
      return loc && apart(me, brazier) <= FACE_TILES + 1 ? { use: loc } : { ...walkTo(brazier) };
    }
    if (npcs.some((npc) => npc.id === moon.storms)) return { ...dodge(null, 1) };
  }
  if (moon.jaguars) {
    const jaguars = npcs.filter((npc) => npc.id === moon.jaguars.npc);
    if (jaguars.length) {
      const mark = npcs.find((npc) => moon.jaguars.marks.includes(npc.id));
      const ours = mark && nearest(mark, jaguars);
      // Beside it, clear of what any of them strikes and of the pools round the Moon.
      const stand = ours && nearest(me, sidesOf(ours, 2).filter((tile) => !blocked({ ...tile, z: me.z }) && !moon.jaguars.strikes.some((struck) => struck.x === tile.x && struck.y === tile.y)
        && apart(tile, nearest(tile, Cues.bodyTiles(moon.corner, moon.size).map((under) => ({ x: Number(under.split(",")[0]), y: Number(under.split(",")[1]) })))) > 1));
      if (!stand) return {};
      return me.x === stand.x && me.y === stand.y ? { attack: ours, fighting: true } : { ...walkTo(stand) };
    }
    if (memory.pools.size) {
      const away = dodge(null, 1);
      if (away) return away;
    }
  }
  const glyph = litGlyph(boss, visit, npcs, seen);
  const stand = glyph && glyphTile(boss, glyph, me);
  if (stand && !covers(glyph, boss.glyphs.size, me)) return { fighting: true, ...walkTo(stand) };
  if (stand && !beside(me, moon.corner, moon.size)) return { fighting: true, ...walkTo(stand) };
  return { fighting: !!body, attack: glyph ? body : null };
}

/** One tick in a Moon's arena. `fight` is what the script does alike against every boss (Fight.BotScripts). */
function turn(ctx, boss, skill, fight, random = Math.random) {
  const { sdk, state, params, log } = ctx;
  const { read, write, queries } = sdk.client;
  const { visit } = state;
  const tick = read.tick();
  const me = read.getPlayer();
  if (me.hitpoints <= 0) return;
  if (visit.leaving === fight.KILLED || visit.leaving === fight.DONE) return;
  if (read.getVarbit(boss.beaten)) {
    // Dead for this player: in a moment it is thrown out to one of the camps.
    state.kills += 1;
    visit.killedAt = tick;
    log(`Kill ${state.kills}: the ${boss.npc}`);
    visit.leaving = params.kills > 0 && state.kills >= params.kills ? fight.DONE : fight.KILLED;
    fight.pray(sdk, state, { style: null, fighting: false }, "melee", skill);
    return;
  }
  const npcs = read.getNearbyNpcs({ radius: SIGHT });
  const locs = read.getNearbyLocs({ radius: SIGHT });
  const blocked = (tile) => queries.tileBlocked(read.self(), tile);
  forgetGone(visit, npcs);
  const storms = boss.moon.storms ? npcs.filter((npc) => npc.id === boss.moon.storms) : [];
  Cues.remember(visit.memory, { ...boss, size: boss.moon.size }, {
    tick, myIndex: me.index, projectiles: [], graphics: read.getGraphics(), me, blocked,
    // A storm crosses the arena a tile a tick, north or south.
    pools: [...locs.filter((loc) => boss.pools.includes(loc.id)), ...storms.flatMap((npc) => [-1, 0, 1].map((dy) => ({ x: npc.x, y: npc.y + dy })))],
  }, skill, random);

  const hurt = me.hitpoints <= Math.min(me.maxHitpoints * 0.75, Math.max(boss.safeHitpoints, me.maxHitpoints * skill.eatAtRatio));
  if (hurt) Supplies.eat(sdk);
  const why = visit.leaving ?? fight.reasonToLeave({ fighting: true, looting: false, hurt, food: Supplies.foodCount(sdk), minFood: params.minFood });
  if (why) {
    if (!visit.leaving) log(`Leaving: ${why}`);
    visit.leaving = why;
    fight.clickExit(sdk, boss, visit, me, tick);
    return;
  }
  const act = decide(sdk, boss, visit, { me, tick, skill, random, npcs, locs, blocked });
  fight.pray(sdk, state, { style: null, fighting: !!act.fighting }, "melee", skill);
  const drank = Supplies.curePoison(sdk) || Supplies.restorePrayer(sdk) || Supplies.keepRunning(sdk);
  if (!drank && act.fighting && skill.boosts) Supplies.boost(sdk, "melee");
  if (act.attack && act.attack.name === boss.npc && skill.picksStyle && fight.clickDue(visit, "style", tick, STYLE_TICKS)) Supplies.pickStyle(sdk, act.attack.id);
  if (act.walk) write.walk(act.walk.x, act.walk.y, true);
  else if (act.use) {
    if (fight.clickDue(visit, `use ${act.use.id}`, tick)) write.interactLoc(act.use.x, act.use.y, act.use.id, act.use.options[0]);
  } else if (act.attack && fight.attackDue(sdk, visit, me, act.attack, tick)) write.interactNpc(act.attack.index, "Attack");
}

module.exports = { turn, decide, shielded, sidesOf, beside };
