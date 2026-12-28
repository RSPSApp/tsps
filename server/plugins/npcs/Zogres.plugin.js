"use strict";

/**
 * Zogres, skogres and Slash Bash shrug off most attacks (docs/zogres.md). The Wiki (Zogre, Skogre):
 * "almost immune to normal weapons (you will hit just as often, but damage is reduced by 75%)", with
 * Mod Ash's "Damage divided by 4. I didn't see any sign of a floor."; brutal arrows are effective and
 * Crumble Undead's "damage is halved". Slash Bash's page puts numbers on the two exceptions:
 * "Attacks against Slash Bash will only hit up to 25% of their normal max hit", brutal arrows 100%,
 * Crumble Undead 50%. Each rolled hit is scaled before protection and the hitsplat.
 * Ours: only a player's own attacks are scaled (the pages don't say how thralls or a cannon fare).
 *
 * Their own attacks can disease (Wiki, Disease: initial hitsplat 10, Slash Bash's 15), as the zombie
 * with the ruined backpack's can. The varp is five times the hitsplat: rsprox.com
 * e56637e7af85445dae01523129a7e314 tick 1824 sets 75 with Slash Bash's hit, a 0 through Protect from
 * Missiles (Wiki, Slash Bash: "though he may still disease the player"). Ours: a new infection puts the value back up
 * without starting the 30-tick drain over (`keepClock`), or several zogres would drain less than one.
 */
const ZOGRE_NAMES = new Set(["Zogre", "Skogre", "Slash Bash"]);
const NORMAL_DIVISOR = 4;
const CRUMBLE_UNDEAD_DIVISOR = 2;
/** Zogre / Skogre: Crumble Undead's "damage is halved, for a maximum of 7"; Slash Bash's page states no cap. */
const CRUMBLE_UNDEAD_CAP = new Map([["Zogre", 7], ["Skogre", 7]]);
/** Name -> the disease varp its attacks can give. */
const DISEASE = new Map([["Zogre", 50], ["Skogre", 50], ["Slash Bash", 75]]);
/** The Jiggig zombie shares its name with every other zombie, so it goes by id. */
const JIGGIG_ZOMBIE_DISEASE = 50;
/**
 * Ours: one landed attack in 8 diseases. No page or recording gives a chance; the recording above has
 * one of one for Slash Bash and none of nine for the zombie.
 */
const DISEASE_ONE_IN = 8;
const BRUTAL_NAME = /\bbrutal$/i;

let core = null;

function isZogre(npc) {
  return ZOGRE_NAMES.has(npc.getCurrentDefinition?.()?.getName?.());
}

/** A brutal arrow fired from the ammo slot (an ogre or comp ogre bow), not a weapon's own ammo. */
function firesBrutal(player) {
  const { Ammunition, Equipment, ItemDefinition } = core;
  const ammoId = player.getEquipment().get(Equipment.AMMUNITION_SLOT)?.getId?.();
  if (!Number.isInteger(ammoId) || ammoId <= 0) return false;
  if (!BRUTAL_NAME.test(ItemDefinition.forId(ammoId)?.getName?.() ?? "")) return false;
  const fromSlot = Ammunition.getForItem(ammoId);
  return fromSlot != null && Ammunition.getFor(player) === fromSlot;
}

function isCrumbleUndead(hit, combatType) {
  if (combatType !== core.CombatType.MAGIC) return false;
  return (hit?.getSpellContext?.()?.spell ?? hit?.getSpell?.()) === core.CombatSpells.CRUMBLE_UNDEAD;
}

function scaleZogreHit({ attacker, target, hit, combatType, damage, accurate }) {
  if (!accurate || !attacker?.isPlayer?.() || !target?.isNpc?.() || !isZogre(target)) return;
  if (combatType === core.CombatType.RANGED && firesBrutal(attacker.getAsPlayer())) return;
  if (isCrumbleUndead(hit, combatType)) {
    const halved = Math.floor(damage.getDamage() / CRUMBLE_UNDEAD_DIVISOR);
    damage.setDamage(Math.min(halved, CRUMBLE_UNDEAD_CAP.get(target.getCurrentDefinition().getName()) ?? halved));
    return;
  }
  damage.setDamage(Math.floor(damage.getDamage() / NORMAL_DIVISOR));
}

function diseaseOf(npc) {
  if (npc.getId() === core.NpcIdentifiers.ZOMBIE_44) return JIGGIG_ZOMBIE_DISEASE;
  return DISEASE.get(npc.getCurrentDefinition?.()?.getName?.()) ?? 0;
}

/** An attack that reached a player, blocked or not, may disease them. */
function maybeDisease({ attacker, target }) {
  if (!attacker?.isNpc?.() || !target?.isPlayer?.() || target.getHitpoints() <= 0) return;
  const value = diseaseOf(attacker);
  if (value > 0 && core.Misc.getRandom(DISEASE_ONE_IN - 1) === 0) {
    core.PluginManager.emitCustomEvent("disease:inflict", { player: target, value, keepClock: true });
  }
}

module.exports = {
  name: "Zogres",
  description: "Zogres, skogres and Slash Bash take a quarter of most damage, half from Crumble Undead and full from brutal arrows, and their attacks can disease.",
  members: true,
  register(api) {
    core = api.core;
    api.onCombatHitDamage(scaleZogreHit);
    api.onCombatHitResolved(maybeDisease);
  },
};
