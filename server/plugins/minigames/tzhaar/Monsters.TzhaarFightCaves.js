// Volcanic creatures shared by the TzHaar Fight Cave and Fight Pit.
// Mechanics: https://oldschool.runescape.wiki/w/TzHaar_Fight_Cave#Monsters
// Animation/spotanim ids: RuneLite gameval (MAGMAQURIS_* = Tok-Xil, IGNIFERUM_* = Ket-Zek,
// LIZARD_CLERIC_* = Yt-MejKot, LORDMAGMUS_* = TzTok-Jad, TZHAAR_* spotanims).
const CombatAchievements = require("./CombatAchievements.TzhaarFightCaves");
module.exports = function registerTzhaarMonsters(api) {
  const {
    Animation, CombatFactory, CombatMethod, CombatType, Graphic, HitDamage, HitMask,
    MeleeCombatMethod, Misc, NpcIdentifiers: Npcs, PendingHit, Projectile, Skill, Task, TaskManager,
  } = api.core;

  // Every Yt-MejKot heal and every heal of Jad recorded on live (RSProx, rev 243): graphic 444 at height 256 on the
  // healed monster. A Yt-HurKot healing another healer shows it at 64 (below).
  const HEAL_GRAPHIC_HEIGHT = 256;
  const HEAL_GRAPHIC = Graphic.atHeight(444, HEAL_GRAPHIC_HEIGHT); // TZHAAR_HEAL
  const MEJKOT_HEAL_ANIM = new Animation(2639); // LIZARD_CLERIC_HEAL
  // Wiki: "restore up to 10 hitpoints". All 13 recorded heals were 10, each with a heal hitsplat (6) and the selfheal sound.
  const MEJKOT_MAX_HEAL = 10;
  const HEAL_SPLAT = { mine: 6, others: 6 };
  const SELFHEAL_SOUND = 167;
  // Recorded (two live runs, 37 heals): after a heal a Yt-MejKot attacked at least twice before healing again (or died
  // first). The Wiki only notes "They seem to heal themselves every two attacks".
  const MEJKOT_ATTACKS_BETWEEN_HEALS = 2;
  // Recorded (three live runs, 9 heals of others in reach, 30 attacks with one under half in sight): it heals a monster
  // whose own tile, its south-west corner, is up to 6 tiles from the Yt-MejKot's edge, and attacks it at 7, on every
  // approach of the third run. Edge to edge the two overlap: a Tok-Xil was healed 6 tiles off, another attacked at 5.
  // The heal takes the place of a melee attack, so it needs the player in reach, as the Wiki's "on a tile adjacent the
  // player" has it: all 60 heals and 187 attacks of the three runs came with the player beside it on its turn (their
  // tile at the end of the tick before), and on 395 ticks with a monster to heal and the player out of its reach it
  // healed on none. The Wiki has "any adjacent monster".
  const MEJKOT_HEAL_RANGE = 6;
  // Wiki (TzHaar Fight Cave, monsters): "Will sometimes heal themselves or adjacent Yt-HurKot that are below half hp
  // if they cannot reach Jad." Recorded (first live run, tick 3143): a Yt-HurKot the player had just hit, so fighting
  // them, took its attack turn to heal the healer beside it, then under half health (13 of 30 on its bar), by 5, with
  // graphic 444 at height 64, a heal hitsplat and the selfheal sound, not Jad, as near. It had stepped beside the
  // player for it, as every healer fighting the player did for each of its visible heals (83 in the ninth run, both
  // of the first). Recordings 83 (t8787) and 3276 (t18883) show a healer beside the player heal itself the same way,
  // and in a public run all four fighting healers attacked at least twice between heals, as a Yt-MejKot does. Its
  // reach for another healer beats the Wiki's "adjacent": of 21 recorded heals (83, 3276 and 911524) 15 came from 1
  // tile, 5 from 2 with both standing still (911524 t5931, 5943, 5955, 5972, 5984) and 1 from 3 (83 t8817), counted
  // from where the healer stepped to on its turn. None passed over a living healer under half 2 or 3 tiles off; no
  // turn shows one farther, so the end at 3 is ours. A healer fighting the player heals Jad on the same
  // every-third-action turn once no healer under half health is that near (below).
  const HURKOT_HEAL = 5;
  const HURKOT_HEAL_RANGE = 3;
  const HURKOT_HEAL_GRAPHIC = Graphic.atHeight(444, 64); // TZHAAR_HEAL
  // Recorded (rev 243, the ninth live run, wave 63, and the first): Jad is healed only under half health, and only
  // with the healer's own tile within 6 tiles of his south-west tile. Every one of the 76 recorded heals of him came
  // from 6 or fewer, 14 at exactly 6 and in all four directions, none from 7; the one that measured 7 was the
  // healer's tile mid-step, counted from where it stepped to. The Wiki (TzHaar Fight Cave, monsters) has "within
  // melee range of it, or ... in combat with the player and within 4 tiles of Jad", the Yt-HurKot page "unable to
  // restore Jad's health if they are more than 5 tiles away"; the recordings beat both ranges.
  const HURKOT_JAD_HEAL_RANGE = 6;
  /** Yt-MejKot or Yt-HurKot -> attacks since its last heal; absent until it has healed once. */
  const attacksSinceHeal = new WeakMap();
  // Recorded Jad tells: the ranged rock and the magic fireballs both show 3 ticks after his animation; the ranged
  // hit lands 5 ticks after it, the magic hit 4 (20 ranged and 16 magic attacks agree).
  const JAD_TELL_TICKS = 3;
  const JAD_RANGED_HIT_TICKS = 5;
  const JAD_MAGIC_HIT_TICKS = 4;
  const JAD_ATTACK_RANGE = 15;
  /** Wiki: Jad's magic blast hits 95; melee and ranged hit 97. */
  const JAD_MAGIC_MAX = 95;
  /** Wiki: a melee bite comes every 4 ticks, not his normal 8. */
  const JAD_MELEE_SPEED = 4;
  // Live's projectiles take 8 client cycles a tile, counted from the shooter's centre tile to the target's.
  const CYCLES_PER_TILE = 8;
  // Every recorded cave missile, Jad's fireballs too, ends at height 31 with progress 32.
  const MISSILE_END_HEIGHT = 31;
  const MISSILE_PROGRESS = 32;
  const JAD_FIREBALL_HEIGHT = 128;
  const CYCLES_PER_TICK = 30;
  const ACID_BURN_SOUND = 1184;

  function tilesBetween(from, to) {
    const a = Projectile.centreOf(from);
    const b = to.getLocation();
    return Math.max(Math.abs(a.getX() - b.getX()), Math.abs(a.getY() - b.getY()));
  }

  function playSound(player, id, delay = 0) {
    if (player?.isPlayer?.()) player.getPacketSender().sendSound(id, 0, delay);
  }

  // Tz-Kih drains prayer by the damage dealt plus one on every melee attack.
  class TzKihCombat extends MeleeCombatMethod {
    handleAfterHitEffects(hit) {
      const target = hit.getTarget();
      if (!target.isPlayer()) return;
      target.getSkillManager().decreaseCurrentLevel(Skill.PRAYER, hit.getTotalDamage() + 1, 0);
    }
  }

  // Tok-Xil and Ket-Zek: melee when adjacent, their missile otherwise. The missile's numbers are live's (RSProx,
  // rev 243, 127 Tok-Xil and 334 Ket-Zek shots): `delay` client cycles before it leaves, 8 a tile, start height
  // `startHeight`, ending at 31, progress 32; the hit lands floor(end / 30) ticks after the attack, and the Ket-Zek's
  // impact graphic is sent with the shot, delayed to its end.
  class TzhaarHybridCombat extends CombatMethod {
    constructor(style, meleeAnim, farAnim, missile) {
      super();
      this.farStyle = style;
      this.meleeAnim = new Animation(meleeAnim);
      this.farAnim = new Animation(farAnim);
      this.missile = missile;
      this.style = style;
      this.end = 0;
    }

    start(npc, target) {
      this.style = npc.calculateDistance(target) <= 1 ? CombatType.MELEE : this.farStyle;
      if (this.style === CombatType.MELEE) {
        npc.performAnimation(this.meleeAnim);
        return;
      }
      npc.performAnimation(this.farAnim);
      const { id, delay, startHeight, impact } = this.missile;
      this.end = delay + tilesBetween(npc, target) * CYCLES_PER_TILE;
      Projectile.createProjectile(npc, target, id, delay, this.end, startHeight, MISSILE_END_HEIGHT).withProgress(MISSILE_PROGRESS).sendProjectile();
      if (impact != null) target.performGraphic(Graphic.delayed(impact, this.end));
    }

    hits(npc, target) {
      if (this.style === CombatType.MELEE) return [new PendingHit(npc, target, this, 1)];
      const hit = new PendingHit(npc, target, this, Math.max(1, Math.floor(this.end / CYCLES_PER_TICK)));
      // Its landing sound replaces the player's block sound and hurt voice (rsprox 227/00551 ticks 269 and 882).
      if (this.missile.landSound != null) hit.silentImpact = true;
      return [hit];
    }

    handleAfterHitEffects(hit) {
      // The Tok-Xil's spines land with the acid_burn sound, hit or blocked (115 of its recorded hits).
      if (this.missile.landSound != null && hit.getCombatType?.() === this.farStyle) playSound(hit.getTarget(), this.missile.landSound);
    }

    attackDistance() {
      return 8;
    }

    type() {
      return this.style;
    }
  }

  // Wiki: the Tok-Xil's ranged attack has a range of 15 tiles. Retail (rsprox 551 and 83, rev 227.1): none attacked without
  // walking from farther than 15 footprint tiles, and walkers stopped at 13 to 15. The shared hybrid default is 8.
  const TOK_XIL_ATTACK_RANGE = 15;
  // Wiki: the Ket-Zek's magic attack is fired from a 15 tile range; the same captures show the same reach.
  const KET_ZEK_ATTACK_RANGE = 15;

  class TokXilCombat extends TzhaarHybridCombat {
    constructor() {
      super(CombatType.RANGED, 2628, 2633, { id: 443, delay: 32, startHeight: 64, landSound: ACID_BURN_SOUND });
    }

    attackDistance() {
      return TOK_XIL_ATTACK_RANGE;
    }
  }

  class KetZekCombat extends TzhaarHybridCombat {
    constructor() {
      super(CombatType.MAGIC, 2644, 2647, { id: 445, delay: 28, startHeight: 128, impact: 446 });
    }

    attackDistance() {
      return KET_ZEK_ATTACK_RANGE;
    }
  }

  // Yt-MejKot swaps an attack turn for a heal of up to 10 on itself or a creature within MEJKOT_HEAL_RANGE under half
  // health, then attacks MEJKOT_ATTACKS_BETWEEN_HEALS times before it can heal again. Only fellow members of a private
  // instance are considered. The turn is the combat method's below, so it comes only with the player in its reach.
  function mejKotHeal(npc, player) {
    if (!mayHeal(npc)) return false;
    const patient = findPatient(npc);
    if (!patient) return false;
    attacksSinceHeal.set(npc, 0);
    npc.performAnimation(MEJKOT_HEAL_ANIM);
    patient.performGraphic(HEAL_GRAPHIC);
    const healed = Math.min(MEJKOT_MAX_HEAL, patient.getDefinition().getHitpoints() - patient.getHitpoints());
    patient.heal(healed);
    patient.showHitsplat(healed, HEAL_SPLAT);
    playSound(player, SELFHEAL_SOUND);
    if (player?.isPlayer?.()) CombatAchievements.mejKotHealed(player);
    return true;
  }

  /** Both healers attack MEJKOT_ATTACKS_BETWEEN_HEALS times after a heal before they can heal again. */
  function mayHeal(npc) {
    const since = attacksSinceHeal.get(npc);
    return since === undefined || since >= MEJKOT_ATTACKS_BETWEEN_HEALS;
  }

  function noteHealerAttack(npc) {
    const since = attacksSinceHeal.get(npc);
    if (since !== undefined) attacksSinceHeal.set(npc, since + 1);
  }

  class YtMejKotCombat extends MeleeCombatMethod {
    start(npc, target) {
      this.healed = mejKotHeal(npc, target);
      if (this.healed) return;
      noteHealerAttack(npc);
      super.start(npc, target);
    }

    hits(npc, target) {
      return this.healed ? [] : super.hits(npc, target);
    }
  }

  // A Yt-HurKot fighting the player swaps an attack on them for a heal, so only with them in its reach (the combat
  // method's turn), then attacks twice before it can heal again: at its speed-4 attack a heal lands every 12 ticks.
  // It heals itself or a healer within HURKOT_HEAL_RANGE under half health, one at random, and failing that Jad. A heal of
  // Jad shows graphic 444 at height 256 on him with a heal hitsplat and the selfheal sound, a heal of a healer the
  // same at height 64.
  function hurKotHeal(npc, player) {
    if (!mayHeal(npc)) return false;
    const patients = [npc, ...fellows(npc)].filter((other) => other.getId() === Npcs.YT_HURKOT && underHalf(other)
      && healReach(npc, other) <= HURKOT_HEAL_RANGE);
    const patient = patients.length ? patients[Misc.getRandom(patients.length - 1)] : jadToHeal(npc);
    if (!patient) return false;
    attacksSinceHeal.set(npc, 0);
    npc.performAnimation(MEJKOT_HEAL_ANIM);
    patient.performGraphic(patient.getId() === Npcs.TZTOK_JAD ? HEAL_GRAPHIC : HURKOT_HEAL_GRAPHIC);
    const healed = Math.min(HURKOT_HEAL, patient.getDefinition().getHitpoints() - patient.getHitpoints());
    patient.heal(healed);
    patient.showHitsplat(healed, HEAL_SPLAT);
    playSound(player, SELFHEAL_SOUND);
    if (patient.getId() === Npcs.TZTOK_JAD && player?.isPlayer?.()) CombatAchievements.jadHealed(player);
    return true;
  }

  // Jad, when he is under half health, with the healer's own tile within HURKOT_JAD_HEAL_RANGE of his south-west tile.
  function jadToHeal(npc) {
    const jad = fellows(npc).find((other) => other.getId() === Npcs.TZTOK_JAD && other.getHitpoints() > 0);
    if (!jad || !underHalf(jad)) return null;
    const from = npc.getLocation(), to = jad.getLocation();
    return Math.max(Math.abs(from.getX() - to.getX()), Math.abs(from.getY() - to.getY())) <= HURKOT_JAD_HEAL_RANGE
      ? jad
      : null;
  }

  class YtHurKotCombat extends MeleeCombatMethod {
    start(npc, target) {
      this.healed = hurKotHeal(npc, target);
      if (this.healed) return;
      noteHealerAttack(npc);
      super.start(npc, target);
    }

    hits(npc, target) {
      return this.healed ? [] : super.hits(npc, target);
    }
  }

  // Style-fixed carrier for Jad's delayed hits: the shared Jad method's style has moved on by
  // the time the hit lands, and PendingHit reads its type when it is built.
  class FixedStyleCombat extends CombatMethod {
    constructor(style) {
      super();
      this.style = style;
    }

    type() {
      return this.style;
    }

    hits() {
      return [];
    }
  }

  const JAD_STYLES = {
    [CombatType.RANGED]: { anim: new Animation(2652), method: new FixedStyleCombat(CombatType.RANGED), hitTicks: JAD_RANGED_HIT_TICKS },
    [CombatType.MAGIC]: { anim: new Animation(2656), method: new FixedStyleCombat(CombatType.MAGIC), hitTicks: JAD_MAGIC_HIT_TICKS },
  };
  const JAD_MELEE_ANIM = new Animation(2655);
  // The tells as recorded: the ranged one is graphic 451 on the player's tile at height 92, with the firewave
  // impact on the player (157, 60 cycles on) and its sound; the magic one is 447 on Jad at height 512 and three
  // fireballs (448, 449, 450) leaving 2, 6 and 10 cycles on at height 128, the firewave impact and sounds timed
  // to the first.
  const JAD_ROCK_GRAPHIC = Graphic.atHeight(451, 92); // TZHAAR_ROCK_SMASH
  const JAD_FIRE_LAUNCH = Graphic.atHeight(447, 512); // TZHAAR_FIRE_SPIT_LAUNCH
  const JAD_FIREBALLS = [[448, 2, 0], [449, 6, 0], [450, 10, 2]]; // [spotanim, start, extra cycles at the end]
  const FIREWAVE_IMPACT = 157;
  const JAD_RANGED_IMPACT_DELAY = 60;
  const SOUND = { melee: 408, firebreath: 159, castAndFire: 162, firewaveHit: 163 };

  /** Jad's attack plays out only while both are still alive and in the world (a run ended by logout removes him). */
  function jadStillOn(jad, target) {
    return jad.getHitpoints() > 0 && target.getHitpoints() > 0 && jad.isRegistered() && target.isRegistered();
  }

  // Jad's ranged or magic hit is queued with his tell, landing hitTicks after his animation. A hit's protection prayer
  // is read the tick it is queued (CombatFactory.addPendingHit, in the player's turn), so the prayer that counts is the
  // one up as the rock or fireballs show, not the one at impact. Wiki (TzHaar Fight Cave, wave 63): "If you switch while
  // the projectile has already been unleashed, it will be too late, even if the projectile has not hit you yet." A
  // hit still on its way when he dies or leaves is dropped (HitQueue).
  function queueJadHit(jad, target, style) {
    const { method, hitTicks } = JAD_STYLES[style];
    const hit = new PendingHit(jad, target, method, hitTicks - JAD_TELL_TICKS);
    // Wiki: 97 melee/ranged but 95 magic. The cache's single max hit is 97, so clamp magic.
    if (style === CombatType.MAGIC) hit.setTotalDamage(Math.min(hit.getTotalDamage(), JAD_MAGIC_MAX));
    CombatFactory.addPendingHit(hit);
  }

  /** What the player sees JAD_TELL_TICKS after the animation: the rock coming down, or the fireballs leaving. */
  class JadTell extends Task {
    constructor(jad, target, style) {
      super(JAD_TELL_TICKS, jad, false);
      this.jad = jad;
      this.target = target;
      this.style = style;
    }

    execute() {
      this.stop();
      const { jad, target } = this;
      if (!jadStillOn(jad, target)) return;
      queueJadHit(jad, target, this.style);
      if (this.style === CombatType.RANGED) {
        if (target.isPlayer?.()) target.getPacketSender().sendGlobalGraphic(JAD_ROCK_GRAPHIC, target.getLocation().clone());
        target.performGraphic(Graphic.delayed(FIREWAVE_IMPACT, JAD_RANGED_IMPACT_DELAY));
        playSound(target, SOUND.firewaveHit);
        return;
      }
      jad.performGraphic(JAD_FIRE_LAUNCH);
      const flight = tilesBetween(jad, target) * CYCLES_PER_TILE;
      for (const [id, start, extra] of JAD_FIREBALLS) {
        Projectile.createProjectile(jad, target, id, start, start + flight + extra, JAD_FIREBALL_HEIGHT, MISSILE_END_HEIGHT)
          .withProgress(MISSILE_PROGRESS).sendProjectile();
      }
      const land = JAD_FIREBALLS[0][1] + flight;
      target.performGraphic(Graphic.delayed(FIREWAVE_IMPACT, land));
      playSound(target, SOUND.castAndFire);
      playSound(target, SOUND.firewaveHit, land);
    }
  }

  class TzTokJadCombat extends CombatMethod {
    start(jad, target) {
      const adjacent = jad.calculateDistance(target) <= 1;
      this.style = adjacent && Misc.getRandom(2) === 0
        ? CombatType.MELEE
        : Misc.getRandom(1) === 0 ? CombatType.RANGED : CombatType.MAGIC;
      if (this.style === CombatType.MELEE) {
        jad.performAnimation(JAD_MELEE_ANIM);
        playSound(target, SOUND.melee);
        // The 8-tick speed was already set from his base; the bite is 4.
        jad.getCombat().setAttackDelay(JAD_MELEE_SPEED);
        return;
      }
      jad.performAnimation(JAD_STYLES[this.style].anim);
      if (this.style === CombatType.MAGIC) playSound(target, SOUND.firebreath);
      TaskManager.submit(new JadTell(jad, target, this.style));
    }

    hits(jad, target) {
      if (this.style === CombatType.MELEE) return [new PendingHit(jad, target, this, 0)];
      return [];
    }

    attackDistance() {
      return JAD_ATTACK_RANGE;
    }

    type() {
      return this.style ?? CombatType.MAGIC;
    }
  }

  // Recorded (third live run): with itself and another monster both under half health and in reach, it healed the other
  // at ticks 507 and 649 and itself at 592 and 1026, not always the one lower on health: one of them at random.
  function findPatient(npc) {
    const patients = [npc, ...fellows(npc)]
      .filter((other) => underHalf(other) && healReach(npc, other) <= MEJKOT_HEAL_RANGE);
    return patients.length ? patients[Misc.getRandom(patients.length - 1)] : null;
  }

  function underHalf(npc) {
    return npc.getHitpoints() > 0 && npc.getHitpoints() < npc.getDefinition().getHitpoints() / 2;
  }

  /** The other NPCs of its private instance. */
  function fellows(npc) {
    const area = npc.getPrivateArea();
    // The cave's monsters are attached with add(), which getNpcs() (those that entered) leaves out, as
    // PrivateArea.destroy reads both.
    const npcs = new Set(area ? area.getNpcs() : []);
    for (const entity of area?.entities ?? []) if (entity?.isNpc?.()) npcs.add(entity);
    npcs.delete(npc);
    return [...npcs];
  }

  /** Tiles from the patient's own tile (its south-west corner) to the nearest tile of the healer. */
  function healReach(healer, patient) {
    const from = healer.getLocation(), to = patient.getLocation(), last = healer.getSize() - 1;
    const dx = Math.max(from.getX() - to.getX(), to.getX() - (from.getX() + last), 0);
    const dy = Math.max(from.getY() - to.getY(), to.getY() - (from.getY() + last), 0);
    return Math.max(dx, dy);
  }

  // Tz-Kek returns 1 damage to whoever hits it in melee, however hard the blow.
  const BIG_TZ_KEK = new Set([Npcs.TZ_KEK_3, Npcs.TZ_KEK_4]);
  function tzKekRecoil({ attacker, target, hit }) {
    if (!attacker?.isPlayer?.() || !target?.isNpc?.() || !BIG_TZ_KEK.has(target.getId())) return;
    if (hit.getCombatType() !== CombatType.MELEE) return;
    attacker.getCombat().getHitQueue().addPendingDamage([new HitDamage(1, HitMask.RED)]);
  }

  api.registerNpcCombatMethodProvider([Npcs.TZ_KIH_3, Npcs.TZ_KIH_4], TzKihCombat);
  api.registerNpcCombatMethodProvider([Npcs.TOK_XIL_4, Npcs.TOK_XIL_5], TokXilCombat);
  api.registerNpcCombatMethodProvider([Npcs.YT_MEJKOT, Npcs.YT_MEJKOT_2], YtMejKotCombat);
  api.registerNpcCombatMethodProvider(Npcs.YT_HURKOT, YtHurKotCombat);
  api.registerNpcCombatMethodProvider([Npcs.KET_ZEK, Npcs.KET_ZEK_2], KetZekCombat);
  api.registerNpcCombatMethodProvider(Npcs.TZTOK_JAD, TzTokJadCombat);
  api.onCombatHitResolved(tzKekRecoil);
};
