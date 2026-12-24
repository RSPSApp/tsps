"use strict";

// 2024 Halloween event, Pumpkin by numbers (Wiki, 2024 Halloween event). Runs only while EventScheduler announces the
// "halloween-2024" window, which events.json ships disabled. Sources and what is missing: server/docs/halloween-2024-source.md.
const Progress = require("./seasonal/Progress.PumpkinByNumbers");
const Scene = require("./seasonal/Scene.PumpkinByNumbers");
const Actors = require("./seasonal/Actors.PumpkinByNumbers");
const Dialogue = require("./seasonal/Dialogue.PumpkinByNumbers");
const Objects = require("./seasonal/Objects.PumpkinByNumbers");
const Cutscene = require("./seasonal/Cutscene.PumpkinByNumbers");
const MapWindow = require("./seasonal/MapWindow.PumpkinByNumbers");
const Rewards = require("./seasonal/Rewards.PumpkinByNumbers");
const EventEnding = require("./seasonal/EventEnding");
const Sync = require("./seasonal/Sync.PumpkinByNumbers");

function open(api) {
  const scene = Scene.open(api), result = scene.handled ? Actors.open(api) : scene;
  if (result.handled) return Sync.all(api);
  api.log("Halloween 2024 event: " + result.error);
  close(api);
}
function close(api) {
  Cutscene.cancelAll();
  Dialogue.cancelAll(api);
  Actors.close(api);
  const result = Scene.close(api);
  if (!result.handled) api.log("Halloween 2024 event: " + result.error);
}
function calendar(api, event) {
  if (event.key !== Progress.BUNDLE) return;
  if (event.active) return open(api);
  close(api);
  // A restart (shutdown: true) is not the event's end: players keep their map, seeds and pumpkins.
  if (!event.shutdown) for (const player of api.core.World.getPlayers()) if (player?.isRegistered()) Objects.sweep(api, { player });
}
function leave(event) {
  Dialogue.clear(event);
  Sync.clear(event);
  Cutscene.cancel(event, true);
}

module.exports = {
  name: "PumpkinByNumbers",
  description: "The 2024 Halloween event, Pumpkin by numbers: putting right Marika's pumpkin picture south of Falador, running only in its calendar window.",
  register(api) {
    api.persistAttribute(Progress.PROGRESS_ATTRIBUTE, Progress.initial());
    Cutscene.init(api);
    api.registerCustomInterface(MapWindow.DEFINITION);
    api.onCustomEvent("events:active", calendar.bind(null, api));
    api.onServerShutdown(close.bind(null, api));
    api.onPlayerLogin(Rewards.importClaim.bind(null, api));
    api.onPlayerLogin(Objects.sweep.bind(null, api));
    api.onPlayerLogin(Sync.refresh.bind(null, api));
    api.onCustomEvent(Progress.CHANGED, Sync.refresh.bind(null, api));
    api.onCustomEvent("world:npc-examine", Actors.examine.bind(null, api));
    api.onBeforeNpcInteraction(Dialogue.interact.bind(null, api));
    api.onBeforeObjectInteraction(Objects.interact.bind(null, api));
    api.onItemOnObject(Objects.useItem.bind(null, api), { noted: false });
    api.onItemAction("Picture map", { "Look-at": Objects.look });
    api.onCustomEvent("destroy-item:prompt", Objects.destroying.bind(null, api));
    api.onNpcDialogueCondition(Dialogue.condition.bind(null, api));
    api.onCustomEvent("npc-dialogue:line", Dialogue.line.bind(null, api));
    api.onCustomEvent("npc-dialogue:action", Dialogue.action.bind(null, api));
    api.onInterfaceActionClick(EventEnding.close.bind(null, api));
    api.onInterfaceActionClick(MapWindow.close);
    api.onPlayerLogout(leave);
    api.onPlayerDisconnect(leave);
  },
};
