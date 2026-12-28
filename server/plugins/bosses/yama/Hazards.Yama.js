/**
 * The arena's hazards (docs/yama.md):
 * - Shadow waves (captured): a diagonal wall sweeping the arena from the south-east or
 *   south-west, 2 tiles a tick, every tile's map animation sent at once with its delay. A
 *   player on a tile as it passes takes up to 20 and loses their protection prayers (Wiki).
 * - Fire streaks (captured): lanes lit from a start tile outside the floor at the east or west
 *   edge for 3 ticks, then crossing at 2 tiles a tick (lanes in sets, 5-10 streaks in phase 2).
 *   Walking through is safe; standing in one burns and binds for 3 ticks (player-reported).
 * - Shadow Crash (phase 3, captured): three rocks in a line through the player, their shadows
 *   closing in on the middle one in a bowtie 3 ticks later (a diagonal one's: the two quadrants on the rock line); a player on it as the shadows appear takes
 *   14-20 the tick after (captured; 20 is the Wiki's top).
 */
const Common = require("./Common.Yama");
const Hits = require("./Hits.Yama");
const Glyphs = require("./Glyphs.Yama");
const CombatAchievements = require("./CombatAchievements.Yama");

const CYCLES_PER_STEP = 15;
const STREAK_CYCLES = [15, 30];
/** The arena's waves and streaks still see a glyph on the tick it fades (Glyphs.immune). */
const FADING = { fading: true };
const PROTECTION_VARBITS = [4116, 4117, 4118];
const PROTECTION = ["PROTECT_FROM_MAGIC", "PROTECT_FROM_MISSILES", "PROTECT_FROM_MELEE"];

let arenaTiles = null;

/** Every arena floor tile, as [x, y] on the cache map. */
function tiles() {
  if (!arenaTiles) {
    arenaTiles = [];
    for (const [y, ranges] of Common.data.arena.rows) {
      for (const [minX, maxX] of ranges) for (let x = minX; x <= maxX; x++) arenaTiles.push([x, y]);
    }
  }
  return arenaTiles;
}

function onFloor(x, y) {
  const row = Common.data.arena.rows.find(([rowY]) => rowY === y);
  return Boolean(row) && row[1].some(([minX, maxX]) => x >= minX && x <= maxX);
}

/** Tiles from a streak's start to the floor's edge on its row, in its direction (0 when the row has no floor). */
function floorReach({ y, start, dir }) {
  const row = Common.data.arena.rows.find(([rowY]) => rowY === y);
  if (!row) return 0;
  const edge = dir > 0 ? Math.max(...row[1].map(([, maxX]) => maxX)) : Math.min(...row[1].map(([minX]) => minX));
  return Math.max(0, (edge - start) * dir);
}

const shuffled = (list) => list.map((item) => [Math.random(), item]).sort((a, b) => a[0] - b[0]).map(([, item]) => item);

// ------------------------------------------------------------------ shadow waves

/**
 * The step at which a wave from `corner` reaches a tile (captured: a pair always crosses at the same column).
 * `shift` moves where a pair crosses by that many columns: a contract's 2nd and 3rd waves of a set (Wiki: Yama/Strategies).
 */
function waveStep(corner, x, y, shift = 0) {
  const offset = Common.data.hazards.wave.from[corner];
  return corner === "southEast" ? y - x + offset + shift : x + y + offset - shift;
}

/** One wave from a corner: every tile's animation now, with its delay (as captured). */
function wave(fight, corner, shift = 0) {
  const spot = Common.data.hazards.wave.spot[corner];
  const { player, session } = fight;
  let last = 0;
  for (const [x, y] of tiles()) {
    const step = waveStep(corner, x, y, shift);
    if (step < 0) continue;
    last = Math.max(last, step);
    Hits.tileGraphic(player, session.tile([x, y, 0]), spot, { delay: step * CYCLES_PER_STEP });
  }
  fight.waves.push({ corner, shift, start: fight.tick, last });
}

/**
 * Whether the wave's front (the tiles it reaches this tick) is within the sound's radius of (x, y): live plays
 * the wave's sound once a tick while it is (captured: 4 kills, 452 of 460 ticks with a sound had one within 5 tiles).
 */
function nearFront(wave, elapsed, x, y) {
  const { radius } = Common.data.hazards.wave.sound;
  for (const [tx, ty] of tiles()) {
    if (Math.abs(tx - x) > radius || Math.abs(ty - y) > radius) continue;
    const step = waveStep(wave.corner, tx, ty, wave.shift);
    if (step >= 0 && Math.floor(step / 2) === elapsed) return true;
  }
  return false;
}

function processWaves(fight) {
  const { player, session } = fight;
  const [x, y] = session.worldTile(player.getLocation());
  fight.waves = fight.waves.filter((wave) => {
    const elapsed = fight.tick - wave.start;
    if (elapsed > wave.last / 2 + 1) return false;
    const step = waveStep(wave.corner, x, y, wave.shift);
    if (nearFront(wave, elapsed, x, y)) Hits.sound(player, Common.data.hazards.wave.sound);
    // Injured, a challenger is not hit again (captured: a second wave a tick after the first one's hit did nothing;
    // under a glyph two soaks came on consecutive ticks, so a wave isn't limited to one hit either).
    if (onFloor(x, y) && Math.floor(step / 2) === elapsed && !injured(player)) shadowBurn(fight);
    return true;
  });
}

/** Per player: the tick their protection prayers come back after a wave (captured: refused on the next tick, back on the one after). */
const lockedUntil = new WeakMap();

/** Whether a wave's hit still holds the challenger (`lockTicks`: the prayers' lock, the same injury). */
function injured(player) {
  const until = lockedUntil.get(player);
  return until != null && Common.core.World.getProcessCycle() < until;
}

function prayerLocked(event) {
  const until = lockedUntil.get(event.player);
  if (until == null) return;
  if (Common.core.World.getProcessCycle() >= until) {
    lockedUntil.delete(event.player);
    return;
  }
  if (!PROTECTION_VARBITS.includes(event.prayer?.configId)) return;
  event.disabled = true;
  event.message = Common.data.hazards.wave.refusedMessage;
}

function attachHazards(api) {
  api.onPrayerDisabled(prayerLocked);
}

function shadowBurn(fight) {
  const { PrayerHandler } = Common.core;
  const { player } = fight;
  if (Glyphs.immune(fight, "shadow", FADING)) {
    Glyphs.blocked(fight, "shadow", FADING);
    return;
  }
  const { message, lockTicks } = Common.data.hazards.wave;
  Hits.damage(player, Hits.randomInt(...Common.rules(fight).wave.damage), { source: "shadow" });
  player.sendMessage(message);
  lockedUntil.set(player, Common.core.World.getProcessCycle() + lockTicks);
  for (const prayer of PROTECTION) {
    if (PrayerHandler.isActivated(player, PrayerHandler[prayer])) PrayerHandler.deactivatePrayer(player, PrayerHandler[prayer]);
  }
}

// ------------------------------------------------------------------ fire streaks

/** A set's size from `fewest` to `most`, drawn by the weights seen live (a size with no weight counts 1; 0 is never drawn). */
function setSize(fewest, most, weights) {
  const sizes = [];
  for (let size = fewest; size <= most; size++) sizes.push([size, weights?.[size] ?? 1]);
  let roll = Math.random() * sizes.reduce((sum, [, weight]) => sum + weight, 0);
  for (const [size, weight] of sizes) {
    roll -= weight;
    if (roll < 0) return size;
  }
  return most;
}

/**
 * One set of streaks: 5 to 10 on distinct rows, each from the west or east start tile its row has
 * (captured: the start is a tile outside the floor, lit for `warnTicks`).
 */
function streaks(fight) {
  const { warnTicks, count, countWeights, lanes } = Common.data.hazards.streak;
  const [fewest, most] = count;
  const how = setSize(fewest, most, countWeights);
  for (const [y, west, east] of shuffled(lanes).slice(0, how)) {
    const fromWest = east == null || (west != null && Math.random() < 0.5);
    const start = fromWest ? west : east;
    const far = fromWest ? east : west;
    fight.streaks.push({ y, start, dir: fromWest ? 1 : -1, far, wait: warnTicks, stepsRun: 0, tiles: [] });
  }
}

/**
 * Each tick: a streak shows its start tile while it waits, then (captured) the tile after it alone at
 * 30 cycles, and from the next tick two more each, at 15 and 30: tile `2k` and `2k + 1` from the start
 * on the k-th tick of the move, up to the tile before the row's far start (a lane never seen from its far end,
 * i.e. with none, runs to the floor's edge on its row: the far start there is unknown). A tile off the floor keeps its
 * place in the timing but is not drawn (captured: 52 of 414 streaks cross such tiles, none of them sent).
 */
function processStreaks(fight) {
  const { player, session } = fight;
  const { spot, bindTicks, message, hitAnim } = Common.data.hazards.streak;
  const { damage } = Common.rules(fight).streak;
  const here = session.worldTile(player.getLocation());
  const moved = !fight.lastTile || fight.lastTile[0] !== here[0] || fight.lastTile[1] !== here[1];
  fight.streaks = fight.streaks.filter((streak) => {
    if (streak.wait > 0) {
      streak.wait--;
      streak.tiles = [streak.start];
      Hits.tileGraphic(player, session.tile([streak.start, streak.y, 0]), spot, { delay: STREAK_CYCLES[0] });
    } else {
      const k = streak.stepsRun++;
      const reach = streak.far == null ? floorReach(streak) : Math.abs(streak.far - streak.start) - 1;
      const next = [2 * k, 2 * k + 1].filter((i) => i >= 1 && i <= reach);
      if (next.length === 0 && 2 * k > reach) return false;
      next.forEach((i) => {
        const x = streak.start + streak.dir * i;
        if (!onFloor(x, streak.y)) return;
        Hits.tileGraphic(player, session.tile([x, streak.y, 0]), spot, { delay: STREAK_CYCLES[i % 2 === 0 ? 0 : 1] });
      });
      streak.tiles = next.map((i) => streak.start + streak.dir * i);
    }
    if (!moved && here[1] === streak.y && streak.tiles.includes(here[0])) {
      if (Glyphs.immune(fight, "fire", FADING)) {
        Glyphs.blocked(fight, "fire", FADING);
      } else {
        Hits.damage(player, Hits.randomInt(...damage), { source: "fire" });
        Hits.root(player, bindTicks);
        player.sendMessage(message);
        player.performAnimation(new Common.core.Animation(hitAnim));
      }
    }
    return true;
  });
  // Captured: one sound a tick while a streak's lit tiles are near (7 tiles: 248 of 261 ticks with one, 18 without).
  const { sound } = Common.data.hazards.streak;
  const near = fight.streaks.some((streak) =>
    streak.tiles.some((x) => Math.abs(x - here[0]) <= sound.radius && Math.abs(streak.y - here[1]) <= sound.radius));
  if (near) Hits.sound(player, sound);
  fight.lastTile = here;
}

// ------------------------------------------------------------------ Shadow Crash

const CARDINAL_AXES = [[0, 1], [1, 0]];
const DIAGONAL_AXES = [[1, 1], [1, -1]];
const SHADOW_DELAYS = [30, 23, 15, 8];
/** A diagonal crash's shadows: out to this many steps (|dx| + |dy|), each step 6 cycles sooner than the last (captured). */
const DIAGONAL_SHADOW_STEPS = 5;
const DIAGONAL_SHADOW_CYCLES = 6;

/**
 * The bowtie a crash's shadows cover around its centre, with each tile's delay. A cardinal one's narrows to the centre
 * (7 wide 3 out, then 5, 3, 1); a diagonal one's fills the two quadrants the rocks lie in out to 5 steps, at
 * 30 - 6 x steps cycles (captured: 45 of 45 diagonal crashes, e.g. 940002:790 rocks, 793 shadows).
 */
function bowtie([ux, uy], reach) {
  const cells = [];
  const diagonal = ux !== 0 && uy !== 0;
  if (diagonal) {
    for (let dx = -DIAGONAL_SHADOW_STEPS; dx <= DIAGONAL_SHADOW_STEPS; dx++) {
      for (let dy = -DIAGONAL_SHADOW_STEPS; dy <= DIAGONAL_SHADOW_STEPS; dy++) {
        const steps = Math.abs(dx) + Math.abs(dy);
        if (steps > DIAGONAL_SHADOW_STEPS || dx * ux * dy * uy < 0) continue;
        cells.push({ dx, dy, delay: SHADOW_DELAYS[0] - DIAGONAL_SHADOW_CYCLES * steps });
      }
    }
    return cells;
  }
  for (let dx = -3; dx <= 3; dx++) {
    for (let dy = -3; dy <= 3; dy++) {
      const along = dx * ux + dy * uy;
      const across = dx * uy - dy * ux;
      if (Math.abs(along) > reach || Math.abs(across) > Math.abs(along)) continue;
      cells.push({ dx, dy, delay: SHADOW_DELAYS[Math.min(SHADOW_DELAYS.length - 1, Math.abs(along))] });
    }
  }
  return cells;
}

/** One crash on the player's tile along `axis` ("cardinal" or "diagonal"), the cardinal turned 90 degrees from `previous`. */
function crash(fight, axis, previous) {
  const { crash: spec } = Common.data.phase3;
  const { player, session } = fight;
  const [cx, cy] = session.worldTile(player.getLocation());
  const axes = axis === "diagonal" ? DIAGONAL_AXES : CARDINAL_AXES.filter((a) => !previous || a[0] !== previous[0]);
  const direction = axes[Math.floor(Math.random() * axes.length)];
  const reach = axis === "diagonal" ? 2 : spec.reach;
  const [ux, uy] = direction;
  Hits.tileGraphic(player, session.tile([cx, cy, 0]), spec.rock);
  Hits.tileGraphic(player, session.tile([cx + ux * reach, cy + uy * reach, 0]), spec.rock, { delay: 3 });
  Hits.tileGraphic(player, session.tile([cx - ux * reach, cy - uy * reach, 0]), spec.rock, { delay: 3 });
  for (const [id, delay] of spec.sounds) Hits.sound(player, { id, delay });
  const cells = bowtie(direction, reach).filter(({ dx, dy }) => onFloor(cx + dx, cy + dy));
  // Captured: the tile the player ends the tick the shadows appear on decides it, and the hit lands a tick later
  // (7 of 7 who stood on one then were hit on the next tick; 0 of 4 who stepped onto one a tick after were).
  fight.at(spec.shadowTicks, () => {
    for (const { dx, dy, delay } of cells) Hits.tileGraphic(player, session.tile([cx + dx, cy + dy, 0]), spec.shadow, { delay });
    const [px, py] = session.worldTile(player.getLocation());
    CombatAchievements.crashed(fight, [cx, cy], [px, py]);
    if (!cells.some(({ dx, dy }) => cx + dx === px && cy + dy === py)) return;
    fight.at(1, () => Hits.damage(player, Hits.randomInt(spec.minHit, spec.maxHit), { source: "shadow" }));
  });
  return direction;
}

/**
 * A Shadow Crash: cardinal, diagonal, cardinal, 3 ticks apart from 2 ticks after his turn
 * (Wiki, captured); a contract's has five, carrying the pattern on.
 */
function shadowCrash(fight) {
  const { spacingTicks, startTicks } = Common.data.phase3.crash;
  const { sets } = Common.rules(fight).crash;
  let cardinal;
  for (let i = 0; i < sets; i++) {
    fight.at(startTicks + spacingTicks * i, () => {
      if (fight.state !== "fighting") return;
      if (i % 2 === 1) crash(fight, "diagonal");
      else cardinal = crash(fight, "cardinal", cardinal);
    });
  }
}

function process(fight) {
  processWaves(fight);
  processStreaks(fight);
}

function clear(fight) {
  fight.waves = [];
  fight.streaks = [];
}

module.exports = { attachHazards, wave, streaks, shadowCrash, process, clear, bowtie, waveStep, onFloor, tiles };
