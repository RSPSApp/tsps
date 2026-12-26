/**
 * The diamond warriors' own combat rules that the quest plugin owns (Fareed's are in the Smoke
 * Dungeon unit; Kamil's attacks in npcs/Kamil.plugin.js).
 *
 * Kamil (3458, the quest copy): "immune to all non-fire magic" (Wiki, Kamil), so a magic hit from
 * any spell but Fire Strike to Fire Surge does no damage and pays no experience for any.
 *
 * Damis' second form (683): while he stands beside the player he raised for, each tick drains 5% of
 * their current Prayer, plus 1 (Wiki, Desert Treasure I: "draining 5% + 1 of your current Prayer
 * points every tick (0.6 seconds)", only "when Damis is in melee distance"). Capture (rsprox, a full
 * run, rev 243): Prayer falls on every tick from 4027 to 4048 with him beside the player, 37, 35,
 * 33, 31, 29... He is raised for one player alone and fights only them, so his owner is the one
 * drained.
 */
module.exports = function createDesertTreasureIBosses(api) {
  const { CombatType, CombatSpells, NpcIdentifiers, Skill, Task, TaskManager } = api.core;
  const common = require("./Common.DesertTreasureI")(api);

  const KAMIL_ID = NpcIdentifiers.KAMIL;
  const DAMIS_SECOND_ID = NpcIdentifiers.DAMIS_2;
  const FIRE_SPELL_KEYS = ["FIRE_STRIKE", "FIRE_BOLT", "FIRE_BLAST", "FIRE_WAVE", "FIRE_SURGE"];

  let fireSpellIds = null;

  function isFireSpell(hit) {
    fireSpellIds ??= new Set(FIRE_SPELL_KEYS.map((key) => Number(CombatSpells[key]?.spellId?.())));
    return fireSpellIds.has(Number(common.spellOf(hit)?.spellId?.()));
  }

  function kamilMagic(event) {
    if (event.combatType === CombatType.MAGIC && !isFireSpell(event.hit)) event.immune = true;
  }

  /** The prayer Damis' second form takes in one tick: 5% of what is left, plus 1. */
  const damisDrain = (prayer) => Math.min(prayer, Math.floor(prayer * 0.05) + 1);

  const standing = (npc) => !!npc && npc.isRegistered?.() !== false && npc.isDyingFunction?.() !== true;

  /** One tick of the drain: only with Damis' second form beside the player. */
  function damisTick(player, damis) {
    if (damis?.getId?.() !== DAMIS_SECOND_ID || !standing(damis)) return;
    if (damis.getLocation().getZ() !== player.getLocation().getZ()) return;
    if (!damis.getLocation().isWithinDistance(player.getLocation(), 1)) return;
    const skills = player.getSkillManager();
    const prayer = skills.getCurrentLevel(Skill.PRAYER);
    if (prayer <= 0) return;
    skills.decreaseCurrentLevel(Skill.PRAYER, damisDrain(prayer), 0);
  }

  /** From the tick after the second form rises until it dies, leaves or its player does. */
  function startDamisDrain(player, damis) {
    const task = new (class extends Task {
      constructor() { super(1, player, false); }
      execute() {
        if (player.isRegistered?.() === false || !standing(damis)) {
          this.stop();
          return;
        }
        damisTick(player, damis);
      }
    })();
    TaskManager.submit(task);
    return task;
  }

  return { KAMIL_ID, kamilMagic, damisTick, startDamisDrain, damisDrain, isFireSpell };
};
