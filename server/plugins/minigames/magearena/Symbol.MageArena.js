"use strict";

/**
 * The Enchanted symbol (https://oldschool.runescape.wiki/w/Enchanted_symbol), Mage Arena II's
 * locator. It "works similarly to the strange device" (Wiki): Activate reads how near the chosen
 * god's follower is, and hurts.
 *
 * As a live run shows it (rsprox capture 3344, rev 235):
 * - "Select an option" lists the followers it can still track, with Cancel; with one left there's
 *   no menu.
 * - "The enchanted symbol is <temperature>[, and warmer than last time | , but colder than last
 *   time | , and the same temperature as last time]." then "The power of the enchanted symbol
 *   hurts you in the process.", the shaking one too, with the temperature's sound. "Last time" is
 *   the last reading of any follower (the first Derwen reading compares with the Justiciar's), and
 *   a relocation doesn't forget it.
 * - A reading is the distance to the follower's point on the Wiki's spawn map: the run's three
 *   arrival sounds played on three of its points, and all 58 readings fit the strange device's
 *   bands (Wiki Strange_device: ice cold 500+ tiles, very cold 200-499, cold 150-199, warm
 *   100-149, hot 70-99, very hot 30-69) measured to them, with visibly shaking under 15 tiles
 *   (seen at 10-14; incredibly hot from 16).
 * - Sounds: very cold 1199, warm 1202, hot and very hot 1200, incredibly hot and shaking 1197
 *   (capture 3344). Cold 1198 and ice cold 1199 are the strange device's (captures 101663, 3929),
 *   whose other temperatures use the same four sounds as the symbol's.
 * - The follower locations rotate on `ma2_timer_remaining` (6062): 250, down one every 10 ticks
 *   spent in the Wilderness (the run), which is the Wiki's "approximately every 25 minutes"
 *   (Mage_Arena_II). Once it runs out, the next use only says "It appears the creatures have moved
 *   locations, ..." (a box and the chat line, no damage), then asks again.
 * - At "visibly shaking and burns to the touch" the follower appears by its point
 *   (Followers.MageArena.js).
 *
 * Wiki: only in the above-ground Wilderness; "randomly deals up to 16 damage", and the run's 58
 * hits were 8-12, so 8 to 16; a follower already handed in, or whose remains are carried, isn't
 * tracked; dying with it destroys it unless it's a kept item. With nothing left to track the Wiki
 * says the symbol tells you so, but not in what words (none recorded), so it does nothing.
 * The Wiki map (Map:God_followers_spawn_locations, 19 points) doesn't say which god uses which,
 * so each follower draws its own point from all of them.
 */
const MageArenaII = require("./MageArenaII.MageArena");
const Followers = require("./Followers.MageArena");

const TIMER_VARBIT = 6062;
const TIMER_START = 250;
/** Capture 3344 and the Wiki: 250 steps of 10 ticks, about 25 minutes. */
const TIMER_STEP_TICKS = 10;
const MIN_DAMAGE = 8;
const MAX_DAMAGE = 16;
/** ma2_timer_remaining, and each follower's [x, y] spawn point, saved per player. */
const TIMER_ATTRIBUTE = "mage-arena-ii:location-timer";
const LOCATIONS_ATTRIBUTE = "mage-arena-ii:locations";
const SPAWN_POINTS = Object.freeze([
  [3266, 3814], [3279, 3823], [3251, 3822], [3246, 3834], [3314, 3876], [3335, 3902],
  [3306, 3936], [3261, 3909], [3262, 3887], [3238, 3894], [3233, 3867], [3247, 3862],
  [3185, 3791], [3170, 3865], [3220, 3867], [3224, 3882], [3140, 3868], [3146, 3895],
  [3163, 3833],
]);
/** The Wilderness above ground (the underground half starts at y 9920). */
const UNDERGROUND_Y = 9920;

const MESSAGES = Object.freeze({
  notHere: "The symbol doesn't seem to work here, I should try using it in the Wilderness.",
  moved: "It appears the creatures have moved locations, the symbol glows slightly as it locates their new positions.",
  hurts: "The power of the enchanted symbol hurts you in the process.",
});
const CANCEL = "Cancel";
/** [below this many tiles, the temperature, its sound], hottest first; ice cold beyond. */
const BANDS = Object.freeze([
  [15, "visibly shaking and burns to the touch", 1197], [30, "incredibly hot", 1197], [70, "very hot", 1200],
  [100, "hot", 1200], [150, "warm", 1202], [200, "cold", 1198], [500, "very cold", 1199],
  [Infinity, "ice cold", 1199],
]);

function band(distance) {
  return BANDS.find(([below]) => distance < below);
}

function temperature(distance) {
  return band(distance)[1];
}

let api;
/** Player -> the last distance read, of any follower, for "warmer/colder than last time". */
const lastReadings = new WeakMap();
/** Players whose location timer is counting down this session. */
const ticking = new WeakSet();

function inWilderness(player) {
  const location = player.getLocation();
  return api.core.Wilderness.isInLocation(location) && location.getY() < UNDERGROUND_Y;
}

/** The followers the symbol tracks now (Wiki): not yet with Kolodion during the miniquest, and never one whose remains are carried. */
function trackable(player) {
  const stage = MageArenaII.stageOf(player);
  if (stage !== MageArenaII.STAGE.HUNTING && stage !== MageArenaII.STAGE.COMPLETE) return [];
  return MageArenaII.getFollowers().filter((follower) => !MageArenaII.carries(player, follower) &&
    (stage === MageArenaII.STAGE.COMPLETE || !MageArenaII.holds(player, follower)));
}

function timerOf(player) {
  return Math.max(0, Number(player.getAttribute(TIMER_ATTRIBUTE)) || 0);
}

function setTimer(player, value) {
  player.setAttribute(TIMER_ATTRIBUTE, value);
  player.getPacketSender().sendVarbit(TIMER_VARBIT, value);
}

function locations(player) {
  const saved = player.getAttribute(LOCATIONS_ATTRIBUTE);
  return saved && typeof saved === "object" ? saved : null;
}

/** A fresh point for each follower, distinct from each other. */
function rotate(player, random = Math.random) {
  const points = [...SPAWN_POINTS];
  const chosen = {};
  for (const follower of MageArenaII.getFollowers()) {
    chosen[follower.key] = [...points.splice(Math.floor(random() * points.length), 1)[0]];
  }
  player.setAttribute(LOCATIONS_ATTRIBUTE, chosen);
  // "The creatures have moved locations": a follower still up at its old place goes.
  Followers.dismissFor(player);
  setTimer(player, TIMER_START);
  startTimer(player);
}

/** A follower's [x, y] point, or null (none chosen yet). */
function locationOf(player, follower) {
  const saved = locations(player)?.[follower.key];
  return Array.isArray(saved) ? saved : null;
}

/** Counts the location timer down by one every 10 ticks the player spends in the Wilderness. */
function startTimer(player) {
  if (ticking.has(player) || timerOf(player) <= 0) return;
  ticking.add(player);
  const { Task } = api.core;
  api.getTaskManager().submit(new (class extends Task {
    constructor() {
      super(TIMER_STEP_TICKS);
    }
    execute() {
      if (!player.isRegistered() || timerOf(player) <= 0) {
        ticking.delete(player);
        this.stop();
        return;
      }
      if (inWilderness(player)) setTimer(player, timerOf(player) - 1);
    }
  })());
}

function readingFor(player, follower) {
  const [x, y] = locationOf(player, follower);
  const at = player.getLocation();
  const current = Math.max(Math.abs(at.getX() - x), Math.abs(at.getY() - y));
  const previous = lastReadings.get(player);
  lastReadings.set(player, current);
  const [, now, sound] = band(current);
  const change = previous == null ? "" : current < previous ? ", and warmer than last time" :
    current > previous ? ", but colder than last time" : ", and the same temperature as last time";
  return { current, sound, text: `The enchanted symbol is ${now}${change}.` };
}

/** One reading for a follower: the temperature, the blood sacrifice, and the follower at the spot. */
function locate(player, follower, random = Math.random) {
  const { current, sound, text } = readingFor(player, follower);
  player.sendMessage(text);
  player.sendMessage(MESSAGES.hurts);
  api.core.Sounds.sendSound(player, new api.core.Sound(sound, 1, 0, 0));
  const damage = MIN_DAMAGE + Math.floor(random() * (MAX_DAMAGE - MIN_DAMAGE + 1));
  player.getCombat().getHitQueue().addPendingDamage([new api.core.HitDamage(damage, api.core.HitMask.RED)]);
  if (current < BANDS[0][0]) Followers.summon(player, follower, locationOf(player, follower));
}

function choose(player, options) {
  const { DialogueChainBuilder, OptionDialogue } = api.core;
  const labels = [...options.map((follower) => follower.god), CANCEL];
  const menu = new OptionDialogue(0, {
    executeOption: (option) => {
      player.getPacketSender().sendInterfaceRemoval();
      const follower = options[option - 1];
      if (follower) locate(player, follower);
    },
  }, ...labels).setTitle("Select an option");
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(menu));
}

function askOrLocate(player) {
  const options = trackable(player);
  if (options.length === 1) return locate(player, options[0]);
  choose(player, options);
}

function moved(player) {
  const { DialogueChainBuilder, StatementDialogue, ActionDialogue } = api.core;
  player.sendMessage(MESSAGES.moved);
  const chain = new DialogueChainBuilder();
  chain.add(new StatementDialogue(0, MESSAGES.moved));
  chain.add(new ActionDialogue(1, { execute: () => askOrLocate(player) }));
  player.getDialogueManager().startDialogues(chain);
}

function activate(event) {
  const { player } = event;
  if (event.itemId !== api.core.ItemIdentifiers.ENCHANTED_SYMBOL) return false;
  if (!inWilderness(player)) {
    player.sendMessage(MESSAGES.notHere);
    return true;
  }
  if (!trackable(player).length) return true;
  if (!MageArenaII.getFollowers().every((follower) => locationOf(player, follower))) {
    rotate(player);
  } else if (timerOf(player) <= 0) {
    rotate(player);
    moved(player);
    return true;
  }
  askOrLocate(player);
  return true;
}

const isSymbol = (item) => item?.getId?.() === api.core.ItemIdentifiers.ENCHANTED_SYMBOL;

/** Wiki: dying with the symbol destroys it unless it is one of the kept items. */
function lostOnDeath(event) {
  if (event.kept || event.shouldDropItems === false) return;
  if (isSymbol(event.item)) event.handled = true;
}

/** For the Items Kept on Death screen: `items:never-kept-on-death` { item, neverKept }. */
function answerNeverKept(query) {
  if (isSymbol(query.item)) query.neverKept = true;
}

/** Destroy, as the Wiki words it. */
function destroyPrompt(prompt) {
  if (!isSymbol(prompt.item)) return;
  prompt.warning = "Kolodion will offer you a replacement at the Mage Arena bank.";
}

function resumeTimer({ player }) {
  player.getPacketSender().sendVarbit(TIMER_VARBIT, timerOf(player));
  startTimer(player);
}

module.exports = function registerSymbol(pluginApi) {
  api = pluginApi;
  api.persistAttribute(TIMER_ATTRIBUTE, 0);
  api.persistAttribute(LOCATIONS_ATTRIBUTE);
  api.onItemAction("Enchanted symbol", { Activate: activate });
  api.onCustomEvent("destroy-item:prompt", destroyPrompt);
  api.onPlayerDeathItemDrop(lostOnDeath);
  api.onCustomEvent("items:never-kept-on-death", answerNeverKept);
  api.onPlayerLogin(resumeTimer);
};

Object.assign(module.exports, {
  _test: {
    SPAWN_POINTS, BANDS, TIMER_START, TIMER_STEP_TICKS, TIMER_ATTRIBUTE, LOCATIONS_ATTRIBUTE, MESSAGES, MIN_DAMAGE, MAX_DAMAGE,
    inWilderness, trackable, temperature, rotate, locationOf, readingFor, locate, activate, timerOf, startTimer, destroyPrompt, lostOnDeath,
  },
});
