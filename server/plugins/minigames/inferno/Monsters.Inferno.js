// Combat for the Inferno's creatures, waves 1-68 and TzKal-Zuk's summoned help.
// Mechanics: https://oldschool.runescape.wiki/w/The_Inferno#Monsters
// Animation ids are the per-NPC sets in data/definitions/npc-animations.json (RuneLite).
//
// Every creature's ranged and magic hit is queued on the tick it is fired, so the protection prayer
// that counts is the one up on the attack's tick (after that tick's clicks), whatever is up as it
// lands: the off-tick flicking of the Inferno relies on it. Melee lands on the tick it is thrown.
// JalTok-Jad keeps its own rule (its shot leaves three ticks after its tell).
/** How far what shoots does, and how far the ranger and the mage TzKal-Zuk calls. */
const RANGES = Object.freeze({ LONG_RANGE: 14, ZUK_WAVE_RANGE: 30 });

module.exports = function registerInfernoMonsters(api, hooks) {
  const {
    Animation, CombatFactory, CombatMethod, CombatType, Graphic, Misc, NpcIdentifiers: Npcs,
    PendingHit, PrayerHandler, Projectile, Task, TaskManager, World,
  } = api.core;

  const { LONG_RANGE, ZUK_WAVE_RANGE } = RANGES;
  // Wiki (Jal-MejRah): "a very short attack range compared to other Inferno creatures, at only
  // 4 squares" - the live bat reaches one tile further than the old 3.
  const BAT_RANGE = 4;
  const BAT_RUN_DRAIN = 3;
  // The stats a Jal-MejRah's successful bite can sap, all five at once (Wiki: "a chance to drain all
  // combat stats by 1 on every successful hit").
  const BAT_DRAINS = ["ATTACK", "STRENGTH", "DEFENCE", "RANGED", "MAGIC"];
  // The Wiki gives the chance no number; the recordings put it near one bite in ten (the drain shows
  // up a handful of times over a run's worth of bites). One in ten of the bites that land.
  const BAT_SAP_CHANCE = 10;
  const JAD_RANGE = 15;
  const JAD_LAUNCH_TICKS = 3;
  // Wiki (JalTok-Jad): it "can attack with melee every 4 ticks", against its usual 8.
  const JAD_MELEE_SPEED = 4;
  // Jal-Ak picks its style in its attack's turn and fires two ticks later. NPCs take their turn before
  // the player's clicks of that tick, so it sees the prayer as the player left it on the tick before:
  // the prayer up three ticks before the shot decides it, the Wiki's "3 ticks before each attack, it
  // will detect what protection prayer the player is using". Live: the prayer at the end of the tick
  // three before the shot predicts the style for all 226 of its shots under one protection prayer;
  // two before, 118 of them go the other way.
  const BLOB_SCAN_TICKS = 2;
  const JAL_ZEK_REVIVE_SPEED = 8;
  // rsprox (2026-11-16, three Ket-Rak fights): heights as the packet's / 4, times in client cycles.
  const JAD = {
    burst: 157, // the impact spotanim on the target, for both ranged and magic
    melee: { anim: 7590, sound: 408 },
    ranged: { anim: 7593, rocks: 451, rocksHeight: 92, sound: 163, burstDelay: 60, splatTicks: 2 },
    magic: {
      anim: 7592, sound: 159, launchSound: 162, impactSound: 163,
      // [projectile, start cycle, extra end cycles]: each ends 8 cycles a tile on from its start.
      fireballs: [[448, 2, 0], [449, 6, 0], [450, 10, 2]],
      cyclesPerTile: 8, startHeight: 128, endHeight: 31, progress: 32,
    },
  };

  // Carries a hit's style on its own: PendingHit reads the style from its method as it is
  // built, and an attack's method has usually moved on by then.
  class FixedStyle extends CombatMethod {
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

  const STYLES = {
    [CombatType.MELEE]: new FixedStyle(CombatType.MELEE),
    [CombatType.RANGED]: new FixedStyle(CombatType.RANGED),
    [CombatType.MAGIC]: new FixedStyle(CombatType.MAGIC),
  };

  /** Runs `action` after `ticks`, unless the NPC has died in the meantime. */
  function later(npc, ticks, action) {
    TaskManager.submit(new class extends Task {
      execute() {
        this.stop();
        if (npc.getHitpoints() > 0 && npc.isRegistered()) action();
      }
    }(Math.max(1, ticks), npc, false));
  }

  /**
   * Queues a hit of `style` now, to land `ticks` later. Its protection prayer is the one up on this
   * tick (the engine reads it after the target's clicks), not the one up as it lands. Live, every
   * creature: a prayer up on the attack's tick and down by the impact blocked all 492 such shots; one
   * up at the impact but not on the attack's tick let 18 of 34 through for damage. `Hit` is the
   * creature's own kind of PendingHit, if it has one.
   */
  function land(npc, target, style, ticks, Hit = PendingHit) {
    if (target.getHitpoints() <= 0 || !target.isRegistered()) return;
    CombatFactory.addPendingHit(new Hit(npc, target, STYLES[style], ticks));
  }

  // The waves' creatures' shots, as live sends them (rsprox: one tuple per id over every capture of
  // both runs, 1,470 shots): [start cycles, angle, progress, start height, end height], the heights
  // the packet's quarters. Every one of them flies 8 client cycles a tile - the player's own weapon
  // flies 5, which is what made the old engine default (40 cycles to launch, 10 a tile, 172 over
  // 124) read as a slow, high lob.
  const CREATURE_PROJECTILES = {
    1376: [28, 0, 32, 100, 31], // Jal-Zek's magic, the fireball off its staff
    1377: [60, 16, 0, 64, 31], // Jal-Xil's shot
    1380: [28, 16, 32, 40, 31], // Jal-Ak's magic
    1378: [10, 16, 32, 40, 31], // Jal-Ak's rock
    1381: [28, 16, 32, 20, 31], // Jal-AkRek-Mej's magic
    1379: [10, 16, 32, 20, 31], // Jal-AkRek-Xil's rock
    1382: [10, 16, 128, 50, 31], // Jal-MejRah's bite
  };
  const CREATURE_CYCLES_PER_TILE = 8;
  // What the shot lands with, on its own arrival tick: the blob family's magic zaps (3528) and rock
  // hits (3403) as synths delayed by the flight, and the mager's fireblast_impact (131) as a graphic
  // on the player at the projectile's end height. Live sends each of them on the cast's tick, its
  // delay the projectile's own travel (inferno1: 3528 243 times, 3403 208, 131 580).
  const CREATURE_IMPACTS = {
    1376: { graphic: 131, height: 124 },
    1380: { sound: 3528 }, 1381: { sound: 3528 },
    1378: { sound: 3403 }, 1379: { sound: 3403 },
  };
  // The attack sounds, on the animation's tick: the lava beast (595) opens a magic attack and a
  // melee one, and a rock throw is heard only as it lands (3403, above). The ranger's own (598)
  // comes 50 client cycles late when it shoots and at once when it swings. `npc-combat-sounds.json`
  // cannot carry a delay per style, so these four keep no `attack` entry there and send their own.
  const BLOB_ATTACK_SOUND = 595;
  const RANGER_ATTACK_SOUND = 598;
  const RANGER_ATTACK_DELAY = 50;

  /** Fires `projectileId`, and lands its hit and its impact when the shot arrives. */
  function fire(npc, target, projectileId, style, Hit) {
    const [start, angle, progress, startHeight, endHeight] = CREATURE_PROJECTILES[projectileId];
    const cycles = Projectile.arrivalCycles(npc, target, start, CREATURE_CYCLES_PER_TILE);
    Projectile.createProjectile(npc, target, projectileId, start, cycles, startHeight, endHeight)
      .withAngle(angle)
      .withProgress(progress)
      .sendProjectile();
    const impact = CREATURE_IMPACTS[projectileId];
    if (impact?.sound) synth(target, impact.sound, cycles);
    if (impact?.graphic && target.isPlayer()) {
      target.performGraphic(Graphic.atHeight(impact.graphic, impact.height, cycles));
    }
    // Live's splat comes once the flight's whole ticks run out, not on the tick it rounds up to: of the
    // 1,515 creature shots of both runs whose flight is not a whole number of ticks, 1,512 have a splat
    // on the rounded-down tick, and none has one on the rounded-up tick only. A 76-cycle fireball
    // lands two ticks out, not three.
    land(npc, target, style, Math.max(1, Math.floor(cycles / 30)), Hit);
  }

  const adjacent = (npc, target) => npc.calculateDistance(target) <= 1;
  const praying = (target, prayer) => target.isPlayer() && PrayerHandler.isActivated(target, prayer);

  // One style per attack, picked as it starts. `type()` is the style that decides how close
  // the creature has to get, so a hybrid keeps its distance between melee swings.
  class InfernoCombat extends CombatMethod {
    constructor({ melee, ranged, magic, range = LONG_RANGE, zukWaveId = -1, launchSounds = null }) {
      super();
      this.meleeAnim = melee ? new Animation(melee) : null;
      this.far = ranged ? { style: CombatType.RANGED, ...ranged } : magic ? { style: CombatType.MAGIC, ...magic } : null;
      this.range = range;
      this.zukWaveId = zukWaveId;
      this.launchSounds = launchSounds;
    }

    /** The attack sound this creature sends itself ([id, delay] by style), or none. */
    ownLaunchSound(style) {
      return this.launchSounds?.[style] ?? null;
    }

    /** Plays the launch sound of `style`, on this attack's tick, if the creature has one. */
    playLaunchSound(target, style) {
      const entry = this.ownLaunchSound(style);
      if (entry) synth(target, entry[0], entry[1]);
    }

    /** A creature with a launch sound of its own sends it instead of the captured one. */
    playsOwnAttackSound() {
      return this.launchSounds !== null;
    }

    chooseStyle(npc, target) {
      if (!this.far) return CombatType.MELEE;
      if (this.meleeAnim && adjacent(npc, target) && Misc.getRandom(1) === 0) return CombatType.MELEE;
      return this.far.style;
    }

    start(npc, target) {
      npc.__infernoLastStrike = World.getProcessCycle();
      this.style = this.chooseStyle(npc, target);
    }

    hits(npc, target) {
      if (this.style === CombatType.MELEE) {
        npc.performAnimation(this.meleeAnim);
        this.playLaunchSound(target, CombatType.MELEE);
        return [new PendingHit(npc, target, STYLES[CombatType.MELEE], 0)];
      }
      npc.performAnimation(new Animation(this.far.anim));
      this.playLaunchSound(target, this.far.style);
      fire(npc, target, this.far.projectile, this.style, this.Hit);
      return [];
    }

    /** The creature's own kind of PendingHit for its shots (the bat's bite), or the engine's. */
    get Hit() {
      return PendingHit;
    }

    attackDistance(npc) {
      if (!this.far) return 1;
      return npc.getId() === this.zukWaveId ? ZUK_WAVE_RANGE : this.range;
    }

    type() {
      return this.far ? this.far.style : CombatType.MELEE;
    }
  }

  // Jal-Nib: they only turn on the player once every support is down, and then every attack
  // lands, whatever the player wears (Wiki: Jal-Nib). On a support the hit is rolled as usual.
  // A support being eaten is audible (pillars.bin: lavabeast_attack 595, an area sound of range 7
  // at the nibbler, on the 251 attacks and the 251 support hitsplats alike) - the engine plays
  // nothing for an NPC-versus-support hit.
  const NIBBLER_ATTACK_SOUND = 595;
  const NIBBLER_ATTACK_SOUND_RADIUS = 7;

  class JalNibCombat extends InfernoCombat {
    constructor() {
      super({ melee: 7574 });
    }

    hits(npc, target) {
      if (target.isPlayer()) {
        npc.performAnimation(this.meleeAnim);
        return [new PendingHit(npc, target, STYLES[CombatType.MELEE], { delay: 0, rollAccuracy: false })];
      }
      // No hitsplat sound with it: live's 597 rides the nibbler being hit (13 of its 251 support
      // attacks had one, and those are the player's own hits landing on the same tick).
      const hits = super.hits(npc, target);
      const at = npc.getLocation();
      npc.__infernoRun?.player?.getPacketSender?.()?.sendAreaSound(NIBBLER_ATTACK_SOUND,
        at.getX(), at.getY(), at.getZ(), 1, 0, NIBBLER_ATTACK_SOUND_RADIUS);
      return hits;
    }
  }

  // Jal-MejRah: a short-range ranged bat whose bites sap run energy and, on a chance of the ones that
  // land, drain every combat stat by one - both prevented by Protect from Missiles (Wiki: Jal-MejRah,
  // and the update that stopped it draining run energy under the prayer). The bite takes nothing for
  // the bat itself: no recording shows its own levels rising.
  class JalMejRahCombat extends InfernoCombat {
    constructor() {
      super({ ranged: { anim: 7578, projectile: 1382 }, range: BAT_RANGE });
    }

    get Hit() {
      return BatBite;
    }
  }

  /**
   * A Jal-MejRah's bite: 3 run energy each (Wiki: "They drain 3 run energy per hit"), unless Protect from
   * Missiles covers it. The drain goes by the engine's own read of the protection prayer for the hit
   * (CombatFactory.applyProtectionPrayer, on the attack's tick after the player's clicks) and comes
   * with it, on the attack's tick, not as the bite lands. Live, every bat shot of both runs (the energy
   * update against Protect from Missiles at the end of the attack's tick): none of the 105 under the
   * prayer drained; each of the 74 drains came on its attack's tick, none on its landing tick. The
   * prayer switched on during the attack's tick stopped all 18 such drains; switched off during it,
   * all 9 such bites drained.
   */
  class BatBite extends PendingHit {
    constructor(attacker, target, method, delay) {
      super(attacker, target, method, delay);
      this.prayerProtected = false;
      // What the bite lands for is rolled by the hit queue, so the sap is read off the splat: "every
      // successful hit" is a bite that took hitpoints, and a missed one (a blue 0) takes nothing.
      if (target.isPlayer()) for (const part of this.getHits()) part.onApplied((taken) => sap(this, taken));
    }

    markImpactProtectionApplied() {
      if (!this.hasAppliedImpactProtection()) {
        this.prayerProtected = !this.bypassesProtectionPrayer()
          && PrayerHandler.isProtecting(this.getTarget(), this.getProtectionType());
        drainRun(this);
      }
      super.markImpactProtectionApplied();
    }
  }

  function drainRun(bite) {
    const target = bite.getTarget();
    if (!target.isPlayer() || bite.prayerProtected) return;
    target.setRunEnergy(Math.max(0, target.getRunEnergy() - BAT_RUN_DRAIN));
    target.getPacketSender().sendRunEnergy();
  }

  function sap(bite, taken) {
    if (bite.prayerProtected || taken <= 0 || Misc.getRandom(BAT_SAP_CHANCE - 1) !== 0) return;
    const skills = bite.getTarget().getSkillManager();
    for (const name of BAT_DRAINS) {
      const skill = api.core.Skill[name];
      const current = skills.getCurrentLevel(skill);
      if (current > 0) skills.setCurrentLevel(skill, current - 1, true);
    }
  }

  const BLOB_ATTACKS = {
    [CombatType.RANGED]: { anim: 7583, projectile: 1378 },
    [CombatType.MAGIC]: { anim: 7581, projectile: 1380 },
  };

  // Jal-Ak reads the player's protection prayer, then attacks with a style that prayer does
  // not cover. Unprotected, it picks at random - melee too, up close.
  class JalAkCombat extends InfernoCombat {
    constructor() {
      super({
        melee: 7582,
        ranged: BLOB_ATTACKS[CombatType.RANGED],
        launchSounds: {
          [CombatType.MELEE]: [BLOB_ATTACK_SOUND, 0],
          [CombatType.MAGIC]: [BLOB_ATTACK_SOUND, 0],
          [CombatType.RANGED]: null,
        },
      });
    }

    chooseStyle(npc, target) {
      if (praying(target, PrayerHandler.PROTECT_FROM_MAGIC)) return CombatType.RANGED;
      if (praying(target, PrayerHandler.PROTECT_FROM_MISSILES)) return CombatType.MAGIC;
      if (adjacent(npc, target) && Misc.getRandom(1) === 0) return CombatType.MELEE;
      return Misc.getRandom(1) === 0 ? CombatType.RANGED : CombatType.MAGIC;
    }

    hits(npc, target) {
      const style = this.style;
      later(npc, BLOB_SCAN_TICKS, () => {
        if (target.getHitpoints() <= 0) return;
        if (style === CombatType.MELEE) {
          if (!adjacent(npc, target)) return;
          npc.performAnimation(this.meleeAnim);
          this.playLaunchSound(target, style);
          CombatFactory.addPendingHit(new PendingHit(npc, target, STYLES[style], 0));
          return;
        }
        npc.performAnimation(new Animation(BLOB_ATTACKS[style].anim));
        this.playLaunchSound(target, style);
        fire(npc, target, BLOB_ATTACKS[style].projectile, style);
      });
      return [];
    }
  }

  // Jal-Zek can raise a fallen creature at half health instead of attacking, on the tile it faces: the
  // run plays the resurrect (7611), its message, its sound and the add on the same tick. The copies
  // TzKal-Zuk summons do not.
  class JalZekCombat extends InfernoCombat {
    constructor() {
      super({ melee: 7612, magic: { anim: 7610, projectile: 1376 }, zukWaveId: Npcs.JAL_ZEK_2 });
    }

    start(npc, target) {
      // Out of any revive's held facing, before this attack's own tryRevive holds it again.
      npc.setFlag?.("combat:keep-facing", false);
      this.reviving = npc.getId() === Npcs.JAL_ZEK && hooks.tryRevive(npc);
      // The engine asks attackSpeed() before start() runs, so it cannot see this attack's revive:
      // set the delay here instead. Wiki (Jal-Zek): it "will resume attacking 8 ticks after it uses
      // its special ability, on what would have been its second attack" - one slow cycle, then its
      // usual cadence.
      npc.getCombat().setAttackDelay(this.reviving ? JAL_ZEK_REVIVE_SPEED : super.attackSpeed(npc));
      if (!this.reviving) {
        super.start(npc, target);
        return;
      }
      // Live turns the mager back to the player one tick before it attacks again, not with the
      // attack itself (inferno2 [146]-[154]: the resurrect faces the revival tile at [146], the
      // player is faced at [153], the attack is [154]; so inferno1 [3423]/[3430]/[3431],
      // [3509]/[3516]/[3517], [3525]/[3532]/[3533], [9642]/[9649]/[9650]) - the corpse's facing
      // holds through the skipped cycle, then goes a tick before the resume. An entity facing,
      // live's `facing player=` (hooks.faceTarget), so the head keeps turning smoothly after it.
      later(npc, JAL_ZEK_REVIVE_SPEED - 1, () => {
        npc.setFlag?.("combat:keep-facing", false);
        hooks.faceTarget?.(npc, target);
      });
    }

    // The engine plays the captured attack sound after start(); a revive is not an attack, and
    // live sends no magmaquiris_attack with it (inferno1, all 33 revives; inferno2 [146]).
    playsOwnAttackSound() {
      return this.reviving;
    }

    hits(npc, target) {
      return this.reviving ? [] : super.hits(npc, target);
    }
  }

  // JalTok-Jad, as recorded (rsprox, TzHaar-Ket-Rak's First Challenge, three fights): each attack
  // is told by its animation, and its projectile or rocks leave three ticks later (T+3), when the
  // hit is rolled - so the protection prayer up on that tick is the one that counts.
  // - Magic (7592, synth 159): three fireballs at T+3 (synth 162), 8 cycles a tile; the splat as the
  //   first lands (T+3 up to 3 tiles away, T+4 at 5-7), the burst (spotanim 157, synth 163) with it.
  // - Ranged (7593): the rocks (map anim 451) fall on the target's tile at T+3 (synth 163), the
  //   burst 60 cycles later and the splat at T+5, wherever the target stood.
  // - Melee (7590, synth 408): lands at once, and the next attack comes 4 ticks later.
  // Up close it swung 5 of 7 times; it never walks.
  // The delay for the attack after this one is this attack's own: the combat engine asks
  // attackSpeed() before start() picks a style, so the style of the attack before this one is
  // stale there (a melee used to slow the next attack too, making Jad hit every 4 ticks twice
  // in a row). start() therefore sets the delay itself, for both cases.
  class JalTokJadCombat extends CombatMethod {
    start(jad, target) {
      npcStrike(jad);
      this.style = adjacent(jad, target) && Misc.getRandom(2) !== 0
        ? CombatType.MELEE
        : Misc.getRandom(1) === 0 ? CombatType.RANGED : CombatType.MAGIC;
      if (this.style === CombatType.MELEE) {
        jad.performAnimation(new Animation(JAD.melee.anim));
        synth(target, JAD.melee.sound);
      } else if (this.style === CombatType.RANGED) {
        jad.performAnimation(new Animation(JAD.ranged.anim));
      } else {
        jad.performAnimation(new Animation(JAD.magic.anim));
        synth(target, JAD.magic.sound);
      }
      // Wiki (JalTok-Jad): it "can attack with melee every 4 ticks", against its usual 8 (the
      // wave-68 trio's 9): a melee swing delays only the attack that follows it.
      jad.getCombat().setAttackDelay(this.style === CombatType.MELEE ? JAD_MELEE_SPEED : this.attackSpeed(jad));
    }

    hits(jad, target) {
      if (this.style === CombatType.MELEE) return [new PendingHit(jad, target, STYLES[CombatType.MELEE], 0)];
      const style = this.style;
      later(jad, JAD_LAUNCH_TICKS, () => {
        if (target.getHitpoints() <= 0 || !target.isRegistered()) return;
        const splat = style === CombatType.RANGED ? jadRocks(target) : jadFireballs(jad, target);
        CombatFactory.addPendingHit(new PendingHit(jad, target, STYLES[style], splat));
      });
      return [];
    }

    attackDistance() {
      return JAD_RANGE;
    }

    /**
     * The wave-68 Jads attack every 9 ticks; the wave-67 one and Zuk's summon keep their 8. The
     * engine asks this before start() picks the current attack's style, so it must not consult
     * the style: a melee only shortens the delay start() sets itself.
     */
    attackSpeed(jad) {
      return jad.__infernoAttackTicks ?? super.attackSpeed(jad);
    }

    type() {
      return CombatType.MAGIC;
    }
  }

  /** A synth for the player in the fight (live sends Jad's to its target only). */
  function synth(target, sound, delay = 0) {
    if (target.isPlayer()) target.getPacketSender().sendSound(sound, 0, delay);
  }

  /** The rocks of a ranged attack, falling on the target's tile now: returns the splat's delay. */
  function jadRocks(target) {
    const { ranged } = JAD;
    const tile = target.getLocation();
    const rocks = Graphic.atHeight(ranged.rocks, ranged.rocksHeight);
    if (target.isPlayer()) target.getPacketSender().sendGlobalGraphic(rocks, tile);
    else target.performGraphic(rocks);
    target.performGraphic(Graphic.delayed(JAD.burst, ranged.burstDelay));
    synth(target, ranged.sound);
    return ranged.splatTicks;
  }

  /** The three fireballs of a magic attack, off now: returns the splat's delay, as the first lands. */
  function jadFireballs(jad, target) {
    const { magic } = JAD;
    const tiles = Projectile.flightDistance(Projectile.centreOf(jad), target.getLocation(), target);
    let firstLands = 0;
    for (const [id, start, extra] of magic.fireballs) {
      const end = start + tiles * magic.cyclesPerTile + extra;
      if (firstLands === 0) firstLands = end;
      Projectile.createProjectile(jad, target, id, start, end, magic.startHeight, magic.endHeight)
        .withProgress(magic.progress)
        .withSource(null)
        .sendProjectile();
    }
    target.performGraphic(Graphic.delayed(JAD.burst, firstLands));
    synth(target, magic.launchSound);
    synth(target, magic.impactSound, firstLands);
    return Math.floor(firstLands / 30);
  }

  function npcStrike(npc) {
    npc.__infernoLastStrike = World.getProcessCycle();
  }

  const meleeOnly = (anim) => class extends InfernoCombat {
    constructor() {
      super({ melee: anim });
    }
  };

  api.registerNpcCombatMethodProvider(Npcs.JAL_NIB, JalNibCombat);
  api.registerNpcCombatMethodProvider(Npcs.JAL_MEJRAH, JalMejRahCombat);
  api.registerNpcCombatMethodProvider(Npcs.JAL_AK, JalAkCombat);
  api.registerNpcCombatMethodProvider(Npcs.JAL_AKREK_MEJ, class extends InfernoCombat {
    constructor() {
      super({
        magic: { anim: 7581, projectile: 1381 },
        launchSounds: { [CombatType.MAGIC]: [BLOB_ATTACK_SOUND, 0] },
      });
    }
  });
  api.registerNpcCombatMethodProvider(Npcs.JAL_AKREK_XIL, class extends InfernoCombat {
    constructor() {
      super({
        ranged: { anim: 7583, projectile: 1379 },
        launchSounds: { [CombatType.RANGED]: null },
      });
    }
  });
  api.registerNpcCombatMethodProvider(Npcs.JAL_AKREK_KET, meleeOnly(7582));
  api.registerNpcCombatMethodProvider([Npcs.JAL_IMKOT, Npcs.JAL_IMKOT_3], meleeOnly(7597));
  api.registerNpcCombatMethodProvider([Npcs.JAL_XIL, Npcs.JAL_XIL_2], class extends InfernoCombat {
    constructor() {
      super({
        melee: 7604,
        ranged: { anim: 7605, projectile: 1377 },
        zukWaveId: Npcs.JAL_XIL_2,
        launchSounds: {
          [CombatType.MELEE]: [RANGER_ATTACK_SOUND, 0],
          [CombatType.RANGED]: [RANGER_ATTACK_SOUND, RANGER_ATTACK_DELAY],
        },
      });
    }
  });
  // The Inferno's own Jal-healers fight with a plain melee swing (2637, lizard_cleric_attack);
  // registering them keeps the engine's generic NPC attack sound (394 `defiler_hit`, sent at range 0
  // and dropped by the client) off every swing, and leaves their captured 608 as the only one.
  api.registerNpcCombatMethodProvider([Npcs.YT_HURKOT_2, Npcs.YT_HURKOT_3], meleeOnly(2637));
  api.registerNpcCombatMethodProvider([Npcs.JAL_ZEK, Npcs.JAL_ZEK_2], JalZekCombat);
  api.registerNpcCombatMethodProvider([Npcs.JALTOK_JAD, Npcs.JALTOK_JAD_2, Npcs.JALTOK_JAD_3], JalTokJadCombat);

  return { later, land };
};
module.exports.RANGES = RANGES;
