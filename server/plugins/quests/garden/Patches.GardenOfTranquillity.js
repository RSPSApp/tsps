/**
 * The nine palace patches of Garden of Tranquillity, as the revision 243 recording GardenOfTraquility has them:
 *
 * - Rake (op1) on a weedy patch: the rake swings a tick after arriving and every four ticks after; each swing
 *   after the first raises the patch's varbit (0 -> 3), gives a weed when there is room and 4 Farming XP, and the
 *   last stops the animation (ticks 185-200, 6039-6056). A full pack still rakes (ticks 196, 200).
 * - Unplanted, raked weeds grow back a stage a growth cycle (3 -> 2 -> 1 -> 0, ticks 678, 1197, 1695).
 * - Seeds on a raked patch (a seed dibber held, the sapling a spade; Wiki requirements): dibbing, the whole stack used, then 3 ticks later the patch at 4 and "You plant 4
 *   seeds in the ... patch." (spam) (ticks 5967-6183). The white tree's sapling pot is dug in and the pot
 *   comes back (ticks 6061-6063). The orchid pots take compost (0 -> 1) and then their seeds (1 -> 4), on the
 *   click's tick, without an animation (ticks 5920-5937).
 * - Planted patches grow a stage on each of the player's Farming growth ticks, all together: flowers to 7, the
 *   tree to 8 (ticks 6186, 6686, 7186, 7685). The clock is Farming's ("farming:growth-clock").
 * - Inspect (op2): Queen Ellamaria's "I want you to grow ... there." (ticks 5916-6177).
 */
const RAKE_SEQ = 2273; // farming_raking
const RAKE_SOUND = 2442; // farming_raking
const DIB_SEQ = 2291; // farming_seed_dibbing
const DIB_SOUND = 2432; // farming_dibbing
const DIG_SEQ = 830; // human_dig
const DIG_SOUND = 1470; // digspade
const RAKE_PERIOD = 4;
const RAKE_XP = 4;
const RAKED = 3;
const PLANTED = 4;
const PLANT_DELAY = 3;
const TICK_MS = 600;
const GROWTH_MS = 5 * 60 * 1000;

/** The patch's noun in the planting message (live's words). */
const PLANT_NOUNS = Object.freeze({
  delphinium: "delphinium", snowdrop: "snowdrop", vine: "grapevine",
  white_rose: "white rosebush", red_rose: "red rosebush", pink_rose: "pink rosebush",
});
const POT_NOUNS = Object.freeze({ pink_orchid: "pink orchid", yellow_orchid: "yellow orchid" });
/** The Inspect conditions of "starting-off-inspecting-the-plantpots", by patch. */
const INSPECT_TARGETS = Object.freeze({
  pink_orchid: "west-pot", yellow_orchid: "east-pot", delphinium: "delphinium", snowdrop: "snowdrop", vine: "vine",
  white_tree: "white-tree", pink_rose: "pink-rose", red_rose: "red-rose", white_rose: "white-rose",
});

module.exports = function createPatches(api, g) {
  const { core } = api;
  const { ItemIdentifiers: I, Animation, Skill, ChatType } = core;
  const POTS = new Set(["pink_orchid", "yellow_orchid"]);
  const COMPOST_NAMES = new Map([[I.COMPOST, "compost"], [I.SUPERCOMPOST, "supercompost"], [I.ULTRACOMPOST, "ultracompost"]]);
  /** player -> the rake in progress. */
  const raking = new WeakMap();
  /** player -> the task that wakes on the next growth tick. */
  const growthTasks = new WeakMap();

  const spam = (player, text) => player.getPacketSender().sendTypedMessage(ChatType.SPAM, text);
  const sound = (player, id) => player.getPacketSender().sendSound(id, 1, 0);
  const animate = (player, id) => player.performAnimation(new Animation(id));
  const later = (player, ticks, run) => core.TaskManager.submit(new core.CountdownTask(player, ticks, run));

  /** The player's first growth tick after `at`, and the time between them; without Farming, a plain five-minute grid. */
  function clock(player, at, weeds = false) {
    const request = { player, at, weeds, nextAt: null, period: null };
    api.emitCustomEvent("farming:growth-clock", request);
    if (Number.isFinite(request.nextAt) && request.period > 0) return request;
    return { nextAt: (Math.floor(at / GROWTH_MS) + 1) * GROWTH_MS, period: GROWTH_MS };
  }

  /** How many growth ticks, the first due at `due`, have come by `now`. */
  const ticksBy = (due, now, period) => (due > 0 && now >= due ? 1 + Math.floor((now - due) / period) : 0);

  /** A table of due times in the saved timers (`t.gd` planted patches' first growth tick, `t.wk` weed regrowth). */
  function dues(player, key) {
    const state = g.stateOf(player);
    if (!state.t[key] || typeof state.t[key] !== "object") state.t[key] = {};
    return state.t[key];
  }

  const planted = (player, patch) => g.patchTimer(player, patch.objectId) > 0;

  /**
   * A planted patch's stage now: 4 plus the growth ticks since planting, up to grown. The first tick is stored at
   * planting (a save from before has only the planting time; its first tick is taken from that once).
   */
  function plantedStage(player, patch, now = Date.now()) {
    const at = g.patchTimer(player, patch.objectId);
    if (at <= 0) return null;
    const first = dues(player, "gd");
    const { nextAt, period } = clock(player, at);
    if (!(first[patch.objectId] > 0)) {
      first[patch.objectId] = nextAt;
      g.saveState(player);
    }
    return Math.min(patch.grown, PLANTED + ticksBy(first[patch.objectId], now, period));
  }

  /**
   * Brings every patch to now: planted ones grow, raked empty ones regrow weeds. An old save's rosebush at 4+
   * without a planting time was set by picking Edgeville seeds, which live doesn't do: that patch is unplanted.
   */
  function refresh(player) {
    const now = Date.now();
    const weeds = dues(player, "wk");
    for (const patch of g.patches) {
      const value = g.vget(player, patch.varbit);
      if (planted(player, patch)) {
        const stage = plantedStage(player, patch, now);
        // The white tree's fruit (9+) is the fruit code's.
        if (stage > value && value < patch.grown) {
          g.vset(player, patch.varbit, stage);
          g.refreshPatchObjects(player, patch.objectId, patch.tiles);
        }
        continue;
      }
      // Only 4 is that marker: main planted a rose at 5 and grew it to 7, so those stay.
      if (patch.legacyRose && value === PLANTED) {
        g.vset(player, patch.varbit, 0);
        continue;
      }
      if (POTS.has(patch.key) || value <= 0 || value > RAKED || !(weeds[patch.key] > 0)) continue;
      const { period } = clock(player, now, true);
      const grown = ticksBy(weeds[patch.key], now, period);
      if (grown <= 0) continue;
      const left = Math.max(0, value - grown);
      if (left > 0) weeds[patch.key] += grown * period;
      else delete weeds[patch.key];
      g.vset(player, patch.varbit, left);
      g.refreshPatchObjects(player, patch.objectId, patch.tiles);
    }
    schedule(player);
  }

  /** The next due time anything still changes on, or null. */
  function nextDue(player) {
    const now = Date.now();
    const weeds = dues(player, "wk");
    const first = dues(player, "gd");
    let due = null;
    const consider = (at) => { if (at > 0 && (due === null || at < due)) due = at; };
    for (const patch of g.patches) {
      const value = g.vget(player, patch.varbit);
      if (planted(player, patch)) {
        if (value >= patch.grown || !(first[patch.objectId] > 0)) continue;
        const { period } = clock(player, now);
        consider(first[patch.objectId] + ticksBy(first[patch.objectId], now, period) * period);
      } else if (!POTS.has(patch.key) && value > 0 && value <= RAKED) {
        consider(weeds[patch.key]);
      }
    }
    return due;
  }

  function schedule(player) {
    growthTasks.get(player)?.stop?.();
    growthTasks.delete(player);
    if (!player?.isRegistered?.()) return;
    const due = nextDue(player);
    if (due === null) return;
    const ticks = Math.max(1, Math.ceil((due - Date.now()) / TICK_MS));
    const task = new core.CountdownTask(player, ticks, () => {
      if (growthTasks.get(player) !== task) return;
      growthTasks.delete(player);
      if (player.isRegistered?.()) g.onGrowth(player);
    });
    growthTasks.set(player, task);
    core.TaskManager.submit(task);
  }

  function stop(player) {
    growthTasks.get(player)?.stop?.();
    growthTasks.delete(player);
    raking.delete(player);
    // A logout mid-planting: the seeds (or sapling) are already gone, so the planting is settled now.
    for (const settle of plantings.get(player) ?? []) settle();
    plantings.delete(player);
  }

  /** player -> the settle functions of plantings still waiting on their delay. */
  const plantings = new WeakMap();

  /** Runs `settle` after `ticks` (with `show` for what only the player sees), or at once if they log out first. */
  function pendingPlanting(player, ticks, show, settle) {
    let done = false;
    const once = () => {
      if (done) return;
      done = true;
      const list = plantings.get(player);
      if (list) list.splice(list.indexOf(once), 1);
      settle();
    };
    if (!plantings.has(player)) plantings.set(player, []);
    plantings.get(player).push(once);
    later(player, ticks, () => {
      if (done) return;
      show();
      once();
    });
  }

  // --------------------------------------------------------------------------
  // Raking
  // --------------------------------------------------------------------------

  function startRake(player, patch) {
    if (POTS.has(patch.key) || planted(player, patch) || g.vget(player, patch.varbit) >= RAKED) return;
    if (!g.held(player, I.RAKE)) {
      player.sendMessage("You need a rake to weed a farming patch.");
      return;
    }
    const work = { patch, at: player.getLocation().clone() };
    raking.set(player, work);
    later(player, 1, () => swing(player, work));
  }

  function stillRaking(player, work) {
    return raking.get(player) === work && player.isRegistered?.() && player.getLocation().equals(work.at) && g.held(player, I.RAKE);
  }

  function swing(player, work) {
    if (!stillRaking(player, work)) return;
    animate(player, RAKE_SEQ);
    sound(player, RAKE_SOUND);
    later(player, RAKE_PERIOD, () => rakeWeed(player, work));
  }

  function rakeWeed(player, work) {
    if (!stillRaking(player, work)) return;
    const { patch } = work;
    const value = Math.min(RAKED, g.vget(player, patch.varbit) + 1);
    dues(player, "wk")[patch.key] = clock(player, Date.now(), true).nextAt;
    g.vset(player, patch.varbit, value);
    g.refreshPatchObjects(player, patch.objectId, patch.tiles);
    if (!player.getInventory().isFull()) player.getInventory().adds(I.WEEDS, 1);
    player.getSkillManager().addExperiences(Skill.FARMING, RAKE_XP);
    if (value < RAKED) {
      swing(player, work);
    } else {
      raking.delete(player);
      player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
    }
    schedule(player);
  }

  function cancelRake({ player }) {
    raking.delete(player);
  }

  // --------------------------------------------------------------------------
  // Planting
  // --------------------------------------------------------------------------

  /** Seeds (or the sapling pot) on a raked palace patch. Returns false if `itemId` isn't this patch's. */
  function plant(player, patch, itemId) {
    if (planted(player, patch) || g.vget(player, patch.varbit) >= PLANTED) return true;
    if (POTS.has(patch.key)) {
      if (g.vget(player, patch.varbit) < 1) return false;
      const count = player.getInventory().getAmount(itemId);
      player.getInventory().deleteNumber(itemId, count);
      player.sendMessage(`You plant ${count} ${POT_NOUNS[patch.key]} seeds in the plantpot.`);
      finishPlanting(player, patch);
      return true;
    }
    if (g.vget(player, patch.varbit) < RAKED) {
      player.sendMessage("This patch needs weeding first.");
      return true;
    }
    // The Wiki's requirements: a seed dibber (or Barbarian Training's planting) for seeds, a spade for the sapling;
    // Farming's own check and refusal.
    const { requireTool } = require("../../skills/farming/Patches.Farming.js"); // at use: it loads core classes
    if (!requireTool(player, patch.key === "white_tree" ? "Spade" : "Seed dibber")) return true;
    if (patch.key === "white_tree") {
      player.getInventory().deleteNumber(itemId, 1);
      later(player, 1, () => {
        animate(player, DIG_SEQ);
        sound(player, DIG_SOUND);
      });
      pendingPlanting(player, 2, () => spam(player, "You plant the plantpot in the white tree patch."), () => {
        player.getInventory().forceAdd(player, new core.Item(I.EMPTY_PLANT_POT, 1));
        finishPlanting(player, patch);
      });
      return true;
    }
    const count = player.getInventory().getAmount(itemId);
    player.getInventory().deleteNumber(itemId, count);
    animate(player, DIB_SEQ);
    sound(player, DIB_SOUND);
    pendingPlanting(player, PLANT_DELAY, () => spam(player, `You plant ${count} seeds in the ${PLANT_NOUNS[patch.key]} patch.`),
      () => finishPlanting(player, patch));
    return true;
  }

  function finishPlanting(player, patch) {
    const now = Date.now();
    dues(player, "gd")[patch.objectId] = clock(player, now).nextAt;
    delete dues(player, "wk")[patch.key];
    g.setPatchTimer(player, patch.objectId, now);
    g.vset(player, patch.varbit, PLANTED);
    g.refreshPatchObjects(player, patch.objectId, patch.tiles);
    schedule(player);
  }

  /** Compost in an orchid pot (0 -> 1); the bucket comes back. */
  function compostPot(player, patch, itemId) {
    if (!POTS.has(patch.key) || !COMPOST_NAMES.has(itemId)) return false;
    if (g.vget(player, patch.varbit) >= 1) return true;
    player.getInventory().deleteNumber(itemId, 1);
    player.getInventory().adds(I.BUCKET, 1);
    g.vset(player, patch.varbit, 1);
    g.refreshPatchObjects(player, patch.objectId, patch.tiles);
    spam(player, `You fill the plantpot with ${COMPOST_NAMES.get(itemId)}.`);
    return true;
  }

  return {
    clock, ticksBy, refresh, schedule, stop, startRake, cancelRake, plant, compostPot, plantedStage, INSPECT_TARGETS, POTS,
    grown: (player, patch) => g.vget(player, patch.varbit) >= patch.grown || (plantedStage(player, patch) ?? 0) >= patch.grown,
  };
};
