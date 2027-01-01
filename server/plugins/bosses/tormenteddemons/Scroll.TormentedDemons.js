"use strict";

/**
 * The Guthixian temple teleport (Wiki): a scroll the demons drop that teleports to the temple
 * entrance at the bottom of the Chasm of Tears, once While Guthix Sleeps is complete (or in Raging Echoes). The chasm
 * itself belongs to the quest (plugins/quests/wgs/Chasm.WhileGuthixSleeps.js), which takes the
 * player in on arrival ("wgs:enter-chasm").
 *
 * No capture reads the scroll, so it reads like the other teleport scrolls (the Revenant cave
 * teleport's animation, graphic and sound).
 */

const Shared = require("./Shared.TormentedDemons");
const { createQuestions, clickedItem } = require("../../combat/TeleportQuestions");
const questions = createQuestions(Shared.core);

const SCROLL_NAME = "Guthixian temple teleport";
const SCROLL = 29684;
const QUEST_KEY = "while_guthix_sleeps";
const LOCKED_MESSAGE = "You need to complete the While Guthix Sleeps quest before you can teleport to Ancient Guthixian Temple.";
/** Wiki: the scroll's destination, before the skulls at the foot of the temple walls. */
const DESTINATION = Object.freeze([4063, 4557, 0]);
const SCROLL_ANIMATION = 3864;
const SCROLL_GRAPHIC = 1039;
const SCROLL_SOUND = 200;

let teleportType = null;

function scrollTeleport() {
  if (teleportType) return teleportType;
  const { TeleportType, Animation, Priority, Sound } = Shared.core();
  teleportType = new TeleportType(3, new Animation(SCROLL_ANIMATION, Priority.HIGH), null,
    Animation.DEFAULT_RESET_ANIMATION, null, null, null, { sound: new Sound(SCROLL_SOUND, 1, 0, 0), busy: true });
  return teleportType;
}

function questComplete(player) {
  const request = { player, key: QUEST_KEY, complete: false };
  Shared.api().emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
}

/** Raging Echoes reaches the temple without the quest (Wiki), the scroll included (its bug fix there). */
function leagueFive(player) {
  const request = { player, league: null };
  Shared.api().emitCustomEvent("league:profile", request);
  return request.league === 5;
}

/** The clicked scroll, as a "teleport-scroll:read" source. */
function inventoryScroll({ player, slot, item }) {
  const source = clickedItem({ player, itemId: SCROLL, slot, item });
  return { item: SCROLL, has: source.current, spend: source.spend, guard: questions.guard(player, source) };
}

function readScroll(event) {
  const { player, source = inventoryScroll(event) } = event;
  const { Location, TeleportHandler, Graphic } = Shared.core();
  if (!questComplete(player) && !leagueFive(player)) {
    player.sendMessage(LOCKED_MESSAGE);
    return;
  }
  const to = new Location(...DESTINATION);
  if (!TeleportHandler.checkReqs(player, to)) return;
  TeleportHandler.confirm(player, to, () => {
    if (!source.spend()) return;
    player.getPacketSender().sendGlobalGraphic(new Graphic(SCROLL_GRAPHIC), player.getLocation().clone());
    TeleportHandler.teleport(player, to, scrollTeleport(), false, () => {
      Shared.api().emitCustomEvent("wgs:enter-chasm", { player, tile: to });
    });
  }, 20, { item: source.item ?? SCROLL, guard: source.guard });
}

/** "teleport-scroll:read": a stored scroll (the Master scroll book) reads like the inventory one. */
function readStoredScroll(request) {
  if (request.handled || request.itemId !== SCROLL) return;
  request.handled = true;
  readScroll(request);
}

function describeScrolls({ list }) {
  list.push({ scroll: SCROLL_NAME, key: SCROLL_NAME, name: SCROLL_NAME, tile: [...DESTINATION] });
}

function describeTeleports({ list }) {
  list.push({ path: ["Items", "Teleport scrolls"], key: SCROLL_NAME, name: SCROLL_NAME, tile: [...DESTINATION] });
}

function attach(api) {
  api.onItemAction(SCROLL_NAME, { Teleport: readScroll });
  questions.attach(api);
  api.onCustomEvent("teleport-scroll:read", readStoredScroll);
  api.onCustomEvent("adminpanel:teleport-destinations", describeTeleports);
  api.onCustomEvent("teleport-scroll:destinations", describeScrolls);
}

module.exports = { attach, _test: { readScroll, questComplete } };
