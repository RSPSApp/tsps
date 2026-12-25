"use strict";

// The boxes of decorations around Varrock Square and the locked box of presents by the fountain.
const { createCombinationLock } = require("../../quests/QuestPuzzleLocks");
const Progress = require("./Progress.ChangeOfClaus");
const Scene = require("./Scene.ChangeOfClaus");
const Dialogue = require("./Dialogue.ChangeOfClaus");
const Pause = require("./Pause.ChangeOfClaus");
const { lock: { digits, datasetId } } = require("./data/christmas-2026-scene.json");
const { STAGE } = Progress;
const DECORATION = /^xmas26_decoration_box_multi_(\d)/;
const PRESENT_BOX = "xmas26_present_box_multi";
let lock = null;

function init(api) {
  lock = createCombinationLock(api, { digits, datasetRow: datasetId, onSolved: solved.bind(null, api), failureMessage: Dialogue.messageText("p0O9FF") });
}
/** The letter has done its work as the lock gives; the box opens, with Anti-Santa beside it, behind a fade. */
function solved(api, player) {
  if (!Scene.active() || Progress.read(player).stage !== STAGE.LETTER) return;
  const opened = Pause.fade(player, {
    step: () => Progress.advance(api, player, STAGE.LETTER, STAGE.PRESENTS),
    after: () => Dialogue.takePresents(api, player),
  });
  if (opened) Progress.takeAll(api, player, Progress.LETTER);
}
function searchPresents(api, player) {
  const { stage } = Progress.read(player);
  if (stage === STAGE.LETTER) lock.open(player);
  else if (stage > STAGE.LETTER) Dialogue.takePresents(api, player);
}
/** onBeforeObjectInteraction: Interact on one of the event's boxes. */
function interact(api, event) {
  const symbol = Scene.symbolOf(event.object);
  if (!symbol) return;
  event.handled = true;
  const { player } = event;
  if (!player.isRegistered() || player.getHitpoints() <= 0 || player.busy()) return;
  const set = DECORATION.exec(symbol);
  if (set) Dialogue.decorate(api, player, Number(set[1]) - 1);
  else if (symbol === PRESENT_BOX) searchPresents(api, player);
}
/** The Cosy Cat, back in the inn for this event (Wiki, Cosy Cat: the two messages). */
function petCat({ player }) {
  if (!Scene.active()) return false;
  player.sendMessage("You pet the cat...");
  player.sendMessage("He lets out a quiet purr.");
}
function cancelAll(api) {
  for (const player of api.core.World.getPlayers()) if (player) lock?.cancel(player, { removeInterface: true });
}

module.exports = { init, interact, petCat, cancelAll };
