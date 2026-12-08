"use strict";

const Runner = require("./Runner.PlayerSdk");
const { runScript, getScript, resolveParams, parseParamText, describeParams } = require("./Script.PlayerSdk");

// Runs bot scripts for deployed bots. Every script is offered to the bots runtime as a routine
// (`script_<id>`) whose one Brain action keeps the script running through the Runner: a script
// that fails starts again after a back-off, one that makes no progress is failed by the Brain's
// stall check, and its status is kept on the bot for ::botinfo and the MCP.
//
// A tick script deployed as a routine runs inside the bot's turn: the routine's Brain action calls
// `tick(ctx)` itself, once per update, in the tick slot the bot's brain has, and its clicks act at
// once (an immediate SDK), so it reads their result in the same tick. That is what reactive play
// such as PvP needs, and it plays exactly as the brain it replaces. Its run is still a Runner
// execution, so takeovers, new parameters, ::botinfo and the MCP see it like any other.

const PARAMS_ATTRIBUTE = "bot-scripts:params";
const STATUS_ATTRIBUTE = "bot-scripts:status";
const BACKOFF_MS = [5_000, 15_000, 30_000, 60_000];
const MAX_FAILURES = 6;
const ROUTINE_PREFIX = "script_";

/** Start `script` for a player through the Runner (the MCP's run_script and the routine both use it). */
function startScript({ username, script, params = {}, createSdk, kind = "script", origin = null, timeoutMs }) {
  const resolved = resolveParams(script, params);
  return Runner.start({
    username, createSdk: (options) => createSdk({ ...options, allowServer: true }), kind, name: script.id, params: resolved, origin, timeoutMs,
    run: (sdk, bot, log, runParams, state) => runScript(script, { sdk, bot, log, state, params: runParams, lookup: getScript }),
  });
}

/**
 * Start a tick script to run inside the bot's turn. The execution's `turn()` runs one tick now,
 * from the routine's Brain action; it does nothing while the run is paused or a tick that
 * returned a promise has not settled. The run ends when a tick returns "stop" or throws.
 */
function startTurnScript({ username, script, params = {}, createSdk, origin = null }) {
  const resolved = resolveParams(script, params);
  let state = null;
  const execution = Runner.start({
    username, kind: "script", name: script.id, params: resolved, origin, timeoutMs: Infinity,
    createSdk: (options) => createSdk({ ...options, immediate: true, allowServer: true }),
    run: (sdk, bot, log, runParams, carried, run) => new Promise((resolve, reject) => {
      const ctx = { sdk, bot, log, state: carried, params: runParams, script: script.id, turn: 0,
        runScript: (id, childParams = {}) => {
          const child = getScript(id);
          if (!child) throw new Error(`No script '${id}'`);
          return runScript(child, { sdk, bot, log, state: carried, params: childParams, lookup: getScript, depth: 1 });
        } };
      state = { ctx, resolve, reject, pending: null, started: false };
      run.signal.addEventListener("abort", () => reject(run.signal.reason), { once: true });
    }).finally(() => script.onStop?.(state?.ctx)),
  });
  execution.turn = (nowMs = Date.now()) => {
    if (!state || execution.status !== "running" || execution.gate || state.pending) return;
    const { ctx } = state;
    ctx.nowMs = nowMs;
    const settle = (result) => {
      if (result === "stop") state.resolve(ctx.result);
    };
    try {
      if (!state.started) {
        state.started = true;
        const started = script.onStart?.(ctx);
        if (started && typeof started.then === "function") {
          state.pending = started.then(() => { state.pending = null; }, state.reject);
          return;
        }
      }
      ctx.turn += 1;
      const result = script.tick(ctx);
      if (result && typeof result.then === "function") {
        state.pending = result.then((value) => { state.pending = null; settle(value); }, state.reject);
      } else {
        settle(result);
      }
    } catch (error) {
      state.reject(error);
    }
  };
  return execution;
}

// What a deployed script bot shows as progress: moving, items, experience or hitpoints changing.
function progressSignature(player) {
  const at = player.getLocation?.();
  const items = player.getInventory?.()?.getItems?.() ?? [];
  const xp = player.getSkillManager?.()?.getTotalExp?.() ?? 0;
  return `${at?.getX?.()},${at?.getY?.()},${at?.getZ?.()}|${items.map((item) => (item ? `${item.getId()}x${item.getAmount()}` : "")).join(",")}|${xp}|${player.getHitpoints?.()}`;
}

/**
 * The Brain action running `script` for one deployed bot. Its parameters are the bot's own (set at
 * deploy, changed with set_bot_params) unless the action fixes them (`params`, a JSON routine's
 * botScript action, such as pvp_engage).
 */
function scriptAction(script, createSdk, { params: fixedParams = null } = {}) {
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
      if (execution?.status === "running") {
        execution.turn?.(ctx.nowMs);
        return "running";
      }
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
        const start = script.style === "tick" ? startTurnScript : startScript;
        run.execution = start({ username: player.getUsername(), script, params: fixedParams ?? player.getAttribute?.(PARAMS_ATTRIBUTE) ?? {}, createSdk, timeoutMs: Infinity });
        setStatus(player, run);
        run.execution.turn?.(ctx.nowMs);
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
      if (moved || !script.progress) return moved;
      const { BotServer, coreApi } = require("./Server.PlayerSdk");
      return script.progress(new BotServer(coreApi(), ctx.player.getUsername(), ctx.player)) === true;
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
    // A PvP script: its bots spawn as PvP bots (a profile, loadout and hotspot drawn, the kit worn).
    ...(script.pvpEngine === true ? { usesPvpEngine: true } : {}),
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

module.exports = { startScript, startTurnScript, scriptAction, scriptRoutine, progressSignature, PARAMS_ATTRIBUTE, STATUS_ATTRIBUTE, ROUTINE_PREFIX };
