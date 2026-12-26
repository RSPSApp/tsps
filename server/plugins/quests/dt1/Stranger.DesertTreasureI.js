/**
 * The Stranger (685), who comes for a player carrying one of the diamonds.
 *
 * Wiki (Stranger; Desert Treasure I):
 * - An attempt to spawn him "next to you" is made on a timer the quest starts: 1.5-2 minutes after
 *   killing Dessous or Fareed, 5-10 minutes after the Ice diamond, a reclaimed Blood diamond or the
 *   mirrors, 10-15 minutes after killing Kamil. Each attempt runs on its own timer, so a second can
 *   come while the first is out (the Wiki's gallery: "A second stranger spawning whilst the first is
 *   still around").
 * - He "will not appear if the player has already killed him, has no diamonds in their inventory"
 *   or is somewhere he can't spawn (the warriors' areas, underground, upstairs); then "he will not
 *   spawn at all for that diamond": the attempt is checked once, as its timer runs out, and dropped.
 *   "Simply banking the diamonds will prevent him from appearing further."
 * - Killed, he never comes again (Mod Ash, quoted there: "unless you actually killed him"), a flag
 *   kept in the save. Afterwards: "I wonder what that was all about?"
 * - On appearing he "will reproach the player with a specific line depending on the diamond they are
 *   holding" (Transcript:Stranger; the `Stranger` overhead variants of npc-dialogues.json). Capture
 *   (rsprox, a full run, rev 243): he appears at tick 3142, 200 ticks after the Smoke diamond (2942),
 *   saying "Hand over the Diamond of Smoke, or suffer!". The line for the diamond his attempt came
 *   from is used while it is carried, else the first diamond carried.
 * - He stays when the player leaves: in the capture the same NPC is still there at tick 3723, after
 *   the player had teleported away (3307). He goes when his player logs out (ours: no source).
 * - His max hit is "115% of targeted player's max hit", set before each of his hits from the
 *   player's own melee max hit. He fights with a poisoned dragon dagger; his stats and poison are the
 *   NPC's own.
 * - His dragon dagger special (puncture, animation 1062 with spotanim 252): the Wiki says he is
 *   "capable of using the dragon dagger's special attack repeatedly, and more often than a player
 *   can", with no special attack bar, and that he "may potentially land two special attacks in
 *   successive ticks". Capture (rsprox 231/00414, a Stranger fought at the Grand Exchange): in
 *   eleven swings on his player he punctured three times (ticks 1119, 1131, 1147), each puncture
 *   arriving with the 252 graphic at height 96 and no sound (the recording player, standing beside
 *   the fight, has area sounds on other ticks), and his swings kept the definition's 4 ticks
 *   after each one. Ours: the per-swing chance is that capture's share (3 in 11), since nothing
 *   gives a rate; the special is two hits at his ordinary rolls, as the capture's other players'
 *   hitsplats are not recorded, so the player dagger's own +15% is not stacked on his 115%.
 */
module.exports = function createDesertTreasureIStranger(api, { quest, stageHunt, stageComplete, diamonds, inBossArea }) {
  const { Animation, DamageFormulas, Graphic, Location, MeleeCombatMethod, NpcIdentifiers, PendingHit, RegionManager } = api.core;
  const common = require("./Common.DesertTreasureI")(api);
  const { startDialogue } = require("../QuestRuntime");

  const STRANGER_ID = NpcIdentifiers.STRANGER;
  const KILLED_ATTRIBUTE = "desert-treasure-i:stranger-killed";
  /** Timer ranges in ticks (0.6 s), by what started them. */
  const TIMERS = {
    dessous: [150, 200],
    fareed: [150, 200],
    ice: [500, 1000],
    blood: [500, 1000],
    mirrors: [500, 1000],
    kamil: [1000, 1500],
  };
  /** The diamond each timer is for, when it is one diamond's. */
  const REASON_DIAMOND = { dessous: "blood", blood: "blood", fareed: "smoke", ice: "ice", kamil: "ice" };
  /** Transcript:Stranger, by diamond. */
  const LINES = {
    blood: "You are not worthy of holding that Diamond of Blood!",
    ice: "That Ice Diamond is mine, thief!",
    smoke: "Hand over the Diamond of Smoke, or suffer!",
    shadow: "The Diamond of Shadow is not yours to take!",
  };
  const DIAMOND_ORDER = ["blood", "ice", "smoke", "shadow"];
  const MAX_HIT_SHARE = 1.15;
  /** Ours: the capture's share (3 punctures in 11 swings), as no source gives a rate. */
  const SPECIAL_CHANCE = 3 / 11;
  const PUNCTURE_ANIMATION = 1062;
  const PUNCTURE_GRAPHIC = 252;
  const PUNCTURE_GRAPHIC_HEIGHT = 96;
  const AFTERWARDS = "I wonder what that was all about?";

  /** Each player's running attempts (tasks) and their Strangers who are out. */
  const attempts = new Map();
  const strangers = new Map();

  const hunting = (player) => {
    const stage = quest.getStage(player);
    return stage >= stageHunt && stage < stageComplete;
  };
  const killed = (player) => Number(player.getAttribute(KILLED_ATTRIBUTE)) > 0;
  const carried = (player) => DIAMOND_ORDER.filter((name) => player.getInventory().contains(diamonds[name]));
  const aboveGround = (location) => location.getZ() === 0 && location.getY() < 6400;

  /** Starts an attempt after `reason` (a TIMERS key), beside any already running; returns its ticks. */
  function arm(player, reason, random = Math.random) {
    const range = TIMERS[reason];
    if (!range || !hunting(player) || killed(player)) return null;
    const ticks = range[0] + Math.floor(random() * (range[1] - range[0] + 1));
    let running = attempts.get(player);
    if (!running) attempts.set(player, (running = new Set()));
    const task = common.later(player, ticks, () => {
      running.delete(task);
      attempt(player, reason);
    });
    running.add(task);
    return ticks;
  }

  /** The attempt's one check: he comes now, or not at all for it. */
  function attempt(player, reason) {
    if (player.isRegistered?.() === false || !hunting(player) || killed(player)) return null;
    if (carried(player).length === 0 || !canAppear(player)) return null;
    return appear(player, reason);
  }

  function canAppear(player) {
    const location = player.getLocation();
    return aboveGround(location) && !inBossArea(location) && !!besideTile(location);
  }

  /** A free tile beside the player. */
  function besideTile(location) {
    const x = location.getX(), y = location.getY(), z = location.getZ();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (RegionManager.canMove(x, y, x + dx, y + dy, z, 1, 1, null)) return new Location(x + dx, y + dy, z);
    }
    return null;
  }

  /** His line for the diamond his attempt is for while it is carried, else for the first carried. */
  function lineFor(player, reason) {
    const held = carried(player);
    const own = REASON_DIAMOND[reason];
    const diamond = held.includes(own) ? own : held[0];
    return diamond ? LINES[diamond] : null;
  }

  function appear(player, reason) {
    const tile = besideTile(player.getLocation());
    if (!tile) return null;
    const npc = api.spawnNpc({
      id: STRANGER_ID,
      x: tile.getX(),
      y: tile.getY(),
      z: tile.getZ(),
      owner: player,
      ownerOnly: true,
      wanderRadius: 0,
    });
    if (!npc) return null;
    let out = strangers.get(player);
    if (!out) strangers.set(player, (out = new Set()));
    out.add(npc);
    const line = lineFor(player, reason);
    if (line) npc.forceChat?.(line);
    setMaxHit(npc, player);
    npc.getCombat?.()?.attack?.(player);
    return npc;
  }

  /** 115% of the player's own melee max hit, rounded down. */
  function strangerMaxHit(player) {
    return Math.max(1, Math.floor(MAX_HIT_SHARE * DamageFormulas.calculateMaxMeleeHit(player)));
  }

  function setMaxHit(npc, player) {
    npc.setCombatOverride?.({ maxHit: strangerMaxHit(player) });
  }

  /** onCombatHitPrepare: his max hit follows the player he is hitting. */
  function strangerAttacks({ attacker, target }) {
    if (attacker?.getId?.() !== STRANGER_ID || !target?.isPlayer?.()) return;
    setMaxHit(attacker, target);
  }

  /**
   * His dragon dagger special: puncture (animation 1062, spotanim 252 at height 96, as the
   * capture sends them, with no sound), landing two hits at his ordinary rolls. No special bar is drained.
   */
  class PunctureCombat extends MeleeCombatMethod {
    start(npc) {
      npc.performAnimation?.(new Animation(PUNCTURE_ANIMATION));
      npc.performGraphic?.(Graphic.atHeight(PUNCTURE_GRAPHIC, PUNCTURE_GRAPHIC_HEIGHT));
    }

    hits(npc, target) {
      return [new PendingHit(npc, target, this, { hitAmount: 2, ordinary: true })];
    }
  }

  /** Whether this swing is a puncture: his own player is his target, and the roll comes up. */
  function picksPuncture(npc, random = Math.random) {
    const target = npc?.getCombat?.()?.getTarget?.();
    if (!target?.isPlayer?.() || target !== npc.getOwner?.()) return false;
    return random() < SPECIAL_CHANCE;
  }

  /**
   * The provider Catablepon uses: built per lookup, so each swing rolls afresh; a swing that is
   * not a puncture keeps the definition's own method and speed.
   */
  function strangerCombat(npc) {
    return picksPuncture(npc) ? new PunctureCombat() : npc.getCombatMethod();
  }

  function register() {
    api.registerNpcCombatMethodProvider?.(STRANGER_ID, strangerCombat, { singleton: false });
  }

  function strangersOf(player) {
    const out = strangers.get(player);
    if (!out) return [];
    for (const npc of [...out]) if (npc.isRegistered?.() === false) out.delete(npc);
    return [...out];
  }

  function strangerDied({ npc, npcId, killer, player }) {
    if ((npc?.getId?.() ?? npcId) !== STRANGER_ID) return;
    const owner = npc?.getOwner?.() ?? killer ?? player;
    const out = owner ? strangers.get(owner) : null;
    if (!out?.delete(npc)) return;
    owner.setAttribute(KILLED_ATTRIBUTE, 1);
    stopAttempts(owner);
    common.whenFree(owner, () => startDialogue(api, owner, { npcId: STRANGER_ID }, [{ player: [AFTERWARDS] }]));
  }

  function stopAttempts(player) {
    attempts.get(player)?.forEach((task) => task.stop());
    attempts.delete(player);
  }

  /** Logging out: his attempts stop and any Stranger still out goes. */
  function forget({ player }) {
    stopAttempts(player);
    for (const npc of strangersOf(player)) {
      if (npc.isDyingFunction?.() !== true) api.removeNpc(npc);
    }
    strangers.delete(player);
  }

  return {
    STRANGER_ID, TIMERS, LINES, KILLED_ATTRIBUTE, SPECIAL_CHANCE, PUNCTURE_ANIMATION, PUNCTURE_GRAPHIC,
    arm, attempt, appear, canAppear, strangerMaxHit, strangerAttacks, strangerDied, forget, strangersOf, attempts,
    picksPuncture, strangerCombat, PunctureCombat, register,
  };
};
