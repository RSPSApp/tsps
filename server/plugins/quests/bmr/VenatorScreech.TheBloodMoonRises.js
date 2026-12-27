"use strict";

/**
 * The castle Venators' screech (The Blood Moon Rises, 16213-16217).
 *
 * Live (rsprox_transcripts/239/04288.txt ticks 4709-4789 and 5922-5987, Blood_moon_rises_p1.txt ticks 4548-4640
 * and 5462-5476): after four or five ordinary attacks the Venator rears up instead of swinging (sequence 14050,
 * spotanim 3850 in slot 2) and attacks again 8 ticks later. Two, three and four ticks after the roar the screech
 * lands on a player praying: the red "The venator's screech disrupts your concentration!" with the first pulse
 * that lands, sequence 13948 on the player and splats of 1, 3 and 5. A pulse on a tick with no prayer up does
 * nothing (4288 tick 10549 and 11118: prayers off, no line, no splat; p1 tick 5471: prayer back on for the
 * last pulse only, which lands alone with the line). Every screech that landed came with a protection prayer
 * up, so that is what is checked, as for the Maggot King's screech.
 * Prayer falls by 1, 6 and 8 points over the three pulses in 4288 (rigour and a protection prayer up) and
 * by 2, 5 and 8 in p1 (only a protection prayer up); Ours: the screech drains 1, 5 and 8, the rest is the
 * prayers' own drain.
 */
module.exports = function venatorScreech({ api, venatorIds }) {
  const { Animation, CountdownTask, Graphic, HitDamage, HitMask, MeleeCombatMethod, PrayerHandler, Skill,
    TaskManager } = api.core;
  const ROAR_SEQUENCE = 14050;
  const ROAR_SPOTANIM = 3850;
  const ROAR_SPOTANIM_SLOT = 2;
  const IMPACT_SEQUENCE = 13948;
  const MESSAGE = "@mes_hl_red@The venator's screech disrupts your concentration!";
  const ROAR_ATTACK_SPEED = 8;
  // [ticks after the roar, damage, prayer drained]
  const PULSES = Object.freeze([[2, 1, 1], [3, 3, 5], [4, 5, 8]]);
  const ids = new Set(venatorIds);
  const states = new WeakMap();

  const isVenator = (npc) => npc?.isNpc?.() === true && ids.has(npc.getId());
  const attacksBeforeRoar = () => 4 + Math.floor(Math.random() * 2);
  function state(npc) {
    let current = states.get(npc);
    if (!current) states.set(npc, current = { swings: 0, roarAfter: attacksBeforeRoar() });
    return current;
  }
  function protectionActive(player) {
    return [PrayerHandler.PROTECT_FROM_MELEE, PrayerHandler.PROTECT_FROM_MISSILES, PrayerHandler.PROTECT_FROM_MAGIC]
      .some((prayer) => PrayerHandler.isActivated(player, prayer));
  }

  function pulse(npc, player, screech, damage, drain) {
    if (npc.getHitpoints() <= 0 || !npc.isRegistered?.() || !player.isRegistered?.() || player.getHitpoints() <= 0) return;
    if (!protectionActive(player)) return;
    if (!screech.landed) {
      screech.landed = true;
      player.sendMessage(MESSAGE);
    }
    player.performAnimation(new Animation(IMPACT_SEQUENCE));
    const hit = new HitDamage(damage, HitMask.RED);
    hit.setSource?.(npc);
    player.getCombat().getHitQueue().addPendingDamage([hit]);
    const skills = player.getSkillManager();
    skills.setCurrentLevel(Skill.PRAYER, Math.max(0, skills.getCurrentLevel(Skill.PRAYER) - drain), true);
  }

  class ScreechCombat extends MeleeCombatMethod {
    start(npc, target) {
      const current = state(npc);
      current.swings = 0;
      current.roarAfter = attacksBeforeRoar();
      npc.performAnimation(new Animation(ROAR_SEQUENCE));
      npc.performGraphicInSlot(ROAR_SPOTANIM_SLOT, new Graphic(ROAR_SPOTANIM));
      if (!target?.isPlayer?.()) return;
      const player = target.getAsPlayer();
      const screech = { landed: false };
      for (const [delay, damage, drain] of PULSES) {
        TaskManager.submit(new CountdownTask(npc, delay, () => pulse(npc, player, screech, damage, drain)));
      }
    }
    hits() { return []; }
    attackSpeed() { return ROAR_ATTACK_SPEED; }
  }
  const SCREECH = new ScreechCombat();

  /** Built per lookup: the roar while one is due at a player, else the Venator's own attack. */
  function venatorCombat(npc) {
    const current = state(npc);
    return current.swings >= current.roarAfter && npc.getCombat?.()?.getTarget?.()?.isPlayer?.()
      ? SCREECH : npc.getCombatMethod();
  }

  function attackStarted({ attacker, method } = {}) {
    if (!isVenator(attacker) || method === SCREECH) return;
    state(attacker).swings++;
  }

  api.registerNpcCombatMethodProvider(venatorIds, venatorCombat, { singleton: false });
  api.onCustomEvent("combat:attack-started", attackStarted);

  return { SCREECH, MESSAGE, PULSES, ROAR_SEQUENCE, IMPACT_SEQUENCE, state };
};
