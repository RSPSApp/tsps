"use strict";

/**
 * Magical wheat: Push-through rolls the player's Strength for a fast, medium or slow push and
 * takes them two tiles through the wheat. Chances are the Wiki's (Mod Ash): first roll fast 0% at
 * 1 -> 39% at 99, then medium 4% at 1 -> 100% at 99, otherwise slow, linearly interpolated.
 * Strength XP is off by default since 1 March 2023 and is awarded only once Elnock's toggle has
 * turned it on: 4 for a fast push, 2 for a medium one and 0 for a slow one
 * (https://oldschool.runescape.wiki/w/Magical_wheat).
 *
 * Played as the rsprox database has it (1104 and 25 more): on the tick after reaching the wheat
 * the player is already on the far side, slides there from where they stood while walking through
 * it for 5, 7 or 9 ticks, and the animation is cleared when the slide ends. With the Wiki's tick
 * on reaching the wheat that is its 6, 8 and 10. The XP comes as the push starts. The two-tile
 * step assumes the wheat is one tile thick; a dense hedge simply takes another push.
 */
const Movement = require("./Movement.ImpetuousImpulses");
const TIERS = [
  { ticks: 5, animation: "ii_human_walk_thru_wheat_fast", xp: 4, message: "You use your strength to push through the wheat in the most efficient fashion." },
  { ticks: 7, animation: "ii_human_walk_thru_wheat_mid_speed", xp: 2, message: "You use your strength to push through the wheat." },
  { ticks: 9, animation: "ii_human_walk_thru_wheat_slowly", xp: 0, message: "You push through the wheat. It's hard work, though." },
];
const FAST = TIERS[0];
const MEDIUM = TIERS[1];
const SLOW = TIERS[2];
const CYCLES_PER_TICK = 30;

/** Persisted: whether Elnock's toggle has Strength XP turned on. Off by default since March 2023. */
const WHEAT_XP_ATTRIBUTE = "impetuous-impulses:wheat-xp";
const WHEAT_XP_OFF = 11766;

let core;
/** player -> the task that ends their push */
const pushes = new Map();

function init(api) {
  core = api.core;
}

const clampLevel = (level) => Math.max(1, Math.min(99, level));
const fastChance = (level) => 0.39 * (clampLevel(level) - 1) / 98;
const mediumChance = (level) => 0.04 + 0.96 * (clampLevel(level) - 1) / 98;

function rollTier(level, random = Math.random) {
  if (random() < fastChance(level)) return FAST;
  if (random() < mediumChance(level)) return MEDIUM;
  return SLOW;
}

/** Two tiles from the player through the wheat, along the dominant axis to the object. */
function destination(from, object) {
  const at = object.getLocation();
  const dx = at.getX() - from.getX();
  const dy = at.getY() - from.getY();
  if (dx === 0 && dy === 0) return null;
  const stepX = Math.abs(dx) >= Math.abs(dy) ? Math.sign(dx) * 2 : 0;
  const stepY = stepX === 0 ? Math.sign(dy) * 2 : 0;
  return new core.Location(from.getX() + stepX, from.getY() + stepY, from.getZ());
}

/** ForceMovement's facing index: 0 north, 1 east, 2 south, 3 west. */
const facing = (dx, dy) => (dx > 0 ? 1 : dx < 0 ? 3 : dy > 0 ? 0 : 2);

function pushThrough({ player, object, random = Math.random }) {
  const movement = player.getMovementQueue();
  if (!Movement.canStart(player)) return true;
  const from = player.getLocation().clone();
  const to = destination(from, object);
  if (!to) return true;
  const tier = rollTier(player.getSkillManager().getCurrentLevel(core.Skill.STRENGTH), random);
  const animation = core.CacheDefinitions.getSeqId(tier.animation);
  const dx = to.getX() - from.getX();
  const dy = to.getY() - from.getY();
  const slide = new core.ForceMovement(from, new core.Location(dx, dy, 0), 0, tier.ticks * CYCLES_PER_TICK,
    facing(dx, dy), animation);
  movement.setBlockMovement(true).reset();
  player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, tier.message);
  player.moveTo(to.clone());
  player.performAnimation(new core.Animation(animation));
  player.setForceMovement(slide);
  if (tier.xp > 0 && xpEnabled(player)) player.getSkillManager().addExperience(core.Skill.STRENGTH, tier.xp);
  const task = holdForSlide(player, to, slide, tier.ticks);
  pushes.set(player, task);
  core.TaskManager.submit(task);
  return true;
}

/** Holds the player until the slide is over, then clears its animation. */
function holdForSlide(player, to, slide, ticks) {
  let tick = 0;
  return new (class extends core.Task {
    constructor() { super(1, player, false); this.hold = Movement.hold(player, this, slide); }
    execute() {
      tick++;
      // The slide goes out once; the client plays it through on its own.
      if (player.getForceMovement() === slide) player.setForceMovement(null);
      // Dead, or teleported away mid-push: whatever moved them owns the animation now.
      if (!this.hold.current() || !player.getLocation().equals(to)) {
        this.stop();
        return;
      }
      if (tick === 1) this.hold.beginBusy();
      if (tick < ticks) return;
      player.performAnimation(new core.Animation(-1));
      this.stop();
    }
    stop() {
      if (pushes.get(player) === this) {
        pushes.delete(player);
        this.hold.release();
      }
      super.stop();
    }
  })();
}

/** Whether Elnock's toggle has Strength XP turned on for this player. */
const xpEnabled = (player) => player.getAttribute(WHEAT_XP_ATTRIBUTE) === true;

// The client stores the inverse of the preference, including on the initial login snapshot.
function syncWheatXp({ player }) {
  const sender = player.getPacketSender();
  const off = Number(!xpEnabled(player));
  if (sender.getVarbit(WHEAT_XP_OFF) !== off) sender.sendVarbit(WHEAT_XP_OFF, off);
}

function setXpEnabled(player, enabled) {
  player.setAttribute(WHEAT_XP_ATTRIBUTE, enabled === true);
  syncWheatXp({ player });
}

/** Leaving Puro-Puro or logging out mid-push. */
function cancel(player) {
  pushes.get(player)?.stop();
}

function registerWheat(api) {
  init(api);
  api.persistAttribute(WHEAT_XP_ATTRIBUTE, false);
  api.onPlayerLogin(syncWheatXp);
  api.onObjectInteraction("Magical wheat", { "Push-through": pushThrough });
}

module.exports = registerWheat;
Object.assign(module.exports, {
  init, TIERS, fastChance, mediumChance, rollTier, pushThrough, cancel, pushes,
  WHEAT_XP_ATTRIBUTE, xpEnabled, setXpEnabled,
  _test: { fastChance, mediumChance, rollTier, pushThrough, cancel, pushes, xpEnabled, setXpEnabled },
});
