"use strict";

// A boss met again and again further down (`delve` in sdk.data's bossFight: the Doom of Mokhaiotl), each level with one more turn to it. It
// plans the next ticks tile by tile, off what falls, the acid and the path it burrows along, behind a rock or inside the earthen shield when
// the floor shakes; cuts its charge short with a blow; and claims what it has won once it is as deep as it set out to go.

const Cues = require("./Cues.BotScripts");
const Gear = require("../pvp-fighter/Gear.BotScripts");
const { plan } = require("./SolHeredit.BotScripts");
const Supplies = require("./Supplies.BotScripts");

const SIGHT = 32;
/** What being caught by each costs, in hitpoints. */
const FALLS_COST = 25;
const ACID_COST = 9;
const BESIDE_COST = 12;
const TRAMPLED_COST = 45;
const SHAKEN_COST = 70;
/** It is better in shelter a tick early; what being late for that costs of the whole. */
const EARLY = 0.2;
/** How much nearer than its reach it keeps, and what a tile beyond that costs. */
const FAR_COST = 0.4;
const SHOT_WORTH = 14;
/** Longer than this without a shot at one that charges, and it gets pressing. */
const IDLE_TICKS = 6;
/** The Doom's own tiles are no place to walk; half its size, to its middle. */
const MIDDLE = 2;
/** Between two levels it eats and drinks up to this much. */
const REST_RATIO = 0.95;
const REST_PRAYER_RATIO = 0.7;
/** The second of the earth goes so many ticks before the first shock, so that the shield it calls is there and still is at the last. */
const CALLS_BEFORE = 4;
const FLIGHT_TICKS = 2;
/** A larva shot at is dead by then, or it was missed. */
const SHOT_AGAIN_TICKS = 4;
/** What kills a larva only magic hurts, with the demonbane bow still in hand. */
const LARVA_SPELLS = ["Dark Demonbane", "Superior Demonbane", "Inferior Demonbane"];
const SPELL_REACH = 10;
/** While it is shielded, what a tile away from the side its larvae come from costs. */
const SIDE_COST = 0.6;
/** How many of the places it could make the burrowed one stop it thinks through to the next run. */
const BAITS = 8;
/** What a tile too far from where it means to be as the burrowed one aims costs. */
const BAIT_COST = 5;

const outside = (value, from, size) => Math.max(from - value, 0, value - (from + size - 1));
const gap = (body, x, y) => Math.max(outside(x, body.x, body.size), outside(y, body.y, body.size));
const component = (group, child) => (group << 16) | child;

/** The tiles strictly between two, along a straight line: what stands on one of them shelters the other. */
function between(from, to) {
  const tiles = [];
  const steps = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y));
  for (let step = 1; step < steps; step++) tiles.push({ x: Math.round(from.x + ((to.x - from.x) * step) / steps), y: Math.round(from.y + ((to.y - from.y) * step) / steps) });
  return tiles;
}

/** Where the earthen shield's middle is on each tick from now: a step towards `to` every `walks` ticks, both ways at once; gone when it is there. */
function shieldPath(at, to, walks, movedAgo, ticks) {
  const path = [{ ...at }];
  const now = { ...at };
  for (let ahead = 1; ahead <= ticks; ahead++) {
    if ((movedAgo + ahead) % walks === 0) {
      now.x += Math.sign(to.x - now.x);
      now.y += Math.sign(to.y - now.y);
    }
    const last = path.at(-1);
    // It is gone the tick after it gets there.
    path.push(!last || (last.x === to.x && last.y === to.y) ? null : { ...now });
  }
  return path;
}

/** The two pieces of earth to break, `{ to, from }`: the shield walks from the second to the first, and is under way from the first shock to the last. */
function earthPair(earth, me, { walks, lasts, reach }) {
  let best = null;
  for (const from of earth) {
    const way = Math.max(Math.abs(from.x - me.x), Math.abs(from.y - me.y));
    for (const to of earth) {
      const steps = Math.max(Math.abs(from.x - to.x), Math.abs(from.y - to.y)) * walks;
      if (to === from || steps < lasts) continue;
      const score = way * 2 + (steps - lasts) * 0.2 + Math.max(0, gap({ ...to, size: 1 }, me.x, me.y) - reach) * 2;
      if (!best || score < best.score) best = { to, from, score };
    }
  }
  return best;
}

/** What it knows of the wave under way, from the tick the earth came up. */
function watchWave(visit, wave, level, { npcs, tick }) {
  const earth = npcs.filter(({ id, hitpoints }) => id === wave.earth && hitpoints > 0);
  const shield = npcs.find(({ id }) => id === wave.shield);
  if (!visit.wave && earth.length > 1) visit.wave = { at: tick, pair: null };
  const memory = visit.wave;
  if (!memory) return null;
  const first = memory.at + wave.landsAfter;
  const last = first + (wave.times[level] - 1) * wave.every;
  if (tick > last + 2) {
    visit.wave = null;
    return null;
  }
  if (shield) {
    const middle = { x: shield.x + 1, y: shield.y + 1 };
    if (!memory.middle || memory.middle.x !== middle.x || memory.middle.y !== middle.y) memory.movedAt = tick;
    memory.middle = middle;
  }
  return { ...memory, memory, earth, shield, first, last, shocks: Array.from({ length: wave.times[level] }, (_, index) => first + index * wave.every) };
}

/** What it knows of the burrowed one's next run: where it stops, and its tiles on each tick on the way. */
function watchBurrow(visit, burrowed, level, { body, graphics, tick }) {
  const eye = graphics.filter(({ id }) => id === burrowed.eye).sort((a, b) => b.tick - a.tick)[0];
  if (eye && eye.tick !== visit.eye?.tick) {
    const from = { x: body.x, y: body.y };
    const to = { x: eye.x - MIDDLE, y: eye.y - MIDDLE };
    const path = [...between(from, to), to];
    const speed = burrowed.speed[level];
    const starts = eye.tick + burrowed.goes;
    const stops = starts + Math.ceil(path.length / speed) - 1;
    visit.eye = { tick: eye.tick, path: path.map((at, index) => ({ ...at, at: starts + Math.floor(index / speed) })), stops, to: { x: eye.x, y: eye.y } };
    // Further down each run ends in a slam that shakes the whole floor.
    visit.eye.shakes = level + 1 >= burrowed.slam.from ? stops + burrowed.slam.stops + burrowed.slam.landsAfter : null;
  }
  return visit.eye && tick <= (visit.eye.shakes ?? visit.eye.stops) ? visit.eye : null;
}

/** Which of eight ways one tile is from another. */
function octant(from, to) {
  const angle = Math.round(Math.atan2(to.y - from.y, to.x - from.x) / (Math.PI / 4)) * (Math.PI / 4);
  return { dx: Math.round(Math.cos(angle)) || 0, dy: Math.round(Math.sin(angle)) || 0 };
}

/** Where its middle stops when it runs for a player on `at`. */
function stopFor(middle, at, { beyond, stays }) {
  const { dx, dy } = octant(middle, at);
  for (let reach = Math.max(Math.abs(at.x - middle.x), Math.abs(at.y - middle.y)) + beyond; reach > 0; reach--) {
    const to = { x: middle.x + dx * reach, y: middle.y + dy * reach };
    if (to.x - MIDDLE >= stays.minX && to.x - MIDDLE <= stays.maxX && to.y - MIDDLE >= stays.minY && to.y - MIDDLE <= stays.maxY) return to;
  }
  return middle;
}

/** The rocks left once it has run from one tile to another, and those of them left once it has slammed there. */
function rocksAfter(rocks, from, to, reach) {
  const path = [...between(from, to), to];
  const stand = rocks.filter((rock) => !path.some((at) => Math.max(Math.abs(rock.x - at.x), Math.abs(rock.y - at.y)) <= MIDDLE));
  const keys = new Set(stand.map(({ x, y }) => `${x},${y}`));
  const left = stand.filter((rock) => Math.max(Math.abs(rock.x - to.x), Math.abs(rock.y - to.y)) > reach || between(to, rock).some(({ x, y }) => keys.has(`${x},${y}`)));
  return { stand, left };
}

/**
 * Where to stand as it aims its next run, so that a rock is left to hide behind at this slam and those after it: `{ x, y }`, or null. `tiles`: where
 * the player can be by then, nearest first; `runs`: how many are to come.
 */
function baitTile(rocks, middle, tiles, { runs, burrowed }) {
  const stops = (from, at) => {
    const found = new Map();
    for (const tile of at) {
      const to = stopFor(from, tile, burrowed);
      const id = `${to.x},${to.y}`;
      if (!found.has(id)) found.set(id, { to, tile });
    }
    return [...found.values()];
  };
  const worth = (standing, from, at, left) => {
    let best = { score: 0, tile: null };
    const options = stops(from, at).map((stop) => ({ ...stop, ...rocksAfter(standing, from, stop.to, burrowed.slam.reach) }))
      .sort((a, b) => b.left.length - a.left.length || b.stand.length - a.stand.length).slice(0, left > 1 ? BAITS : 1);
    for (const { to, tile, stand, left: rest } of options) {
      if (!stand.length) continue;
      const score = 10 + Math.min(stand.length, 5) * 0.2 + (left > 1 ? worth(rest, to, tiles, left - 1).score : 0);
      if (score > best.score) best = { score, tile };
    }
    return best;
  };
  return worth(rocks, middle, tiles, runs).tile;
}

/** What it costs to be on a tile as each of the next ticks ends. */
function dangers({ bait, memory, tick, body, burrowed, shielded, run, wave, rocks, charging, melee }) {
  const falling = memory.falling.filter(({ noticedAt }) => tick >= noticedAt);
  // A rock on its way there goes to pieces, and one it stops on ends the slam before it lands.
  const broken = (rock) => run.path.some((at) => outside(rock.x, at.x, body.size) + outside(rock.y, at.y, body.size) === 0);
  const standing = run?.shakes ? rocks.filter((rock) => !broken(rock)) : [];
  const stands = new Set(standing.map(({ x, y }) => `${x},${y}`));
  const sheltered = new Map();
  const shelters = (x, y) => {
    const id = `${x},${y}`;
    if (!sheltered.has(id)) sheltered.set(id, between(run.to, { x, y }).some((at) => stands.has(`${at.x},${at.y}`)));
    return sheltered.get(id);
  };
  return (ahead, x, y) => {
    const at = tick + ahead;
    let cost = memory.pools.has(`${x},${y}`) ? ACID_COST : 0;
    for (const { landsAt, tiles } of falling) if ((landsAt === at || landsAt === at + 1) && tiles.has(`${x},${y}`)) cost += FALLS_COST;
    const beside = body ? gap(body, x, y) : Infinity;
    if (beside === 0) cost += burrowed ? 2 : 30;
    // Beside it, its tongue; but there is where a charge is cut short.
    if (beside === 1 && !burrowed && !shielded && !(charging && melee)) cost += BESIDE_COST;
    if (run) {
      for (const step of run.path) {
        if ((step.at === at || step.at === at + 1) && outside(x, step.x, body.size) + outside(y, step.y, body.size) === 0) {
          cost += TRAMPLED_COST;
          break;
        }
      }
      if (run.shakes && run.shakes - at <= 2 && run.shakes >= at && !shelters(x, y)) cost += run.shakes - at === 2 ? SHAKEN_COST * EARLY : SHAKEN_COST;
    }
    if (bait && at === bait.at - 1) cost += Math.max(Math.abs(x - bait.x), Math.abs(y - bait.y)) * BAIT_COST;
    if (wave) {
      for (const shock of wave.shocks) {
        if (shock !== at + 1) continue;
        const middle = wave.path ? wave.path[ahead] : wave.pair?.from;
        if (!middle || Math.max(Math.abs(middle.x - x), Math.abs(middle.y - y)) > 1) cost += SHAKEN_COST;
      }
      // It gets there in time.
      const left = (wave.path ? wave.first : wave.calls - FLIGHT_TICKS - 1) - at;
      // Beside the earth it is to break, not on it.
      if (!wave.path && wave.pair && wave.pair.from.x === x && wave.pair.from.y === y) cost += BESIDE_COST;
      const middle = wave.path ? wave.path[Math.min(ahead, wave.path.length - 1)] : wave.pair?.from;
      if (middle && left > 0) cost += Math.max(0, Math.max(Math.abs(middle.x - x), Math.abs(middle.y - y)) - 1 - left * 1.2) * 4;
      else if (middle) cost += Math.max(0, Math.max(Math.abs(middle.x - x), Math.abs(middle.y - y)) - 1) * 2;
    }
    return cost;
  };
}

/** Where to be as it aims next (`{ x, y, at }`), thought out once for each run; null where nothing hangs on it. */
function baitFor(visit, burrowed, level, { body, rocks, me, tick, floor, blocked }) {
  if (level + 1 < burrowed.slam.from) return null;
  visit.runs ??= { from: tick, done: 0, seen: visit.eye?.tick };
  const { runs } = visit;
  if (visit.eye && visit.eye.tick !== runs.seen) Object.assign(runs, { seen: visit.eye.tick, done: runs.done + 1, next: null, aims: visit.eye.stops + burrowed.slam.stops + burrowed.again });
  const aims = runs.aims ?? runs.from + burrowed.first;
  const left = burrowed.runs - runs.done;
  // After its last slam's rocks are gone, so that what it counts on still stands.
  if (left <= 0 || tick >= aims || (visit.eye?.shakes && tick <= visit.eye.shakes)) return null;
  if (!runs.next && rocks.length) {
    const far = Math.max(1, aims - 1 - tick) * 2;
    const tiles = [];
    for (let x = Math.max(floor.minX, me.x - far); x <= Math.min(floor.maxX, me.x + far); x++) {
      for (let y = Math.max(floor.minY, me.y - far); y <= Math.min(floor.maxY, me.y + far); y++) if (gap(body, x, y) > 1 && !blocked(x, y)) tiles.push({ x, y });
    }
    const away = (tile) => Math.max(Math.abs(tile.x - me.x), Math.abs(tile.y - me.y));
    tiles.sort((a, b) => away(a) - away(b));
    const tile = baitTile(rocks, { x: body.x + MIDDLE, y: body.y + MIDDLE }, tiles, { runs: left, burrowed });
    runs.next = tile && { ...tile, at: aims };
  }
  return runs.next;
}

/** The styles that hurt a larva: its own, or any but the one it prays (its head icon). */
const hurtBy = ({ larvae, prayers }, npc) => (larvae[npc.id].style ? [larvae[npc.id].style] : ["ranged", "magic", "melee"].filter((style) => prayers[npc.headIcon] !== style));

/**
 * The larva worth an attack between two shots, `{ npc, style }`: one something it carries hurts from where it stands (`means`: how far each
 * style reaches), the nearest to its goal first. Not one that would burst on the player, unless it bursts on the boss; and on its shield, only so.
 */
function larvaToShoot(npcs, delve, { me, body, means, shielded, shots = new Map(), tick = 0 }) {
  const targets = [];
  for (const npc of npcs) {
    if (!delve.larvae[npc.id] || npc.hitpoints <= 0 || tick - (shots.get(npc.index) ?? -Infinity) < SHOT_AGAIN_TICKS) continue;
    const size = npc.size ?? 1;
    const from = gap({ ...npc, size }, me.x, me.y);
    const goal = Math.max(outside(npc.x, body.x, body.size), outside(npc.y, body.y, body.size));
    // It is a tile nearer by the time a shot lands.
    const onBoss = goal <= delve.burst.reach + 1;
    if (from <= 0 || (shielded ? !onBoss : from <= delve.burst.reach + 1 && goal > delve.burst.reach)) continue;
    // A blade's blow lands at once, with the larva where it is.
    const style = hurtBy(delve, npc).find((kind) => from <= (means[kind] ?? 0) && (kind !== "melee" || goal <= delve.burst.reach));
    if (style) targets.push({ npc, style, goal });
  }
  return targets.sort((a, b) => a.goal - b.goal)[0] ?? null;
}

/** Down in the hole, or out with what is won; `depth`: how many levels it set out for. */
function hole({ sdk, state, params, log }, boss, { visit, level, depth, tick, me, fight }) {
  const { read, write } = sdk.client;
  const { hole: way, screen } = boss.delve;
  if (read.isInterfaceOpen(screen.popup)) {
    if (fight.clickDue(visit, "popup", tick)) write.countDialog(1);
    return true;
  }
  if (read.isInterfaceOpen(screen.interface)) {
    if (visit.claimed === undefined) {
      if (fight.clickDue(visit, "claim", tick)) write.clickComponent(component(screen.interface, screen.claim));
      if (visit.clicked.popup !== undefined && visit.clicked.popup > visit.clicked.look) visit.claimed = tick;
      return true;
    }
    if (fight.clickDue(visit, "claim", tick)) {
      write.clickComponent(component(screen.interface, visit.banked ? screen.leave : screen.bankAll));
      visit.banked = true;
    }
    return true;
  }
  const at = read.getNearbyLocs({ radius: SIGHT }).find(({ id }) => id === way.object);
  if (!at) return false;
  if (visit.beaten !== level) {
    visit.beaten = level;
    log(`Delve ${level + 1} done`);
    if (level + 1 >= depth) {
      state.kills += 1;
      visit.killedAt = tick;
      visit.leaving = params.kills > 0 && state.kills >= params.kills ? fight.DONE : fight.KILLED;
      log(`Kill ${state.kills}: ${boss.name}`);
    }
  }
  if (!visit.leaving) {
    if (me.hitpoints < me.maxHitpoints * REST_RATIO && (Supplies.brew(sdk) || Supplies.eat(sdk))) return true;
    if (Supplies.restoreLevels(sdk, "ranged") || Supplies.restorePrayer(sdk, REST_PRAYER_RATIO)) return true;
    if (sdk.client.queries.onCooldown(read.self(), "potion")) return true;
  }
  if (fight.clickDue(visit, "look", tick)) write.interactLoc(at.x, at.y, at.id, visit.leaving ? way.look : way.down);
  return true;
}

/** One tick of a run. `fight` is what the script does alike against every boss (Fight.BotScripts). */
function turn(ctx, onMap, skill, fight) {
  const { sdk, state } = ctx;
  const { read, write, queries } = sdk.client;
  const { visit } = state;
  const boss = fight.placed(sdk, onMap);
  const { delve } = boss;
  const tick = read.tick();
  const me = read.getPlayer();
  if (me.hitpoints <= 0) return;
  const level = Math.min(read.getVarp(delve.varp), delve.wave.times.length - 1);
  const npcs = read.getNearbyNpcs({ radius: SIGHT });
  const locs = read.getNearbyLocs({ radius: SIGHT });
  const graphics = read.getGraphics();
  const main = npcs.find(({ id, shownId, name, hitpoints }) => hitpoints > 0 && (name === boss.npc || [delve.shielded.npc, delve.burrowed.npc].includes(shownId ?? id)));
  Cues.remember(visit.memory, boss, {
    tick, myIndex: me.index, projectiles: read.getProjectiles(), graphics, me, bodies: main ? [main] : [],
    pools: locs.filter(({ id }) => boss.pools.includes(id)), blocked: (tile) => queries.tileBlocked(read.self(), tile),
  }, skill);
  const own = queries.attackReach(read.self());
  const dialog = read.getDialog();
  if (!main) {
    // What it threw before it died still lands.
    const coming = visit.memory.attacks.some(({ landsAt }) => landsAt > tick) ? Cues.incomingStyle(visit.memory, boss, tick, true) : null;
    fight.pray(sdk, state, { style: coming, fighting: false }, own.style, skill);
    Object.assign(visit, { wave: null, eye: null });
    if (hole(ctx, boss, { visit, level, depth: ctx.params.delves > 0 ? ctx.params.delves : boss.delves[ctx.params.skill], tick, me, fight })) return;
    if (dialog && !dialog.options?.length) write.continueDialog();
    return;
  }
  const form = main.shownId ?? main.id;
  const body = { x: main.x, y: main.y, size: main.size };
  const shielded = form === delve.shielded.npc;
  const burrowed = form === delve.burrowed.npc;
  if (burrowed) visit.wave = null;
  const run = burrowed ? watchBurrow(visit, delve.burrowed, level, { body, graphics, tick }) : null;
  const rocks = locs.filter(({ id }) => id === delve.rock);
  const bait = burrowed ? baitFor(visit, delve.burrowed, level, { body, rocks, me, tick, floor: boss.floor, blocked: (x, y) => queries.tileBlocked(read.self(), { x, y, z: me.z }) }) : null;
  if (!burrowed) visit.runs = null;
  const wave = watchWave(visit, delve.wave, level, { npcs, tick });
  const charging = !shielded && !burrowed && main.headIcon === delve.charge.icon;

  // The charge: the blade out, and away again once it is cut short.
  const wanted = charging ? "melee" : "ranged";
  if (own.style !== wanted) {
    const weapon = Gear.otherWeapon(sdk, null, [wanted]);
    if (weapon) Gear.equip(sdk, weapon.id);
  }
  const melee = own.style === "melee";
  const reach = melee ? 1 : own.distance;
  const orb = Cues.incomingStyle(visit.memory, boss, tick, true);
  const waits = queries.attackDelay(read.self());
  fight.pray(sdk, state, { style: visit.memory.attacks.length || !charging ? orb : null, fighting: !skill.flicks || waits <= 1 }, own.style, skill);
  const hurt = me.hitpoints <= Math.max(boss.safeHitpoints, me.maxHitpoints * skill.eatAtRatio);
  if (!Supplies.curePoison(sdk)) Supplies.sustain(sdk, own.style, hurt, me.hitpoints <= me.maxHitpoints * 0.5);
  if (fight.clickDue(visit, "style", tick, fight.STYLE_TICKS)) Supplies.pickStyle(sdk, main.id);
  if (fight.clickDue(visit, "vial", tick)) Supplies.dropVial(sdk);

  // The earth to break, and when.
  let earth = null;
  if (wave) {
    const walks = delve.wave.walks[level];
    const calls = wave.calls = wave.first - CALLS_BEFORE;
    if (!wave.memory.pair && !wave.shield) wave.memory.pair = earthPair(wave.earth, me, { walks, lasts: wave.last - calls + 1, reach: own.distance });
    const { pair } = wave.memory;
    wave.pair = pair;
    if (wave.shield && pair) wave.path = shieldPath(wave.memory.middle, pair.to, walks, tick - wave.memory.movedAt, 10);
    const standing = (at) => wave.earth.find(({ x, y }) => x === at.x && y === at.y);
    if (pair && !wave.shield) earth = standing(pair.to) ?? (tick >= calls - FLIGHT_TICKS ? standing(pair.from) : null);
  }
  const canHit = (npc) => { const far = gap({ ...npc, size: npc.size ?? 1 }, me.x, me.y); return far > 0 && far <= reach; };
  const cost = dangers({ bait, memory: visit.memory, tick, body, burrowed, shielded, run, wave, rocks, charging, melee });
  // What is new to it can be shot at between two shots.
  if (!melee && cost(1, me.x, me.y) < ACID_COST) {
    if (earth && canHit(earth)) {
      if (fight.clickDue(visit, `earth${earth.index}`, tick, 3)) write.interactNpc(earth.index, "Attack");
      return;
    }
    const spell = LARVA_SPELLS.find((name) => queries.canCast(read.self(), name));
    const blade = Gear.otherWeapon(sdk, null, ["melee"]);
    const target = waits > 0 && larvaToShoot(npcs, delve, {
      me, body, shielded, tick, shots: visit.shots ??= new Map(), means: { ranged: own.distance, magic: spell && SPELL_REACH, melee: blade && 1 },
    });
    if (target) {
      const { npc, style } = target;
      visit.shots.set(npc.index, tick);
      if (style === "melee") Gear.equip(sdk, blade.id);
      if (style === "magic") write.spellOnNpc(npc.index, spell);
      else write.interactNpc(npc.index, "Attack");
      return;
    }
  }
  // Beside the corner its larvae come to.
  const [sideX, sideY] = delve.shielded.side;
  const side = { x: sideX < 0 ? body.x - 1 : body.x + body.size, y: sideY < 0 ? body.y - 1 : body.y + body.size };
  const lure = earth && !canHit(earth) ? earth : null;
  // It charges until something hits it: the longer ago that was, the more the next one is worth.
  if (waits > visit.waited) visit.struckAt = tick;
  visit.waited = waits;
  const idle = shielded || burrowed ? Math.max(0, tick - (visit.struckAt ?? tick) - IDLE_TICKS) : 0;
  const every = melee ? 4 : own.speed ?? 5;
  const worth = SHOT_WORTH * (charging ? 4 : 1 + idle * 0.5);
  const next = plan({ arena: boss.floor }, body, me, {
    waits: Math.max(waits, own.style === wanted ? 0 : 1), cost: lure ? (ahead, x, y) => cost(ahead, x, y) + Math.max(0, gap({ ...lure, size: 1 }, x, y) - reach) * 2 : cost,
    blocked: (x, y) => queries.tileBlocked(read.self(), { x, y, z: me.z }), every, worth, late: worth / every,
    hits: charging ? undefined : (x, y) => { const far = gap(body, x, y); return far > (shielded ? 0 : 1) && far <= own.distance; },
    far: charging ? undefined : (x, y) => (shielded ? Math.max(Math.abs(x - side.x), Math.abs(y - side.y)) * SIDE_COST : Math.max(0, gap(body, x, y) - (own.distance - 1)) * FAR_COST),
  });
  if (next.attack) write.interactNpc(main.index, "Attack");
  else if (next.x !== me.x || next.y !== me.y || (me.targetIndex >= 0 && cost(1, me.x, me.y) === 0 && !canHit(main))) write.walk(next.x, next.y, true);
}

module.exports = { turn, between, shieldPath, stopFor, rocksAfter, baitTile, earthPair, larvaToShoot };
