/**
 * Bear Down, the Ursine chainmace's special attack (docs/revenant-weapons.md): a blow with doubled accuracy against
 * slash defence that lands a tick later than an ordinary swing. When it succeeds the target bleeds five times 4 damage,
 * and a player also loses 20 Agility levels and cannot run until the bleed is over. The mace must hold ether
 * (RevenantWeapons.plugin.js refuses the special otherwise). Timing, looks, sounds and lines are from rsprox 4095
 * (the struck player's client) and 4096 (the attacker's).
 */
const PlayerHitSounds = require("../PlayerHitSounds.plugin");

const ID = "ursine_chainmace";
const DRAIN = 50;
const ACCURACY_MULTIPLIER = 2;
const SLASH_DEFENCE_BONUS_INDEX = 1;
const EXTRA_HIT_DELAY = 1;
const ANIMATION = 9963; // human_special02_ursine
const GRAPHIC = { id: 2342, height: 98 }; // fx_ursine02_special
const BLOCK_DELAY = 30;
const BLEED = Object.freeze({ hits: 5, damage: 4, interval: 2, sound: 2708 });
/** Ticks from the blow until it is over: the last hit on a player falls on the tick before. */
const BLEED_TICKS = BLEED.hits * BLEED.interval;
const AGILITY_DRAIN = 20;
const RUN_VARP = 173; // option_run
const NO_RUN = "ursine-bear-down";
const NO_RUN_MESSAGE = "Your bleeding prevents you from running!";

/** target -> its running bleeds: every successful special has its own. */
const bleeds = new WeakMap();

module.exports = function registerUrsineChainmaceSpecialAttack(api) {
  const {
    Animation, CombatFactory, CombatSpecial, CombatType, Graphic, HitDamage, HitMask, ItemIdentifiers, MeleeCombatMethod,
    NpcCombatSounds, PendingHit, Skill, Sound, Sounds, Task, TaskManager, World,
  } = api.core;

  /**
   * The delay that lands the blow a tick after an ordinary swing. A swing (delay 0) at someone who has had their turn
   * already waits for their next one, and so must the tick on top of it; the hit queue adds that wait only for an NPC.
   */
  function blowDelay(target) {
    const waits = target.getCombat().getHitQueue().hasProcessed(World.getProcessCycle()) ? 1 : 0;
    return EXTRA_HIT_DELAY + Math.max(0, waits - CombatFactory.hitProcessingDelay({ getTarget: () => target }));
  }

  function stopRunning(player) {
    if (player.isRunningReturn()) player.setRunning(false);
    player.getPacketSender().sendRunStatus();
  }

  function immune(target) {
    const query = { target, type: CombatType.MELEE, immune: false };
    api.emitCustomEvent("combat:hit-immune", query);
    return query.immune;
  }

  /** Whether the hit queue would still land the blow: it drops one whose attacker is dead or gone, or whose target can't be hit. */
  function willLand(attacker, target) {
    return [attacker, target].every((one) => one.isRegistered() && one.getHitpoints() > 0) && !target.isUntargetable();
  }

  /** Running stops the tick before the blow lands, unless by then the blow was dropped or can do nothing. */
  function stopRunningAhead(attacker, target) {
    const queue = target.getCombat().getHitQueue(), generation = queue.getIncomingGeneration();
    TaskManager.submit(new (class extends Task {
      constructor() {
        super(1);
      }

      execute() {
        this.stop();
        if (queue.getIncomingGeneration() !== generation || immune(target)) return;
        if (willLand(attacker, target)) stopRunning(target);
      }
    })());
  }

  function drainAgility(player) {
    const skills = player.getSkillManager();
    skills.setCurrentLevel(Skill.AGILITY, Math.max(0, skills.getCurrentLevel(Skill.AGILITY) - AGILITY_DRAIN), true);
  }

  /**
   * An NPC's bleed hit is the attacker's, after the monster's own reductions, but no attack of its own (as Burns).
   * It comes with the monster's hit sound, as the blow does (rsprox 4096 ticks 4622 to 4626).
   */
  function hurtNpc(bleed) {
    const { attacker, target } = bleed;
    if (!attacker.isRegistered()) return;
    const hit = target.manipulateHit(new PendingHit(attacker, target, bleed.method, {
      damage: BLEED.damage, delay: 0, rollAccuracy: false, experience: false, statusDamage: true, handleAfterHitEffects: false,
    }));
    const landed = (hit?.getHits() ?? []).filter((part) => part.getDamage() > 0);
    if (!landed.length) return;
    for (const part of landed) {
      part.setSource(attacker).onApplied((taken) => {
        if (bleed.credited) target.getCombat().addDamage(attacker, taken);
      });
    }
    target.getCombat().getHitQueue().addPendingDamage(landed);
    NpcCombatSounds.hit(target.getAsNpc(), attacker.getAsPlayer());
  }

  /**
   * A player's bleed hit names nobody (the attacker sees another's hitsplat, 17), but the damage counts as the attacker's,
   * and both hear the hurt voice (rsprox 4096 ticks 1789 to 1795).
   */
  function hurtPlayer({ attacker, target, credited }) {
    const combat = target.getCombat();
    if (credited) combat.addDamage(attacker, Math.min(BLEED.damage, target.getHitpoints()));
    combat.getHitQueue().addPendingDamage([new HitDamage(BLEED.damage, HitMask.RED).markStatusDamage().onApplied((taken) => {
      if (taken > 0) PlayerHitSounds.playHurtSoundFrom(attacker, target);
    })]);
  }

  /** What tick `elapsed` of a bleed does: the sound on the even ones, a player's hit on the tick after it. */
  function pulse(bleed) {
    const { attacker, target, elapsed } = bleed;
    // Kill credit is per life, so an attacker who died, or left, earns no more of it from this bleed.
    if (!attacker.isRegistered() || attacker.getHitpoints() <= 0) bleed.credited = false;
    const onSound = elapsed % BLEED.interval === 0;
    if (onSound) Sounds.sendSoundToFighters(attacker, target, new Sound(BLEED.sound, 1, 0, 0));
    if (target.isNpc()) {
      if (onSound) hurtNpc(bleed);
    } else if (!onSound) {
      hurtPlayer(bleed);
    }
  }

  function end(bleed) {
    bleed.task.stop();
    const running = bleeds.get(bleed.target);
    running?.delete(bleed);
    if (running?.size !== 0) return;
    bleeds.delete(bleed.target);
    if (bleed.target.isPlayer()) bleed.target.setWalkOnly(NO_RUN, false);
  }

  /** Dead, gone, or its incoming damage dropped: a duel or match that ends must not go on hurting for real. */
  function over({ target, elapsed, generation }) {
    return elapsed >= BLEED_TICKS || !target.isRegistered() || target.getHitpoints() <= 0
      || target.getCombat().getHitQueue().getIncomingGeneration() !== generation;
  }

  function startBleed(attacker, target, method) {
    const bleed = {
      attacker, target, method, elapsed: 0, credited: true, generation: target.getCombat().getHitQueue().getIncomingGeneration(),
    };
    bleed.task = new (class extends Task {
      constructor() {
        super(1);
      }

      execute() {
        bleed.elapsed++;
        if (over(bleed)) end(bleed);
        else pulse(bleed);
      }
    })();
    if (!bleeds.has(target)) bleeds.set(target, new Set());
    bleeds.get(target).add(bleed);
    TaskManager.submit(bleed.task);
    if (target.isPlayer()) {
      stopRunning(target);
      target.setWalkOnly(NO_RUN, true);
      drainAgility(target);
    }
    pulse(bleed);
  }

  class UrsineChainmaceCombatMethod extends MeleeCombatMethod {
    start(character) {
      CombatSpecial.drain(character, DRAIN);
      character.performAnimation(new Animation(ANIMATION));
      character.performGraphic(Graphic.atHeight(GRAPHIC.id, GRAPHIC.height));
      Sounds.playAreaSoundAt(character, Sound.GODSWORD_SPECIAL);
    }

    /** The block follows the later blow (`hits`). */
    playsBlockAnimation() {
      return false;
    }

    hits(character, target) {
      const hit = new PendingHit(character, target, this, blowDelay(target));
      if (target.getBlockAnim() >= 0 && !target.getCombat().isHeldStall()) {
        target.performAnimation(new Animation(target.getBlockAnim(), BLOCK_DELAY));
      }
      if (hit.isAccurate() && target.isPlayer()) stopRunningAhead(character, target);
      return [hit];
    }

    handleAfterHitEffects(hit) {
      const target = hit.getTarget();
      // A blow that kills starts no bleed (rsprox 4096 tick 4609).
      if (!hit.isAccurate() || hit.getTotalDamage() >= target.getHitpoints()) return;
      startBleed(hit.getAttacker(), target, this);
    }
  }

  /** The run orb, while bleeding: refused with a line, and the orb goes back off. */
  function refuseRun(event) {
    if (event.varpId !== RUN_VARP || event.handled || event.value === 0 || !bleeds.has(event.player)) return;
    event.handled = true;
    event.player.sendMessage(NO_RUN_MESSAGE);
    event.player.getPacketSender().sendRunStatus();
  }

  /** "combat:clear-bleed" ends these too, as the javelin's; they keep their own tasks outside Bleed.plugin.js. */
  function clearBleeds(event) {
    const running = bleeds.get(event.target);
    if (!running) return;
    for (const bleed of [...running]) end(bleed);
    event.cleared = true;
  }

  api.onCustomEvent("player:varp-transmit", refuseRun);
  api.onCustomEvent("combat:clear-bleed", clearBleeds);
  api.registerCombatSpecial({
    id: ID,
    itemIds: [ItemIdentifiers.URSINE_CHAINMACE],
    drainAmount: DRAIN,
    strengthMultiplier: 1,
    accuracyMultiplier: ACCURACY_MULTIPLIER,
    traits: { hitCount: 1, accuracyMultiplier: ACCURACY_MULTIPLIER, meleeDefenceBonusIndex: SLASH_DEFENCE_BONUS_INDEX },
    combatMethod: new UrsineChainmaceCombatMethod(),
  });
};

module.exports.ID = ID;
module.exports._test = { bleeds };
