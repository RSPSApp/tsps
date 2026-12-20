"use strict";

const { server, data } = require("./Game.BotScripts");
const { getWeaponId, resolveOffensiveSpell } = require("./PvpCombatRuntimeCache.BotScripts");
const PvpEffects = require("./PvpEffects.BotScripts");
const { speakTurn, handleEvent } = require("./PvpChatter.BotScripts");
const FightObserver = require("./FightObserver.BotScripts");
const { runOwnTurn } = require("../BotState.BotScripts");

/**
 * One PvP turn for a bot: re-gear after death, fight a live target, otherwise seek one (and wander
 * a hotspot while none is found). The pvp_fighter bot script runs this every turn; the pvp_engage
 * overlay (a bot defending itself or its owner) runs it with exitWhenIdle, ending once the fight is
 * over. Returns "running", "success" (idle with exitWhenIdle) or "failed" (no PvP state).
 */
function pvpTurn({ player, state, controller, nowMs, exitWhenIdle = false }) {
  if (!player || !state || !state.pvp || typeof controller?.tick !== "function") {
    return "failed";
  }
  const S = server();
  // Its fight chatter first: a dying bot still says its last line.
  // The fights on its screen (who targets whom, prayers, a health bar that jumped, a death): handled once.
  for (const event of FightObserver.observe(S)) {
    handleEvent(event);
    if (event.type === "defeated") require("./PvpRuntime.BotScripts").handleDefeated(event, S);
  }
  speakTurn();
  // What the world's events gave it to do (a kill it saw), now on its own turn.
  runOwnTurn(state, nowMs);
  if (S.client.read.healthRatio(player) <= 0 || S.client.read.dying(player)) {
    return "running";
  }
  // Wilderness switches clear autocast. Restore it before any attack, including retaliation.
  const weapon = getWeaponId(player);
  if (weapon === data().items.ANCIENT_STAFF) {
    const spell = resolveOffensiveSpell(player);
    if (spell && S.client.read.autocastSpell(player) !== spell) PvpEffects.autocast(player, spell);
  } else if (state.pvp.f2pAutocast && weapon === state.pvp.generatedPrimaryWeaponId &&
      !S.client.read.autocastSpell(player) && S.client.queries.canCast(player, state.pvp.f2pAutocast)) {
    PvpEffects.autocast(player, state.pvp.f2pAutocast);
  }
  // Its own upkeep first (boosts, a retreat, eating when hit): the turn goes to that when it acts.
  if (controller.tickSupport?.({ player, state, nowMs })?.skip === true) {
    return "running";
  }
  controller.ensureLoadout(player, state);
  // A fight another bot started with it (the engine pairs two bots): it answers on its own turn.
  controller.answerEngagement?.(player, state);
  if (state.pvp.retreat) {
    return "running";
  }
  const targetAlive = [S.client.read.attacker(player), S.client.read.target(player), state.pvp.targetPlayer].some((target) =>
    !!target && S.client.read.online(target) && S.client.read.healthRatio(target) > 0);
  if (targetAlive) {
    controller.tick({ player, state, nowMs });
    return "running";
  }
  if (exitWhenIdle) {
    return "success";
  }
  // Stay available for a PJ while the plan waits to restore its loadout (`onKill`). Incoming fights still run above.
  if (!state.pvp.restoreWaiting && nowMs >= Number(state.pvp.nextActionAt ?? 0)) {
    controller.seek({ player, state, nowMs });
  }
  if (!state.pvp.targetUsername) {
    controller.wanderWhileSeeking?.({ player, state, nowMs });
  }
  return "running";
}

// The PvP engine and the bots' states, for the pvp_fighter script (bound at boot by PluginBoot).
let bound = null;
function bindPvpRuntime(runtime) {
  bound = runtime;
}
function pvpRuntime() {
  if (!bound) throw new Error("The PvP engine is not running (BotScripts is not started)");
  return bound;
}

module.exports = { pvpTurn, bindPvpRuntime, pvpRuntime };
