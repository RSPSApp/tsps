"use strict";

/**
 * Shared state for Shooting Stars: the data file, attribute and config keys, the one star the
 * world has at a time, and small helpers the units share. See docs/shooting-stars.md.
 */

const { scaledTicks } = require("../SkillActions");
const DATA = require("../data/shooting-stars.json");

/** Player attributes, persisted. The varbits they mirror are re-sent on login. */
const BONUS_DUST_ATTRIBUTE = "shooting-stars:bonus-dust";
const MINED_ATTRIBUTE = "shooting-stars:mined";
const TRADER_MET_ATTRIBUTE = "shooting-stars:trader-met";
const STARS_FOUND_ATTRIBUTE = "shooting-stars:stars-found";

/** world.json pluginConfig keys. */
const INTERVAL_CONFIG = "ShootingStars:intervalMinutes";
const ANNOUNCE_CONFIG = "ShootingStars:announce";

const TICKS_PER_MINUTE = 100;
// shortcut: use the star's existing 15-tile vicinity; replace when the OSRS exclusion radius is captured.
const RANDOM_EVENT_RADIUS = 15;
// star_time_since_landed is bits 14-31 of its varp (rev 241 cache).
const MAX_TIME_SINCE_LANDED = (1 << 18) - 1;

let api = null;
let core = null;

/**
 * The world's star, or null. While it lands `landingTicks` counts down on the landing loc; after
 * that `object` is the crashed star of `size` and `percent` is the current layer's progress.
 */
const world = {
  star: null,
  lastSiteIndex: -1,
  // The next star's site, rolled when the one before lands, so a telescope can see it coming.
  nextSiteIndex: -1,
  ticksToLanding: 0,
  tick: 0,
};

function bind(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
}

function sizeEntry(size) {
  return DATA.sizes.find((entry) => entry.size === size) ?? null;
}

function sizeOfLoc(locId) {
  return DATA.sizes.find((entry) => entry.loc === locId)?.size ?? null;
}

function minutesToTicks(minutes) {
  return Math.max(1, Math.round(minutes * TICKS_PER_MINUTE));
}

function intervalMinutes() {
  const configured = Number(api.getPluginConfig(INTERVAL_CONFIG, DATA.intervalMinutes));
  return Number.isFinite(configured) && configured > 0 ? configured : DATA.intervalMinutes;
}

function isMembersWorld() {
  return core.WorldDefinition.isMembersWorld() !== false;
}

/**
 * "shooting-stars:current" { player } -> tile: a tile beside the star that has landed, or none
 * while no star is down. The star's x,y is the south-west of its 2x2 footprint.
 */
function locateStar(request) {
  const star = world.star;
  if (!star || star.gone) return;
  request.tile = [star.x - 1, star.y, star.z];
}

/** The star's 2x2 footprint is reachable from any tile next to it. */
function isNextToStar(player, star) {
  const at = player.getLocation();
  const dx = at.getX() - star.x;
  const dy = at.getY() - star.y;
  return at.getZ() === star.z && dx >= -1 && dx <= 2 && dy >= -1 && dy <= 2;
}

function denyRandomEvents(request) {
  const star = world.star;
  if (!star || star.gone || star.landingTicks > 0) return;
  const at = request.player.getLocation();
  if (at.getZ() === star.z && Math.abs(at.getX() - star.x) <= RANDOM_EVENT_RADIUS &&
    Math.abs(at.getY() - star.y) <= RANDOM_EVENT_RADIUS) request.allowed = false;
}

function starCentre(star) {
  return new core.Location(star.x + 1, star.y + 1, star.z);
}

function playersNear(star, radius) {
  return [...core.World.getPlayers()].filter(
    (player) => player && player.getLocation().getZ() === star.z
      && Math.abs(player.getLocation().getX() - star.x) <= radius
      && Math.abs(player.getLocation().getY() - star.y) <= radius
  );
}

function areaSound(star, soundId, radius) {
  core.Sounds.playAreaSound({ soundId, x: star.x, y: star.y, level: star.z, radius });
}

/** A message box with "Click here to continue" (captures: chatbox:chatmodal messagebox). */
function mesbox(player, text) {
  player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.StatementDialogue(0, text)));
}

function bonusDust(player) {
  const value = Number(player.getAttribute(BONUS_DUST_ATTRIBUTE));
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

function setBonusDust(player, value) {
  player.setAttribute(BONUS_DUST_ATTRIBUTE, value > 0 ? value : null);
  player.getPacketSender().sendVarbit(DATA.varbits.bonusDust, Math.max(0, value));
}

function markMined(player) {
  if (player.getAttribute(MINED_ATTRIBUTE) === true) return;
  player.setAttribute(MINED_ATTRIBUTE, true);
  player.getPacketSender().sendVarbit(DATA.varbits.mined, 1);
}

/** star_time_since_landed (captures: ticks since the star landed, sent on Mine, the swing and Prospect). */
function sendTimeSinceLanded(player, star) {
  const ticks = Math.max(0, world.tick - (star.landedTick ?? world.tick));
  player.getPacketSender().sendVarbit(DATA.varbits.timeSinceLanded, Math.min(ticks, MAX_TIME_SINCE_LANDED));
}

/** Mine on a star: star_last_mined_size and star_time_since_landed (captures). */
function sendLastMined(player, star) {
  player.getPacketSender().sendVarbit(DATA.varbits.lastMinedSize, star.size);
  // 48 at Legends' Guild (rsprox.com 67d97e4c t6102), 4 at Varrock east bank (rsprox.net 3142 t4974). The table order is not a client id.
  if (star.site.lastMinedLocation != null) {
    player.getPacketSender().sendVarbit(DATA.varbits.lastMinedLocation, star.site.lastMinedLocation);
  }
  sendTimeSinceLanded(player, star);
}

function hasMined(player) {
  return player.getAttribute(MINED_ATTRIBUTE) === true;
}

/** Dusuri's met state; the client turns her into star_trader_2op (with Trade) from it. */
function markTraderMet(player) {
  player.setAttribute(TRADER_MET_ATTRIBUTE, true);
  player.getPacketSender().sendVarbit(DATA.varbits.traderMet, 1);
}

function hasMetTrader(player) {
  return player.getAttribute(TRADER_MET_ATTRIBUTE) === true;
}

/** The persisted varbits go back to the client on login (varps are cleared on logout). */
function restoreVarbits({ player }) {
  const sender = player.getPacketSender();
  if (hasMined(player)) sender.sendVarbit(DATA.varbits.mined, 1);
  if (hasMetTrader(player)) sender.sendVarbit(DATA.varbits.traderMet, 1);
  if (bonusDust(player) > 0) sender.sendVarbit(DATA.varbits.bonusDust, bonusDust(player));
}

/** Mining level for success rolls: visible level plus invisible boosts ("mining:level-boost"). */
function rollMiningLevel(player) {
  const request = { player, boost: 0 };
  api.emitCustomEvent("mining:level-boost", request);
  return player.getSkillManager().getCurrentLevel(core.Skill.MINING) + Math.max(0, Number(request.boost) || 0);
}

/** The best pickaxe the player can use, answered by the Mining plugin. */
function bestPickaxe(player) {
  const request = { player, pickaxe: null };
  api.emitCustomEvent("mining:best-pickaxe", request);
  return request.pickaxe;
}

/** Ticks to the pickaxe's next attempt, answered by the Mining plugin (dragon-tier pickaxes sometimes roll early). */
function rollInterval(pickaxe) {
  const request = { pickaxe, ticks: null };
  api.emitCustomEvent("mining:roll-interval", request);
  return scaledTicks(api, "Mining", request.ticks ?? pickaxe.attemptIntervalTicks);
}

function persistAttributes(pluginApi) {
  for (const key of [BONUS_DUST_ATTRIBUTE, MINED_ATTRIBUTE, TRADER_MET_ATTRIBUTE, STARS_FOUND_ATTRIBUTE]) {
    pluginApi.persistAttribute(key);
  }
}

module.exports = {
  DATA,
  BONUS_DUST_ATTRIBUTE,
  MINED_ATTRIBUTE,
  TRADER_MET_ATTRIBUTE,
  STARS_FOUND_ATTRIBUTE,
  INTERVAL_CONFIG,
  ANNOUNCE_CONFIG,
  TICKS_PER_MINUTE,
  world,
  bind,
  locateStar,
  sizeEntry,
  sizeOfLoc,
  minutesToTicks,
  intervalMinutes,
  isMembersWorld,
  isNextToStar,
  denyRandomEvents,
  starCentre,
  playersNear,
  areaSound,
  mesbox,
  bonusDust,
  setBonusDust,
  markMined,
  hasMined,
  markTraderMet,
  hasMetTrader,
  restoreVarbits,
  rollMiningLevel,
  bestPickaxe,
  rollInterval,
  sendLastMined,
  sendTimeSinceLanded,
  persistAttributes,
  get api() { return api; },
  get core() { return core; },
};
