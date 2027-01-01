"use strict";

/**
 * The Kelda hops patch in the Keldagrim palace garden, a hops patch of varbit 823 (0-3 weeds to raked, 4-7 growing, 8 grown), as
 * rsprox.com 3038ef54154c46ea9989051591be23bb and f0da29f3acf84751a16bf9cf54d3e906 have it:
 *
 * - Rake: a swing every four ticks, each after the first pulling a weed (varbit 823 a stage up, a weed, 4 Farming XP) and the last
 *   stopping the animation (f0da29f3 ticks 11497-11509). A swing can come up empty (3038ef54 ticks 2661-2669): not built, as
 *   Farming's own patches never miss either.
 * - The four seeds leave the pack with the dibbing; three ticks later they are planted, with a spam line and 9 XP (ticks
 *   11515-11518, 3038ef54 ticks 2675-2678).
 * - They grow a stage on each of the player's Farming growth ticks, five minutes apart, and are grown on the fourth: 15 to 20
 *   minutes, as the Wiki says (f0da29f3 ticks 11518, 11660, 12159, 12659, 13167; 3038ef54 ticks 2678, 2827, 3329, 3832, 4328).
 * - Harvest: the picking at once, and three ticks later the hops, the bare patch and 10 XP, with no message (f0da29f3 ticks
 *   13227-13230, 3038ef54 ticks 4556-4559). The weeds come back, one a growth tick (f0da29f3 ticks 13668 and 14169).
 *
 * Ours: raked weeds come back before the planting too, as every other patch's do; a full pack still rakes, the weed lost
 * (Farming's patches); a planting its player leaves is finished, XP and all, since the seeds are gone; a harvest one leaves is not.
 */
const createPlantGrowth = require("../PlantGrowth.Quests");
const { taken } = require("../../world/Landing");

const VARBIT_FARMING = 823; // forget_farming
const FARMING_ATTRIBUTE = "quest.forgettable_tale.farming";
/** When the seeds were planted, or the bare patch was last raked or harvested. */
const CLOCK_ATTRIBUTE = "quest.forgettable_tale.plant-time";

const PATCH_MULTILOC = 8877; // farming_hops_patch_keldagrim
const PATCH_TILES = [];
for (let x = 2853; x <= 2856; x++) for (let y = 10203; y <= 10206; y++) PATCH_TILES.push([x, y]);

const RAKED = 3, PLANTED = 4, GROWN = 8;
const GROWTH_MS = 5 * 60 * 1000;
const RAKE_PERIOD = 4, WORK_TICKS = 3;
const SEEDS = 4;
const PLANTING_LEVEL = 17; // Wiki, Forgettable Tale... rev 15413443. Boosts count at dibbing.
const XP = { RAKE: 4, PLANT: 9, HARVEST: 10 };
const SEQ = { RAKE: 2273, DIB: 2291, PICK: 2292 }; // farming_raking, farming_seed_dibbing, farming_picking
const SOUND = { RAKE: 2442, DIB: 2432, PICK: 2437 };

/**
 * `deps`: `mayUse(player)` once Rind has given leave and until the quest is over; `onPlanted(player)`, `onHarvested(player)`;
 * `roomFor(player, items)`; `inspect(player)` for the grown hops.
 */
module.exports = function createPatch(api, deps) {
  const { Animation, ChatType, CountdownTask, Flag, ItemIdentifiers, Location, MapObjects, Skill, TaskManager } = api.core;
  const RAKE = ItemIdentifiers.RAKE;
  /** Player -> what they are doing at the patch: { at, serial, finish }. */
  const work = new WeakMap();

  const farming = (player) => deps.numberAttribute(player, FARMING_ATTRIBUTE, GROWN);
  const since = (player) => deps.numberAttribute(player, CLOCK_ATTRIBUTE, Date.now());
  const holds = (player, itemId, amount = 1) => player.getInventory().getAmount(itemId) >= amount;

  // ------------------------------------------------------------------ the patch

  /** A varbit alone does not draw a multiloc again. */
  function redraw(player) {
    const sender = player.getPacketSender();
    for (const [x, y] of PATCH_TILES) {
      const object = MapObjects.get(PATCH_MULTILOC, new Location(x, y, 0), player.getPrivateArea());
      if (object) sender.sendObjectRemoval(object).sendObject(object);
    }
  }

  function send(player) {
    player.getPacketSender().sendVarbit(VARBIT_FARMING, farming(player));
  }

  function set(player, value) {
    player.setAttribute(FARMING_ATTRIBUTE, value);
    send(player);
    redraw(player);
  }

  /** The player's first growth tick after `at` and the time between them, on Farming's clock. Weeds keep its normal speed. */
  function clock(player, at, weeds) {
    const request = { player, at, weeds, nextAt: null, period: null };
    api.emitCustomEvent("farming:growth-clock", request);
    if (Number.isFinite(request.nextAt) && request.period > 0) return request;
    return { nextAt: (Math.floor(at / GROWTH_MS) + 1) * GROWTH_MS, period: GROWTH_MS };
  }

  /** The player's `n`th growth tick after `at`. */
  function growthTick(player, at, n) {
    const { nextAt, period } = clock(player, at, false);
    return nextAt + (n - 1) * period;
  }

  const growing = (value) => value >= PLANTED && value < GROWN;
  const weedsReturn = (value) => value > 0 && value <= RAKED;

  /** When the patch next changes; 0 for one that does not. */
  function dueAt(player) {
    const value = farming(player), at = since(player);
    if (!at) return 0;
    if (growing(value)) return growthTick(player, at, value - PLANTED + 1);
    return weedsReturn(value) ? clock(player, at, true).nextAt : 0;
  }

  /** Brings the patch up to now. */
  function settle(player) {
    const before = farming(player), now = Date.now();
    let value = before;
    for (let due = dueAt(player); due > 0 && due <= now; due = dueAt(player)) {
      value += growing(value) ? 1 : -1;
      player.setAttribute(FARMING_ATTRIBUTE, value);
      // The weeds' next tick counts from this one; the hops count theirs from the planting.
      if (weedsReturn(value) || value === 0) player.setAttribute(CLOCK_ATTRIBUTE, value ? due : 0);
    }
    if (value === before) return;
    set(player, value);
    if (value === GROWN) player.sendMessage("Perhaps I should take a look and see if my Kelda hops have grown...");
  }

  const growth = createPlantGrowth(api.core, { dueAt, grow: refresh });

  function login(player) {
    const value = farming(player), at = since(player);
    // A save between dibbing and the last frame has the paid crop but still has Rind's stage.
    if (value >= PLANTED && deps.mayUse(player)) deps.onPlanted(player);
    if (player.getAttribute(FARMING_ATTRIBUTE) != null) player.setAttribute(FARMING_ATTRIBUTE, value);
    if (growing(value) && !at) player.setAttribute(CLOCK_ATTRIBUTE, Date.now());
    else if (player.getAttribute(CLOCK_ATTRIBUTE) != null) player.setAttribute(CLOCK_ATTRIBUTE, at);
    refresh(player);
  }

  function refresh(player) {
    settle(player);
    growth.start(player);
  }

  // ------------------------------------------------------------------ the work

  const later = (ticks, run) => TaskManager.submit(new CountdownTask({}, ticks, run));
  const award = (player, xp) => player.getSkillManager().addExperiences(Skill.FARMING, xp);

  function act(player, seq, sound) {
    player.performAnimation(new Animation(seq));
    player.getPacketSender().sendSound(sound, 1, 0);
  }

  function begin(player, finish = null) {
    const job = { force: player.getForceMovementGeneration?.(), hold: player.getMovementQueue().getBlockMovementGeneration(),
      at: player.getLocation().clone(), serial: player.getTeleportSerial?.(), finish };
    work.set(player, job);
    return job;
  }

  function interrupted(player, job) {
    return player.isLeavingWorld?.() || player.getForceMovement?.() != null
      || player.getUpdateFlag().flagged(Flag.FORCED_MOVEMENT) || player.getForceMovementGeneration?.() !== job.force;
  }

  // A forced move may start and stop between swings. Retire only the unpaid job that saw it.
  function afterWork(player, job, ticks, run) {
    const task = new CountdownTask({}, ticks, run);
    task.onTick = () => {
      if (task.isRunning() && work.get(player) === job && interrupted(player, job)) work.delete(player);
    };
    TaskManager.submit(task);
  }

  /** Whether the player is still at it: there, alive, in no forced move, and not at something else since. A window takes nothing from it. */
  function atWork(player, job) {
    const movement = player.getMovementQueue();
    return !movement.isMovementBlocked() && movement.getBlockMovementGeneration() === job.hold
      && work.get(player) === job && player.isRegistered?.() !== false && !taken(player) && !interrupted(player, job)
      && player.getTeleportSerial?.() === job.serial && player.getLocation().equals(job.at);
  }

  function rake(player) {
    if (farming(player) >= RAKED) return player.sendMessage("The patch is already clear.");
    if (!holds(player, RAKE)) return player.sendMessage("You need a rake to weed a farming patch.");
    const job = begin(player);
    later(1, () => swing(player, job));
  }

  function swing(player, job) {
    if (!atWork(player, job) || !deps.mayUse(player) || !holds(player, RAKE)) return;
    act(player, SEQ.RAKE, SOUND.RAKE);
    afterWork(player, job, RAKE_PERIOD, () => pullWeed(player, job));
  }

  function pullWeed(player, job) {
    if (!atWork(player, job) || !deps.mayUse(player) || !holds(player, RAKE) || farming(player) >= RAKED) return;
    const value = farming(player) + 1;
    player.setAttribute(CLOCK_ATTRIBUTE, Date.now());
    set(player, value);
    if (!player.getInventory().isFull()) player.getInventory().adds(ItemIdentifiers.WEEDS, 1);
    award(player, XP.RAKE);
    growth.start(player);
    if (value < RAKED) return swing(player, job);
    work.delete(player);
    player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
  }

  function plant(player) {
    const value = farming(player);
    if (value >= PLANTED || work.get(player)?.finish) return;
    if (value < RAKED) return player.sendMessage("This patch needs weeding first.");
    if (!holds(player, ItemIdentifiers.KELDA_SEED, SEEDS)) return player.sendMessage(`You need ${SEEDS} seeds to plant this crop.`);
    const tool = { player, allowed: false };
    api.emitCustomEvent("farming:require-dibber", tool);
    if (!tool.allowed) return;
    if (player.getSkillManager().getCurrentLevel(Skill.FARMING) < PLANTING_LEVEL) {
      return player.sendMessage(`You need level ${PLANTING_LEVEL} Farming to plant that.`);
    }
    player.getInventory().deleteNumber(ItemIdentifiers.KELDA_SEED, SEEDS);
    // Save the crop with the debit. Keep the last frame, message and XP on the third tick.
    growth.stop(player);
    player.setAttribute(FARMING_ATTRIBUTE, PLANTED);
    player.setAttribute(CLOCK_ATTRIBUTE, Date.now());
    act(player, SEQ.DIB, SOUND.DIB);
    const job = begin(player, () => {
      if (job.settled) return;
      job.settled = true;
      player.setAttribute(CLOCK_ATTRIBUTE, Date.now());
      deps.onPlanted(player);
      growth.start(player);
    });
    job.reward = () => {
      if (job.rewarded) return;
      job.rewarded = true;
      award(player, XP.PLANT);
    };
    later(WORK_TICKS, () => {
      if (work.get(player) !== job) return; // finished as they logged out
      job.finish();
      work.delete(player);
      send(player);
      redraw(player);
      player.getPacketSender().sendTypedMessage(ChatType.SPAM, `You plant ${SEEDS} seeds in the hops patch.`);
      job.reward();
    });
  }

  function harvest(player) {
    if (work.get(player)?.harvesting) return;
    const hops = [[ItemIdentifiers.KELDA_HOPS, 1]];
    if (!deps.roomFor(player, hops)) return;
    act(player, SEQ.PICK, SOUND.PICK);
    const job = begin(player);
    job.harvesting = true;
    afterWork(player, job, WORK_TICKS, () => {
      const there = atWork(player, job);
      if (work.get(player) === job) work.delete(player);
      if (!there || farming(player) !== GROWN || !deps.mayUse(player) || !deps.roomFor(player, hops)) return;
      player.setAttribute(CLOCK_ATTRIBUTE, Date.now());
      set(player, RAKED);
      player.getInventory().adds(ItemIdentifiers.KELDA_HOPS, 1);
      deps.onHarvested(player);
      award(player, XP.HARVEST);
      growth.start(player);
    });
  }

  // ------------------------------------------------------------------ what the quest calls

  /** An option of the patch, for a player who may use it. A planting under way goes on. */
  function interact(player, option) {
    if (work.get(player)?.finish) return;
    settle(player);
    const value = farming(player);
    if (option === "Rake") return rake(player);
    if (option === "Harvest") {
      if (value === GROWN) harvest(player);
      return;
    }
    if (value === GROWN) deps.inspect(player);
    else player.sendMessage(value >= PLANTED ? "The kelda hops are still growing." : "The patch is empty.");
  }

  /** "player:world-input": a click elsewhere ends the raking and the picking; the seeds are already in the ground. */
  function clickedAway({ player, packet }) {
    if (packet?.objectId === PATCH_MULTILOC || (packet?.type === "object_option" && packet.id === PATCH_MULTILOC)) return;
    if (!work.get(player)?.finish) work.delete(player);
  }

  /** Before a save that the last frame would miss: the planting done and its XP given. */
  function settlePlanting(player) {
    const job = work.get(player);
    job?.finish?.();
    job?.reward?.();
  }

  function leave(player) {
    settlePlanting(player);
    work.delete(player);
    growth.stop(player);
  }

  /** "agent:advance-time": the patch as `ms` later. */
  function advance(player, ms) {
    const at = since(player);
    if (at > 0) player.setAttribute(CLOCK_ATTRIBUTE, Math.max(1, at - ms));
    refresh(player);
  }

  return { farming, growthTick, send, login, settlePlanting, interact, rake, plant, clickedAway, leave, advance };
};

Object.assign(module.exports, { FARMING_ATTRIBUTE, CLOCK_ATTRIBUTE });
