"use strict";

// 2026 Halloween event, All Trick, No Treats (Wiki, 2026 Halloween event). Runs only while EventScheduler announces the
// "halloween-2026" window. Sources and what is missing: server/docs/halloween-2026-source.md.
const Progress = require("./seasonal/Progress.AllTrickNoTreats");
const Scene = require("./seasonal/Scene.AllTrickNoTreats");
const Actors = require("./seasonal/Actors.AllTrickNoTreats");
const Dialogue = require("./seasonal/Dialogue.AllTrickNoTreats");
const Objects = require("./seasonal/Objects.AllTrickNoTreats");
const Cutscene = require("./seasonal/Cutscene.AllTrickNoTreats");
const Rewards = require("./seasonal/Rewards.AllTrickNoTreats");
const EventEnding = require("./seasonal/EventEnding");
const Sync = require("./seasonal/Sync.AllTrickNoTreats");
const { registerArchiveExamines } = require("./seasonal/ArchiveExamines");
const { examines } = require("./seasonal/data/halloween-2026-scene.json");

function open(api) {
  const scene = Scene.open(api), result = scene.handled ? Actors.open(api) : scene;
  if (result.handled) return Sync.all(api);
  api.log("Halloween 2026 event: " + result.error);
  close(api);
}
function close(api) {
  Cutscene.cancelAll();
  Dialogue.cancelAll(api);
  Actors.close(api);
  const result = Scene.close(api);
  if (!result.handled) api.log("Halloween 2026 event: " + result.error);
}
function calendar(api, event) {
  if (event.key !== Progress.BUNDLE) return;
  if (event.active) return open(api);
  close(api);
  // A restart (shutdown: true) is not the event's end: players keep their foods.
  if (!event.shutdown) for (const player of api.core.World.getPlayers()) if (player?.isRegistered()) Objects.sweep(api, { player });
}
function leave(api, event) {
  Dialogue.clear(event);
  Actors.clear(api, event);
  Cutscene.stop(event, true);
}

module.exports = {
  name: "AllTrickNoTreats",
  description: "The 2026 Halloween event, All Trick, No Treats: ridding Rimmington of trick-or-treaters for Angel and Henja, running only in its calendar window.",
  register(api) {
    api.persistAttribute(Progress.PROGRESS_ATTRIBUTE, Progress.initial());
    Cutscene.init(api);
    registerArchiveExamines(api, Progress.BUNDLE, examines);
    api.onCustomEvent("events:active", calendar.bind(null, api));
    api.onServerShutdown(close.bind(null, api));
    api.onPlayerLogin(Rewards.importClaim.bind(null, api));
    api.onPlayerLogin(Objects.sweep.bind(null, api));
    api.onPlayerLogin(Sync.refresh.bind(null, api));
    api.onCustomEvent(Progress.CHANGED, Sync.refresh.bind(null, api));
    api.onBeforeNpcInteraction(Dialogue.interact.bind(null, api));
    api.onItemOnNpc(Dialogue.itemOnNpc.bind(null, api));
    api.onBeforeObjectInteraction(Objects.interact.bind(null, api));
    api.onItemOnObject(Objects.melt.bind(null, api), { noted: false });
    api.onItemOnItem(Objects.coat.bind(null, api), { noted: false });
    api.onNpcDialogueCondition(Dialogue.condition.bind(null, api));
    api.onCustomEvent("npc-dialogue:choice", Dialogue.choice.bind(null, api));
    api.onCustomEvent("npc-dialogue:line", Dialogue.line.bind(null, api));
    api.onCustomEvent("npc-dialogue:action", Dialogue.action.bind(null, api));
    api.onInterfaceActionClick(EventEnding.close.bind(null, api));
    api.onPlayerLogout(leave.bind(null, api));
    api.onPlayerDisconnect(leave.bind(null, api));
  },
};
