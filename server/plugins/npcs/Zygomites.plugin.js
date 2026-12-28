"use strict";

/**
 * Zygomites in combat, from plugins/npcs/data/zygomites.json (docs/dormant-npcs.md): beside the player a blow or a puff of
 * spores, from further away spores. Both are magic-based: they roll against Magic defence, while Protect from Melee blocks
 * the blow and Protect from Missiles the spores (Wiki: Magical melee, Magical ranged). Picking one out of the ground is
 * DormantNpcs', and finishing it with fungicide spray Finishers.Slayer's.
 */
const fs = require("fs");
const path = require("path");

let api = null;
let DATA = null;
let MethodClass = null;

function core() {
  return api.core;
}

function data() {
  DATA ??= JSON.parse(fs.readFileSync(path.join(__dirname, "data", "zygomites.json"), "utf8"));
  return DATA;
}

/** Whether the target touches the zygomite's footprint along an edge. */
function beside(npc, target) {
  const at = npc.getLocation();
  const to = target.getLocation();
  if (at.getZ() !== to.getZ()) return false;
  const reach = npc.getSize() - 1;
  const gapX = Math.max(0, at.getX() - to.getX(), to.getX() - at.getX() - reach);
  const gapY = Math.max(0, at.getY() - to.getY(), to.getY() - at.getY() - reach);
  return gapX + gapY === 1;
}

/** When the spores land, in client cycles. */
function landingCycle(npc, target) {
  const { start, perTile } = data().spores;
  return start + core().CombatPosition.projectileDistance(npc, target) * perTile;
}

function puff(npc, target) {
  const { Projectile } = core();
  const { projectile, start, startHeight, endHeight, progress } = data().spores;
  // Heights are sent four times over (PacketSender.sendProjectile). It leaves the south-west tile, as recorded.
  new Projectile(npc.getLocation(), target.getLocation(), target, projectile, start, landingCycle(npc, target),
    startHeight / 4, endHeight / 4, npc.getPrivateArea()).withAngle(0).withProgress(progress).sendProjectile();
}

function sendSound(target, id, delay = 0) {
  const { Sound, Sounds } = core();
  if (target.isPlayer()) Sounds.sendSound(target, new Sound(id, 1, delay, 0));
}

/** The combat method; the provider makes one per attack, so the style lives only for that attack. */
function method() {
  if (MethodClass) return MethodClass;
  const { CombatFactory, CombatMethod, CombatType, PendingHit, Animation } = core();
  MethodClass = class ZygomiteCombatMethod extends CombatMethod {
    constructor() {
      super();
      this.melee = false;
    }

    /** Which protection prayer blocks it. */
    type() {
      return this.melee ? CombatType.MELEE : CombatType.RANGED;
    }

    accuracyDefenceType() {
      return CombatType.MAGIC;
    }

    attackDistance() {
      return data().range;
    }

    attackSpeed(npc) {
      return npc.getCurrentDefinition().getAttackSpeed();
    }

    playsOwnAttackSound() {
      return true;
    }

    start(npc, target) {
      this.melee = beside(npc, target) && Math.random() < data().meleeChance;
      npc.performAnimation(new Animation(data().anim));
      if (!this.melee) puff(npc, target);
      sendSound(target, this.melee ? data().meleeSound : data().spores.sound);
    }

    hits(npc, target) {
      const end = landingCycle(npc, target);
      const hit = new PendingHit(npc, target, this, this.melee ? 0 : Math.max(1, Math.floor(end / 30)));
      if (!hit.isAccurate()) return [hit];
      const { melee, ranged } = data().maxHits[npc.getCurrentDefinition().getId()];
      CombatFactory.applyStyleDamage(hit, this.melee ? melee : ranged);
      if (!this.melee) sendSound(target, data().spores.impactSound, end);
      return [hit];
    }
  };
  return MethodClass;
}

function bind(pluginApi) {
  api = pluginApi;
}

module.exports = {
  name: "Zygomites",
  description: "Zygomite combat: a magic-based blow or a puff of spores beside the player, spores from up to five tiles away, each with its own max hit.",
  members: true,
  register(pluginApi) {
    bind(pluginApi);
    pluginApi.registerNpcCombatMethodProvider(Object.keys(data().maxHits).map(Number), method(), { singleton: false });
  },
  _test: { beside, data },
};
