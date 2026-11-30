/**
 * The grid's two weapons with effects of their own (Wiki, each item's page); ids and numbers in
 * data `weapons`:
 *  - Thunder khopesh: a landed ordinary hit may call lightning down where the target stands; it
 *    strikes a moment later for up to half the max hit, a 3x3 area, with no accuracy roll or
 *    experience. Lingering Lightning (50% energy): two hits, and if either lands a certain bolt
 *    for up to the whole max hit.
 *  - The dogsword: Armadyl godsword's damage and accuracy, with the Bandos, Zamorak, Saradomin and
 *    Ancient godswords' effects on the hit, each run by that godsword's own special.
 * The lightning's look is as recorded (rsprox 3267, rev 234): a charge graphic on the target as the
 * bolt is called, the strike graphic on it and its tile three ticks later, and their sounds; the
 * special also has its own animation, graphic on the wielder and charge graphic and sound.
 * Its full damage to the Corporeal Beast when stabbing is the Beast's own Corpbane list.
 */
const Common = require("./Common.GridMaster");

const { weapons } = Common.DATA;

function objId(gameval) {
  return Common.core.CacheDefinitions.getObjId(gameval);
}

/** Whether `mobile` stands in the 3x3 around `tile`, with any of its tiles. */
function struck(tile, mobile) {
  const at = mobile.getLocation();
  const size = Math.max(1, mobile.getSize?.() ?? 1);
  const gap = (value, from) => Math.max(0, from - value, value - (from + size - 1));
  return at.getZ() === tile.z && gap(tile.x, at.getX()) <= 1 && gap(tile.y, at.getY()) <= 1;
}

/** The bolt lands on `tile`: the target if it is still there, and others content lets a splash hit. */
function strike(attacker, target, tile, maximum, random = Math.random) {
  const { CombatFactory, HitDamage, HitMask } = Common.core;
  const nearby = target.isNpc() ? attacker.getLocalNpcs() : attacker.getLocalPlayers();
  const victims = new Set([target, ...nearby].filter((mobile) => mobile && struck(tile, mobile) &&
    (mobile === target ? mobile.getHitpoints() > 0 : CombatFactory.canAttackSecondaryTarget(attacker, target, mobile))));
  for (const victim of victims) {
    const damage = Math.floor(random() * (maximum + 1));
    victim.getCombat().getHitQueue().addPendingDamage([new HitDamage(damage, damage > 0 ? HitMask.RED : HitMask.BLUE).setSource(attacker)]);
    victim.getCombat().addDamage(attacker, Math.min(damage, victim.getHitpoints()));
  }
}

function graphic(gameval) {
  const { CacheDefinitions, Graphic } = Common.core;
  return Graphic.atHeight(CacheDefinitions.getSpotanimId(gameval), 0);
}

function sound(player, id, delay = 0) {
  player.getPacketSender().sendSoundEffect(id, 1, delay, 0);
}

/** Calls a bolt onto where `target` stands now: `kind` is "passive" or "special" (data). */
function callLightning(attacker, target, kind) {
  const { Task, TaskManager, DamageFormulas, CombatType } = Common.core;
  const at = target.getLocation();
  const tile = { x: at.getX(), y: at.getY(), z: at.getZ() };
  const { lightning, passiveShare, specialShare } = weapons.khopesh;
  const share = kind === "special" ? specialShare : passiveShare;
  const maximum = Math.floor(DamageFormulas.sourceMaxHit(attacker, CombatType.MELEE) * share);
  target.performGraphic(graphic(lightning[kind].charge));
  sound(attacker, lightning[kind].sound.id, lightning[kind].sound.delay);
  TaskManager.submit(new (class extends Task {
    constructor() { super(weapons.khopesh.delayTicks); }
    execute() {
      this.stop();
      if (!attacker.isRegistered() || attacker.getHitpoints() <= 0) return;
      const { World, Location, CacheDefinitions } = Common.core;
      target.performGraphic(graphic(lightning.strike.graphic));
      World.sendLocalGraphics(CacheDefinitions.getSpotanimId(lightning.strike.graphic), new Location(tile.x, tile.y, tile.z));
      sound(attacker, lightning.strike.sound.id, lightning.strike.sound.delay);
      strike(attacker, target, tile, maximum);
    }
  })());
}

/** The special's combat method, whose hits are no ordinary ones. */
let lingeringLightning = null;

function passive({ attacker, target, hit }, call = callLightning, random = Math.random) {
  if (!target || !Common.isPlaying(attacker) || hit.getCombatMethod() === lingeringLightning) return;
  if (!hit.isAccurate() || hit.getCombatType() !== Common.core.CombatType.MELEE) return;
  const weapon = attacker.getEquipment().get(Common.core.Equipment.WEAPON_SLOT)?.getId?.();
  if (weapon === objId(weapons.khopesh.item) && random() < weapons.khopesh.chance) call(attacker, target, "passive");
}

function registerSpecials(api) {
  const { CombatSpecial, MeleeCombatMethod, Animation, ItemIdentifiers } = Common.core;
  const { khopesh, dogsword } = weapons;

  lingeringLightning = new (class extends MeleeCombatMethod {
    start(character) {
      CombatSpecial.drain(character, khopesh.drain);
      character.performAnimation(new Animation(Common.core.CacheDefinitions.getSeqId(khopesh.special.animation)));
      character.performGraphic(graphic(khopesh.special.graphic));
    }

    handleAfterHitEffects(hit) {
      if (hit.isAccurate()) callLightning(hit.getAttacker(), hit.getTarget(), "special");
    }
  })();
  api.registerCombatSpecial({
    id: "thunder_khopesh", itemIds: [objId(khopesh.item)], drainAmount: khopesh.drain,
    strengthMultiplier: 1, accuracyMultiplier: 1, traits: { hitCount: 2 }, combatMethod: lingeringLightning,
  });

  const others = dogsword.effects.map((name) => ItemIdentifiers[name]);
  const judgement = new (class extends MeleeCombatMethod {
    start(character) {
      CombatSpecial.drain(character, dogsword.drain);
      character.performAnimation(new Animation(Common.core.CacheDefinitions.getSeqId(dogsword.animation)));
      character.performGraphic(graphic(dogsword.graphic));
      if (character.isPlayer()) sound(character, dogsword.sound);
    }

    handleAfterHitEffects(hit) {
      for (const id of others) CombatSpecial.getForWeaponId(id)?.getCombatMethod().handleAfterHitEffects(hit);
    }
  })();
  api.registerCombatSpecial({
    id: "dogsword", itemIds: [objId(dogsword.item)], drainAmount: dogsword.drain,
    strengthMultiplier: 1.375, accuracyMultiplier: 2,
    // As the Armadyl godsword: the godsword's 1.1, floored, then 1.25, against slash defence.
    traits: { hitCount: 1, accuracyMultiplier: 2, damageMultiplierStages: [1.1, 1.25], meleeDefenceBonusIndex: 1 },
    combatMethod: judgement,
  });
}

module.exports = function attach(api) {
  registerSpecials(api);
  api.onCombatHitResolved((event) => passive(event));
};

Object.assign(module.exports, { struck, strike, passive, callLightning, registerSpecials });
