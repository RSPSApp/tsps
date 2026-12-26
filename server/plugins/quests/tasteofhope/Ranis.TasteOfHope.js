/**
 * A Taste of Hope, the Ranis Drakan fight: his attacks and his form changes.
 *
 * Forms (cache ids, changed with setNpcTransformationId as the Alchemical Hydra and the Abyssal
 * Sire change form): combat 8244, takeoff 8245, flying 8246, landing 8247, enrage 8248. On the
 * ground, adjacent he claws (8034), at range he casts grounded magic (8039) or
 * Blood Barrage (8041), which heals him half the damage dealt. Occasionally he charges (8035) and
 * explodes (8036), hitting up to 30, less the further away the player is (Wiki: down to 6). In the
 * air (8040) he casts flying magic and throws blood bombs at the tile the player stands on, hitting
 * up to 40 on that tile, his vyrewatch included; he keeps after his player while airborne (his
 * flying forms have no Attack, so he is never drawn back by being attacked). An explosion or bomb
 * reaches only a player still in the fight. Enraged he is much faster for a max hit of 6.
 * Protection prayers halve his ground hits but do not stop them (Wiki quest guide). Max hits are
 * the Wiki's 20 and 6, not the definitions', so the flying forms (which have no monster definition
 * of their own) keep them.
 *
 * Source: OSRS Wiki ("Ranis Drakan", "A Taste of Hope") and the cache for the form ids,
 * animations (claw 8034, charge 8035, release 8036, land 8037, takeoff 8038, grounded magic 8039,
 * flying magic 8040, barrage 8041) and spotanims (magic 1535, impact 1536). No recording of this
 * fight was found locally or in the public archive (searched 2026-12-26), so the rates are ours:
 * one ranged attack in three is Blood Barrage, he charges on every tenth attack, in the air magic
 * and bombs alternate, charge damage falls 30/18/6 with distance, a bomb lands three ticks after
 * it is thrown, and a form change takes two ticks.
 */
const FORM_COMBAT = 8244;
const FORM_TAKEOFF = 8245;
const FORM_FLYING = 8246;
const FORM_LANDING = 8247;
const FORM_ENRAGE = 8248;
const RANIS_IDS = [FORM_COMBAT, FORM_TAKEOFF, FORM_FLYING, FORM_LANDING, FORM_ENRAGE];

const SEQ_CLAW = 8034;
const SEQ_CHARGE = 8035;
const SEQ_RELEASE = 8036;
const SEQ_LAND = 8037;
const SEQ_TAKEOFF = 8038;
const SEQ_GROUNDED_MAGIC = 8039;
const SEQ_FLYING_MAGIC = 8040;
const SEQ_BARRAGE = 8041;
const SPOT_MAGIC = 1535;
const SPOT_IMPACT = 1536;

const MAX_HIT = 20;
const ENRAGE_MAX_HIT = 6;
const BOMB_MAX_HIT = 40;
const BARRAGE_CHANCE = 1 / 3;
const CHARGE_EVERY = 10;
const CHARGE_TICKS = 3;
const BOMB_TICKS = 3;
const FORM_TICKS = 2;
const MAGIC_DELAY = 2;
const GROUND_RANGE = 25;
const HEAL_SPLAT = { mine: 6, others: 6 };
/**
 * @param {object} ctx the quest's fight bookkeeping
 * @param {(player) => {ranis: object|null, phase: number, vyrewatch: Set<object>}|null} ctx.fightOf
 * @param {(player, npc, damage: number) => void} ctx.hurtVyrewatch a blood bomb landing on one of his vyrewatch
 * @param {(player) => boolean} ctx.inFight whether the player is still at his fight (his floor, near him)
 * @param {(player, npc) => void} ctx.healed his hitpoints rose (Blood Barrage): the fight saves them
 */
module.exports = function createTasteOfHopeRanis(api, ctx) {
  const {
    Animation, CombatMethod, CombatType, CountdownTask, Graphic, HitDamage, HitMask, PendingHit, PrayerHandler, Task, TaskManager,
  } = api.core;

  const npcPlayer = new WeakMap(); // ranis npc -> his player

  const random = ([min, max]) => min + Math.floor(Math.random() * (max - min + 1));
  const animate = (mobile, id, delay = 0) => mobile?.performAnimation(new Animation(id, delay));
  const chebyshev = (a, b) => Math.max(Math.abs(a.getX() - b.getX()), Math.abs(a.getY() - b.getY()));

  function fightOfNpc(npc) {
    const player = npcPlayer.get(npc);
    if (!player) return null;
    const fight = ctx.fightOf(player);
    return fight && fight.ranis === npc ? { player, fight } : null;
  }

  /** Runs in `ticks` unless the player left, died or the fight moved on. */
  function later(player, npc, ticks, run) {
    if (!CountdownTask || !TaskManager) {
      run();
      return;
    }
    TaskManager.submit(new CountdownTask(player, ticks, () => {
      if (player.isRegistered?.() === false || (player.getHitpoints?.() ?? 1) <= 0) return;
      const bound = fightOfNpc(npc);
      if (!bound || bound.player !== player) return;
      run(bound.fight);
    }));
  }

  function hurtPlayer(player, damage) {
    if (damage <= 0) return;
    player.getCombat().getHitQueue().addPendingDamage([new HitDamage(damage, HitMask.RED).markAttack()]);
  }

  /** The damage a charge explosion does at this distance: the Wiki's 30 down to 6 (ours: the steps). */
  function chargeDamage(distance) {
    const cap = distance <= 1 ? 30 : distance <= 3 ? 18 : 6;
    return random([0, cap]);
  }

  function landed(player, fight, blow, dealt) {
    if (blow !== "barrage" || dealt <= 0) return;
    const npc = fight.ranis;
    const healed = Math.min(Math.floor(dealt / 2), npc.getMaxHitpoints() - npc.getHitpoints());
    if (healed <= 0) return;
    npc.heal(healed);
    npc.showHitsplat(healed, HEAL_SPLAT);
    ctx.healed(player, npc);
  }

  /**
   * Airborne he cannot be attacked, so nothing draws him back to a player who left and came back (a
   * teleport, a relog): while he flies he keeps after his player whenever they are at the fight.
   */
  function keepAfter(player, npc) {
    if (!Task || !TaskManager) return;
    const fight = fightOfNpc(npc)?.fight;
    if (!fight || fight.watching) return;
    fight.watching = true;
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, npc, false); }
      execute() {
        const bound = fightOfNpc(npc);
        if (!bound || bound.player !== player || player.isRegistered?.() === false
          || (bound.fight.phase !== 1 && bound.fight.phase !== 3)) {
          this.stop();
          return;
        }
        if ((player.getHitpoints?.() ?? 1) > 0 && ctx.inFight(player) && npc.getCombat().getTarget() !== player) {
          npc.getCombat().attack(player);
        }
      }
      stop() { fight.watching = false; super.stop(); }
    })());
  }

  /** A blood bomb comes down on the tile the player stood on when it was thrown (Wiki: up to 40, his vyrewatch included). */
  function throwBomb(player, fight) {
    const npc = fight.ranis;
    const tile = player.getLocation().clone();
    animate(npc, SEQ_FLYING_MAGIC);
    player.getPacketSender().sendGraphic(new Graphic(SPOT_MAGIC), npc.getLocation());
    later(player, npc, BOMB_TICKS, (current) => {
      player.getPacketSender().sendGraphic(new Graphic(SPOT_IMPACT), tile);
      const damage = random([1, BOMB_MAX_HIT]);
      const at = (mobile) => mobile.getLocation().getX() === tile.getX() && mobile.getLocation().getY() === tile.getY();
      if (at(player) && ctx.inFight(player)) hurtPlayer(player, damage);
      // A copy: the quest may take a vyrewatch the bomb finishes out of the set.
      for (const vyrewatch of [...current.vyrewatch]) {
        if (at(vyrewatch)) ctx.hurtVyrewatch(player, vyrewatch, damage);
      }
    });
    return "bomb";
  }

  function chargeBlast(player, fight) {
    const npc = fight.ranis;
    animate(npc, SEQ_CHARGE);
    later(player, npc, CHARGE_TICKS, () => {
      if (ctx.fightOf(player)?.phase !== 0 && ctx.fightOf(player)?.phase !== 2) return;
      animate(npc, SEQ_RELEASE);
      if (!ctx.inFight(player)) return;
      player.getPacketSender().sendGraphic(new Graphic(SPOT_IMPACT), npc.getLocation());
      hurtPlayer(player, chargeDamage(chebyshev(player.getLocation(), npc.getLocation())));
    });
  }

  class RanisCombat extends CombatMethod {
    constructor(npc) {
      super();
      this.npc = npc;
      this.blow = null;
    }

    type() {
      const bound = fightOfNpc(this.npc);
      if (bound?.fight.phase === 4 || this.blow === "enrage" || this.blow === "melee") return CombatType.MELEE;
      return CombatType.MAGIC;
    }

    attackSpeed() {
      return fightOfNpc(this.npc)?.fight.phase === 4 ? 2 : 5;
    }

    attackDistance() {
      return fightOfNpc(this.npc)?.fight.phase === 4 ? 1 : GROUND_RANGE;
    }

    playsOwnAttackSound() {
      return true;
    }

    start(npc, target) {
      this.blow = null;
      const bound = fightOfNpc(npc);
      if (!bound || bound.player !== target) return;
      const { fight, player } = bound;
      const distance = chebyshev(npc.getLocation(), target.getLocation());
      if (fight.phase === 4) {
        this.blow = "enrage";
        animate(npc, SEQ_CLAW);
        return;
      }
      if (fight.phase === 1 || fight.phase === 3) {
        this.blow = ++fight.airAttacks % 2 === 0 ? throwBomb(player, fight) : "flymagic";
        if (this.blow === "flymagic") animate(npc, SEQ_FLYING_MAGIC);
        return;
      }
      if (++fight.attacks >= CHARGE_EVERY) {
        fight.attacks = 0;
        this.blow = "charge";
        chargeBlast(player, fight);
        return;
      }
      if (distance <= 1) {
        this.blow = "melee";
        animate(npc, SEQ_CLAW);
        return;
      }
      this.blow = Math.random() < BARRAGE_CHANCE ? "barrage" : "magic";
      animate(npc, this.blow === "barrage" ? SEQ_BARRAGE : SEQ_GROUNDED_MAGIC);
      if (this.blow === "barrage") {
        player.getPacketSender().sendGraphic(new Graphic(SPOT_MAGIC), target.getLocation());
      }
    }

    hits(npc, target) {
      const bound = fightOfNpc(npc);
      const blow = this.blow;
      if (!bound || !blow || blow === "bomb" || blow === "charge") return [];
      const { fight, player } = bound;
      const magic = blow !== "melee" && blow !== "enrage";
      const hit = new PendingHit(npc, target, this, {
        delay: magic ? MAGIC_DELAY : 0,
        bypassProtectionPrayer: true,
        rollAccuracy: true,
      });
      const max = blow === "enrage" ? ENRAGE_MAX_HIT : MAX_HIT;
      const rolled = hit.isAccurate() ? random([0, max]) : 0;
      const prayed = PrayerHandler.isActivated(
        player,
        magic ? PrayerHandler.PROTECT_FROM_MAGIC : PrayerHandler.PROTECT_FROM_MELEE
      );
      hit.setTotalDamage(prayed ? Math.floor(rolled / 2) : rolled);
      if (blow === "barrage") {
        later(player, npc, MAGIC_DELAY, () => landed(player, fight, blow, hit.getTotalDamage()));
      }
      return [hit];
    }
  }

  api.registerNpcCombatMethodProvider(RANIS_IDS, RanisCombat, { singleton: false });

  function setForm(player, npc, form, ticks, landedForm, seq) {
    const phase = ctx.fightOf(player)?.phase;
    npc.setNpcTransformationId(form);
    if (seq != null) animate(npc, seq);
    later(player, npc, ticks, () => {
      if (ctx.fightOf(player)?.phase === phase) npc.setNpcTransformationId(landedForm);
    });
  }

  return {
    /** Ranis is spawned: his attacks read the fight from here on. */
    bindFight(player, npc) {
      npcPlayer.set(npc, player);
      const fight = ctx.fightOf(player);
      if (fight && fight.ranis === npc) {
        fight.attacks ??= 0;
        fight.airAttacks ??= 0;
      }
    },
    /** The form a restored fight (saved phase) starts in. */
    applyForm(player, npc, phase) {
      if (phase === 1 || phase === 3) {
        npc.setNpcTransformationId(FORM_FLYING);
        keepAfter(player, npc);
      } else if (phase === 4) npc.setNpcTransformationId(FORM_ENRAGE);
    },
    takeoff(player, npc) {
      setForm(player, npc, FORM_TAKEOFF, FORM_TICKS, FORM_FLYING, SEQ_TAKEOFF);
      keepAfter(player, npc);
    },
    land(player, npc, enrage = false) {
      setForm(player, npc, FORM_LANDING, FORM_TICKS, enrage ? FORM_ENRAGE : FORM_COMBAT, SEQ_LAND);
    },
  };
};
