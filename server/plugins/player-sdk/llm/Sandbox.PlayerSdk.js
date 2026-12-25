"use strict";

const { PlayerSDK, PlayerActions, describe } = (() => {
  const sdk = require("../runtime/Sdk.PlayerSdk");
  return { PlayerSDK: sdk.PlayerSDK, PlayerActions: require("../runtime/PlayerActions.PlayerSdk").PlayerActions, describe: sdk.describe };
})();
const Groups = require("../runtime/Groups.PlayerSdk");

// Runs code that nobody trusted wrote: what an in-game LLM mind writes, which players can steer by
// talking to it. The code gets its own V8 isolate (isolated-vm) with a memory cap and sees only
// `sdk` (its four groups: read, write, queries, actions), `log`, `params` and `state`, the same player-scoped API a script uses. Each call
// crosses one bridge as copied JSON; nothing of the server (require, process, files, sockets, the
// Player object, other players' sessions) is reachable from inside. A predicate passed to a call
// (waitForCondition(s => ...)) is called back inside the isolate.
//
// Code from the agent MCP or a plugin is trusted and runs in-process (Runner.compile); which
// runner a run uses depends on who wrote the code, not on what kind of bot it drives.

const MEMORY_LIMIT_MB = 64;
const SYNC_TIMEOUT_MS = 250;
const CALLBACK_TIMEOUT_MS = 50;
const RESULT_DEPTH = 6;
// Calls a sandbox may not make: the raw Player, the run's own plumbing, and leaving the game.
const BLOCKED = new Set(["constructor", "player", "checkpoint", "logout"]);

let ivm = null;
function loadIsolatedVm() {
  if (ivm) return ivm;
  try {
    ivm = require("isolated-vm");
  } catch {
    throw new Error("Sandboxed code needs the isolated-vm package: run `yarn add isolated-vm` in server/ and restart");
  }
  return ivm;
}

function isAvailable() {
  try {
    loadIsolatedVm();
    return true;
  } catch {
    return false;
  }
}

/** The method names of each group (`{ read: [...], write: [...], queries: [...], actions: [...] }`), minus what a sandbox may not call. */
const API = Object.freeze(Object.fromEntries(Object.entries(Groups.layout(PlayerSDK, PlayerActions)).map(
  ([group, methods]) => [group, [...methods.keys()].filter((name) => !BLOCKED.has(name) && !name.startsWith("_"))],
)));

// Inside the isolate: proxies that turn sdk.<group>.x(...) into bridge calls. Regexes and
// functions cannot be copied, so they travel as markers the host turns back into the real thing.
const PRELUDE = `
const __callbacks = new Map();
let __nextCallback = 1;
function __pack(value) {
  if (value instanceof RegExp) return { __regex: value.source, flags: value.flags };
  if (typeof value === "function") { const id = __nextCallback++; __callbacks.set(id, value); return { __callback: id }; }
  if (Array.isArray(value)) return value.map(__pack);
  if (value && typeof value === "object") { const out = {}; for (const key of Object.keys(value)) out[key] = __pack(value[key]); return out; }
  return value;
}
globalThis.__invokeCallback = (id, args) => { const fn = __callbacks.get(id); return fn ? fn(...args) : undefined; };
function __proxy(target, names) {
  const api = {};
  for (const name of names) {
    api[name] = async (...args) => {
      const reply = await __bridge.apply(undefined, [target, name, JSON.stringify(__pack(args))], { arguments: { copy: true }, result: { promise: true, copy: true } });
      const { ok, value, error } = JSON.parse(reply);
      if (!ok) throw new Error(error);
      return value;
    };
  }
  return Object.freeze(api);
}
globalThis.sdk = Object.freeze({ client: Object.freeze(Object.fromEntries(Object.keys(__names).map((group) => [group, __proxy(group, __names[group])]))) });
globalThis.log = (...values) => __log.applyIgnored(undefined, [JSON.stringify(values)], { arguments: { copy: true } });
`;

/**
 * A Runner `run` function executing `code` (an async function body) in a fresh isolate.
 * `state` is copied in and its new contents copied back when the run ends.
 */
function sandboxed(code, { memoryLimitMb = MEMORY_LIMIT_MB, blocked = [] } = {}) {
  const { Isolate, Reference, ExternalCopy } = loadIsolatedVm();
  const shut = new Set(blocked);
  const api = Object.fromEntries(Object.entries(API).map(([group, names]) => [group, names.filter((name) => !shut.has(name))]));
  return async function runSandboxed(sdk, log, params, state, execution) {
    const isolate = new Isolate({ memoryLimit: memoryLimitMb });
    const stop = () => { if (!isolate.isDisposed) isolate.dispose(); };
    execution?.signal?.addEventListener?.("abort", stop, { once: true });
    try {
      const context = await isolate.createContext();
      const jail = context.global;
      await jail.set("globalThis", jail.derefInto());
      let invokeCallback = null;
      const revive = (value) => {
        if (Array.isArray(value)) return value.map(revive);
        if (value && typeof value === "object") {
          if (typeof value.__regex === "string") return new RegExp(value.__regex, value.flags ?? "");
          if (Number.isInteger(value.__callback)) {
            const id = value.__callback;
            return (...args) => invokeCallback.applySync(undefined, [id, new ExternalCopy(describe(args, 0, RESULT_DEPTH)).copyInto()], { result: { copy: true }, timeout: CALLBACK_TIMEOUT_MS });
          }
          const out = {};
          for (const key of Object.keys(value)) out[key] = revive(value[key]);
          return out;
        }
        return value;
      };
      const targets = Object.fromEntries(Groups.GROUP_NAMES.map((group) => [group, sdk.client[group]]));
      await jail.set("__bridge", new Reference(async (target, name, argsJson) => {
        try {
          if (!api[target]?.includes(name)) throw new Error(`${target}.${name} is not available here`);
          const value = await targets[target][name](...revive(JSON.parse(argsJson)));
          return JSON.stringify({ ok: true, value: describe(value, 0, RESULT_DEPTH) ?? null });
        } catch (error) {
          return JSON.stringify({ ok: false, error: String(error?.message ?? error) });
        }
      }));
      await jail.set("__log", new Reference((json) => log(...JSON.parse(json))));
      await jail.set("__names", new ExternalCopy(api).copyInto());
      await context.eval(PRELUDE, { timeout: SYNC_TIMEOUT_MS });
      invokeCallback = await jail.get("__invokeCallback", { reference: true });
      await jail.set("params", new ExternalCopy(describe(params, 0, RESULT_DEPTH) ?? {}).copyInto());
      await jail.set("state", new ExternalCopy(describe(state, 0, RESULT_DEPTH) ?? {}).copyInto());
      const source = `(async () => {\n${code}\n})().then((value) => JSON.stringify({ value, state: globalThis.state }))`;
      const script = await isolate.compileScript(source, { filename: "mind-code.js" });
      const reply = await script.run(context, { timeout: SYNC_TIMEOUT_MS, promise: true, copy: true });
      const { value, state: after } = JSON.parse(reply ?? "{}");
      if (state && after && typeof after === "object") {
        for (const key of Object.keys(state)) delete state[key];
        Object.assign(state, after);
      }
      return value;
    } catch (error) {
      if (execution?.signal?.aborted) throw execution.signal.reason;
      if (/memory limit/i.test(String(error?.message))) throw new Error("The code used too much memory");
      throw error;
    } finally {
      execution?.signal?.removeEventListener?.("abort", stop);
      stop();
    }
  };
}

module.exports = { sandboxed, isAvailable, API, BLOCKED, MEMORY_LIMIT_MB };
