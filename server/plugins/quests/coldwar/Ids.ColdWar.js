/** Cold War's NPCs, items, locs, seqs and interfaces, by the cache's names (the capture's gamevals in the comments). */
module.exports = function createIds(core) {
  const { NpcIdentifiers: N, ItemIdentifiers: I, ObjectIdentifiers: O } = core;

  const NPC = Object.freeze({
    LARRY_ZOO: N.LARRY, // 827 peng_larry_zoo
    LARRY_RELLEKKA: N.LARRY_2, // 828 peng_larry_rell
    LARRY_ICEBERG: N.LARRY_3, // 829 peng_larry_ice
    LARRY_FARM: 1980, // peng_multi_larry_lumb, 827 while peng_multi_larry is 1
    ZOO_PENGUIN: N.PENGUIN_4, // 845 peng_zoo
    CUTSCENE_PENGUIN: N.PENGUIN_3, // 832 peng_generic_cutscene
    SHEEP: N.SHEEP, // 731 sheep_shearer_the_thing
    FRED: N.FRED_THE_FARMER, // 732
    KGP_AGENT: N.KGP_AGENT, // 841 peng_kgp
    KGP_ENTRANCE: 1982, // peng_multi_kgp, 841 while peng_multi_kgp is 1
    KGP_BOOTH: 1983, // peng_multi_kgp_booth, 841 while peng_multi_kgp is below 2
    KGP_CUTSCENE: 833, // peng_kgp_cutscene
    NOODLE: N.NOODLE, // 844 peng_noodle
    NOODLE_MULTI: 843, // peng_noodle_multi
    PING: N.PING_3, // 839 peng_ping
    PONG: N.PONG_3, // 840 peng_pong
    PING_INSTRUMENT: 836, // peng_ping_instrument (the cowbell form; also the player's cowbell transform)
    PING_PLAYING: 835, // peng_ping_instrument2
    PONG_INSTRUMENT: 838, // peng_pong_instrument (the bongo form; also the player's bongo transform)
    PONG_PLAYING: 837, // peng_pong_instrument2
    PAX_CUTSCENE: 834, // peng_pescaling_cutscene
    AGILITY_INSTRUCTOR: N.AGILITY_INSTRUCTOR, // 847
    ARMY_COMMANDER: N.ARMY_COMMANDER, // 848
    ICELORDS: new Set([N.ICELORD, N.ICELORD_2, N.ICELORD_3, N.ICELORD_4]), // 852-855 peng_icelord_warrior01-04
    CRUSHERS: new Set([856, 857, 858, 859]), // peng_agility_crushcourse_crushblock01-04_npc
    PLAYER_PENGUIN: 846, // the suit's transform (BAS ready 5668, walk 5666, run 5667)
    ZANARIS_COW: N.COW_5, // 5842
  });

  const ITEM = Object.freeze({
    OAK_PLANK: I.OAK_PLANK,
    STEEL_NAILS: I.STEEL_NAILS,
    HAMMER: I.HAMMER,
    SPADE: I.SPADE,
    PLANK: I.PLANK,
    SILK: I.SILK,
    CLOCKWORK: I.CLOCKWORK,
    RAW_COD: I.RAW_COD,
    SWAMP_TAR: I.SWAMP_TAR,
    FEATHER: I.FEATHER,
    MAHOGANY_PLANK: I.MAHOGANY_PLANK,
    LEATHER: I.LEATHER,
    RING_OF_CHAROS: I.RING_OF_CHAROS, // 4202
    RING_OF_CHAROS_A: I.RING_OF_CHAROS_A_, // 6465
    BONGOS: I.PENGUIN_BONGOS, // 10592 peng_bongos
    COWBELLS: I.COWBELLS, // 10593
    BOOK: I.CLOCKWORK_BOOK, // 10594 peng_book
    SUIT: I.CLOCKWORK_SUIT, // 10595 peng_suit_unwound
    SUIT_WOUND: I.CLOCKWORK_SUIT_2, // 10596 peng_suit
    REPORT_ZOO: I.MISSION_REPORT, // 10597 peng_report_1
    REPORT_LUMBRIDGE: I.MISSION_REPORT_2, // 10598 peng_report_2
    REPORT_FAKE: I.MISSION_REPORT_3, // 10599 peng_report_3
    KGP_ID: I.KGP_ID_CARD, // 10600 peng_id
  });

  const LOC = Object.freeze({
    HIDE: 21246, // peng_observer_cabin_multiloc: 21179 snow patch, 21180 structure, 21181 snowy hide, 21182 destroyed
    FIRM_SNOW_PATCH: O.FIRM_SNOW_PATCH, // 21179
    BIRD_HIDE_STRUCTURE: O.BIRD_HIDE_STRUCTURE, // 21180
    SNOWY_BIRD_HIDE: O.SNOWY_BIRD_HIDE, // 21181
    DESTROYED_BIRD_HIDE: O.DESTROYED_BIRD_HIDE, // 21182
    AVALANCHES: new Set([O.AVALANCHE, O.AVALANCHE_2]), // 21158 peng_aval_l, 21159 peng_aval_r
    ICEBERG_BOAT: O.BOAT_7, // 21175
    COAST_BOAT: O.BOAT_9, // 21177
    ZOO_PEN_DOOR: O.DOOR_437, // 21243 peng_ardougne_enclosure_door
    BLAST_DOOR: 21068, // peng_base_blast_door
    BOOTH: O.CONTROL_PANEL_2, // 21055 peng_base_booth_front
    BASE_DOOR: O.DOOR_427, // 21160 peng_base_door
    AGILITY_DOOR: 21164, // peng_base_door_agility
    COURSE_DOUBLE_DOOR: O.DOOR_433, // 21169 peng_base_double_door_mid_agility
    COURSE_EXIT: 21170, // the course's door back to the base (2643,4032,1)
    HALL_EXIT: 21171, // the entrance hall's door to the surface (2658,10370,0)
    PEN_DOOR: O.DOOR_432, // 21167 peng_icelord_pen_door
    CHASM: O.CHASM, // 21035 peng_base_chasm
    CRACK: 21245, // the crack multiloc (A crack, 21157, at stage 130 and 135)
    A_CRACK: O.A_CRACK, // 21157
    FENCE_DOOR: O.GATE_154, // 21172 peng_agility_fencing_door
    STILE: O.STILE_4, // 12982
    CLOCKMAKERS_BENCHES: new Set([6796, 6797, 6798, 6799]), // poh_clockmaking_1-4
    JUMP_STONES: new Map([
      [21126, [2631, 4057]], [21128, [2631, 4059]], [21129, [2633, 4059]], [21130, [2635, 4059]],
      [21131, [2635, 4061]], [21132, [2635, 4063]], [21133, [2635, 4065]],
    ]), // peng_jump_stone_clickzone_01-07 (21127 has no placement on the course)
    ICICLES: O.ICICLES, // 21134 peng_iciclepillar_clickzone
    SLIPPERY_ICE: new Set([21148, 21149, 21150, 21151, 21152, 21153, 21154, 21155, 21156]), // glitters01-09
  });

  const SEQ = Object.freeze({
    SHOVEL_SNOW: 5746, // peng_human_shovel_snow
    TRANSMOGRIFY: 5714, // peng_human_transmogrify
    DETRANSMOGRIFY: 5716, // peng_human_detransmogrify
    LARRY_CAST: 711, // human_caststrike
    LARRY_HIDE: 5718, // peng_larry_hide
    LARRY_DANCE: 818, // human_dancing
    CHEER: 5696,
    BOW: 5693,
    SHIVER: 5697,
    FLAP: 5699, // peng_emote_flap
    CLAP: 5698,
    WAVE: 5695,
    HUMAN_DEATH: 836,
    BONGOS_MADE: 5140, // zep_making_balloon
    STEAL_COWBELL: 832,
    COWBELL_READY: 5673,
    BONGO_READY: 5675,
    PLAYER_BONGO: 5674, // peng_player_bongo: the player's own bongo stance (t3351)
    BLAST_DOORS_OPEN: 5731,
    BLAST_DOORS_CLOSE: 5733,
    SWIM_READY: 5688,
    SWIM_WALK: 5689,
    SWIM_BACKWARD: 5690,
    JUMP: 5691,
    ICICLE_WALK: 5701,
    ICICLE_WALK_FAIL: 5702,
    SLIPPERY_WALK: 5703,
    SLIPPERY_WALK_FAIL: 5704,
    SLIDE_READY: 5705,
    SLIDE_WALK: 5706,
    SLIDE_RUN: 5707,
    SLIDE_JUMP_A: 5708,
    SLIDE_JUMP_B: 5709,
  });

  const GFX = Object.freeze({
    TRANSMOGRIFY: 1015, // peng_transmogrify
    DETRANSMOGRIFY: 1016, // peng_detransmogrify
    SNOW_SHOVEL: 1018, // peng_snow_shovel_spot (a map anim)
    ICICLE_FALL: 1014, // peng_icicle_fall
    SMOKEPUFF: 86,
    STUNNED: 245, // stunned_thieving
  });

  /** Sounds (the capture's synth_sound names). */
  const SYNTH = Object.freeze({
    INTO_PENGUIN: 3354, // human_into_penguin
    INTO_HUMAN: 3372, // penguin_into_human
    PENGUIN_CALL: 3362, // peng_penguin_call, the breach's guard
    STUNNED: 2727, // stunned
    JUMP: 2461, // jump
    ICICLE_WALK: 3357, // peng_fall_snow
    ICICLE_HIT: 3377, // slip_up
    SLIP: 3371, // peng_slip_snow
    SLED_JUMP: 3370, // peng_sled_jump
    SLED_FORWARD: 3369, // peng_sled_forward
  });

  const IF = Object.freeze({
    OBSERVER_EYES: 504, // peng_observer_eyes
    SHIP_JOURNEY: 505, // peng_ship_journey
    BOOK: 503, // peng_clockwork_book_interface
    PENGUIN_EMOTES: 223, // peng_emote (IF1)
    EMOTES: 216,
  });

  /**
   * The penguin emote tab's buttons (223:1-8, the cache's IF1 tooltips) and their seqs (sequence names). A
   * greeting is three of them; peng_emote_1-3 hold each move's button id (capture t420: cheer 5, bow 4, shiver 1).
   */
  const EMOTES = Object.freeze([
    null,
    { name: "Shiver", seq: 5697 },
    { name: "Spin", seq: 5694 },
    { name: "Clap", seq: 5698 },
    { name: "Bow", seq: 5693 },
    { name: "Cheer", seq: 5696 },
    { name: "Wave", seq: 5695 },
    { name: "Preen", seq: 5700 },
    { name: "Flap", seq: 5699 },
  ]);

  /** The instruments' jingles (t2210, t3351). */
  const JINGLE = Object.freeze({
    BONGOS: 240, // peng bongo jingle
    COWBELLS: 241, // peng cowbell jingle
  });

  return { NPC, ITEM, LOC, SEQ, GFX, SYNTH, IF, EMOTES, JINGLE };
};
