"use strict";

const { server } = require("./Game.PlayerScripts");

/**
 * One PvP turn for a bot: re-gear after death, fight a live target, otherwise seek one (and wander
 * a hotspot while none is found). The pvp_fighter player script runs this every turn; the pvp_engage
 * overlay (a bot defending itself or its owner) runs it with exitWhenIdle, ending once the fight is
 * over. Returns "running", "success" (idle with exitWhenIdle) or "failed" (no PvP state).
 */
function pvpTurn({ player, state, controller, nowMs, exitWhenIdle = false }) {
  if (!player || !state || !state.pvp || typeof controller?.tick !== "function") {
    return "failed";
  }
  const S = server();
  if (S.hitpoints(player) <= 0 || S.dying(player)) {
    return "running";
  }
  controller.ensureLoadout(player, state);
  if (state.pvp.retreat) {
    return "running";
  }
  const targetAlive = [S.attacker(player), S.target(player), state.pvp.targetPlayer].some((target) =>
    !!target && S.online(target) && S.hitpoints(target) > 0);
  if (targetAlive) {
    controller.tick({ player, state, nowMs });
    return "running";
  }
  if (exitWhenIdle) {
    return "success";
  }
  if (nowMs >= Number(state.pvp.nextActionAt ?? 0)) {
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
  if (!bound) throw new Error("The PvP engine is not running (PlayerScripts is not started)");
  return bound;
}

module.exports = { pvpTurn, bindPvpRuntime, pvpRuntime };
