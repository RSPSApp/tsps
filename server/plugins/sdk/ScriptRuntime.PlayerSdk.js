"use strict";

const Runner = require("./Runner.PlayerSdk");
const { runScript, getScript, resolveParams, parseParamText, describeParams } = require("./Script.PlayerSdk");

// Runs bot scripts for deployed bots. Every script is offered to the bots runtime as a routine
// (`script_<id>`) whose one Brain action keeps the script running through the Runner: a script
// that fails starts again after a back-off, one that makes no progress is failed by the Brain's
// stall check, and its status is kept on the bot for ::botinfo and the MCP.

const PARAMS_ATTRIBUTE = "bot-scripts:params";
const STATUS_ATTRIBUTE = "bot-scripts:status";
const BACKOFF_MS = [5_000, 15_000, 30_000, 60_000];
const MAX_FAILURES = 6;
const ROUTINE_PREFIX = "script_";

/** Start `script` for a player through the Runner (the MCP's run_script and the routine both use it). */
function startScript({ username, script, params = {}, createSdk, kind = "script", origin = null }) {
  const resolved = resolveParams(script, params);
  return Runner.start({
    username, createSdk, kind, name: script.id, params: resolved, origin,
    run: (sdk, bot, log, runParams, state) => runScript(script, { sdk, bot, log, state, params: runParams, lookup: getScript }),
  });
}

// What a deployed script bot shows as progress: moving, items, experience or hitpoints changing.
function progressSignature(player) {
  const at = player.getLocation?.();
  const items = player.getInventory?.()?.getItems?.() ?? [];
  const xp = player.getSkillManager?.()?.getTotalExp?.() ?? 0;
  return `${at?.getX?.()},${at?.getY?.()},${at?.getZ?.()}|${items.map((item) => (item ? `${item.getId()}x${item.getAmount()}` : "")).join(",")}|${xp}|${player.getHitpoints?.()}`;
}

/** The Brain action running `script` for one deployed bot. */
function scriptAction(script, createSdk) {
  const runs = new WeakMap();
  const setStatus = (player, run, extra = {}) => player.setAttribute?.(STATUS_ATTRIBUTE, {
    script: script.id, status: run.execution?.status ?? "starting", failures: run.failures,
    error: run.execution?.error ?? null, retryAt: run.retryAt ?? null, ...extra,
  });
  return {
    id: `${ROUTINE_PREFIX}${script.id}`,
    update(ctx) {
      const player = ctx.player;
      let run = runs.get(player);
      if (!run) runs.set(player, run = { execution: null, failures: 0, retryAt: 0, signature: progressSignature(player) });
      const execution = run.execution;
      if (execution?.status === "running") return "running";
      if (execution?.status === "finished") {
        run.execution = null;
        run.failures = 0;
        setStatus(player, run, { status: "finished" });
        return "success";
      }
      if (execution && (execution.status === "superseded" || execution.status === "restart")) {
        // Replaced from outside (a takeover, new parameters): not the script's failure. Start again now.
        run.execution = null;
      } else if (execution && execution.status !== "running") {
        // Failed, cancelled or timed out: count and back off.
        run.execution = null;
        run.failures += 1;
        run.retryAt = ctx.nowMs + BACKOFF_MS[Math.min(run.failures - 1, BACKOFF_MS.length - 1)];
        setStatus(player, run, { status: execution.status, error: execution.error });
        if (run.failures >= MAX_FAILURES) return "failed";
      }
      if (ctx.nowMs < run.retryAt) return "running";
      try {
        run.execution = startScript({ username: player.getUsername(), script, params: player.getAttribute?.(PARAMS_ATTRIBUTE) ?? {}, createSdk });
        setStatus(player, run);
      } catch (error) {
        player.setAttribute?.(STATUS_ATTRIBUTE, { script: script.id, status: "failed", error: error.message, failures: run.failures });
        return "failed";
      }
      return "running";
    },
    madeProgress(ctx) {
      const run = runs.get(ctx.player);
      if (!run) return true;
      const signature = progressSignature(ctx.player);
      const moved = signature !== run.signature;
      run.signature = signature;
      return moved;
    },
    stop(ctx) {
      const run = runs.get(ctx.player);
      if (run?.execution?.status === "running") run.execution.stop("cancelled", "The bot's routine ended");
      runs.delete(ctx.player);
    },
  };
}

/**
 * One routine per script for the bots runtime (`bots:collect-definitions`): deployable from
 * ::bots with the usual setup fields plus the script's parameters.
 */
function scriptRoutine(script, createSdk) {
  return {
    id: `${ROUTINE_PREFIX}${script.id}`,
    name: script.name,
    repeat: script.repeat ?? true,
    capacity: script.capacity ?? 100,
    ...(script.spawnSetup ? { spawnSetup: script.spawnSetup } : {}),
    ...(script.setup ? { accountSetup: script.setup } : {}),
    deploymentOverrides: ["location", "skills", "inventory", "equipment", "params"],
    // The ::bots setup screen edits parameters through these, without loading the SDK itself.
    script: Object.freeze({
      id: script.id,
      params: script.params,
      resolveParams: (params) => resolveParams(script, params),
      parseParamText: (text, previous) => parseParamText(script, text, previous),
      describeParams: (overrides) => describeParams(script, overrides),
      paramsAttribute: PARAMS_ATTRIBUTE,
    }),
    createActions: () => [scriptAction(script, createSdk)],
  };
}

module.exports = { startScript, scriptAction, scriptRoutine, progressSignature, PARAMS_ATTRIBUTE, STATUS_ATTRIBUTE, ROUTINE_PREFIX };
