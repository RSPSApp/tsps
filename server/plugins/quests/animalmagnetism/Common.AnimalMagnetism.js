/**
 * Animal Magnetism: what its units share. Stage is varbit 3185 (anma_main, varp 939); the values are
 * live's (the user's capture AnimalMagnetism, rev 243, walks 0 -> 240 and skips only 110, the stage of a
 * single chicken handed over).
 */
const PAGE = "Animal Magnetism";
const KEY = "animal_magnetism";

const VARP = 939;
const VARBIT = 3185;

const STAGE = {
  NOT_STARTED: 0,
  STARTED: 10, // Ava wants two undead chickens
  MALCOLM_LOVE: 20, // Malcolm's message for Alice
  ALICE_LOVE: 30, // Alice asks about the savings
  MALCOLM_SAVINGS: 40, // the cash is in the bank
  ALICE_SAVINGS: 50, // Alice wants the bank pass
  MALCOLM_BANK: 60, // Malcolm will not hand it over
  CRONE: 70, // Alice sends the player to the crone
  CRONE_HAIR: 73, // the crone took a hair
  AMULET: 76, // crone-made amulet handed out
  MALCOLM_AMULET: 80, // Malcolm wears it
  CUTSCENE: 90, // the chicken chase is playing
  CHICKENS: 100, // Malcolm sells chickens
  CHICKEN_ONE: 110, // one chicken handed to Ava
  WITCH: 120, // Ava wants a magnet
  WITCH_BARS: 130, // the Witch wants 5 iron bars
  MAGNET: 140, // selected iron handed out
  TREE: 150, // magnet delivered, undead wood wanted
  TURAEL: 160, // the axe bounced
  TURAEL_AXE: 170, // Turael wants a mithril axe and a holy symbol
  TWIGS: 180, // blessed axe handed out
  NOTES: 190, // twigs delivered
  TRANSLATE: 200, // research notes handed out
  GIVE_NOTES: 210, // notes translated
  BUILD: 220, // pattern handed out
  CONTAINER: 230, // container made
  COMPLETE: 240,
};

/**
 * The Rimmington mine: QuestHelper's zone (2971..2987 x, 3234..3248 y) with the two rows north of it, where the
 * capture's hammer answered (2978,3249 at tick 2563 and 2978,3250 at 2571); 2991,3250 was refused (2542).
 */
const RIMMINGTON_MINE = { minX: 2971, maxX: 2987, minY: 3234, maxY: 3250 };

const VARBIT_WGS_SLAYER_MASTER = 10782;

function createCommon(api) {
  const { Equipment, ItemIdentifiers: I, NpcIdentifiers: N, Skill } = api.core;

  const NPC = {
    AVA: N.AVA, // 4407 (the spawn, 4408, resolves here after Ernest the Chicken)
    AVA_HEAD: 4408,
    ALICE: N.ALICE, // 504
    ALICE_SCENE: N.ALICE_2, // 4422
    CRONE: N.OLD_CRONE, // 2996
    WITCH: N.WITCH_4, // 4409 (spawn 4410)
    WITCH_HEAD: 4410,
    MALCOLM: N.MALCOLM, // 4411
    MALCOLM_AMULET: N.MALCOLM_2, // 4412
    MALCOLM_HEAD: 4415, // the spawn: 4411 until he wears the amulet, 4412 after
    MALCOLM_SCENE: 4414,
    TURAEL: N.TURAEL_4, // 13618
    AYA: N.AYA, // 13619
    TREE_BASE: 4418,
    TREE_PLAIN: N.COL_00FFFF_TREE_COL_3,
    TREE: N.COL_00FFFF_UNDEAD_TREE_COL, // 4417
    KILLER: N.COW31337KILLER, // 4420
    FOWL: N.SNEAKY_UNDEAD_FOWL, // 4419
    COW: 4421,
  };
  const ALICES = new Set([NPC.ALICE, NPC.ALICE_SCENE]);
  const MALCOLMS = new Set([NPC.MALCOLM, NPC.MALCOLM_AMULET]);
  const MASTERS = new Set([NPC.TURAEL, NPC.AYA]);

  const ITEM = {
    CHICKEN: I.UNDEAD_CHICKEN, // 10487
    SELECTED_IRON: I.SELECTED_IRON, // 10488
    MAGNET: I.BAR_MAGNET, // 10489
    TWIGS: I.UNDEAD_TWIGS, // 10490
    BLESSED_AXE: I.BLESSED_AXE, // 10491
    NOTES: I.RESEARCH_NOTES, // 10492
    TRANSLATED: I.TRANSLATED_NOTES, // 10493
    PATTERN: I.A_PATTERN, // 10494
    CONTAINER: I.A_CONTAINER, // 10495
    BUTTONS: I.POLISHED_BUTTONS, // 10496
    ATTRACTOR: I.AVAS_ATTRACTOR, // 10498
    ACCUMULATOR: I.AVAS_ACCUMULATOR, // 10499
    CRONE_AMULET: I.CRONE_MADE_AMULET, // 10500
    CRONE_AMULET_2: I.CRONE_MADE_AMULET_2, // 17110
    ECTO_TOKEN: I.ECTO_TOKEN, // 4278
    HAMMER: I.HAMMER,
    IRON_BAR: I.IRON_BAR,
    MITHRIL_AXE: I.MITHRIL_AXE,
    HOLY_SYMBOL: I.HOLY_SYMBOL, // 1718
    HARD_LEATHER: I.HARD_LEATHER,
    FEATHER: I.FEATHER,
    RAW_CHICKEN: I.RAW_CHICKEN,
    COOKED_CHICKEN: I.COOKED_CHICKEN,
    RAW_UNDEAD_CHICKEN: I.RAW_CHICKEN_3, // 4289
  };
  const GHOSTSPEAK = new Set([I.GHOSTSPEAK_AMULET, I.GHOSTSPEAK_AMULET_2, I.GHOSTSPEAK_AMULET_3, I.GHOSTSPEAK_AMULET_4]);
  /** Axes the undead wood only bounces off (the Wiki: "a mithril axe or better"). */
  const GOOD_AXES = new Set([
    I.MITHRIL_AXE, I.MITHRIL_FELLING_AXE, I.ADAMANT_AXE, I.ADAMANT_FELLING_AXE, I.RUNE_AXE, I.RUNE_FELLING_AXE, I.GILDED_AXE,
    I.DRAGON_AXE, I.DRAGON_FELLING_AXE, I._3RD_AGE_AXE, I._3RD_AGE_FELLING_AXE,
    I.INFERNAL_AXE, I.INFERNAL_AXE_OR_, I.INFERNAL_AXE_OR__3, I.INFERNAL_AXE_UNCHARGED_, I.INFERNAL_AXE_UNCHARGED__2, I.INFERNAL_AXE_UNCHARGED__4,
    I.CRYSTAL_AXE, I.CRYSTAL_AXE_INACTIVE_, I.CRYSTAL_FELLING_AXE, I.CRYSTAL_FELLING_AXE_INACTIVE_, I.ECHO_AXE,
  ].filter(Number.isInteger));

  let quest = null;
  const stage = (player) => quest?.getStage(player) ?? 0;
  /** Stages only move forward. */
  function advance(player, value) {
    if (quest && value > quest.getStage(player)) quest.setStage(player, value);
  }

  const inventory = (player) => player.getInventory();
  const has = (player, itemId, amount = 1) => inventory(player).getAmount(itemId) >= amount;
  const hasCroneAmulet = (player) => has(player, ITEM.CRONE_AMULET) || has(player, ITEM.CRONE_AMULET_2);
  const takeCroneAmulet = (player) => inventory(player).deleteNumber(has(player, ITEM.CRONE_AMULET) ? ITEM.CRONE_AMULET : ITEM.CRONE_AMULET_2, 1);
  const wearingGhostspeak = (player) => GHOSTSPEAK.has(player.getEquipment().get(Equipment.AMULET_SLOT)?.getId?.());
  const MORYTANIA_LEGS = new Set([I.MORYTANIA_LEGS_2, I.MORYTANIA_LEGS_3, I.MORYTANIA_LEGS_4]);
  /**
   * Malcolm is understood with a ghostspeak amulet or, as anywhere one is required, Morytania legs 2 or better
   * (Wiki, Ghostspeak amulet). The crone keeps wearingGhostspeak: she makes her amulet from the worn one.
   */
  const hearsGhosts = (player) => wearingGhostspeak(player) || MORYTANIA_LEGS.has(player.getEquipment().get(Equipment.LEG_SLOT)?.getId?.());
  const wieldingChicken = (player) => player.getEquipment().get(Equipment.WEAPON_SLOT)?.getId?.() === ITEM.CHICKEN;
  const hasGoodAxe = (player) => [...GOOD_AXES].some((axe) => has(player, axe) || player.getEquipment().get(Equipment.WEAPON_SLOT)?.getId?.() === axe);
  const level = (player, skill) => player.getSkillManager().getMaxLevel(skill);

  function questComplete(player, key) {
    const request = { player, key, complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  /** While Guthix Sleeps replaces Turael with Aya (varbit 10782). */
  const ayaIsMaster = (player) => (player.getPacketSender().getVarbit(VARBIT_WGS_SLAYER_MASTER) ?? 0) > 0;

  function inMine(location) {
    if (!location || location.getZ() !== 0) return false;
    const x = location.getX(), y = location.getY();
    return x >= RIMMINGTON_MINE.minX && x <= RIMMINGTON_MINE.maxX && y >= RIMMINGTON_MINE.minY && y <= RIMMINGTON_MINE.maxY;
  }

  return {
    PAGE, KEY, STAGE, NPC, ITEM, ALICES, MALCOLMS, MASTERS, Skill,
    setQuest: (handle) => { quest = handle; },
    quest: () => quest,
    stage, advance, has, hasCroneAmulet, takeCroneAmulet, wearingGhostspeak, hearsGhosts, wieldingChicken, hasGoodAxe, level,
    questComplete, ayaIsMaster, inMine,
  };
}

module.exports = { createCommon, PAGE, KEY, STAGE, VARP, VARBIT };
