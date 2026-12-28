"use strict";

/**
 * The Gauntlet's resources: what a room holds when it is lit, and gathering from it.
 *
 * Wiki: deposits, phren roots and linum give 3 each, fishing spots 4, grym roots 1, with no level
 * needed; gathering may also give crystal shards. A spent node turns into its depleted version
 * (the next object id).
 *
 * What a room holds follows live (rsprox 3276, 3285 and 1158: 214 lit rooms of 13 mazes). A room
 * without a demi-boss is one of four kinds, and no recorded room was anything else:
 * - resource: three of one resource and up to two more nodes, no monsters;
 * - weak: three weak monsters and up to two nodes;
 * - strong: two strong monsters and up to two nodes;
 * - mixed: five nodes and up to two rats.
 * A demi-boss room holds its demi-boss and up to two nodes. The counts below are the recorded
 * rooms', used as weights; live's own odds aren't known. Monsters.Gauntlet.js spawns the monsters.
 *
 * Gathering follows live (rsprox captures, docs/gauntlet.md): the start message and animation on
 * arrival, the first yield a tick later and one every 3 ticks after, each with the animation again
 * until the last, which stops it. XP and the shard roll are the Wiki's (each node's page: 10
 * Mining / Woodcutting / Fishing XP, 1 Farming XP, and a 1/3 chance of 10-30 shards a yield).
 */

const Shared = require("./Shared.Gauntlet");
const GauntletMap = require("./Map.Gauntlet");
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

// Recorded rooms, as [count, value] weights.
/** The kind of room by its distance from the Hunllef's (1 beside it, 3 the rim); the inner count leaves out the guaranteed rooms. */
const ROOM_KINDS = {
  1: [[8, "resource"], [14, "weak"], [8, "mixed"]],
  2: [[38, "resource"], [9, "weak"], [12, "strong"], [16, "mixed"]],
  3: [[40, "resource"], [21, "strong"], [3, "mixed"]],
};
/** A resource room's three of a kind, and all a mixed room holds. */
const RESOURCE_ROOM_NODES = 3;
const MIXED_ROOM_NODES = 5;
/** How many more nodes: with a resource room's three, and in a room of monsters or a demi-boss. */
const RESOURCE_ROOM_EXTRAS = [[65, 0], [25, 1], [7, 2]];
const MONSTER_ROOM_NODES = [[34, 0], [39, 1], [17, 2]];
/** What those are: half of them grym roots (56 of 112). In a mixed room a third are (41 of 135). */
const EXTRA_NODES = [[4, "grym"], [1, "deposit"], [1, "roots"], [1, "fishing"], [1, "linum"]];
const MIXED_NODES = [[2, "grym"], [1, "deposit"], [1, "roots"], [1, "fishing"], [1, "linum"]];

/**
 * Where nodes stand: five 2x2 pads in each room template, by its type and chunk Y, as the pad's
 * south-western tile in the unturned room. All 538 recorded nodes stood on them, never two on one:
 * a fishing spot fills its pad, the others stand on any of its four tiles.
 * Only ten corner rooms are recorded, so the last pad of corner 706, the last three of 708 and the last two of 710
 * are ours.
 */
const NODE_PAD_SIZE = 2;
const NODE_PADS = {
  MIDDLE: {
    704: [[2, 2], [2, 12], [7, 5], [12, 2], [12, 12]],
    706: [[2, 2], [2, 12], [8, 11], [12, 2], [12, 12]],
    708: [[2, 2], [2, 12], [10, 6], [12, 2], [12, 12]],
    710: [[2, 12], [4, 12], [9, 5], [12, 10], [12, 12]],
  },
  EDGE: {
    704: [[2, 2], [3, 10], [11, 5], [11, 10], [12, 2]],
    706: [[2, 12], [3, 8], [9, 11], [10, 3], [11, 6]],
    708: [[5, 5], [5, 7], [5, 9], [10, 3], [10, 11]],
    710: [[2, 12], [4, 8], [7, 3], [10, 8], [12, 12]],
  },
  CORNER: {
    704: [[2, 2], [2, 12], [3, 6], [9, 2], [12, 2]],
    706: [[2, 5], [6, 3], [12, 2], [12, 12], [2, 12]],
    708: [[2, 12], [4, 2], [8, 11], [12, 2], [12, 12]],
    710: [[2, 2], [6, 3], [11, 9], [2, 12], [12, 2]],
  },
};

function randomInt(random, min, max) {
  return min + Math.floor(random() * (max - min + 1));
}

/** One value of a [weight, value] list. */
function weighted(random, table) {
  let roll = random() * table.reduce((sum, [weight]) => sum + weight, 0);
  for (const [weight, value] of table) {
    if (roll < weight) return value;
    roll -= weight;
  }
  return table[table.length - 1][1];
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

/** What a room is: its demi-boss's, its guaranteed kind (Map.Gauntlet.js), or by its distance from the Hunllef's room. */
function roomKind(room, random) {
  if (room.demiBoss) return "demi";
  if (room.guarantee) return room.guarantee === "monsters" ? "weak" : "resource";
  const { CENTRE } = GauntletMap;
  return weighted(random, ROOM_KINDS[Math.max(Math.abs(room.gridX - CENTRE), Math.abs(room.gridY - CENTRE))]);
}

/** The nodes a room of that kind gets. */
function roomNodes(room, kind, random) {
  const more = (count, table) => Array.from({ length: count }, () => weighted(random, table));
  if (kind === "mixed") return more(MIXED_ROOM_NODES, MIXED_NODES);
  if (kind !== "resource") return more(weighted(random, MONSTER_ROOM_NODES), EXTRA_NODES);
  const main = room.guarantee ?? GATHERING[randomInt(random, 0, GATHERING.length - 1)];
  return [...Array(RESOURCE_ROOM_NODES).fill(main), ...more(weighted(random, RESOURCE_ROOM_EXTRAS), EXTRA_NODES)];
}

/** The room's five node pads, turned with it. */
function nodePads(room) {
  return NODE_PADS[room.type][room.template.chunkY]
    .map(([x, y]) => GauntletMap.turnSquare({ x, y }, NODE_PAD_SIZE, room.rotation));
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

/** Stocks a newly lit room and settles its kind. Returns what was placed, for tests and the run's records. */
function stockRoom(map, room, random = Math.random) {
  if (room.special || room.stocked) return [];
  room.stocked = true;
  room.kind = roomKind(room, random);
  const pads = shuffle(nodePads(room), random);
  return roomNodes(room, room.kind, random).map((key, i) => {
    const slack = NODE_PAD_SIZE - RESOURCES[key].size;
    const spot = { x: pads[i].x + randomInt(random, 0, slack), y: pads[i].y + randomInt(random, 0, slack) };
    return { key, object: spawnResource(map, room, key, spot, random) };
  });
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
  RESOURCES, GATHERING, FIRST_YIELD_TICKS, YIELD_TICKS, SHARD_CHANCE, SHARDS, resourceById, NODE_PADS, nodePads, stockRoom, replaceObject, gather, stopGathering,
};
