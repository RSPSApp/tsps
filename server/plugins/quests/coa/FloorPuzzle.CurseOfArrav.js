"use strict";

/**
 * The Uzer Mastaba's lower floor in The Curse of Arrav while its coloured tiles are on: the stairs, the floor grid, its lever
 * and the scarabs.
 *
 * The map has the lower floor twice, 128 tiles apart: with the tiles (x 3719-3770) and with them off (x 3847-3898). Live
 * plays the first as the player's own copy, with the stairs down from the upper floor leading there until varbit 11483 is
 * set; the lever sets it and moves the player to the second.
 *
 * Recorded (rsprox local capture 2026-12-25, rev 243, ticks 9183-9269):
 * - The 12x12 grid is sent anew on arrival and again in the second copy, each time in other colours than the map's own.
 *   Both could be crossed within one pair of colours only (red and yellow, then blue and green).
 * - A tile is stepped on from the tile beside it, one a click, three or four ticks apart. The tick after the step the tiles of
 *   one colour come up as blocks (yellow raises blue, red raises green) and the ones that were up go down, each with one of
 *   three area sounds. The first tile of each colour gives a message.
 * - The lever: seq 798, synth 2400, the message box and the fade out; a tick later varbit 11483, a camera shake (4) and synth
 *   1678; two ticks later the other copy; the shake ends a tick after that, and the box and the light come back after another.
 * - 18 scarabs in each copy, on the same tiles, none more than four tiles from where it began.
 *
 * Other sources:
 * - RS3 Wiki, Missing My Mummy, whose floor this is (the cache names are mom2_*): stepping on blue raises red and on green
 *   raises yellow; from red to yellow and back, and from blue to green and back, is safe, any other change of colour hurts; the
 *   pattern is "different for every player and changes with every visit".
 * - OSRS Wiki: stepping on the wrong tile deals "moderate damage".
 *
 * ESTIMATES: the damage (5 to 10; no source gives a number), the messages for blue and green (the recorded two's wording),
 * and how the pattern is made: at random, with one way across in one pair of colours and none in the other, as recorded.
 * Ours: a logout, a death or a server stop in the copy leaves the player (or the grave) at the top of the stairs, and killed
 * scarabs stay dead in the copy; no recording shows either.
 */

const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");
const { createQuestScenes } = require("../QuestScenes");
const { send: shake } = require("../../interface/CameraShake.plugin");

const SCENE = "mastaba floor puzzle";
const RECOVERY_ATTRIBUTE = "curse-of-arrav:floor-puzzle-exit";
const BOUNDS = [3719, 3770, 4674, 4732, 0];
const SOURCE = { sourceChunk: [464, 584], size: 8 };
/** From the copy with the tiles to the one without. */
const OFF_COPY_X = 128;

const STAIRS_DOWN = 55785, STAIRS_UP = 55786;
const TOP = [3861, 4595, 0];
const FOOT = [3764, 4714];
const LEVER_LANDING = [3863, 4719, 0];

const GRID = { x: 3737, y: 4709, size: 12, type: 22, blockType: 10, face: 3 };
/** `raises`: the colour its step brings up; `safe`: the other colour of its pair. */
const COLOURS = {
  blue: { tile: 50294, block: 50298, raises: "red", safe: "green" },
  red: { tile: 50295, block: 50299, raises: "green", safe: "yellow" },
  green: { tile: 50296, block: 50300, raises: "yellow", safe: "blue" },
  yellow: { tile: 50297, block: 50301, raises: "blue", safe: "red" },
};
const NAMES = Object.keys(COLOURS);
const PAIRS = [["red", "yellow"], ["blue", "green"]];
const TILE_IDS = new Set(NAMES.map((name) => COLOURS[name].tile));
const RAISE_SOUNDS = [7774, 7776, 7838]; // mom2_floor_tile_raise1-3
const RAISE_SOUND_RADIUS = 4;
const STEP_TICKS = 3;
const DAMAGE = [5, 10]; // ESTIMATE

const PULL = { anim: 798, sound: 2400, soundDelay: 20, rumble: 1678, shake: 4 };
const PULL_LINE = "You pull the lever and hear a rumbling coming from the floor grid.";
const PULL_VARIANT = "tomb-raiding-pulling-the-lever-after-the-floor-grid";
const MINIMAP_STATE_VARBIT = 6719, MINIMAP_OFF = 2;

const SCARAB = 14126;
const SCARAB_WANDER = 4;
const SCARABS = [
  [3733, 4686], [3733, 4695], [3734, 4692], [3737, 4688], [3738, 4693], [3739, 4690], [3741, 4687], [3742, 4681], [3743, 4684],
  [3747, 4682], [3748, 4690], [3751, 4687], [3753, 4688], [3758, 4722], [3760, 4721], [3761, 4683], [3761, 4724], [3763, 4686],
];

const pick = (list, random = Math.random) => list[Math.floor(random() * list.length)];
const cell = (x, y) => y * GRID.size + x;
const beside = (index) => {
  const x = index % GRID.size, y = Math.floor(index / GRID.size);
  return [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]
    .filter(([cx, cy]) => cx >= 0 && cy >= 0 && cx < GRID.size && cy < GRID.size).map(([cx, cy]) => cell(cx, cy));
};

/** The cells of a cheapest way from the east edge to the west one, or null; `cost(index)` is Infinity where it can't go. */
function wayAcross(cost) {
  const best = new Map(), from = new Map(), open = new Set();
  for (let y = 0; y < GRID.size; y++) {
    const start = cell(GRID.size - 1, y);
    if (cost(start) === Infinity) continue;
    best.set(start, cost(start));
    open.add(start);
  }
  while (open.size > 0) {
    let at = null;
    for (const index of open) if (at === null || best.get(index) < best.get(at)) at = index;
    open.delete(at);
    if (at % GRID.size === 0) {
      const way = [];
      for (let index = at; index !== undefined; index = from.get(index)) way.unshift(index);
      return way;
    }
    for (const next of beside(at)) {
      const total = best.get(at) + cost(next);
      if (total === Infinity || total >= (best.get(next) ?? Infinity)) continue;
      best.set(next, total);
      from.set(next, at);
      open.add(next);
    }
  }
  return null;
}

const crossable = (grid, pair) => wayAcross((index) => pair.includes(grid[index]) ? 1 : Infinity) !== null;

/** A new pattern: 144 colours, south-west first, row by row. */
function makeGrid(random = Math.random) {
  const pair = pick(PAIRS, random), other = PAIRS.find((candidate) => candidate !== pair);
  const costs = Array.from({ length: GRID.size ** 2 }, () => random());
  const way = new Set(wayAcross((index) => costs[index]));
  const grid = costs.map((_, index) => pick(way.has(index) ? pair : NAMES, random));
  // The other pair's way across is broken where it crosses, one tile at a time.
  for (let block = null; (block = wayAcross((index) => other.includes(grid[index]) ? 1 : Infinity)) !== null;) {
    grid[pick(block, random)] = pick(pair, random);
  }
  return grid;
}

/**
 * `begun(player)`: whether the quest has begun; `disabled(player)` and `disable(player)`: the lever's varbit 11483, saved;
 * `arrived(player)`: the player is on the lower floor; `play(player, variant)`: the quest page's transcript.
 */
module.exports = function floorPuzzle(api, { begun, disabled, disable, arrived, play }) {
  const { AreaManager, GameObject, HitDamage, HitMask, Location, MapObjects, ObjectManager, StatementDialogue, World } = api.core;
  const Scenes = createQuestScenes(api, { recoveryAttribute: RECOVERY_ATTRIBUTE });
  const sceneOf = (player) => Scenes.get(player)?.name === SCENE ? Scenes.get(player) : null;

  // ------------------------------------------------------------------ the stairs

  /** The recorded crossing, with `move` for the teleport itself. */
  function climb(player, move) {
    if (ObstacleRunner.isBusy(player)) return;
    ObstacleRunner.run({ api, player, core: api.core }, [
      { fade: "out" },
      { wait: 1 },
      { varbit: [MINIMAP_STATE_VARBIT, MINIMAP_OFF] },
      { wait: 2 },
      { run: () => move(player) },
      { wait: 1 },
      { fade: "in" },
      { varbit: [MINIMAP_STATE_VARBIT, 0] },
      { wait: 2 },
    ], { onFinish: (completed) => { if (!completed) player.getPacketSender().sendVarbit(MINIMAP_STATE_VARBIT, 0); } });
  }

  /** Takes the stairs while the tiles are on; false leaves them to the captured crossing (LocTeleports). */
  function useStairs(player, objectId) {
    if (objectId === STAIRS_UP && sceneOf(player)) {
      climb(player, leave);
      return true;
    }
    if (objectId !== STAIRS_DOWN || !begun(player) || disabled(player)) return false;
    climb(player, enter);
    return true;
  }

  function enter(player) {
    const scene = Scenes.open(player, SCENE, [BOUNDS], {
      canTeleport: () => null,
      npcAggression: () => null,
      multi: AreaManager.inMulti({ getArea: () => null, getLocation: () => new Location(...FOOT, 0) }),
    }, { instance: SOURCE, at: [...FOOT, 0], exit: TOP });
    scene.puzzle = { grid: makeGrid(), raised: null, on: null, told: new Set(), nextStep: 0, locs: [] };
    scene.puzzle.grid.forEach((_, index) => swapTile(scene, index, false));
    for (const [x, y] of SCARABS) Scenes.actor(scene, SCARAB, [x, y, 0], undefined, { wanderRadius: SCARAB_WANDER });
    arrived(player);
  }

  function leave(player) {
    Scenes.end(player, false, { release: false });
    player.moveTo(new Location(...TOP));
  }

  // ------------------------------------------------------------------ the grid

  const tileOf = (index) => [GRID.x + index % GRID.size, GRID.y + Math.floor(index / GRID.size)];
  function indexAt(x, y) {
    const cx = x - GRID.x, cy = y - GRID.y;
    return cx >= 0 && cy >= 0 && cx < GRID.size && cy < GRID.size ? cell(cx, cy) : null;
  }

  /** The cell's tile, or its block, in place of what lies there (the map's own tile at first). */
  function swapTile(scene, index, up) {
    const { grid, locs } = scene.puzzle, colour = COLOURS[grid[index]];
    const [x, y] = tileOf(index), location = Scenes.tileFor(scene, [x, y, 0]);
    const now = locs[index] ?? [...TILE_IDS].map((id) => MapObjects.get(id, location, scene.area)).find(Boolean);
    const next = new GameObject(up ? colour.block : colour.tile, location, up ? GRID.blockType : GRID.type, GRID.face, scene.area);
    scene.area.add(next);
    if (now?.getType() === next.getType()) {
      ObjectManager.replaceInPlace(now, next);
    } else { // a tile and a block lie in different layers: the one goes as the other comes
      if (now) ObjectManager.deregister(now, true);
      ObjectManager.register(next, true);
    }
    locs[index] = next;
  }

  /** The tick after a step: the message, the hurt of a wrong colour, and the tiles. */
  function landOn(player, scene, index) {
    const { puzzle } = scene, name = puzzle.grid[index], colour = COLOURS[name];
    const from = puzzle.on === null ? null : puzzle.grid[puzzle.on];
    puzzle.on = index;
    if (!puzzle.told.has(name)) {
      puzzle.told.add(name);
      player.sendMessage(`@mes_hl_mag@Stepping to a ${name} tile causes ${colour.raises} tiles to become impassable.`);
    }
    if (from !== null && from !== name && COLOURS[from].safe !== name) {
      const damage = DAMAGE[0] + Math.floor(Math.random() * (DAMAGE[1] - DAMAGE[0] + 1));
      player.getCombat().getHitQueue().addPendingDamage([new HitDamage(damage, HitMask.RED)]);
    }
    if (puzzle.raised === colour.raises) return;
    const down = puzzle.raised;
    puzzle.raised = colour.raises;
    puzzle.grid.forEach((other, changed) => {
      if (other !== down && other !== puzzle.raised) return;
      swapTile(scene, changed, other === puzzle.raised);
      const at = Scenes.tileFor(scene, [...tileOf(changed), 0]);
      player.getPacketSender().sendAreaSound(pick(RAISE_SOUNDS), at.getX(), at.getY(), at.getZ(), 1, 0, RAISE_SOUND_RADIUS);
    });
  }

  /** A click on a tile, once the player stands beside it. */
  function step(player, location) {
    const scene = sceneOf(player);
    if (!scene) return;
    const target = Scenes.toSource(player, location), index = indexAt(target.getX(), target.getY());
    const wait = scene.puzzle.nextStep - World.getProcessCycle();
    if (index === null) return;
    if (wait > 0) {
      const request = scene.puzzle.request = {};
      Scenes.later(scene, wait, () => { if (scene.puzzle.request === request) step(player, location); });
      return;
    }
    if (ObstacleRunner.isBusy(player) || scene.puzzle.grid[index] === scene.puzzle.raised) return;
    const at = Scenes.toSource(player);
    if (Math.abs(at.getX() - target.getX()) + Math.abs(at.getY() - target.getY()) !== 1) return;
    scene.puzzle.on = indexAt(at.getX(), at.getY());
    scene.puzzle.nextStep = World.getProcessCycle() + STEP_TICKS;
    ObstacleRunner.run({ api, player, core: api.core }, [
      { walk: [[location.getX(), location.getY()]], arrive: true },
      { wait: 1 },
      { run: () => landOn(player, scene, index) },
    ]);
  }

  // ------------------------------------------------------------------ the lever

  function pullLever(player) {
    if (disabled(player) || ObstacleRunner.isBusy(player)) return;
    const sender = player.getPacketSender();
    ObstacleRunner.run({ api, player, core: api.core }, [
      { anim: PULL.anim },
      { sound: PULL.sound, delay: PULL.soundDelay },
      { run: () => StatementDialogue.send(player, PULL_LINE, false) },
      { fade: "out" },
      { varbit: [MINIMAP_STATE_VARBIT, MINIMAP_OFF] },
      { wait: 1 },
      { run: () => {
        disable(player);
        sender.sendInterfaceRemoval();
        for (const axis of [0, 1, 2]) shake(sender, "atmospheric", axis, PULL.shake, 0, 0);
      } },
      { sound: PULL.rumble },
      { wait: 2 },
      { run: () => {
        if (sceneOf(player)) Scenes.end(player, false, { release: false });
        player.moveTo(new Location(...LEVER_LANDING));
      } },
      { wait: 1 },
      { run: () => sender.sendCameraReset() },
      { wait: 1 },
      { run: () => play(player, PULL_VARIANT) },
      { fade: "in" },
      { varbit: [MINIMAP_STATE_VARBIT, 0] },
      { wait: 3 },
    ], { onFinish: (completed) => {
      if (completed) return;
      sender.sendVarbit(MINIMAP_STATE_VARBIT, 0);
      sender.sendCameraReset();
    } });
  }

  /** The scarabs of the copy without the tiles, which is everyone's. */
  function installScarabs() {
    for (const [x, y] of SCARABS) api.spawnNpc({ id: SCARAB, x: x + OFF_COPY_X, y, z: 0, wanderRadius: SCARAB_WANDER });
  }

  return { TILE_IDS, useStairs, step, pullLever, installScarabs, sceneOf, Scenes };
};

module.exports._test = { BOUNDS, COLOURS, DAMAGE, GRID, NAMES, PAIRS, SCARABS, crossable, makeGrid, wayAcross, cell };
