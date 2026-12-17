"use strict";

/**
 * The juveniles and juvinates of Burgh de Rott, Slepe, Meiyerditch and Darkmeyer, held or not, turn into mist and
 * escape a tick after a hit leaves them at 25% of their hitpoints or less, 0 included: they never die of damage.
 *
 * Wiki (Vampyre Juvenile 15305880, Vampyre Juvinate 15392016): they "become mist and retreat at 25% or lower health
 * unless they are held" and "even if they are reduced to 0 hitpoints, they will still turn to mist instead of dying".
 * rsprox, 19 escapes on normal worlds (391, 396, 399, 2503, 3051, 1637):
 * - 18 come the tick after the hit (391 t5241 to t5242, 396 t1926 to t1927, 399 t95 to t96); one comes on the hit's own
 *   tick, from a bow (396 t2875);
 * - a held vampyre escapes too (391 t6143, 2503 t260), against the Wiki's "unless they are held";
 * - a hit to 0 escapes the same way, with no death animation and no drop (3051 t638 to t639);
 * - on the escape tick the player is told "The vampyre transforms into a vaporous cloud and escapes." and the
 *   vampyre says "Ha, ha, ha, time to disappear and rejuvenate!" in a chat head of the form it escapes in
 *   (chathap1); it leaves the world with no drop and no XP;
 * - mist (burgh_juvinate_vampyre_misty, 3x3) appears on that tick with its south-west tile one or two tiles south
 *   and west of the vampyre's, facing the player as they move (face_pathingentity, 391 t5242); it plays
 *   mist_disappear 9 ticks later (all 19) and leaves a tick after that (18; 2503 ends on that tick).
 * No Slayer credit either (Wiki, Slayer task/Vampyres 15434817: a juvenile does not "count for task progression unless
 * the dose of Guthix balance kills it instantly or the feral vampyre is slain as well"). The vampyre comes back after
 * its respawn time (npc-combat-defs.json).
 *
 * Ours: the mist's offset is -1 or -2 on each axis at random, because those four are the only ones recorded ((-1, -1)
 * 8 times, (-2, -1) 5, (-1, -2) 2 and (-2, -2) 4 of 19). The message and the chat head go to the player who last
 * damaged it, the only case recorded. The threshold counts the unheld form's hitpoints, because the escape is only
 * recorded where the held and unheld forms have the same (4439 and 4432); the held Meiyerditch and Darkmeyer
 * juveniles have 85 against their unheld forms' 60 in the cache (the server's monster data gives them 60 as well).
 */
const Common = require("./Common.VampyreJuveniles");
const { release } = require("./Hold.VampyreJuveniles");

const ESCAPE_MESSAGE = "The vampyre transforms into a vaporous cloud and escapes.";
const PARTING_LINE = "Ha, ha, ha, time to disappear and rejuvenate!";
/** chathap1. */
const PARTING_EXPRESSION = 567;
const MIST_NPC = "burgh_juvinate_vampyre_misty";
const MIST_FADE = "mist_disappear";
const MIST_FADE_TICKS = 9;
const MIST_TICKS = 10;
const MIST_OFFSETS = [-1, -2];

let api = null;
/** Vampyres with an escape check waiting for the next tick. */
const pending = new WeakSet();

/** A misting family's vampyre in its own or its held form (a feral one dies). */
function mists(npc) {
  const member = Common.memberOf(npc);
  return member?.family.mist === true && (npc.getId() === member.base || npc.getId() === member.held);
}

/** At 25% of its hitpoints or less, counted against its own (unheld) form (ours). */
function weak(npc) {
  return npc.getHitpoints() * 4 <= npc.getDefinition().getHitpoints();
}

/** Checks the vampyre a tick from now, after every hit of this tick has landed. */
function checkNextTick(npc) {
  if (pending.has(npc)) return;
  pending.add(npc);
  const { CountdownTask, TaskManager } = Common.core();
  TaskManager.submit(new CountdownTask(npc, 1, () => {
    pending.delete(npc);
    if (npc.isRegistered() && !npc.isDyingFunction() && !Common.isLeaving(npc) && weak(npc)) escape(npc);
  }));
}

function offset() {
  return MIST_OFFSETS[Math.floor(Math.random() * MIST_OFFSETS.length)];
}

function spawnMist(at, player) {
  const { Animation, CacheDefinitions, CountdownTask, TaskManager } = Common.core();
  const mist = api.spawnNpc({ id: CacheDefinitions.getNpcId(MIST_NPC), x: at.getX() + offset(), y: at.getY() + offset(), z: at.getZ(), wanderRadius: 0 });
  if (!mist) return;
  if (player) mist.setMobileInteraction(player);
  TaskManager.submit(new CountdownTask(mist, MIST_FADE_TICKS, () => mist.performAnimation(new Animation(CacheDefinitions.getSeqId(MIST_FADE)))));
  TaskManager.submit(new CountdownTask(mist, MIST_TICKS, () => api.removeNpc(mist)));
}

function escape(npc) {
  const { DialogueChainBuilder, NPCDeathTask, NpcDialogue } = Common.core();
  const player = npc.getCombat().getLastDamager();
  const head = npc.getId();
  const name = npc.getCurrentDefinition().getName();
  const at = npc.getLocation().clone();
  leaving({ npc });
  npc.getCombat().reset();
  new NPCDeathTask(npc).remove();
  spawnMist(at, player);
  if (!player) return;
  player.sendMessage(ESCAPE_MESSAGE);
  const chain = new DialogueChainBuilder();
  chain.add(new NpcDialogue(0, head, PARTING_LINE, name, PARTING_EXPRESSION));
  player.getDialogueManager().startDialogues(chain);
}

/**
 * "vampyres:leaving" { npc }: `npc` leaves the world now, by this escape or the Sins of the Father trek's: its hold
 * ends, and no escape, hold or potion acts on it any more.
 */
function leaving({ npc }) {
  Common.leave(npc);
  release(npc);
}

/** "combat:damage-apply" { target, hit }: any damage, before it lands. */
function damaged({ target }) {
  if (mists(target) && !target.isDyingFunction()) checkNextTick(target);
}

/** At 0 it does not die: it escapes a tick after the hit like any other. */
function beforeDeath(event) {
  const { npc } = event;
  if (!mists(npc)) return;
  event.preventDeath = true;
  checkNextTick(npc);
}

function attachMist(pluginApi) {
  api = pluginApi;
  api.onCustomEvent("combat:damage-apply", damaged);
  api.onCustomEvent("vampyres:leaving", leaving);
  api.onNpcBeforeDeath(beforeDeath);
}

module.exports = { attachMist };
