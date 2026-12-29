"use strict";

const {
  api, Animation, CacheDefinitions, CountdownTask, ForceMovement, GameObject, Graphic, HitDamage, HitMask, Item, ItemDefinition,
  Location, Misc, PluginManager, Skill, ItemIdentifiers, DialogueChainBuilder, RegionManager, StatementDialogue, TaskManager, World,
} = require("./Core.Construction");
const Ids = require("./Ids.Construction");
const House = require("./House.Construction");
const Data = require("./Data.Construction");
const Palette = require("./Palette.Construction");

// The house dungeon, oubliette and treasure room. Guard, guardian and trap levels, the treasure
// chest limits and the door odds are the OSRS Wiki's; the trap and hazard damage and the
// challenge-locked door messages are not on the Wiki or in captures and are this server's (the
// unlocked answers are recorded: rsprox 2881 ticks 4220-4273, 2873 ticks 2709-2718). Teleport-trap
// dodge, experience, destination and fail timing follow rsprox.net 2885 and the Wiki Teleport trap
// page (see docs/construction.md).

// Monster furniture is a statue-like loc until challenge or PvP challenge mode is on, then its NPC
// (same gameval name). Building mode always draws the loc.
const MONSTERS = Object.fromEntries(Object.entries({
  SKELETON_GUARD: "poh_skeleton", GUARD_DOG: "poh_guarddog", HOBGOBLIN: "poh_hobgoblin", TROLL_GUARD: "poh_troll",
  HUGE_SPIDER: "poh_giantspider", HELLHOUND: "poh_hellhound", BABY_RED_DRAGON: "poh_babyreddragon",
  KALPHITE_SOLDIER: "poh_kalphite_soldier", STEEL_DRAGON: "poh_steel_dragon", DAGANNOTH: "poh_dagganoth", TOK_XIL: "poh_tok_xil",
  DEMON: "poh_demon", ROCNAR: "poh_oub_monster1", RUNE_DRAGON: "poh_rune_dragon",
}).map(([key, name]) => [key, Ids.npc(name)]));
const GUARDIANS = new Set(["DEMON", "KALPHITE_SOLDIER", "TOK_XIL", "DAGANNOTH", "STEEL_DRAGON", "RUNE_DRAGON"]);
const GUARD_REACH = 4;
const MONSTER_IDS = new Set(Object.values(MONSTERS));
// Live dungeon PvP sets Attack on the same player option the rings use. This client attacks on
// slot 1 and trades on slot 2, so Attack is sent on slot 1.
const PVP_ATTACK_OPTION = 1;
const pvpAttackVisible = new WeakMap();

// Doors: closed leaves and their open locs (left, right); Wiki odds to pick (no lockpick / with
// one) and force, interpolated from level 1 to 99, and the experience for a success.
function openDoors(wood) {
  return [Ids.loc(`poh_dungeon_ldoor_${wood}_open`), Ids.loc(`poh_dungeon_rdoor_${wood}_open`)];
}
const DOORS = {
  OAK_DOOR: { open: openDoors("oak"), pick: [4, 98], lockpick: [24, 98], xp: 10 },
  STEEL_PLATED_DOOR: { open: openDoors("steel"), pick: [2.3, 49.2], lockpick: [21.9, 49.2], xp: 15 },
  MARBLE_DOOR: { open: openDoors("marble"), pick: [1.17, 19.92], lockpick: [20.7, 19.92], xp: 20 },
};
// Oubliette cages: their door locs open the same way, as hard as the doors their metal matches.
function openCage(kind) {
  return Ids.loc(`poh_cage_dungeon_${kind}_door_open`);
}
const CAGES = {
  OAK_CAGE: { open: [openCage("oak")], door: "OAK_DOOR" }, OAK_AND_STEEL_CAGE: { open: [openCage("oak+steel")], door: "STEEL_PLATED_DOOR" },
  STEEL_CAGE: { open: [openCage("steel")], door: "STEEL_PLATED_DOOR" }, SPIKED_CAGE: { open: [openCage("steel+spikes")], door: "MARBLE_DOOR" },
  BONE_CAGE: { open: [openCage("bones")], door: "MARBLE_DOOR" },
};
const LOCKPICK = ItemIdentifiers.LOCKPICK;
const DOOR_OFFSETS = [[-1, 0], [0, 1], [1, 0], [0, -1]];

const TRAPS = new Set(["SPIKE_TRAP", "MAN_TRAP", "TANGLE_VINE", "MARBLE_TRAP", "TELEPORT_TRAP"]);
const TANGLE_TICKS = 8;
// Teleport trap (rsprox.net 2885 rev 230.1 world 367 flags 1: dodge 2857/3912/5064/5069, fail
// 4166-4172). Wiki Teleport trap: 20 Agility XP, jump to either side, oubliette or 20 tiles.
const TELEPORT_DODGE = [12, 82];
const TELEPORT_XP = 20;
const TELEPORT_MISS = Ids.seq("human_spike_trap_miss");
const TELEPORT_SOUND = 2469;
const TELEPORT_FALL = Ids.seq("desert_comedy_fall");
const TELEPORT_SMOKE = Ids.spotanim("comedy_smoke_fall");
const TELEPORT_LAND = Ids.seq("human_fall_from_sky");
const TELEPORT_LAND_SOUND = 964;
const TELEPORT_LAND_EXTRA = { SPIKES: 959, TENTACLE_POOL: 962, FLAME_PIT: 963 };
const TELEPORT_PITFALL = Ids.loc("deserttreasure_pitfall");
const TELEPORT_HIDDEN = Ids.loc("poh_trap_5_hidden");
const TELEPORT_PIT_TICKS = 7;
const TELEPORT_HANG_TICKS = 4;
const TELEPORT_FALLBACK = 20;
const teleportFalling = new WeakSet();
const teleportPits = new WeakMap();
const OUBLIETTE_FLOORS = { SPIKES: [1, 5], TENTACLE_POOL: [1, 3], FLAME_PIT: [2, 8] };
const OUBLIETTE_FLOOR_KEYS = new Set(Object.keys(OUBLIETTE_FLOORS));
const HAZARD_INTERVAL = 4;

// Treasure chests act as one store, as large as the best chest built (Wiki), filled every 5 minutes.
const CHEST_LIMITS = { WOODEN_CRATE: 10000, OAK_CHEST: 20000, TEAK_CHEST: 50000, MAHOGANY_CHEST: 75000, MAGIC_CHEST: 100000 };
const TREASURE_COOLDOWN_MS = 5 * 60 * 1000;
const COINS = ItemIdentifiers.COINS;
// A guest's Open (closed) or Search (open) on a chest, from the user's rsprox capture (local rec
// 1001168, rev 230, ticks 281-300): seq human_lockedchest and synth 2419 on the click; a closed chest
// becomes its open loc for 9 ticks (opening it again or searching doesn't extend that). With treasure
// "In the chest you find N coins!" comes on the same tick and every occupant reads "<name> has reached
// the treasure: Coins x N" on the next; an empty chest says "The prize chest is empty." with emote_cry
// on the next tick.
const OPEN_CHESTS = {
  WOODEN_CRATE: "poh_treasure_openwoodencrate", OAK_CHEST: "poh_treasure_oak_openchest", TEAK_CHEST: "poh_treasure_teak_openchest",
  MAHOGANY_CHEST: "poh_treasure_mag_openchest", MAGIC_CHEST: "poh_treasure_magic_openchest",
};
const OPEN_CHEST_IDS = new Set(Object.values(OPEN_CHESTS).map(name => Ids.loc(name)));
const CHEST_IDS = new Set(["poh_treasure_woodencrate", "poh_treasure_oak_chest", "poh_treasure_teak_chest", "poh_treasure_mag_chest", "poh_treasure_magic_chest"].map(name => Ids.loc(name)));
const OPEN_CHEST_TICKS = 9;
const CHEST_SEQ = Ids.seq("human_lockedchest");
const CHEST_SOUND = 2419;
const CRY_SEQ = Ids.seq("emote_cry");
// Players waiting on an empty chest's "The prize chest is empty." tick: live drops their clicks
// on the chest meanwhile (rec 1001168 tick 296: a Search then gets no seq, synth or line).
// A tick stamp, not a flag, so a cancelled countdown (teleport, logout) can't leave it set.
const emptyPending = new WeakMap();
const waitingOnEmpty = player => emptyPending.get(player) === World.getProcessCycle();

/** house -> { monsters: Map(npc -> entry), dead: Set(furniture), openDoors: Map(key -> objects), challenge, pvp, trapped: Map(player -> tile) } */
const states = new WeakMap();

function stateOf(house) {
  let state = states.get(house);
  if (!state) states.set(house, state = { monsters: new Map(), dead: new Set(), openDoors: new Map(), openChests: new Map(), challenge: false, pvp: false, lastTile: new WeakMap() });
  return state;
}

function say(player, text) {
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text)));
}

function isGuest(house, player) {
  return house.owner !== player;
}

// Monsters

/** Instance.rebuild: guards stay furniture unless challenge or PvP challenge mode is on. */
function refreshMonsters(house) {
  const state = stateOf(house);
  if (house.buildingMode) {
    // An open chest is an extra object: shut it, so a removed room doesn't leave it standing.
    for (const [key, entry] of state.openChests) closeChest(house, key, entry);
    restoreGuardFurniture(house);
    return;
  }
  // Live keeps the statue loc until the lever turns a challenge mode on (rsprox.net 2877 ticks
  // 59 and 186, 2904 tick 2306): the loc goes and the NPC stands in. Ending the mode puts the
  // loc back (2877 tick 471), including a guard that died during the challenge.
  if (!state.challenge) {
    restoreGuardFurniture(house);
    showTeleportTraps(house);
    return;
  }
  hideTeleportTraps(house);
  const spawned = new Set([...state.monsters.values()].map(entry => entry.furniture));
  for (const entry of house.furnitureEntries()) {
    const npcId = MONSTERS[entry.furniture.buildableKey];
    if (!npcId || spawned.has(entry.furniture) || state.dead.has(entry.furniture)) continue;
    // The oubliette's floor space has many placements and the Rocnar's statue stands on only one of them;
    // live has one Rocnar, on the statue's tile (rsprox.net 2874 ticks 1336-1347, rev 230).
    if (house.furnitureObjectId(entry.room, entry.furniture) < 0) continue;
    const npc = PluginManager.spawnNpc({ id: npcId, x: entry.location.getX(), y: entry.location.getY(), z: entry.location.getZ(), wanderRadius: 0 });
    if (!npc) continue;
    npc.__skipDefaultRespawn = true; // back when the house next loads, not inside a closed instance
    house.enter(npc);
    state.monsters.set(npc, entry);
    house.hideFurniture(entry.furniture);
  }
}

function restoreGuardFurniture(house) {
  const state = stateOf(house);
  for (const [npc, entry] of [...state.monsters]) despawn(house, npc, entry);
  for (const furniture of state.dead) house.showFurniture(furniture);
  state.dead.clear();
}

function despawn(house, npc, entry) {
  stateOf(house).monsters.delete(npc);
  if (npc.isRegistered()) {
    house.leave(npc, false);
    PluginManager.removeNpc(npc);
  }
  house.showFurniture(entry.furniture);
}

function monsterDied({ npc }) {
  const house = npc?.getPrivateArea?.();
  const state = house && states.get(house);
  const entry = state?.monsters.get(npc);
  if (!entry) return;
  state.monsters.delete(npc);
  state.dead.add(entry.furniture);
}

function guardianAlive(house, roomPosition) {
  for (const entry of stateOf(house).monsters.values()) {
    if (GUARDIANS.has(entry.furniture.buildableKey) && sameRoom(entry.position, roomPosition)) return true;
  }
  return false;
}

function sameRoom(a, b) {
  return a.x === b.x && a.y === b.y && a.plane === b.plane;
}

// Challenge mode (the throne room lever's second op)

function setChallengeMode(house, on, pvp = false) {
  const state = stateOf(house);
  state.challenge = !!on;
  state.pvp = !!on && !!pvp;
  if (!state.challenge) {
    for (const [npc] of state.monsters) {
      if (npc.isRegistered()) npc.getCombat().reset();
    }
  }
  refreshMonsters(house);
}

function inChallengeMode(house) {
  return states.get(house)?.challenge === true;
}

function inPvpMode(house) {
  return states.get(house)?.pvp === true;
}

function isHouseMonster(npc) {
  return !!npc && MONSTER_IDS.has(npc.getId());
}

/** House.npcAggression: dungeon guards hunt only while a challenge mode is on. */
function npcAggression(house, npc) {
  if (!isHouseMonster(npc)) return null;
  return inChallengeMode(house) ? null : false;
}

/** Live guards attack a combat-126 owner (rsprox.net 2877 ticks 197-198). */
function npcAggressionOverride(house, npc) {
  if (!isHouseMonster(npc) || !inChallengeMode(house)) return null;
  return { aggressive: true, ignoreCombatLevel: true };
}

function underground(house, player) {
  const position = house.getRoomPositionAt(player.getLocation());
  const room = position && house.getRoom(position);
  return !!room && Data.ROOM_BY_KEY.get(room.roomKey)?.basement === true;
}

function canFightUnderground(attacker, target, house) {
  if (!inPvpMode(house) || !attacker?.isPlayer?.() || !target?.isPlayer?.()) return null;
  return underground(house, attacker.getAsPlayer()) && underground(house, target.getAsPlayer()) ? true : null;
}

function syncPvpAttack(player, house) {
  const want = !!house && inPvpMode(house) && underground(house, player);
  const was = pvpAttackVisible.get(player) === true;
  if (was === want) return;
  if (!want) {
    const CombatRings = require("./CombatRings.Construction");
    if (CombatRings.inRing(player)) {
      pvpAttackVisible.delete(player);
      return;
    }
  }
  player.getPacketSender().sendPlayerOption(PVP_ATTACK_OPTION, want ? "Attack" : "", true);
  if (want) pvpAttackVisible.set(player, true);
  else pvpAttackVisible.delete(player);
}

function leftHouse(player) {
  if (teleportFalling.has(player)) finishTeleportFall(player);
  if (!pvpAttackVisible.has(player)) return;
  player.getPacketSender().sendPlayerOption(PVP_ATTACK_OPTION, "", true);
  pvpAttackVisible.delete(player);
}

/** PlayerHouseInstance.process for each occupant: guards, traps and oubliette hazards. */
function processOccupant(player, house) {
  const state = states.get(house);
  syncPvpAttack(player, house);
  if (!state || house.buildingMode) return;
  const at = player.getLocation();
  if (state.challenge) {
    // Wiki (Dungeon): guards attack nearby players. Live: the owner too (2877 ticks 197-198).
    for (const [npc] of state.monsters) {
      if (npc.isRegistered() && !npc.getCombat().getTarget() && npc.getLocation().getZ() === at.getZ()
        && npc.getLocation().getDistance(at) <= GUARD_REACH) npc.getCombat().attack(player);
    }
    if (!teleportFalling.has(player)) {
      const last = state.lastTile.get(player);
      if (!last || !last.equals(at)) {
        state.lastTile.set(player, at.clone());
        const trap = furnitureOn(house, at, TRAPS);
        // Live springs for the owner too (rsprox.net 2885). Other traps still wait for a guest.
        if (trap && (trap.furniture.buildableKey === "TELEPORT_TRAP" || isGuest(house, player))) {
          springTrap(player, house, trap, last, at);
        }
      }
    }
  }
  if (isGuest(house, player) && Misc.getRandom(HAZARD_INTERVAL - 1) === 0) {
    const floor = furnitureOn(house, at, OUBLIETTE_FLOOR_KEYS);
    if (floor) hurt(player, OUBLIETTE_FLOORS[floor.furniture.buildableKey]);
  }
}

function furnitureOn(house, at, keys) {
  return house.furnitureEntries().find(entry => keys.has(entry.furniture.buildableKey) && covers(entry, at, house)) ?? null;
}

function covers(entry, at, house) {
  if (entry.location.getZ() !== at.getZ()) return false;
  const def = CacheDefinitions.getObject(house.furnitureObjectId(entry.room, entry.furniture));
  const width = (entry.face & 1) ? def?.sizeY ?? 1 : def?.sizeX ?? 1;
  const height = (entry.face & 1) ? def?.sizeX ?? 1 : def?.sizeY ?? 1;
  return at.getX() >= entry.location.getX() && at.getX() < entry.location.getX() + width
    && at.getY() >= entry.location.getY() && at.getY() < entry.location.getY() + height;
}

function hurt(player, [min, max]) {
  player.getCombat().getHitQueue().addPendingDamage([new HitDamage(min + Misc.getRandom(max - min), HitMask.RED)]);
}

/** Higher Agility dodges more often (Wiki); the odds are this server's. */
function springTrap(player, house, trap, from, at) {
  const key = trap.furniture.buildableKey;
  if (key === "TELEPORT_TRAP") return springTeleportTrap(player, house, trap, from, at);
  if (Misc.getRandom(199) < player.getSkillManager().getCurrentLevel(Skill.AGILITY)) {
    player.sendMessage("You avoid the trap.");
    return;
  }
  switch (key) {
    case "SPIKE_TRAP":
      hurt(player, [2, 6]);
      if (from) player.moveTo(from);
      player.sendMessage("Spikes shoot out of the floor!");
      break;
    case "MAN_TRAP":
      hurt(player, [9, 12]); // Wiki: 9-12
      player.sendMessage("A trap snaps shut on your leg!");
      break;
    case "TANGLE_VINE":
      player.getMovementQueue().setBlockMovement(true).reset();
      api.getTaskManager().submit(new api.core.CountdownTask(player, TANGLE_TICKS, () => player.getMovementQueue().setBlockMovement(false)));
      player.sendMessage("Vines tangle around your legs!");
      break;
    case "MARBLE_TRAP":
      player.getSkillManager().setCurrentLevel(Skill.AGILITY, Math.max(0, player.getSkillManager().getCurrentLevel(Skill.AGILITY) - 3), true);
      player.sendMessage("A marble block falls on you, leaving you bruised.");
      break;
  }
}

function dodgeChance(level) {
  const [low, high] = TELEPORT_DODGE;
  return (low + (high - low) * (Math.min(99, Math.max(1, level)) - 1) / 98) / 100;
}

function hideTeleportTraps(house) {
  let changed = false;
  for (const entry of house.furnitureEntries()) {
    if (entry.furniture.buildableKey !== "TELEPORT_TRAP") continue;
    if (entry.furniture.displayObjectId === TELEPORT_HIDDEN) continue;
    Object.defineProperty(entry.furniture, "displayObjectId", { value: TELEPORT_HIDDEN, writable: true, configurable: true, enumerable: false });
    changed = true;
  }
  if (changed) house.redrawFurniture();
}

function showTeleportTraps(house) {
  let changed = false;
  for (const entry of house.furnitureEntries()) {
    if (entry.furniture.buildableKey !== "TELEPORT_TRAP") continue;
    if (entry.furniture.displayObjectId == null) continue;
    delete entry.furniture.displayObjectId;
    changed = true;
  }
  if (changed && !house.isDestroyed?.()) house.redrawFurniture();
}

function flashTeleportPit(house, trap, at) {
  const previous = teleportPits.get(trap.furniture);
  if (previous) house.removeExtraObject(previous.object);
  // Live opens the pit only on the tile that was stepped on (2885 ticks 2857 and 5069).
  const drawn = house.furnitureObjects.find(object => object.getLocation().getX() === at.getX()
    && object.getLocation().getY() === at.getY() && object.getLocation().getZ() === at.getZ()
    && (object.getId() === TELEPORT_HIDDEN || object.getId() === Ids.loc("poh_trap_5")));
  const object = new GameObject(TELEPORT_PITFALL, at.clone(), drawn?.getType() ?? 22, drawn?.getFace() ?? 2, house);
  house.addExtraObject(object);
  const token = { object };
  teleportPits.set(trap.furniture, token);
  for (const occupant of house.getPlayers()) {
    occupant.getPacketSender().sendAreaSound(TELEPORT_SOUND, at.getX(), at.getY(), at.getZ(), 1, 0, 5);
  }
  TaskManager.submit(new CountdownTask(house, TELEPORT_PIT_TICKS, () => {
    if (teleportPits.get(trap.furniture) !== token) return;
    teleportPits.delete(trap.furniture);
    if (!house.isDestroyed?.()) house.removeExtraObject(object);
  }));
}

function springTeleportTrap(player, house, trap, from, at) {
  flashTeleportPit(house, trap, at);
  const level = player.getSkillManager().getCurrentLevel(Skill.AGILITY);
  if (Math.random() < dodgeChance(level)) return dodgeTeleportTrap(player, trap, from, at);
  failTeleportTrap(player, house, at);
}

function dodgeTeleportTrap(player, trap, from, at) {
  const sides = teleportSides(trap, at, from);
  const landing = sides[Math.random() < 0.5 ? 0 : 1] ?? sides[0];
  player.getSkillManager().addExperiences(Skill.AGILITY, TELEPORT_XP);
  player.performAnimation(new Animation(TELEPORT_MISS));
  if (!landing) return;
  player.moveTo(landing);
  const opposite = sides.find(side => !side.equals(landing)) ?? at;
  const dx = landing.getX() - at.getX(), dy = landing.getY() - at.getY();
  const direction = dx === 1 ? 1 : dx === -1 ? 3 : dy === 1 ? 0 : 2;
  // Live exactmove starts on the trap and ends on the far side while the player is already on
  // the landing tile (2885 ticks 2857 and 3912).
  const move = new ForceMovement(at.clone(), new Location(opposite.getX() - at.getX(), opposite.getY() - at.getY(), 0), 0, 29, direction, TELEPORT_MISS);
  player.setForceMovement(move);
  TaskManager.submit(new CountdownTask(player, 1, () => {
    if (player.getForceMovement() === move) player.setForceMovement(null);
  }));
}

function teleportSides(trap, at, from) {
  const alongX = from && from.getY() === at.getY() && from.getX() !== at.getX();
  const delta = alongX ? [1, 0] : [0, 1];
  return [
    new Location(at.getX() + delta[0], at.getY() + delta[1], at.getZ()),
    new Location(at.getX() - delta[0], at.getY() - delta[1], at.getZ()),
  ];
}

function failTeleportTrap(player, house, at) {
  if (teleportFalling.has(player)) return;
  teleportFalling.add(player);
  player.getMovementQueue().setBlockMovement(true).reset();
  player.performAnimation(new Animation(TELEPORT_FALL));
  player.performGraphic(new Graphic(TELEPORT_SMOKE));
  TaskManager.submit(new CountdownTask(player, TELEPORT_HANG_TICKS, () => dropTeleportVictim(player, house, at)));
}

function dropTeleportVictim(player, house, at) {
  if (player.getPrivateArea() !== house || house.isDestroyed()) return finishTeleportFall(player);
  const dest = teleportDestination(house, at);
  if (dest) player.moveTo(dest);
  TaskManager.submit(new CountdownTask(player, 1, () => landTeleportVictim(player, house)));
}

function landTeleportVictim(player, house) {
  if (player.getPrivateArea() === house && !house.isDestroyed()) {
    player.performAnimation(new Animation(TELEPORT_LAND));
    const at = player.getLocation();
    const floor = house.furnitureEntries().find(entry => entry.location.getZ() === at.getZ()
      && TELEPORT_LAND_EXTRA[entry.furniture.buildableKey] && covers(entry, at, house));
    const extra = TELEPORT_LAND_EXTRA[floor?.furniture.buildableKey] ?? 963;
    for (const occupant of house.getPlayers()) {
      occupant.getPacketSender().sendAreaSound(TELEPORT_LAND_SOUND, at.getX(), at.getY(), at.getZ(), 1, 0, 5);
      occupant.getPacketSender().sendAreaSound(extra, at.getX(), at.getY(), at.getZ(), 1, 0, 5);
    }
  }
  finishTeleportFall(player);
}

function finishTeleportFall(player) {
  teleportFalling.delete(player);
  player.getMovementQueue().setBlockMovement(false);
}

function teleportDestination(house, at) {
  const oubliette = chosenOubliette(house);
  if (oubliette) return oublietteLanding(house, oubliette);
  return dungeonFallback(house, at);
}

function chosenOubliette(house) {
  const rooms = [];
  for (let plane = 0; plane < 3; plane++) for (let x = 0; x < house.gridSize; x++) for (let y = 0; y < house.gridSize; y++) {
    const position = { plane, x, y };
    if (house.getRoom(position)?.roomKey === "OUBLIETTE") rooms.push(position);
  }
  if (!rooms.length) return null;
  // Wiki Teleport trap: most expensive, then the one built last. Ours: rooms built before the save
  // kept an order count as the oldest, the last in the house grid first.
  const built = position => house.getRoom(position).built ?? 0;
  return rooms.reduce((best, room) => {
    const dearer = oublietteValue(house, room) - oublietteValue(house, best);
    return (dearer || built(room) - built(best)) >= 0 ? room : best;
  });
}

function oublietteValue(house, position) {
  const room = house.getRoom(position);
  let value = Data.ROOM_BY_KEY.get("OUBLIETTE")?.cost ?? 0;
  for (const furniture of Object.values(room?.furnitureByLocation ?? {})) {
    value += furnitureValue(furniture.buildableKey);
  }
  return value;
}

function furnitureValue(key) {
  const buildable = Data.BUILDABLE_BY_KEY.get(key);
  let value = 0;
  for (const material of buildable?.materials ?? []) {
    if (material.itemId === COINS) value += material.amount;
    else if (material.itemId) value += (ItemDefinition.forId(material.itemId)?.getValue() ?? 0) * material.amount;
  }
  return value;
}

function oublietteLanding(house, position) {
  const floors = house.hotspotTiles(position).filter(tile => Data.hotspotIn("OUBLIETTE", tile.id)?.key === OUBLIETTE_FLOOR_SPACE);
  const tile = floors[0];
  if (tile) return new Location(tile.x, tile.y, tile.plane);
  const ladder = house.furnitureEntries().find(entry => sameRoom(entry.position, position));
  return ladder?.location ?? null;
}

function dungeonFallback(house, at) {
  const tiles = [];
  for (let plane = 0; plane < 3; plane++) for (let x = 0; x < house.gridSize; x++) for (let y = 0; y < house.gridSize; y++) {
    const position = { plane, x, y };
    const room = house.getRoom(position);
    if (!room || !Data.ROOM_BY_KEY.get(room.roomKey)?.basement || room.roomKey === "OUBLIETTE") continue;
    for (const tile of roomFloorTiles(house, position)) {
      if (tile.equals(at)) continue;
      if (Math.max(Math.abs(tile.getX() - at.getX()), Math.abs(tile.getY() - at.getY())) > TELEPORT_FALLBACK) continue;
      tiles.push(tile);
    }
  }
  if (!tiles.length) return null;
  return tiles[Misc.getRandom(tiles.length - 1)];
}

function roomFloorTiles(house, position) {
  if (!house.hotspotTiles(position).length) return [];
  const gridOffset = Math.floor((Palette.HOUSE_SCENE_CHUNKS - house.gridSize) / 2);
  const x0 = house.allocation.baseX + (gridOffset + position.x) * 8;
  const y0 = house.allocation.baseY + (gridOffset + position.y) * 8;
  const tiles = [];
  for (let dx = 0; dx < 8; dx++) for (let dy = 0; dy < 8; dy++) {
    tiles.push(new Location(x0 + dx, y0 + dy, position.plane));
  }
  return tiles;
}

// Doors and cage doors

function doorAt(event) {
  const house = House.houseFor(event.player);
  const furniture = house?.getFurnitureAt(event.location, event.objectId, event.object?.getType() ?? 10);
  const door = furniture && (DOORS[furniture.buildableKey] ?? CAGES[furniture.buildableKey]);
  return door ? { house, furniture, cage: CAGES[furniture.buildableKey] !== undefined, door: DOORS[door.door] ?? door, opens: door.open } : null;
}

function plain(location) {
  return { x: location.getX(), y: location.getY(), z: location.getZ() };
}

/** Whether `player` stands on the cage hotspot's footprint: the recorded refusals come from
 * outside it (rsprox 2873: the player answers from the tile south of the cage door). */
function insideCage(house, furniture, at, player) {
  const position = house.getRoomPositionAt(at);
  const room = position && house.getRoom(position);
  if (!room) return false;
  const loc = player.getLocation();
  return house.hotspotTiles(position).some(tile => Data.hotspotIn(room.roomKey, tile.id)?.key === furniture.hotspotKey
    && loc.getX() >= tile.x && loc.getX() < tile.x + tile.width
    && loc.getY() >= tile.y && loc.getY() < tile.y + tile.length);
}

/** The drawn leaves of a door's hotspot in the room at `at`, with their furniture. */
function leavesOf(house, furniture, at) {
  const room = house.getRoomPositionAt(at);
  return house.furnitureObjects.map(object => ({ object, furniture: house.getFurnitureAt(plain(object.getLocation()), object.getId(), object.getType()) }))
    .filter(({ object, furniture: leaf }) => leaf?.hotspotKey === furniture.hotspotKey && sameRoom(house.getRoomPositionAt(plain(object.getLocation())) ?? {}, room));
}

function openDoor(house, furniture, opens, at) {
  const state = stateOf(house);
  const room = house.getRoomPositionAt(at);
  const key = `${room.x}:${room.y}:${room.plane}:${furniture.hotspotKey}`;
  if (state.openDoors.has(key)) return;
  const leaves = leavesOf(house, furniture, at);
  // Each leaf swings out to its outer hinge, as the house's own doors do.
  const opened = leaves.map(({ object }, side) => {
    const face = object.getFace();
    const [dx, dy] = DOOR_OFFSETS[face];
    return new GameObject(opens[Math.min(side, opens.length - 1)], object.getLocation().transform(dx, dy), object.getType(), (face + (side ? 3 : 1)) & 3, house);
  });
  for (const leaf of leaves) house.hideFurniture(leaf.furniture);
  for (const object of opened) house.addExtraObject(object);
  state.openDoors.set(key, { opened, leaves: leaves.map(leaf => leaf.furniture) });
}

function closeDoor(event) {
  const house = House.houseFor(event.player);
  if (!house) return false;
  const state = stateOf(house);
  for (const [key, door] of state.openDoors) {
    if (!door.opened.some(object => object.getId() === event.objectId && object.getLocation().getX() === event.location.x && object.getLocation().getY() === event.location.y)) continue;
    state.openDoors.delete(key);
    for (const object of door.opened) house.removeExtraObject(object);
    for (const leaf of door.leaves) house.showFurniture(leaf);
    return true;
  }
  return false;
}

function locked(house, player) {
  return inChallengeMode(house) && isGuest(house, player);
}

function useDoor(event) {
  const found = doorAt(event);
  if (!found) return false;
  if (locked(found.house, event.player)) {
    event.player.sendMessage("The door is locked.");
    return true;
  }
  openDoor(found.house, found.furniture, found.opens, event.location);
  return true;
}

function chance([low, high], level) {
  return (low + (high - low) * (Math.min(99, level) - 1) / 98) / 100;
}

function breakIn(event, skill) {
  const found = doorAt(event);
  if (!found) return false;
  const player = event.player;
  if (!locked(found.house, player)) {
    // From outside, a cage door refuses both ways outright (rsprox 2873 t2715/t2718); from
    // inside it answers like a plain dungeon door, "The door is not locked.", and swings
    // open (rsprox 2881 t4220 for the plain door).
    if (found.cage && !insideCage(found.house, found.furniture, event.location, player)) {
      player.sendMessage("Why do you want to go in there?");
      return true;
    }
    player.sendMessage("The door is not locked.");
    openDoor(found.house, found.furniture, found.opens, event.location);
    return true;
  }
  const level = player.getSkillManager().getCurrentLevel(skill);
  const odds = skill === Skill.THIEVING && player.getInventory().contains(LOCKPICK) ? found.door.lockpick : found.door.pick;
  const rolled = { player, success: Math.random() < chance(odds, level) };
  if (skill === Skill.THIEVING) PluginManager.emitCustomEvent("thieving:roll", rolled);
  if (!rolled.success) {
    player.sendMessage(skill === Skill.THIEVING ? "You fail to pick the lock." : "You fail to force the door open.");
    return true;
  }
  player.getSkillManager().addExperiences(skill, found.door.xp);
  player.sendMessage(skill === Skill.THIEVING ? "You pick the lock." : "You force the door open.");
  openDoor(found.house, found.furniture, found.opens, event.location);
  return true;
}

function pickLock(event) { return breakIn(event, Skill.THIEVING); }
function force(event) { return breakIn(event, Skill.STRENGTH); }

// Treasure room

function treasureOf(house) {
  return house.save.treasure ??= { coins: 0, addedAt: 0 };
}

/** The coins in the house's treasure chests (the lever's "Treasure:" line). */
function treasureCoins(house) {
  return treasureOf(house).coins;
}

function chestLimit(house) {
  return Math.max(0, ...house.furnitureEntries().map(entry => CHEST_LIMITS[entry.furniture.buildableKey] ?? 0));
}

function isChest(event) {
  const house = House.houseFor(event.player);
  const furniture = house?.getFurnitureAt(event.location, event.objectId, event.object?.getType() ?? 10);
  return furniture && CHEST_LIMITS[furniture.buildableKey] !== undefined
    ? { house, furniture, object: event.object, roomPosition: house.getRoomPositionAt(event.location) } : null;
}

function chestKey(location) {
  return `${location.x}:${location.y}:${location.z}`;
}

/** Shows `chest`'s open loc in place of it for OPEN_CHEST_TICKS; a chest that's already open stays as it is. */
function showOpen(house, chest, location) {
  const state = stateOf(house);
  const key = chestKey(location);
  const closed = chest.object ?? house.furnitureObjects?.find(object => chestKey(plain(object.getLocation())) === key && CHEST_IDS.has(object.getId()));
  if (state.openChests.has(key) || !closed) return;
  const opened = new GameObject(Ids.loc(OPEN_CHESTS[chest.furniture.buildableKey]), closed.getLocation().clone(), closed.getType(), closed.getFace(), house);
  house.hideFurniture(chest.furniture);
  // The open loc is as solid as the closed one (hideFurniture took the closed one's clipping away);
  // removeExtraObject takes this off again.
  RegionManager.addObjectClipping(opened);
  house.addExtraObject(opened);
  const entry = { opened, chest: { ...chest, object: opened } };
  state.openChests.set(key, entry);
  TaskManager.submit(new CountdownTask(house, OPEN_CHEST_TICKS, () => closeChest(house, key, entry)));
}

function closeChest(house, key, entry) {
  const state = states.get(house);
  if (state?.openChests.get(key) !== entry) return;
  state.openChests.delete(key);
  if (house.isDestroyed?.()) return;
  house.removeExtraObject(entry.opened);
  house.showFurniture(entry.chest.furniture);
}

/** The open chest an event's Search is on, as isChest gives a closed one. */
function openChestAt(event) {
  if (!OPEN_CHEST_IDS.has(event.objectId)) return null;
  const house = House.houseFor(event.player);
  const entry = house && states.get(house)?.openChests.get(chestKey(event.location));
  return entry && entry.opened.getId() === event.objectId ? entry.chest : null;
}

function openChest(event) {
  const chest = isChest(event);
  if (!chest) return false;
  if (waitingOnEmpty(event.player)) return true;
  const { house } = chest;
  const player = event.player;
  if (!isGuest(house, player)) return ownerOpens(house, player, () => showOpen(house, chest, event.location));
  if (!guestMayOpen(house, player, chest)) return true;
  return takeTreasure(player, house, () => showOpen(house, chest, event.location));
}

function searchChest(event) {
  const chest = openChestAt(event);
  if (!chest) return false;
  if (waitingOnEmpty(event.player)) return true;
  const player = event.player;
  // Ours: the owner's Search on an open chest answers as the owner's Open does (no Search recorded).
  if (!isGuest(chest.house, player)) return ownerOpens(chest.house, player);
  if (!guestMayOpen(chest.house, player, chest)) return true;
  return takeTreasure(player, chest.house, () => {});
}

/** The owner's Open outside challenge mode opens the chest too (rsprox.net recs 2902 tick 937, 2904 tick 60). */
function ownerOpens(house, player, open = () => {}) {
  if (inChallengeMode(house)) return player.sendMessage("Only guests can open the chest when the house is in challenge mode."), true;
  say(player, `Amount of treasure: <col=ff0000>${treasureOf(house).coins.toLocaleString("en-US")}</col>`);
  open();
  return true;
}

function guestMayOpen(house, player, chest) {
  if (!inChallengeMode(house)) return player.sendMessage("Guests can only open the chest when the house is in challenge mode."), false;
  if (guardianAlive(house, chest.roomPosition)) return player.sendMessage("You must defeat the guardian before you can open the chest."), false;
  return true;
}

function takeTreasure(player, house, open) {
  const treasure = treasureOf(house);
  let coins = 0;
  if (treasure.coins > 0) {
    // Only what the inventory can hold leaves the chest: the rest stays for the next guest (it was zeroed and lost).
    coins = player.getInventory().getAddableAmount(new Item(COINS, treasure.coins));
    if (coins <= 0) return player.getInventory().full(), true;
    if (!House.canSaveBoth(house, player)) return player.sendMessage("The treasure could not be taken. It stays in the chest."), true; // Ours
    treasure.coins -= coins;
    player.getInventory().adds(COINS, coins);
    House.saveHouse(house, player);
    player.sendMessage(`In the chest you find ${coins.toLocaleString("en-US")} coins!`);
  }
  player.performAnimation(new Animation(CHEST_SEQ));
  player.getPacketSender().sendSound(CHEST_SOUND, 0, 0);
  open();
  if (coins <= 0) emptyPending.set(player, World.getProcessCycle() + 1);
  const name = player.getDisplayName();
  // The broadcast is the house's, so it still goes out when the looter logs out on the take tick.
  TaskManager.submit(new CountdownTask(coins > 0 ? house : player, 1, () => {
    if (coins > 0) {
      for (const occupant of house.getPlayers?.() ?? [player]) occupant.sendMessage(`${name} has reached the treasure: Coins x ${coins.toLocaleString("en-US")}`);
      return;
    }
    player.sendMessage("The prize chest is empty.");
    player.performAnimation(new Animation(CRY_SEQ));
  }));
  return true;
}

function coinsOnChest(event) {
  if (event.itemId !== COINS) return;
  // The owner's Open swaps in the open loc for 9 ticks; coins still go in on it (ours: none recorded).
  const chest = isChest(event) ?? openChestAt(event);
  if (!chest) return;
  event.handled = true;
  const { house } = chest;
  const player = event.player;
  if (isGuest(house, player)) return player.sendMessage("Only the house owner can add treasure.");
  const treasure = treasureOf(house);
  const wait = treasure.addedAt + TREASURE_COOLDOWN_MS - Date.now();
  if (wait > 0) return player.sendMessage(`You can add more treasure in ${Math.ceil(wait / 60000)} minutes.`);
  const space = chestLimit(house) - treasure.coins;
  const amount = Math.min(space, player.getInventory().getAmount(COINS));
  if (amount <= 0) return player.sendMessage("Your treasure chests can't hold any more coins.");
  player.getInventory().delete(COINS, amount);
  treasure.coins += amount;
  treasure.addedAt = Date.now();
  House.saveHouse(house);
  player.sendMessage(`You add ${amount.toLocaleString("en-US")} coins to your treasure.`);
}

// The oubliette floor sits inside the cage, so the cage's Build-in reaches it: the floor space's
// build menu (Spikes, Tentacle pool, Flame pit, Rocnar), or with one built "Select an option" /
// "Remove the contents of the oubliette|Never mind", then the usual "Really remove it?" (rsprox.net
// recs 2872 ticks 176 and 196, 2873, 2877; rev 230). Outside building mode it does nothing (ours).
const OUBLIETTE_FLOOR_SPACE = "OUBLIETTE_FLOOR_SPACE";

/** The oubliette floor space in the room at `location`, as a build target, with what's built on it. */
function oublietteFloor(house, location) {
  const position = house.getRoomPositionAt(location);
  const room = position ? house.getRoom(position) : null;
  const placement = room ? house.hotspotPlacements(room.roomKey, OUBLIETTE_FLOOR_SPACE)[0] : null;
  if (!placement) return null;
  const target = { position, hotspotKey: OUBLIETTE_FLOOR_SPACE, sourceObjectId: placement.id,
    localX: placement.localX, localY: placement.localY, type: placement.type, face: placement.face };
  // A tile of the floor that draws the built piece's loc (the Remove matches on it).
  const built = house.furnitureEntries().map(entry => ({ ...entry, objectId: house.furnitureObjectId(entry.room, entry.furniture) }))
    .find(entry => entry.furniture.hotspotKey === OUBLIETTE_FLOOR_SPACE && entry.objectId >= 0
      && entry.position.plane === position.plane && entry.position.x === position.x && entry.position.y === position.y);
  return { target, built };
}

function buildInCage(event) {
  const player = event.player;
  const house = House.houseFor(player);
  if (!house || !House.isBuildingMode(player)) return;
  const floor = oublietteFloor(house, event.location);
  if (!floor) return;
  event.handled = true;
  if (!floor.built) return House.chooseFurniture(player, house, floor.target);
  const { furniture, location, objectId } = floor.built;
  api.sendMultiChatboxPrompt(player, "Select an option", "Remove the contents of the oubliette",
    () => House.removeFurniturePrompt(player, house, location, objectId, furniture.type), "Never mind", () => {});
}

function attachDungeon(api) {
  api.onObjectInteraction("Door", { Open: useDoor, Close: closeDoor, "Pick-lock": pickLock, Force: force });
  api.onObjectInteraction("Cage", { "Build-in": buildInCage });
  for (const name of ["Wooden crate", "Oak chest", "Teak chest", "Mahogany chest", "Magic chest"]) api.onObjectInteraction(name, { Open: openChest, Search: searchChest });
  api.onItemOnObject(coinsOnChest);
  api.onNpcDeath(monsterDied);
}

Object.assign(module.exports, {
  attachDungeon, refreshMonsters, processOccupant, setChallengeMode, inChallengeMode, inPvpMode,
  npcAggression, npcAggressionOverride, canFightUnderground, leftHouse, isGuest, openChest, searchChest, treasureCoins,
});
