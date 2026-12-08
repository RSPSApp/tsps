/**
 * The diamond warriors' own combat rules that the quest plugin owns (Fareed's are in the Smoke
 * Dungeon unit; Kamil's attacks in npcs/Kamil.plugin.js).
 *
 * Kamil (3458, the quest copy): "immune to all non-fire magic" (Wiki, Kamil), so a magic hit from
 * any spell but Fire Strike to Fire Surge does no damage.
 *
 * Damis' second form (683): each of his hits from beside the player drains 5% of their current
 * Prayer, plus 1 (Wiki, Damis: "drains prayer: 5% + 1 of current prayer per hit", only in melee range).
 */
module.exports = function createDesertTreasureIBosses(api) {
  const { CombatType, CombatSpells, NpcIdentifiers, Skill } = api.core;

  const KAMIL_ID = NpcIdentifiers.KAMIL;
  const DAMIS_SECOND_ID = NpcIdentifiers.DAMIS_2;
  const FIRE_SPELL_KEYS = ["FIRE_STRIKE", "FIRE_BOLT", "FIRE_BLAST", "FIRE_WAVE", "FIRE_SURGE"];

  let fireSpellIds = null;

  function isFireSpell(hit) {
    fireSpellIds ??= new Set(FIRE_SPELL_KEYS.map((key) => Number(CombatSpells[key]?.spellId?.())));
    return fireSpellIds.has(Number(hit?.getSpell?.()?.spellId?.()));
  }

  function kamilMagic({ npc, hit }) {
    if (npc?.getId?.() !== KAMIL_ID || hit?.getCombatType?.() !== CombatType.MAGIC) return;
    if (!isFireSpell(hit)) hit.setTotalDamage(0);
  }

  /** The prayer Damis' second form takes with one hit: 5% of what is left, plus 1. */
  const damisDrain = (prayer) => Math.min(prayer, Math.floor(prayer * 0.05) + 1);

  function damisHit({ attacker, target }) {
    if (attacker?.getId?.() !== DAMIS_SECOND_ID || !target?.isPlayer?.()) return;
    if (!attacker.getLocation().isWithinDistance(target.getLocation(), 1)) return;
    const skills = target.getSkillManager();
    const prayer = skills.getCurrentLevel(Skill.PRAYER);
    if (prayer <= 0) return;
    skills.decreaseCurrentLevel(Skill.PRAYER, damisDrain(prayer), 0);
  }

  return { kamilMagic, damisHit, damisDrain, isFireSpell };
};
