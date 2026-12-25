"use strict";

// 2026 Christmas event, A Change of Claus (Wiki, 2026 Christmas event). Runs only while EventScheduler announces the
// "christmas-2026" window. Sources and what is missing: server/docs/christmas-2026-source.md.
const Progress = require("./seasonal/Progress.ChangeOfClaus");
const Scene = require("./seasonal/Scene.ChangeOfClaus");
const Actors = require("./seasonal/Actors.ChangeOfClaus");
const Supplies = require("./seasonal/Supplies.ChangeOfClaus");
const Dialogue = require("./seasonal/Dialogue.ChangeOfClaus");
const Items = require("./seasonal/Items.ChangeOfClaus");
const Objects = require("./seasonal/Objects.ChangeOfClaus");
const Pause = require("./seasonal/Pause.ChangeOfClaus");
const Cutscene = require("./seasonal/Cutscene.ChangeOfClaus");
const Rewards = require("./seasonal/Rewards.ChangeOfClaus");
const EventEnding = require("./seasonal/EventEnding");
const Sync = require("./seasonal/Sync.ChangeOfClaus");
const { registerArchiveExamines } = require("./seasonal/ArchiveExamines");
const { examines } = require("./seasonal/data/christmas-2026-scene.json");

function open(api) {
  const scene = Scene.open(api), result = scene.handled ? Actors.open(api) : scene;
  if (result.handled) {
    Supplies.open(api);
    Sync.all(api);
    return;
  }
  api.log("Christmas 2026 event: " + result.error);
  close(api);
}
function close(api) {
  Pause.cancelAll();
  Cutscene.cancelAll();
  Dialogue.cancelAll(api);
  Objects.cancelAll(api);
  Supplies.close(api);
  Actors.close(api);
  const result = Scene.close(api);
  if (!result.handled) api.log("Christmas 2026 event: " + result.error);
}
function calendar(api, event) {
  if (event.key !== Progress.BUNDLE) return;
  if (event.active) open(api);
  else close(api);
}
function leave(event) {
  Dialogue.clear(event);
  Pause.stop(event);
  Cutscene.stop(event, true);
}

module.exports = {
  name: "ChangeOfClaus",
  description: "The 2026 Christmas event, A Change of Claus: decorating Varrock with Anti-Santa, the children's presents and the minions' invasion, running only in its calendar window.",
  register(api) {
    api.persistAttribute(Progress.PROGRESS_ATTRIBUTE, Progress.initial());
    Pause.init(api);
    Cutscene.init(api);
    Objects.init(api);
    api.onCustomEvent("events:active", calendar.bind(null, api));
    api.onServerShutdown(close.bind(null, api));
    api.onPlayerLogin(Rewards.importClaim.bind(null, api));
    // Not onPlayerLogin: a client drops varbits it gets before the archive that defines them.
    api.onCustomEvent("definition-archives:sent", Sync.refresh.bind(null, api));
    api.onCustomEvent(Progress.CHANGED, Sync.refresh.bind(null, api));
    api.onBeforeNpcInteraction(Dialogue.interact.bind(null, api));
    api.onItemOnNpc(Dialogue.itemOnNpc.bind(null, api));
    api.onBeforeObjectInteraction(Objects.interact.bind(null, api));
    api.onObjectInteraction("<col=ffff00>Cosy Cat</col>", { Pet: Objects.petCat });
    registerArchiveExamines(api, Progress.BUNDLE, examines);
    api.onNpcDialogueCondition(Dialogue.condition.bind(null, api));
    api.onCustomEvent("npc-dialogue:line", Dialogue.line.bind(null, api));
    api.onCustomEvent("npc-dialogue:action", Dialogue.action.bind(null, api));
    api.onCustomEvent("ground-items:take", Supplies.refuseFixed);
    api.onCustomEvent("magic:can-telekinetic-grab", Supplies.refuseFixed);
    api.onCustomEvent("ground-items:taken", Supplies.taken.bind(null, api));
    api.onItemAction("Letter from santa", { Read: Items.readLetter.bind(null, api) });
    for (const colour of ["Red", "Yellow", "Blue"]) api.onItemAction(colour + " christmas present", { "Read-tag": Items.readTag.bind(null, api) });
    api.onCanBankItem(Items.refuseBank.bind(null, api));
    api.onInterfaceActionClick(EventEnding.close.bind(null, api));
    api.onPlayerLogout(leave);
    api.onPlayerDisconnect(leave);
  },
};
