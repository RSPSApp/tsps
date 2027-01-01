/**
 * The respiratory systems (Wiki: Respiratory system), as captured:
 * - only magic, ranged or a halberd can hurt them: other melee is refused (Lair's canAttack,
 *   silently — no live line is known; ours) and a hit that lands anyway does nothing;
 * - while the tentacles guard them, a hit does 0-3 whatever it rolled, with "You can't deal much
 *   damage with those tentacles getting in the way.";
 * - with the Sire stunned, a hit does at least half the player's maximum hit, and a demonbane
 *   hit (holy water aside) that lands destroys one outright (Wiki, Poll 84);
 * - they regain a hitpoint every 5 seconds (Fight, Wiki);
 * - one destroyed shows its hitsplat on the killing tick and goes the tick after, with its 50
 *   Slayer experience (Wiki); its dying vent NPC (nexus_lung_death) and the invisible blocker come
 *   a tick later still, the dead vent 7 ticks after them (live recording, 11 lungs).
 */
const Common = require("./Common.AbyssalSire");
const { isDemonbaneHit } = require("../../combat/effects/Demonbane.EquipmentEffects");
const { attackWeaponName } = require("../../combat/effects/AttackWeapon");

const HOLY_WATER = "holy water";
/** Ticks between the tentacles message, so a fast weapon doesn't flood the chat. */
const MESSAGE_TICKS = 5;

/**
 * A halberd is the one melee weapon that reaches a respiratory system (Wiki: Respiratory
 * system): the HALBERD weapon interface, or the weapon's name — a crystal halberd has no
 * interface in the item data (as God Wars' flying-monster check matches names).
 */
function isHalberd(player, hit = null) {
  const { WeaponInterfaces } = Common.core;
  if (WeaponInterfaces && player?.getWeapon?.() === WeaponInterfaces.HALBERD) return true;
  return /halberd/i.test(attackWeaponName(hit, player));
}

/**
 * `canAttack`'s answer for a lung: false (refused, silently — no live refusal line is
 * known) when a player's melee weapon is not a halberd; null otherwise.
 */
function deniesLungMelee(attacker, target, method) {
  if (!attacker?.isPlayer?.() || target?.getId?.() !== Common.data.npcs.lung) return null;
  if (method?.type?.() !== Common.core.CombatType.MELEE) return null;
  return isHalberd(attacker.getAsPlayer()) ? null : false;
}

function lungOf(npc) {
  const lair = npc?.__sireLair;
  if (!lair || npc.getId() !== Common.data.npcs.lung) return null;
  return lair.lungs.find((lung) => lung.npc === npc) ?? null;
}

function setDamage(hit, damage) {
  const parts = hit.getHits();
  parts.forEach((part, index) => part.setDamage(index === 0 ? damage : 0));
  hit.updateTotalDamage();
}

/** The top of the attack's own roll; one that rolled none (a fixed hit) has the player's maximum hit. */
function maxHitOf(player, hit) {
  const rolled = Math.max(0, ...hit.getHits().map((part) => part.getRolledMaximum?.() ?? 0));
  if (rolled > 0) return rolled;
  const { DamageFormulas } = Common.core;
  return Math.max(0, DamageFormulas.sourceMaxHit(player, hit.getCombatType()) || 0);
}

function lungHit({ npc, hit }) {
  const lung = lungOf(npc);
  if (!lung) return;
  const fight = npc.__sireLair.fight;
  const attacker = hit.getAttacker?.();
  if (!fight || attacker !== fight.player || lung.dead) {
    setDamage(hit, 0);
    return;
  }
  fight.lastHitAt = fight.tick;
  if (hit.getCombatType?.() === Common.core.CombatType.MELEE && !isHalberd(attacker, hit)) {
    setDamage(hit, 0);
    return;
  }
  const guarded = fight.lair.tentacles.some((tentacle) => tentacle.state === "active");
  if (guarded) {
    setDamage(hit, Math.min(npc.getHitpoints(), Common.randomInt(...Common.data.phase1.blockedDamage)));
    if (fight.tick - (fight.tentacleMessageAt ?? -MESSAGE_TICKS) >= MESSAGE_TICKS) {
      fight.tentacleMessageAt = fight.tick;
      attacker.sendMessage(Common.message("tentaclesInTheWay"));
    }
    return;
  }
  if (!hit.isAccurate()) return;
  if (isDemonbaneHit(hit, attacker) && attackWeaponName(hit, attacker) !== HOLY_WATER) {
    setDamage(hit, npc.getHitpoints());
    // Live shows the destroying hit as a max hit (hitsplat 43, all 11 recorded).
    const [first] = hit.getHits();
    first?.setRolledMaximum?.(first.getDamage());
    return;
  }
  const floor = Math.ceil(maxHitOf(attacker, hit) / 2);
  if (hit.getTotalDamage() < floor) setDamage(hit, Math.min(npc.getHitpoints(), floor));
}

/**
 * A lung's death is the chamber's, no drop. It stays the killing tick, so its hitsplat and empty
 * health bar reach the client (live: the lung goes a tick after its last hit); then its vent dies
 * and the fight hears of it.
 */
function lungDeath(event) {
  const lung = lungOf(event.npc);
  if (!lung || lung.dead) return;
  event.preventDeath = true;
  lung.dead = true;
  const lair = event.npc.__sireLair;
  const npc = lung.npc;
  const { removeTicks, dyingTicks } = Common.data.phase1.lungDeath;
  Common.later(removeTicks, () => {
    if (!lair.lungs.includes(lung) || lung.npc !== npc) return;
    Common.api.removeNpc(npc);
    lung.npc = null;
    const fight = lair.fight;
    fight?.player.getSkillManager().addExperiences(Common.core.Skill.SLAYER, Common.data.phase1.lungSlayerXp);
    fight?.lungDied();
  });
  Common.later(dyingTicks, () => {
    if (lair.lungs.includes(lung)) ventDies(lair, lung);
  });
}

/** The dying vent NPC with nexus_lung_death and the invisible blocker, the dead vent 7 ticks on. */
function ventDies(lair, lung) {
  const { npcs, locs, anims, phase1 } = Common.data;
  const { Animation, GameObject, ObjectManager } = Common.core;
  const dying = lair.spawnNpc(npcs.lungDying, lung.tile, null);
  dying?.performAnimation(new Animation(anims.lungDeath));
  const replace = (id) => {
    if (lung.vent) ObjectManager.deregister(lung.vent, true);
    lung.vent = new GameObject(id, lung.tile, locs.ventShape, lung.rotation, null);
    ObjectManager.register(lung.vent, true);
  };
  replace(locs.ventDying);
  Common.later(phase1.lungDyingTicks, () => {
    if (dying) Common.api.removeNpc(dying);
    if (lair.lungs.includes(lung)) replace(locs.ventDead);
  });
}

function attachLungs(api) {
  api.onNpcHitModify(lungHit);
  api.onNpcBeforeDeath(lungDeath);
}

module.exports = { attachLungs, lungHit, lungDeath, isHalberd, deniesLungMelee };
