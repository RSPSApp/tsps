"use strict";

/**
 * Basilisk Knights and their superior, the Basilisk Sentinel, in combat, from
 * plugins/npcs/data/basilisk-knights.json (docs/basilisk-knights.md).
 *
 * Wiki (Basilisk Knight/Strategies): they "use standard melee and magic attacks, both with a maximum
 * hit of 20", they "will attempt to enter melee range once engaged in combat", and out of melee range
 * only magic. Wiki (Basilisk Knight): out of melee range their
 * attack speed "will match the player's current attack speed ... but can only go as low as 4 ticks".
 * The rsprox capture of recording 1862 gives the rest: both styles beside the player, every 4 ticks,
 * the cast's projectile, impact graphic and sounds. Without a mirror shield the hits are Equipment.Slayer's.
 * The Sentinel fights the same way and also throws a stone orb (basilisks/Stone.Basilisks.js).
 */
const fs = require("fs");
const path = require("path");
const CloseIn = require("./CloseIn");
const Stone = require("./basilisks/Stone.Basilisks");

let api = null;
let DATA = null;

function core() {
  return api.core;
}

function data() {
  DATA ??= JSON.parse(fs.readFileSync(path.join(__dirname, "data", "basilisk-knights.json"), "utf8"));
  return DATA;
}

/** In melee range: beside it with that edge open. */
const inMelee = (npc, target) => CloseIn.inMelee(core(), npc, target);
/**
 * Whether it can't step closer, so it casts from where it stands (Wiki: they "attempt to enter melee range", and
 * out of it "only retaliate with Magic").
 */
const cannotCloseIn = (npc, target) => CloseIn.cannotCloseIn(core(), npc, target);

/**
 * When the cast lands, in client cycles: rec 1862 sends end 60 up to 3 tiles from the knight's centre
 * tile, then 6 more a tile (63 at 4, 69 at 5, 75 at 6), across 1,092 casts.
 */
function landingCycle(npc, target, magic = data().magic) {
  const { minEnd, base, perTile } = magic.projectile;
  const from = core().Projectile.centreOf(npc);
  const to = target.getLocation();
  const tiles = Math.max(Math.abs(from.getX() - to.getX()), Math.abs(from.getY() - to.getY()));
  return Math.max(minEnd, base + tiles * perTile);
}

/** Out of melee range, the player's own attack speed, no faster than 4 ticks (Wiki); 4 beside them (rec 1862). */
function speedAgainst(npc, target) {
  const floor = data().speed;
  if (!target || inMelee(npc, target) || !target.isPlayer?.()) return floor;
  const { CombatFactory, PluginManager } = core();
  // The player's swing interval after the onAttackSpeed hooks (league masteries, relics), as Combat swings it.
  const method = CombatFactory.getMethod(target);
  const raw = method?.attackSpeed?.(target) | 0;
  const own = PluginManager.emitAttackSpeed(target, npc, method?.type?.(), raw) | 0;
  return Math.max(floor, own);
}

function sendSounds(target, sounds) {
  if (!target.isPlayer?.()) return;
  const { Sound, Sounds } = core();
  for (const [id, delay] of sounds) Sounds.sendSound(target, new Sound(id, 1, delay, 0));
}

/**
 * The combat method, with the knight's or the Sentinel's `magic` cast; the provider makes one per attack, so the
 * style lives only for that attack.
 */
function method(magic = data().magic) {
  const { CombatMethod, CombatType, PendingHit, Animation, Graphic, Projectile } = core();
  return class BasiliskKnightCombatMethod extends CombatMethod {
    constructor(npc = null) {
      super();
      this.npc = npc;
      this.style = null;
      this.landing = 0;
    }

    /**
     * Until an attack starts, melee's, so the knight walks up to the player's side (not a diagonal);
     * magic's from wherever it can't step closer.
     */
    type() {
      if (this.style != null) return this.style;
      const target = this.npc?.getCombat?.()?.getTarget?.();
      return this.npc && !cannotCloseIn(this.npc, target) ? CombatType.MELEE : CombatType.MAGIC;
    }

    attackDistance() {
      return this.type() === CombatType.MAGIC ? data().magicRange : 1;
    }

    attackSpeed(character) {
      return speedAgainst(character, character.getCombat?.()?.getTarget?.());
    }

    start(character, target) {
      // Beside the player either style (rec 1862: melee, melee, then magic against a player beside it,
      // ticks 9686-9694); the split between them is ours. Out of range (only where it can't step closer)
      // only magic (Wiki).
      const melee = inMelee(character, target) && Math.random() < data().meleeChance;
      this.style = melee ? CombatType.MELEE : CombatType.MAGIC;
      if (melee) {
        character.performAnimation(new Animation(data().melee.anim));
        sendSounds(target, data().melee.sounds);
        return;
      }
      const { anim, projectile, impact, sounds, landSound } = magic;
      this.landing = landingCycle(character, target, magic);
      character.performAnimation(new Animation(anim));
      Projectile.createProjectile(character, target, projectile.id, projectile.start, this.landing,
        projectile.startHeight / 4, projectile.endHeight / 4)
        .withAngle(projectile.angle).withProgress(projectile.progress).sendProjectile();
      // Sent with the cast, timed to the landing, hit or miss (rec 1862: 597 of 603 casts at the recorder).
      target.performGraphic(new Graphic(impact.id, this.landing, impact.height));
      sendSounds(target, [...sounds, [landSound, this.landing]]);
    }

    hits(character, target) {
      const melee = this.type() === CombatType.MELEE;
      const delay = melee ? data().melee.hitDelay : Projectile.ticksToLand(this.landing || landingCycle(character, target, magic));
      return [new PendingHit(character, target, this, delay)];
    }
  };
}

/** The Sentinel's: the knight's attacks, and now and then the stone orb in place of one. */
function sentinelMethod() {
  const { CombatType } = core();
  const Knight = method({ ...data().magic, projectile: { ...data().magic.projectile, ...data().sentinel.projectile } });
  return class BasiliskSentinelCombatMethod extends Knight {
    /** The Wiki gives its speed as 4 without the knights' exception. */
    attackSpeed() {
      return data().speed;
    }

    start(character, target) {
      this.orb = Stone.ready(character, target);
      if (!this.orb) {
        super.start(character, target);
        return;
      }
      this.style = CombatType.MAGIC;
      Stone.throwAt(character, target);
    }

    hits(character, target) {
      return this.orb ? [] : super.hits(character, target);
    }
  };
}

module.exports = {
  name: "BasiliskKnights",
  description: "Basilisk Knight combat: walks into melee range, then melee or magic beside the player; magic from where it can't step closer, at the player's attack speed (4 ticks at the fastest), with the captured cast. The Basilisk Sentinel also throws an orb that encases a player who stands still in stone.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    pluginApi.registerNpcCombatMethodProvider(data().ids, method(), { singleton: false });
    Stone.bind(pluginApi);
    pluginApi.registerNpcCombatMethodProvider(data().sentinel.ids, sentinelMethod(), { singleton: false });
    pluginApi.onCustomEvent("player:world-input", Stone.struggleInStone);
    pluginApi.onCanAttack(Stone.refuseAttackInStone);
  },
  _test: { beside: CloseIn.beside, inMelee, cannotCloseIn, landingCycle, speedAgainst, method, data },
};
