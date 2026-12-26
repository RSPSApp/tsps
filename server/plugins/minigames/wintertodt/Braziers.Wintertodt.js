"use strict";

/**
 * The braziers: lighting, fixing and feeding.
 *
 * Wiki ("Brazier", "Wintertodt"):
 * - Light: a tinderbox or bruma torch (carried or worn), 25 points and 6x Firemaking level XP.
 *   It can't be lit while its pyromancer is down. Everyone who starts lighting before the
 *   brazier changes gets the full reward.
 * - Fix: a hammer, 25 points and 4x Construction level XP for players who own a house.
 * - Feed: a root is 10 points and 3x Firemaking XP, kindling 25 and 3.8x.
 * The pyromancer outfit raises the Firemaking XP of lighting and feeding ("firemaking:xp-multiplier"):
 * the Wiki's Pyromancer outfit page lists no exclusion for Wintertodt, only for shade remains and
 * Dorgesh-Kaan lamps.
 * Captures (recordings 3254, 3262): lighting with a bruma torch is anim 7174 on the click and
 * lights 3 ticks later with synth 2596 ("You light the brazier."). Clicking Light again meanwhile only
 * says so: it still lights 3 ticks after the first click (rsprox.com f74b0af3@878). Fixing is anim 3676
 * and synth 930 on the click, fixed 3 ticks later ("You fix the brazier.", e6ecb2e2@5041-5044). Feeding
 * is anim 832 with synth 2596 (delay 15) on the click; every 3 ticks one item burns with synth 2596,
 * and the animation starts again while fuel is left, or "You have run out of bruma roots." on that same
 * tick. A player who walks up starts the motion the tick after the last step, and all three count their
 * 3 ticks from that step (f74b0af3@200-203 feeding, @2384-2387 lighting, e6ecb2e2@4777-4780 fixing).
 * Near-Reality: the tinderbox anim (733).
 */

const Shared = require("./Shared.Wintertodt");
const SkillActions = require("../../skills/SkillActions");
const Round = require("./Round.Wintertodt");
const Corners = require("./Corners.Wintertodt");
const CombatAchievements = require("./CombatAchievements.Wintertodt");

const LIGHT_TICKS = 3;
const FIX_TICKS = 3;
const FEED_TICKS = 3;
/** The feed animation's synth plays partway through it (client cycles). */
const FEED_SOUND_DELAY = 15;
const POINTS = { LIGHT: 25, FIX: 25, ROOT: 10, KINDLING: 25 };
const XP = { LIGHT: 6, FIX: 4, ROOT: 3, KINDLING: 3.8 };
/** The house's location varbit; 0 means no house (Construction). */
const VARBIT_HOUSE_LOCATION = 2187;
const BRAZIER_IDS = [Shared.OBJECT.BRAZIER_UNLIT, Shared.OBJECT.BRAZIER_BROKEN, Shared.OBJECT.BRAZIER_LIT];
const BRAZIER_SIZE = 3;

const approachTiles = new Map();

/** The open tiles beside a brazier's 3x3, on any side (corners excluded). */
function approachesOf(index) {
  if (approachTiles.has(index)) return approachTiles.get(index);
  const { RegionManager } = Shared.core();
  const { x: bx, y: by } = Corners.corner(index).corner.brazier;
  const tiles = [];
  for (let x = bx - 1; x <= bx + BRAZIER_SIZE; x++) {
    for (let y = by - 1; y <= by + BRAZIER_SIZE; y++) {
      const sideX = x === bx - 1 || x === bx + BRAZIER_SIZE;
      const sideY = y === by - 1 || y === by + BRAZIER_SIZE;
      if (sideX === sideY) continue;
      if ((RegionManager.getClipping(x, y, 0, null) & RegionManager.BLOCKED_MASK) === 0) tiles.push({ x, y });
    }
  }
  approachTiles.set(index, tiles);
  return tiles;
}

function routeToBrazier(event) {
  if (!BRAZIER_IDS.includes(event.objectId)) return;
  const location = event.object?.getLocation?.();
  const index = location ? Corners.indexOfBrazier(location) : -1;
  if (index < 0) return;
  const { x: sx, y: sy } = event.sourceLocation;
  let best = null;
  let bestDistance = Infinity;
  for (const tile of approachesOf(index)) {
    const distance = Math.max(Math.abs(tile.x - sx), Math.abs(tile.y - sy)) * 100 + Math.hypot(tile.x - sx, tile.y - sy);
    if (distance < bestDistance) {
      best = tile;
      bestDistance = distance;
    }
  }
  if (best) event.destination = { x: best.x, y: best.y, z: 0 };
}

/** The corner whose brazier was clicked; -1 for any other brazier in the world. */
function cornerOf(event) {
  const location = event.object?.getLocation?.();
  return location ? Corners.indexOfBrazier(location) : -1;
}

function quiet(player) {
  if (Round.isActive()) return false;
  player.sendMessage("There's no need to do that at this time.");
  return true;
}

function hasTorch(player) {
  return Shared.hasItem(player, Shared.ITEM.BRUMA_TORCH) || Shared.hasItem(player, Shared.ITEM.BRUMA_TORCH_OFFHAND);
}

/** Ticks already spent when the action starts: the core runs the click the tick after the last step. */
function ticksSinceArrival(player) {
  return player.getMovementQueue().didMovePreviousCycle() ? 1 : 0;
}

// ------------------------------------------------------------------ light

function light(event) {
  const { player } = event;
  const index = cornerOf(event);
  if (index < 0) return false;
  if (quiet(player)) return true;
  if (Shared.actionOf(player) === `light:${index}`) {
    player.sendMessage("You're already lighting the brazier.");
    return true;
  }
  const c = Corners.corner(index);
  if (c.brazier === Shared.BRAZIER.BROKEN) {
    player.sendMessage("Fix the brazier before lighting it.");
    return true;
  }
  if (c.brazier === Shared.BRAZIER.LIT) return feed(event);
  if (!c.pyromancerHealthy) {
    player.sendMessage("Heal the Pyromancer before lighting the brazier.");
    return true;
  }
  const torch = hasTorch(player);
  if (!torch && !player.getInventory().contains(Shared.ITEM.TINDERBOX)) {
    player.sendMessage("You need a tinderbox or bruma torch to light that brazier.");
    return true;
  }
  // Content may pace the lighting ("skills:action-interval", a league relic's 2 ticks).
  const lightTicks = SkillActions.actionInterval(Shared.api(), player, Shared.core().Skill.FIREMAKING, "brazier", LIGHT_TICKS);
  const spent = ticksSinceArrival(player);
  Shared.startAction(player, `light:${index}`, (ticks) => {
    if (ticks + spent < lightTicks) return true;
    finishLighting(player, index);
    return false;
  });
  Shared.animate(player, torch ? Shared.ANIM.LIGHT_TORCH : Shared.ANIM.LIGHT_TINDERBOX);
  return true;
}

/** Firemaking XP at `perLevel` times the player's level, with the pyromancer outfit's bonus. */
function firemakingXp(player, perLevel) {
  const request = { player, multiplier: 1 };
  Shared.api().emitCustomEvent("firemaking:xp-multiplier", request);
  return perLevel * Shared.level(player, "FIREMAKING") * request.multiplier;
}

function finishLighting(player, index) {
  const c = Corners.corner(index);
  if (!Round.isActive() || c.brazier === Shared.BRAZIER.BROKEN || !c.pyromancerHealthy || c.pyromancerFalling) return;
  if (c.brazier === Shared.BRAZIER.UNLIT) {
    Corners.setBrazier(index, Shared.BRAZIER.LIT);
    Round.broadcast();
  }
  Shared.sound(player, Shared.SOUND.FIRE);
  player.sendMessage("You light the brazier.");
  Round.addPoints(player, POINTS.LIGHT);
  // No outfit bonus on lighting: rsprox_transcripts/233/03254.txt (tick 450, the full pyromancer outfit worn, 99
  // Firemaking) and 03262 (tick 144) give exactly 6 x 99 = 594; the kindling fed in the same outfit gets it (386).
  Shared.addXp(player, "FIREMAKING", XP.LIGHT * Shared.level(player, "FIREMAKING"));
}

// ------------------------------------------------------------------ fix

function hasHammer(player) {
  const I = Shared.core().ItemIdentifiers;
  return [I.HAMMER, I.IMCANDO_HAMMER, I.IMCANDO_HAMMER_OFF_HAND_].some(id => Shared.hasItem(player, id));
}

function fix(event) {
  const { player } = event;
  const index = cornerOf(event);
  if (index < 0) return false;
  if (quiet(player)) return true;
  if (Corners.corner(index).brazier !== Shared.BRAZIER.BROKEN) return true;
  if (!hasHammer(player)) {
    player.sendMessage("You need a hammer to fix this brazier.");
    return true;
  }
  const spent = ticksSinceArrival(player);
  Shared.startAction(player, "fix", (ticks) => {
    if (ticks + spent < FIX_TICKS) return true;
    finishFixing(player, index);
    return false;
  });
  Shared.animate(player, Shared.ANIM.FIX);
  Shared.sound(player, Shared.SOUND.FIX);
  return true;
}

function finishFixing(player, index) {
  const c = Corners.corner(index);
  if (!Round.isActive() || c.brazier === Shared.BRAZIER.LIT) return;
  if (c.brazier === Shared.BRAZIER.BROKEN) {
    Corners.setBrazier(index, Shared.BRAZIER.UNLIT);
    Round.broadcast();
    CombatAchievements.fixedBrokenBrazier(player);
  }
  player.sendMessage("You fix the brazier.");
  Round.addPoints(player, POINTS.FIX);
  if (player.getPacketSender().getVarbit(VARBIT_HOUSE_LOCATION) > 0) {
    Shared.addXp(player, "CONSTRUCTION", XP.FIX * Shared.level(player, "CONSTRUCTION"));
  }
}

// ------------------------------------------------------------------ feed

function fuelOf(player) {
  const inventory = player.getInventory();
  if (inventory.contains(Shared.ITEM.BRUMA_KINDLING)) return Shared.ITEM.BRUMA_KINDLING;
  if (inventory.contains(Shared.ITEM.BRUMA_ROOT)) return Shared.ITEM.BRUMA_ROOT;
  return -1;
}

/** The feeding motion; the item it carries burns at the end of it. */
function startFeeding(player) {
  Shared.animate(player, Shared.ANIM.FEED);
  Shared.sound(player, Shared.SOUND.FIRE, FEED_SOUND_DELAY);
}

/** Burns one root or kindling; false when that was the last, or there was none. */
function feedOne(player) {
  const fuel = fuelOf(player);
  if (fuel < 0) {
    player.sendMessage("You have run out of bruma roots.");
    return false;
  }
  const kindling = fuel === Shared.ITEM.BRUMA_KINDLING;
  player.getInventory().delete(fuel, 1);
  player.getInventory().refreshItems();
  Shared.sound(player, Shared.SOUND.FIRE);
  Round.addPoints(player, kindling ? POINTS.KINDLING : POINTS.ROOT);
  Shared.addXp(player, "FIREMAKING", firemakingXp(player, kindling ? XP.KINDLING : XP.ROOT));
  if (fuelOf(player) < 0) {
    player.sendMessage("You have run out of bruma roots.");
    return false;
  }
  startFeeding(player);
  return true;
}

function feed(event) {
  const { player } = event;
  const index = cornerOf(event);
  if (index < 0) return false;
  if (!Round.isActive()) {
    // rsprox_transcripts/233/03262: spam.
    Shared.spam(player, "There's no use for bruma roots at this time.");
    return true;
  }
  if (Corners.corner(index).brazier !== Shared.BRAZIER.LIT) return true;
  if (fuelOf(player) < 0) {
    player.sendMessage("You have run out of bruma roots.");
    return true;
  }
  const spent = ticksSinceArrival(player);
  Shared.startAction(player, `feed:${index}`, (ticks) => {
    if (!Round.isActive() || Corners.corner(index).brazier !== Shared.BRAZIER.LIT) return false;
    if ((ticks + spent) % FEED_TICKS !== 0) return true;
    return feedOne(player);
  });
  startFeeding(player);
  return true;
}

module.exports = function registerWintertodtBraziers(api) {
  api.onObjectRoute(routeToBrazier);
  api.onObjectInteraction(Shared.OBJECT.BRAZIER, { Light: light, Fix: fix });
  api.onObjectInteraction(Shared.OBJECT.BURNING_BRAZIER, { Feed: feed });
  for (const item of ["Tinderbox", "Bruma torch", "Bruma torch (off-hand)"]) {
    api.onItemOnObject(item, Shared.OBJECT.BRAZIER, light);
  }
  for (const item of ["Bruma root", "Bruma kindling"]) {
    api.onItemOnObject(item, Shared.OBJECT.BURNING_BRAZIER, feed);
  }
  for (const hammer of ["Hammer", "Imcando hammer", "Imcando hammer (off-hand)"]) {
    api.onItemOnObject(hammer, Shared.OBJECT.BRAZIER, fix);
  }
};

module.exports.BRAZIER_SIZE = BRAZIER_SIZE;
module.exports.light = light;
module.exports.fix = fix;
module.exports.feed = feed;
module.exports.routeToBrazier = routeToBrazier;
