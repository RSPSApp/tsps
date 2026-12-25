"use strict";

/**
 * Molanisks (docs/slayer.md, "Molanisks"): they cling to the walls of the Dorgesh-Kaan South Dungeon
 * as a loc of the map, and only a Slayer bell brings them down.
 *
 * - Ring, within 3 tiles of one (Wiki) and with the 39 Slayer to fight it: it lets go of the wall,
 *   lands on its own tile and attacks the ringer. A monster fighting the ringer stops (Wiki).
 * - It goes for nobody but its ringer (Wiki), and for whoever attacks it.
 * - The wall stays empty while it is down. Killed, or left alone, it is back on the wall a little later.
 * No recording shows a molanisk. The ids are the cache's (data/molanisks.json); what is ours is named there.
 */
const DATA = require("../data/molanisks.json");

let api = null;
let core = null;
let npcId = -1;
let slayerLevel = 1;
/** One per wall: { x, y, z, face, stage: "wall"|"falling"|"down"|"empty", ticks, ringer, npc, takeOver }. */
let walls = [];

function init(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
}

function start() {
  npcId = core.NpcIdentifiers.MOLANISK;
  slayerLevel = core.NpcDefinition.forId(npcId).getSlayerLevel();
  walls = DATA.walls.map(([x, y, z, face]) => ({ x, y, z, face, stage: "wall", ticks: 0, ringer: null, npc: null }));
  core.TaskManager.submit(new (class MolanisksTask extends core.Task {
    constructor() {
      super(1, null, false);
    }
    execute() {
      tick();
    }
  })());
}

function loc(wall, id) {
  return new core.GameObject(id, new core.Location(wall.x, wall.y, wall.z), DATA.locType, wall.face, null);
}

function swap(wall, from, to) {
  core.ObjectManager.deregister(loc(wall, from), true);
  core.ObjectManager.register(loc(wall, to), true);
}

/** The wall in reach of the bell that has its molanisk on it: never two, the closest are 7 tiles apart. */
function wallInReach(player) {
  const at = player.getLocation();
  return walls.find((wall) => wall.stage === "wall" && wall.z === at.getZ()
    && Math.max(Math.abs(wall.x - at.getX()), Math.abs(wall.y - at.getY())) <= DATA.bellRange);
}

function ringBell({ player }) {
  player.performAnimation(new core.Animation(DATA.bell.anim));
  player.getPacketSender().sendSound(DATA.bell.sound, 1, 0);
  if (player.getPrivateArea?.()) return;
  if (player.getSkillManager().getCurrentLevel(core.Skill.SLAYER) < slayerLevel) return;
  if (walls.some((wall) => wall.ringer === player)) return;
  const wall = wallInReach(player);
  if (!wall) return;
  Object.assign(wall, { stage: "falling", ticks: DATA.fallTicks, ringer: player });
  loc(wall, DATA.locs.onWall).performAnimation(new core.Animation(DATA.fallAnim));
}

/** Whether the molanisk still goes for its ringer: as far as any monster chases (Combat.shouldRetreat). */
function chases(npc, player) {
  return player.isRegistered() && player.getHitpoints() > 0 && !player.getPrivateArea?.()
    && player.getLocation().getZ() === npc.getLocation().getZ()
    && !npc.getCombat().isOutsideAggressionRange(player);
}

/** Down from the wall: everyone can fight it, it hunts only its ringer, and nothing respawns it but its wall. */
function land(wall) {
  swap(wall, DATA.locs.onWall, DATA.locs.empty);
  const npc = api.spawnNpc({ id: npcId, x: wall.x, y: wall.y, z: wall.z });
  if (!npc) {
    leave(wall);
    return;
  }
  npc.__skipDefaultRespawn = true;
  const { ringer } = wall;
  npc.isAggressiveTo = (player) => player === ringer;
  Object.assign(wall, { stage: "down", ticks: 0, npc, takeOver: DATA.takeOverTicks });
}

/**
 * A monster fighting the ringer loses interest (Wiki). In single combat that one's last hit would still
 * hold the player for the 8 ticks of the PJ timer, so it is no longer their attacker. An aggressive one
 * comes straight back, so this goes on until the molanisk has the ringer, or `takeOverTicks` are over.
 */
function takeOver(npc, player) {
  for (const other of player.getLocalNpcs?.() ?? []) {
    if (other && other !== npc && other.getCombat().getTarget() === player) other.getCombat().reset();
  }
  const attacker = player.getCombat().getAttacker();
  if (attacker?.isNpc() && attacker !== npc) player.getCombat().setUnderAttack(null);
}

function leave(wall) {
  Object.assign(wall, { stage: "empty", ticks: DATA.returnTicks, ringer: null, npc: null });
}

function step(wall) {
  if (wall.stage === "falling") {
    if (--wall.ticks <= 0) land(wall);
    return;
  }
  if (wall.stage === "empty") {
    if (--wall.ticks > 0) return;
    swap(wall, DATA.locs.empty, DATA.locs.onWall);
    wall.stage = "wall";
    return;
  }
  const { npc, ringer } = wall;
  if (!npc.isRegistered()) {
    // Queued for one tick when it is spawned from a task; gone for good after its death.
    if (wall.ticks++ > 1) leave(wall);
    return;
  }
  if (npc.getHitpoints() <= 0) {
    wall.ringer = null;
    return;
  }
  if (ringer && !chases(npc, ringer)) wall.ringer = null;
  if (wall.ringer?.getCombat().getAttacker() === npc) wall.takeOver = 0;
  if (wall.ringer && wall.takeOver-- > 0) takeOver(npc, wall.ringer);
  if (wall.ringer && npc.getCombat().getTarget() == null) npc.getCombat().attack(wall.ringer);
  const fought = wall.ringer || npc.getCombat().getTarget() || npc.getCombat().getAttacker?.();
  wall.ticks = fought ? 2 : wall.ticks + 1;
  if (wall.ticks < DATA.idleTicks) return;
  api.removeNpc(npc);
  leave(wall);
}

function tick() {
  for (const wall of walls) if (wall.stage !== "wall") step(wall);
}

function attach(pluginApi) {
  pluginApi.onServerStartup(start);
  pluginApi.onItemAction(DATA.bell.item, { Ring: ringBell });
}

module.exports = { init, attach, _test: { walls: () => walls } };
