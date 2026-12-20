"use strict";

const Runner = require("../runtime/Runner.PlayerSdk");
const { runScript, getScript, resolveParams, scriptView } = require("../runtime/Script.PlayerSdk");

// Runs bot scripts for deployed bots. Every script is offered to the bots runtime as a routine
// (`script_<id>`) whose one Brain action keeps the script running through the Runner: a script
// that fails starts again after a back-off, and its status is kept on the bot for ::bots, list_bots and the MCP. The action
// also offers `madeProgress` (a stall check, with the script's `progress`), which no host calls yet (handoff, Open).
//
// A tick script deployed as a routine runs inside the bot's turn: the routine's Brain action calls
// `tick(ctx)` itself, once per update, in the tick slot the bot's brain has. Its clicks queue and are
// acted on at the bot's turn later in the same tick, as a client's are, and it sees their result in
// the next update, as a client does (tests/player-sdk-click-timing.test.cjs). Its run is still a Runner
// execution, so takeovers, new parameters, ::bots and the MCP see it like any other.

const PARAMS_ATTRIBUTE = "bots:params";
const STATUS_ATTRIBUTE = "bots:status";
const BACKOFF_MS = [5_000, 15_000, 30_000, 60_000];
const MAX_FAILURES = 6;
const ROUTINE_PREFIX = "script_";

/** Start `script` for a player through the Runner (the MCP's bot_plan op run and the routine both use it). */
function startScript({ username, script, params = {}, createSdk, kind = "script", origin = null, timeoutMs }) {
  const resolved = resolveParams(script, params);
  return Runner.start({
    // The MCP's bot_plan op run may use sdk.admin on any player, as its execute_code does.
    username, createSdk: (options) => createSdk({ ...options, allowAnyPlayer: origin === "mcp" ? "any" : true }), kind, name: script.id, params: resolved, origin, timeoutMs,
    run: (sdk, log, runParams, state, execution) => runScript(script, { sdk, log, state, params: runParams, lookup: getScript, username, execution }),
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
    createSdk: (options) => createSdk({ ...options, allowAnyPlayer: true }),
    run: (raw, log, runParams, carried, run) => new Promise((resolve, reject) => {
      // The same view every other script gets: the four groups (no server player, core or flat methods), and sdk.llm for a saved script.
      const sdk = scriptView(raw, { llm: script.draft ? undefined : require("../llm/ScriptLlm.PlayerSdk").llmFor(username, raw, { log }) });
      const ctx = { sdk, log, state: carried, params: runParams, script: script.id, turn: 0,
        runScript: (id, childParams = {}) => {
          const child = getScript(id);
          if (!child) throw new Error(`No script '${id}'`);
          return runScript(child, { sdk, log, state: carried, params: childParams, lookup: getScript, depth: 1 });
        } };
      state = { ctx, resolve, reject, pending: null, started: false };
      // The plan updates this run's parameters through the execution (applyLiveParams), as for any other script.
      run.live = { script, ctx };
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

// What a deployed bot script shows as progress: moving, items, experience or hitpoints changing.
function progressSignature(player) {
  const at = player.getLocation?.();
  const items = player.getInventory?.()?.getItems?.() ?? [];
  const xp = player.getSkillManager?.()?.getTotalExp?.() ?? 0;
  return `${at?.getX?.()},${at?.getY?.()},${at?.getZ?.()}|${items.map((item) => (item ? `${item.getId()}x${item.getAmount()}` : "")).join(",")}|${xp}|${player.getHitpoints?.()}`;
}

/**
 * The Brain action running `script` for one deployed bot. Its parameters are the bot's own (set at
 * deploy, changed with bot_plan params) unless the action fixes them (`params`, a JSON routine's
 * botScript action, such as pvp_engage). `params` may be a function of the player, read at each start (the bots host's
 * parameters with the world's defaults filled in).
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
        run.execution = start({ username: player.getUsername(), script, params: (typeof fixedParams === "function" ? fixedParams(player) : fixedParams) ?? player.getAttribute?.(PARAMS_ATTRIBUTE) ?? {}, createSdk, timeoutMs: Infinity });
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
      const { ClientQueries, coreApi } = require("../runtime/Queries.PlayerSdk");
      return script.progress(new ClientQueries(coreApi(), ctx.player.getUsername(), ctx.player)) === true;
    },
    stop(ctx) {
      const run = runs.get(ctx.player);
      if (run?.execution?.status === "running") run.execution.stop("cancelled", "The bot's routine ended");
      runs.delete(ctx.player);
    },
  };
}

module.exports = { startScript, startTurnScript, scriptAction, progressSignature, PARAMS_ATTRIBUTE, STATUS_ATTRIBUTE, ROUTINE_PREFIX };
