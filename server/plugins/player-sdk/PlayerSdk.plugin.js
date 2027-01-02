"use strict";

const { PlayerSDK } = require("./runtime/Sdk.PlayerSdk");
const { PlayerActions } = require("./runtime/PlayerActions.PlayerSdk");
const ClientView = require("./client/mirror/ClientView.PlayerSdk");
const Plans = require("./plan/Plans.PlayerSdk");
const Runner = require("./runtime/Runner.PlayerSdk");
const Scripts = require("./runtime/Script.PlayerSdk");
const { startScript, scriptAction } = require("./runtime/ScriptRuntime.PlayerSdk");
const ServerFacts = require("./runtime/Queries.PlayerSdk");
const { bindCoreApi } = require("./core/Core.PlayerSdk");

// The player SDK (docs/player-sdk.md): `sdk` (PlayerSDK) reads what one player's client shows and
// sends the clicks a client sends; `actions` (PlayerActions) builds whole actions from them. The agent
// MCP, bot scripts and AI bots all drive players through it. Other plugins ask for a pair with
// the `sdk:create` custom event: `{ username, execution? }` in, `{ sdk, actions }` filled in. Runs go
// through `sdk:run` (Runner.start's options in, `execution` filled in), `sdk:status` and `sdk:stop`.
// Bot scripts (Script.PlayerSdk) are collected from `sdk:collect-scripts`, listed by
// `sdk:scripts`, started by `sdk:run-script` and offered to the bots runtime as routines.

let pluginApi = null;

function bindApi(api) {
  pluginApi = api;
  const Llm = require("./plan/Llm.PlayerSdk");
  // The model the environment names (TSPS_LLM_PROVIDER, TSPS_LLM_BASE_URL, TSPS_LLM_MODEL; the key from the environment only).
  const provider = Llm.providerFromEnv();
  if (provider) Llm.useProvider(provider);
  bindCoreApi(api.core);
  ClientView.setCore(api.core);
  ServerFacts.bindCore(api.core, { onCustomEvent: api.onCustomEvent });
}

/** An `{ sdk }` driving `username`; `execution` lets a runner stop or hold its waits. */
function createSdk({ username, execution = null, allowAnyPlayer = false }) {
  if (!pluginApi) throw new Error("PlayerSdk is not registered yet");
  const sdk = new PlayerSDK({
    core: pluginApi.core, username, execution, allowAnyPlayer,
    emit: (name, payload) => pluginApi.emitCustomEvent(name, payload),
  });
  return { sdk };
}

function answerCreate(event) {
  // A client SDK: an event cannot ask for sdk.admin (allowAnyPlayer is the script runtime's alone).
  Object.assign(event, createSdk({ username: event.username, execution: event.execution ?? null }));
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
    // The agent MCP's own code (execute_code, interject) gets sdk.admin on any player: the MCP
    // can change any account anyway. A sandboxed run never sees it (Sandbox.PlayerSdk's API).
    const mcp = event.origin === "mcp" && event.sandbox !== true;
    event.execution = Runner.start({ ...event, createSdk: mcp ? (options) => createSdk({ ...options, allowAnyPlayer: "any" }) : createSdk });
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
  event.scripts = [...scripts().values()]
    .map(({ id, name, description, style, params, members, draft, activity }) => ({
      id, name, description, style, params, members: members === true, draft: draft === true,
      // The world's Bots:allowedActivities is checked against this (activityOf in the plan); without it every script is "developer".
      ...(typeof activity === "string" ? { activity } : {}),
    }));
}

/** `{ id, name?, description?, params?, code }`: a draft `run` script (async function body, like execute_code's). */
function answerDefineDraft(event) {
  try {
    const { id, name, description, params, code } = event;
    if (typeof code !== "string" || !code.trim()) throw new Error("Give the script's code");
    const body = Runner.compile(code);
    const script = Scripts.defineDraft({
      id, name: name ?? id, description: description ?? "A draft script (in memory)", params: params ?? {},
      run: (ctx) => body(ctx.sdk, ctx.log, ctx.params, ctx.state),
    }, scripts);
    event.script = { id: script.id, name: script.name };
  } catch (error) {
    event.error = error.message;
  }
}

function answerRemoveDraft(event) {
  try {
    scripts();
    Scripts.removeDraft(event.id);
  } catch (error) {
    event.error = error.message;
  }
}

/** `{ remove: [ids], scripts: [definitions] }`: the script files read again (plugins/bots); `error` and no change when one is not valid. */
function answerReplaceScripts(event) {
  try {
    Scripts.replaceScripts(event.remove ?? [], event.scripts ?? [], scripts);
  } catch (error) {
    event.error = error.message;
  }
}

function answerRunScript(event) {
  const script = scripts().get(event.id);
  if (!script) {
    event.error = `No bot script '${event.id}'; scripts: ${[...scripts().keys()].join(", ")}`;
    return;
  }
  try {
    event.execution = startScript({ username: event.username, script, params: event.params ?? {}, createSdk, origin: event.origin ?? null,
      ...(Number.isFinite(event.timeoutMs) && event.timeoutMs > 0 ? { timeoutMs: event.timeoutMs } : {}) });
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

function forgetPlayer({ player }) {
  Runner.forget(player.getUsername());
}

module.exports = {
  name: "PlayerSdk",
  description: "The player SDK: client-view state reads, client-message clicks and whole actions for one player, used by the agent MCP, bot scripts and AI bots.",
  createSdk,
  register(api) {
    bindApi(api);
    // Every player's client view is recorded from login, so a read never misses what was sent before the SDK first looked.
    api.onCustomEvent("plugins:loaded", Plans.pluginsLoaded);
    api.onCustomEvent("sdk:create", answerCreate);
    api.onCustomEvent("sdk:run", answerRun);
    api.onCustomEvent("sdk:status", answerStatus);
    api.onCustomEvent("sdk:stop", answerStop);
    api.onCustomEvent("sdk:scripts", answerScripts);
    api.onCustomEvent("sdk:run-script", answerRunScript);
    api.onCustomEvent("sdk:define-draft", answerDefineDraft);
    api.onCustomEvent("sdk:remove-draft", answerRemoveDraft);
    api.onCustomEvent("sdk:replace-scripts", answerReplaceScripts);
    api.onCustomEvent("sdk:script-action", answerScriptAction);
    api.onPlayerLogout(forgetPlayer);
  },
};
