"use strict";

/**
 * Drakes in combat, from plugins/npcs/data/drakes.json (docs/drakes.md).
 *
 * Wiki (Drake): a drake attacks with "Ranged" and "Ranged melee", both up to 15; its normal ranged
 * attacks are blocked by Protect from Missiles, and it "can perform melee attacks when players stand
 * diagonally from them". Wiki (Ranged melee): such an attack rolls against the target's ranged defence
 * but Protect from Melee blocks it, so the swing is a melee hit that rolls ranged accuracy.
 * The rsprox capture of recording 3014 gives the animations, the projectile, the sounds and the hit
 * delays: from range only the shot, beside the player either (ticks 221 and 225).
 *
 * After seven attacks comes a special (Wiki): the volcanic breath, or the Guardian Drake's stunning blow when it stands beside
 * the player. The data's `meta` has what the Wiki says of them and what is ours.
 */
const fs = require("fs");
const path = require("path");
const {
  DragonfireProtectionTier, emitDragonfireBreath, getDragonfireProtectionTier, initDragonfireProtectionCoreAccess, sendDragonfireMessages,
} = require("../combat/DragonfireProtection");

/** How far away the breath's impact is shown to players. */
const VIEW_DISTANCE = 15;

let api = null;
let DATA = null;
let MethodClass = null;
/** Drake -> its attacks since its last special. */
const attacks = new WeakMap();

function core() {
  return api.core;
}

function data() {
  DATA ??= JSON.parse(fs.readFileSync(path.join(__dirname, "data", "drakes.json"), "utf8"));
  return DATA;
}

/** The tiles a mobile covers: [minX, minY, maxX, maxY]. */
function footprint(mobile) {
  const at = mobile.getLocation();
  const size = Math.max(1, mobile.getSize?.() ?? 1);
  return [at.getX(), at.getY(), at.getX() + size - 1, at.getY() + size - 1];
}

/** Melee reach: the target touches the drake's footprint along an edge or at a corner (Wiki), on its floor. */
function adjacent(npc, target) {
  return npc.getLocation().getZ() === target.getLocation().getZ() && touches(footprint(npc), footprint(target));
}

function touches([ax, ay, bx, by], [cx, cy, dx, dy]) {
  const gapX = Math.max(0, cx - bx, ax - dx);
  const gapY = Math.max(0, cy - by, ay - dy);
  return Math.max(gapX, gapY) === 1;
}

/**
 * Where the shot starts: rec 3014 sends it one tile from the drake's centre toward the target (its
 * head), 1311,10236 for a drake at 1308,10235 with the player to the south-east and south.
 */
function launchTile(npc, target) {
  const centre = core().Projectile.centreOf(npc);
  const to = target.getLocation();
  return centre.transform(Math.sign(to.getX() - centre.getX()), Math.sign(to.getY() - centre.getY()));
}

/** When the shot lands, in client cycles: 57 + 3 a tile from where it starts (rec 3014: 63 at 2, 75 at 6, 78 at 7). */
function landingCycle(from, target) {
  const { base, perTile } = data().ranged.projectile;
  const to = target.getLocation();
  const tiles = Math.max(Math.abs(from.getX() - to.getX()), Math.abs(from.getY() - to.getY()));
  return base + tiles * perTile;
}

function sendSounds(target, sounds) {
  if (!target.isPlayer?.()) return;
  const { Sound, Sounds } = core();
  for (const [id, delay] of sounds) Sounds.sendSound(target, new Sound(id, 1, delay, 0));
}

/** Sends the shot after the target, or the breath at the tile they stand on. */
function shoot(npc, target, projectile, follows) {
  const { Projectile } = core();
  const { id, start, startHeight, endHeight, angle, progress } = projectile;
  const from = launchTile(npc, target);
  // Heights are sent four times over (PacketSender.sendProjectile).
  new Projectile(from, target.getLocation(), follows ? target : null, id, start, landingCycle(from, target),
    startHeight / 4, endHeight / 4, npc.getPrivateArea?.() ?? null)
    .withSource(npc).withAngle(angle).withProgress(progress).sendProjectile();
}

/** Runs `then` in `ticks` ticks unless the player has died or left by then. */
function later(ticks, target, then) {
  const { Task, TaskManager } = core();
  TaskManager.submit(new (class DrakeSpecialTask extends Task {
    execute() {
      this.stop();
      if (target.isRegistered() && target.getHitpoints() > 0) then();
    }
  })(ticks, target, false));
}

/** Which special the drake's next attack is, if it is one; counts the attack. */
function specialDue(npc, target, beside) {
  if (!target.isPlayer?.()) return null;
  const made = attacks.get(npc) ?? 0;
  const due = made >= data().attacksBeforeSpecial;
  attacks.set(npc, due ? 0 : made + 1);
  if (!due) return null;
  return beside && data().blowIds.includes(npc.getId()) ? "blow" : "breath";
}

/** What one of the breath's four hits does: the least and the most (Wiki). */
function breathDamage(player) {
  const { damage, protectedDamage } = data().breath;
  const tier = getDragonfireProtectionTier(player);
  const shield = core().CombatEquipment.hasDragonProtectionGear(player);
  if (tier >= DragonfireProtectionTier.SUPER_ANTIFIRE || (shield && tier >= DragonfireProtectionTier.ANTIFIRE)) return [0, 0];
  return shield || tier >= DragonfireProtectionTier.ANTIFIRE ? protectedDamage : damage;
}

function breathe(npc, target, method) {
  const { anim, sounds, projectile, landTicks } = data().breath;
  npc.performAnimation(new (core().Animation)(anim));
  shoot(npc, target, projectile, false);
  sendSounds(target, sounds);
  const tile = target.getLocation().clone();
  later(landTicks, target, () => breathLands(npc, target.getAsPlayer(), method, tile));
}

function breathLands(npc, player, method, tile) {
  const { CombatFactory, Graphic, Misc, PendingHit } = core();
  const { hits, impact } = data().breath;
  for (const viewer of npc.getPlayersWithinDistance(VIEW_DISTANCE)) viewer.getPacketSender().sendGlobalGraphic(new Graphic(impact), tile);
  if (npc.getHitpoints() <= 0 || player.isUntargetable() || !player.getLocation().equals(tile)) return;
  const [least, most] = breathDamage(player);
  // A dragonfire shield takes a charge from it, as from any dragonfire.
  sendDragonfireMessages(player, emitDragonfireBreath(npc, player, []));
  for (let i = 0; i < hits; i++) {
    const hit = new PendingHit(npc, player, method, { delay: i, damage: Misc.randomInclusive(least, most), rollAccuracy: false });
    hit.markProtectionBypassed();
    CombatFactory.addPendingHit(hit);
  }
}

function strike(npc, target, method) {
  const { anim, landTicks, maxHit } = data().blow;
  const { Animation, CombatFactory, Misc, PendingHit } = core();
  npc.performAnimation(new Animation(anim));
  // The blow falls around where it was aimed from: the drake following a player who steps back doesn't undo the step.
  const reach = footprint(npc);
  const floor = target.getLocation().getZ();
  later(landTicks, target, () => {
    if (!npc.isRegistered() || npc.getHitpoints() <= 0) return;
    if (target.getLocation().getZ() !== floor || !touches(reach, footprint(target))) return;
    const hit = new PendingHit(npc, target, method, { delay: 0, damage: Misc.randomInclusive(0, maxHit), rollAccuracy: false });
    hit.markProtectionBypassed();
    CombatFactory.addPendingHit(hit);
  });
}

/** The combat method; the provider makes one per attack, so the style lives only for that attack. */
function method() {
  if (MethodClass) return MethodClass;
  const { CombatMethod, CombatType, PendingHit, Animation } = core();
  MethodClass = class DrakeCombatMethod extends CombatMethod {
    constructor() {
      super();
      this.melee = false;
      /** "breath" or "blow" for the attack after seven; those bring their own hits. */
      this.special = null;
    }

    /** The swing is "Ranged melee" (Wiki): a melee hit, so Protect from Melee blocks it; the shot is ranged. */
    type() {
      return this.melee ? CombatType.MELEE : CombatType.RANGED;
    }

    /** Both styles roll ranged accuracy against ranged defence (Wiki: Ranged melee). */
    accuracyAttackType() {
      return CombatType.RANGED;
    }

    accuracyDefenceType() {
      return CombatType.RANGED;
    }

    /** Ours: no source gives the reach of the shot; core's NPC ranged reach. */
    attackDistance() {
      return data().range;
    }

    attackSpeed(character) {
      return character.getCurrentDefinition?.()?.getAttackSpeed?.() || 4;
    }

    start(character, target) {
      const beside = adjacent(character, target);
      this.special = specialDue(character, target, beside);
      this.melee = this.special === "blow";
      if (this.special) return this.melee ? strike(character, target, this) : breathe(character, target, this);
      // Beside the player either style (rec 3014: a shot at tick 221, a swing at 225); the split is ours.
      this.melee = beside && Math.random() < data().meleeChance;
      const style = this.melee ? data().melee : data().ranged;
      character.performAnimation(new Animation(style.anim));
      if (!this.melee) shoot(character, target, style.projectile, true);
      sendSounds(target, style.sounds);
    }

    hits(character, target) {
      if (this.special) return [];
      return [new PendingHit(character, target, this, (this.melee ? data().melee : data().ranged).hitDelay)];
    }

    /** The blow stuns as it lands, so one that was dropped or blocked doesn't. */
    handleAfterHitEffects(hit) {
      if (this.special === "blow") core().CombatFactory.stun(hit.getTarget(), data().blow.stunSeconds, true);
    }
  };
  return MethodClass;
}

function bind(pluginApi) {
  api = pluginApi;
  initDragonfireProtectionCoreAccess(pluginApi);
}

module.exports = {
  name: "Drakes",
  description: "Drake combat: a ranged shot from range, a ranged shot or a 'ranged melee' swing beside the player (diagonals too), the shot blocked by Protect from Missiles and the swing by Protect from Melee, with the captured animations, projectile and sounds, and the volcanic breath after seven attacks. The Guardian Drake also has its stunning blow.",
  members: true,
  register(pluginApi) {
    bind(pluginApi);
    pluginApi.registerNpcCombatMethodProvider(data().ids, method(), { singleton: false });
  },
  _test: { adjacent, launchTile, landingCycle, breathDamage, method, data },
};
