"use strict";

const vm = require("vm");
const { ExecutionStopped, describe } = require("./Sdk.PlayerSdk");

// Runs code against one player's SDK. Each player has at most one main execution: starting
// another stops the running one ("superseded"). An interjection runs beside the main one with
// its own sdk/actions pair, and holds the main one only when asked (`pause: true`): its waits stop
// at their next checkpoint until the interjection ends. Code is an async function body that
// sees `sdk`, `actions`, `log`, `params` and `state` (a per-player object that outlives runs).

const MAX_LOGS = 200;
const DEFAULT_TIMEOUT_MS = 10 * 60_000;
const COMPILE_TIMEOUT_MS = 1_000;
// Results and log values are plain copies this deep (game objects become ids and tiles).
const RESULT_DEPTH = 8;

const mains = new Map();
const interjections = new Map();
const playerState = new Map();
let nextId = 1;

class Execution {
  constructor({ username, kind, name, code, timeoutMs }) {
    this.id = nextId++;
    this.username = username;
    this.kind = kind;
    this.name = name ?? kind;
    this.code = code ?? null;
    this.controller = new AbortController();
    this.signal = this.controller.signal;
    this.gate = null;
    this.releaseGate = null;
    this.logs = [];
    this.status = "running";
    this.result = undefined;
    this.error = null;
    this.startedAt = Date.now();
    this.endedAt = null;
    // A deployed bot's routine runs until it is stopped: no timeout (Infinity).
    this.timeoutMs = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : null;
    this.timer = Number.isFinite(timeoutMs) && timeoutMs > 0
      ? setTimeout(() => this.stop("timeout", `Stopped after ${Math.round(timeoutMs / 1000)} s`), timeoutMs)
      : null;
    this.timer?.unref?.();
  }

  log(...values) {
    const line = values.map((value) => (typeof value === "string" ? value : JSON.stringify(describe(value, 0, RESULT_DEPTH)))).join(" ");
    this.logs.push({ at: Date.now(), line });
    if (this.logs.length > MAX_LOGS) this.logs.shift();
  }

  /** Stop at the next checkpoint (every wait is one): `kind` is superseded, cancelled, timeout. */
  stop(kind = "cancelled", message = "Stopped") {
    if (this.status !== "running") return;
    this.controller.abort(new ExecutionStopped(kind, message));
    this.resume();
  }

  pause() {
    if (this.gate) return;
    this.gate = new Promise((resolve) => { this.releaseGate = resolve; });
  }

  resume() {
    const release = this.releaseGate;
    this.gate = null;
    this.releaseGate = null;
    release?.();
  }

  summary() {
    return {
      id: this.id, kind: this.kind, name: this.name, status: this.status, paused: !!this.gate,
      sandboxed: !!this.sandboxed, origin: this.origin ?? null,
      startedAt: this.startedAt, endedAt: this.endedAt, result: describe(this.result, 0, RESULT_DEPTH), error: this.error,
      logs: this.logs.slice(-50).map((entry) => entry.line),
    };
  }
}

/** Compile an async function body; trusted code runs in a fresh vm context (no require). */
function compile(code) {
  const context = vm.createContext({ console: undefined });
  const source = `(async function run(sdk, log, params, state) {\n${code}\n})`;
  return new vm.Script(source, { filename: "execute_code.js" }).runInContext(context, { timeout: COMPILE_TIMEOUT_MS });
}

/**
 * Start a run for `username`. `run` is either code (a string) or a function
 * `(sdk, log, params, state) => Promise`. `createSdk({ username, execution })` makes the sdk.
 * Returns the Execution; await `execution.done` for its end.
 */
function start({ username, createSdk, code, run, params = {}, name, kind = "code", interject = false, pause = false, timeoutMs = DEFAULT_TIMEOUT_MS, sandbox = false, sandboxBlocked = [], origin = null }) {
  const key = String(username).toLowerCase();
  // Untrusted code (an in-game LLM's) runs in an isolate; trusted code in a vm context.
  const fn = run ?? (sandbox ? require("../llm/Sandbox.PlayerSdk").sandboxed(code, { blocked: sandboxBlocked }) : compile(code));
  const execution = new Execution({ username, kind, name, code: typeof code === "string" ? code : null, timeoutMs });
  execution.sandboxed = !run && sandbox;
  execution.origin = origin;
  const main = mains.get(key);
  if (interject) {
    if (!interjections.has(key)) interjections.set(key, new Set());
    interjections.get(key).add(execution);
    if (pause && main?.status === "running") main.pause();
  } else {
    main?.stop("superseded", `Replaced by ${execution.name}`);
    mains.set(key, execution);
  }
  if (!playerState.has(key)) playerState.set(key, {});
  const { sdk } = createSdk({ username, execution });
  execution.done = (async () => {
    try {
      execution.result = await fn(sdk, (...values) => execution.log(...values), params, playerState.get(key), execution);
      execution.status = execution.signal.aborted ? execution.signal.reason?.kind ?? "cancelled" : "finished";
    } catch (error) {
      if (error instanceof ExecutionStopped || execution.signal.aborted) {
        execution.status = (error instanceof ExecutionStopped ? error.kind : execution.signal.reason?.kind) ?? "cancelled";
        execution.error = error?.message ?? null;
      } else {
        execution.status = "failed";
        execution.error = error?.stack?.split("\n").slice(0, 4).join("\n") ?? String(error);
      }
    } finally {
      clearTimeout(execution.timer);
      execution.endedAt = Date.now();
      if (interject) {
        interjections.get(key)?.delete(execution);
        const stillPausing = [...(interjections.get(key) ?? [])].some((other) => other.pausesMain);
        if (pause && !stillPausing) mains.get(key)?.resume();
      } else if (mains.get(key) === execution) {
        mains.delete(key);
      }
    }
    return execution.summary();
  })();
  execution.pausesMain = interject && pause;
  return execution;
}

/** The running main execution and interjections for a player. */
function status(username) {
  const key = String(username).toLowerCase();
  return {
    main: mains.get(key)?.summary() ?? null,
    interjections: [...(interjections.get(key) ?? [])].map((execution) => execution.summary()),
  };
}

/** The running main execution (live object, for the script runtime and AI bots). */
function current(username) {
  return mains.get(String(username).toLowerCase()) ?? null;
}

/** Stop everything running for a player (logout, ::bots stop). */
function stopAll(username, kind = "cancelled", message = "Stopped") {
  const key = String(username).toLowerCase();
  mains.get(key)?.stop(kind, message);
  for (const execution of interjections.get(key) ?? []) execution.stop(kind, message);
}

/** Forget a player's carried state (on logout). */
function forget(username) {
  stopAll(username, "cancelled", "Logged out");
  playerState.delete(String(username).toLowerCase());
}

module.exports = { start, status, current, stopAll, forget, compile, Execution, DEFAULT_TIMEOUT_MS };
