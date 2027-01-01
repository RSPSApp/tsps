/**
 * The cannon turning and firing, as captured (docs/dwarf-cannon.md): the tick after "Fire" the
 * firing flag goes out, and from the tick after that the barrel turns one step a tick. On a tick
 * when something is in the direction it faces, it fires first, then turns, in the same tick. The
 * hit lands the next tick, as the owner's, for 2 Ranged XP per damage and no Hitpoints XP (Wiki).
 */
const Cannon = require("./Common.DwarfCannon");
const Data = require("./Data.DwarfCannon");
const Ammo = require("./Ammo.DwarfCannon");
const Decay = require("./Decay.DwarfCannon");
const SeaCombat = require("../../skills/sailing/seacombat/Common.SeaCombat");

/** Captured once (rsprox 1510), red. */
const OUT_OF_AMMO = "<col=ef1020>Your cannon is out of ammo.</col>";
const SEARCH_RANGE = 20;
// All Settings 248-250: the low ammo popup (on/off and its amount) and the out of ammo popup.
const LOW_NOTIFICATION_VARBIT = 14175;
const LOW_AMOUNT_VARBIT = 14176;
const NO_AMMO_NOTIFICATION_VARBIT = 14177;
const NOTIFICATION_TITLE = "Dwarf multicannon";

let cannonballMethod = null;

/** The hit's combat method: Ranged, with nothing of its own to do. */
function method() {
  if (cannonballMethod) return cannonballMethod;
  const { CombatMethod, CombatType } = Cannon.core;
  cannonballMethod = new (class CannonballMethod extends CombatMethod {
    type() {
      return CombatType.RANGED;
    }

    hits() {
      return [];
    }
  })();
  return cannonballMethod;
}

/** The cannon's own task, for as long as it stands: decay, then turning and firing. */
function start(cannon) {
  const { core } = Cannon;
  core.TaskManager.submit(new (class extends core.Task {
    constructor() {
      super(1, null, true);
    }

    execute() {
      if (cannon.gone) {
        this.stop();
        return;
      }
      // On the break tick live turns one final step before breaking on the same tick (rsprox.com 84ffdbe8 t3031).
      if (!cannon.broken && cannon.age + 1 < Data.LOSE_TICKS) tick(cannon);
      if (!cannon.gone) Decay.tick(cannon);
    }
  })());
}

function tick(cannon) {
  if (!cannon.firing) return;
  const owner = cannon.player;
  if (!owner || owner.isRegistered?.() === false) {
    Ammo.stopFiring(cannon);
    return;
  }
  const since = Cannon.core.World.getProcessCycle() - cannon.firedAt;
  if (since < 1) return;
  if (since === 1) {
    owner.getPacketSender().sendConfig(Data.VARP.FIRING, Data.FIRING_FLAG);
    return;
  }
  const kind = Cannon.KINDS[cannon.kind];
  const aimed = targetFor(cannon, owner);
  const target = aimed && mayFire(owner, aimed) ? aimed : null;
  if (target) {
    Cannon.animate(cannon, kind.fire + cannon.direction);
    Cannon.areaSound(cannon.sw, Data.SOUND.FIRE, cannon.area);
    shoot(cannon, owner, target);
  }
  cannon.direction = (cannon.direction + 1) % Data.DIRECTIONS.length;
  Cannon.areaSound(cannon.sw, Data.SOUND.TURN, cannon.area);
  Cannon.animate(cannon, kind.turn + cannon.direction);
  if (target) ammoNotification(owner, Cannon.balls(cannon));
  if (target && Cannon.balls(cannon) === 0) {
    Ammo.stopFiring(cannon);
    owner.sendMessage(OUT_OF_AMMO);
  }
}

/**
 * After a shot: the popup the owner chose, when the cannon is down to the low amount or empty. The
 * red chat line for an empty cannon is always sent. Ours: the popups' wording.
 */
function ammoNotification(owner, balls) {
  const sender = owner.getPacketSender();
  let text = null;
  if (balls === 0) {
    if (sender.getVarbit(NO_AMMO_NOTIFICATION_VARBIT)) text = "Your cannon is out of ammo.";
  } else if (sender.getVarbit(LOW_NOTIFICATION_VARBIT) && balls === sender.getVarbit(LOW_AMOUNT_VARBIT)) {
    text = "Your cannon is low on ammo.";
  }
  if (text) Cannon.api?.emitCustomEvent("notification:show", { player: owner, title: NOTIFICATION_TITLE, text });
}

/** Whether anything its owner wears or does holds this shot back ("dwarf-cannon:before-shot"). */
function mayFire(owner, target) {
  const event = { player: owner, target, allow: true };
  Cannon.api?.emitCustomEvent("dwarf-cannon:before-shot", event);
  return event.allow;
}

/** Whether the cannon may shoot `npc` for `owner` (Wiki: singles only at what attacks you). */
function canTarget(owner, npc) {
  const { CombatFactory, CanAttackResponse, TimerKey } = Cannon.core;
  if (!npc.isRegistered() || npc.getHitpoints() <= 0 || npc.isUntargetable() || npc.isDyingFunction?.()) return false;
  if (npc.getOwner?.() != null && npc.getOwner() !== owner) return false;
  if (npc.getPrivateArea() !== owner.getPrivateArea()) return false;
  const definition = npc.getCurrentDefinition(owner); // as its owner sees it: a risen Rock Crab, a Soulless
  if (!definition?.getActions?.()?.includes("Attack")) return false;
  if (Data.NO_CANNON_NPCS.includes(definition.getName())) return false;
  // Wiki (Dwarf multicannon, 18 March 2026): "no longer fires at sea creatures".
  if (SeaCombat.creatureOf(npc)) return false;
  if (npc.getTimers().has(TimerKey.ATTACK_IMMUNITY)) return false;
  if (!CombatFactory.multiCombatBetween(owner, npc)) {
    const ownerFoe = owner.getCombat().getAttacker();
    if (ownerFoe && ownerFoe !== npc && ownerFoe.getHitpoints() > 0) return false;
    const npcFoe = npc.getCombat().getAttacker();
    if (npcFoe && npcFoe !== owner) return false;
  }
  return CombatFactory.canAttackByPolicy(owner, npc) === CanAttackResponse.CAN_ATTACK;
}

/**
 * In the facing direction's zone, in sight of the cannon, and a fair target; what attacks the owner first. None while
 * the owner isn't in the cannon's private area (or the open world with it).
 */
function targetFor(cannon, owner) {
  const { RegionManager } = Cannon.core;
  const { centre, area = null } = cannon;
  if ((owner.getPrivateArea?.() ?? null) !== area) return null;
  let best = null;
  for (const npc of Cannon.core.World.getNpcs()) {
    if (!npc) continue;
    const at = npc.getLocation();
    if (at.getZ() !== centre.getZ() || !at.isWithinDistance(centre, SEARCH_RANGE)) continue;
    if (!Data.inZone(cannon.direction, at.getX() - centre.getX(), at.getY() - centre.getY())) continue;
    if (!canTarget(owner, npc)) continue;
    const size = npc.getSize();
    if (!RegionManager.canProjectileAttackBounds(cannon.sw, at, 3, 3, size, size, area)) continue;
    if (owner.getCombat().getAttacker() === npc) return npc;
    if (!best || at.getDistance(centre) < best.getLocation().getDistance(centre)) best = npc;
  }
  return best;
}

/**
 * Wiki: the roll is the owner's Ranged accuracy with a ranged weapon and their melee accuracy
 * otherwise, any magic staff included; a powered staff takes whichever of the two is higher. One
 * with no charges casts nothing, so it counts as any other staff.
 */
function accuracyStyle(owner, npc) {
  const { CombatFactory, CombatType, AccuracyFormulasDpsCalc } = Cannon.core;
  const method = CombatFactory.getMethod(owner);
  if (method.type() === CombatType.RANGED) return CombatType.RANGED;
  if (method.poweredStaff !== true || method.poweredStaffCharged?.(owner) === false) return CombatType.MELEE;
  const attack = (style) => AccuracyFormulasDpsCalc.specialRolls(owner, npc, style, CombatType.RANGED, "heavy")?.attack ?? 0;
  return attack(CombatType.RANGED) > attack(CombatType.MELEE) ? CombatType.RANGED : CombatType.MELEE;
}

/** One ball (granite first): projectile now, the hit next tick (its Ranged XP in payExperience). */
function shoot(cannon, owner, npc) {
  const { Projectile, PendingHit, CombatFactory, CombatType, AccuracyFormulasDpsCalc } = Cannon.core;
  const granite = cannon.granite > 0;
  if (granite) cannon.granite--;
  else cannon.steel--;
  Cannon.sendVars(cannon);
  Cannon.save(cannon);

  const at = npc.getLocation();
  const distance = Math.max(Math.abs(at.getX() - cannon.centre.getX()), Math.abs(at.getY() - cannon.centre.getY()));
  const cycles = Data.PROJECTILE.baseCycles + distance * Data.PROJECTILE.cyclesPerTile;
  new Projectile(cannon.centre, Projectile.centreOf(npc), npc, granite ? Data.PROJECTILE.granite : Data.PROJECTILE.steel,
    0, cycles, Data.PROJECTILE.startHeight, Data.PROJECTILE.endHeight, cannon.area ?? null)
    .withAngle(Data.PROJECTILE.angle).withProgress(Data.PROJECTILE.progress).sendProjectile();

  const style = accuracyStyle(owner, npc);
  const accurate = AccuracyFormulasDpsCalc.rollAccuracy(owner, npc, style, CombatType.RANGED, "heavy");
  const max = granite ? Data.MAX_HIT.granite : Data.MAX_HIT.steel;
  const damage = accurate ? Math.floor(Math.random() * (max + 1)) : 0;
  const hit = new PendingHit(owner, npc, method(), { damage, delay: 0, rollAccuracy: false, experience: false, noWeapon: true, handleAfterHitEffects: false });
  CombatFactory.addPendingHit(hit);
}

/**
 * A cannonball's Ranged XP, paid on the damage it deals when it lands: the target's own hit hooks (a harpie bug swarm
 * without a lit bug lantern, a kurask) may zero it after the roll.
 */
function payExperience({ attacker, hit }) {
  if (!cannonballMethod || hit?.getCombatMethod?.() !== cannonballMethod || !attacker?.isPlayer?.()) return;
  const damage = hit.getTotalDamage();
  if (damage > 0) attacker.getAsPlayer().getSkillManager().addExperience(Cannon.core.Skill.RANGED, damage * Data.RANGED_XP_PER_DAMAGE, true);
}

module.exports = { start, tick, canTarget, targetFor, shoot, payExperience, ammoNotification, OUT_OF_AMMO };
