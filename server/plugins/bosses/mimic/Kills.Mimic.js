"use strict";

/**
 * The Mimic's kill count, fight time and personal best (see ../Mimic.plugin.js for sources).
 *
 * The Wiki's Combat Achievements/Bosses table (revision 15428589) shows a personal best on the
 * Mimic's boss page, so the fight is timed. No capture has the Mimic (rsprox has none of npcs
 * 7979, 8633 or 8635-8637, and no Mimic kill-count line), so these follow the captured lines of
 * other bosses and are ours where they are the Mimic's own:
 * - the clock starts as the casket is challenged and stops at the killing blow (ours);
 * - once the death animation has played, "Your Mimic kill count is: N." (total_mimic_kills through
 *   Combat Achievements, data/monsters.json countedByEvent), then the fight duration against the
 *   best, both before any Combat Achievement the kill finishes (Hespori's and Amoxliatl's captured
 *   order). "Mimic" drops "The" as the Leviathan's, Whisperer's and Hueycoatl's lines do (ours);
 * - the duration is m:ss, or m:ss.cc with precise timing on, as Araxxor's and the Alchemical
 *   Hydra's captured kills print theirs.
 * A death, a logout or leaving by the keyhole removes the Mimic unkilled: no time, no kill.
 */

const Shared = require("./Shared.Mimic");
const { sendBossKillCount } = require("../../interface/BossKillCount.plugin");

/** The Combat Achievements monster (cache enum 3970) and the name the lines and broadcasts use. */
const MONSTER = "Mimic, The";
const BOSS_NAME = "Mimic";
const BEST_TICKS_ATTRIBUTE = "mimic:best-ticks";

/** The challenged Mimic -> { owner, startedAt, endedAt } (process cycles). */
const clocks = new WeakMap();
let pluginApi = null;

/** The game tick; 0 where there is no world (fake test cores). */
function cycle() {
  return Number(Shared.core()?.World?.getProcessCycle?.()) || 0;
}

/** Whether the player has precise timing on (the "option_precise_timing" varbit). */
function preciseTiming(player) {
  const id = Shared.core()?.CacheDefinitions?.getVarbitId?.("option_precise_timing");
  return Number.isInteger(id) && player?.getPacketSender?.()?.getVarbit?.(id) === 1;
}

/** A fight's length as kill lines print it: m:ss to the nearest second, or m:ss.cc. */
function formatTicks(ticks, precise = false) {
  const pad = (value) => String(value).padStart(2, "0");
  if (!precise) {
    const seconds = Math.round(ticks * 0.6);
    return `${Math.floor(seconds / 60)}:${pad(seconds % 60)}`;
  }
  const centis = Math.round(ticks * 60);
  return `${Math.floor(centis / 6000)}:${pad(Math.floor((centis % 6000) / 100))}.${pad(centis % 100)}`;
}

function bestTicks(player) {
  return Number(player?.getAttribute?.(BEST_TICKS_ATTRIBUTE)) || 0;
}

/** Challenge.Mimic: the casket has woken for `player`, and the clock starts. */
function start(player, npc) {
  if (!player || !npc) return;
  clocks.set(npc, { owner: player, startedAt: cycle(), endedAt: null });
}

/** The killing blow stops the clock; the death animation is not part of the fight. */
function beforeDeath(event) {
  const clock = clocks.get(event?.npc);
  if (!clock || event.preventDeath || clock.endedAt !== null) return;
  clock.endedAt = cycle();
}

/** The kill: credited to the challenger only, as the fight is theirs alone. */
function died({ npc, killer }) {
  const clock = clocks.get(npc);
  if (!clock) return;
  clocks.delete(npc);
  if (npc.getId?.() !== Shared.ids().BOSS) return;
  const player = killer?.getAsPlayer?.() ?? killer;
  if (!player || player !== clock.owner) return;
  credit(player, Math.max(0, (clock.endedAt ?? cycle()) - clock.startedAt));
}

function credit(player, ticks) {
  const best = bestTicks(player);
  const newBest = !best || ticks < best;
  if (newBest) {
    player.setAttribute(BEST_TICKS_ATTRIBUTE, ticks);
    pluginApi.emitCustomEvent("boss:personal-best", { player, boss: BOSS_NAME, ticks });
  }
  const precise = preciseTiming(player);
  const duration = newBest
    ? `Fight duration: <col=ff0000>${formatTicks(ticks, precise)}</col> (new personal best)`
    : `Fight duration: <col=ff0000>${formatTicks(ticks, precise)}</col>. Personal best: ${formatTicks(best, precise)}`;
  let announced = false;
  pluginApi.emitCustomEvent("combat-achievements:kill", {
    player,
    monster: MONSTER,
    announce: (kills) => {
      announced = true;
      sendBossKillCount(player, `Your ${BOSS_NAME} kill count is: <col=ff0000>${kills}</col>.`);
      player.sendMessage(duration);
    },
  });
  // Without Combat Achievements there is no kill count to tell; the time still stands.
  if (!announced) player.sendMessage(duration);
}

/** The boss page's personal best (varp 261), in ticks. */
function answerPersonalBest(request) {
  if (request?.monster !== MONSTER) return;
  const best = bestTicks(request.player);
  if (best > 0) request.best = best;
}

/** The boss page's "Reset time". */
function resetBest(request) {
  if (request?.monster !== MONSTER || !request.player) return;
  request.player.setAttribute(BEST_TICKS_ATTRIBUTE, 0);
  request.handled = true;
}

function attach(api) {
  pluginApi = api;
  api.persistAttribute(BEST_TICKS_ATTRIBUTE, 0);
  api.onNpcBeforeDeath(beforeDeath);
  api.onNpcDeath(died);
  api.onCustomEvent("combat-achievements:personal-best", answerPersonalBest);
  api.onCustomEvent("combat-achievements:reset-best", resetBest);
}

module.exports = { attach, start, beforeDeath, died, formatTicks, answerPersonalBest, resetBest,
  MONSTER, BOSS_NAME, BEST_TICKS_ATTRIBUTE };
