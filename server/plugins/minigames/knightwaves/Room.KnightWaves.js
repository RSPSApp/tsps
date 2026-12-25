"use strict";

/**
 * The training room (recording local 1003266): each visit is the player's own copy of it. The knights come one at a
 * time, the next as the last one falls. Leaving, dying, teleporting or logging out keeps the knight being fought, and a
 * death costs nothing.
 */
const { createQuestScenes } = require("../../quests/QuestScenes");
const { startDialogue } = require("../../quests/QuestRuntime");
const { died } = require("../../world/Landing");
const Entering = require("../../combat/EnteringInCombat");
const Common = require("./Common.KnightWaves");

const SCENE = "knight-waves";
const MERLIN = 3529;
const PUFF = { graphic: 1180, height: 124, delay: 34 };
/** Ticks he stands in his smoke before he comes for the player: the first knight, and the ones after him (t407-410). */
const STANDS = { first: 0, next: 2 };
const DEATH_JINGLE = 90;
const DOOR_X = 2751;

/** player -> { scene, npc, index, deadline, won } while they are in the room. */
const sessions = new Map();
let Scenes = null;

const sessionOf = (player) => sessions.get(player) ?? null;

function merlinSays(player, npcId, text, after) {
  startDialogue(Common.api, player, { npcId }, [{ npc: [text] }, ...(after ? [{ exec: after }] : [])]);
}

/** Why the player may not go in, or null. */
function refusal(player) {
  if (!Common.kingsRansomComplete(player)) return Common.MESSAGES.needKingsRansom;
  if (Common.completed(player) >= Common.COMPLETE) return Common.MESSAGES.complete;
  if (player.getAttribute("pets:current")?.isRegistered?.() === true) return Common.MESSAGES.follower;
  return null;
}

function showBox(player, text) {
  const { DialogueChainBuilder, EndDialogue, StatementDialogue } = Common.core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text), new EndDialogue(1)));
}

/** Into a new copy, or a box saying why not. */
function enterRoom(player) {
  if (sessions.has(player)) return false;
  const refused = refusal(player);
  if (refused) {
    showBox(player, refused);
    return false;
  }
  if (Entering.refused(player)) return false;
  const { ROOM } = Common;
  const scene = Scenes.open(player, SCENE, [[ROOM.minX, ROOM.maxX, ROOM.minY, ROOM.maxY, ROOM.z]],
    { canTeleport: () => true, npcAggression: () => null, allowSummonPet: false, barsFollowers: true, musicTrack: Common.MUSIC, process: () => tick(player) },
    { instance: Common.COPY, at: Common.INSIDE, exit: Common.OUTSIDE });
  // What the Hardcore groups' and the Ring of Life's lists (modes/data) know the room by.
  player.getPrivateArea().pluginName = "KnightWaves";
  const session = { scene, npc: null, index: Common.completed(player), deadline: Infinity, won: false };
  sessions.set(player, session);
  Common.core.PrayerHandler.resetAll(player);
  player.getPacketSender().sendVarbit(Common.KNIGHT_WAVES_STATE_VARBIT, session.index);
  player.sendMessage(Common.MESSAGES.enter);
  Scenes.later(scene, Common.FIRST_KNIGHT_TICKS, () => summon(player, session, 0, STANDS.first));
  return true;
}

function summon(player, session, delay, stands) {
  if (sessions.get(player) !== session || died(player)) return;
  session.index = Common.completed(player);
  const npc = Scenes.actor(session.scene, Common.knightAt(session.index).id, Common.SPAWN, [Common.SPAWN[0], Common.SPAWN[1] - 1]);
  if (!npc) return;
  session.npc = npc;
  session.deadline = Common.core.World.getProcessCycle() + Common.TIMEOUT_TICKS;
  npc.performGraphic(Common.core.Graphic.atHeight(PUFF.graphic, PUFF.height, delay));
  Scenes.later(npc, stands + 1, () => {
    if (session.npc === npc && npc.getHitpoints() > 0 && !died(player)) npc.getCombat().attack(player);
  });
}

/** The knight gives up waiting without a word. */
function tick(player) {
  const session = sessions.get(player);
  if (!session?.npc || session.npc.getHitpoints() <= 0 || Common.core.World.getProcessCycle() < session.deadline) return;
  Scenes.removeActor(session.scene, session.npc);
  session.npc = null;
}

/** His count and the next knight come as he starts to fall (t407, t960). */
function knightFalls({ npc }) {
  const player = npc?.__questSceneOwner;
  const session = player ? sessions.get(player) : null;
  if (!session || session.npc !== npc) return;
  session.npc = null;
  if (session.index + 1 < Common.COMPLETE) {
    Common.setCompleted(player, session.index + 1);
    summon(player, session, PUFF.delay, STANDS.next);
    return;
  }
  // Lancelot's fall is a win however the room is left from here.
  session.won = true;
  Scenes.later(session.scene, Common.VICTORY_TICKS, () => leaveTo(player, Common.OUTSIDE));
}

function leaveTo(player, destination) {
  player.getMovementQueue().reset();
  Scenes.end(player, false);
  player.moveTo(Common.tile(destination));
}

/** Every way out of the copy comes through here. */
function sceneEnded(player, scene, logout) {
  const session = sessions.get(player);
  if (session?.scene !== scene) return;
  sessions.delete(player);
  if (!session.won) return;
  Common.setCompleted(player, Common.COMPLETE);
  Common.api.emitCustomEvent("knight-waves:completed", { player });
  if (!logout && !died(player)) queueMicrotask(() => congratulate(player));
}

function congratulate(player) {
  if (player.isRegistered?.() === false) return;
  // Someone who left another way as he fell has their reward, not his farewell.
  if (!player.getLocation().equals(Common.tile(Common.OUTSIDE))) return;
  const [x, y, z] = Common.MERLIN_AT;
  const merlin = Common.api.spawnNpc({ id: MERLIN, x, y, z, owner: player, ownerOnly: true, wanderRadius: 0 });
  if (merlin) {
    merlin.__skipDefaultRespawn = true;
    merlin.__knightWavesMerlin = true;
    merlin.setPositionToFace(player.getLocation());
    Scenes.later(merlin, Common.MERLIN_STAYS_TICKS, () => Common.api.removeNpc(merlin));
  }
  merlinSays(player, MERLIN, Common.MESSAGES.victory, () => showBox(player, Common.MESSAGES.reward));
}

/** A word with him before he is gone (t4336). */
function talkToMerlin(event) {
  if (!event.npc?.__knightWavesMerlin) return;
  event.handled = true;
  startDialogue(Common.api, event.player, { npcId: MERLIN }, [
    { player: ["Hello."] },
    { npc: ["Excuse me for rushing off like this, but I must get back to my workroom."] },
  ]);
}

/** Nothing is said of a death in here. */
function dying(event) {
  if (sessions.has(event.player)) event.announce = false;
}

function playerDied(event) {
  if (!sessions.has(event.player)) return;
  event.handled = true;
  leaveTo(event.player, Common.DEATH);
  event.player.getPacketSender().sendJingle(DEATH_JINGLE);
}

function keepItems(event) {
  if (event.player && sessions.has(event.player)) event.shouldDrop = false;
}

/** Whether these are the room's doors, on the castle's map or in a copy. */
function isTrainingDoor(player, objectId, location) {
  const doors = Common.core.ObjectIdentifiers;
  if (objectId !== doors.LARGE_DOOR_73 && objectId !== doors.LARGE_DOOR_74) return false;
  if (sessions.has(player)) return true;
  return location?.x === DOOR_X && (location?.y === 3507 || location?.y === 3508) && location?.z === Common.ROOM.z;
}

function door(request) {
  const { player, objectId } = request;
  if (request.handled || !player || !isTrainingDoor(player, objectId, request.location)) return;
  request.handled = true;
  if (sessions.has(player)) leaveTo(player, Common.OUTSIDE);
  else enterRoom(player);
}

/** Saved on the training floor from before it was a copy: they wake outside the doors. */
function login({ player }) {
  const at = player.getLocation();
  const { ROOM } = Common;
  if (at.getZ() === ROOM.z && at.getX() > DOOR_X && at.getX() <= ROOM.maxX && at.getY() >= ROOM.minY && at.getY() <= ROOM.maxY) {
    player.moveTo(Common.tile(Common.OUTSIDE));
  }
  player.getPacketSender().sendVarbit(Common.KNIGHT_WAVES_STATE_VARBIT, Common.completed(player));
  player.getPacketSender().sendVarbit(Common.INSTRUCTED_VARBIT, player.getAttribute(Common.INSTRUCTED_ATTRIBUTE) === true ? 1 : 0);
}

function attachRoom(api) {
  Scenes = createQuestScenes(api, { recoveryAttribute: "knight-waves:exit", onEnd: sceneEnded });
  api.onCustomEvent("door:toggle", door);
  api.onNpcDeathAnimation(knightFalls);
  api.onNpcInteraction(talkToMerlin);
  api.onPlayerBeforeDeath(dying);
  api.onPlayerDeath(playerDied);
  api.onShouldDropItemsOnDeath(keepItems);
  api.onPlayerLogin(login);
  api.onPlayerLogout(({ player }) => { if (sessions.has(player)) Scenes.end(player, true); });
}

module.exports = { attachRoom, enterRoom, sessionOf, merlinSays, sessions };
