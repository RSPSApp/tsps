"use strict";

/**
 * Varrock Museum Kudos total. Loaded on a free-to-play world by MuseumKudos, and used by the
 * members Museum on a members world. Free-to-players can earn the five Kudos from the Camdozaal
 * relics (Wiki: Kudos), so the award has to exist where the members museum does not.
 *
 * rsprox 3278, 1757, 1843, 1723, 960: every vm_kudos rise comes with this spam message and synth
 * sound 3653 on the same tick.
 */
const KUDOS_ATTRIBUTE = "museum:kudos";
const VARBIT_VM_KUDOS = 3637; // cache gameval vm_kudos: varp 1010, bits 0-10
const GET_EVENT = "museum:get-kudos";
const AWARD_EVENT = "museum:award-kudos";
const CHANGED_EVENT = "museum:kudos-changed";
const KUDOS_MESSAGE = "You have earned Kudos with the Museum!";
const SOUND_KUDOS = 3653;

function kudosOf(player) {
  return Number(player.getAttribute(KUDOS_ATTRIBUTE)) || 0;
}

function sendVarbit(player) {
  const value = Math.max(0, Math.min(2047, Math.floor(kudosOf(player))));
  player.getPacketSender().sendVarbit(VARBIT_VM_KUDOS, value);
}

function award(api, player, amount, source) {
  const next = kudosOf(player) + amount;
  player.setAttribute(KUDOS_ATTRIBUTE, next);
  sendVarbit(player);
  player.getPacketSender().sendTypedMessage(api.core.ChatType.SPAM, KUDOS_MESSAGE);
  player.getPacketSender().sendSound(SOUND_KUDOS, 255, 0);
  api.emitCustomEvent(CHANGED_EVENT, { player, kudos: next, amount, source });
  return next;
}

function answerGet(request) {
  if (!request?.player) return;
  request.kudos = kudosOf(request.player);
}

function answerAward(api, request) {
  if (!request?.player || !(request.amount > 0)) return;
  request.kudos = award(api, request.player, request.amount, request.source);
}

function register(api) {
  api.persistAttribute(KUDOS_ATTRIBUTE, 0);
  api.onCustomEvent(GET_EVENT, answerGet);
  api.onCustomEvent(AWARD_EVENT, (request) => answerAward(api, request));
  api.onPlayerLogin(({ player }) => { if (player) sendVarbit(player); });
}

module.exports = { KUDOS_ATTRIBUTE, register, award, kudosOf };
