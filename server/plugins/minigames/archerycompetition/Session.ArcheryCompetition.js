"use strict";

/**
 * The Ranging Guild's archery competition: the round state the Competition Judge and the
 * targets share. Mechanics are the OSRS Wiki's (Target (Ranging Guild)): 10 shots a round,
 * ring defences 1000/2000/3000/4000/7000 checked in order with the first failed roll scoring
 * the ring before it, 1 Ranged XP per 2 points and 1 Archery ticket per 10 points.
 *
 * The player's accuracy reuses the core's ranged attack roll
 * (AccuracyFormulasDpsCalc.attackRangedRoll: effective ranged attack * (ranged attack + 64)),
 * which already applies visible boosts, prayers and gear.
 *
 * The round shows on the Target View (325) through three varps, as captured (local 1003245):
 * targetcount (156) is 1 once paid and +1 a shot (its shots-left icons hide at 11), targetscore
 * (157) is the score, and targethit (158) picks which arrow marker the target shows: 0 the centre,
 * 1-10 spots further out, 11 none (a miss).
 */

const Guard = require("./Guard.ArcheryCompetition");
const PLAYED_ATTRIBUTE = "archery-competition:played";

const RANGED_LEVEL = 40;
const ENTRY_FEE = 200;
const REPLACEMENT_FEE = 100;
const SHOTS_PER_ROUND = 10;
const ARROWS_PER_ROUND = 10;

const VARP = { COUNT: 156, SCORE: 157, HIT: 158 };

/**
 * Ring buckets in checked order, with the shot captions (Wiki; "Missed!", "Hit Blue!", "Hit Black!"
 * and "Bulls-Eye!" captured) and the targethit markers each ring shows. Captured: bulls-eye 0, blue
 * 8, black 9 and 10, miss 11. Ours: yellow 1 and 4, red 2, 3, 5 and 6, by each marker's distance from
 * the centre on interface 325 against its ring labels.
 */
const RINGS = [
  { ring: "black", defence: 1000, score: 10, caption: "Hit Black!", markers: [9, 10] },
  { ring: "blue", defence: 2000, score: 20, caption: "Hit Blue!", markers: [7, 8] },
  { ring: "red", defence: 3000, score: 30, caption: "Hit Red!", markers: [2, 3, 5, 6] },
  { ring: "yellow", defence: 4000, score: 50, caption: "Hit Yellow!", markers: [1, 4] },
  { ring: "bullseye", defence: 7000, score: 100, caption: "Bulls-Eye!", markers: [0] },
];
const MISS = { ring: "miss", score: 0, caption: "Missed!", markers: [11] };

const sessions = new Map();
let api;
let core;
let attackRollOverride = null;
let randomOverride = null;

function init(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
}

// --- Wiki maths

function accuracy(attack, defence) {
  return attack < defence ? attack / (2 * defence + 2) : 1 - (defence + 2) / (2 * attack + 2);
}

/** One shot's ring: walk the buckets, the first failed roll returns the ring before it. */
function scoreShot(attack, random = Math.random) {
  let reached = MISS;
  for (const ring of RINGS) {
    if (random() >= accuracy(attack, ring.defence)) return reached;
    reached = ring;
  }
  return reached;
}

function xpFor(score) {
  return score / 2;
}

function ticketsFor(score) {
  return Math.floor(score / 10);
}

/** Wiki score-check tiers; 81-89 is undocumented and reads as "Not bad". */
function scoreMessage(score) {
  if (score <= 0) return "You haven't started yet.";
  if (score >= 90) return "You're pretty good, keep it up.";
  return "Not bad, keep going.";
}

// --- Round state

function level(player) {
  return player.getSkillManager().getCurrentLevel(core.Skill.RANGED);
}

/** The coins the Judge takes his fee from: the first plain stack, never a preset copy. */
function plainCoins(player) {
  return player.getInventory().getItems().find((item) => item?.getId?.() === core.ItemIdentifiers.COINS
    && item.getAmount() > 0 && !item.isPresetItem());
}

function coins(player) {
  const bag = player.getInventory();
  if (typeof bag.getItems !== "function") return bag.getAmount(core.ItemIdentifiers.COINS);
  return plainCoins(player)?.getAmount() ?? 0;
}

function sessionOf(player) {
  return sessions.get(player) ?? null;
}

function hasPlayed(player) {
  return player.getAttribute(PLAYED_ATTRIBUTE) === true;
}

function markPlayed(player) {
  player.setAttribute(PLAYED_ATTRIBUTE, true);
}

function sendVarps(player, session) {
  const sender = player.getPacketSender();
  sender.sendConfig(VARP.COUNT, session ? session.shots + 1 : 0);
  sender.sendConfig(VARP.SCORE, session ? session.score : 0);
}

/** A bow that fires bronze arrows, per the Wiki's "must be able to fire bronze arrows". */
function bowEquipped(player) {
  const weapon = player.getEquipment().getItems()[core.Equipment.WEAPON_SLOT];
  if (!weapon || typeof weapon.getId !== "function") return false;
  const ranged = core.RangedWeapon.getFor(player);
  return !!ranged && ranged.getAmmunitionData().some((ammo) => ammo.getItemId() === core.ItemIdentifiers.BRONZE_ARROW);
}

function attackRoll(player) {
  return attackRollOverride ? attackRollOverride(player) : core.AccuracyFormulasDpsCalc.attackRangedRoll(player);
}

/**
 * Room for the judge's 10 plain bronze arrows: a free slot or a plain stack they join. A preset
 * (or other meta) arrow stack doesn't take them, so it doesn't count as room.
 */
function hasArrowRoom(player, amount = ARROWS_PER_ROUND) {
  return player.getInventory().getAddableAmount(new core.Item(core.ItemIdentifiers.BRONZE_ARROW, amount)) >= amount;
}

function canStart(player) {
  const session = sessions.get(player);
  if (Guard.unavailable(player) || (session && !session.ticketsAwarded)) return false;
  if (level(player) < RANGED_LEVEL) return false;
  if (coins(player) < ENTRY_FEE) return false;
  return hasArrowRoom(player);
}

// A delayed payment is for this round and this stack, even if a second
// stack of the same id later takes its place.
function offer(player) {
  return { round: sessionOf(player), item: player.getInventory().getItems && plainCoins(player) };
}

function pay(player, fee, { round, item }) {
  if (round !== sessionOf(player) || Guard.unavailable(player)) return false;
  const bag = player.getInventory();
  if (typeof bag.getItems !== "function") {
    bag.deleteNumber(core.ItemIdentifiers.COINS, fee);
  } else {
    // The stack may have been dragged to another slot during the talk.
    const at = bag.getItems().indexOf(item);
    if (!item || at < 0 || !bag.isSlotOccupied(at)
        || item.getId() !== core.ItemIdentifiers.COINS || item.getAmount() < fee || item.isPresetItem()) return false;
    bag.deleteAtSlot(at, fee);
  }
  return true;
}

function startRound(player, payment = offer(player)) {
  if (!canStart(player) || !pay(player, ENTRY_FEE, payment)) return false;
  if (payment.round) Guard.closeResult(player, payment.round);
  player.getInventory().addItem(new core.Item(core.ItemIdentifiers.BRONZE_ARROW, ARROWS_PER_ROUND));
  const session = { shots: 0, fired: 0, score: 0, provided: ARROWS_PER_ROUND, finished: false, pending: false, ticketsAwarded: false };
  sessions.set(player, session);
  markPlayed(player);
  sendVarps(player, session);
  return true;
}

function shotsLeft(player) {
  const session = sessions.get(player);
  return session ? SHOTS_PER_ROUND - session.fired : 0;
}

/** Plain bronze arrows the player actually holds: pack stacks (never a preset copy) plus a plain worn stack. */
function plainArrowsHeld(player) {
  let held = 0;
  const inventory = player.getInventory();
  if (typeof inventory.getItems === "function") {
    for (const item of inventory.getItems()) {
      if (item?.getId?.() === core.ItemIdentifiers.BRONZE_ARROW && !isRestrictedArrow(item)) held += item.getAmount();
    }
  } else {
    held += inventory.getAmount(core.ItemIdentifiers.BRONZE_ARROW);
  }
  const ammo = player.getEquipment().getItems()[core.Equipment.AMMUNITION_SLOT];
  if (ammo?.getId?.() === core.ItemIdentifiers.BRONZE_ARROW && ammo.getAmount() > 0 && !isRestrictedArrow(ammo)) held += ammo.getAmount();
  return held;
}

/**
 * Arrows the player is short of to finish the round: Wiki (Target), players who lose any of the
 * provided 10 arrows may buy more for 100 coins, regardless of the amount missing.
 */
function missingArrows(player) {
  const session = sessions.get(player);
  if (!session || session.finished) return 0;
  return Math.max(0, SHOTS_PER_ROUND - session.fired - plainArrowsHeld(player));
}

/** Sells the missing arrows for the flat replacement fee; 0 when there is nothing to sell or it cannot be paid. */
function buyArrows(player, payment = offer(player)) {
  const session = sessions.get(player);
  const missing = missingArrows(player);
  if (!session || missing <= 0) return 0;
  if (coins(player) < REPLACEMENT_FEE) return 0;
  if (!hasArrowRoom(player, missing)) return 0;
  if (session.pending || level(player) < RANGED_LEVEL || !pay(player, REPLACEMENT_FEE, payment)) return 0;
  player.getInventory().addItem(new core.Item(core.ItemIdentifiers.BRONZE_ARROW, missing));
  // Reconcile the loan with the shots left: lost arrows are written off, so the outstanding
  // loan is exactly the arrows still to fire. Adding to the old balance would leave a phantom
  // remainder after a paid-out round for the cleanup to collect from the player's own arrows.
  session.provided = SHOTS_PER_ROUND - session.fired;
  return missing;
}

/** A preset (untradeable, unbankable) copy: never one of the judge's plain arrows. */
function isRestrictedArrow(item) {
  return item?.isPresetItem?.() === true || item?.isUntradeable?.() === true || item?.isUnbankable?.() === true;
}

/**
 * Takes `amount` plain bronze arrows only: the judge's arrows are plain, so a preset (untradeable,
 * unbankable) copy is never collected, however short the plain stacks fall.
 */
function takeArrows(inventory, amount) {
  if (typeof inventory.getItems !== "function") {
    inventory.deleteNumber(core.ItemIdentifiers.BRONZE_ARROW, amount);
    return;
  }
  const slots = inventory.getItems().map((item, slot) => (item?.getId() === core.ItemIdentifiers.BRONZE_ARROW && !isRestrictedArrow(item) ? slot : -1)).filter((slot) => slot >= 0);
  let left = amount;
  for (const slot of slots) {
    if (left <= 0) break;
    const taken = Math.min(left, inventory.getItems()[slot].getAmount());
    inventory.deleteAtSlot(slot, taken);
    left -= taken;
  }
}

/** Plain (non-preset) bronze arrows in the pack; the fallback inventory counts every copy it holds. */
function plainInventoryArrows(inventory) {
  if (typeof inventory.getItems !== "function") return inventory.getAmount(core.ItemIdentifiers.BRONZE_ARROW);
  let held = 0;
  for (const item of inventory.getItems()) {
    if (item?.getId?.() === core.ItemIdentifiers.BRONZE_ARROW && !isRestrictedArrow(item)) held += item.getAmount();
  }
  return held;
}

/** The shot leaves the bow: one worn bronze arrow is used and the result is pending (Targets). */
function useArrow(player) {
  const session = sessions.get(player);
  if (!session || session.finished || session.pending) return false;
  const equipment = player.getEquipment();
  const ammo = equipment.getItems()[core.Equipment.AMMUNITION_SLOT];
  if (!ammo || ammo.getId() !== core.ItemIdentifiers.BRONZE_ARROW || ammo.getAmount() <= 0 || isRestrictedArrow(ammo)) return false;
  if (ammo.getAmount() > 1) ammo.setAmount(ammo.getAmount() - 1);
  else equipment.getItems()[core.Equipment.AMMUNITION_SLOT] = new core.Item(-1, 0);
  session.pending = true;
  session.fired++;
  if (session.provided > 0) session.provided--;
  equipment.refreshItems();
  return sessionOf(player) === session;
}

/** The shot lands: its ring, the score, the varps and the ring's XP share. Null without a shot in flight. */
function scoreShotFor(player, random = randomOverride ?? Math.random) {
  const session = sessions.get(player);
  if (!session || !session.pending) return null;
  session.pending = false;
  const shot = scoreShot(session.roll ?? attackRoll(player), random);
  delete session.roll;
  session.shots++;
  session.score += shot.score;
  if (session.shots >= SHOTS_PER_ROUND) session.finished = true;
  sendVarps(player, session);
  player.getPacketSender().sendConfig(VARP.HIT, shot.markers[Math.floor(random() * shot.markers.length)] ?? shot.markers[0]);
  if (shot.score > 0) player.getSkillManager().addExperiences(core.Skill.RANGED, xpFor(shot.score));
  return shot;
}

/** "At the end you'll be awarded 1 ticket for every 10 points", once a finished round. */
function claimTickets(player) {
  const session = sessions.get(player);
  if (!session || !session.finished || session.ticketsAwarded) return 0;
  if (Guard.unavailable(player)) return 0;
  const tickets = ticketsFor(session.score);
  session.ticketsAwarded = true;
  Guard.closeResult(player, session);
  if (tickets) player.getInventory().forceAdd(player, new core.Item(core.ItemIdentifiers.ARCHERY_TICKET, tickets));
  // "archery-competition:score" { player, score, tickets }: the round's score, for a league's "Get 250/750/1000 Target points".
  api.emitCustomEvent("archery-competition:score", { player, score: session.score, tickets });
  // 1003245 tick 321: the payout clears targetscore and targetcount.
  sendVarps(player, null);
  return tickets;
}

/** Leaving: no tickets, and the judge takes back whatever arrows he provided. */
function endRound(player) {
  Guard.end(player);
  const session = sessions.get(player);
  if (!session) return;
  sessions.delete(player);
  session.result?.stop();
  Guard.closeResult(player, session);
  let left = session.provided;
  const equipment = player.getEquipment();
  const ammo = equipment.getItems()[core.Equipment.AMMUNITION_SLOT];
  // Worn arrows count only when plain: a preset stack in the ammo slot is the player's, never the judge's.
  if (left > 0 && ammo?.getId?.() === core.ItemIdentifiers.BRONZE_ARROW && ammo.getAmount() > 0 && !isRestrictedArrow(ammo)) {
    const taken = Math.min(left, ammo.getAmount());
    if (taken < ammo.getAmount()) ammo.setAmount(ammo.getAmount() - taken);
    else equipment.getItems()[core.Equipment.AMMUNITION_SLOT] = new core.Item(-1, 0);
    equipment.refreshItems();
    left -= taken;
  }
  const inventory = player.getInventory();
  const remove = Math.min(left, plainInventoryArrows(inventory));
  if (remove > 0) takeArrows(inventory, remove);
  sendVarps(player, null);
}

// An autosave can outlive the in-memory round. Recover the loan from
// the copied items only, in the same order as a normal exit.
function snapshot({ player, save }) {
  let left = sessionOf(player)?.provided;
  if (!left) return;
  const equipment = save.getEquipment();
  for (const items of [equipment, save.getInventory()]) {
    for (const [slot, item] of items.entries()) {
      if (items === equipment && slot !== core.Equipment.AMMUNITION_SLOT) continue;
      if (item?.getId() !== core.ItemIdentifiers.BRONZE_ARROW || isRestrictedArrow(item)) continue;
      const take = Math.min(left, item.getAmount());
      items[slot] = take === item.getAmount() ? new core.Item(-1, 0) : item.clone().setAmount(item.getAmount() - take);
      left -= take;
      if (!left) return;
    }
  }
}

function leave({ player }) {
  if (player) endRound(player);
}

module.exports = function registerSession(pluginApi) {
  init(pluginApi);
  api.persistAttribute(PLAYED_ATTRIBUTE);
  api.onPlayerLogout(leave);
  api.onPlayerDisconnect(leave);
  api.onPlayerDeath(leave);
  // A server stop leaves rounds and talks alone, in case it is called off: snapshot keeps the loan out of the save.
  api.onCustomEvent?.("persistence:snapshot", snapshot);
};

Object.assign(module.exports, {
  RANGED_LEVEL,
  ENTRY_FEE,
  REPLACEMENT_FEE,
  SHOTS_PER_ROUND,
  ARROWS_PER_ROUND,
  accuracy,
  scoreShot,
  xpFor,
  ticketsFor,
  scoreMessage,
  level,
  coins,
  sessionOf,
  hasPlayed,
  markPlayed,
  bowEquipped,
  attackRoll,
  hasArrowRoom,
  isRestrictedArrow,
  offer,
  canStart,
  startRound,
  shotsLeft,
  plainArrowsHeld,
  plainInventoryArrows,
  missingArrows,
  buyArrows,
  useArrow,
  scoreShotFor,
  claimTickets,
  endRound,
  _test: {
    sessions,
    VARP,
    RINGS,
    MISS,
    accuracy,
    scoreShot,
    xpFor,
    ticketsFor,
    scoreMessage,
    init,
    setAttackRoll: (roll) => {
      attackRollOverride = roll;
    },
    setRandom: (random) => {
      randomOverride = random;
    },
    reset: () => {
      sessions.clear();
      attackRollOverride = null;
      randomOverride = null;
    },
  },
});
