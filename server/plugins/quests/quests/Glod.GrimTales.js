/**
 * Grim Tales: Glod, the cloud giant at the top of the beanstalk, and the climbs that lead to him.
 *
 * Source: the one recording of the fight found, rsprox fa746e61c0834004a78ca44d04ed3a17 (t11986-12175),
 * the OSRS Wiki (https://oldschool.runescape.wiki/w/Glod, /Glod_(Nightmare_Zone), /Transcript:Grim_Tales)
 * and Mod Ash (https://twitter.com/JagexAsh/status/1197452593338998784: "He does random things
 * periodically, and if he's under 75 HP at the time, one of the random things can be to regenerate HP").
 *
 * - He swings every 4 ticks, and does his "random things" on a timer: every 9 ticks from the tick he
 *   appears (18 of 18 timer ticks in the recording fit; nothing but swings happens between them).
 *   The first is always the Strength and Attack boost.
 * - Later ones: charge (the player out of melee reach runs up to him), heal 20 (under 75 hitpoints), a
 *   shout, or nothing.
 * - "GLOD SMASH!" is a swing: prayers off before the hit, then 20 + 2% of the prayer points left. Both
 *   recorded ones fell on a timer tick, so it is rolled on a swing that lands on a quiet one.
 * - "Flee, pesky mortal!" is a swing too, on any other tick: the player runs 5 tiles away along the
 *   east-west axis. Hits wait until the forced run is over.
 *
 * One fight cannot give odds: every value marked "estimate" below is ours. The Attack boost (doubled,
 * as his recorded maximum shows Strength is) is inferred from his hard-mode Nightmare Zone stats.
 */

const GLOD = 5129; // grim_giant
const TIMER_TICKS = 9;
/** Wiki: "fewer than 75 Hitpoints left". Recorded: every heal is 20. */
const HEAL_BELOW = 75;
const HEAL_AMOUNT = 20;
const HEAL_SPLAT = 6;
const FLEE_TILES = 5;
/** Before the boost: what Strength 120 rolls up to; the 25 of his definition takes 240. */
const WEAK_MAX_HIT = 13;

/** Estimates: the chance of each thing when it could happen (recorded: 1 charge, 3 heals, 4 shouts, 7 quiet ticks; 2 smashes of 3 swings; 2 flees of ~31 swings). */
const CHANCE = Object.freeze({ charge: 1 / 3, heal: 1 / 4, shout: 1 / 4, smash: 2 / 3, flee: 1 / 16 });

const ANIMATION = Object.freeze({ attack: 6501, taunt: 6524, climb: 828 });
const SOUND = Object.freeze({ smash: 2672, flee: 3686, charge: 3687 });
const BUSY_VARBIT = 12393;
const MESSAGE_BOX = 229;
/** fade_overlay in the atmosphere slot; script 948 takes [from colour, from alpha, to colour, to alpha, cycles]. */
const FADE = Object.freeze({ slot: (161 << 16) | 1, overlay: 174, script: 948, out: [0, 255, 0, 0, 50], in: [0, 0, 0, 255, 50], clearTicks: 2 });

/** Recorded: "Glod bash!" and "Glod smash!"; the others are the Wiki transcript's. */
const SHOUTS = Object.freeze([
  "Glod bash!",
  "Glod smash!",
  "Grind your bones!",
  "Stupid clouds make Glod angry!",
  "You wouldn't like Glod when Glod angry!",
  "Why everyone attack Glod?",
]);

// Recorded tiles and ticks of the two climbs.
const CLOUD = Object.freeze({ minX: 2125, maxX: 2160, minY: 5515, maxY: 5550, z: 3 });
const TOP_TILE = Object.freeze([2142, 5530, 3]);
const FOOT_TILE = Object.freeze([2920, 3426, 0]);
const GLOD_TILE = Object.freeze([2139, 5534, 3]);
const CLIMB_UP = Object.freeze({ animationDelay: 30, landing: 3, end: 6 });
const CLIMB_DOWN = Object.freeze({ animationDelay: 10, landing: 2, end: 4 });

module.exports = function attachGlod(api, { fights: needsFight }) {
  const { Animation, CombatFactory, CombatMethod, CombatRange, CombatType, Location, PendingHit, PrayerHandler,
    Skill, StatementDialogue, Task, TaskManager, World } = api.core;

  /** player -> { player, npc, spawned, quietAt } */
  const fights = new Map();
  /** player -> the task key of the climb or forced run that holds them. */
  const holds = new Map();

  const chance = (odds) => Math.random() < odds;
  const now = () => World.getProcessCycle();
  const onCloud = (player) => {
    const at = player.getLocation();
    return at.getZ() === CLOUD.z && at.getX() >= CLOUD.minX && at.getX() <= CLOUD.maxX
      && at.getY() >= CLOUD.minY && at.getY() <= CLOUD.maxY;
  };

  function later(key, ticks, action) {
    TaskManager.submit(new (class extends Task {
      constructor() { super(ticks, key, false); }
      execute() {
        this.stop();
        action();
      }
    })());
  }

  // ---------------------------------------------------------------------------
  // Holding the player: the climbs and the forced runs
  // ---------------------------------------------------------------------------

  /** The player is busy for `ticks` ticks, then `done`: no clicks or teleports, and hits wait. */
  function hold(player, ticks, done) {
    release(player);
    const key = {};
    holds.set(player, key);
    player.delayFor(ticks);
    player.getCombat().getHitQueue().holdIncomingFor(ticks);
    player.getPacketSender().sendVarbit(BUSY_VARBIT, 1);
    later(key, ticks, () => {
      release(player);
      done?.();
    });
    return key;
  }

  function release(player) {
    const key = holds.get(player);
    if (!key) return;
    holds.delete(player);
    TaskManager.cancelTasks(key);
    player.getMovementQueue().setScriptedRun(false);
    player.endDelay();
    player.getCombat().getHitQueue().releaseIncomingHold();
    player.getPacketSender().sendVarbit(BUSY_VARBIT, 0);
  }

  function fade(player, args) {
    return player.getPacketSender().mountSubInterface(FADE.slot, FADE.overlay, 1, { postScripts: [{ scriptId: FADE.script, args }] });
  }

  function fadeIn(player) {
    const mount = fade(player, FADE.in);
    later({}, FADE.clearTicks, () => player.getPacketSender().closeSubInterfaceMount(mount));
  }

  function climb(player, { animationDelay, landing, end }, tile, landed, done) {
    if (holds.has(player)) return;
    player.getCombat().reset();
    player.getMovementQueue().reset();
    const key = hold(player, end, done);
    fade(player, FADE.out);
    player.performAnimation(new Animation(ANIMATION.climb, animationDelay));
    later(key, landing, () => {
      player.moveTo(new Location(...tile));
      landed();
    });
  }

  function climbUp(player) {
    // The box has no "Click here to continue": it closes by itself when the screen comes back.
    climb(player, CLIMB_UP, TOP_TILE,
      () => StatementDialogue.send(player, "You climb the huge stalk...", false),
      () => {
        fadeIn(player);
        player.getPacketSender().closeInterface(MESSAGE_BOX);
        begin(player);
      });
  }

  function climbDown(player) {
    climb(player, CLIMB_DOWN, FOOT_TILE, () => {
      fadeIn(player);
      end(player);
    });
  }

  /** Runs the route already in the player's queue, then gives them back their target. */
  function forceRun(player) {
    const queue = player.getMovementQueue();
    let tiles = 0;
    let from = player.getLocation();
    for (const { position } of queue.pointsReturn()) {
      tiles += Math.max(Math.abs(position.getX() - from.getX()), Math.abs(position.getY() - from.getY()));
      from = position;
    }
    if (tiles === 0) return;
    const ticks = Math.ceil(tiles / 2);
    hold(player, ticks);
    queue.setScriptedRun(true);
    player.getCombat().preserveMovementForTicks(ticks);
    player.getCombat().extendAttackDelay(ticks);
  }

  /** Five tiles east or west, away from the middle of him, or as far as the cloud goes. */
  function runAway(player, npc) {
    const queue = player.getMovementQueue();
    const at = player.getLocation();
    const step = at.getX() < npc.getLocation().getX() + npc.getSize() / 2 ? -1 : 1;
    let to = at;
    for (let i = 0; i < FLEE_TILES; i++) {
      const next = new Location(to.getX() + step, to.getY(), to.getZ());
      if (!queue.canWalkTo(next, to)) break;
      to = next;
    }
    queue.reset().setBlockMovement(false);
    if (to !== at) queue.addCheckpoint(to);
    forceRun(player);
  }

  function runToHim(player, npc) {
    player.getMovementQueue().reset().setBlockMovement(false);
    if (CombatRange.route(player, CombatFactory.MELEE_COMBAT, npc)) forceRun(player);
  }

  // ---------------------------------------------------------------------------
  // The fight
  // ---------------------------------------------------------------------------

  const fightOf = (npc) => {
    const fight = fights.get(npc.getOwner?.());
    return fight?.npc === npc ? fight : null;
  };

  function begin(player) {
    if (fights.has(player) || !onCloud(player) || !needsFight(player)) return;
    const [x, y, z] = GLOD_TILE;
    const npc = api.spawnNpc({ id: GLOD, x, y, z, wanderRadius: 0, owner: player, ownerOnly: true });
    if (!npc) return;
    // The cloud is his arena: he follows the player all over it.
    npc.setFlag("combat:keep-target", true);
    npc.setFlag("combat:no-retreat", true);
    npc.setCombatOverride({ maxHit: WEAK_MAX_HIT });
    const fight = { player, npc, spawned: now(), quietAt: -1 };
    fights.set(player, fight);
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, fight, false); }
      execute() {
        if (fights.get(player) !== fight) this.stop();
        else takeTurn(fight);
      }
    })());
  }

  /** The player left the cloud, and Glod with them; one already dying finishes his death and leaves his drops. */
  function end(player) {
    const fight = fights.get(player);
    if (!fight || fight.npc.getHitpoints() <= 0) return;
    fights.delete(player);
    api.removeNpc(fight.npc);
  }

  function takeTurn(fight) {
    const { player, npc } = fight;
    if (npc.getHitpoints() <= 0) return;
    if (!onCloud(player)) {
      end(player);
      return;
    }
    if (player.getHitpoints() <= 0) return;
    if (npc.getCombat().getTarget() !== player) npc.getCombat().attack(player);
    const age = now() - fight.spawned;
    if (age === 0 || age % TIMER_TICKS !== 0) return;
    if (age === TIMER_TICKS) boost(fight);
    else if (!act(fight)) fight.quietAt = now();
  }

  function boost({ player, npc }) {
    const stats = [...npc.getCurrentDefinition().getStats()];
    stats[0] *= 2;
    stats[1] *= 2;
    npc.setCombatOverride({ stats });
    npc.forceChat("Gods, give Glod strength!");
    player.sendMessage("Glod appears to have more Strength and Attack power than before!");
  }

  /** One of his random things; false when this one is nothing. */
  function act({ player, npc }) {
    if (!CombatRange.canReach(player, CombatFactory.MELEE_COMBAT, npc) && chance(CHANCE.charge)) {
      npc.forceChat("You puny human. Come to Glod!");
      npc.performAnimation(new Animation(ANIMATION.taunt));
      player.getPacketSender().sendSound(SOUND.charge, 1, 0);
      player.sendMessage("You are enraged by Glod's taunts and forced to charge towards him to fight!");
      runToHim(player, npc);
      return true;
    }
    if (npc.getHitpoints() < HEAL_BELOW && chance(CHANCE.heal)) {
      npc.forceChat("Glod not die so easily!");
      npc.heal(HEAL_AMOUNT);
      npc.showHitsplat(HEAL_AMOUNT, { mine: HEAL_SPLAT, others: HEAL_SPLAT });
      player.sendMessage("Glod heals himself slightly.");
      return true;
    }
    if (chance(CHANCE.shout)) {
      npc.forceChat(SHOUTS[Math.floor(Math.random() * SHOUTS.length)]);
      return true;
    }
    return false;
  }

  function smash(player, npc) {
    npc.forceChat("GLOD SMASH!");
    PrayerHandler.deactivatePrayers(player, false);
    const skills = player.getSkillManager();
    skills.decreaseCurrentLevel(Skill.PRAYER, 20 + Math.floor(skills.getCurrentLevel(Skill.PRAYER) / 50), 0);
    player.getPacketSender().sendSound(SOUND.smash, 1, 0);
    player.sendMessage("Your prayer is drained by Glod's attack!");
  }

  function flee(player, npc) {
    npc.forceChat("Flee, pesky mortal!");
    player.getPacketSender().sendSound(SOUND.flee, 1, 0);
    player.sendMessage("At Glod's cry you are forced to run away!");
    runAway(player, npc);
  }

  class GlodCombat extends CombatMethod {
    type() {
      return CombatType.MELEE;
    }

    start(npc, target) {
      npc.performAnimation(new Animation(ANIMATION.attack));
      const fight = fightOf(npc);
      if (!fight || fight.player !== target) return;
      const age = now() - fight.spawned;
      if (age % TIMER_TICKS === 0) {
        if (fight.quietAt === now() && chance(CHANCE.smash)) smash(target, npc);
      } else if (!holds.has(target) && chance(CHANCE.flee)) {
        flee(target, npc);
      }
    }

    hits(npc, target) {
      return [new PendingHit(npc, target, this)];
    }

    finished() {}
  }

  api.registerNpcCombatMethodProvider([GLOD], GlodCombat, { singleton: false });
  api.onCustomEvent("player:world-input", (input) => {
    if (holds.has(input?.player)) input.handled = true;
  });
  api.onCustomEvent("teleport:can-start", (restriction) => {
    if (holds.has(restriction?.player)) restriction.allow = false;
  });

  return {
    climbUp,
    climbDown,
    /** Logged in on the cloud: the fight starts again. */
    begin,
    logout(player) {
      release(player);
      const fight = fights.get(player);
      fights.delete(player);
      if (fight) api.removeNpc(fight.npc);
    },
    /** `npc` died to this player: whether he was the Glod of their fight, which is now over. */
    killed(player, npc) {
      return fights.get(player)?.npc === npc && fights.delete(player);
    },
  };
};

module.exports._test = { GLOD, TIMER_TICKS, CHANCE, SHOUTS, ANIMATION, SOUND, TOP_TILE, FOOT_TILE, GLOD_TILE, CLIMB_UP, CLIMB_DOWN };
