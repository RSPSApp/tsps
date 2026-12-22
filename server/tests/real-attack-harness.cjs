// A worn weapon's own attack on an NPC, with every plugin's rolls and procs (always accurate, and Math.random at `roll`: at 0.1 each proc happens).
const { PluginManager } = require("../dist/plugins/PluginManager");

exports.realAttack = function realAttack(t, core, player, npc, { weapon, charges, worn = {}, special = false, spell = null, roll = 0.1 }) {
  const { AccuracyFormulasDpsCalc, BonusManager, CombatFactory, CombatSpecial, Equipment, Item, Skill, WeaponInterfaceManager, World } = core;
  const equipment = player.getEquipment();
  const held = new Item(weapon, 100);
  if (charges) held.setMetaValue(charges, 100);
  PluginManager.emitCustomEvent("item:fill-charges", { player, item: held, handled: false });
  equipment.setItem(Equipment.WEAPON_SLOT, held);
  for (const [slot, id] of Object.entries(worn)) equipment.setItem(Equipment[slot], new Item(id, 100));
  WeaponInterfaceManager.assign(player);
  BonusManager.update(player);
  CombatSpecial.assign(player);
  player.setSpecialPercentage(100);
  player.setSpecialActivated(special);
  const combat = player.getCombat();
  combat.setAutocastSpell(null);
  combat.setCastSpell(spell);
  const random = t.mock.method(Math, "random", () => roll);
  const accuracy = t.mock.method(AccuracyFormulasDpsCalc, "rollAccuracy", () => true);
  const hitpoints = npc.getHitpoints();
  const paid = () => player.getSkillManager().getExperience(Skill.HITPOINTS);
  const before = paid();
  try {
    const method = CombatFactory.getMethod(player);
    PluginManager.emitCustomEvent("combat:attack-started", { attacker: player, target: npc, method });
    const hits = method.hits(player, npc);
    const rolled = hits.map((hit) => hit.getTotalDamage());
    for (const hit of hits) CombatFactory.addPendingHit(hit);
    const final = hits.map((hit) => hit.getTotalDamage());
    player.setSpecialActivated(false);
    for (let i = 0; i < 10 && npc.getCombat().getHitQueue().hasPendingWork(); i++) {
      World.processCycle++;
      npc.getCombat().getHitQueue().process(World.getProcessCycle());
    }
    // Hitpoints XP comes from damage alone; a spell pays its base Magic XP either way.
    return { rolled, final, xp: paid() - before, lost: hitpoints - npc.getHitpoints() };
  } finally {
    random.mock.restore();
    accuracy.mock.restore();
    combat.setCastSpell(null);
  }
};

/** Attacks that write their damage again after the roll, or at landing, with their set effects and procs. */
exports.rewrittenAttacks = (core) => {
  const { CombatSpells, ItemIdentifiers: I } = core;
  return {
    "scythe of vitur": { weapon: I.SCYTHE_OF_VITUR, charges: "scythe-of-vitur-charges" },
    "volatile nightmare staff special": { weapon: I.VOLATILE_NIGHTMARE_STAFF, special: true },
    "Sanguinesti staff leech": { weapon: I.SANGUINESTI_STAFF, charges: "sanguinesti-staff-charges" },
    "rune thrownaxe special": { weapon: I.RUNE_THROWNAXE, special: true },
    "venator bow": { weapon: I.VENATOR_BOW, charges: "venator-bow:charges", worn: { AMMUNITION_SLOT: I.RUNE_ARROW } },
    "Ahrim's set with the amulet of the damned": {
      weapon: I.AHRIMS_STAFF, spell: CombatSpells.FIRE_SURGE.getSpell(),
      worn: { HEAD_SLOT: I.AHRIMS_HOOD, BODY_SLOT: I.AHRIMS_ROBETOP, LEG_SLOT: I.AHRIMS_ROBESKIRT, AMULET_SLOT: I.AMULET_OF_THE_DAMNED },
    },
  };
};
