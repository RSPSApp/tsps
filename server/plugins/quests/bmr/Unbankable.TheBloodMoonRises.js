/**
 * The Blood Moon Rises items whose own Wiki page says "Bankable: No": its supplies, the Spines and the things found on
 * the way. Every bank and deposit box path asks onCanBankItem; one banked before can still be taken out.
 */
const UNBANKABLE = Object.freeze([
  "FROM_MISTHALIN_TO_MORYTANIA", "SARLS_JOURNAL", "SCRUFFY_NOTEBOOK", "PIOUS_PROCEEDINGS", "THE_LIFE_OF_FRIAR",
  "ESSIANDARS_NOTES", "IVANDIS_WRITINGS", "TOME_OF_EXPERIENCE_3", "FULL_MOON_KEY", "HALF_MOON_KEY", "GILDED_KEY",
  "SOLID_KEY", "ANCIENT_SYMBOL_3", "ANCIENT_SHIELD", "SHIELD_WITH_SYMBOL", "ORNATE_HOURGLASS", "EXPLOSIVE_BARREL",
  "SMALL_CLOCK_HAND", "LARGE_CLOCK_HAND", "POEM_SCROLL", "SINK_PLUG", "BROKEN_PIPE", "SHARP_KNIFE", "TONGS",
  "SYRINGE_NEEDLE", "SYRINGE_BARREL", "SYRINGE_PLUNGER", "EMPTY_SYRINGE", "FULL_SYRINGE", "VENATOR_STOMACH", "SWORD",
  "SPEAR_2", "BATTLEAXE", "MACE_3", "LOCKBOX", "ANCESTRAL_DAGGER", "GRID_NOTE_2", "MYSTERIOUS_BOOK", "FANCY_GEM",
  "FANCY_GEM_2", "GILDED_BOOK", "VAMPYRE_BOOK", "CLOUDY_GREY_POTION", "WEIGHTLESS_BLACK_POTION", "THICK_RED_POTION",
  "COLD_BLUISH_WHITE_POTION", "LAB_NOTES", "VIAL_OF_WATER_6", "VIAL_OF_BLOOD_5", "PURE_ESSENCE_4", "DAEYALT_ORE_3",
  "CHEMICAL_VIAL", "OLD_COG", "JOVKAI_KEY", "LOOP_HALF_OF_KEY_6", "TOOTH_HALF_OF_KEY_6", "MYRMEL_KEY", "SHADUM_KEY",
  "VITUR_KEY", "TRAPDOOR_KEY", "BOLT_CUTTERS", "CRANK_WHEEL", "DUSTY_BOOK", "SPINE", "DEAD_BLOOD_SERPENT",
  "SERPENT_ROPE", "TICK", "AMITIRE_LEAVES", "AMITIRE_STEW", "HALLOWED_MARKS", "HEALING_POTION", "SILVTHRILL_BALLISTA",
  "SILVTHRILL_JAVELIN", "MYSTERIOUS_JERKY", "PUTRID_STICKY_POTION_4_", "PUTRID_STICKY_POTION_3_",
  "PUTRID_STICKY_POTION_2_", "PUTRID_STICKY_POTION_1_", "FOUL_CHUNKY_POTION_4_", "FOUL_CHUNKY_POTION_3_",
  "FOUL_CHUNKY_POTION_2_", "FOUL_CHUNKY_POTION_1_", "RANCID_SLIMY_POTION_4_", "RANCID_SLIMY_POTION_3_",
  "RANCID_SLIMY_POTION_2_", "RANCID_SLIMY_POTION_1_", "RANK_FROTHY_POTION_4_", "RANK_FROTHY_POTION_3_",
  "RANK_FROTHY_POTION_2_", "RANK_FROTHY_POTION_1_", "JAR_OF_CONGEALED_BLOOD", "SMELLY_KEBAB",
]);
/** rsprox 239/4288 ticks 17987-17989: the line for the Myrmel key and the Vitur key at a deposit box. */
const REFUSAL = "A magical force prevents you from banking this item!";

module.exports = function registerUnbankableItems(api) {
  const ids = new Set(UNBANKABLE.map((name) => api.core.ItemIdentifiers[name]));

  /** Ours: a whole-inventory deposit says it once, for its first such item. */
  function refuseBanking(event) {
    if (!ids.has(event.item?.getId?.())) return;
    event.allow = false;
    if (event.quiet) return;
    const before = event.bulk && Number.isInteger(event.slot) ? event.container?.getItems?.().slice(0, event.slot) : null;
    if (before?.some((item) => ids.has(item?.getId?.()))) return;
    event.player.sendMessage(REFUSAL);
  }

  api.onCanBankItem(refuseBanking);
};
module.exports.UNBANKABLE = UNBANKABLE;
