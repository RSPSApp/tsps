"use strict";

const { BotSDK } = require("./BotSdk.PlayerSdk");
const { BotActions } = require("./BotActions.PlayerSdk");
const ClientView = require("./ClientView.PlayerSdk");
const Runner = require("./Runner.PlayerSdk");
const Scripts = require("./Script.PlayerSdk");
const { startScript, scriptRoutine, scriptAction } = require("./ScriptRuntime.PlayerSdk");
const ServerFacts = require("./Server.PlayerSdk");
const { bindCoreApi } = require("./Core.PlayerSdk");
const { startObjectIndex } = require("./ObjectIndex.PlayerSdk");

// The player SDK (docs/player-sdk.md): `sdk` (BotSDK) reads what one player's client shows and
// sends the clicks a client sends; `bot` (BotActions) builds whole actions from them. The agent
// MCP, bot scripts and AI bots all drive players through it. Other plugins ask for a pair with
// the `sdk:create` custom event: `{ username, execution? }` in, `{ sdk, bot }` filled in. Runs go
// through `sdk:run` (Runner.start's options in, `execution` filled in), `sdk:status` and `sdk:stop`.
// Bot scripts (Script.PlayerSdk) are collected from `bots:collect-scripts`, listed by
// `sdk:scripts`, started by `sdk:run-script` and offered to the bots runtime as routines.

let pluginApi = null;

function bindApi(api) {
  pluginApi = api;
  bindCoreApi(api.core);
  ClientView.setCore(api.core);
  ServerFacts.bindCore(api.core, {
    areaManager: () => api.getAreaManager(), serverPerf: () => api.getServerPerf(), onCustomEvent: api.onCustomEvent,
  });
}

/** An `{ sdk, bot }` pair driving `username`; `execution` lets a runner stop or hold its waits. */
function createSdk({ username, execution = null, immediate = false, allowServer = false }) {
  if (!pluginApi) throw new Error("PlayerSdk is not registered yet");
  const sdk = new BotSDK({
    core: pluginApi.core, username, execution, immediate, allowServer,
    emit: (name, payload) => pluginApi.emitCustomEvent(name, payload),
  });
  return { sdk, bot: new BotActions(sdk) };
}

function answerCreate(event) {
  // A client SDK: an event cannot ask for sdk.server (allowServer is the script runtime's alone).
  Object.assign(event, createSdk({ username: event.username, execution: event.execution ?? null, immediate: !!event.immediate }));
}

// Every run started from outside a bot's own routine is announced, so the bots runtime can hold
// that bot's routine while it runs (BotControl) and resume it after.
function announce(event) {
  if (event.execution && !event.execution.announced) {
    event.execution.announced = true;
    pluginApi.emitCustomEvent("sdk:run-started", { username: event.username, execution: event.execution, interject: event.interject === true, then: event.then ?? "routine" });
  }
}

function answerRun(event) {
  try {
    event.execution = Runner.start({ ...event, createSdk });
  } catch (error) {
    // Code that doesn't compile, say: the caller reports it (a hook's throw only reaches the log).
    event.error = error?.message ?? String(error);
    return;
  }
  announce(event);
}

function answerStatus(event) {
  event.status = Runner.status(event.username);
}

function answerStop(event) {
  Runner.stopAll(event.username, event.kind ?? "cancelled", event.message ?? "Stopped");
}

function scripts() {
  return Scripts.collectScripts((name, payload) => pluginApi.emitCustomEvent(name, payload), (line) => pluginApi.log?.("player_sdk_script_skipped", { line }) ?? console.warn(line));
}

function answerScripts(event) {
  event.scripts = [...scripts().values()].map(({ id, name, description, style, params, members }) => ({ id, name, description, style, params, members: members === true }));
}

function answerRunScript(event) {
  const script = scripts().get(event.id);
  if (!script) {
    event.error = `No bot script '${event.id}'; scripts: ${[...scripts().keys()].join(", ")}`;
    return;
  }
  try {
    event.execution = startScript({ username: event.username, script, params: event.params ?? {}, createSdk, origin: event.origin ?? null });
    announce(event);
  } catch (error) {
    event.error = error.message;
  }
}

/** `{ id, params? }` in, `action` (a Brain action running that script) out: a JSON routine's botScript step. */
function answerScriptAction(event) {
  const script = scripts().get(event.id);
  if (!script) {
    event.error = `No bot script '${event.id}'`;
    return;
  }
  if (event.params) Scripts.resolveParams(script, event.params);
  event.action = scriptAction(script, createSdk, { params: event.params ?? null });
}

function offerScriptRoutines(registry) {
  for (const script of scripts().values()) registry.registerRoutine(scriptRoutine(script, createSdk));
}

function forgetPlayer({ player }) {
  Runner.forget(player.getUsername());
}

module.exports = {
  name: "PlayerSdk",
  description: "The player SDK: client-view state reads, client-message clicks and whole actions for one player, used by the agent MCP, bot scripts and AI bots.",
  createSdk,
  register(api) {
    bindApi(api);
    // The bots' world map of trees, rocks, booths and the ditch (sdk.server's object search).
    startObjectIndex(api);
    api.onCustomEvent("sdk:create", answerCreate);
    api.onCustomEvent("sdk:run", answerRun);
    api.onCustomEvent("sdk:status", answerStatus);
    api.onCustomEvent("sdk:stop", answerStop);
    api.onCustomEvent("sdk:scripts", answerScripts);
    api.onCustomEvent("sdk:run-script", answerRunScript);
    api.onCustomEvent("sdk:script-action", answerScriptAction);
    api.onCustomEvent("bots:collect-definitions", offerScriptRoutines);
    api.onPlayerLogout(forgetPlayer);
  },
};
