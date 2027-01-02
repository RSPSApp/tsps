"use strict";

/**
 * Mining a crashed star.
 *
 * Captures: the player turns and swings, and a tick later "You swing your pick at the star."
 * (spam) with the pickaxe's noreachforward swing (human_mining_infernal_pickaxe_noreachforward,
 * rsprox capture 3142). Each attempt replays the swing; the first is the pickaxe's interval after
 * it, and dragon, infernal and crystal pickaxes sometimes roll a tick early (Mining plugin,
 * "mining:roll-interval"). A successful attempt gives stardust with synth sound 3600. Mine sets
 * star_last_mined_size and star_time_since_landed (ticks since the star landed), and Prospect the
 * time again. The first player to mine a newly landed star gets a message box instead
 * ("Congratulations! You were the first person to find this star! ...", jingle 287) and
 * star_bonus_dust set to 300; each later success then gives one extra stardust and counts it down,
 * with a game message every 50 ("Your star discovery bonus will grant you another N star dust
 * before it runs out.") and "<col=ff3045>Your star discovery bonus has been used up." at 0.
 *
 * Wiki: the layer needs Mining level size x 10; each attempt first rolls the uncut gem table
 * (1/256, 1/64.2 with a charged glory), otherwise rolls stardust at 29% (level 1) to 46% (level
 * 99), 32 Mining xp per success (16 on free-to-play worlds), any star size.
 */

const { gone } = require("../../world/ScopedTalks");
const { modalPause } = require("../SkillActions");
const Common = require("./Common.ShootingStars");
const Star = require("./Star.ShootingStars");
const Rewards = require("./Rewards.ShootingStars");
const Noticeboard = require("./Noticeboard.ShootingStars");

const { DATA, world } = Common;
const BONUS_USED_UP = "<col=ff3045>Your star discovery bonus has been used up.";
const SWING_MESSAGE = "You swing your pick at the star.";
/** Both are message boxes (Wiki, Transcript:Crashed Star). */
const NO_PICKAXE = "You need a pickaxe to mine this star. You do not have a pickaxe which you have the Mining level to use.";
const levelMessage = (level) => `You need a Mining level of ${level} to mine this star.`;

/** player -> { star, pickaxe, swingTick, nextAttemptTick, animation, and where the mining started (`stayed`) } */
const sessions = new Map();
const swingAnimations = new Map();

function discoveryMessage(bonus) {
  return `Congratulations! You were the first person to find this star! Your star dust gain will be doubled for the next ${bonus} dust you mine!`;
}

function bonusLeftMessage(left) {
  return `Your star discovery bonus will grant you another ${left} star dust before it runs out.`;
}

/** The star's swing: the pickaxe's human_mining_<key>_pickaxe_noreachforward, else its own. */
function swingAnimation(pickaxe) {
  if (!pickaxe.key) return pickaxe.animation;
  const sequence = `human_mining_${pickaxe.key}_pickaxe_noreachforward`;
  if (!swingAnimations.has(sequence)) {
    const id = Common.core.CacheDefinitions.getSeqId(sequence);
    swingAnimations.set(sequence, id == null ? pickaxe.animation : new Common.core.Animation(id));
  }
  return swingAnimations.get(sequence);
}

function levelRequired(star) {
  return star.size * 10;
}

/** Stardust chance in percent: 29% at level 1 to 46% at level 99, the same for every size. */
function dustChance(level) {
  const { chanceAtLevel1, chanceAtLevel99 } = DATA.mining;
  const clamped = Math.max(1, Math.min(99, level));
  return chanceAtLevel1 + ((chanceAtLevel99 - chanceAtLevel1) * (clamped - 1)) / 98;
}

function stop(player, resetAnimation = true) {
  const session = sessions.get(player);
  if (!session) return;
  sessions.delete(player);
  // A teleport, emote or another skill may already have replaced even the same sequence.
  if (resetAnimation && session.animation !== undefined && session.animation === player.getAnimationGeneration()) {
    player.performAnimation(Common.core.Animation.DEFAULT_RESET_ANIMATION);
  }
}

function stopAll(star, resetAnimation) {
  for (const [player, session] of sessions) {
    if (session.star === star) stop(player, resetAnimation);
  }
}

function playersOf(star) {
  return [...sessions].filter(([, session]) => session.star === star).map(([player]) => player);
}

function isMined(star) {
  for (const [player, session] of sessions) {
    if (session.star === star && !player.inBusyModal()) return true;
  }
  return false;
}

/** The first Mine on a newly landed star: the discovery, before any mining (captures). */
function discover(player, star) {
  star.discoveredBy = player.getDisplayName();
  Common.sendLastMined(player, star);
  Common.markMined(player);
  Common.setBonusDust(player, DATA.mining.bonusDust);
  player.getPacketSender().sendJingle(DATA.jingles.discovery, 0);
  Common.mesbox(player, discoveryMessage(DATA.mining.bonusDust));
  Noticeboard.discovered(player, star);
}

function unavailable(player) {
  return gone(player) || player.isLeavingWorld?.() || Common.core.Server.isShuttingDown()
    || player.isLocked() || player.getMovementQueue().isMovementBlocked();
}

/** Resolve against the current layer, not just its south-west coordinates. */
function target(event) {
  const { player, location, objectId } = event;
  const star = world.star;
  if (!Star.isLanded(star) || location?.x !== star.x || location.y !== star.y || location.z !== star.z) return null;
  if (event.object && event.object !== star.object) return null;
  if (objectId != null && objectId !== star.object.getId()) return null;
  if (player.getPrivateArea() !== star.object.getPrivateArea() || !Common.isNextToStar(player, star)) return null;
  if (unavailable(player)) return null;
  if (player.getMovementQueue().size() > 0) return null;
  return star;
}

function animate(player, session) {
  const generation = player.getAnimationGeneration();
  player.performAnimation(swingAnimation(session.pickaxe));
  const accepted = player.getAnimationGeneration();
  if (accepted !== generation) session.animation = accepted;
}

function hasSpace(player, amount = Common.bonusDust(player) > 0 ? 2 : 1) {
  const dust = new Common.core.Item(Common.core.ItemIdentifiers.STARDUST, amount);
  return amount > 0 && player.getInventory().getAddableAmount(dust) === amount;
}

function startMining(player, star) {
  const pickaxe = Common.bestPickaxe(player);
  const required = levelRequired(star);
  const level = player.getSkillManager().getCurrentLevel(Common.core.Skill.MINING);
  const space = hasSpace(player);
  if (pickaxe && level >= required && space) Common.markMined(player);
  Common.sendLastMined(player, star);
  if (!pickaxe) {
    Common.mesbox(player, NO_PICKAXE);
    return;
  }
  if (level < required) {
    Common.mesbox(player, levelMessage(required));
    return;
  }
  if (!space) {
    player.getInventory().full();
    return;
  }
  const session = {
    star,
    pickaxe,
    swingTick: world.tick + 1,
    nextAttemptTick: Infinity,
    origin: player.getLocation().clone(),
    teleport: player.getTeleportSerial(),
    cast: player.getTeleportStarts(),
    force: player.getForceMovementGeneration(),
    block: player.getMovementQueue().getBlockMovementGeneration(),
  };
  sessions.set(player, session);
  // 67d97e4c t6102-6103: two consecutive swings, only the second starts the roll timer.
  player.forcePositionToFace(Common.starCentre(star));
  animate(player, session);
}

/** The tick after the click: the swing line and animation, then the first attempt one interval on. */
function swing(player, session) {
  session.swingTick = undefined;
  // A restart after a busy modal swings without the line or the size/time varbit (rsprox 227/00562 t179).
  const silent = session.silentSwing === true;
  session.silentSwing = false;
  if (!silent) {
    Common.sendTimeSinceLanded(player, session.star);
    player.getPacketSender().sendTypedMessage(Common.core.ChatType.SPAM, SWING_MESSAGE);
  }
  player.forcePositionToFace(Common.starCentre(session.star));
  animate(player, session);
  session.nextAttemptTick = world.tick + Common.rollInterval(session.pickaxe);
}

function mine(event) {
  const { player } = event;
  const star = target(event);
  if (!star) return false;
  event.handled = true;
  stop(player);
  if (star.discoveredBy == null) {
    discover(player, star);
    return;
  }
  // The layer timer counts this tick even if the level check below fails (Wiki).
  star.pokedTick = world.tick;
  startMining(player, star);
}

function countDownBonus(player) {
  const left = Common.bonusDust(player) - 1;
  Common.setBonusDust(player, left);
  if (left <= 0) player.sendMessage(BONUS_USED_UP);
  else if (left % DATA.mining.bonusMessageEvery === 0) player.sendMessage(bonusLeftMessage(left));
}

function giveDust(player, star) {
  const { core } = Common;
  const bonus = Common.bonusDust(player) > 0;
  const award = { player, minigame: "shooting-stars", points: bonus ? 2 : 1 };
  Common.api.emitCustomEvent("minigame:points", award);
  if (!hasSpace(player, award.points)) {
    player.getInventory().full();
    stop(player);
    return;
  }
  player.getInventory().adds(core.ItemIdentifiers.STARDUST, award.points);
  // Each stardust counts in tracking_ore_mined, which Mining owns (237/01101: +4 for four).
  Common.api.emitCustomEvent("mining:count-ore", { player, amount: award.points });
  player.getPacketSender().sendSound(DATA.sounds.dust, 1, 0);
  const base = Common.isMembersWorld() ? DATA.mining.xp : DATA.mining.freeToPlayXp;
  // The prospector outfit raises it ("mining:xp-multiplier"; the Wiki gives 32.8 for 32 with the full kit).
  const xp = { player, multiplier: 1 };
  Common.api.emitCustomEvent("mining:xp-multiplier", xp);
  player.getSkillManager().addExperiences(core.Skill.MINING, base * xp.multiplier);
  if (bonus) countDownBonus(player);
  Common.api.emitCustomEvent("mining:success", { player, skill: core.Skill.MINING, petBase: DATA.mining.petBase });
  // `shooting-stars:mined` { player, size }: stardust mined from a star of that size (the league's "Mine a
  // Shooting Star", and "Mine a Shooting Star which is either size 8 or 9").
  Common.api.emitCustomEvent("shooting-stars:mined", { player, size: star?.size ?? null });
}

function attempt(player, session, random) {
  animate(player, session);
  if (Rewards.rollGemTable(player, random)) return;
  if (random() * 100 < dustChance(Common.rollMiningLevel(player))) giveDust(player, session.star);
}

/** Moving beside the same layer or teleporting straight back still ends the original action. */
function stayed(player, session) {
  const queue = player.getMovementQueue();
  return queue.size() === 0
    && queue.getBlockMovementGeneration() === session.block
    && player.getForceMovementGeneration() === session.force
    && player.getTeleportSerial() === session.teleport
    && player.getTeleportStarts() === session.cast
    && session.origin.equals(player.getLocation())
    && player.getPrivateArea() === session.star.object.getPrivateArea();
}

function stillMining(player, session) {
  const { star } = session;
  if (unavailable(player) || world.star !== star || !Star.isLanded(star)) return false;
  if (!stayed(player, session)) return false;
  const pickaxe = Common.bestPickaxe(player);
  if (!pickaxe) return false;
  if (player.getSkillManager().getCurrentLevel(Common.core.Skill.MINING) < levelRequired(star)) return false;
  session.pickaxe = pickaxe;
  return true;
}

/** Retire stale miners before Star.tick can advance or finish a layer on their behalf. */
function prune() {
  for (const [player, session] of sessions) {
    if (!stillMining(player, session)) {
      stop(player);
      continue;
    }
    if (!hasSpace(player)) {
      player.getInventory().full();
      stop(player);
    }
  }
}

/** Expire interrupted sessions first. A layer transition in turn retires its miners before any rolls. */
function tick(random = Math.random) {
  prune();
  if (world.star) Star.tick(world.star);
  for (const [player, session] of sessions) {
    // A busy modal holds the mining, then it starts over: the swing animation next tick (no line),
    // the first roll an interval after (rsprox 227/00562 t153-182; SkillActions.modalPause).
    const pause = modalPause(session, player);
    if (pause === "paused") continue;
    if (pause === "restart") {
      session.swingTick = world.tick + 1;
      session.silentSwing = true;
      session.nextAttemptTick = Infinity;
      continue;
    }
    if (session.swingTick !== undefined) {
      if (world.tick >= session.swingTick) swing(player, session);
      continue;
    }
    if (world.tick < session.nextAttemptTick) continue;
    session.nextAttemptTick = world.tick + Common.rollInterval(session.pickaxe);
    attempt(player, session, random);
  }
}

function forget({ player }) {
  stop(player, false);
}

/** An inventory action or an attack (auto-retaliate too) replaces the mining, as at a rock. */
function interrupt({ player }) {
  stop(player);
}

/** What a click is on: an option of an object or NPC, or an item used on one. Null for any other click. */
function clickTarget(player, packet) {
  switch (packet.type) {
    case "object_option": return { kind: "loc", id: packet.id, x: packet.x, y: packet.y };
    case "npc_option": return { kind: "npc", id: packet.index };
  }
  // An item that has left its slot makes no use (UseItemPacketListener).
  if (player.getInventory().getItems()[packet.slot]?.getId() !== packet.itemId) return null;
  switch (packet.type) {
    case "item_on_object": return { kind: "loc", id: packet.objectId, x: packet.x, y: packet.y };
    case "item_on_npc": return { kind: "npc", id: packet.targetIndex };
    case "inventory_use_on": return ["loc", "npc"].includes(packet.target.kind) ? packet.target : null;
    default: return null;
  }
}

/** It still stands: a click on a rock that has just been mined out does nothing (ObjectActionPacketListener). */
function stillThere(player, { kind, id, x, y }) {
  const { World, MapObjects, Location } = Common.core;
  if (kind === "npc") return World.getNpcs().get(id) != null;
  return MapObjects.getPrivateArea(player, id, new Location(x, y, player.getLocation().getZ())) != null;
}

/**
 * A click on another object or NPC replaces the mining, even one that needs no step. No animation reset comes
 * between the star's swing and the coal rock's (67d97e4c t6106-6107). Other item clicks: `interrupt`.
 */
function clickedElsewhere({ player, packet }) {
  const star = sessions.get(player)?.star;
  if (!star) return;
  const clicked = clickTarget(player, packet);
  // The star's own options stop or restart the mining when they are carried out.
  if (!clicked || (clicked.kind === "loc" && clicked.x === star.x && clicked.y === star.y)) return;
  if (stillThere(player, clicked)) stop(player, false);
}

function attach(api) {
  Object.assign(Star.miners, { isMined, playersOf, stopAll });
  api.onObjectInteraction("Crashed Star", { Mine: mine });
  api.onPlayerDisconnect(forget);
  api.onPlayerLogout(forget);
  api.onCustomEvent("player:interaction-cleared", interrupt);
  api.onCustomEvent("player:world-input", clickedElsewhere);
  // An accepted emote replaces the mining and keeps its own animation, as at a rock.
  api.onCustomEvent("player:emote", forget);
}

module.exports = attach;
Object.assign(module.exports, {
  sessions,
  target,
  mine,
  tick,
  stop,
  stopAll,
  isMined,
  playersOf,
  dustChance,
  levelRequired,
  discoveryMessage,
  bonusLeftMessage,
  swingAnimation,
  BONUS_USED_UP,
  SWING_MESSAGE,
});
