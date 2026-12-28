/** The Feud's NPCs, items, locs, seqs, sounds and interfaces, by the cache's names (gamevals in the comments). */
module.exports = function createIds(core) {
  const { NpcIdentifiers: N, ItemIdentifiers: I, ObjectIdentifiers: O } = core;

  /** The town's people are multis on feud_var (their ::After form from 28); the talks get the resolved child id. */
  const NPC = Object.freeze({
    ALI_MORRISANE: N.ALI_MORRISANE, // 3533
    DRUNKEN_ALI: 11871, // feud_drunken_ali multi: 3534, then 11872 "Jalal the Drunk"
    BARMAN: 11873, // 3535, then 11874 "Faisal the Barman"
    KEBAB_SELLER: 11875, // 3536, then 11876 "Isma'il The Kebab Seller"
    CAMEL_MAN: 11877, // 3538, then 11878 "Sami the Camel Man"
    HAG: 11880, // 3541, then 11881 "Alisha the Hag"
    SNAKE_CHARMER: 11882, // 3542, then 11883 "Badir the Snake Charmer"
    CAMEL_1: 11884, // then 11886 "Jasim the Camel"
    CAMEL_2: 11885, // then 11887 "Ibil the Camel"
    OPERATOR: 11888, // 3548, then 11889 "Rashid the Operator"
    URCHIN: 3539,
    MAYOR: 6134, // feud_mayor_multivar: 3540, 11879 "Hakeem the Mayor", hidden
    MENAPHITE_LEADER: 6136, // feud_var_boss_vis: hidden, 3547
    MENAPHITE_LEADER_LEAVING: 6137, // feud_var_boss_vis2: hidden, 3547
    BANDIT_LEADER: 1974, // feud_bandit_boss_vis: hidden, 733
    TOWN_BANDITS: new Set([1975, 1976]), // feud_npc_multi: 734-735, 736-737
    THUG: 6138, // feud_npc_multi: 3549, 3549, 3550
    TOUGH_GUY: N.TOUGH_GUY, // 3551 feud_menap_toughguy
    BANDIT_CHAMPION: N.BANDIT_CHAMPION, // 738
    VILLAGERS: new Set([N.VILLAGER, N.VILLAGER_2, N.VILLAGER_3, N.VILLAGER_4, N.VILLAGER_5, N.VILLAGER_6, N.VILLAGER_7,
      N.VILLAGER_8, N.VILLAGER_9]), // 3552-3560, three forms each of 6139-6141 on feud_npc_multi
    VILLAGER_KINDS: Object.freeze([6139, 6140, 6141]), // feud_villager_multi_1 to 3
    SNAKES: new Set([N.SNAKE_5]), // 3544 feud_snake
  });

  const ITEM = Object.freeze({
    COINS: I.COINS,
    BEER: I.BEER,
    BUCKET: I.BUCKET,
    VIAL: I.VIAL,
    KEYS: I.KEYS, // 4589
    JEWELS: I.JEWELS, // 4590
    HEADPIECE: I.KHARIDIAN_HEADPIECE, // 4591
    FAKE_BEARD: I.FAKE_BEARD, // 4593
    KARIDIAN_DISGUISE: I.KARIDIAN_DISGUISE, // 4595
    NOTE_FIBONACCI: I.NOTE, // 4597, the bed's
    NOTE_NUMBERS: I.NOTE_2, // 4598, the desk's
    OAK_BLACKJACK: I.OAK_BLACKJACK, // 4599
    WILLOW_BLACKJACK: I.WILLOW_BLACKJACK, // 4600
    DUNG: I.UGTHANKI_DUNG, // 4601
    RECEIPT: I.RECEIPT, // 4603
    POISON: I.HAGS_POISON, // 4604
    SNAKE_CHARM: I.SNAKE_CHARM, // 4605
    BASKET: I.SNAKE_BASKET, // 4606
    BASKET_FULL: I.SNAKE_BASKET_FULL, // 4607
    RED_HOT_SAUCE: I.RED_HOT_SAUCE, // 4610
    DESERT_DISGUISE: I.DESERT_DISGUISE, // 4611
    ADAMANT_SCIMITAR: I.ADAMANT_SCIMITAR,
  });

  const LOC = Object.freeze({
    MONEY_POT: O.MONEY_POT, // 6230
    DOOR_LEFT: O.DOOR_165, // 6238 feud_closed_door_left
    DOOR_RIGHT: O.DOOR_167, // 6240 feud_closed_door_right
    BEER_TABLE: O.TABLE_62, // 6246
    BED: O.BED_37, // 6274
    DESK: O.STUDY_DESK_3, // 6275
    LANDSCAPE: O.LANDSCAPE_3, // 6276
    CACTUS: O.CACTUS_7, // 6277
  });

  const SEQ = Object.freeze({
    DRINK: 1327, // Drunken Ali
    PICKPOCKET: 881,
    PICKPOCKET_UNCONSCIOUS: 827,
    KNOCK_OUT: 401, // human_blunt_pound
    UNCONSCIOUS: 838, // human_unconscious
    WAKE: 808, // human_ready
    PLAYER_STUNNED: 420, // human_unarmedblock (the capture's stun)
    VILLAGER_PUNCH: 422, // human_unarmedpunch
    CACTUS: 1897,
    POUR_POISON: 1894,
    CHARM: 1878,
    SNAKE_CHARMED: 1900,
    SNAKE_CAUGHT: 1901,
    SCOOP: 895,
    TABLE_POURING: 1876,
    TABLE_POURED: 1875,
    TELEPORT: 714,
    SAFE_OPENS: 1883, // feud_safe_opens
    /** feud_turns_1 to 9: 1893 down to 1885. */
    safeTurn: (digit) => 1894 - digit,
  });

  const SPOTANIM = Object.freeze({ STUN: 245, CHARM: 349, TELEPORT: 111 });

  const SOUND = Object.freeze({
    PICK: 2581,
    STUNNED: 1842,
    PUNCH: 519,
    KNOCK_OUT: 1842,
    SAFE_CLANK: 1844,
    SAFE_TURN: 1845,
    SAFE_OPEN: 1846,
    POUR_POISON: 1843,
    SNAKE_HISS: 1847,
    TELEPORT: 200,
    CAMEL_SPIT: 1817,
    CAMEL_GROAN: 327,
  });
  const JINGLE = Object.freeze({ CHARM: 176, COMPLETE: 152 });

  const INTERFACE = Object.freeze({
    SAFE: 330, // the_feud_safe: 1 the safe's model, 2 the dial, 3-11 the digits, 12 the reset
    PAPER: 331, // the_feud_scrap_paper: 2-6 the lines
    FLUTE: 282, // the snake charm's
  });

  return Object.freeze({ NPC, ITEM, LOC, SEQ, SPOTANIM, SOUND, JINGLE, INTERFACE });
};
