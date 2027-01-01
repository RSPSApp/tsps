"use strict";

const { api, Animation, CacheDefinitions, ChatType, CountdownTask, GameObject, Graphic, Location, RegionManager, TaskManager, Wilderness } = require("./Core.Construction");
const Ids = require("./Ids.Construction");
const Estate = require("./Estate.Construction");
const House = require("./House.Construction");
const Dungeon = require("./Dungeon.Construction");
const Portals = require("./Portals.Construction");
const Menu = require("./Menu.Construction");

// The throne room lever (rsprox captures): Pull plays human_pull_lever and works the room's
// floor trap. A trapdoor opens the 2x2 floor into deserttreasure_pitfall even when nobody is
// standing on it ("The trapdoor opens!"); guests on it hang in desert_comedy_fall, then drop
// into the oubliette. A cage (steel bars, or a magic circle with inviswalls) appears even when
// the floor is empty, and holds anyone standing on it while the owner picks what to do
// ("Release|Cancel" for the steel cage, "Release|Drop into oubliette|Expel from house" for the
// magic cages; the greater cage also offers "Teleport to..."). Release takes the cage off; Drop
// and Expel leave a magic circle up (rsprox.net 2873 ticks 1139-1142, 1207-1209 and 1247-1254;
// 2859 ticks 2269 and 2320). Teleport to... opens menu 187 with (Previous) and the house's
// portal chamber and portal nexus destinations (2859 ticks 2380, 2511 and 3045). The second op
// opens "Challenge mode|PvP challenge mode" while both are off, and ends the active mode on
// the next click (rsprox.net 2877 ticks 183-186 and 470-471, 2860 ticks 128-143).
const PULL_LEVER = Ids.seq("human_pull_lever");
const LEVER_PULL = Ids.seq("poh_lever_pull");
const PITFALL = Ids.loc("deserttreasure_pitfall");
const COMEDY_FALL = Ids.seq("desert_comedy_fall");
const COMEDY_SMOKE = Ids.spotanim("comedy_smoke_fall");
const LAND = Ids.seq("human_fall_from_sky");
const CHALLENGE_SOUND = 2400;
const LEVER_SOUND = 91;
const PIT_SOUND = 2475;
const PIT_SOUND_DELAY = 8;
const LAND_SOUND = 964;
const LAND_SOUNDS = { SPIKES: 959, TENTACLE_POOL: 962, FLAME_PIT: 963 };
const PIT_TICKS = 7;
const FALL_TICKS = 6;
const LAND_TICKS = 3;
const WALL = Ids.loc("poh_inviswall_active");
const EXPEL_SOUND = 984;
const FLOOR_TRAPS = {
  TRAP_TRAPDOOR: { trapdoor: true },
  STEEL_CAGE_TRAP: { steel: true, cage: Ids.loc("poh_cage_throneroom"), sound: 945, options: ["Release", "Cancel"] },
  LESSER_MAGIC_CAGE: { cage: Ids.loc("poh_magic_cage_lesser"), sound: 972, persist: true, options: ["Release", "Drop into oubliette", "Expel from house"] },
  GREATER_MAGIC_CAGE: { cage: Ids.loc("poh_magic_cage_greater"), sound: 934, persist: true, options: ["Release", "Drop into oubliette", "Expel from house", "Teleport to..."] },
};
const OUBLIETTE = "OUBLIETTE";
// Captured world rotations on the 2x2 floor (rsprox.net 2873 tick 1139, 2857 tick 1659).
const WALL_FACE = { "0,0": 2, "1,0": 1, "1,1": 0, "0,1": 3 };
const STEEL_FACE = { "0,0": 0, "1,0": 3, "1,1": 2, "0,1": 1 };

/** house -> { objects: GameObject[], prisoners: Player[], holding: boolean } */
const caged = new WeakMap();
/** house -> open-pit token, so a later Pull can keep the pit and still reset the close. */
const pits = new WeakMap();
/** Players currently hanging over, or dropping into, the oubliette. */
const falling = new WeakSet();

function lever(event) {
  const house = House.houseFor(event.player);
  const furniture = house?.getFurnitureAt(event.location, event.objectId, event.object?.getType() ?? 10);
  if (!furniture || !furniture.buildableKey.endsWith("_LEVER")) return null;
  return { house, room: house.getRoomPositionAt(event.location), furniture };
}

function pull(event) {
  const found = lever(event);
  if (!found) return false;
  const { house, room } = found;
  const player = event.player;
  if (house.owner !== player) {
    player.sendMessage("Only the owner of the house can pull the lever.");
    return true;
  }
  const floor = house.furnitureEntries().filter(entry => sameRoom(entry.position, room) && entry.furniture.hotspotKey === "FLOOR_SPACE");
  const trap = FLOOR_TRAPS[floor[0]?.furniture.buildableKey];
  if (!trap) {
    player.sendMessage("There is no fiendish mechanism for the lever to activate.");
    return true;
  }
  const held = caged.get(house);
  const victims = guestsOn(house, floor);
  if (trap.trapdoor) {
    if (!hasOubliette(house, room)) {
      player.sendMessage("You must build an oubliette below your throne room for the trapdoor to function.");
      return true;
    }
    openTrapdoor(house, room, floor, victims, event.object.getLocation());
    return true;
  }
  activateCage(player, house, room, trap, floor, victims, event.object.getLocation(), held);
  return true;
}

function activateCage(player, house, room, trap, floor, victims, leverAt, held) {
  pullCageLever(house, player, leverAt);
  const objects = held?.objects ?? spawnCage(house, trap, floor);
  const seal = held?.seal ?? objects.seal;
  if (held) {
    for (const object of objects) {
      for (const occupant of house.getPlayers()) occupant.getPacketSender().sendObject(object);
    }
  }
  if (!held?.holding) {
    const at = trap.steel ? leverAt : cageTile(floor);
    for (const occupant of house.getPlayers()) {
      occupant.getPacketSender().sendAreaSound(trap.sound, at.getX(), at.getY(), at.getZ(), 1, 0, 5);
    }
  }
  for (const prisoner of held?.prisoners ?? []) prisoner.getMovementQueue().setBlockMovement(false);
  for (const victim of victims) victim.getMovementQueue().setBlockMovement(true).reset();
  const prisoners = { objects, seal, prisoners: victims, holding: true };
  caged.set(house, prisoners);
  ownerChoice(player, house, room, trap, prisoners);
}

function ownerChoice(player, house, room, trap, held) {
  api.sendMultiChatboxPrompt(player, "Select an option", ...trap.options.flatMap(option => [option, () => {
    const prisoners = held.prisoners.filter(prisoner => prisoner.getPrivateArea() === house);
    const leverAt = roomLever(house, room) ?? player.getLocation();
    // Release, Drop, Expel and a Teleport pick pull the lever again (rsprox.net 2873 ticks
    // 1142 and 1209; 2859 ticks 787, 2269 and 2320; 2857 tick 1899). Drop does that inside
    // openTrapdoor. Teleport to... opens the destination list first; the pull is on the pick
    // (2859 ticks 2380 and 3045). No recording picks Cancel; it only closes the menu.
    if (option === "Cancel") return;
    if (option === "Teleport to...") return teleportMenu(player, house, room, trap, held);
    const dropping = option === "Drop into oubliette" && hasOubliette(house, room);
    if (!dropping) pullCageLever(house, player, leverAt);
    if (option === "Release") return dismiss(house, held);
    if (option === "Drop into oubliette") {
      if (!hasOubliette(house, room)) {
        player.sendMessage("You must build an oubliette below your throne room for the trapdoor to function.");
        return dismiss(house, held);
      }
      freePrisoners(held);
      if (!trap.persist) dismiss(house, held);
      else held.holding = false;
      const floor = house.furnitureEntries().filter(entry => sameRoom(entry.position, room) && entry.furniture.hotspotKey === "FLOOR_SPACE");
      openTrapdoor(house, room, floor, prisoners, leverAt);
    } else if (option === "Expel from house") {
      const at = player.getLocation();
      for (const occupant of house.getPlayers()) {
        occupant.getPacketSender().sendAreaSound(EXPEL_SOUND, at.getX(), at.getY(), at.getZ(), 1, 0, 5);
      }
      freePrisoners(held);
      if (!trap.persist) dismiss(house, held);
      else held.holding = false;
      for (const prisoner of prisoners) house.exitHouse(prisoner, Estate.houseExit(house.save));
    }
  }]));
}

/**
 * Greater magic cage "Teleport to..." (rsprox.net 2859 ticks 2380, 2511 and 3045): menu 187,
 * "(Previous)" reopens the lever menu, a destination pulls the lever, plays 984, takes the
 * circle off and sends anyone still held to that portal landing. Wiki (Greater magic cage,
 * 27 February 2026): destinations are the owner's portal chamber and portal nexus. Wilderness
 * destinations stay on the list, struck through, and a pick says "You can't teleport people to
 * the Wilderness." then "It's not polite." Boat destinations are left off. Recording 2859
 * (April 2025) listed only the two directed portal-chamber portals. The rsprox.net archive has
 * no capture of the Wilderness refusal or of a struck-through cage destination.
 */
function teleportMenu(player, house, room, trap, held) {
  const destinations = cageDestinations(house);
  Menu.openMenu(player, "Teleport to...", ["(Previous)", ...destinations.map(destination => destination.wilderness ? `<str>${destination.title}</str>` : destination.title)], index => {
    if (caged.get(house) !== held) return;
    if (index === 0) return ownerChoice(player, house, room, trap, held);
    const destination = destinations[index - 1];
    if (!destination) return;
    if (destination.wilderness) {
      player.sendMessage("You can't teleport people to the Wilderness.");
      player.sendMessage("It's not polite.");
      return teleportMenu(player, house, room, trap, held);
    }
    const prisoners = held.prisoners.filter(prisoner => prisoner.getPrivateArea() === house);
    const leverAt = roomLever(house, room) ?? player.getLocation();
    pullCageLever(house, player, leverAt);
    for (const occupant of house.getPlayers()) {
      occupant.getPacketSender().sendAreaSound(EXPEL_SOUND, leverAt.getX(), leverAt.getY(), leverAt.getZ(), 1, 0, 5);
    }
    const tile = destination.alternateOf
      ? Portals.landingTile(destination.alternateOf, destination.destination, true)
      : Portals.landingTile(destination.name, destination.destination);
    dismiss(house, held);
    for (const prisoner of prisoners) house.exitHouse(prisoner, tile.clone ? tile.clone() : tile);
  });
}

function cageDestinations(house) {
  const collected = new Map();
  const add = entry => {
    if (!entry?.destination || collected.has(entry.name) || /\bboat\b/.test(entry.name)) return;
    collected.set(entry.name, entry);
  };
  for (const entry of house.furnitureEntries()) {
    if (!entry.furniture.buildableKey?.endsWith("_PORTAL_FRAME")) continue;
    for (const name of entry.furniture.destinations ?? []) {
      const destination = Portals.houseDestinations().find(data => data.name === name);
      if (destination?.destination) add(cageEntry(destination.name, destination.destination));
    }
  }
  const Nexus = require("./Nexus.Construction");
  const nexus = house.furnitureEntries().find(entry => entry.furniture.hotspotKey === "PORTAL_NEXUS");
  if (nexus) {
    const slots = house.owner.getAttribute(Nexus.STATE_ATTRIBUTE)?.slots
      ?? (nexus.furniture.destinations ?? []).map(name => [...Nexus.destinations().values()].find(data => data.spellName === name)?.id).filter(Boolean);
    for (const id of slots) addNexusDestination(add, Nexus, house.owner, id, slots);
    for (const name of nexus.furniture.destinations ?? []) {
      const data = [...Nexus.destinations().values()].find(destination => destination.spellName === name);
      if (data) addNexusDestination(add, Nexus, house.owner, data.id, slots);
    }
  }
  const ordered = [];
  for (const destination of Portals.houseDestinations()) {
    if (collected.has(destination.name)) ordered.push(collected.get(destination.name));
  }
  for (const entry of collected.values()) {
    if (!ordered.includes(entry)) ordered.push(entry);
  }
  return ordered;
}

function addNexusDestination(add, Nexus, owner, id, slots) {
  const data = Nexus.destinations().get(id);
  if (!data?.tile) return;
  add(cageEntry(data.spellName, data.tile, data.name, data.alternateOf));
  if (data.alternate && Nexus.available(owner, data.alternate, slots)) {
    const alternate = Nexus.destinations().get(data.alternate);
    if (alternate?.tile) add(cageEntry(alternate.spellName, alternate.tile, alternate.name, alternate.alternateOf ?? data.spellName));
  }
}

function cageEntry(name, destination, title, alternateOf) {
  return {
    name,
    destination,
    title: title ?? destinationTitle(name),
    alternateOf,
    wilderness: Wilderness.isInLocation(destination),
  };
}

function destinationTitle(name) {
  return name.replace(/ teleport$/, "").replace(/(^| )([a-z])/g, (match, space, letter) => space + letter.toUpperCase());
}

function dismiss(house, held) {
  caged.delete(house);
  for (const object of held.objects) house.removeExtraObject(object);
  unsealCage(house, held.seal);
  freePrisoners(held);
}

function freePrisoners(held) {
  for (const prisoner of held.prisoners) prisoner.getMovementQueue().setBlockMovement(false);
  held.prisoners = [];
}

function pullCageLever(house, player, leverAt) {
  player.performAnimation(new Animation(PULL_LEVER));
  const lever = house.furnitureObjects.find(object => object.getLocation().equals(leverAt));
  for (const occupant of house.getPlayers()) {
    if (lever) occupant.getPacketSender().sendObjectAnimation(lever, new Animation(LEVER_PULL));
  }
}

function roomLever(house, room) {
  return house.furnitureEntries().find(entry => sameRoom(entry.position, room) && entry.furniture.hotspotKey === "LEVER")?.location;
}

function floorSw(floor) {
  return floor.map(entry => entry.location).sort((a, b) => a.getX() - b.getX() || a.getY() - b.getY())[0];
}

function cageTile(floor) {
  return floorSw(floor);
}

function spawnCage(house, trap, floor) {
  const minX = Math.min(...floor.map(entry => entry.furniture.localX));
  const minY = Math.min(...floor.map(entry => entry.furniture.localY));
  const rotation = floor[0].room.rotation;
  const objects = [];
  const add = (id, tile, type, face) => {
    const object = new GameObject(id, tile, type, (face + rotation) & 3, house);
    if (type === 2) RegionManager.addObjectClipping(object);
    house.addExtraObject(object);
    objects.push(object);
  };
  // The client centres a 2x2 loc on its south-west tile, so the magic circle sits on that
  // corner of the floor. Live packets put it on the north-west tile (rsprox.net 2873 tick 1139).
  if (!trap.steel) add(trap.cage, floorSw(floor), 10, 1);
  for (const entry of floor) {
    const key = `${entry.furniture.localX - minX},${entry.furniture.localY - minY}`;
    if (trap.steel) add(trap.cage, entry.location, 10, STEEL_FACE[key] ?? 0);
    add(WALL, entry.location, 2, WALL_FACE[key] ?? 0);
  }
  // Live sends the same four type-2 walls (rsprox.net 2859 tick 2019). Each corner wall
  // blocks only two edges, so one outer edge of every cage tile stays open and a player
  // walks through the circle. Seal every edge whose neighbour is not part of the floor.
  objects.seal = sealCage(house, floor);
  return objects;
}

const CAGE_EDGES = [
  { dx: 0, dy: 1, here: 2, there: 32 },
  { dx: 0, dy: -1, here: 32, there: 2 },
  { dx: 1, dy: 0, here: 8, there: 128 },
  { dx: -1, dy: 0, here: 128, there: 8 },
];

function tileKey(location) {
  return `${location.getX()},${location.getY()},${location.getZ()}`;
}

function sealCage(house, floor) {
  const inside = new Set(floor.map(entry => tileKey(entry.location)));
  const seal = [];
  for (const entry of floor) {
    const at = entry.location;
    for (const edge of CAGE_EDGES) {
      const nx = at.getX() + edge.dx, ny = at.getY() + edge.dy, nz = at.getZ();
      if (inside.has(`${nx},${ny},${nz}`)) continue;
      RegionManager.addClipping(at.getX(), at.getY(), at.getZ(), edge.here, house);
      RegionManager.addClipping(nx, ny, nz, edge.there, house);
      seal.push({ x: at.getX(), y: at.getY(), z: at.getZ(), mask: edge.here }, { x: nx, y: ny, z: nz, mask: edge.there });
    }
  }
  return seal;
}

function unsealCage(house, seal) {
  if (!seal?.length) return;
  const tiles = new Set();
  for (const clip of seal) {
    RegionManager.removeClipping(clip.x, clip.y, clip.z, clip.mask, house);
    tiles.add(`${clip.x},${clip.y},${clip.z}`);
  }
  const near = (object) => {
    const at = object.getLocation?.() ?? object.object?.getLocation?.();
    if (!at) return false;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      if (tiles.has(`${at.getX() + dx},${at.getY() + dy},${at.getZ()}`)) return true;
    }
    return false;
  };
  for (const object of [...(house.furnitureObjects ?? []), ...(house.extraObjects ?? []), ...(house.templateClipObjects ?? [])]) {
    if (near(object)) RegionManager.addObjectClipping(object);
  }
  for (const door of house.visibleDoors ?? []) {
    if (door.object && near(door.object)) RegionManager.addObjectClipping(door.object);
  }
}

function hasOubliette(house, room) {
  const below = house.getRoom({ ...room, plane: room.plane - 1 });
  return room.plane !== 0 && below?.roomKey === OUBLIETTE;
}

function guestsOn(house, floor) {
  return house.getPlayers().filter(other => other !== house.owner && !falling.has(other) && onFloor(house, floor, other.getLocation()));
}

function onFloor(house, floor, at) {
  return floor.some(entry => covers(entry, at, house));
}

function covers(entry, at, house) {
  if (entry.location.getZ() !== at.getZ()) return false;
  const def = CacheDefinitions.getObject(house.furnitureObjectId(entry.room, entry.furniture));
  const width = (entry.face & 1) ? def?.sizeY ?? 1 : def?.sizeX ?? 1;
  const height = (entry.face & 1) ? def?.sizeX ?? 1 : def?.sizeY ?? 1;
  return at.getX() >= entry.location.getX() && at.getX() < entry.location.getX() + width
    && at.getY() >= entry.location.getY() && at.getY() < entry.location.getY() + height;
}

/**
 * Opens the throne-room pit (rsprox.net 2858 ticks 1431-1439 and 2152-2161; 2873 ticks
 * 1142-1151). Empty pulls still swap the floor. Guests on it play the comedy fall, drop
 * six ticks later, and land three ticks after that.
 */
function openTrapdoor(house, room, floor, victims, leverAt) {
  house.owner.sendMessage("The trapdoor opens!");
  pullLever(house, leverAt);
  showPit(house, floor);
  for (const occupant of house.getPlayers()) occupant.getPacketSender().sendSound(PIT_SOUND, 1, PIT_SOUND_DELAY);
  for (const victim of victims) startFall(house, room, victim);
}

function pullLever(house, leverAt) {
  house.owner.performAnimation(new Animation(PULL_LEVER));
  const lever = house.furnitureObjects.find(object => object.getLocation().equals(leverAt));
  for (const occupant of house.getPlayers()) {
    if (lever) occupant.getPacketSender().sendObjectAnimation(lever, new Animation(LEVER_PULL));
    occupant.getPacketSender().sendAreaSound(LEVER_SOUND, leverAt.getX(), leverAt.getY(), leverAt.getZ(), 1, 0, 5);
  }
}

function showPit(house, floor) {
  const token = {};
  pits.set(house, token);
  // The open pit is this visit's look, like costume-room furniture: JSON saves skip a
  // non-enumerable displayObjectId, so a logout or autosave in the 7 ticks cannot keep it.
  for (const entry of floor) {
    Object.defineProperty(entry.furniture, "displayObjectId", { value: PITFALL, writable: true, configurable: true, enumerable: false });
  }
  house.redrawFurniture();
  TaskManager.submit(new CountdownTask(house, PIT_TICKS, () => {
    if (pits.get(house) !== token) return;
    closePit(house, floor);
  }));
}

function closePit(house, floor) {
  pits.delete(house);
  const pieces = floor ?? house.furnitureEntries?.().filter(entry => entry.furniture.hotspotKey === "FLOOR_SPACE") ?? [];
  for (const entry of pieces) {
    if (entry.furniture.displayObjectId === PITFALL) delete entry.furniture.displayObjectId;
  }
  stripSavedPits(house.save);
  if (!house.isDestroyed?.()) house.redrawFurniture();
}

/** Drops a leftover pit loc from a save written before the pit was kept off the furniture. */
function stripSavedPits(save) {
  if (!save?.rooms) return;
  for (const room of save.rooms.flat(2)) {
    if (!room) continue;
    for (const furniture of Object.values(room.furnitureByLocation ?? {})) {
      const shown = Object.getOwnPropertyDescriptor(furniture, "displayObjectId");
      if (shown?.enumerable && furniture.displayObjectId === PITFALL) delete furniture.displayObjectId;
    }
  }
}

/**
 * A player leaving the house is freed if a cage or the trapdoor still holds them. The owner
 * leaving also takes any raised cage off and shuts the pit, so a guest moved out with the
 * house is not left unable to walk, and the next visit draws the floor shut.
 */
/** True while a raised cage or the trapdoor fall still holds this player. */
function holdsPlayer(player) {
  if (falling.has(player)) return true;
  const house = player.getPrivateArea?.();
  const held = house && caged.get(house);
  return !!(held?.prisoners.includes(player));
}

function leftHouse(player, house) {
  if (falling.has(player)) finishFall(player);
  const held = caged.get(house);
  if (held?.prisoners.includes(player)) {
    player.getMovementQueue().setBlockMovement(false);
    held.prisoners = held.prisoners.filter(prisoner => prisoner !== player);
  }
  if (house.owner === player) released(house);
}

function released(house) {
  const held = caged.get(house);
  if (held) dismiss(house, held);
  for (const occupant of house.getPlayers?.() ?? []) {
    if (falling.has(occupant)) finishFall(occupant);
  }
  closePit(house);
}

function startFall(house, room, victim) {
  if (falling.has(victim) || victim.getPrivateArea() !== house) return;
  falling.add(victim);
  victim.getMovementQueue().setBlockMovement(true).reset();
  const begin = () => {
    if (victim.getPrivateArea() !== house || house.isDestroyed()) return finishFall(victim);
    victim.getPacketSender().sendTypedMessage(ChatType.SPAM, "You fall through the trapdoor!");
    victim.performAnimation(new Animation(COMEDY_FALL));
    victim.performGraphic(new Graphic(COMEDY_SMOKE));
    TaskManager.submit(new CountdownTask(victim, FALL_TICKS, () => dropVictim(house, room, victim)));
  };
  if (victim.getMovementQueue().hasPendingWork()) TaskManager.submit(new CountdownTask(victim, 1, begin));
  else begin();
}

function dropVictim(house, room, victim) {
  if (victim.getPrivateArea() !== house || house.isDestroyed() || !hasOubliette(house, room)) return finishFall(victim);
  const at = victim.getLocation();
  victim.moveTo(new Location(at.getX(), at.getY(), at.getZ() - 1));
  TaskManager.submit(new CountdownTask(victim, LAND_TICKS, () => landVictim(house, victim)));
}

function landVictim(house, victim) {
  if (victim.getPrivateArea() === house && !house.isDestroyed()) {
    victim.performAnimation(new Animation(LAND));
    const at = victim.getLocation();
    const floor = house.furnitureEntries().find(entry => entry.location.getZ() === at.getZ()
      && LAND_SOUNDS[entry.furniture.buildableKey] && covers(entry, at, house));
    const extra = LAND_SOUNDS[floor?.furniture.buildableKey] ?? 963;
    for (const occupant of house.getPlayers()) {
      occupant.getPacketSender().sendAreaSound(LAND_SOUND, at.getX(), at.getY(), at.getZ(), 1, 0, 5);
      occupant.getPacketSender().sendAreaSound(extra, at.getX(), at.getY(), at.getZ(), 1, 0, 5);
    }
  }
  finishFall(victim);
}

function finishFall(victim) {
  falling.delete(victim);
  victim.getMovementQueue().setBlockMovement(false);
}

function challengeMode(event) {
  const found = lever(event);
  if (!found) return false;
  const { house } = found;
  const player = event.player;
  if (house.owner !== player) return player.sendMessage("Only the owner of the house can pull the lever."), true;
  if (house.buildingMode) return player.sendMessage("You can't turn challenge mode on when in building mode."), true;
  if (Dungeon.inChallengeMode(house)) return endChallenge(house, player), true;
  api.sendMultiChatboxPrompt(player, "Select an option",
    "Challenge mode", () => startChallenge(house, player, false),
    "PvP challenge mode", () => startChallenge(house, player, true));
  return true;
}

function startChallenge(house, player, pvp) {
  if (house.owner !== player || house.isDestroyed?.() || Dungeon.inChallengeMode(house)) return;
  pullChallengeLever(house, player);
  Dungeon.setChallengeMode(house, true, pvp);
  announceChallenge(house, pvp ? "PvP Challenge mode is on." : "Challenge mode is on.", true);
}

function endChallenge(house, player) {
  pullChallengeLever(house, player);
  Dungeon.setChallengeMode(house, false);
  announceChallenge(house, "Challenge mode has ended.", false);
}

function pullChallengeLever(house, player) {
  player.performAnimation(new Animation(PULL_LEVER));
  const at = player.getLocation();
  for (const occupant of house.getPlayers()) {
    occupant.getPacketSender().sendAreaSound(CHALLENGE_SOUND, at.getX(), at.getY(), at.getZ(), 1, 0, 5);
  }
}

function announceChallenge(house, line, on) {
  // Captured (local rec 1001168, rev 230, ticks 115, 209 and 242; a guest's view; PvP line
  // rsprox.net 2860 tick 143). Ours: every occupant reads them, and an empty treasure has no
  // "Treasure:" line (not recorded). PvP with treasure is not recorded.
  const coins = on ? Dungeon.treasureCoins(house) : 0;
  for (const occupant of house.getPlayers()) {
    occupant.sendMessage(line);
    if (coins > 0) occupant.sendMessage(`Treasure: Coins x ${coins.toLocaleString("en-US")}`);
  }
}

function sameRoom(a, b) {
  return a.x === b.x && a.y === b.y && a.plane === b.plane;
}

function attachThroneRoom(api) {
  api.onObjectInteraction("Lever", { Pull: pull, "Challenge-mode": challengeMode });
}

Object.assign(module.exports, { attachThroneRoom, leftHouse, released, stripSavedPits, holdsPlayer });
