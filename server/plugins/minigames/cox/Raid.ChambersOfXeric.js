"use strict";

/**
 * Inside the chambers: the party tab, the steps out, passages between rooms, the holes and
 * ropes between floors, deaths, points for damage, and the raid's rules.
 *
 * Not on the Wiki (to check against a capture):
 * - The party tab (500): Refresh, and the leader's Start raid ("No-one may join the party
 *   after the raid begins.").
 * - The first room's steps leave the raid: "You will not be able to rejoin this raid again."
 * - A passage moves you to its far side if the room lets you through (the first room only
 *   once the raid has begun; later rooms once their encounter is done).
 * - A floor's end hole drops you to the next floor's start (or the Olm's chamber); the rope
 *   there climbs back. Climbing down is anim 827, up 828, with the raid fade.
 * - No dropping items before the raid starts: "You should keep your raiding dungeon tidy until
 *   your raid has begun."
 * - Raiders who log out inside are put back in when they log in, if their raid is still on.
 * Wiki: you can't teleport out; deaths are safe (CoxRaid.onDeath); damage gives points.
 */

const Shared = require("./Shared.ChambersOfXeric");
const Raid = require("./RaidState.ChambersOfXeric");
const { died } = require("../../world/Landing");
const { buffDamage } = require("../RaidDifficulty");

const ANIM = { CLIMB_DOWN: 827, CLIMB_UP: 828 };
const TAB = { REFRESH: 2, START: 14 };

const uid = (component) => (Shared.INTERFACE.PARTY_TAB << 16) | component;

function inside(player) {
  const raid = Raid.raidOf(player);
  return raid?.map?.contains?.(player.getLocation()) ? raid : null;
}

// ---------------------------------------------------------------- the party tab

function refreshTab({ player }) {
  Raid.raidOf(player)?.refreshTab(player);
  return true;
}

function startRaid({ player }) {
  const raid = Raid.raidOf(player);
  if (!raid || raid.stage !== Raid.STAGE.WAITING) return true;
  if (!raid.party.isLeader(player)) {
    player.sendMessage("Only the party leader can begin the raid.");
    return true;
  }
  if (!mayStart(raid, player, true)) return true;
  Shared.options(player, "No-one may join the party after the raid begins.",
    "Begin the raid.", () => beginRaid(raid, player),
    "Don't begin the raid yet.", () => {});
  return true;
}

/**
 * "group-pvm:can-start" / "group-pvm:started": content may refuse or follow who raids together
 * (Group Ironman: a Hardcore group may not raid with outsiders; a group with prestige loses it).
 * The "Begin the raid." question confirms, so asking before it only warns (`confirms`). Asked again
 * at Begin, without: players may enter while the question is up, and a group that came in then
 * hasn't been warned.
 */
function mayStart(raid, player, confirms) {
  const check = { players: [...raid.players], activity: "the Chambers of Xeric", allowed: true, reason: null, confirms };
  Shared.api().emitCustomEvent("group-pvm:can-start", check);
  if (check.allowed !== false) return true;
  if (check.reason) player.sendMessage(check.reason);
  return false;
}

/** The questions' answers count for the party's leader of the moment, still in that raid. */
function leads(raid, player) {
  return Raid.raidOf(player) === raid && raid.party.isLeader(player);
}

/** The raid begins with everyone in: whoever is still on their way gets there first, or doesn't, and the leader asks again. */
function beginRaid(raid, player) {
  if (raid.stage !== Raid.STAGE.WAITING || !leads(raid, player)) return;
  const { arriving } = raid;
  if (arriving) {
    player.sendMessage(`You can't begin the raid yet: ${Shared.displayName(arriving)} is still on their way in.`);
    return;
  }
  if (!mayStart(raid, player, false)) return;
  raid.start();
  if (raid.stage !== Raid.STAGE.STARTED) return;
  Shared.api().emitCustomEvent("group-pvm:started", { players: [...raid.players], activity: "the Chambers of Xeric" });
}

// ---------------------------------------------------------------- moving around

function climbSteps(event) {
  const raid = inside(event.player);
  if (!raid) return false;
  // rsprox captures: "You won't be able to re-enter." - "Leave." or "Stay.".
  Shared.options(event.player, "You won't be able to re-enter.",
    "Leave.", () => raid.leave(event.player, { steps: true }),
    "Stay.", () => {});
  return true;
}

/** rsprox capture 2528: the leader's new layout, before the raid has begun. */
function reloadRaid(event) {
  const { player } = event;
  const raid = inside(player);
  if (!raid) return false;
  if (raid.stage !== Raid.STAGE.WAITING) {
    player.sendMessage("The raid has already begun.");
    return true;
  }
  if (!raid.party.isLeader(player)) {
    player.sendMessage("Only the party leader can reload the raid.");
    return true;
  }
  Shared.options(player, "Reload the raid to generate a new layout?",
    "Yes, reload the raid.", () => leads(raid, player) && inside(player) === raid && raid.reload(player),
    "No, keep the existing layout.", () => {});
  return true;
}

/** Through a passage to its far side, if the room lets you on. */
function enterPassage(event) {
  const { player, object } = event;
  const raid = inside(player);
  if (!raid) return false;
  const room = raid.roomAt(player.getLocation());
  if (room && !room.canPass(player, object)) return true;
  const at = object.getLocation();
  const here = player.getLocation();
  const face = object.getFace();
  let x = here.getX();
  let y = here.getY();
  if (face === 1 || face === 3) y = here.getY() > at.getY() ? at.getY() - 1 : at.getY() + 3;
  else x = here.getX() < at.getX() ? at.getX() + 3 : at.getX() - 1;
  // rsprox captures: the player faces the passage and is through it 2 ticks later.
  const to = Shared.loc({ x, y, z: here.getZ() });
  player.setPositionToFace(at);
  Shared.later(player, PASSAGE_TICKS, () => {
    if (player.isRegistered?.() && player.getLocation().equals(here)) player.moveTo(to);
  });
  return true;
}

const PASSAGE_TICKS = 2;

/** A raider who leaves the raid or dies during the climb goes where that puts them, not to the raid's next floor. */
function climb(player, animation, destination) {
  const raid = Raid.raidOf(player);
  if (!raid) return;
  const { Animation } = Shared.core();
  player.performAnimation(new Animation(animation));
  Shared.fadeMove(player, () => {
    if (Raid.raidOf(player) === raid && !died(player)) player.moveTo(destination);
  });
}

/** Down the hole at a floor's end: to the next floor's start, or the Olm's chamber. */
function enterHole(event) {
  const raid = inside(event.player);
  const room = raid?.roomAt(event.player.getLocation());
  if (!room || room.key !== "FLOOR_END_DOWNSTAIRS" || !room.record.bound) return false;
  // rsprox captures: down 2 ticks after arriving, with the fade.
  const player = event.player;
  player.setPositionToFace(event.object.getLocation());
  Shared.later(player, PASSAGE_TICKS, () => player.isRegistered?.() && climb(player, ANIM.CLIMB_DOWN, raid.map.landing(room.record.bound)));
  return true;
}

/** Up the rope at a floor's start: back to the floor above's end. */
function climbRope(event) {
  const raid = inside(event.player);
  const room = raid?.roomAt(event.player.getLocation());
  if (!room || room.key !== "FLOOR_START_UPSTAIRS" || !room.record.bound) return false;
  climb(event.player, ANIM.CLIMB_UP, raid.map.landing(room.record.bound));
  return true;
}

// ---------------------------------------------------------------- deaths, damage, rules

/**
 * Deaths in the raid are safe (Wiki), however the raider leaves: so is one begun or under way between the
 * raid letting them go and their move out (RaidState's raidDeaths), which gets up outside with everything.
 */
function markRaidDeath({ player }) {
  if (inside(player) || Raid.stillInside(player)) Raid.raidDeaths.add(player);
}

function keepItemsOnDeath(event) {
  const { player } = event;
  if (inside(player) || Raid.stillInside(player) || Raid.raidDeaths.has(player)) event.shouldDrop = false;
}

function respawnInRaid(event) {
  if (takeRespawn(event.player)) event.handled = true;
}

function takeRespawn(player) {
  const raid = inside(player);
  const marked = Raid.raidDeaths.delete(player);
  if (raid) {
    raid.onDeath(player);
    return true;
  }
  if (!marked) return false;
  removeRaidItems(player);
  player.moveTo(Shared.loc(Shared.OUTSIDE));
  return true;
}

/** A death that stopped on an error is still the raid's: the same respawn, and the mark goes with it. */
function deathFailed(event) {
  // After the death hooks ran, the raid has had its death: only the mark goes.
  if (event.hooksRan) {
    Raid.raidDeaths.delete(event.player);
    return;
  }
  if (takeRespawn(event.player)) event.handled = true;
}

/** Points: 5 per hitpoint dealt to the raid's NPCs, within what the room has to give. */
function damagePoints(event) {
  const { player, target, hit } = event;
  const room = target?.__coxRoom;
  if (!room || room.raid !== Raid.raidOf(player)) return;
  const dealt = hit?.getTotalDamage?.() ?? 0;
  if (dealt <= 0) return;
  const multiplier = target.__coxPointsMultiplier ?? 1;
  room.raid.addCombatPoints(player, dealt * Raid.POINTS_PER_DAMAGE * multiplier);
}

function noTeleporting(event) {
  if (!inside(event.player) && !Raid.reloading.has(event.player)) return;
  event.player.sendMessage("You cannot teleport from the Chambers of Xeric.");
  event.allow = false;
}

/**
 * Wiki (Imp-in-a-box): the imp refuses to bank anything from the chambers, the first room included. So from the moment
 * the raid takes the player in until they are moved out; the mountain outside is not the chambers. Our wording.
 */
function refuseImp(event) {
  if (event.source !== "imp-in-a-box" || !(Raid.raidOf(event.player) || Raid.leaving.has(event.player))) return;
  event.player.sendMessage("Sorry, guv'nor, I seem to 'ave caught meself; I can't do nuffink right now.");
  event.allow = false;
}

function inLobby(player) {
  // Between two raids at a Reload too: what is dropped there would go with the old one.
  return Raid.reloading.has(player) || inside(player)?.stage === Raid.STAGE.WAITING;
}

function tidyUntilStarted(event) {
  if (!inLobby(event.player)) return;
  event.player.sendMessage("You should keep your raiding dungeon tidy until your raid has begun.");
  event.handled = true;
}

/** "avas-device:drop": nothing may be dropped in the lobby (Wiki: Ava's device). */
function refuseDeviceDrop(request) {
  if (inLobby(request.player)) request.refused = true;
}

// ---------------------------------------------------------------- logging in

/**
 * Raid-only items can't leave the raid; a logout drops them inside, except in the Olm's chamber. A raider who logged out
 * there, or a save made mid-raid (shutdown, saveall, a requested save), still holds them, so they go here when the
 * party can't be re-found.
 */
function removeRaidItems(player) {
  const { Item } = Shared.core();
  for (const container of [player.getInventory(), player.getEquipment()]) {
    let removed = false;
    (container.getItems?.() ?? []).forEach((item, slot) => {
      if (!item || item.getId() < 0 || !Shared.isRaidItem(item.getId())) return;
      container.setItem(slot, new Item(-1, 0));
      removed = true;
    });
    if (removed) container.refreshItems();
  }
  Shared.api().emitCustomEvent("price-checker:remove-temporary-items", { player, discard: Shared.isRaidItem });
}

/** Back into the raid if it is still on and they were in it from the start; else outside. */
function returnOnLogin({ player }) {
  Raid.raidDeaths.delete(player);
  const raid = Raid.takeRejoin(player.getUsername());
  // Somewhere else than they left the raid: only what it lent them goes.
  const away = Shared.api().displacedAttribute(player, Shared.ATTR.INSIDE);
  if (raid && !away) {
    raid.admit(player);
    return;
  }
  raid?.forget(player.getUsername());
  if (!away && !player.getAttribute(Shared.ATTR.INSIDE)) return;
  player.setAttribute(Shared.ATTR.INSIDE, null);
  removeRaidItems(player);
  Shared.restoreStats(player);
  if (away) return;
  player.moveTo(Shared.loc(Shared.OUTSIDE));
  Shared.raidMessage(player, "Your party could not be re-found.");
}

/** A raid NPC died and somebody has the kill: its room hears of it (Room.hearUncreditedDeaths for the rest). */
function roomNpcDied(event) {
  const room = event.npc?.__coxRoom;
  if (!room || room.raid.destroyed) return;
  room.npcs.delete(event.npc);
  room.onNpcDeath(event.npc, event.killer?.isPlayer?.() ? event.killer.getAsPlayer() : null);
}

/** A raid NPC about to die: its room may keep it alive (Vanguards out of balance, phases). */
function roomNpcDying(event) {
  const room = event.npc?.__coxRoom;
  if (!room || room.raid.destroyed) return;
  if (room.beforeNpcDeath(event.npc)) event.preventDeath = true;
  else event.npc.__coxDying = true;
}

/** rsprox captures: what the raid's monsters drop is everyone's at once (timeUntilPublic 0). */
function publicDrops(where) {
  if (where.npc?.__coxRoom) where.public = true;
}

/** A hit on a raid NPC: its room may change it (the Ice Demon's resistances, the Olm's claws). */
function roomNpcHit(event) {
  event.npc?.__coxRoom?.modifyHit(event.npc, event.hit);
}

/** A hitsplat rolled against a raid NPC: its resistance applies before the hitpoints cap (Room.resistance). */
function roomNpcRolledHit({ target, hit, damage }) {
  const room = target?.__coxRoom;
  if (!room || room.raid.destroyed || !hit || !damage) return;
  const factor = room.resistance(target, hit);
  if (factor === 1) return;
  damage.setDamage(Math.floor(damage.getDamage() * factor));
  hit.rolledResistance = true;
}

/** The bosses' forms, from the vanguards (7525) to the guardians' remains (7572). */
const BOSS_FORMS = Array.from({ length: 7572 - 7525 + 1 }, (_, index) => 7525 + index);

/** A hit rolled at a raid boss its room holds immune (Room.immune). */
function roomNpcImmune(event) {
  const room = event.npc.__coxRoom;
  if (room && !room.raid.destroyed && room.immune(event.npc, event.hit)) event.immune = true;
}

/** Whether an NPC of a raid takes nothing from a rebound just now (Room.blocksRebounds). */
function blocksRebounds(npc) {
  const room = npc?.isNpc?.() ? npc.__coxRoom : null;
  return Boolean(room) && !room.raid.destroyed && room.blocksRebounds(npc);
}

/** "combat:damage-apply": a rebound skips the hooks of a rolled hit, so it is made a 0 as it lands. */
function roomNpcRebound({ target, hit }) {
  if (hit?.isReflected?.() && hit.getDamage() > 0 && blocksRebounds(target)) hit.setDamage(0);
}

/** "combat:takes-nothing": a reflection that does nothing pays no XP either (Demonic Pacts' Thorns). */
function roomNpcTakesNothing(request) {
  if (blocksRebounds(request.npc)) request.takesNothing = true;
}

/** Skeletal thralls attack with Ranged, ghostly ones with Magic and zombified ones with melee (Wiki, Thrall). */
const THRALL_STYLES = new Map([
  ...[10878, 10879, 10880].map((id) => [id, "MAGIC"]),
  ...[10881, 10882, 10883].map((id) => [id, "RANGED"]),
  ...[10884, 10885, 10886].map((id) => [id, "MELEE"]),
]);

/**
 * "magic:thrall-attack": a thrall's hit skips the roll too, so it is asked for as the player's hits are (Room.immune).
 * On an NPC that takes no damage at all (NPC.setTakesNoDamage) it already lands as a 0.
 */
function roomNpcThrall(event) {
  const room = event.target?.__coxRoom;
  if (!room || room.raid.destroyed || event.target.isTakingNoDamage()) return;
  const style = Shared.core().CombatType[THRALL_STYLES.get(event.thrall.getId())];
  const hit = { getAttacker: () => event.player, getCombatType: () => style, isStatusDamage: () => false };
  if (room.immune(event.target, hit)) event.cancelled = true;
}

/**
 * "gameframe:ready": a raider back from a logout pressed Play on the welcome screen, which sends the game window again,
 * without the points overlay (SideChannels puts the party tab back). Before Play they may be in the raid already.
 */
function showPointsAfterPlay({ player }) {
  const raid = Raid.raidOf(player);
  if (raid?.map.contains(player.getLocation())) raid.showPoints(player);
}

// A shutdown can save the new location before the ejection fade or area processing runs.
function onRaidRelocation({ player, location }) {
  const leaving = Raid.leaving.get(player);
  if (!leaving && !player.getForceMovement?.()) return;
  const raid = leaving ?? Raid.raidOf(player);
  if (!raid?.map || raid.map.contains(location)) return;
  leaving?.keepRaidItems(player);
  // Tasks run before area processing. Stop a Guardian push even during an exit fade.
  raid.stopMovement(player);
}

module.exports = function registerCoxRaid(api) {
  api.onPlayerLocationChange(onRaidRelocation);
  Shared.bind(api);
  api.persistAttribute(Shared.ATTR.INSIDE, undefined, { boundToPlace: true });
  api.onInterfaceActionButton(uid(TAB.REFRESH), refreshTab);
  api.onInterfaceActionButton(uid(TAB.START), startRaid);
  api.onObjectInteraction("Steps", { Climb: climbSteps, Reload: reloadRaid });
  api.onObjectInteraction("Passage", { Enter: enterPassage });
  api.onObjectInteraction("Hole", { Enter: enterHole });
  api.onObjectInteraction("Rope", { "Climb-up": climbRope });
  api.onShouldDropItemsOnDeath(keepItemsOnDeath);
  api.onPlayerDeath(respawnInRaid);
  api.onCustomEvent("player:dying", markRaidDeath);
  api.onCustomEvent("combat:damage-apply", buffRaiderDamage);
  api.onCustomEvent("price-checker:logout", ({ player }) => {
    const raid = Raid.raidOf(player);
    if (raid && !Raid.keepsItemsAtLogout(raid, player)) raid.dropRaidItems(player, player.getLocation().clone(), Shared.loc(Shared.OUTSIDE));
  });
  // Every death is heard here once it is over, whichever hook took its respawn: the mark goes with it.
  api.onCustomEvent("player:died", ({ player }) => Raid.raidDeaths.delete(player));
  api.onCustomEvent("player:death-failed", deathFailed);
  // A mark outlives no session: a logout waits for the death it belongs to.
  api.onPlayerLogout(({ player }) => Raid.raidDeaths.delete(player));
  api.onPlayerDealtDamage(damagePoints);
  Raid.onRaidArea("canTeleport", noTeleporting);
  api.onCanBank(refuseImp);
  api.onItemDropPolicy(tidyUntilStarted);
  api.onCustomEvent("avas-device:drop", refuseDeviceDrop);
  api.onPlayerLogin(returnOnLogin);
  api.onCustomEvent("gameframe:ready", showPointsAfterPlay);
  api.onNpcDeath(roomNpcDied);
  api.onNpcBeforeDeath(roomNpcDying);
  api.onNpcHitModify(roomNpcHit);
  api.onCombatHitDamage(roomNpcRolledHit);
  api.onNpcImmune(BOSS_FORMS, roomNpcImmune);
  api.onCustomEvent("combat:damage-apply", roomNpcRebound);
  api.onCustomEvent("combat:takes-nothing", roomNpcTakesNothing);
  api.onCustomEvent("magic:thrall-attack", roomNpcThrall);
  api.onCustomEvent("npc-drops:location", publicDrops);
};

module.exports.TAB = TAB;
module.exports.enterPassage = enterPassage;
module.exports.enterHole = enterHole;
module.exports.climbRope = climbRope;
module.exports.startRaid = startRaid;
module.exports.reloadRaid = reloadRaid;
module.exports.damagePoints = damagePoints;
module.exports.returnOnLogin = returnOnLogin;
/** A league's raids hit harder ("combat:damage-apply" { target, hit }). */
function buffRaiderDamage({ target, hit }) {
  const raid = target?.isPlayer?.() ? Raid.raidOf(target.getAsPlayer?.() ?? target) : null;
  if (raid) buffDamage(hit, raid.difficulty);
}

module.exports.roomNpcRolledHit = roomNpcRolledHit;
