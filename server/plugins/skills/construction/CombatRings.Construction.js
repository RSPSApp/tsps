"use strict";

const { api, Animation, CombatType, Equipment, EquipPacketListener, ForceMovement, ForceMovementTask, Location, Skill, Task, TaskManager } = require("./Core.Construction");
const Ids = require("./Ids.Construction");
const House = require("./House.Construction");

// Combat room rings (rsprox.net 2770-2773, rev 229.1, world 367; Wiki): Climb-over on the ropes
// plays human_get_over_combatring_nogloves (redgloves/bluegloves when those gloves are worn) with
// sequence delay 30 and an exactmove of delays 30/69 onto the tile across. The player faces that
// jump first when they are not already facing it (rsprox.net 2770 ticks 8112-8113; 2772 ticks
// 1243-1244). Exactmove angles: east 1536, west 512, north 1024, south 0 (2770 ticks 2035 and
// 8198; 2772 ticks 1244 and 1253). The boxing ring refuses
// "You can't wear weapons or armour in the boxing ring (except boxing gloves)." on the way in and
// "You can't equip any item other than the boxing gloves in the boxing ring." once inside. The
// fencing ring refuses "You can't wear any armour in the fencing ring." The combat ring takes
// anything and refuses a teleport with "You can't teleport while in a combat ring." Players inside
// the same ring can fight. A death on the balance beam (2773 ticks 8616-8623) stays in the house:
// hitpoints stay 0, sequence 836 is not played, and seven ticks later "Oh dear, you are dead!"
// and jingle 90 land with a teleport off the beam, stats restored and the pugel taken off. A
// death on a combat-ring mat plays the ordinary human_death 836 (manual play) and otherwise
// uses that same stay in the house, without the beam's pugel and landing tile. Racks offer "What do you want to take?" with gloves, "Wooden sword",
// shield and the pugel by tier. The balance beam: "Climbing on to beam." (balance_beam_getup,
// wields the pugel: "You must have a pugel stick to fight on the balance beam.", "You must free
// your hands so you can wield the pugel stick.") only at an end ("You should get on the balance
// beam at one end."), and Get-down plays balance_beam_jumpoff and takes the pugel off. Pugel
// blows knock the other player off instead of hurting; how often, and the knock-off messages,
// are this server's.
const RED_GLOVES = Ids.obj("poh_boxing_gloves_red");
const BLUE_GLOVES = Ids.obj("poh_boxing_gloves_blue");
const WOODEN_SWORD = Ids.obj("poh_wooden_sword");
const WOODEN_SHIELD = Ids.obj("poh_wooden_shield");
const PUGEL = Ids.obj("poh_pugel");
const HOUSE_ONLY_ITEMS = [RED_GLOVES, BLUE_GLOVES, WOODEN_SWORD, WOODEN_SHIELD, PUGEL];
const CLIMB = {
  none: Ids.seq("human_get_over_combatring_nogloves"), [RED_GLOVES]: Ids.seq("human_get_over_combatring_redgloves"),
  [BLUE_GLOVES]: Ids.seq("human_get_over_combatring_bluegloves"),
};
const BEAM_GET_UP = Ids.seq("balance_beam_getup");
const BEAM_FALL_OFF = Ids.seq("balance_beam_falloff");
const BEAM_JUMP_OFF = Ids.seq("balance_beam_jumpoff");
const HUMAN_DEATH = Ids.seq("human_death");
const KNOCK_OFF_CHANCE = 1 / 3;
const BEAM_REACH = 3; // end to end
// Each ring's rope (or barrier) locs and the locs of the tiles inside it.
const RINGS = {
  BOXING_RING: {
    ropes: ["poh_boxing_ringwall_white", "poh_boxing_ringwall_corner", "poh_boxing_ringwall_red", "poh_boxing_ringwall_blue"].map(Ids.loc),
    inside: ["poh_boxing_ring_mat_corner", "poh_boxing_ring_mat_middle", "poh_boxing_ring_mat_side"].map(Ids.loc), rule: "boxing",
  },
  FENCING_RING: {
    ropes: [Ids.loc("poh_fencing_ringwall")],
    inside: ["poh_fencing_ring_mat_side", "poh_fencing_ring_mat_corner", "poh_fencing_ring_mat_middle"].map(Ids.loc), rule: "fencing",
  },
  COMBAT_RING: { ropes: [Ids.loc("poh_combat_ringwall")], inside: ["poh_combat_mat_corner", "poh_combat_mat_side", "poh_combat_mat_middle"].map(Ids.loc) },
  RANGING_PEDESTALS: { ropes: [Ids.loc("poh_magic_circle_wall")], inside: [Ids.loc("poh_magic_circle_mat")] },
};
const BEAM_ENDS = [Ids.loc("poh_balancebeam_endl"), Ids.loc("poh_balancebeam_endr")];
const BEAM_MIDDLE = Ids.loc("poh_balancebeam_middle");
const RACKS = {
  GLOVE_RACK: [["Red boxing gloves", RED_GLOVES], ["Blue boxing gloves", BLUE_GLOVES]],
  WEAPONS_RACK: [["Red boxing gloves", RED_GLOVES], ["Blue boxing gloves", BLUE_GLOVES], ["Wooden sword", WOODEN_SWORD], ["Wooden shield", WOODEN_SHIELD]],
  EXTRA_WEAPONS_RACK: [["Red boxing gloves", RED_GLOVES], ["Blue boxing gloves", BLUE_GLOVES], ["Wooden sword", WOODEN_SWORD], ["Wooden shield", WOODEN_SHIELD], ["Pugel stick", PUGEL]],
};
const BOXING_GLOVES = new Set([RED_GLOVES, BLUE_GLOVES]);
const CLIMB_DELAY = 30, CLIMB_LAND = 69;
const pendingClimbs = new WeakMap();

const tileKey = (x, y, z) => `${x},${y},${z}`;

/** The ring a drawn loc belongs to, by id. */
function ringOfLoc(id) {
  return Object.values(RINGS).find(ring => ring.ropes.includes(id) || ring.inside.includes(id)) ?? null;
}

/** Tiles inside rings and on the beam, each with the ring (or "beam") they belong to. */
function fightTiles(house) {
  const tiles = new Map();
  for (const object of house.furnitureObjects) {
    const at = object.getLocation();
    const ring = ringOfLoc(object.getId());
    if (ring?.inside.includes(object.getId())) tiles.set(tileKey(at.getX(), at.getY(), at.getZ()), { ring, room: house.getRoomPositionAt({ x: at.getX(), y: at.getY(), z: at.getZ() }) });
    if (BEAM_ENDS.includes(object.getId()) || object.getId() === BEAM_MIDDLE) tiles.set(tileKey(at.getX(), at.getY(), at.getZ()), { ring: "beam", room: house.getRoomPositionAt({ x: at.getX(), y: at.getY(), z: at.getZ() }) });
  }
  return tiles;
}

function fightTileOf(house, player) {
  return fightTileAt(house, player.getLocation());
}

/** The ring or beam on this tile, or null. A guest landing skips these tiles. */
function fightTileAt(house, location) {
  return fightTiles(house).get(tileKey(location.getX(), location.getY(), location.getZ())) ?? null;
}

function sameFight(a, b) {
  return a && b && a.ring === b.ring && a.room?.x === b.room?.x && a.room?.y === b.room?.y && a.room?.plane === b.room?.plane;
}

function worn(player) {
  return player.getEquipment().getItems().map((item, slot) => ({ id: item?.getId?.() ?? -1, slot })).filter(item => item.id > 0);
}

function allowedIn(player, rule) {
  if (rule === "boxing" && worn(player).some(item => item.id !== RED_GLOVES && item.id !== BLUE_GLOVES)) {
    player.sendMessage("You can't wear weapons or armour in the boxing ring (except boxing gloves).");
    return false;
  }
  if (rule === "fencing" && worn(player).some(item => item.slot !== Equipment.WEAPON_SLOT && item.slot !== Equipment.AMMUNITION_SLOT)) {
    player.sendMessage("You can't wear any armour in the fencing ring.");
    return false;
  }
  return true;
}

function climbOver(event) {
  const player = event.player;
  const house = House.houseFor(player);
  const ring = house && ringOfLoc(event.objectId);
  if (!ring || !ring.ropes.includes(event.objectId)) return false;
  const tiles = fightTiles(house);
  const here = player.getLocation();
  const inside = tiles.get(tileKey(here.getX(), here.getY(), here.getZ()))?.ring === ring;
  const { x, y, z } = event.location;
  let to;
  if (inside) {
    to = new Location(x, y, z);
  } else {
    const steps = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
    const step = steps.find(([dx, dy]) => tiles.get(tileKey(x + dx, y + dy, z))?.ring === ring);
    if (!step) return true;
    if (!allowedIn(player, ring.rule)) return true;
    to = new Location(x + step[0], y + step[1], z);
  }
  if (pendingClimbs.has(player) || player.getForceMovement()) return true;
  const dx = to.getX() - here.getX(), dy = to.getY() - here.getY();
  const angle = climbAngle(dx, dy);
  // Face the ring on this tick and jump on the next (rsprox.net 2770 ticks 8112-8113 face 1536,
  // then climb east; 2772 ticks 1243-1244 face 1024, then climb north). The click can already
  // turn the player toward the rope, so the jump still waits a tick for that face to show.
  const [fx, fy] = faceStep(angle);
  player.getMovementQueue().reset();
  player.forcePositionToFace(here.clone().add(fx, fy));
  const pending = { x: here.getX(), y: here.getY(), z: here.getZ(), to, inside };
  pendingClimbs.set(player, pending);
  TaskManager.submit(new RingClimbTask(player, pending));
  return true;
}

function beginClimb(player, to, inside) {
  const gloves = player.getEquipment().getItems()[Equipment.WEAPON_SLOT]?.getId?.();
  const seq = CLIMB[gloves] ?? CLIMB.none;
  const from = player.getLocation().clone();
  const dx = to.getX() - from.getX(), dy = to.getY() - from.getY();
  player.moveTo(to);
  syncAttack(player);
  player.performAnimation(new Animation(seq, CLIMB_DELAY));
  const movement = new ForceMovement(from, new Location(dx, dy, 0), CLIMB_DELAY, CLIMB_LAND, climbAngle(dx, dy), seq);
  player.setForceMovement(movement);
  TaskManager.submit(new ForceMovementTask(player, 1, movement));
  // Wiki (Burn): leaving a POH combat ring removes burns.
  if (inside) api.emitCustomEvent("combat:clear-burn", { target: player });
  return true;
}

class RingClimbTask extends Task {
  constructor(player, pending) {
    super(1, player, false);
    this.player = player;
    this.pending = pending;
  }
  execute() {
    const { player, pending } = this;
    this.stop();
    if (pendingClimbs.get(player) !== pending) return;
    pendingClimbs.delete(player);
    const here = player.getLocation();
    if (here.getX() !== pending.x || here.getY() !== pending.y || here.getZ() !== pending.z) return;
    if (!House.houseFor(player) || player.getForceMovement()) return;
    beginClimb(player, pending.to, pending.inside);
  }
}

/**
 * Live exactmove angle, passed through PlayerSession when it is not a direction index:
 * east 1536, west 512, north 1024, south 0 (rsprox.net 2770 ticks 2035 and 8198; 2772 ticks
 * 1244 and 1253). A corner step with an east or west part uses that side's angle
 * (2772 tick 3732, (2009, 5734) to (2010, 5733), angle 1536).
 * PlayerSession sends a stored direction 0 as north 1024. South's live angle is 0, which
 * that table stores at index 2, the same remap house chairs already use.
 */
function climbAngle(dx, dy) {
  if (dx > 0) return 1536;
  if (dx < 0) return 512;
  if (dy > 0) return 1024;
  if (dy < 0) return 2;
  return 2;
}

function faceStep(angle) {
  if (angle === 1536) return [1, 0];
  if (angle === 512) return [-1, 0];
  if (angle === 1024) return [0, 1];
  return [0, -1];
}

/** Instance.canAttack: players in the same ring, or both on the beam, may fight. */
function canFight(attacker, target, house) {
  if (!attacker?.isPlayer?.() || !target?.isPlayer?.()) return null;
  const a = fightTileOf(house, attacker.getAsPlayer());
  const b = fightTileOf(house, target.getAsPlayer());
  return a || b ? sameFight(a, b) : null;
}

// rsprox.net 2773 tick 8616 hitpoints 0, tick 8623 the respawn: seven ticks, the same wait as an
// ordinary death (rsprox 2508 ticks 1705 and 1712). The beam capture never sends sequence 836.
// A combat-ring death plays human_death three ticks after 0 hitpoints, as an ordinary death does
// (rsprox.net 426 tick 1131, three ticks after tick 1128).
const RING_DEATH_TICKS = 7;
const RING_DEATH_ANIM_TICK = 3;
const ringDeaths = new WeakMap();

/**
 * onPlayerBeforeDeath: a death on a ring or the beam stays in the house. The Wiki counts it as a
 * death in the house (Player-owned house), so "player:died" is told once the respawn has healed
 * them. The ordinary death task is not started. A ring death still plays human_death; the beam
 * death does not, matching rsprox.net 2773.
 */
function beatenInRing(event) {
  const player = event.player;
  const house = House.houseFor(player);
  const fight = house && fightTileOf(house, player);
  if (!fight) return;
  event.preventDeath = true;
  if (ringDeaths.has(player)) return;
  const death = {
    house, fight, from: player.getLocation().clone(),
    killer: player.getCombat().getKiller?.(false) ?? null,
    ticks: 0, done: false,
  };
  ringDeaths.set(player, death);
  player.getCombat().reset();
  player.getCombat().setUnderAttack(null);
  player.setFollowing(null);
  player.getMovementQueue().setBlockMovement(true).reset();
  player.setUntargetable(true);
  TaskManager.submit(new RingDeathTask(player, death));
}

class RingDeathTask extends Task {
  constructor(player, death) {
    super(1, player, false);
    this.player = player;
    this.death = death;
  }
  execute() {
    const { player, death } = this;
    if (death.done) { this.stop(); return; }
    if (House.houseFor(player) !== death.house) {
      finishRingDeath(player, death, false);
      this.stop();
      return;
    }
    death.ticks++;
    if (death.ticks === RING_DEATH_ANIM_TICK && death.fight.ring !== "beam") {
      player.performAnimation(new Animation(HUMAN_DEATH));
    }
    if (death.ticks < RING_DEATH_TICKS) return;
    finishRingDeath(player, death, true);
    this.stop();
  }
}

/** The respawn tick of rsprox.net 2773 tick 8623, kept to what that capture shows. */
function finishRingDeath(player, death, inHouse) {
  if (death.done) return;
  death.done = true;
  ringDeaths.delete(player);
  player.getMovementQueue().setBlockMovement(false);
  player.setUntargetable(false);
  for (const skill of Skill.values()) {
    player.getSkillManager().setCurrentLevel(skill, player.getSkillManager().getRestingLevel(skill), true);
  }
  player.performAnimation(new Animation(65535));
  if (inHouse && death.fight.ring === "beam"
    && player.getEquipment().getItems()[Equipment.WEAPON_SLOT]?.getId?.() === PUGEL) {
    EquipPacketListener.unequip(player, Equipment.WEAPON_SLOT);
  }
  if (inHouse) {
    player.sendMessage("Oh dear, you are dead!");
    player.getPacketSender().sendJingle(90);
    player.moveTo(outsideOf(death.house, death.from));
    syncAttack(player);
    api.emitCustomEvent("combat:clear-burn", { target: player });
  }
  api.emitCustomEvent("player:died", { player, killer: death.killer, itemsLost: false, area: death.house });
}

/** The nearest tile beyond the ring's ropes. */
function outsideOf(house, at) {
  const tiles = fightTiles(house);
  for (let radius = 1; radius < 7; radius++) {
    for (let dx = -radius; dx <= radius; dx++) for (let dy = -radius; dy <= radius; dy++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== radius) continue;
      const x = at.getX() + dx, y = at.getY() + dy;
      if (tiles.has(tileKey(x, y, at.getZ()))) continue;
      const near = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([sx, sy]) => tiles.has(tileKey(x + sx, y + sy, at.getZ())));
      if (!near) return new Location(x, y, at.getZ());
    }
  }
  return at;
}

function searchRack(event) {
  const player = event.player;
  const house = House.houseFor(player);
  const furniture = house?.getFurnitureAt(event.location, event.objectId, event.object?.getType() ?? 10);
  const items = furniture && RACKS[furniture.buildableKey];
  if (!items) return false;
  api.sendMultiChatboxPrompt(player, "What do you want to take?", ...items.flatMap(([label, itemId]) => [label, () => {
    if (player.getInventory().getFreeSlots() === 0) return player.sendMessage("You don't have enough inventory space.");
    player.getInventory().adds(itemId, 1);
  }]));
  return true;
}

function standOnBeam(event) {
  const player = event.player;
  if (!House.houseFor(player)) return false;
  if (event.objectId === BEAM_MIDDLE) return player.sendMessage("You should get on the balance beam at one end."), true;
  const items = player.getEquipment().getItems();
  const wielded = items[Equipment.WEAPON_SLOT]?.getId?.() === PUGEL;
  if (!wielded && !player.getInventory().contains(PUGEL)) {
    player.sendMessage("You must have a pugel stick to fight on the balance beam.");
    return true;
  }
  const hands = [Equipment.WEAPON_SLOT, Equipment.SHIELD_SLOT].some(slot => (items[slot]?.getId?.() ?? -1) > 0);
  if (!wielded && hands) {
    player.sendMessage("You must free your hands so you can wield the pugel stick.");
    return true;
  }
  player.sendMessage("Climbing on to beam.");
  if (!wielded) EquipPacketListener.equip(player, PUGEL, player.getInventory().getSlotForItemId(PUGEL), player.getInventory().constructor.INTERFACE_ID);
  player.performAnimation(new Animation(BEAM_GET_UP));
  player.moveTo(new Location(event.location.x, event.location.y, event.location.z));
  return true;
}

function offBeam(player, house, animation) {
  player.performAnimation(new Animation(animation));
  player.getCombat().reset();
  if (player.getEquipment().getItems()[Equipment.WEAPON_SLOT]?.getId?.() === PUGEL) EquipPacketListener.unequip(player, Equipment.WEAPON_SLOT);
  player.moveTo(outsideOf(house, player.getLocation()));
}

/**
 * onObjectRoute: the beam is fenced off by invisible walls, so Stand-on walks to the tile past
 * its end, and the beam's other options act from where the player stands on it.
 */
function routeToBeam(event) {
  if (!BEAM_ENDS.includes(event.objectId) && event.objectId !== BEAM_MIDDLE) return;
  const house = House.houseFor(event.player);
  if (!house) return;
  const at = event.object.getLocation();
  const x = at.getX(), y = at.getY(), z = at.getZ();
  if (!BEAM_ENDS.includes(event.objectId) || fightTileOf(house, event.player)) {
    const here = event.player.getLocation();
    event.destination = { x: here.getX(), y: here.getY(), z: here.getZ() };
    return;
  }
  const tiles = fightTiles(house);
  const step = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([dx, dy]) => tiles.has(tileKey(x + dx, y + dy, z)));
  if (step) event.destination = { x: x - step[0], y: y - step[1], z };
}

function getDown(event) {
  const house = House.houseFor(event.player);
  if (!house || !fightTileOf(house, event.player)) return false;
  offBeam(event.player, house, BEAM_JUMP_OFF);
  return true;
}

/** onCombatHitDamage: pugel blows on the beam don't hurt; a landed one may knock the other off. */
function pugelBlow(event) {
  const { attacker, target } = event;
  if (!attacker?.isPlayer?.() || !target?.isPlayer?.()) return;
  const house = House.houseFor(attacker.getAsPlayer());
  if (!house || fightTileOf(house, attacker.getAsPlayer())?.ring !== "beam") return;
  event.damage.setDamage(0);
  event.hit.experience = false;
  if (!event.accurate || Math.random() >= KNOCK_OFF_CHANCE) return;
  const victim = target.getAsPlayer();
  offBeam(victim, house, BEAM_FALL_OFF);
  victim.sendMessage("You have been knocked off the balance beam!");
  attacker.getAsPlayer().sendMessage(`You knock ${victim.getDisplayName()} off the balance beam!`);
}

/** onCombatAttackDistance: players at the two ends of the beam can reach each other. */
function beamReach(event) {
  const { attacker, target } = event;
  if (event.combatType !== CombatType.MELEE || !attacker?.isPlayer?.() || !target?.isPlayer?.()) return;
  const house = House.houseFor(attacker.getAsPlayer());
  if (house && fightTileOf(house, attacker.getAsPlayer())?.ring === "beam") event.distance = Math.max(event.distance, BEAM_REACH);
}

/** House.leftHouse: the combat room's gloves, wooden weapons and pugels stay in the house. */
// Live rsprox.net 2772 sets player option 2 to Attack. This client treats slot 1 as Attack and
// slot 2 as Trade with (PlayerOptionPacketListener), so Attack is sent on slot 1. The menu then
// shows Attack, Follow and Trade with. Kick stays on slot 7.
const ATTACK_OPTION = 1;
const attackVisible = new WeakMap();

/**
 * rsprox.net 2772: climbing into a fencing ring (tick 901, loc 13133) or a combat ring
 * (tick 3224) shows Attack; climbing out (tick 3234) clears it. Live sends that as player
 * option 2. This client attacks on slot 1.
 */
function syncAttack(player) {
  const house = House.houseFor(player);
  const want = !!(house && fightTileOf(house, player));
  const was = attackVisible.get(player) === true;
  if (was === want) return;
  if (!want && house) {
    const Dungeon = require("./Dungeon.Construction");
    if (Dungeon.canFightUnderground(player, player, house)) {
      attackVisible.delete(player);
      return;
    }
  }
  player.getPacketSender().sendPlayerOption(ATTACK_OPTION, want ? "Attack" : "", true);
  if (want) attackVisible.set(player, true);
  else attackVisible.delete(player);
}

function processOccupant(player, house) {
  if (House.houseFor(player) === house) syncAttack(player);
}

function leftCombatRoom(player) {
  const death = ringDeaths.get(player);
  if (death) finishRingDeath(player, death, false);
  if (attackVisible.has(player)) {
    const house = House.houseFor(player);
    const Dungeon = require("./Dungeon.Construction");
    if (!(house && Dungeon.canFightUnderground(player, player, house))) {
      player.getPacketSender().sendPlayerOption(ATTACK_OPTION, "", true);
    }
    attackVisible.delete(player);
  }
  for (const [slot, item] of player.getEquipment().getItems().entries()) {
    if (HOUSE_ONLY_ITEMS.includes(item?.getId?.())) player.getEquipment().deleteAtSlot(slot, item.getAmount());
  }
  for (const itemId of HOUSE_ONLY_ITEMS) {
    const amount = player.getInventory().getAmount(itemId);
    if (amount) player.getInventory().delete(itemId, amount);
  }
}

function allowBountyHunterWeapons(event) {
  const house = House.houseFor(event.attacker);
  if (!house || House.houseFor(event.target) !== house) return;
  const from = fightTileOf(house, event.attacker);
  const to = fightTileOf(house, event.target);
  if (from?.ring === RINGS.COMBAT_RING && sameFight(from, to)) event.allowed = true;
}

function inRing(player) {
  const house = House.houseFor(player);
  return house ? fightTileOf(house, player) : null;
}

/** Wear in a boxing or fencing ring: the enter rules still apply once the player is inside. */
function canEquipInRing(event) {
  const fight = inRing(event.player);
  if (!fight || fight.ring === "beam") return;
  const id = event.item?.getId?.() ?? event.item;
  if (fight.ring === RINGS.BOXING_RING) {
    if (BOXING_GLOVES.has(id)) {
      unequipHandsForGloves(event.player);
      return;
    }
    event.player.sendMessage("You can't equip any item other than the boxing gloves in the boxing ring.");
    event.allow = false;
    return;
  }
  if (fight.ring === RINGS.FENCING_RING && event.slot !== Equipment.WEAPON_SLOT && event.slot !== Equipment.AMMUNITION_SLOT) {
    event.player.sendMessage("You can't wear any armour in the fencing ring.");
    event.allow = false;
  }
}

function unequipHandsForGloves(player) {
  const hands = player.getEquipment().getItems()[Equipment.HANDS_SLOT];
  if ((hands?.getId?.() ?? -1) <= 0) return;
  if (player.getInventory().getFreeSlots() === 0) {
    player.getInventory().full();
    return false;
  }
  EquipPacketListener.unequip(player, Equipment.HANDS_SLOT);
}

function canEquipBoxingGloves(event) {
  const id = event.item?.getId?.() ?? event.item;
  if (!BOXING_GLOVES.has(id)) {
    if (event.slot === Equipment.HANDS_SLOT && BOXING_GLOVES.has(event.player.getEquipment().getItems()[Equipment.WEAPON_SLOT]?.getId?.())) {
      event.allow = false;
    }
    return;
  }
  if (unequipHandsForGloves(event.player) === false) event.allow = false;
}

function canEquip(event) {
  canEquipBoxingGloves(event);
  if (event.allow === false) return;
  canEquipInRing(event);
}

function canTeleport(event) {
  const fight = inRing(event.player);
  if (fight?.ring !== RINGS.COMBAT_RING) return;
  event.player.sendMessage("You can't teleport while in a combat ring.");
  event.allow = false;
}

function describeSafePvp(event) {
  const { attacker, target } = event;
  const house = House.houseFor(attacker);
  if (house && !house.isDestroyed() && House.houseFor(target) === house
    && attacker.getArea() === house && target.getArea() === house
    && canFight(attacker, target, house)) Object.assign(event, { safe: true, place: "Combat room" });
}

function attachCombatRings(api) {
  api.onObjectInteraction("Boxing ring", { "Climb-over": climbOver });
  api.onObjectInteraction("Fencing ring", { "Climb-over": climbOver });
  api.onObjectInteraction("Combat ring", { "Climb-over": climbOver });
  api.onCustomEvent("bounty-hunter:weapon-area", allowBountyHunterWeapons);
  api.onCustomEvent("combat:safe-pvp", describeSafePvp);
  api.onObjectInteraction("Magic barrier", { "Walk-through": climbOver });
  api.onObjectInteraction("Glove Rack", { Search: searchRack });
  api.onObjectInteraction("Weapons Rack", { Search: searchRack });
  api.onObjectInteraction("Balance beam", { "Stand-on": standOnBeam, "Get-down": getDown });
  api.onObjectRoute(routeToBeam);
  api.onPlayerBeforeDeath(beatenInRing);
  api.onCombatHitDamage(pugelBlow);
  api.onCombatAttackDistance(beamReach);
  api.onCanEquip(canEquip);
  api.onCanTeleport(canTeleport);
}

Object.assign(module.exports, { attachCombatRings, canFight, leftCombatRoom, processOccupant, inRing, fightTileAt });
