"use strict";

const Common = require("./Common.MaggotKing");
const Instance = require("./Instance.MaggotKing");
const Scoreboard = require("./Scoreboard.MaggotKing");
const Supplies = require("./Supplies.MaggotKing");
const KILLS_ATTRIBUTE = "maggot-king:kills";
const BEST_TICKS_ATTRIBUTE = "maggot-king:best-ticks";
const MONSTER = "Maggot King";
// Live times the fight from the boss's add to the kill message, both as a recording shows them: the
// add shows two ticks after the spawn task runs, the message one tick after it, so one tick is lost.
const SPAWN_SYNC_TICKS = 1;

function answerKillCount({ player, counts }) {
  const value = player.getAttribute(KILLS_ATTRIBUTE);
  if (typeof value !== "number" && typeof value !== "string") return;
  const kills = Number(value);
  if (Number.isSafeInteger(kills) && kills > 0) counts[MONSTER] = kills;
}

function grave(request) {
  if (!Instance.sessionOf(request.player)) return;
  const [x, y, z] = Common.data.outside;
  request.tile = { x, y, z };
  if (Number(request.player.getAttribute(KILLS_ATTRIBUTE) ?? 0) < 5) request.feeMultiplier = 0.25;
}
function death(event) {
  const session = Instance.sessionOf(event.player);
  if (!session) return;
  // The dangerous-death item/grave pass already ran. Only its respawn destination changes: live puts the player at
  // Vampyrium's own Castle Drakan, inside Vampyrium's map (recording 1003236: the death animation at tick 1672, the teleport at 1676).
  event.handled = true;
  Scoreboard.died(event.player);
  event.player.moveTo(Common.loc(Common.data.respawn));
  Supplies.afterDeath(event.player);
  session.area.leave(event.player, false);
}
/** Combat Achievements' count for the King (it counts the death itself), or 0 when it doesn't answer. */
function countedKills(player) {
  const request = { player, monster: MONSTER };
  Common.api()?.emitCustomEvent("combat-achievements:count", request);
  return Number.isSafeInteger(request.total) && request.total > 0 ? request.total : 0;
}
/** A fight's length as live prints it: m:ss, the ticks from the boss's spawn to its removal rounded to the second. */
function formatDuration(ticks) {
  const seconds = Math.max(0, Math.round(ticks * 0.6));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function tellDuration(player, ticks) {
  if (!(ticks > 0)) return;
  const best = Number(player.getAttribute(BEST_TICKS_ATTRIBUTE)) || 0;
  const time = formatDuration(ticks);
  Common.api().emitCustomEvent("boss:timed", { player, boss: MONSTER, ticks });
  if (best <= 0 || ticks < best) {
    player.setAttribute(BEST_TICKS_ATTRIBUTE, ticks);
    Common.api().emitCustomEvent("boss:personal-best", { player, boss: MONSTER, ticks });
    player.sendMessage(`Fight duration: <col=ff0000>${time}</col> (new personal best)`);
    return;
  }
  player.sendMessage(`Fight duration: <col=ff0000>${time}</col>. Personal best: ${formatDuration(best)}`);
}

function kill({ npc, killer }) {
  const session = npc?.__maggotKingSession;
  if (!session || session.player !== killer || session.ended) return;
  const count = Math.max(0, Number(killer.getAttribute(KILLS_ATTRIBUTE) ?? 0)) + 1;
  killer.setAttribute(KILLS_ATTRIBUTE, count);
  // One number: the shared count (what the boss page shows) when it is ahead of the saved one.
  const kills = Math.max(count, countedKills(killer));
  require("../../interface/BossKillCount.plugin").sendBossKillCount(killer, `Your Maggot King kill count is: <col=ff0000>${kills}</col>.`);
  const ticks = Common.core().World.getProcessCycle() - session.spawnCycle - SPAWN_SYNC_TICKS;
  Scoreboard.killed(ticks);
  tellDuration(killer, ticks);
}
function teleported({ player }) {
  const session = Instance.sessionOf(player);
  if (session && player.getPrivateArea() !== session.area) {
    // A teleport may already have attached the player to a different private scene.
    session.area.detach(player);
    session.close();
    session.area.destroy();
  }
}
function shutdown() {
  for (const session of [...Instance.sessions.values()]) {
    session.pendingLoot?.(true);
    session.player.moveTo(Common.loc(Common.data.outside));
    session.area.leave(session.player, false);
  }
}
function attach(api) {
  api.persistAttribute(KILLS_ATTRIBUTE, 0);
  api.persistAttribute(BEST_TICKS_ATTRIBUTE, 0);
  api.onCustomEvent("combat-achievements:kill-count", answerKillCount);
  api.onCustomEvent("gravestones:grave-location", grave);
  api.onCustomEvent("teleport:landed", teleported);
  api.onPlayerDeath(death);
  Scoreboard.attach(api, {
    kills: player => Math.max(Number(player.getAttribute(KILLS_ATTRIBUTE)) || 0, countedKills(player)),
    best: player => Number(player.getAttribute(BEST_TICKS_ATTRIBUTE)) || 0,
    format: formatDuration,
  });
  api.onNpcDeath(kill);
  api.onServerShutdown(shutdown);
}

module.exports = { attach, death, KILLS_ATTRIBUTE, BEST_TICKS_ATTRIBUTE, formatDuration };
