"use strict";

/**
 * The castle Venators' screech (The Blood Moon Rises, 16213-16217).
 *
 * Live (rsprox_transcripts/239/04288.txt ticks 4709-4789, 5922-5987 and 10521-10576, Blood_moon_rises_p1.txt
 * ticks 4548-4640 and 5462-5476): after three to five ordinary attacks the Venator rears up instead of swinging
 * (sequence 14050, spotanim 3850 in slot 2, nine sounds to its target) and attacks again 8 ticks later. Two,
 * three and four ticks after the roar the screech lands on a player praying: the red "The venator's screech
 * disrupts your concentration!" with the first pulse that lands, sequence 13948 on the player and splats of 1, 3
 * and 5. Roars 23, 28 and 33 ticks apart in 4288 (10549-10572, 4736-4764, 5944-5977) are three, four and five
 * attacks; Ours: each count is equally likely.
 * The prayer is read in the player's turn, after their clicks: prayers clicked off on roar+2 stop the whole
 * screech (4288 ticks 10551, 11120, 11153; p1 tick 5469), and a prayer clicked back on for the last pulse draws
 * it alone with the line (p1 tick 5471). Every screech that landed came with a protection prayer up, so that is
 * what is checked, as for the Maggot King's screech. Ours: a pulse misses a player more than 15 tiles away or on
 * another plane (one still lands 6 tiles away, 4288 tick 5980).
 * Prayer falls by 1, 6 and 8 points over the three pulses in 4288 (Piety and a protection prayer up) and
 * by 2, 5 and 8 in p1 (only a protection prayer up); Ours: the screech drains 1, 5 and 8, the rest is the
 * prayers' own drain.
 */
module.exports = function venatorScreech({ api, venatorIds }) {
  const { Animation, Graphic, HitDamage, HitMask, MeleeCombatMethod, PrayerHandler, Skill, World } = api.core;
  const ROAR_SEQUENCE = 14050;
  const ROAR_SPOTANIM = 3850;
  const ROAR_SPOTANIM_SLOT = 2;
  const IMPACT_SEQUENCE = 13948;
  const MESSAGE = "@mes_hl_red@The venator's screech disrupts your concentration!";
  const ROAR_ATTACK_SPEED = 8;
  const REACH = 15;
  // [ticks after the roar, damage, prayer drained]
  const PULSES = Object.freeze([[2, 1, 1], [3, 3, 5], [4, 5, 8]]);
  // [sound, delay] sent with every roar (4288 ticks 4736, 5944, 8333; p1 ticks 4575, 5467).
  const ROAR_SOUNDS = Object.freeze([[11938, 2], [11939, 4], [11935, 8], [11934, 25], [11937, 50], [11939, 54],
    [11933, 56], [11936, 62], [11936, 74]]);
  const ids = new Set(venatorIds);
  const states = new WeakMap();
  /** Per player: the pulses still due, each judged in the player's turn of its cycle. */
  const due = new WeakMap();

  const isVenator = (npc) => npc?.isNpc?.() === true && ids.has(npc.getId());
  const attacksBeforeRoar = () => 3 + Math.floor(Math.random() * 3);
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
    if (npc.getHitpoints() <= 0 || !npc.isRegistered?.() || player.getHitpoints() <= 0) return false;
    if (!npc.getLocation().isWithinDistance(player.getLocation(), REACH)) return false;
    if (!protectionActive(player)) return false;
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
    return true;
  }

  /** The player's turn, after their clicks: the pulses due this cycle. */
  function playerTurn({ player }) {
    const pending = due.get(player);
    if (!pending) return;
    const now = World.getProcessCycle();
    const later = pending.filter((entry) => entry.cycle > now);
    if (later.length) due.set(player, later);
    else due.delete(player);
    let landed = false;
    for (const { cycle, npc, screech, damage, drain } of pending) {
      if (cycle === now && pulse(npc, player, screech, damage, drain)) landed = true;
    }
    if (landed) player.getCombat().getHitQueue().landDueNow(now);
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
      const sender = player.getPacketSender();
      for (const [sound, delay] of ROAR_SOUNDS) sender.sendSound(sound, 1, delay);
      const now = World.getProcessCycle();
      const screech = { landed: false };
      const pending = due.get(player) ?? [];
      for (const [delay, damage, drain] of PULSES) pending.push({ cycle: now + delay, npc, screech, damage, drain });
      due.set(player, pending);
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
  api.onPlayerProcess(playerTurn);

  return { SCREECH, MESSAGE, PULSES, ROAR_SEQUENCE, IMPACT_SEQUENCE, ROAR_SOUNDS, state };
};
