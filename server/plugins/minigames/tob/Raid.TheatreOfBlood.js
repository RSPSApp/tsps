"use strict";

/**
 * Raid-wide rules and the objects every room shares: barriers, passages, the Vyre Orators,
 * deaths, teleports, escape crystals and coming back after a logout.
 *
 * Captured: resigning ("There is no penalty for resigning now."). Not captured (our wording):
 * the passage's "Are you ready to proceed?", the rest of the Vyre Orator's dialogue and
 * "You can't teleport from the Theatre of Blood.". Wiki: escape crystals are the
 * only teleport out; a logout during a fight is a death, and the game returns the player to
 * their party on logging in if it can (otherwise it's a full death).
 */

const Shared = require("./Shared.TheatreOfBlood");
const Raid = require("./RaidState.TheatreOfBlood");
const Retrieval = require("./Retrieval.TheatreOfBlood");
const EscapeCrystal = require("./EscapeCrystal.TheatreOfBlood");
const Entry = require("./Entry.TheatreOfBlood");

const { OBJECT, NPC } = Shared;
/** The treasure-room door's width (cache: 3x4), and how far south of it it's used from. */
const TREASURE_DOOR_WIDTH = 3;
const TREASURE_DOOR_REACH = 2;

function raidIn(player) {
  const raid = Raid.raidOf(player);
  return raid && Shared.inTheatre(player.getLocation()) ? raid : null;
}

/** The room the player is standing in, when it's the one the party has reached. */
function activeRoom(player) {
  const raid = raidIn(player);
  if (!raid?.room) return null;
  return raid.member(player).roomKey === raid.room.key ? raid.room : null;
}

// ---------------------------------------------------------------- objects

function passBarrier(event) {
  const { player, object } = event;
  const room = activeRoom(player);
  if (room) {
    room.passBarrier(player, object);
    return true;
  }
  if (!raidIn(player)) return false;
  // The party has moved on: a room left behind is won, so its barriers just let people through.
  Raid.cross(player, { x: object.getLocation().getX(), y: object.getLocation().getY(), face: object.getFace() });
  return true;
}

/** Formidable passages, Xarpus' door and Verzik's treasure room: on to the next room. */
function usePassage(event) {
  const { player } = event;
  const raid = raidIn(player);
  if (!raid) return false;
  const member = raid.member(player);
  const proceed = () => {
    if (member.roomKey !== raid.room?.key) raid.follow(player);
    else raid.advance(player);
  };
  if (event.objectId !== OBJECT.TREASURE_ROOM && event.option === "Enter") {
    Shared.options(player, "Are you ready to proceed?", "Yes.", proceed, "No - Stay here.", () => {});
  } else {
    proceed();
  }
  return true;
}

function talkToOrator(event) {
  const { player } = event;
  const raid = raidIn(player);
  if (!raid) return false;
  if (event.option === "Resign") {
    resign(player, raid);
    return true;
  }
  const { DialogueChainBuilder, NpcDialogue, PlayerDialogue, ActionDialogue } = Shared.core();
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new NpcDialogue(0, NPC.VYRE_ORATOR, "Lady Verzik Vitur lets people in here to perform, not to chat."),
    new ActionDialogue(1, {
      execute: () => Shared.options(player, "Select an Option",
        "What am I supposed to do in here?", () => player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
          new PlayerDialogue(0, "What am I supposed to do in here?"),
          new NpcDialogue(1, NPC.VYRE_ORATOR, "Pass through the barrier and face your challenge. If you survive, and your struggle entertains Verzik, she will grant you freedom from the blood tithes."),
          new PlayerDialogue(2, "Okay."),
        )),
        "I want to resign from the party.", () => resign(player, raid),
        "Sorry, I'll get on with it.", () => {}),
    }),
  ));
  return true;
}

function resign(player, raid) {
  const { DialogueChainBuilder, NpcDialogue, PlayerDialogue } = Shared.core();
  Shared.options(player, "There is no penalty for resigning now.",
    "Resign and leave the Theatre.", () => raid.leave(player, "Nice try."),
    "Do not resign.", () => player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      new PlayerDialogue(0, "Actually, I'll stay in for now."),
      new NpcDialogue(1, NPC.VYRE_ORATOR, "As you wish."),
    )));
}

// ---------------------------------------------------------------- deaths and teleports

function keepItemsOnDeath(event) {
  if (raidIn(event.player)) event.shouldDrop = false;
}

/**
 * Wiki (Theatre of Blood, Death mechanics): a dangerous death for Hardcore Ironmen "regardless of whether the team
 * successfully completes the challenges or not"; its Entry Mode page has them lose their status there too.
 */
function dangerousInTheatre(death) {
  if (raidIn(death.player)) death.dangerous = true;
}

/**
 * A death in the Theatre takes eight ticks from no hitpoints left to the jail, one more than elsewhere, after the animation: all
 * seven recorded in rsprox 3299 (revision 234, Grid Master), 1162 and 1163 (revision 237, Leagues VI). The 81 of 85 that took nine
 * are of revision 227 (Leagues V), where every death took a tick more. Entry Mode as Normal and Hard Mode do: ours.
 */
const RESPAWN_DELAY_TICKS = 5;
/** Their screen turns red a tick before the cell: all 19 deaths of a recording player (rsprox 1852 ticks 1107 to 1109, clear again). */
const RED_AFTER_TICKS = 7;

function fallInTheatre(death) {
  const raid = raidIn(death.player);
  if (!raid) return;
  death.respawnDelay = RESPAWN_DELAY_TICKS;
  // "You have died. Death count: 1." is all the chat says of a death in a fight (19 of 19: rsprox 1764, 1779, 1837, 1852, 3299, 1162).
  if (!raid.isFighting(death.player)) return;
  death.announce = false;
  raid.member(death.player).fall = death;
  Shared.later(raid, RED_AFTER_TICKS, () => raid.redBeforeCell(death.player, death));
}

function dieInTheatre(event) {
  const raid = raidIn(event.player);
  if (!raid) return;
  event.handled = true;
  raid.onPlayerDied(event.player);
}

/**
 * Wiki (Imp-in-a-box): the imp refuses to bank anything from the Theatre, whichever raid the player is in there (a
 * party's, Entry Mode's, The Blood Moon Rises'), and spectators too. Ver Sinhaza is outside it. Our wording.
 */
function refuseImp(event) {
  if (event.source !== "imp-in-a-box" || !Shared.inTheatre(event.player.getLocation())) return;
  event.player.sendMessage("The imp refuses to bank from the Theatre of Blood.");
  event.allow = false;
}

// ---------------------------------------------------------------- combat

/** Damage to a room's NPCs counts towards the MVP and the supply points. */
function trackDamage(event) {
  const { player, target, hit } = event;
  const room = target?.__tobRoom;
  if (!room || room.destroyed || room.raid !== Raid.raidOf(player)) return;
  const dealt = Math.min(hit?.getTotalDamage?.() ?? 0, Math.max(0, target.getHitpoints()));
  room.recordDamage(player, dealt);
}

/** A room can refuse an attack on one of its NPCs, with a line for the attacker (Verzik while immune). */
function roomRefusesAttack(event) {
  if (!event.attacker?.isPlayer?.()) return;
  const message = event.target?.__tobRoom?.refusesAttack?.(event.target);
  if (!message) return;
  event.allow = false;
  event.message = message;
}

/** A room can change hits on its NPCs as they land (Bloat halves them while it walks). */
function roomModifiesHit(event) {
  event.npc?.__tobRoom?.modifyHit?.(event.npc, event.hit);
}

/**
 * A room's resistance (Bloat's half while it walks) on each rolled hitsplat, before it is capped at
 * the NPC's hitpoints, as OSRS does: halved after the cap, a hit on 1 hitpoint is 0 and it can't die.
 * The hit is marked `rolledResistance` so the room's modifyHit doesn't apply it again.
 */
function roomResistsRolledHit({ target, hit, damage }) {
  const room = target?.__tobRoom;
  if (!room || room.destroyed || !hit || !damage) return;
  const factor = room.resistance?.(target, hit) ?? 1;
  if (factor === 1) return;
  damage.setDamage(Math.floor(damage.getDamage() * factor));
  hit.rolledResistance = true;
}

/** Some NPCs' hitpoints running out is the room's to handle: Verzik's phases, falling supports. */
function roomHoldsOn(event) {
  const room = event.npc?.__tobRoom;
  if (room?.holdsOn?.(event.npc)) event.preventDeath = true;
  if (room?.deathAnimationAtOnce?.(event.npc)) event.animateAtOnce = true;
}

// ---------------------------------------------------------------- logging in

/**
 * The Theatre's own items stay behind with anyone not going back in: the Dawnbringer ("never leaves Verzik's room")
 * and the bandages (Wiki: neither tradeable nor bankable). The Blood Moon Rises gives the same two.
 */
function leaveTheatreItems(player) {
  Shared.removeDawnbringer(player);
  Shared.removeBandages(player);
}

/**
 * Wiki (Theatre of Blood, Death mechanics): a disconnection or logout during a fight "will likewise result in Hardcore
 * Ironman players losing their Hardcore status", back with the party or not. `left`: its ATTR_LOGOUT, whose `id`
 * settles it once.
 */
function diedAway(player, left) {
  Shared.api().emitCustomEvent("player:died-away", { player, dangerous: true, groupDangerous: true, id: left.id });
}

/**
 * Back after a logout: into the party's room if the raid is still on. If it isn't, a logout
 * mid-fight was a death, and the items go to the retrieval chest; anyone still standing in
 * the theatre (a save made mid-raid, a Blood Moon Rises encounter) is put outside. Whoever
 * doesn't go back in leaves the Theatre's own items behind. One who logs in somewhere else is placed
 * where they logged in, and the Theatre's own items are taken back.
 */
function returnAfterLogout({ player }) {
  const away = Shared.api().displacedAttribute(player, Raid.ATTR_LOGOUT);
  if (away) {
    Raid.byId(away.raid)?.forget(player);
    if (away.death && !away.crystal) diedAway(player, away);
    leaveTheatreItems(player);
  }
  const left = player.getAttribute(Raid.ATTR_LOGOUT);
  if (left) {
    const raid = Raid.byId(left.raid);
    // Wiki (Escape crystal, 26 March 2025): one carried is used up, and the player returns outside. It works for the
    // living, as inside (EscapeCrystal's `escape`); the dead go back to the jail, or their items to the chest.
    if (!left.dead && EscapeCrystal.usedOnLogin(player)) {
      raid?.forget(player);
      leaveTheatreItems(player);
      player.setAttribute(Raid.ATTR_LOGOUT, null);
      player.moveTo(Shared.loc(Shared.OUTSIDE));
      return;
    }
    if (left.death) {
      player.setAttribute(Raid.ATTR_LOGOUT, { ...left, death: false });
      diedAway(player, left);
    }
    if (raid?.rejoin(player)) return;
    player.setAttribute(Raid.ATTR_LOGOUT, null);
    // Not back in the raid, so its items stay behind (before anything is stored for retrieval).
    leaveTheatreItems(player);
    if (left.fight) {
      Retrieval.storeAfterWipe(player, { free: left.mode === "entry" });
      player.sendMessage("Your party could not be found. A magical chest has retrieved some of your items; you can collect them from it outside of the Theatre of Blood.");
    }
  }
  // A completed Entry Mode raid restored by its own login hook (registered first) keeps them in its reward room.
  if (Shared.inTheatre(player.getLocation()) && !Entry.hasRaid(player)) {
    leaveTheatreItems(player);
    player.moveTo(Shared.loc(Shared.OUTSIDE));
  }
}

/** "player:bootstrap-complete" and "gameframe:ready" (Play on the welcome screen): a login's game window is up. */
function showRaidAfterLogin({ player }) {
  raidIn(player)?.showAfterLogin(player);
}

/**
 * The treasure-room door (3x4) is used from two tiles south of it, as captured (the row
 * between is the throne's step): walk there rather than to the door.
 */
function routeToTreasureRoom(event) {
  if (event.objectId !== OBJECT.TREASURE_ROOM || !raidIn(event.player)) return;
  const door = event.object.getLocation();
  const x = Math.max(door.getX(), Math.min(door.getX() + TREASURE_DOOR_WIDTH - 1, event.player.getLocation().getX()));
  event.destination = { x, y: door.getY() - TREASURE_DOOR_REACH, z: door.getZ() };
}

module.exports = function registerTheatreRaid(api) {
  Shared.bind(api);
  api.persistAttribute(Raid.ATTR_LOGOUT, undefined, { boundToPlace: true });
  Shared.onObject(api, OBJECT.BARRIER, passBarrier);
  Shared.onObject(api, [OBJECT.PASSAGE, OBJECT.XARPUS_DOOR, OBJECT.TREASURE_ROOM], usePassage);
  api.onObjectRoute(routeToTreasureRoom);
  Shared.onObject(api, [OBJECT.ORATOR, OBJECT.ORATOR_SEATED], talkToOrator);
  api.onShouldDropItemsOnDeath(keepItemsOnDeath);
  api.onCustomEvent("player:death-dangerous", dangerousInTheatre);
  api.onPlayerBeforeDeath(fallInTheatre);
  api.onPlayerDeath(dieInTheatre);
  api.onCanBank(refuseImp);
  api.onPlayerLogin(returnAfterLogout);
  api.onCustomEvent("player:bootstrap-complete", showRaidAfterLogin);
  api.onCustomEvent("gameframe:ready", showRaidAfterLogin);
  api.onPlayerDealtDamage(trackDamage);
  api.onCanAttack(roomRefusesAttack);
  api.onNpcHitModify(roomModifiesHit);
  api.onCombatHitDamage(roomResistsRolledHit);
  api.onNpcBeforeDeath(roomHoldsOn);
};

Object.assign(module.exports, { passBarrier, usePassage, talkToOrator, dieInTheatre, returnAfterLogout });
