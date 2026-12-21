"use strict";

/**
 * The Gauntlet's resources: what a room holds when it is lit, and gathering from it.
 *
 * Wiki: deposits, phren roots and linum give 3 each, fishing spots 4, grym roots 1, with no level
 * needed; gathering may also give crystal shards. A spent node turns into its depleted version
 * (the next object id). How rooms are stocked follows Near-Reality: three in four rooms get
 * 1-3 gathering nodes (at most 2 in demi-boss rooms), one in five a few grym roots, placed by
 * the walls, apart from each other and clear of the doorways. A demi-boss room holds only its
 * demi-boss. The rest gets monsters (phase 4), recorded on the room for now.
 *
 * Gathering follows live (rsprox captures, docs/gauntlet.md): the start message and animation on
 * arrival, the first yield a tick later and one every 3 ticks after, each with the animation again
 * until the last, which stops it. XP and the shard roll are the Wiki's (each node's page: 10
 * Mining / Woodcutting / Fishing XP, 1 Farming XP, and a 1/3 chance of 10-30 shards a yield).
 */

const Shared = require("./Shared.Gauntlet");
const Items = require("./Items.Gauntlet");

const RESOURCES = {
  deposit: {
    ids: { regular: 36064, corrupted: 35967 }, size: 1, harvests: 3, item: "ore", tool: "pickaxe",
    skill: "MINING", animation: { regular: 8347, corrupted: 8348 },
    xp: 10, sound: { yield: 3600 },
    start: "You swing your pick at the rock.", gained: "You manage to mine some ore.", tracker: "mining:count-ore",
    noTool: "You need a pickaxe to mine this rock.", full: "Your inventory is too full to hold any more ore.",
    spent: "You mine the last of the salvageable ore from the rock.",
  },
  roots: {
    ids: { regular: 36066, corrupted: 35969 }, size: 1, harvests: 3, item: "bark", tool: "axe",
    skill: "WOODCUTTING", animation: { regular: 8324, corrupted: 8325 },
    xp: 10, sound: { area: 2735, spent: 2734 },
    start: "You swing your axe at the roots.", gained: "You get some bark.", tracker: "woodcutting:count-log",
    noTool: "You need an axe to chop bark from these roots.", full: "Your inventory is too full to hold any more bark.",
    spent: "You chop the last of the salvageable bark from the roots.",
  },
  fishing: {
    ids: { regular: 36068, corrupted: 35971 }, size: 2, harvests: 4, item: "rawPaddlefish", tool: "harpoon",
    skill: "FISHING", animation: { regular: 8336, corrupted: 8337 },
    xp: 10, sound: {}, fullBox: true,
    start: "You start harpooning fish.", gained: "You manage to catch a fish.", tracker: "fishing:count-fish",
    noTool: "You need a harpoon to catch these fish.", full: "You can't carry any more fish.",
    spent: "You catch the last of the fish.",
  },
  linum: {
    ids: { regular: 36072, corrupted: 35975 }, size: 1, harvests: 3, item: "linum", tool: null,
    skill: "FARMING", animation: { regular: 2282, corrupted: 2282 },
    xp: 1, sound: { yield: 2581 },
    start: null, gained: "You pick some fibre from the plant.",
    full: "Your inventory is too full to hold any more fibre.", spent: null,
  },
  grym: {
    ids: { regular: 36070, corrupted: 35973 }, size: 1, harvests: 1, item: "grymLeaf", tool: null,
    skill: "FARMING", animation: { regular: 2282, corrupted: 2282 },
    xp: 1, sound: { yield: 2581 },
    start: null, gained: "You pick a herb from the roots.",
    full: "Your inventory is too full to hold any more herbs.", spent: null,
  },
};
const GATHERING = ["deposit", "roots", "fishing", "linum"];
/** The first yield comes a tick after the start, then one every 3 ticks. */
const FIRST_YIELD_TICKS = 1;
const YIELD_TICKS = 3;
const SHARD_CHANCE = 3;
const SHARDS = { min: 10, max: 30 };
/** The player's sound when a full inventory stops gathering (rsprox 3276 tick 10599, local 1000628). */
const FULL_SOUND = 2277;
const OBJECT_TYPE = 10;
const GUARANTEED_NODES = 3;
const MAX_NODES = 5;
// The doorway strips of a room's inner floor (offsets 2-13), kept clear.
const DOORWAY = { from: 6, to: 9 };

function randomInt(random, min, max) {
  return min + Math.floor(random() * (max - min + 1));
}

function shuffle(list, random) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

function resourceById(id) {
  for (const [key, resource] of Object.entries(RESOURCES)) {
    for (const mode of ["regular", "corrupted"]) {
      if (resource.ids[mode] === id) return { key, resource, mode };
    }
  }
  return null;
}

// ------------------------------------------------------------------ stocking rooms

function clipAt(map, tile) {
  const { RegionManager } = Shared.core();
  return RegionManager.getClipping(tile.getX(), tile.getY(), tile.getZ(), map);
}

/** Inner-floor tiles beside a wall or object, as single tiles and 2x2 squares. */
function spawnSpots(map, room) {
  const { RegionManager } = Shared.core();
  const free = (x, y) => (clipAt(map, map.roomTile(room, x, y)) & RegionManager.BLOCKED_MASK) === 0;
  const doorway = (x, y) => ((x === 2 || x === 13) && y >= DOORWAY.from && y <= DOORWAY.to)
    || ((y === 2 || y === 13) && x >= DOORWAY.from && x <= DOORWAY.to);
  const single = [];
  const square = [];
  for (let x = 2; x <= 13; x++) {
    for (let y = 2; y <= 13; y++) {
      if (doorway(x, y) || !free(x, y)) continue;
      const nearWall = [[0, 1], [0, -1], [1, 0], [-1, 0], [0, 2], [0, -2], [2, 0], [-2, 0]]
        .some(([dx, dy]) => !free(x + dx, y + dy));
      if (!nearWall) continue;
      single.push({ x, y });
      if (x < 13 && y < 13 && free(x + 1, y) && free(x, y + 1) && free(x + 1, y + 1)) square.push({ x, y });
    }
  }
  return { single, square };
}

/** Takes a spot and everything too close to it: neighbours, and its row and column. */
function claim(spots, spot, size) {
  const near = (other) => Math.abs(other.x - spot.x) <= size && Math.abs(other.y - spot.y) <= size;
  for (const list of [spots.single, spots.square]) {
    for (let i = list.length - 1; i >= 0; i--) {
      if (near(list[i]) || list[i].x === spot.x || list[i].y === spot.y) list.splice(i, 1);
    }
  }
}

// The inner floor tiles each doorway opens onto, and the approach kept clear in front of them.
const DOORWAY_TILES = [[2, 7], [2, 8], [13, 7], [13, 8], [7, 2], [8, 2], [7, 13], [8, 13]];
const APPROACH = 3;

function inApproach(x, y) {
  const across = (v) => v >= DOORWAY.from && v <= DOORWAY.to;
  return (across(y) && (x < 2 + APPROACH || x > 13 - APPROACH))
    || (across(x) && (y < 2 + APPROACH || y > 13 - APPROACH));
}

/**
 * Whether every doorway of the room can still reach every other once `blocked` tiles (a node
 * about to be placed) are taken. A spawned node must never wall off a way through the room.
 */
function staysConnected(map, room, blocked) {
  const { RegionManager } = Shared.core();
  const key = (x, y) => `${x},${y}`;
  const open = (x, y) => x >= 2 && x <= 13 && y >= 2 && y <= 13 && !blocked.has(key(x, y))
    && (clipAt(map, map.roomTile(room, x, y)) & RegionManager.BLOCKED_MASK) === 0;
  const doorways = DOORWAY_TILES.filter(([x, y]) => open(x, y) && leadsOut(map, room, x, y));
  if (doorways.length < 2) return true;
  const seen = new Set([key(...doorways[0])]);
  const queue = [doorways[0]];
  while (queue.length) {
    const [x, y] = queue.shift();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      if (seen.has(key(nx, ny)) || !open(nx, ny)) continue;
      const from = map.roomTile(room, x, y);
      if (!RegionManager.canMove(from.getX(), from.getY(), from.getX() + dx, from.getY() + dy, from.getZ(), 1, 1, map)) continue;
      seen.add(key(nx, ny));
      queue.push([nx, ny]);
    }
  }
  return doorways.every(([x, y]) => seen.has(key(x, y)));
}

/** Whether a doorway tile has a passage beyond it (rim rooms have closed sides). */
function leadsOut(map, room, x, y) {
  const { RegionManager } = Shared.core();
  const dx = x === 2 ? -1 : x === 13 ? 1 : 0;
  const dy = y === 2 ? -1 : y === 13 ? 1 : 0;
  const from = map.roomTile(room, x, y);
  return RegionManager.canMove(from.getX(), from.getY(), from.getX() + dx, from.getY() + dy, from.getZ(), 1, 1, map);
}

/** A spot's tiles, if it can take a node there without blocking a doorway or a way through. */
function placeable(map, room, spot, size) {
  const tiles = [];
  for (let dx = 0; dx < size; dx++) {
    for (let dy = 0; dy < size; dy++) {
      if (inApproach(spot.x + dx, spot.y + dy)) return false;
      tiles.push(`${spot.x + dx},${spot.y + dy}`);
    }
  }
  return staysConnected(map, room, new Set(tiles));
}

function spawnResource(map, room, key, spot, random) {
  const { GameObject, ObjectManager } = Shared.core();
  const resource = RESOURCES[key];
  const mode = map.corrupted ? "corrupted" : "regular";
  const object = new GameObject(resource.ids[mode], map.roomTile(room, spot.x, spot.y), OBJECT_TYPE,
    Math.floor(random() * 4), map);
  object.__gauntletLeft = resource.harvests;
  ObjectManager.register(object, true);
  return object;
}

/** Stocks a newly lit room. Returns what was placed, for tests and the run's records. */
function stockRoom(map, room, random = Math.random) {
  if (room.special || room.stocked) return [];
  room.stocked = true;
  if (room.demiBoss) return [];
  const spots = spawnSpots(map, room);
  shuffle(spots.single, random);
  shuffle(spots.square, random);
  const placed = [];
  const place = (key) => {
    const size = RESOURCES[key].size;
    const spot = (size > 1 ? spots.square : spots.single).find((candidate) => placeable(map, room, candidate, size));
    if (!spot) return;
    claim(spots, spot, size);
    placed.push({ key, object: spawnResource(map, room, key, spot, random) });
  };
  // The inner rooms' guarantee (Map.Gauntlet.js): three nodes of its kind; the monsters' room is stocked as any.
  const guaranteed = room.guarantee && room.guarantee !== "monsters" ? room.guarantee : null;
  if (guaranteed) for (let i = 0; i < GUARANTEED_NODES; i++) place(guaranteed);
  // A room holds at most five nodes (Wiki: "zero to five resource nodes").
  const room5 = () => Math.max(0, MAX_NODES - placed.length);
  const gathering = random() >= 0.25;
  room.monsters = !gathering || random() >= 0.25 || room.guarantee === "monsters";
  if (gathering) {
    const count = randomInt(random, room.monsters ? 1 : 2, 3);
    for (let i = 0; i < Math.min(count, room5()); i++) place(GATHERING[Math.floor(random() * GATHERING.length)]);
  }
  if (random() < 0.2) {
    const roots = randomInt(random, 1, random() < 1 / 3 ? 3 : 2);
    for (let i = 0; i < Math.min(roots, room5()); i++) place("grym");
  }
  return placed;
}

// ------------------------------------------------------------------ gathering

/** Swaps a spawned loc for another id in place (a spent node, a lit node). */
function replaceObject(map, object, id) {
  const { GameObject, ObjectManager } = Shared.core();
  ObjectManager.deregister(object, true);
  map.detach(object);
  const next = new GameObject(id, object.getLocation(), object.getType(), object.getFace(), map);
  ObjectManager.register(next, true);
  return next;
}

function hasItem(player, id) {
  return player.getInventory().contains(id) || player.getEquipment().contains(id);
}

/** Room for one more: a free slot, or a stack of it already (bark, ore and linum stack). */
function canHold(player, id) {
  const inventory = player.getInventory();
  if (inventory.getFreeSlots() > 0) return true;
  return inventory.contains(id) && Shared.core().ItemDefinition.forId(id)?.isStackable?.() === true;
}

/** A full inventory: fish say so in a message box (rsprox 3276, 3285), the rest in the chat (local 1000628). */
function sayFull(player, resource) {
  if (resource.fullBox) Shared.statement(player, resource.full);
  else player.sendMessage(resource.full);
}

function rollShards(player, items, random) {
  // Ours: with no slot and no shards held there is nowhere for them, so no find (not captured).
  if (!canHold(player, items.shards)) return;
  if (Math.floor(random() * SHARD_CHANCE) !== 0) return;
  const amount = randomInt(random, SHARDS.min, SHARDS.max);
  player.getInventory().adds(items.shards, amount);
  player.getInventory().refreshItems();
  player.sendMessage(`You find ${amount} ${items.shards === Items.MODES.corrupted.shards ? "corrupted" : "crystal"} shards.`);
}

function playYieldSounds(player, resource) {
  const { sound } = resource;
  if (sound.yield) player.getPacketSender().sendSound(sound.yield, 1, 0);
  // Live plays it on the chopper's own tile with range 1 (rsprox 3276 t11189, local 1000628/1000629).
  if (sound.area) {
    const at = player.getLocation();
    Shared.core().Sounds.playAreaSound({ soundId: sound.area, x: at.getX(), y: at.getY(), level: at.getZ(), radius: 1, source: player });
  }
}

/**
 * Starts gathering from a node: the first yield a tick after the start, then one every 3 ticks
 * until it is spent, the inventory fills or the player moves away. `run` supplies the mode and
 * randomness.
 */
function gather(run, player, object, random = run.random) {
  const found = resourceById(object.getId());
  if (!found) return false;
  const { resource } = found;
  const items = Items.itemsFor(run.mode);
  const item = items[resource.item];
  if (resource.tool && !hasItem(player, items[resource.tool])) {
    player.sendMessage(resource.noTool);
    return true;
  }
  if (!canHold(player, item)) {
    sayFull(player, resource);
    return true;
  }
  if (object.__gauntletLeft == null) object.__gauntletLeft = resource.harvests;
  const { Animation, Skill } = Shared.core();
  const animation = new Animation(resource.animation[run.mode]);
  if (resource.start) player.sendMessage(resource.start);
  player.performAnimation(animation);
  const origin = player.getLocation();
  let node = object;
  stopGathering(player);
  // The yield clock carries over a re-click or a switch of node: a restart never yields sooner than
  // the running cycle would have (live never yields within 3 ticks of a click, local 1000629 t490).
  stopCooldownClock(player);
  player.__gauntletCooldown = Math.max(player.__gauntletCooldown || 0, FIRST_YIELD_TICKS);
  player.__gauntletGathering = Shared.repeat(player, 1, () => {
    if (run.stage === "ended" || !player.getLocation().equals(origin) || node.__gauntletLeft <= 0) return finish(true);
    if (!canHold(player, item)) {
      player.getPacketSender().sendSound(FULL_SOUND, 1, 0);
      sayFull(player, resource);
      return finish(true);
    }
    if (--player.__gauntletCooldown > 0) return true;
    player.__gauntletCooldown = YIELD_TICKS;
    node.__gauntletLeft--;
    const last = node.__gauntletLeft <= 0;
    if (!last) player.performAnimation(animation);
    player.getInventory().adds(item, 1);
    player.getInventory().refreshItems();
    // The ore, logs and fish trackers count each yield, as outside (local 1000628/1000629).
    if (resource.tracker) Shared.api().emitCustomEvent(resource.tracker, { player, amount: 1 });
    player.sendMessage(resource.gained);
    player.getSkillManager().addExperiences(Skill[resource.skill], resource.xp);
    rollShards(player, items, random);
    playYieldSounds(player, resource);
    if (!last) return true;
    if (resource.sound.spent) player.getPacketSender().sendSound(resource.sound.spent, 1, 0);
    if (resource.spent) player.sendMessage(resource.spent);
    node = replaceObject(run.map, node, node.getId() + 1);
    return finish();
  });
  return true;

  /** `uncounted`: stopped at the top of a tick, before it counted down, so count it here. */
  function finish(uncounted = false) {
    if (uncounted && player.__gauntletCooldown > 0) player.__gauntletCooldown--;
    player.__gauntletGathering = null;
    player.performAnimation(new Animation(-1));
    startCooldownClock(player);
    return false;
  }
}

/** Counts down what is left of the yield cycle once gathering stops, so a quick re-click can't skip it. */
function startCooldownClock(player) {
  stopCooldownClock(player);
  if (!(player.__gauntletCooldown > 0)) return;
  player.__gauntletClock = Shared.repeat(player, 1, () => {
    if (--player.__gauntletCooldown > 0) return true;
    player.__gauntletClock = null;
    return false;
  });
}

function stopCooldownClock(player) {
  player.__gauntletClock?.stop?.();
  player.__gauntletClock = null;
}

function stopGathering(player) {
  if (!player.__gauntletGathering) return;
  player.__gauntletGathering.stop?.();
  player.__gauntletGathering = null;
  startCooldownClock(player);
}

module.exports = {
  RESOURCES, GATHERING, FIRST_YIELD_TICKS, YIELD_TICKS, SHARD_CHANCE, SHARDS, resourceById, spawnSpots, staysConnected, stockRoom, replaceObject, gather, stopGathering,
};
