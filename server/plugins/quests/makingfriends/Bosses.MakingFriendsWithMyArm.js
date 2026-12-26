/**
 * Making Friends with My Arm: the Don't Know What and Mother fights.
 *
 * Their ordinary crush/ranged attacks come from the cache combat definitions
 * (Don't Know What max hit 10 at speed 3, Mother 16 at speed 4, both 3x3, as
 * the Wiki infoboxes give them). What this unit adds:
 * - The boulder special (Wiki, Don't Know What / Mother): "When doing the
 *   attacks that hit through protection prayers, two boulders are thrown: one
 *   where the player is standing and the other for the normal attack. If you
 *   successfully dodge the one that is thrown where you are standing then you
 *   will not take damage from it". The troll's throwing animation is the
 *   cue; the aimed tile is marked (my2arm_snowball) and the boulder lands
 *   there two ticks later (my2arm_snowhit), hitting through prayer if the
 *   player is still on it. Only within ten tiles of the boss (Ours).
 * - Mother's melee (Wiki: "his melee attack will drain your prayer and stun
 *   you"): every melee hit of hers that lands drains prayer and stuns. The
 *   amount and the stun's length are in no source (Ours: 10 prayer points,
 *   3 seconds). It is her ordinary attack, not a timed special; a stunned
 *   player cannot dodge, so no boulder is thrown at one and one in the air
 *   when the stun lands is called off (Ours).
 * - Mother's protection (Wiki Protection prayers: "Mother protects against
 *   the last attack style that was used against him until the player
 *   extinguishes the Fire of Domination, at which point Mother only protects
 *   against Magic"; while the fire burns nothing hurts him). The three forms
 *   are the cache's multivar forms 8428/8429/8430 (varbit 6522
 *   my2arm_mother_type); the one NPC is transformed between them, keeping his
 *   hitpoints and the player's target.
 * - No teleporting out while the Fire of Domination burns (Wiki); only in the
 *   two rooms the fights are in, and the smelly hole and the stairs stay
 *   usable, and death still works.
 * - Ours (the Wiki's monster and quest pages give no number): the boulder's
 *   interval (every fourth attack's worth of ticks: 12 for Don't Know What,
 *   16 for Mother), the ten-tile reach and the two-tick flight.
 */
module.exports = function createMakingFriendsBosses(api, ctx) {
  const {
    Animation, CombatFactory, CombatType, CountdownTask, Graphic, HitDamage, HitMask,
    PrayerHandler, Skill, Task, TaskManager, TimerKey,
  } = api.core;

  const {
    stageOf, STAGE_DKW, STAGE_DKW_DEAD, STAGE_FIRE_OUT, STAGE_MOTHER_DEAD,
    DKW_KEY, MOTHER_KEY, bossOf,
  } = ctx;

  const VARBIT_MOTHER_TYPE = 6522; // my2arm_mother_type
  const MOTHER_FORMS = [8428, 8429, 8430]; // melee, ranged, magic (cache headicons_prayer 0, 1, 2)
  const MOTHER_PRAYERS = [PrayerHandler.PROTECT_FROM_MELEE, PrayerHandler.PROTECT_FROM_MISSILES, PrayerHandler.PROTECT_FROM_MAGIC];
  const DKW_BATTLE_NPC_ID = 8439;
  const DKW_MAX_HIT = 10, MOTHER_MAX_HIT = 16; // Wiki infoboxes
  const DKW_SPECIAL_TICKS = 12, MOTHER_SPECIAL_TICKS = 16; // Ours (see header)
  const SPECIAL_REACH = 10; // Ours
  const BOULDER_LAND_TICKS = 2; // Ours
  const MELEE_PRAYER_DRAIN = 10; // Ours
  const MELEE_STUN_SECONDS = 3; // Ours
  const RANGED_ATTACK_ANIM = 8159; // my2arm_troll_attack_ranged
  const SNOWBALL_GRAPHIC = 1615; // my2arm_snowball, the quest's own thrown snowball: the aimed tile
  const SNOWHIT_GRAPHIC = 1616; // my2arm_snowhit, the impact

  const styles = new WeakMap(); // player -> last style used on Mother (0 melee, 1 ranged, 2 magic)
  const loops = new WeakMap(); // player -> the running special loop's token
  const stuns = new WeakMap(); // player -> how many times Mother's melee has stunned them

  // The rooms the two fights are in: the Weiss prison (mine; the quest file's PRISON_ZONE) and Mother's hall on the
  // surface. The hall's bounds are Ours, drawn round its locs: the water (2868,3932), the buckets (2867,3934), the Fire
  // of Domination (2875,3932) and Mother's seat (2871,3934); the rest of Weiss town is not the fight.
  const PRISON = { minX: 2830, maxX: 2858, minY: 10320, maxY: 10355, levels: [0] };
  const HALL = { minX: 2862, maxX: 2882, minY: 3926, maxY: 3944, levels: [0] };
  const inZone = (at, zone) => at.getX() >= zone.minX && at.getX() <= zone.maxX && at.getY() >= zone.minY
    && at.getY() <= zone.maxY && zone.levels.includes(at.getZ());
  const inFightArea = (player) => inZone(player.getLocation(), PRISON) || inZone(player.getLocation(), HALL);
  const fireOut = (player) => stageOf(player) >= STAGE_FIRE_OUT;
  const styleOf = (player) => (fireOut(player) ? 2 : (styles.get(player) ?? 0));
  /** Mother's form for the player's fight: the last style used on him, or Magic once the fire is out. */
  const motherFormId = (player) => MOTHER_FORMS[styleOf(player)];
  const sendStyleVarbit = (player) => player.getPacketSender().sendVarbit(VARBIT_MOTHER_TYPE, styleOf(player));

  /** Turns Mother into the form for `formId` where he stands, praying its protection: the same NPC, hitpoints and target kept. */
  function transformMother(player, formId) {
    const mother = bossOf(player, MOTHER_KEY);
    if (!mother) return null;
    mother.setNpcTransformationId(formId);
    const style = MOTHER_FORMS.indexOf(formId);
    MOTHER_PRAYERS.forEach((prayer, i) => mother.setPrayerActive(prayer, i === style));
    return mother;
  }

  function onFireOut(player) {
    styles.set(player, 2);
    transformMother(player, MOTHER_FORMS[2]);
    sendStyleVarbit(player);
  }

  function reset(player) {
    loops.delete(player);
    styles.delete(player);
  }

  function stop(player) {
    loops.delete(player);
  }

  /** Distance from a tile to the boss's 3x3 footprint (0 when standing on it). */
  function footprintDistance(boss, player) {
    const b = boss.getLocation(), p = player.getLocation();
    const dx = Math.max(b.getX() - p.getX(), 0, p.getX() - (b.getX() + 2));
    const dy = Math.max(b.getY() - p.getY(), 0, p.getY() - (b.getY() + 2));
    return Math.max(dx, dy);
  }

  function boulderSpecial(player, boss, maxHit) {
    if (!player.isRegistered() || player.getHitpoints() <= 0) return;
    if (!boss.isRegistered() || boss.getHitpoints() <= 0) return;
    if (footprintDistance(boss, player) > SPECIAL_REACH) return;
    // A stunned player cannot step off the mark (the Wiki's dodge), so no boulder is thrown at one, and one already
    // in the air when a stun lands is called off (Ours).
    if (player.getTimers().has(TimerKey.STUN)) return;
    const stunsAtThrow = stuns.get(player) ?? 0;
    const target = player.getLocation().clone();
    boss.performAnimation(new Animation(RANGED_ATTACK_ANIM)); // the cue (Wiki): the throwing animation
    boss.setPositionToFace(target);
    player.getPacketSender().sendGraphic(new Graphic(SNOWBALL_GRAPHIC), target); // and the tile it is aimed at
    TaskManager.submit(new CountdownTask(player, BOULDER_LAND_TICKS, () => {
      if (!player.isRegistered() || player.getHitpoints() <= 0) return;
      if (!boss.isRegistered() || boss.getHitpoints() <= 0) return;
      if ((stuns.get(player) ?? 0) !== stunsAtThrow) return;
      player.getPacketSender().sendGraphic(new Graphic(SNOWHIT_GRAPHIC), target);
      // The aimed boulder hits through protection prayers (Wiki); being off
      // the tile when it lands is what dodges it.
      if (player.getLocation().equals(target)) {
        const damage = Math.floor(Math.random() * (maxHit + 1));
        if (damage > 0) player.getCombat().getHitQueue().addPendingDamage([new HitDamage(damage, HitMask.RED)]);
      }
    }));
  }

  /** Mother's melee that lands on the player (Wiki): it drains prayer and stuns, prayer or no prayer. */
  function motherMeleeLands(event) {
    const { player, hit } = event;
    if (!player || !hit || hit.getCombatType?.() !== CombatType.MELEE) return;
    if (bossOf(player, MOTHER_KEY) !== hit.getAttacker?.()) return;
    if (stageOf(player) < STAGE_DKW_DEAD || stageOf(player) >= STAGE_MOTHER_DEAD) return;
    const skills = player.getSkillManager();
    const prayer = skills.getCurrentLevel(Skill.PRAYER);
    if (prayer > 0) skills.decreaseCurrentLevel(Skill.PRAYER, Math.min(MELEE_PRAYER_DRAIN, prayer), 0);
    CombatFactory.stun(player, MELEE_STUN_SECONDS, true);
    stuns.set(player, (stuns.get(player) ?? 0) + 1);
  }

  function bossFor(player) {
    const stage = stageOf(player);
    if (stage >= STAGE_DKW && stage < STAGE_DKW_DEAD) {
      const boss = bossOf(player, DKW_KEY);
      return boss && boss.getId() === DKW_BATTLE_NPC_ID
        ? { boss, maxHit: DKW_MAX_HIT, period: DKW_SPECIAL_TICKS, mother: false } : null;
    }
    if (stage >= STAGE_DKW_DEAD && stage < STAGE_MOTHER_DEAD) {
      const boss = bossOf(player, MOTHER_KEY);
      return boss ? { boss, maxHit: MOTHER_MAX_HIT, period: MOTHER_SPECIAL_TICKS, mother: true } : null;
    }
    return null;
  }

  function maybeStart(player) {
    if (!player || loops.has(player)) return;
    if (!bossFor(player)) return;
    const token = {};
    loops.set(player, token);
    let tick = 0;
    TaskManager.submit(new (class extends Task {
      execute() {
        if (loops.get(player) !== token) return this.stop();
        const live = () => player.isRegistered() && player.getHitpoints() > 0 && inFightArea(player);
        const current = live() ? bossFor(player) : null;
        if (!current || !current.boss.isRegistered() || current.boss.getHitpoints() <= 0) {
          loops.delete(player);
          return this.stop();
        }
        tick++;
        if (tick % current.period === 0) boulderSpecial(player, current.boss, current.maxHit);
      }
    })(1, player, false));
  }

  /** Keeps Mother's client form (varbit 6522) and the special loop in step with the stage. */
  function sync(player) {
    if (!player) return;
    const stage = stageOf(player);
    if (stage >= STAGE_DKW_DEAD && stage < STAGE_MOTHER_DEAD) sendStyleVarbit(player);
    maybeStart(player);
  }

  function dealtDamage(event) {
    const { player, target, hit } = event;
    if (!player || !target || !hit) return;
    if (stageOf(player) < STAGE_DKW_DEAD || stageOf(player) >= STAGE_MOTHER_DEAD) return;
    if (bossOf(player, MOTHER_KEY) !== target) return;
    if (fireOut(player)) return;
    const type = hit.getCombatType?.();
    const style = type === CombatType.MELEE ? 0 : type === CombatType.RANGED ? 1 : type === CombatType.MAGIC ? 2 : null;
    if (style == null || style === (styles.get(player) ?? 0)) return;
    styles.set(player, style);
    transformMother(player, MOTHER_FORMS[style]);
    sendStyleVarbit(player);
  }

  /** Every battle form is a quest-only, owner-only spawn: the owner's fight decides what hurts him, whoever hits. */
  function motherImmune(event) {
    const attacker = event.attacker?.isPlayer?.() ? event.attacker.getAsPlayer() : null;
    const owner = event.npc?.getOwner?.() ?? attacker;
    if (!owner) return;
    if (!fireOut(owner)) {
      event.immune = true; // the Fire of Domination: nothing hurts him (Wiki)
    } else if (event.combatType === CombatType.MAGIC) {
      event.immune = true; // after the fire, Protect From Magic only (Wiki)
    }
  }

  function canTeleportFight(event) {
    const { player } = event;
    if (!player || event.allow === false) return;
    const stage = stageOf(player);
    if (stage < STAGE_DKW || stage >= STAGE_FIRE_OUT) return;
    if (!inFightArea(player)) return;
    event.allow = false; // no refusal message is sourced
  }

  function attach() {
    api.onPlayerDealtDamage(dealtDamage);
    api.onPlayerHitModify(motherMeleeLands);
    api.onNpcImmune([...MOTHER_FORMS], motherImmune);
    api.onCanTeleport(canTeleportFight);
    // Walking back into the hall from the town picks the fight up again (the prison has the quest file's own zone hook).
    api.onZoneEnter(HALL, ({ player }) => maybeStart(player));
  }

  return { attach, sync, stop, reset, motherFormId, transformMother, onFireOut };
};
