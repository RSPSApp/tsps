"use strict";

const { BotSDK } = require("./BotSdk.PlayerSdk");
const { BotActions } = require("./BotActions.PlayerSdk");
const ClientView = require("./ClientView.PlayerSdk");
const Runner = require("./Runner.PlayerSdk");

// The player SDK (docs/player-sdk.md): `sdk` (BotSDK) reads what one player's client shows and
// sends the clicks a client sends; `bot` (BotActions) builds whole actions from them. The agent
// MCP, bot scripts and AI bots all drive players through it. Other plugins ask for a pair with
// the `sdk:create` custom event: `{ username, execution? }` in, `{ sdk, bot }` filled in. Runs go
// through `sdk:run` (Runner.start's options in, `execution` filled in), `sdk:status` and `sdk:stop`.

let pluginApi = null;

function bindApi(api) {
  pluginApi = api;
  ClientView.setCore(api.core);
}

/** An `{ sdk, bot }` pair driving `username`; `execution` lets a runner stop or hold its waits. */
function createSdk({ username, execution = null }) {
  if (!pluginApi) throw new Error("PlayerSdk is not registered yet");
  const sdk = new BotSDK({
    core: pluginApi.core, username, execution,
    emit: (name, payload) => pluginApi.emitCustomEvent(name, payload),
  });
  return { sdk, bot: new BotActions(sdk) };
}

function answerCreate(event) {
  Object.assign(event, createSdk(event));
}

function answerRun(event) {
  event.execution = Runner.start({ ...event, createSdk });
}

function answerStatus(event) {
  event.status = Runner.status(event.username);
}

function answerStop(event) {
  Runner.stopAll(event.username, event.kind ?? "cancelled", event.message ?? "Stopped");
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
    api.onCustomEvent("sdk:create", answerCreate);
    api.onCustomEvent("sdk:run", answerRun);
    api.onCustomEvent("sdk:status", answerStatus);
    api.onCustomEvent("sdk:stop", answerStop);
    api.onPlayerLogout(forgetPlayer);
  },
};
