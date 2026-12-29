"use strict";

const { landing, staying } = require("../world/Landing");

let api;
let core;

// OSRS: an opened door/gate that nobody interacts with reverts on its own after
// 300 seconds (500 ticks @ 600ms/tick). Cross-checked against rsmod/OpenRune-Server
// (DoorConstants.DURATION = 500) and a from-scratch OSRS-parity server (DOOR_AUTO_CLOSE_TICKS).
const DOOR_AUTO_CLOSE_TICKS = 500;
/** MovementQueue.IGNORE_CLIPPING_FLAG: the flagged mobile's steps go on whatever the map blocks. */
const IGNORE_CLIPPING_FLAG = "movement:ignore-clipping";
const WALK_OVER_ATTRIBUTE = "doors:walk-over-prior-clipping";
/** A walkOver opener keeps the flag until they are across, and no longer than this. */
const WALK_OVER_MAX_TICKS = 2;

// Single-door closed/open pairs are discovered from this server's own cache instead of a
// hand-picked ID list: OSRS models every plain door as two consecutive loc ids where the
// closed variant offers "Open" and closedId+1 offers "Close" (verified live against this
// cache: e.g. 23972 "Door" Open -> 23973 "Door" Close). A hardcoded whitelist can only ever
// cover the handful of doors someone happened to test; this covers all of them.
//
// Adding a door? Dump the ids around it from the cache first (needs `yarn build`, run from server/):
//   node -e '(async()=>{require("./dist/Server").Server.installProductionPathResolver();
//     await require("./dist/game/cache/CachePipeline").CachePipeline.initialize(process.cwd());
//     const {CacheDefinitions:C}=require("./dist/game/cache/CacheDefinitions");
//     for(const id of [1516,1517,1518,1519,1520]){const d=C.getObject(id);
//     console.log(id,d?.name,JSON.stringify(d?.actions),JSON.stringify(d?.models));}})()' 2>&1 | grep -E "^[0-9]"
// Closed = "Open" action; its open variant is a "Close" loc with the same models (usually id+1).
// Not id+1 -> SINGLE_DOOR_OPEN_IDS. Two leaves -> DOUBLE_DOOR_ID_FAMILIES (+ SPECIAL_* maps when
// the open ids are not closed+1). Same trick works for NPCs/items via C.getNpc / C.getItem.
const DOOR_NAMES = new Set([
  "Door", "Doors", "Large door", "Large doors", "Castle door", "Cell Door", "Cell door",
  "Glass door", "Magic door", "Magic guild door", "Metal door", "Mind Door", "Mithril door", "Tent door", "Wall",
  // The Ranging Guild's entrance (11665, diagonal, Open only). Its 40 Ranged gate is
  // areas/RangingGuild.plugin.js; this only swings the leaf.
  "Guild door",
  "Gate", "Metal gate", "Wooden gate", "Doorway", "Tree Door", "Storeroom Door", "Ardougne Wall Door",
  "Vitur door", "Myrmel door", "Shadum door", "Jovkai door", "Chained door", "Trapdoor",
  "Longhall door", "Prison door", "Arena Entrance", "Arena Exit",
  // Pollnivneach curtains: closed 1533 "Open" -> open 1534 "Close" (closed id + 1, cache-derived).
  "Curtain",
  // Tower of Life's entrance (21814): a pass-through gate (PASS_THROUGH_GATES takes its clicks first).
  // TowerOfLife.Quest.js checks the builder's outfit first (door:toggle).
  "Tower door",
  // Observatory Quest's kitchen gate (keepgate_closed/_left): a pass-through gate below.
  "Kitchen gate",
  // The vault in Zemouregal's Base (50517/50518, the only locs of the name with Open): a pass-through gate below.
  "Metal doors",
  // The four-diamonds pyramid entrance (four_diamonds_door_mirror 6547 at 3232,2899): a pass-through gate below.
  "Pyramid entrance",
  // Tai Bwo Wannai's bamboo door (779): a pass-through gate below.
  "Bamboo Door",
]);

// Always name locs by their core.ObjectIdentifiers property (O.DOOR_358), never a raw id: the
// generated enum follows the cache, so ids stay right when it changes. Only locs the cache
// leaves nameless have no property; those stay numeric, marked "nameless". The tables need
// api.core, so register() builds them.
/**
 * Cache-nameless open door leaves. The generated ObjectIdentifiers has no property
 * for these; each is the actionless, same-model leaf of a named closed door.
 */
const NAMELESS_DOOR_LEAF_IDS = Object.freeze({
  IKOV_LUCIEN_DOOR_OPEN: 11403, // ikov_luciendoor_open: same-model, actionless open leaf of O.DOOR_13

  ELENA_DOOR_OPEN: 2055, // closed O.DOOR_55 (2054), Elena's house in East Ardougne
  DOOR_47_OPEN: 2001, // closed O.DOOR_47 (2000); same models, cache-derived
  DOOR_48_OPEN: 2003, // closed O.DOOR_48 (2002); same models, cache-derived
  // The Forsaken Tower's entrance (33491 at 1382,3817) opens into this actionless, same-model
  // loc, so the cache scan cannot pair it (#6912). Its click is a pass-through gate, which puts
  // this leaf on the tile outside (1382,3816).
  FORSAKEN_TOWER_DOOR_OPEN: 33492,
  // Creature of Fenkenstrain's locked doors open into these actionless leaves (pass-through gates).
  FENK_MAUSOLEUM_DOOR_OPEN: 5171, // fenk_mausoleum_door_open
  FENK_TOWER_DOOR_OPEN: 5173, // fenk_tower_door_open
  FENK_SHED_DOOR_OPEN: 5175, // fenk_shed_door_open
  // Clock Tower's cellar (local recording 1002024): the blue cog cell's pushed wall and the
  // white cog room's unhinged gate open into these actionless leaves (pass-through gates).
  CLOCK_TOWER_SECRET_WALL_OPEN: 1599, // inactivesecretdoor2
  PRISON_DOOR_OPEN: 1548, // inactiveprisondoor; Golrie's gate
  CLOCK_TOWER_RAT_GATE_OPEN: 1548, // the same leaf
  PLAGUE_HOUSE_DOOR: 37321, // plagueelenadoorshut, a multi (varbit 9016) with no name of its own
  PLAGUE_HOUSE_DOOR_OPEN: 37322, // plagueelenadooropen
  DOV_BASE_GATE_OPEN: 50147, // dov_base_gate_open: the actionless open leaf of O.GATE_290 and O.GATE_291
  LARGE_DOOR_100_OPEN: 39252, // Sins of the Father Arboretum; capture 1637
  LARGE_DOOR_101_OPEN: 39254,
  GUIDOR_GATE_LEFT_OPEN: 2052, // guidorgatelopen
  GUIDOR_GATE_RIGHT_OPEN: 2053, // guidorgateropen
  MORT_MYRE_GATE_LEFT_OPEN: 1574, // inacmetalgateopenr, capture 1638
  MORT_MYRE_GATE_RIGHT_OPEN: 1573, // inacmetalgateopenl, capture 1638
  ARENA_ENTRANCE_OPEN: 3784, // troll_stronghold_arena_entrance_inactive
  ARENA_EXIT_OPEN: 3787, // troll_stronghold_arena_exit_inactive
  PRISON_DOOR_9_OPEN: 3781, // troll_stronghold_prison_door_open, capture 740
  SHIPYARD_GATE_LEFT_OPEN: 1566, // same non-mirrored gate model as 2438, with no options
  SHIPYARD_GATE_RIGHT_OPEN: 1565, // same mirrored gate model as 2439, with no options
  GRUM_DOOR_OPEN: 1542, // Grum's Gold Exchange; capture 465
  HANDELMORT_DOOR_OPEN: 1542, // inactiveposhdoor: Handelmort Mansion's doors; Tribal Totem capture 106061
  PIP_MAUSOLEUM_GATE_OPEN: 3446, // inacpip_underground_door; Priest in Peril capture 2026-11-02
  // inactivetempledoorl/r: Paterdomus' large doors open onto them (Priest in Peril capture 2026-11-02
  // ticks 10845, 10980); inactive_pipprisondoor: Drezel's cell gate (capture 2026-10-17 ticks 1312, 1315).
  PIP_TEMPLE_DOOR_LEFT_OPEN: 3491,
  PIP_TEMPLE_DOOR_RIGHT_OPEN: 3492,
  PIP_CELL_GATE_OPEN: 3464,
  CRANDOR_SECRET_DOOR_OPEN: 25039, // dragonsecretdoor_open; capture 2951
  INVISWALL: 38848, // actionless collision blocker; captures 2951 and 740
  OGRE_GUARD_GATE_LEFT_OPEN: 37393, // ogreguardgatel_open: Gu'Tanoth's city gates open (Watchtower capture t2228, t2319)
  OGRE_GUARD_GATE_RIGHT_OPEN: 37394, // ogreguardgater_open
  RUM_DEAL_GATE_OPEN: 10173, // deal_gate_open: the open leaf of O.GATE_96 (Rum Deal capture tick 1467)
  HAROLD_DOOR_OPEN: 1542, // inactiveposhdoor: Harold's door (3747) open, 233/03247.txt:4726; Temple of Ikov's trap-lever door (92), 242/912156.txt:26149
  CASTLE_DOOR_OPEN: 3744, // castledoor_inactive: the Death Plateau equipment room door (3743) open, 233/03252.txt:36063
  SHERPA_DOOR_OPEN: 14975, // death_sherpa_opendoor: Tenzing's front (3745) and back (3746) doors open, rsprox local 1001800 ticks 24737, 25264
  MOURNER_CAGE_GATE_LEFT_OPEN: 2059, // mournerquaters_gatelopen; Biohazard capture tick 557
  MOURNER_CAGE_GATE_RIGHT_OPEN: 2061, // mournerquaters_gateropen
  // inactivepoordoor: Melzar's front door and the Mining Guild doors open onto it (Dragon Slayer I capture
  // 20261106T101002 tick 2070, 233/03241.txt tick 12674), which the cache doesn't pair by name;
  // ObjectIdentifiers has no property for it.
  MELZAR_DOOR_OPEN: 1539,
  // grim_inactiveposhdoor: Witch's House front and back doors open onto it (capture 20261108T030409
  // ticks 154, 389); ObjectIdentifiers has no property for it.
  WITCH_HOUSE_DOOR_OPEN: 24719,
  // kebos_farming_guild_door_left_open/_right_open: the Farming Guild entrance's leaves (rsprox 1692
  // tick 940, 239 tick 1649); nameless in the cache, so ObjectIdentifiers has no property for them.
  FARMING_GUILD_DOOR_LEFT_OPEN: 34465,
  FARMING_GUILD_DOOR_RIGHT_OPEN: 34466,
  ELEMENTAL_WORKSHOP_WALL_LEFT_OPEN: 26117, // elemental_workshop_oddwall_l_open: nameless, actionless open leaf
  ELEMENTAL_WORKSHOP_WALL_RIGHT_OPEN: 26116, // elemental_workshop_oddwall_r_open
  // kr_camelot_metalgateopenl/r: the Camelot castle gate's leaves while it lets the player through
  // (local 1001994 ticks 16539, 17417, 17541); nameless in the cache, so ObjectIdentifiers has none.
  CAMELOT_GATE_LEFT_OPEN: 26083,
  CAMELOT_GATE_RIGHT_OPEN: 26084,
  // wydindooropen: Wydin's stock-room door (2069) while it lets the player through (the user's rev 242
  // capture PiratesTreasure ticks 937, 973); nameless in the cache, so ObjectIdentifiers has none.
  WYDIN_DOOR_OPEN: 2070,
  // warguild_door_inactive_front: the Warriors' Guild front door (24318) while it lets the player through
  // (242/911785 tick 24473, 243/921456 ticks 7342, 8619); actionless and nameless in the cache, so
  // ObjectIdentifiers has none.
  WARRIORS_GUILD_DOOR_OPEN: 24320,
  // warguild_door_inactive_armour_l/r (24308/24311): Kamfreena's top-floor cyclops room double door (24306/24309)
  // open leaves (rev 242 6b0bfc11 t2483/7078/7098, 23aa1883 t2747/3809, d2db050d t12055; rev 243 6f2d0236 t814/1644).
  WARRIORS_GUILD_CYCLOPS_DOOR_SOUTH_OPEN: 24308,
  WARRIORS_GUILD_CYCLOPS_DOOR_NORTH_OPEN: 24311,
  // warguild_basement_door_inactive (10044): Lorelai's basement cyclops room door (10043) open leaf
  // (rev 242 4bdb1923 t808-810, rev 243 fe1eb0e6 t7604-7606).
  WARRIORS_GUILD_BASEMENT_DOOR_OPEN: 10044,
});

let SELF_OPENING_DOOR_IDS, IN_PLACE_DOOR_IDS, OWN_TILE_DOOR_IDS, SINGLE_DOOR_OPEN_IDS, COMPOSITE_DOOR_OPENINGS, WOODEN_GATES, WOODEN_GATE_BY_ID;
let DOUBLE_DOOR_ID_FAMILIES, DOUBLE_DOOR_FAMILY_IDS_BY_ID, DORGESH_CITY_DOOR_IDS;
let SPECIAL_DOUBLE_DOOR_PAIRS, SPECIAL_DOUBLE_DOOR_PARTNER_IDS_BY_ID, SPECIAL_DOUBLE_DOOR_OPEN_IDS_BY_CLOSED_ID;
let PASS_THROUGH_GATES, PASS_THROUGH_FAMILIES, ARCEUUS_DOUBLE_DOORS;
let DOOR_CLICK_SOUNDS, DOUBLE_DOOR_CLICKED_LEAF_OPEN_IDS;

function defineDoorData({ ObjectIdentifiers: O, Sound }) {
  // Doors whose own open/close synths differ from the generic door/gate ones, keyed by closed
  // loc id (a double door: either closed leaf). An unlisted side keeps the generic sound.
  // Double doors that live swings with nicedoor_open (81) / nicedoor_close (80) instead of
  // the plain door pair, in DOOR_CLICK_SOUNDS (docs/door-sounds.md). Kourend's Arceuus
  // doors play it as an area sound of range 1 on the clicked leaf's tile (local 1001998 ticks
  // 1223/1336, local 1000453 tick 9681, rsprox 2297 ticks 451-455); the goblin outpost's inner
  // doors send it as the opener's private synth (local 1001339 ticks 302/309, rsprox 3243).
  const arceuusSounds = { open: new Sound(81, 1, 0, 0), close: new Sound(80, 1, 0, 0), areaRadius: 1 };
  const goblinOutpostSounds = { open: new Sound(81, 1, 0, 0), close: new Sound(80, 1, 0, 0) };
  const fenkCastleSounds = { open: new Sound(81, 1, 0, 0), close: new Sound(80, 1, 0, 0) };
  // rsprox 3050 ticks 381/383 and 3053 ticks 481/483: these map-door families use
  // A_DOOR_OPEN/A_DOOR_CLOSE as private synths when operated.
  // Closing by themselves they are silent (docs/door-sounds.md).
  const darkmeyerSounds = { open: new Sound(36, 1, 0, 0), close: new Sound(35, 1, 0, 0), silentTimedClose: true };
  // Neitiznot's palisade gate opens with synth 36 (rsprox 2722 tick 75; 3027 ticks 6880, 7466,
  // 8896, 10387); no recorded close was the player's own (docs/door-sounds.md).
  const palisadeSounds = { open: new Sound(36, 1, 0, 0) };
  DOOR_CLICK_SOUNDS = new Map([
    [O.DOOR_612, darkmeyerSounds], // darkm_poor_door_closed
    [O.DOOR_614, darkmeyerSounds], // darkm_middle_door_closed
    [core.CacheDefinitions.getLocId("fris_palisade_door_l"), palisadeSounds],
    [core.CacheDefinitions.getLocId("fris_palisade_door_r"), palisadeSounds],
    // Herman's house in Piscatoris (rsprox 235/03414 tick 231).
    [O.DOOR_305, { open: new Sound(56, 1, 0, 0) }],
    // Jatizso's town wall door opens with synth 71 (rsprox 3027 ticks 3760, 4738); its close is unrecorded.
    [core.CacheDefinitions.getLocId("frisd_town_wall_door"), { open: new Sound(71, 1, 0, 0) }],
    [O.DOOR_529, arceuusSounds], // archeuus_door_double_left_turquoise
    [O.DOOR_533, arceuusSounds], // archeuus_door_double_right_turquoise
    [O.DOOR_530, arceuusSounds], // archeuus_door_double_left_green
    [O.DOOR_534, arceuusSounds], // archeuus_door_double_right_green
    [O.DOOR_532, arceuusSounds], // archeuus_door_double_left_blue
    [O.DOOR_536, arceuusSounds], // archeuus_door_double_right_blue
    [O.DOOR_531, arceuusSounds], // archeuus_door_double_left_red (same family, uncaptured)
    [O.DOOR_535, arceuusSounds], // archeuus_door_double_right_red
    [O.LARGE_DOOR_43, goblinOutpostSounds], // goblin_outpost_poordoor_double_inner
    [O.LARGE_DOOR_45, goblinOutpostSounds], // goblin_outpost_poordoor_doubler_inner
    // Meiyerditch's area_sanguine_ghetto_door2 closes with small_creaky_door_close 55 (Darkness of
    // Hallowvale capture t2667, 3625,3252); it opens with door_open 62, the default. door1's (17600)
    // close is unrecorded.
    [O.DOOR_377, { close: new Sound(55, 1, 0, 0) }],
    // Fenkenstrain's castle double doors open with nicedoor_open 81 (Creature of Fenkenstrain
    // capture, ticks 1377, 1481) and close with nicedoor_close 80 (rsprox 369 tick 1659).
    [O.DOOR_140, fenkCastleSounds], // fenk_door
    [O.DOOR_141, fenkCastleSounds], // fenk_door_mirror
    // Draul Leptoc's house in Varrock opens with big_wooden_door_open 44 (rsprox: 129 of 132 attempts, 42 recordings) and
    // closes with big_wooden_door_close 43 (Romeo & Juliet capture tick 2236).
    [core.CacheDefinitions.getLocId("fai_varrock_castle_door"), { open: new Sound(44, 1, 0, 0), close: new Sound(43, 1, 0, 0) }],
    // Dorgesh-Kaan's inner door (22914) opens with synth 71 and closes with synth 70, each on
    // its swap tick: opens in rsprox 1694 (click t412 at 2709,5362, swap and synth t415) and
    // rsprox 3188 (click t892 at 2741,5363, swap and synth t893); the close in rsprox 3188
    // (click t889, swap and synth t890). Every placement is this one loc id.
    [core.CacheDefinitions.getLocId("dorgesh_inner_door_closed"), { open: new Sound(71, 1, 0, 0), close: new Sound(70, 1, 0, 0) }],
    // Dorgesh-Kaan's posh inner door (dorgesh_inner_door_posh_closed 22921) opens with synth 71 on
    // its swap tick, as the plain inner door does: rsprox 3191 click t3219 at 2701,5354, swap to
    // 22920 at 2701,5355 rotation 2 and synth t3220; rsprox 3197 click t4184 at 2733,5363, swap to
    // 22920 at 2733,5362 rotation 0 and synth t4186. Its timed shuts are silent (3197 ticks
    // 2356/4685/5205/6763 carry no synth), and no player Close is recorded anywhere, so the close
    // keeps the generic door sound.
    [core.CacheDefinitions.getLocId("dorgesh_inner_door_posh_closed"), { open: new Sound(71, 1, 0, 0), silentTimedClose: true }],
    // The posh doors swing with nicedoor_open (81) when opened: poshdoor (1540) at 2524,3495
    // (20261018 scrubbed capture, clicks t198, swap and synth t200) and poshdoor_reverse (46863)
    // at 2570,3271 (rsprox 1694, click t6703, swap and synth t6704). A successful Close of
    // poshdooropen (1541) back to 1540 plays nicedoor_close (80) on the swap tick, to the
    // player only (the stuck-door response, synth 61 with no swap, is separate). No recorded
    // Close of the reverse door, so its close keeps the generic door sound.
    [core.CacheDefinitions.getLocId("poshdoor"), { open: new Sound(81, 1, 0, 0), close: new Sound(80, 1, 0, 0) }],
    [core.CacheDefinitions.getLocId("poshdoor_reverse"), { open: new Sound(81, 1, 0, 0) }],
    // Rellekka's cloth doors part with curtain_open 59 (local 1002313 ticks 86, 92, 2355, 3510) and
    // close with the same synth (local 1001646 tick 1425).
    [core.CacheDefinitions.getLocId("viking_fur_door"), { open: new Sound(59, 1, 0, 0), close: new Sound(59, 1, 0, 0) }],
    // Pollnivneach's desert curtain doors (desertdoorclosed 1533 -> desertdooropen 1534, in place):
    // Open plays curtain_open (59) on the swap tick (rsprox 3168 rev 232 click t3945 at 3490,3054, swap
    // and synth t3950; rsprox 3792 rev 235 click t14970 at 3291,3030, swap and synth t14973). The
    // timed close (t2654 in 3168, 499 ticks after the swap) is silent. Manual Closes are recorded
    // only on Leagues V (rsprox 1757 rev 227 click t21527 at 3364,2999, swap back and synth t21529;
    // rsprox 1788 rev 227 clicks t8901 at 3358,2999 and t9204 at 3350,2957, swaps and synth
    // t8903/t9206) and play the same curtain_open (59) (docs/door-sounds.md).
    [core.CacheDefinitions.getLocId("desertdoorclosed"), { open: new Sound(59, 1, 0, 0), close: new Sound(59, 1, 0, 0), silentTimedClose: true }],
    // The members' gate leaves (1727/1728) at their ordinary placements open with iron_door_open
    // (71), not the generic gate pair (67/66) their "Gate" name would give: 20261024T220030
    // (rev 241) clicks t1657 at 2935,3450 and t6319 at 2816,3183, swaps and synth 71 on t1661/t6323;
    // priest-in-peril scrubbed (rev 241) click t20395 at 2935,3451, swap and synth 71 the same tick.
    // No timed shut is recorded at these placements (the gates shut off-scene), so the timed shut
    // is silent here and its interval is the shared door timer's, an assumption (see the note).
    [1727, { open: new Sound(71, 1, 0, 0), silentTimedClose: true }],
    [1728, { open: new Sound(71, 1, 0, 0), silentTimedClose: true }],
  ]);
  // Double doors whose leaves open by role rather than as their own id + 1: the clicked leaf as
  // `clicked`, its partner as `partner`. Neitiznot's palisade gate: whichever leaf is clicked opens
  // as fris_palisade_door_open_r and the other as _open_l (rsprox 2722 tick 75 and 3027 tick 8896
  // from door_l; 3027 ticks 6880, 7466, 10387 from door_r). Closing restores door_l and door_r.
  const palisadeOpenIds = Object.freeze({
    clicked: core.CacheDefinitions.getLocId("fris_palisade_door_open_r"),
    partner: core.CacheDefinitions.getLocId("fris_palisade_door_open_l"),
  });
  DOUBLE_DOOR_CLICKED_LEAF_OPEN_IDS = new Map([
    [core.CacheDefinitions.getLocId("fris_palisade_door_l"), palisadeOpenIds],
    [core.CacheDefinitions.getLocId("fris_palisade_door_r"), palisadeOpenIds],
  ]);

  // Doors with no open variant in the cache: OSRS opens them by rotating the same loc
  // (open id === closed id). Their consecutive ids are unrelated doors with the same
  // model, so the same-model pairing below must not pair them. Tutorial Island:
  // start house, chef entry/exit, quest guide, and the bank/prayer area doors. DOOR_358: a single
  // door whose same-model "Close" locs (5245, 11617, 15205, 17115) all belong to other doors.
  // GATE_52 (Gnome Ball pitch and Tree Gnome Village): its same-model open variants (193, 2395)
  // are nameless with no actions and are never placed, so the pairing below cannot find them.
  SELF_OPENING_DOOR_IDS = new Set([O.DOOR_223, O.DOOR_225, O.DOOR_226, O.DOOR_227, O.DOOR_228, O.DOOR_229, O.DOOR_230, O.DOOR_231,
    O.DOOR_283, // Ardougne Castle's lockpick door has no separate open loc in the cache.
    // The magic axe hut's and Pirates' Hideout's lockpick doors (toollock2/3, #5744) have no open loc either: their
    // same-model Close locs belong to other doors, so the leaf swings in place (LockedDoors.Thieving.js unlocks them).
    O.DOOR_285, O.DOOR_286,
    // The Chaos Druid Tower's lockpick door (11723) likewise swings in place.
    O.DOOR_282,
    // The Ranging Guild's entrance (11665) is Open only; 11666 is a ladder, so there is no
    // open leaf to pair with and the leaf swings in place.
    O.GUILD_DOOR,
    // Harold's door and the equipment room door (Death Plateau) are pass-through gates, which take their clicks first.
    O.DOOR_287, O.DOOR_358, O.GATE_52, O.WALL_9, O.DOOR_115, O.LARGE_DOOR_23,
    // Tenzing's front and back doors (Death Plateau) are pass-through doors too.
    O.DOOR_113, O.DOOR_114,
    // The Blood Moon Rises crank-wheel house exit (61824) has no cache Close partner.
    O.DOOR_831,
    // The Vitur food-shop door (61838) also has no cache Close partner.
    O.VITUR_DOOR_4,
    // Blood Hunt doors are cache Open-only locs; the recording shows the selected loc id
    // retained while its panel swings into the adjoining tile.
    O.JOVKAI_DOOR,
    O.MYRMEL_DOOR,
    O.MYRMEL_DOOR_3,
    O.SHADUM_DOOR_3,
    O.VITUR_DOOR, O.VITUR_DOOR_2,
    // The DT2 final-cell gate (48774) is an Open-only loc; its same-model
    // actionless variant has no Close option, so it swings in place.
    O.GATE_270,
    O.GATE_327,
    // West Ardougne's wall gate is a pass-through gate (PASS_THROUGH_GATES takes its clicks first);
    // the ids stay listed so the catalog never pairs them by heuristics.
    O.ARDOUGNE_WALL_DOOR, O.ARDOUGNE_WALL_DOOR_2,
    // Ghorrock Prison's western gate has no separate open loc in the cache.
    O.GATE_282,
    // Taverley Dungeon's cells and dusty gate are pass-through gates (PASS_THROUGH_GATES takes their clicks first);
    // the ids stay listed so the catalog never pairs them by heuristics.
    O.DOOR_99, O.GATE_57,
    // The Champions' Guild door (1805) is a pass-through gate (PASS_THROUGH_GATES takes its clicks
    // first); its id+1 is an unrelated nameless loc.
    O.DOOR_45,
    // Holy Grail: Merlin's workshop door in Camelot (24, merlinworkshop) and the Draynor Manor
    // whistle-room door (22, whistledoor) are Open-only; their id+1 are a clock spindle and the
    // sacks, and their same-model Close locs (1536, none for 22) belong to other doors.
    O.DOOR_3, O.DOOR_4,
    // Ross's house in East Ardougne (40178 at 2610,3316), a Mahogany Homes client: Open/Pick-lock with
    // the models of Ardougne's picklock doors (11719/11720); its id neighbours are a hotspot and a mirror.
    O.DOOR_624]);
  // Single doors the pairing below can't find: the open variant is not closedId + 1 (e.g. Large
  // door 1517 -> 1520, same models), or it has no "Close" (DOOR_181, the open Keldagrim door on
  // the way to the Blast Furnace, shares DOOR_180's model but offers no option). Witch's House's
  // interior doors (DOOR_499 closed -> DOOR_498 open) are inverted: the open "Close"-only leaf
  // carries the lower id, so the ascending scan never sees the pair.
  SINGLE_DOOR_OPEN_IDS = new Map([
    // Generic trapdoors have distinct open models, two ids after their closed variants.
    [O.TRAPDOOR_4, O.TRAPDOOR_6],
    [O.TRAPDOOR_5, O.TRAPDOOR_7],
    [O.LARGE_DOOR_11, O.LARGE_DOOR_14],
    [O.DOOR_180, O.DOOR_181],
    [O.DOOR_499, O.DOOR_498],
    // Witchaven's and the fishing platform's slug2_village_poordoor opens as fai_barbarian_poordooropen,
    // turned a quarter onto the next tile (Sea Slug capture 20261110T112750 ticks 122, 240): the cache
    // names differ, so the scan can't pair them. 11617 stays Barbarian Village's 11616's open leaf for
    // the reverse lookup (a shared leaf keeps the scan's pair, below); an opened 18168 closes from its tracked state.
    [O.DOOR_389, O.DOOR_279],
    // Games Room experienced variants share the ordinary elf door's reverse
    // open leaf (active rev241 cache; pinned Games Room reference next_loc_stage).
    [O.DOOR_129, O.DOOR_132],
    [O.DOOR_130, O.DOOR_132],
    // Runeversi's ordinary same-tile counterpart is elfdoor_reverse at the
    // exact coordinates on plane 0; the experienced cache variant shares it.
    [O.DOOR_271, O.DOOR_132],
    // RuneSquares experienced room: same close-only leaf as the normal room.
    [O.DOOR_272, O.DOOR_132],
    // Vitur clothing-shop door is a transformed 61840 parent whose visible closed/open
    // children are 61842/61843. The unnamed parent cannot be catalogued by its cache name.
    [O.DOOR_837, O.DOOR_838],
    // Herman's house in Piscatoris: swan_building_door_open has no Close (rsprox 235/03414 tick 231:
    // 12657 at 2351,3679 face 2 opens as 12658 at 2352,3679 face 3, sound 56).
    [O.DOOR_305, O.DOOR_305 + 1],
    // Catacomb outer jail gate: its open cache variant has no Close action.
    [O.GATE_301, O.GATE_302],
    // The Lassar cistern gate opens into its actionless, same-model cache variant.
    [O.GATE_268, O.GATE_269],
    // The Grand Tree's doors (O.TREE_DOOR, O.TREE_DOOR_2) open in place: GrandTree.plugin.js.
    // Troll Stronghold's cache has an action-less open loc 3811 with the same
    // model as closed 3810, so it cannot be paired by the normal action scan.
    [O.STOREROOM_DOOR, O.STOREROOM_DOOR + 1],
    // Tower of Life's door: the open loc 21815 has the same model but no action (cache gameval
    // tol_tower_wall_door / tol_tower_wall_door_open).
    [O.TOWER_DOOR, O.TOWER_DOOR + 1],
    // The Forsaken Tower's entrance: 33491 at 1382,3817 opens into the nameless, actionless
    // 33492, the same model (#6912). The click itself is a PASS_THROUGH_GATES entry; the pair is
    // kept for the reverse lookup, as Tower of Life's is.
    [O.DOOR_571, NAMELESS_DOOR_LEAF_IDS.FORSAKEN_TOWER_DOOR_OPEN],
    // Slepe church crypt gate: its open form 39513 has the same model but no action.
    [O.GATE_210, O.GATE_211],
    // Active cache dump (osrs-241 2026-10-20): 2000/2002 "Door" have Open and
    // models 634/635/574/575/576; 2001/2003 are nameless, actionless, same-model
    // open leaves. They are not placed in the cache map. Cache-derived, no capture.
    [O.DOOR_47, NAMELESS_DOOR_LEAF_IDS.DOOR_47_OPEN],
    [O.DOOR_48, NAMELESS_DOOR_LEAF_IDS.DOOR_48_OPEN],
    // Barbarian Village Longhall: both leaves open four ids later (11620->11624,
    // 11621->11625); 11622/11623 are unused actionless locs.
    [O.LONGHALL_DOOR, O.LONGHALL_DOOR_3],
    [O.LONGHALL_DOOR_2, O.LONGHALL_DOOR_4],
    // Lumbridge Castle's kitchen door (hundred_lumbridge_door 12348 at 3207,3217): its id+1 is a Large
    // door, so the scan never pairs it. 1544, the castle door's open leaf, is the same model with Close.
    [O.DOOR_302, O.DOOR_31],
  ]);

  // Curtains do not swing: the open loc is a drawn-back curtain model (1534: 879/880 vs the
  // closed 1533's 884/885) that replaces the closed one on the same tile with the same rotation.
  // These floor trapdoors likewise replace their model in place.
  // Rellekka's cloth doors (viking_fur_door 4250 -> viking_fur_door_open 4251) part the same way: the
  // open loc keeps the tile and rotation (local 1002313 ticks 86, 92, 2355, 3510; local 1001646 tick 1425 closing).
  IN_PLACE_DOOR_IDS = new Set([O.CURTAIN_3, O.TRAPDOOR_4, O.TRAPDOOR_5, core.CacheDefinitions.getLocId("viking_fur_door")]);

  // Doors that swing to the far side of their wall: the open leaf stays on the closed leaf's tile,
  // turned a quarter, instead of stepping onto the next tile. buildDoorCatalog adds every door
  // whose cache name ends in "_reverse"; these are the others. Jatizso's city gates (rsprox 75:
  // 21403/21405 at 2413,3797 face 3 open as 21404/21406 face 2/0 on the same tiles).
  // Yanille's south entrance door has blocked floor immediately west of the doorway, so its
  // map-backed open pose turns on the closed tile instead of swinging into that wall.
  OWN_TILE_DOOR_IDS = new Set([O.GATE_155, O.GATE_157, O.DOOR_287, O.DOOR_129, O.DOOR_130, O.DOOR_271, O.DOOR_272]);
  // Arceuus's double doors: [left, right, left open, right open] per colour. The two leaves of a
  // colour are four ids apart, so the consecutive-id pairing never finds them. Both leaves turn on
  // their own tiles into their _open locs (local 1001998 ticks 1223/1336 blue, local 1000453 tick
  // 9681 green, rsprox 2297 tick 451 turquoise); the red set is the same cache family, uncaptured.
  ARCEUUS_DOUBLE_DOORS = Object.freeze([
    [O.DOOR_529, O.DOOR_533, O.DOOR_537, O.DOOR_541], // archeuus_door_double_*_turquoise
    [O.DOOR_530, O.DOOR_534, O.DOOR_538, O.DOOR_542], // archeuus_door_double_*_green
    [O.DOOR_531, O.DOOR_535, O.DOOR_539, O.DOOR_543], // archeuus_door_double_*_red
    [O.DOOR_532, O.DOOR_536, O.DOOR_540, O.DOOR_544], // archeuus_door_double_*_blue
  ]);
  for (const [left, right] of ARCEUUS_DOUBLE_DOORS) {
    OWN_TILE_DOOR_IDS.add(left);
    OWN_TILE_DOOR_IDS.add(right);
  }

  // Tree Gnome Stronghold main gate: one 5x2 loc (190, face 2) opens into two
  // nameless 2x2 leaves (191/192), leaving the centre tile clear. A click is areas/GrandTree's
  // (live's pass-through); this swing is what a door:open request gets.
  COMPOSITE_DOOR_OPENINGS = new Map([
    [O.GATE_16, [[191, 0, 0, 2], [192, 3, 0, 0]]],
    // shortcut: swing west past the Rehnison entrance chair; confirm against a live OSRS capture.
    [O.DOOR_85, [[O.DOOR_86, 0, 1, 0]]],
  ]);

  // The Dorgesh-Kaan city entrance is an inter-zone transport in loc-teleports.json; leave
  // its two threshold leaves to LocTeleports instead of swinging them as local doors.
  DORGESH_CITY_DOOR_IDS = new Set([O.DOOR_176, O.DOOR_177]);

  // OSRS wooden gates are two locs that pivot together around the hinge post: a hinge panel
  // and an extension panel. Opening/closing moves BOTH pieces, so the "closed id + 1 = open
  // id" auto-pairing below cannot find them (their ids are unrelated) and the metal
  // double-door families do not apply either. List each gate explicitly.
  // Sources: the original elvarg gate catalog (doors.json "definitions.gates", hinge style)
  // for 1558/1560, 1561/1562, 8810/8811, 12986/12987, 15514/15516; the remaining pairs come
  // from the unresolved gate catalog (gates.unresolved.json closed sets, id-collision) with
  // their adjacent-id open variants. Closed hinge is always the unrotated loc (or first
  // model), closed extension the rotated/mirrored one.
  WOODEN_GATES = Object.freeze([
    woodenGate(O.GATE_4, O.GATE_5, O.GATE_6, O.GATE_7),
    woodenGate(O.GATE_17, O.GATE_167, O.GATE_168, O.GATE_169),
    woodenGate(O.GATE_18, O.GATE_20, O.GATE_19, O.GATE_25),
    woodenGate(O.GATE_21, O.GATE_22, O.GATE_23, O.GATE_24),
    // Tenzing's gate: RSProx 3252 tick 5732 swings both leaves east.
    woodenGate(O.GATE_74, O.GATE_75, O.GATE_76, O.GATE_77),
    woodenGate(O.GATE_78, O.GATE_79, O.GATE_80, 4314), // 4314: open extension, nameless in the cache
    woodenGate(O.GATE_83, O.GATE_84, O.GATE_85, O.GATE_86),
    woodenGate(O.GATE_113, O.GATE_114, O.GATE_115, 12819), // 12819: open extension, nameless in the cache
    woodenGate(O.GATE_116, O.GATE_117, O.GATE_118, O.GATE_119),
    woodenGate(O.GATE_140, O.GATE_142, O.GATE_137, O.GATE_139),
    woodenGate(O.GATE_243, O.GATE_244, O.GATE_245, O.GATE_246),
    woodenGate(O.GATE_322, O.GATE_319, O.GATE_320, O.GATE_321),
    // Tutorial Island survival gate: swings open into 8810/8811's open panels (Zenyte Gate.java).
    woodenGate(O.GATE_90, O.GATE_91, O.GATE_85, O.GATE_86),
    // Shilo Village's inner gate (2261/2262) is the quest's: shut before it, a step through after it
    // (quests/shilovillage/Village.ShiloVillage.js).
  ]);

  WOODEN_GATE_BY_ID = new Map();
  for (const gate of WOODEN_GATES) {
    // Open panels can be shared (the survival gate opens into 8812/8813); the first
    // gate keeps them, and closing restores the remembered closed panels anyway.
    for (const id of [gate.closed.hinge, gate.closed.extension, gate.opened.hinge, gate.opened.extension]) {
      if (!WOODEN_GATE_BY_ID.has(id)) WOODEN_GATE_BY_ID.set(id, gate);
    }
  }

  DOUBLE_DOOR_ID_FAMILIES = Object.freeze([
    // White Knights' Castle: the two leaves share model 639; their open ids are reversed.
    Object.freeze([O.CASTLE_DOOR, O.CASTLE_DOOR_6, O.CASTLE_DOOR_7, O.CASTLE_DOOR_8]),
    // Kourend Crypt's two thresholds have two adjacent shape-0 leaves with the same
    // definition. They keep their loc ids while swinging, so they must not be paired
    // by the single-door consecutive-id heuristic above.
    Object.freeze([O.LARGE_DOORS, O.LARGE_DOORS_2]),
    Object.freeze([O.LARGE_DOORS_3, O.LARGE_DOORS_4]),
    // Large doors (model 633): 1511 opens to 1512, 1513 to 1516 (1514 is an unnamed loc).
    Object.freeze([O.LARGE_DOOR_7, O.LARGE_DOOR_9, O.LARGE_DOOR_8, O.LARGE_DOOR_10]),
    Object.freeze([O.LARGE_DOOR_10, O.LARGE_DOOR_13]),
    Object.freeze([O.GATE_33, O.GATE_34, O.GATE_29, O.GATE_30]),
    Object.freeze([O.DOOR_354, O.DOOR_355, O.DOOR_356, O.DOOR_357]),
    Object.freeze([O.LARGE_DOOR_15, O.LARGE_DOOR_16, O.LARGE_DOOR_17, O.LARGE_DOOR_18]),
    Object.freeze([O.DOOR_36, O.DOOR_37]),
    Object.freeze([O.GATE_18, O.GATE_19]),
    Object.freeze([O.GATE_26, O.GATE_27, O.GATE_29, O.GATE_30]),
    Object.freeze([O.DOORWAY_2, O.DOORWAY_3, O.DOORWAY_4]),
      // Castle Wars large doors. West leaf is left: Saradomin 4423/4424 -> 4425/4426,
    // Zamorak 4428/4427 (ids run east to west on that wall) -> 4430/4429.
    Object.freeze([O.LARGE_DOOR_24, O.LARGE_DOOR_25, O.LARGE_DOOR_26, O.LARGE_DOOR_27]),
    Object.freeze([O.LARGE_DOOR_28, O.LARGE_DOOR_29, O.LARGE_DOOR_30, O.LARGE_DOOR_31]),
    Object.freeze([O.GATE_40, O.GATE_41, O.GATE_29, O.GATE_30]),
    // Sinclair Mansion: model-639 open leaves have a null cache name but a Close action.
    Object.freeze([O.LARGE_DOOR_79, O.LARGE_DOOR_80, 25749, 25751]),
    // Murder Mystery's mansion gate (2741/2742,3555): mirrored leaves with different models, so the
    // generic pairing sees two single gates. 26130/26131 open into 26132/26133 (…openl / …openr).
    Object.freeze([O.GATE_177, O.GATE_178, O.GATE_179, O.GATE_180]),
    // Sins of the Father Arboretum: closed 39251/39253 "Large door" (Open, model
    // 40489) swing east into the nameless/actionless 39252/39254 leaves on the
    // adjacent tiles (capture 1637; matching cache pair).
    Object.freeze([O.LARGE_DOOR_100, O.LARGE_DOOR_101,
      NAMELESS_DOOR_LEAF_IDS.LARGE_DOOR_100_OPEN, NAMELESS_DOOR_LEAF_IDS.LARGE_DOOR_101_OPEN]),
    // The members' gate leaves (1727/1728) at their ordinary placements (2935,3450-3451 face 2 and
    // 2816,3182-3183 face 0): both leaves swing to the far side as metalgateopenl/r (1571/1572) and
    // the player walks through themselves (20261024T220030 rev 241 clicks t1657/t6319; priest-in-peril
    // scrubbed rev 241 click t20395). The Edgeville Dungeon placement stays a pass-through gate
    // above, which takes its clicks first.
    Object.freeze([1727, 1728, 1571, 1572]),
    // Tutorial Island mining exit: same metal gate as 1727/1728 (9717 is the left leaf).
    Object.freeze([O.GATE_92, O.GATE_93, O.GATE_29, O.GATE_30]),
    // Tutorial Island rat cage: same metal gate, face 0 (9719 is the left/south leaf).
    Object.freeze([O.GATE_94, O.GATE_95, O.GATE_29, O.GATE_30]),
    // Catherby/Hemenster metal gates (53 west leaf, 52 east): open into the
    // nameless 28853/28854 leaves, same model (14356).
    Object.freeze([O.GATE_8, O.GATE_9, 28853, 28854]),
    // Large doors sharing model 639 with 1521/1524; they open into that family's 1522/1525.
    Object.freeze([O.LARGE_DOOR_98, O.LARGE_DOOR_99, O.LARGE_DOOR_16, O.LARGE_DOOR_18]),
    // Paterdomus' two-leaf chapel entrance. Closed leaves 3489/3490 swing into
    // the nameless cache locs 3491/3492; all four use model 3544.
    Object.freeze([O.LARGE_DOOR_21, O.LARGE_DOOR_22,
      NAMELESS_DOOR_LEAF_IDS.PIP_TEMPLE_DOOR_LEFT_OPEN, NAMELESS_DOOR_LEAF_IDS.PIP_TEMPLE_DOOR_RIGHT_OPEN]),
    // Lassar residential shadow gate: 48278/48279 open into the paired
    // Close-action leaves 48282/48283 (48280/48281 are unused cache locs).
    Object.freeze([O.DOORS_21, O.DOORS_22, O.DOORS_25, O.DOORS_26]),
    // Lassar pub gate: 48289/48290 swing into the actual Close-action leaves
    // 48291/48292. The two intervening ids are not variants of this gate.
    Object.freeze([O.DOORS_29, O.DOORS_30, O.DOORS_31, O.DOORS_32]),
  ]);
  // Both leaves of each pair are partners of the other.
  SPECIAL_DOUBLE_DOOR_PAIRS = Object.freeze([
    [O.CASTLE_DOOR, O.CASTLE_DOOR_6],
    [O.CASTLE_DOOR_7, O.CASTLE_DOOR_8],
    // Kourend Crypt has two real double-door thresholds at z1. Both closed leaves
    // use the same "Open" loc definition/model; they swing in place and keep their ids.
    [O.LARGE_DOORS, O.LARGE_DOORS_2],
    [O.LARGE_DOORS_3, O.LARGE_DOORS_4],
    [O.GATE_26, O.GATE_27],
    [O.GATE_29, O.GATE_30],
    [O.GATE_33, O.GATE_34],
    [O.DOOR_354, O.DOOR_355],
    [O.DOOR_354, O.DOOR_357],
    [O.DOOR_355, O.DOOR_356],
    [O.DOOR_356, O.DOOR_357],
    [O.GATE_40, O.GATE_41],
    [O.GATE_92, O.GATE_93],
    [O.GATE_94, O.GATE_95],
    [O.GATE_8, O.GATE_9],
    [O.DOORS_21, O.DOORS_22],
    [O.DOORS_25, O.DOORS_26],
    [O.DOORS_29, O.DOORS_30],
    [O.DOORS_31, O.DOORS_32],
    [O.LARGE_DOOR_24, O.LARGE_DOOR_25],
    [O.LARGE_DOOR_26, O.LARGE_DOOR_27],
    [O.LARGE_DOOR_29, O.LARGE_DOOR_28],
    [O.LARGE_DOOR_31, O.LARGE_DOOR_30],
    [O.LARGE_DOOR_98, O.LARGE_DOOR_99],
    [O.LARGE_DOOR_21, O.LARGE_DOOR_22],
    [O.LARGE_DOOR_16, O.LARGE_DOOR_18],
    [O.LARGE_DOOR_7, O.LARGE_DOOR_9],
    [O.LARGE_DOOR_8, O.LARGE_DOOR_10],
    [O.LARGE_DOOR_79, O.LARGE_DOOR_80],
    [25749, 25751],
    // The members' gate leaves at their ordinary placements (see DOUBLE_DOOR_ID_FAMILIES).
    [1727, 1728],
    // Murder Mystery mansion gate (issue 4053): closed 26130/26131, open 26132/26133.
    [O.GATE_177, O.GATE_178],
    [O.GATE_179, O.GATE_180],
    // Sins of the Father Arboretum double door (capture 1637).
    [O.LARGE_DOOR_100, O.LARGE_DOOR_101],
  ]);
  SPECIAL_DOUBLE_DOOR_PARTNER_IDS_BY_ID = new Map();
  for (const [a, b] of SPECIAL_DOUBLE_DOOR_PAIRS) {
    for (const [id, partner] of [[a, b], [b, a]]) {
      SPECIAL_DOUBLE_DOOR_PARTNER_IDS_BY_ID.set(id, [...(SPECIAL_DOUBLE_DOOR_PARTNER_IDS_BY_ID.get(id) ?? []), partner]);
    }
  }
  SPECIAL_DOUBLE_DOOR_OPEN_IDS_BY_CLOSED_ID = new Map([
    [O.CASTLE_DOOR, O.CASTLE_DOOR_7],
    [O.CASTLE_DOOR_6, O.CASTLE_DOOR_8],
    [O.LARGE_DOORS, O.LARGE_DOORS],
    [O.LARGE_DOORS_2, O.LARGE_DOORS_2],
    [O.LARGE_DOORS_3, O.LARGE_DOORS_3],
    [O.LARGE_DOORS_4, O.LARGE_DOORS_4],
    [O.GATE_26, O.GATE_29],
    [O.GATE_27, O.GATE_30],
    [O.GATE_33, O.GATE_29],
    [O.GATE_34, O.GATE_30],
    [O.DOOR_354, O.DOOR_356],
    [O.DOOR_355, O.DOOR_357],
    [O.GATE_40, O.GATE_29],
    [O.GATE_41, O.GATE_30],
    [O.GATE_92, O.GATE_29],
    [O.GATE_93, O.GATE_30],
    [O.GATE_94, O.GATE_29],
    [O.GATE_95, O.GATE_30],
    [O.GATE_8, 28853],
    [O.GATE_9, 28854],
    [O.LARGE_DOOR_24, O.LARGE_DOOR_26],
    [O.LARGE_DOOR_25, O.LARGE_DOOR_27],
    [O.LARGE_DOOR_29, O.LARGE_DOOR_31],
    [O.LARGE_DOOR_28, O.LARGE_DOOR_30],
    [O.LARGE_DOOR_98, O.LARGE_DOOR_16],
    [O.LARGE_DOOR_21, NAMELESS_DOOR_LEAF_IDS.PIP_TEMPLE_DOOR_LEFT_OPEN],
    [O.LARGE_DOOR_22, NAMELESS_DOOR_LEAF_IDS.PIP_TEMPLE_DOOR_RIGHT_OPEN],
    [O.DOORS_21, O.DOORS_25],
    [O.DOORS_22, O.DOORS_26],
    [O.DOORS_29, O.DOORS_31],
    [O.DOORS_30, O.DOORS_32],
    [1727, 1571],
    [1728, 1572],
    [O.GATE_177, O.GATE_179],
    [O.GATE_178, O.GATE_180],
    [O.LARGE_DOOR_99, O.LARGE_DOOR_18],
    [O.LARGE_DOOR_7, O.LARGE_DOOR_8],
    [O.LARGE_DOOR_9, O.LARGE_DOOR_10],
  ]);
  // Gates that let the player through and shut behind them, never staying open. Each leaf is
  // [id, x, y, z, face] of a shape-0 wall loc (a sixth entry names another shape, for a closed
  // centrepiece); crossX/crossY is the boundary the player crosses. crossDiagonal { outside, inside }
  // is a diagonal door crossed corner to corner (eastwardFrom says which side is outside). crossBetween [low, high] with
  // crossRows is a gate more than one tile thick whose tiles the map blocks: the player is carried
  // across, from the low side to the high side or back, along their own row. crossDelay holds the
  // opener that many ticks after the opening sound before the gate opens and they cross (a function
  // of the opener's tile gives a per-side hold). standOnRow (crossX gates) first steps an opener who
  // is one tile off the clicked row onto the clicked leaf's tile on their side. silent sends
  // no opening sound (a gate live opens without a synth). strictCrossing (walkOver gates) opens the
  // gate, with its sound, only once the opener's one-tile crossing step is accepted: a frozen opener
  // leaves it shut. openedByLeaf, one set of leaves per closed leaf in the same order, takes the place of
  // opened where live's open leaves depend on the leaf clicked.
  PASS_THROUGH_GATES = Object.freeze([
    // Bernard Holland's front door (The Writing's on the Wall), as recorded live (rev 243), and his back door, which is
    // taken to work the same: walked through, shut behind. holdOpenOnRequest: see requestDoorOpen.
    Object.freeze({
      closed: [[O.DOOR_864, 1785, 3520, 0, 1]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 1785, 3520, 0, 1],
        [O.DOOR_866, 1785, 3521, 0, 2],
      ],
      crossY: 3521,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 62,
      holdOpenOnRequest: true,
    }),
    Object.freeze({
      closed: [[50801, 1788, 3527, 0, 3]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 1788, 3527, 0, 3],
        [50801, 1788, 3526, 0, 0],
      ],
      crossY: 3527,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 62,
      holdOpenOnRequest: true,
    }),
    // Zombie-pirate hideout's living lower door: rsprox 3032 (rev 231), t4905-4910 and the
    // second Open at t5074-5076. Live swaps in inviswall on the doorway and the secure-open leaf
    // one tile west, plays door_open (62), crosses the west edge and restores the closed loc two
    // ticks later. Approached Open resolves one extra pre-movement pass after arrival.
    Object.freeze({
      closed: [[core.CacheDefinitions.getLocId("brain_living_lower_door"), 3817, 2841, 0, 0]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 3817, 2841, 0, 0],
        [core.CacheDefinitions.getLocId("brain_living_lower_door_secureopen"), 3816, 2841, 0, 1],
      ],
      crossX: 3817,
      walkOver: true,
      strictCrossing: true,
      operateBeforeMovement: true,
      operateBeforeMovementApproachDelay: 1,
      deferInitialFaceUntilApproachDelay: true,
      faceTowardDoorOnCross: true,
      closeTicks: 2,
      openSoundId: 62,
    }),
    // Harmony Island's windmill doors: rsprox 231/3032, the east leaf at ticks 1029-1033 and the west one at 4318-4324. Only
    // the clicked leaf opens, two ticks after a walked arrival, and it is shut again two ticks later.
    // GreatBrainRobbery.Quest decides who may pass (door:toggle).
    ...[["brain_mill_doubledoorl", "brain_mill_doubledoorl_open", 3786, 0], ["brain_mill_doubledoorr", "brain_mill_doubledoorr_open", 3787, 2]]
      .map(([shut, open, x, face]) => Object.freeze({
        closed: [[core.CacheDefinitions.getLocId(shut), x, 2822, 0, 3]],
        opened: [
          [NAMELESS_DOOR_LEAF_IDS.INVISWALL, x, 2822, 0, 3],
          [core.CacheDefinitions.getLocId(open), x, 2821, 0, face],
        ],
        crossY: 2822,
        walkOver: true,
        strictCrossing: true,
        operateBeforeMovement: true,
        operateBeforeMovementApproachDelay: 1,
        deferInitialFaceUntilApproachDelay: true,
        closeTicks: 2,
        openSoundId: 62,
      })),
    // The metal doors of the vault in Zemouregal's Base (mah3_base_door 50517 and its mirror 50518): a revision 243
    // The Curse of Arrav recording, ticks 11095-11097. CurseOfArrav.Quest decides who may pass (door:toggle).
    Object.freeze({
      closed: [[O.METAL_DOORS, 3612, 4582, 0, 2], [O.METAL_DOORS_2, 3612, 4583, 0, 2]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 3612, 4582, 0, 2],
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 3612, 4583, 0, 2],
        [O.METAL_DOORS_3, 3613, 4582, 0, 3],
        [O.METAL_DOORS_4, 3613, 4583, 0, 1],
      ],
      crossX: 3613,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 9847, // coa_vault_door_open_02
      delayedSound: [9850, 50], // coa_vault_door_close_02
    }),
    // The Mourner HQ basement's door to the Mourner Tunnels (rsprox 243/960001, t200-210, t387-400 and t986-996).
    // Mourning's End Part II keeps it locked until Essyllt's key is in hand (door:toggle).
    Object.freeze({
      closed: [[core.CacheDefinitions.getLocId("mourner_hideout_door4"), 2034, 4636, 0, 0]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2034, 4636, 0, 0],
        [core.CacheDefinitions.getLocId("mourner_hideout_door4_open"), 2033, 4636, 0, 1],
      ],
      crossX: 2034,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 81,
    }),
    // The Temple of Marimbo Dungeon's bamboo door to the monkey skull. Not recorded: played as Marim's warehouse door
    // (rsprox 1003132 tick 2113, Village.MonkeyMadnessI.js), whose open leaf (mm_jail_door_inactive) has this door's own
    // model. areas/TempleOfMarimbo.plugin.js decides who may go in and opens it through door:open.
    Object.freeze({
      closed: [[core.CacheDefinitions.getLocId("mm_door_unopenable"), 2777, 9195, 0, 0]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2777, 9195, 0, 0],
        [core.CacheDefinitions.getLocId("mm_jail_door_inactive"), 2776, 9195, 0, 1],
      ],
      crossX: 2777,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 38,
    }),
    // Ali the Mayor's front door in Pollnivneach (recording 243/930113, revision 243, t2690-2692). The Feud keeps it locked
    // (door:toggle) until the keys have been used.
    Object.freeze({
      closed: [
        [core.CacheDefinitions.getLocId("feud_closed_door_right"), 3370, 2970, 0, 2],
        [core.CacheDefinitions.getLocId("feud_closed_door_left"), 3370, 2971, 0, 2],
      ],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 3370, 2970, 0, 2],
        [core.CacheDefinitions.getLocId("feud_open_door_right"), 3371, 2970, 0, 3],
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 3370, 2971, 0, 2],
        [core.CacheDefinitions.getLocId("feud_open_door_left"), 3371, 2971, 0, 1],
      ],
      crossX: 3371,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 62,
    }),
    // Shield of Arrav's gang doors (revision 243 captures): inviswall in the doorway, the open leaf on the tile
    // across, and the door back two ticks later. The quest decides who may go in (door:toggle).
    // The Phoenix Gang's hideout (ShieldOfArrav-PhoenixGang ticks 1330-1332), their weapons store
    // (ShieldOfArrav-BlackArmGang ticks 1050-1052, 1095-1097) and the Black Arm Gang's (ticks 1220-1222).
    ...[
      ["phoenixdoor", 3247, 9779, 1, "fai_varrock_poor_door_inactive", 9780, 2, 9780, 62],
      ["phoenixdoor2", 3251, 3386, 3, "fai_varrock_poor_door_inactive", 3385, 0, 3386, 81],
      ["blackarmdoor", 3185, 3388, 3, "blackarmdoor_open", 3387, 0, 3388, 81],
    ].map(([door, x, y, face, leaf, leafY, leafFace, crossY, openSoundId]) => Object.freeze({
      closed: [[core.CacheDefinitions.getLocId(door), x, y, 0, face]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, x, y, 0, face],
        [core.CacheDefinitions.getLocId(leaf), x, leafY, 0, leafFace],
      ],
      crossY,
      walkOver: true,
      closeTicks: 2,
      openSoundId,
    })),
    // Ardougne Zoo's penguin enclosure door (Cold War, ColdWar.bin rev 243.1 t1418-1421): inviswall in the doorway,
    // the open leaf (21244) on the tile north, the door back two ticks later. The quest decides who may go in (door:toggle).
    Object.freeze({
      closed: [[core.CacheDefinitions.getLocId("peng_ardougne_enclosure_door"), 2594, 3266, 0, 1]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2594, 3266, 0, 1],
        [core.CacheDefinitions.getLocId("peng_ardougne_enclosure_door_open"), 2594, 3267, 0, 2],
      ],
      crossY: 3267,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 62,
    }),
    // The penguin outpost's door to the agility wing (Cold War, ColdWar.bin rev 243.1 t2764-2771): inviswall in the
    // doorway, the open leaf (21165) on the tile west, synth 71, the door back two ticks later.
    Object.freeze({
      closed: [[core.CacheDefinitions.getLocId("peng_base_door_agility"), 2640, 10382, 0, 0]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2640, 10382, 0, 0],
        [core.CacheDefinitions.getLocId("peng_base_door_agility_open"), 2639, 10382, 0, 1],
      ],
      crossX: 2640,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 71,
    }),
    // The penguin outpost's door to the bards' room (Cold War, ColdWar.bin rev 243.1 t2623-2625): inviswall in the
    // doorway, the open leaf (21163) on the tile east, synth 71, the door back two ticks later.
    Object.freeze({
      closed: [[core.CacheDefinitions.getLocId("peng_base_door_bard"), 2662, 10396, 0, 2]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2662, 10396, 0, 2],
        [core.CacheDefinitions.getLocId("peng_base_door_bard_open"), 2663, 10396, 0, 3],
      ],
      crossX: 2663,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 71,
    }),
    // The Penguin Agility Course's fence gate (Cold War, ColdWar.bin rev 243.1 t3056-3058): inviswall in the gateway,
    // the open leaf (21173) on the tile west, synth 1860, the gate back two ticks later. The quest decides who may
    // pass and counts the lap (door:toggle).
    Object.freeze({
      closed: [[core.CacheDefinitions.getLocId("peng_agility_fencing_door"), 2652, 4039, 1, 0]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2652, 4039, 1, 0],
        [core.CacheDefinitions.getLocId("peng_agility_fencing_door_open"), 2651, 4039, 1, 1],
      ],
      crossX: 2652,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 1860,
    }),
    // Heroes' Quest (the user's revision 243.1 captures HeroesQuest-PhoenixGangPt1/Pt2): inviswall in each doorway,
    // the open leaf on the tile across, and the door back two ticks later. HeroesQuest.Quest.js decides who may pass
    // (door:toggle, and its own Push and key handlers for the panel and the side door).
    // The Heroes' Guild's double door (Pt2 ticks 1738-1740 out, 1741-1745 and 1746-1749 in): both leaves, nicedoor_open.
    Object.freeze({
      closed: [
        [core.CacheDefinitions.getLocId("herodoor_r"), 2902, 3511, 0, 0],
        [core.CacheDefinitions.getLocId("herodoor_l"), 2902, 3510, 0, 0],
      ],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2902, 3511, 0, 0],
        [core.CacheDefinitions.getLocId("inaccastledoubledoorr"), 2901, 3511, 0, 1],
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2902, 3510, 0, 0],
        [core.CacheDefinitions.getLocId("inaccastledoubledoorl"), 2901, 3510, 0, 3],
      ],
      crossX: 2902,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 81,
    }),
    // The Wizards' Guild's two double doors (west: rsprox 232/3139 ticks 2427-2432, 241/911601 ticks 327-331; east:
    // 232/3139 ticks 2497-2499, 2519-2521): the opener steps onto the clicked leaf's row and walks through, both leaves
    // open inwards, and the door is back two ticks later. ArdougneMagicGuildDiary decides who may pass (door:toggle).
    ...[
      { x: 2584, face: 2, inside: 2585, crossX: 2585, left: 3088, right: 3087 },
      { x: 2597, face: 0, inside: 2596, crossX: 2597, left: 3087, right: 3088 },
    ].map(({ x, face, inside, crossX, left, right }) => Object.freeze({
      closed: [
        [O.MAGIC_GUILD_DOOR, x, left, 0, face],
        [O.MAGIC_GUILD_DOOR_2, x, right, 0, face],
      ],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, x, left, 0, face],
        [core.CacheDefinitions.getLocId("inaccastledoubledoorl"), inside, left, 0, face === 2 ? 1 : 3],
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, x, right, 0, face],
        [core.CacheDefinitions.getLocId("inaccastledoubledoorr"), inside, right, 0, face === 2 ? 3 : 1],
      ],
      crossX,
      standOnRow: true,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 46,
    })),
    // The Shrimp and Parrot's kitchen door (Pt2 ticks 77-81), the kitchen's panel into Mr Olbors' garden (Push,
    // ticks 145-148) and Scarface Pete's locked side door (the miscellaneous key, ticks 160-162), all door_open. His front
    // door behind Garv and his treasure room's door as the partner crosses them (rsprox.com
    // 138051431dec44398b88a3d836df84a0 ticks 368-370, 521-523 and 651-653, and 617-619 and 639-641).
    ...[
      ["herokitchendoor", 2788, 3189, 1, "inactiveposhdoor", 2788, 3190, 2, { crossY: 3190 }],
      ["herokitchenpanel", 2787, 3190, 0, "inactivesecretdoor", 2786, 3190, 1, { crossX: 2787 }],
      ["pete_sidedoor", 2781, 3197, 3, "inactiveposhdoor", 2781, 3196, 0, { crossY: 3197 }],
      ["garvdoor", 2774, 3187, 1, "inactiveposhdoor", 2774, 3188, 2, { crossY: 3188 }],
      ["pete_treasuredoor", 2764, 3197, 0, "inactiveposhdoor", 2763, 3197, 1, { crossX: 2764 }],
    ].map(([door, x, y, face, leaf, leafX, leafY, leafFace, cross]) => Object.freeze({
      closed: [[core.CacheDefinitions.getLocId(door), x, y, 0, face]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, x, y, 0, face],
        [core.CacheDefinitions.getLocId(leaf), leafX, leafY, 0, leafFace],
      ],
      ...cross,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 62,
    })),
    // Haunted Mine crane-room door (hauntedmine_boss_door 4962), rev 243 normal-world recordings
    // 923562 ticks 1415-1418 (east to west) and 1919-1922 (west to east), 923328 ticks 1269-1272: inviswall on the
    // doorway, inactivepoordoor (1539) rotation 1 a tile west, door_open (62) as the opener steps
    // across the tick after arriving, and the closed door back two ticks later.
    Object.freeze({
      closed: [[core.CacheDefinitions.getLocId("hauntedmine_boss_door"), 2799, 4453, 0, 0]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2799, 4453, 0, 0],
        [core.CacheDefinitions.getLocId("inactivepoordoor"), 2798, 4453, 0, 1],
      ],
      crossX: 2799,
      walkOver: true,
      strictCrossing: true,
      operateBeforeMovement: true,
      faceTowardDoorOnCross: true,
      closeTicks: 2,
      openSoundId: 62,
    }),
    // Haunted Mine's crystal door (hauntedmine_rewarddoor_l/_r 4963/4964), rev 243 run local 1002619
    // ticks 1791-1796: inviswall on both doorway tiles and the open leaves a tile south, nicedoor_open
    // (81) as the player steps through, and the door back two ticks later. It never stands open, so
    // nobody else walks through an opening. HauntedMine.Quest.js decides who may open it (door:toggle).
    // The level-2 pair (2789,4593) shares the ids, uncaptured, and stays an ordinary double door.
    Object.freeze({
      closed: [
        [core.CacheDefinitions.getLocId("hauntedmine_rewarddoor_r"), 2772, 4450, 0, 3],
        [core.CacheDefinitions.getLocId("hauntedmine_rewarddoor_l"), 2773, 4450, 0, 3],
      ],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2772, 4450, 0, 3],
        [core.CacheDefinitions.getLocId("inaccastledoubledoorr"), 2772, 4449, 0, 0],
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2773, 4450, 0, 3],
        [core.CacheDefinitions.getLocId("inaccastledoubledoorl"), 2773, 4449, 0, 2],
      ],
      crossY: 4450,
      walkOver: true,
      // Arrived 1793, opened and crossed 1794: the Open resolves before that tick's movement.
      operateBeforeMovement: true,
      closeTicks: 2,
      openSoundId: 81,
    }),
    // The four-diamonds pyramid entrance (four_diamonds_door_mirror 6547 at 3232,2899, face 1, shape 10):
    // rsprox 3017 ticks 954-957, 1012-1016 and 1212-1214 (both directions): the leaf swaps in place
    // to four_diamonds_dooropen_mirror (6548) on the doorway tile as the player steps through,
    // synth 62, and the closed door is back two ticks later, silent. No inviswall: the shape-10
    // leaves never block the tile. The crossing boundary is between y2899 and y2900.
    Object.freeze({
      closed: [[core.CacheDefinitions.getLocId("four_diamonds_door_mirror"), 3232, 2899, 0, 1]],
      opened: [[core.CacheDefinitions.getLocId("four_diamonds_dooropen_mirror"), 3232, 2899, 0, 1]],
      crossY: 2900,
      walkOver: true,
      operateBeforeMovement: true,
      closeTicks: 2,
      openSoundId: 62,
    }),
    // Tai Bwo Wannai bamboo door (tbwt_bamboo_door 779 at 2802,3058, face 2): rsprox 3030 ticks
    // 1225-1229 (east to west) and 1419-1425 (west to east): inviswall on the doorway and
    // tbwt_bamboo_door_inactive (780) a tile east, synth 40 as the player steps through, and the
    // closed door back two ticks after the swap, silent. The crossing boundary is between x2802
    // and x2803 in both directions.
    Object.freeze({
      closed: [[core.CacheDefinitions.getLocId("tbwt_bamboo_door"), 2802, 3058, 0, 2]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2802, 3058, 0, 2],
        [core.CacheDefinitions.getLocId("tbwt_bamboo_door_inactive"), 2803, 3058, 0, 3],
      ],
      crossX: 2803,
      walkOver: true,
      operateBeforeMovement: true,
      closeTicks: 2,
      openSoundId: 40,
    }),
    // Underground Pass, Kardia's door (cavewitch_door 3270): the user's capture "Underground Pass" (rev 243.1)
    // ticks 4403-4408 (in) and 4448-4452 (out). Live swaps in inviswall on the doorway and witchdoor (3271)
    // one tile west, plays door_open (62), crosses the west edge and restores the door two ticks later.
    // Until the witch has her cat it stays shut: undergroundpass/Lair.UndergroundPass.js claims the click first.
    Object.freeze({
      closed: [[core.CacheDefinitions.getLocId("cavewitch_door"), 2158, 4566, 1, 0]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2158, 4566, 1, 0],
        [core.CacheDefinitions.getLocId("witchdoor"), 2157, 4566, 1, 1],
      ],
      crossX: 2158,
      walkOver: true,
      strictCrossing: true,
      closeTicks: 2,
      openSoundId: 62,
    }),
    // Museum cleaning gate: captures 1702 (rev226) and 1704 (rev227) show this shared
    // swap and three-tick restore; MuseumEntrance owns the admission check.
    Object.freeze({
      closed: [[core.CacheDefinitions.getLocId("vm_barrier_guard_gate"), 3261, 3446, 0, 1]],
      opened: [
        [core.CacheDefinitions.getLocId("vm_invisbarrier"), 3261, 3446, 0, 1],
        [core.CacheDefinitions.getLocId("vm_barrier_guard_gate"), 3261, 3447, 0, 0],
      ],
      crossY: 3447,
      walkOver: true,
      closeTicks: 3,
    }),
    // The fence gate east of Varrock by the quetzal platform (rsprox 232/3228 ticks 561-568, 642-644,
    // 931-937; 232/3227 ticks 4502-4516; 232/3231 ticks 286-294): vm_fencing_invisible_wall in the doorway, both
    // leaves swung west, the player walks across the next tick and the gate is back two ticks after
    // it opened. No synth is sent for it.
    Object.freeze({
      closed: [
        [core.CacheDefinitions.getLocId("vm_fencegate_l"), 3296, 3428, 0, 0],
        [core.CacheDefinitions.getLocId("vm_fencegate_r"), 3296, 3429, 0, 0],
      ],
      opened: [
        [core.CacheDefinitions.getLocId("vm_fencing_invisible_wall"), 3296, 3429, 0, 0],
        [core.CacheDefinitions.getLocId("vm_fencing_invisible_wall"), 3296, 3428, 0, 0],
        [core.CacheDefinitions.getLocId("vm_fencegate_r"), 3295, 3429, 0, 1],
        [core.CacheDefinitions.getLocId("vm_fencegate_l"), 3294, 3429, 0, 1],
      ],
      crossX: 3296,
      walkOver: true,
      closeTicks: 2,
      silent: true,
    }),
    // Witchaven's puzzle doors keep their clipped threshold while each permitted
    // player crosses. Explicit placements also identify a temporarily open leaf: live's open leaf is
    // inactiveposhdoor, and famcrest_doori2h1_open for the gold room's door (Family Crest, revision 242
    // capture local 1002252 ticks 1241, 1254, 1283, 1356).
    ...[
      [O.DOOR_73, 2719, 9671, 1, null, 9672, "inactiveposhdoor"],
      [O.DOOR_75, 2722, 9671, 1, null, 9672, "inactiveposhdoor"],
      [O.DOOR_76, 2727, 9690, 2, 2728, null, "famcrest_doori2h1_open"],
      [O.DOOR_77, 2723, 9711, 3, null, 9711, "inactiveposhdoor"],
    ].map(([id, x, y, face, crossX, crossY, leaf]) => {
      const [dx, dy] = [[-1, 0], [0, 1], [1, 0], [0, -1]][face];
      return Object.freeze({
        closed: [[id, x, y, 0, face]],
        opened: [
          [NAMELESS_DOOR_LEAF_IDS.INVISWALL, x, y, 0, face],
          [core.CacheDefinitions.getLocId(leaf) ?? id, x + dx, y + dy, 0, (face + 1) & 3],
        ],
        crossX, crossY,
        walkOver: true,
        closeTicks: 2,
        openSoundId: 62,
      });
    }),
    // Zanaris market's eastbound and southbound entrances. Keep the wall clipped
    // while the opener crosses so a second player cannot follow through unpaid. strictCrossing:
    // the door opens only once the crossing step is accepted, so a frozen opener keeps the toll.
    Object.freeze({
      closed: [[O.MAGIC_DOOR_2, 2469, 4438, 0, 2], [O.MAGIC_DOOR_4, 2469, 4437, 0, 2]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2469, 4438, 0, 2],
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2469, 4437, 0, 2],
        [O.MAGIC_DOOR_3, 2470, 4438, 0, 1],
        [O.MAGIC_DOOR_5, 2470, 4437, 0, 3],
      ],
      crossX: 2470,
      walkOver: true,
      strictCrossing: true,
      closeTicks: 2,
      openSoundId: 62,
    }),
    Object.freeze({
      closed: [[O.MAGIC_DOOR_2, 2466, 4434, 0, 3], [O.MAGIC_DOOR_4, 2465, 4434, 0, 3]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2466, 4434, 0, 3],
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2465, 4434, 0, 3],
        [O.MAGIC_DOOR_3, 2466, 4433, 0, 2],
        [O.MAGIC_DOOR_5, 2465, 4433, 0, 0],
      ],
      crossY: 4434,
      walkOver: true,
      strictCrossing: true,
      closeTicks: 2,
      openSoundId: 62,
    }),
    // The members' gate in the Edgeville Dungeon, between the zombies and the Wilderness chaos druids (rsprox
    // capture rev 243, ticks 132-146 going north and 398-401 coming back): on arrival both leaves become
    // invisible walls and the actionless open leaves (inacmetalgateopenl/r) stand one tile north, with
    // iron_door_open (71); the player walks across on that tick and the gate is shut two ticks later.
    Object.freeze({
      closed: [
        [core.CacheDefinitions.getLocId("membergatel"), 3131, 9917, 0, 1],
        [core.CacheDefinitions.getLocId("membergater"), 3132, 9917, 0, 1],
      ],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 3131, 9917, 0, 1],
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 3132, 9917, 0, 1],
        [core.CacheDefinitions.getLocId("inacmetalgateopenl"), 3131, 9918, 0, 0],
        [core.CacheDefinitions.getLocId("inacmetalgateopenr"), 3132, 9918, 0, 2],
      ],
      crossY: 9918,
      walkOver: true,
      operateBeforeMovement: true,
      closeTicks: 2,
      openSoundId: 71,
    }),
    // Gu'Tanoth's city gates (Watchtower capture Watchtower.bin, rev 242): the east gate opens with
    // two invisible walls in the doorway and its leaves swung south (t2228), the north-west gate with
    // its leaves swung west (t2319); sound 46 and back two ticks later. Who may pass is Watchtower's
    // (door:toggle).
    Object.freeze({
      closed: [[O.CITY_GATE_4, 2549, 3028, 0, 3], [O.CITY_GATE_3, 2550, 3028, 0, 3]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2549, 3028, 0, 3],
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2550, 3028, 0, 3],
        [NAMELESS_DOOR_LEAF_IDS.OGRE_GUARD_GATE_LEFT_OPEN, 2549, 3027, 0, 0],
        [NAMELESS_DOOR_LEAF_IDS.OGRE_GUARD_GATE_RIGHT_OPEN, 2550, 3027, 0, 2],
      ],
      crossY: 3028,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 46,
    }),
    Object.freeze({
      closed: [[O.CITY_GATE_5, 2504, 3062, 0, 0], [O.CITY_GATE_6, 2504, 3063, 0, 0]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.OGRE_GUARD_GATE_LEFT_OPEN, 2503, 3062, 0, 3],
        [NAMELESS_DOOR_LEAF_IDS.OGRE_GUARD_GATE_RIGHT_OPEN, 2503, 3063, 0, 1],
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2504, 3062, 0, 0],
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2504, 3063, 0, 0],
      ],
      crossX: 2504,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 46,
    }),
    // Lucien's house: the maintainer's review5926064464 cites 242/912207 ticks13005–13007
    // and 232/03233 ticks944–946: a blocker stays at the entrance while the opener walks
    // across, and the closed door returns two ticks later (not an ordinary shared opening).
    Object.freeze({
      closed: [[O.DOOR_13, 3122, 3488, 0, 3]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 3122, 3488, 0, 3],
        [NAMELESS_DOOR_LEAF_IDS.IKOV_LUCIEN_DOOR_OPEN, 3122, 3487, 0, 0],
      ],
      crossY: 3488,
      walkOver: true,
      closeTicks: 2,
    }),
    // Authored Ikov passage: a shared blocker preserves unqualified players' clipping.
    // The authorized opener is explicitly carried one tile; this is not ordinary clipped walking.
    Object.freeze({
      closed: [[O.DOOR_11, 2646, 9870, 0, 1]],
      opened: [[NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2646, 9870, 0, 1], [O.DOOR_11, 2646, 9871, 0, 2]],
      crossY: 9871,
      carry: true,
      guardCarry: true,
      closeTicks: 2,
    }),
    // Temple of Ikov's door of fear (ikov_dooroffearr 95 / ikov_dooroffearl 94), the user's rev 243 capture
    // TempleOfIkov ticks 1227-1230: Open puts inviswall 38848 on both doorway tiles and the open leaves
    // (inacmetalgateopenr/l) on the tiles south, sound 69 (grate_open), the player steps across and the
    // door is back two ticks later. Without the Pendant of Lucien worn TempleOfIkov turns them back first
    // (door:toggle).
    // Temple of Ikov's wall to the Guardians (the user's rev 243 capture TempleOfIkov ticks 1939-1943): secretdoor2
    // (1597, face 1) at 2643,9892; Push puts inviswall on its tile and inactivesecretdoor2 on the tile north, turned
    // a quarter, with scrape (2410); the player steps over and the wall is back two ticks later.
    Object.freeze({
      closed: [[O.WALL_5, 2643, 9892, 0, 1]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2643, 9892, 0, 1],
        [NAMELESS_DOOR_LEAF_IDS.CLOCK_TOWER_SECRET_WALL_OPEN, 2643, 9893, 0, 2],
      ],
      crossY: 9893,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 2410,
    }),
    Object.freeze({
      closed: [[O.GATE_13, 2661, 9815, 0, 3], [O.GATE_12, 2662, 9815, 0, 3]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2661, 9815, 0, 3],
        [NAMELESS_DOOR_LEAF_IDS.MORT_MYRE_GATE_LEFT_OPEN, 2661, 9814, 0, 0],
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2662, 9815, 0, 3],
        [NAMELESS_DOOR_LEAF_IDS.MORT_MYRE_GATE_RIGHT_OPEN, 2662, 9814, 0, 2],
      ],
      crossY: 9815,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 69,
    }),
    // Braindeath Island: the compound's north gate by 50% Luke (Rum Deal capture ticks 1467-1469, 1579-1581).
    // Inviswall 38848 in the doorway and the open leaf the tile north with door_open (62); the player walks
    // over and the gate is back two ticks later. Rum Deal opens it through door:open after Luke's lines.
    Object.freeze({
      closed: [[O.GATE_96, 2120, 5098, 0, 1]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2120, 5098, 0, 1],
        [NAMELESS_DOOR_LEAF_IDS.RUM_DEAL_GATE_OPEN, 2120, 5099, 0, 0],
      ],
      crossY: 5099,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 62,
    }),
    // The Path of Glouphrie's strongroom gate (rsprox 1694 ticks 3051-3053 going in, 3347-3349 coming out): inviswall
    // 38848 in the doorway and the open leaf the tile west with iron_door_open (71); the player walks over and the gate is
    // back two ticks later. PathOfGlouphrie.Quest decides who may pass (door:toggle).
    Object.freeze({
      closed: [[O.GATE_283, 2782, 4255, 0, 0]],
      opened: [[NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2782, 4255, 0, 0], [O.GATE_284, 2781, 4255, 0, 1]],
      crossX: 2782,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 71,
    }),
    // Death Plateau: Harold's door (233/03247.txt:4726-4744, and leaving at :5755-5783). The doorway gets inviswall
    // 38848 and the open door the tile south; the player walks over, and the door is back two ticks later. Entering,
    // the quest knocks first ("You knock on the door.", "Harold: Come in!") and opens it through door:open.
    Object.freeze({
      closed: [[O.DOOR_115, 2906, 3543, 1, 3]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2906, 3543, 1, 3],
        [NAMELESS_DOOR_LEAF_IDS.HAROLD_DOOR_OPEN, 2906, 3542, 1, 0],
      ],
      crossY: 3543,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 81,
    }),
    // Death Plateau equipment room door (233/03252.txt:36053-36090): the same swap, the open door the tile north.
    Object.freeze({
      closed: [[O.LARGE_DOOR_23, 2894, 3566, 0, 1]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2894, 3566, 0, 1],
        [NAMELESS_DOOR_LEAF_IDS.CASTLE_DOOR_OPEN, 2894, 3567, 0, 2],
      ],
      crossY: 3567,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 81,
    }),
    // Tenzing's front door (death_sherpa_door), rsprox local 1001800 ticks 24737 and 25196: inviswall in the
    // doorway, the open door the tile east and door_open (62); the player steps through and the door is back two
    // ticks later. Before he has met the player, Death Plateau knocks first (door:toggle) and opens it through door:open.
    Object.freeze({
      closed: [[O.DOOR_113, 2822, 3555, 0, 2]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2822, 3555, 0, 2],
        [NAMELESS_DOOR_LEAF_IDS.SHERPA_DOOR_OPEN, 2823, 3555, 0, 3],
      ],
      crossX: 2823,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 62,
    }),
    // Tenzing's back door (death_sherpa_backdoor), tick 25264: the same, the open door the tile north.
    Object.freeze({
      closed: [[O.DOOR_114, 2820, 3557, 0, 1]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2820, 3557, 0, 1],
        [NAMELESS_DOOR_LEAF_IDS.SHERPA_DOOR_OPEN, 2820, 3558, 0, 2],
      ],
      crossY: 3558,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 62,
    }),
    // Grand Tree footage at 6:58 and 7:48 shows the player walking through the opened leaves.
    Object.freeze({
      closed: [[O.PRISON_DOOR_8, 2465, 3496, 3, 0]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2465, 3496, 3, 0],
        [O.PRISON_DOOR_8, 2466, 3496, 3, 1],
      ],
      crossX: 2465,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 69,
    }),
    // The Karamja shipyard gate swings west as one piece, both leaves in a row along y 3041, from
    // either side: captures local 1002189 tick 11325 (in, rev 242) and local 1001562 tick 6137 (out,
    // rev 241). Sound 67 (the default) and the gate is back two ticks later.
    Object.freeze({
      closed: [[O.GATE_55, 2945, 3041, 0, 0], [O.GATE_56, 2945, 3042, 0, 0]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2945, 3041, 0, 0],
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2945, 3042, 0, 0],
        [NAMELESS_DOOR_LEAF_IDS.SHIPYARD_GATE_LEFT_OPEN, 2944, 3041, 0, 3],
        [NAMELESS_DOOR_LEAF_IDS.SHIPYARD_GATE_RIGHT_OPEN, 2943, 3041, 0, 3],
      ],
      crossX: 2945,
      walkOver: true,
      closeTicks: 2,
    }),
    // The Mourner HQ's upstairs cage (mournerquaters_gater/gatel 2060/2058), Biohazard capture
    // 20261110T121228-5ab63b4 ticks 557 (in) and 580 (out): inviswall on both gate tiles, the open
    // leaves on the tiles east, grate_open (69), the player steps across and the gate is back two
    // ticks later. Biohazard's key check runs first (door:toggle). Live puts the two open leaves on
    // swapped tiles when the left leaf is clicked (tick 580); one layout is used here.
    Object.freeze({
      closed: [[O.GATE_45, 2551, 3325, 1, 2], [O.GATE_44, 2551, 3326, 1, 2]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2551, 3325, 1, 2],
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2551, 3326, 1, 2],
        [NAMELESS_DOOR_LEAF_IDS.MOURNER_CAGE_GATE_LEFT_OPEN, 2552, 3325, 1, 3],
        [NAMELESS_DOOR_LEAF_IDS.MOURNER_CAGE_GATE_RIGHT_OPEN, 2552, 3326, 1, 1],
      ],
      crossX: 2552,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 69,
    }),
    // Farming Guild entrance (kebos_farming_guild_door_left/right_closed), crossed both ways in rsprox
    // 239 ticks 1648-1651 (in) and 1692 ticks 939-942 (out): Open puts inviswall 38848 on both doorway
    // tiles and the open leaves on the tiles south, sound 62, the player steps across in the same tick
    // and the door is back two ticks later. Its cache open leaves are nameless with no Close, so the
    // catalog never pairs them. The 45 Farming check is Guild.Farming's (door:toggle).
    Object.freeze({
      closed: [[O.DOOR_578, 1248, 3723, 0, 3], [O.DOOR_579, 1249, 3723, 0, 3]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 1249, 3723, 0, 3],
        [NAMELESS_DOOR_LEAF_IDS.FARMING_GUILD_DOOR_RIGHT_OPEN, 1249, 3722, 0, 2],
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 1248, 3723, 0, 3],
        [NAMELESS_DOOR_LEAF_IDS.FARMING_GUILD_DOOR_LEFT_OPEN, 1248, 3722, 0, 0],
      ],
      crossY: 3723,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 62,
    }),
    // The Elemental Workshop's odd looking wall (elemental_workshop_oddwall_l/_r), the user's rev 242
    // capture ElementalWorkshop1.bin ticks 197-200 (in) and 239-242 (out): Open puts
    // elemental_workshop_inviswall (18505) on both wall tiles and the open leaves on the tiles north,
    // scrape (2410), the player steps across in the same tick both ways and the wall is back two ticks
    // later. The key rule is ElementalWorkshopI.Quest's, which opens it through door:open.
    Object.freeze({
      closed: [[O.ODD_LOOKING_WALL_8, 2709, 3495, 0, 1], [O.ODD_LOOKING_WALL_7, 2710, 3495, 0, 1]],
      opened: [
        [O.ODD_LOOKING_WALL_6, 2709, 3495, 0, 1],
        [O.ODD_LOOKING_WALL_6, 2710, 3495, 0, 1],
        [NAMELESS_DOOR_LEAF_IDS.ELEMENTAL_WORKSHOP_WALL_LEFT_OPEN, 2709, 3496, 0, 0],
        [NAMELESS_DOOR_LEAF_IDS.ELEMENTAL_WORKSHOP_WALL_RIGHT_OPEN, 2710, 3496, 0, 2],
      ],
      crossY: 3496,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 2410,
    }),
    // Edgeville Dungeon's odd looking wall (oddwall_l 1736 / oddwall_r 1734, west edge) to the rats'
    // room west of it (rsprox 321, rev 230): Push puts inviswall on both wall tiles and the open leaves
    // (openoddwall_l 1737 / _r 1735) on the tiles west, and the wall is back two ticks after it opened.
    // From the dungeon (east, t172-177) the opener walks onto the leaf's own tile (3094,9895 at t173,
    // from 3094,9894), scrape (2410) plays on arrival, and two ticks later (t175) the wall swaps and
    // they step west. From the room (west, t1187-1190) the wall swaps with the scrape on the tick after
    // the Push. No requirement and no message (OSRS Wiki, Odd looking wall (Edgeville Dungeon)).
    Object.freeze({
      closed: [[O.ODD_LOOKING_WALL_4, 3094, 9895, 0, 0], [O.ODD_LOOKING_WALL_2, 3094, 9896, 0, 0]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 3094, 9895, 0, 0],
        [O.ODD_LOOKING_WALL_5, 3093, 9895, 0, 3],
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 3094, 9896, 0, 0],
        [O.ODD_LOOKING_WALL_3, 3093, 9896, 0, 1],
      ],
      crossX: 3094,
      walkOver: true,
      standOnRow: true,
      crossDelay: (from) => (from.getX() >= 3094 ? 2 : 0),
      closeTicks: 2,
      openSoundId: 2410,
    }),
    // Hemenster, rev 243: 4562c610668e49d4937365bd039b972d t680-682 and
    // 680ffe9f6eb74e66b30e63dae54e657b t3246-3248. Morris checks entry in FishingContest.
    Object.freeze({
      closed: [[O.GATE_4, 2642, 3442, 0, 2], [O.GATE_5, 2642, 3441, 0, 2]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2642, 3442, 0, 2],
        [O.GATE_6, 2643, 3442, 0, 1],
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2642, 3441, 0, 2],
        [O.GATE_7, 2644, 3442, 0, 1],
      ],
      crossX: 2643,
      walkOver: true,
      strictCrossing: true,
      closeTicks: 2,
      openSoundId: 67,
    }),
    // The Meiyerditch Laboratories' double door (myq3_lab_door_locked_l/_r 17911/17912), the user's rev 241 recording
    // rsprox 241/900105 ticks 4008-4016 and 14947-14950, rsprox.net 395 (rev 231) ticks 23338-23346 (out), 23400-23404 (in)
    // and 23423-23426, 1636 (rev 226) ticks 4990-4996: the tick after the player reaches it, Open puts inviswall on both
    // doorway tiles and the open leaves on the tiles north, door_open (62), the player steps across in the same tick and
    // the door is back two ticks later. The clicked leaf's side always gets the _l_open leaf, the other one _r_open.
    // Across to the north the player turns back to the door on the next tick (395 tick 23403); to the south they don't.
    // Until the mutated bloodveld is dead it is damaged: Access.SinsOfTheFather's door:toggle.
    (() => {
      const loc = (name) => core.CacheDefinitions.getLocId(name);
      const leaves = (west, east) => [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 3629, 9680, 0, 1],
        [loc(west), 3629, 9681, 0, 0],
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 3630, 9680, 0, 1],
        [loc(east), 3630, 9681, 0, 2],
      ];
      const byWest = leaves("myq3_lab_door_locked_l_open", "myq3_lab_door_locked_r_open");
      const byEast = leaves("myq3_lab_door_locked_r_open", "myq3_lab_door_locked_l_open");
      return Object.freeze({
        closed: [[loc("myq3_lab_door_locked_l"), 3629, 9680, 0, 1], [loc("myq3_lab_door_locked_r"), 3630, 9680, 0, 1]],
        opened: byWest,
        openedByLeaf: [byWest, byEast],
        crossY: 9681,
        walkOver: true,
        operateBeforeMovement: true,
        faceTowardDoorOnCross: true,
        closeTicks: 2,
        openSoundId: 62,
      });
    })(),
    // Observatory Quest's kitchen gate (keepgate_closed/_left), RSProx 20261110T110141-5ab63b4
    // ticks 856-858, 888-890 and 914-920 (rev 242): Open puts inviswall 38848 on both doorway
    // tiles and the open leaves (inacmetalgateopenr/l) on the tiles north, sound 71, the player
    // steps across in the same tick both ways and the gate is back two ticks later. The key and
    // guard rules are ObservatoryQuest.Quest's (door:toggle).
    Object.freeze({
      closed: [[O.KITCHEN_GATE, 2327, 9393, 0, 1], [O.KITCHEN_GATE_2, 2326, 9393, 0, 1]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2327, 9393, 0, 1],
        [NAMELESS_DOOR_LEAF_IDS.MORT_MYRE_GATE_LEFT_OPEN, 2327, 9394, 0, 2],
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2326, 9393, 0, 1],
        [NAMELESS_DOOR_LEAF_IDS.MORT_MYRE_GATE_RIGHT_OPEN, 2326, 9394, 0, 0],
      ],
      crossY: 9394,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 71,
    }),
    // Ardougne Sewers gate (picklock3_l/_r), rsprox capture 1625 (rev 226) ticks 2003-2005 and 2512-2515: the
    // clicked leaf alone swaps for inviswall 38848 and its open leaf (inacmetalgateopenr) the tile east, sound 71,
    // the player walks across and the leaf is back two ticks later. Only the south leaf (9714) was captured; the
    // north leaf takes inacmetalgateopenl turned the other way, as the kitchen gate's pair does (Ours). The lock
    // from the west is skills/thieving/LockedDoors.Thieving.js (door:toggle), which opens it through door:open.
    ...[
      [O.GATE_100, 9714, NAMELESS_DOOR_LEAF_IDS.MORT_MYRE_GATE_LEFT_OPEN, 3],
      [O.GATE_99, 9715, NAMELESS_DOOR_LEAF_IDS.MORT_MYRE_GATE_RIGHT_OPEN, 1],
    ].map(([id, y, openId, openFace]) => Object.freeze({
      closed: [[id, 2655, y, 0, 2]],
      opened: [[NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2655, y, 0, 2], [openId, 2656, y, 0, openFace]],
      crossX: 2656,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 71,
    })),
    // The H.A.M. storerooms' doors (dttd_ham_door 15759, rotations 0 and 2), which have no open loc: a pick (or Open from
    // the room) swings the door open, the player walks through and it shuts about two ticks later (YouTube, 2023,
    // 2:44-2:47: https://www.youtube.com/watch?v=m8FpSbzquxo). Ours: inviswall in the doorway, the door's own loc a
    // quarter turned on the corridor tile and door_open (62), as the captured zombie-pirate door above, since the
    // video does not show the swing's tiles. The lock is skills/thieving/LockedDoors.Thieving.js's.
    ...[[2567, 5192, 0], [2567, 5198, 0], [2576, 5192, 2], [2576, 5198, 2]].map(([x, y, face]) => Object.freeze({
      closed: [[O.DOOR_362, x, y, 0, face]],
      opened: [[NAMELESS_DOOR_LEAF_IDS.INVISWALL, x, y, 0, face], [O.DOOR_362, face === 0 ? x - 1 : x + 1, y, 0, face + 1]],
      crossX: face === 0 ? x : x + 1,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 62,
    })),
    // Bea's farm gate (baw_fencegate_l/r 33155/33156, The Birds and the Wasps), opened from the farm in the user's capture
    // TheBirdsAndTheWasps (local 1002658 ticks 674-678, rev 243): baw_fencing_invisible_wall (33157) on both gate tiles, the
    // leaves swung a quarter onto the two tiles west of the right one, gate_open (67) with gate_close (66) 60 cycles
    // late in the same tick, the player across the west edge and the gate back two ticks later.
    Object.freeze({
      closed: [[O.GATE_329, 3304, 3369, 0, 0], [O.GATE_330, 3304, 3370, 0, 0]],
      opened: [
        [O.GAP_55, 3304, 3370, 0, 0],
        [O.GAP_55, 3304, 3369, 0, 0],
        [O.GATE_330, 3303, 3370, 0, 1],
        [O.GATE_329, 3302, 3370, 0, 1],
      ],
      crossX: 3304,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 67,
      delayedSound: [66, 60],
    }),
    // Camelot castle's grounds gate (kr_camelot_metalgateclosedl/r), crossed both ways in the user's rsprox captures
    // (local 1001994 ticks 16536-16541, 17415-17419 and 17539-17543, local 1001800 ticks 23184 and 23277; rev 242):
    // Open puts inviswall 38848 on both gate tiles and the nameless open leaves on the tiles north, sound 69
    // (grate_open), the player steps across in the same tick and the gate is back two ticks later. It never stays
    // open: its open leaves have no name, so a client shows them no menu. King's Ransom sends a player Morgan holds
    // back to the cell first (door:toggle).
    Object.freeze({
      closed: [[O.GATE_175, 2757, 3482, 0, 1], [O.GATE_176, 2758, 3482, 0, 1]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2757, 3482, 0, 1],
        [NAMELESS_DOOR_LEAF_IDS.CAMELOT_GATE_LEFT_OPEN, 2757, 3483, 0, 0],
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2758, 3482, 0, 1],
        [NAMELESS_DOOR_LEAF_IDS.CAMELOT_GATE_RIGHT_OPEN, 2758, 3483, 0, 2],
      ],
      crossY: 3483,
      walkOver: true,
      operateBeforeMovement: true,
      closeTicks: 2,
      openSoundId: 69,
    }),
    // Lumbridge Swamp shed door (zanarisdoor 2406 at 3202,3169, face 0), rsprox 3174 (rev 232) ticks
    // 55, 65-67 (in) and 460-463 (out): Open puts inviswall 38848 on the doorway and zanarisdoor_open
    // (10363) on the outside tile west with door_open (62), the player steps onto the doorway tile
    // inside, and the closed door is back two ticks later. LostCity.Quest claims this door first on
    // door:toggle when the staff, diary or clue scroll changes what Open does.
    Object.freeze({
      closed: [[O.DOOR_72, 3202, 3169, 0, 0]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 3202, 3169, 0, 0],
        [core.CacheDefinitions.getLocId("zanarisdoor_open"), 3201, 3169, 0, 1],
      ],
      crossX: 3202,
      walkOver: true,
      operateBeforeMovement: true,
      closeTicks: 2,
      openSoundId: 62,
    }),
    // Taverley Dungeon's two cells (2631) and dusty gate (2623), rsprox.com 5fbe0e5802594c26bc370ccee2875537 (rev 243)
    // t655-657 (into Velrak's cell), t694-696 (out) and t776-778 (the gate, going west): inviswall on the doorway and
    // the open leaf a tile further, sound 71, the player steps through on that tick and the door is back two ticks
    // later. The northern cell was not recorded. areas/TaverleyDungeon.plugin.js asks for the keys (door:toggle).
    ...[
      [O.DOOR_99, 2931, 9690, 3, 2931, 9689, 0, { crossY: 9690 }],
      [O.DOOR_99, 2931, 9694, 1, 2931, 9695, 2, { crossY: 9695 }],
      [O.GATE_57, 2924, 9803, 0, 2923, 9803, 1, { crossX: 2924 }],
    ].map(([closed, x, y, face, leafX, leafY, leafFace, cross]) => Object.freeze({
      closed: [[closed, x, y, 0, face]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, x, y, 0, face],
        [O.GATE, leafX, leafY, 0, leafFace], // ctratgatea, which keeps its own Open
      ],
      ...cross,
      walkOver: true,
      strictCrossing: true, // a click on the open leaf comes from tiles beside the doorway too
      operateBeforeMovement: true,
      closeTicks: 2,
      openSoundId: 71,
    })),
    // Sophanem's north gate (sophanem_gate_left/right 44036/44038), crossed inward in the user's rsprox capture
    // (local 1002026 ticks 2150-2154; rev 242) and rsprox.net 331 (rev 230, ticks 1367-1372, 1680, 1744): Open puts
    // inviswall 38848 on both gate tiles and the nameless sophanem_gate_left/right_inactive leaves on the tiles
    // north, sound 69 (grate_open), the player steps across in the same tick and the gate is back two ticks later.
    // It never stays open.
    Object.freeze({
      closed: [[O.GATE_232, 3283, 2809, 0, 1], [O.GATE_233, 3284, 2809, 0, 1]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 3283, 2809, 0, 1],
        [core.CacheDefinitions.getLocId("sophanem_gate_left_inactive"), 3283, 2810, 0, 0],
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 3284, 2809, 0, 1],
        [core.CacheDefinitions.getLocId("sophanem_gate_right_inactive"), 3284, 2810, 0, 2],
      ],
      crossY: 2810,
      walkOver: true,
      operateBeforeMovement: true,
      closeTicks: 2,
      openSoundId: 69,
    }),
    // Sophanem's small east gate (sophanem_gate_small 44040 at 3322,2761, face 2), rsprox.net 331 (rev 230, ticks
    // 13597-13603, 14086-14089, 16874), 2660 and 2666 (rev 229): Open puts inviswall on the gate and
    // sophanem_gate_small_inactive (44041) on the tile east, rotation 3, sound 69 (grate_open); the player steps
    // across on the tick after reaching the gate and it is back two ticks later.
    Object.freeze({
      closed: [[O.GATE_234, 3322, 2761, 0, 2]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 3322, 2761, 0, 2],
        [core.CacheDefinitions.getLocId("sophanem_gate_small_inactive"), 3323, 2761, 0, 3],
      ],
      crossX: 3323,
      walkOver: true,
      operateBeforeMovement: true,
      closeTicks: 2,
      openSoundId: 69,
    }),
    // Barbarian Outpost gate (barbariangatel/r 2115/2116), crossed both ways in Bandit-HaxUnit's rsprox capture
    // AlfredGrimhandsBarcrawl (rev 243, local; ticks 1483-1486 in, 1611-1613 out): on the tick after the player
    // reaches it, Open puts inviswall 38848 on both gate tiles and inacmetalgateopenl/r (1573/1574) on the tiles
    // east, sound 71 (iron_door_open), the player steps across, and the gate is back two ticks later. It never stays
    // open. Alfred Grimhand's Barcrawl keeps outsiders out until the card is handed in (door:toggle).
    Object.freeze({
      closed: [
        [core.CacheDefinitions.getLocId("barbariangatel"), 2545, 3570, 0, 2],
        [core.CacheDefinitions.getLocId("barbariangater"), 2545, 3569, 0, 2],
      ],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2545, 3570, 0, 2],
        [NAMELESS_DOOR_LEAF_IDS.MORT_MYRE_GATE_RIGHT_OPEN, 2546, 3570, 0, 1],
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2545, 3569, 0, 2],
        [NAMELESS_DOOR_LEAF_IDS.MORT_MYRE_GATE_LEFT_OPEN, 2546, 3569, 0, 3],
      ],
      crossX: 2546,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 71,
    }),
    // Desert Mining Camp gate (miningcampgateclosedr/l), rsprox recording 3792 ticks 14951-14953: on the tick after the
    // player reaches it, Open puts inviswall on both gate tiles and inacmetalgateopenr/l (1574/1573) on the tiles east,
    // sound 71, the player steps across, and the gate is back two ticks later. The Tourist Trap asks for the key
    // (door:toggle).
    Object.freeze({
      closed: [
        [core.CacheDefinitions.getLocId("miningcampgateclosedr"), 3273, 3028, 0, 2],
        [core.CacheDefinitions.getLocId("miningcampgateclosedl"), 3273, 3029, 0, 2],
      ],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 3273, 3028, 0, 2],
        [core.CacheDefinitions.getLocId("inacmetalgateopenr"), 3274, 3028, 0, 3],
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 3273, 3029, 0, 2],
        [core.CacheDefinitions.getLocId("inacmetalgateopenl"), 3274, 3029, 0, 1],
      ],
      crossX: 3274,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 71,
    }),
    // The camp's prison mine gate and Captain Siad's cell door. Neither is recorded: they swing as the camp's gate and
    // Shantay's cell door (the same model) do, onto the cache's actionless prison door leaves.
    Object.freeze({
      closed: [
        [core.CacheDefinitions.getLocId("undergroundcellgater"), 3292, 9434, 0, 2],
        [core.CacheDefinitions.getLocId("undergroundcellgatel"), 3292, 9435, 0, 2],
      ],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 3292, 9434, 0, 2],
        [core.CacheDefinitions.getLocId("inactiveprisondoor_l"), 3293, 9434, 0, 3],
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 3292, 9435, 0, 2],
        [core.CacheDefinitions.getLocId("inactiveprisondoor"), 3293, 9435, 0, 1],
      ],
      crossX: 3293,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 71,
    }),
    Object.freeze({
      closed: [[core.CacheDefinitions.getLocId("capt_siad_cell_door"), 3287, 3034, 0, 2]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 3287, 3034, 0, 2],
        [core.CacheDefinitions.getLocId("inactiveprisondoor"), 3288, 3034, 0, 3],
      ],
      crossX: 3288,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 71,
    }),
    // Mining Guild doors (mguild_door, mguild_door_inner1/2), rsprox_transcripts/233/03241.txt tick 12674 and
    // 233/03239.txt ticks 581 and 2234: Open puts inviswall 38848 on the doorway and inactivepoordoor (1539) on the
    // tile north, sound 81, the player steps across and the door is back two ticks later. A distant observer gets
    // the same swap (233/03241.txt ticks 13489, 13847). The Mining level and members checks are MiningGuild's
    // (door:toggle).
    ...[[O.DOOR_562, 3046, 9756], [O.DOOR_563, 3019, 9732], [O.DOOR_564, 3043, 9729]].map(([id, x, y]) => Object.freeze({
      closed: [[id, x, y, 0, 1]],
      opened: [[NAMELESS_DOOR_LEAF_IDS.INVISWALL, x, y, 0, 1], [NAMELESS_DOOR_LEAF_IDS.MELZAR_DOOR_OPEN, x, y + 1, 0, 2]],
      crossY: y + 1,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 81,
    })),
    // Tree Gnome Village's Khazard stronghold front door (khazard_stronghold_door 2184), crossed from inside in the
    // user's rsprox captures (local 1001802 ticks 1587-1592; revision 242): Open puts inviswall 38848 on the doorway
    // and inactivepoordoor (1539) on the tile north, sound 46 (bigdoor_open), the player steps out onto the doorway
    // tile and the door is back two ticks later. From outside it stays locked: TreeGnomeVillage's door:toggle.
    Object.freeze({
      closed: [[O.DOOR_67, 2502, 3250, 0, 1]],
      opened: [[NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2502, 3250, 0, 1], [NAMELESS_DOOR_LEAF_IDS.MELZAR_DOOR_OPEN, 2502, 3251, 0, 2]],
      crossY: 3251,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 46,
    }),
    // Fight Arena's two plain doors (fightarena_door1 81), the user's rsprox captures local 1001680 ticks
    // 7032-7036 and 7335-7337, local 1002138 ticks 11377-11380 and 11676-11678 (revisions 241, 242): Open puts
    // inviswall 38848 on the doorway and inactivepoordoor (1539) on the tile beside it, sound 62, the player
    // steps onto the doorway tile the same tick and the door is back two ticks later (docs/fight-arena-doors.md).
    // Both recordings cross from the leaf's side only; the other way is ours, the same swap.
    Object.freeze({
      closed: [[O.DOOR_8, 2617, 3171, 0, 1]],
      opened: [[NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2617, 3171, 0, 1], [NAMELESS_DOOR_LEAF_IDS.MELZAR_DOOR_OPEN, 2617, 3172, 0, 2]],
      crossY: 3172,
      walkOver: true,
      operateBeforeMovement: true,
      closeTicks: 2,
      openSoundId: 62,
    }),
    Object.freeze({
      closed: [[O.DOOR_8, 2585, 3141, 0, 0]],
      opened: [[NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2585, 3141, 0, 0], [NAMELESS_DOOR_LEAF_IDS.MELZAR_DOOR_OPEN, 2584, 3141, 0, 1]],
      crossX: 2585,
      walkOver: true,
      operateBeforeMovement: true,
      closeTicks: 2,
      openSoundId: 62,
    }),
    // Wydin's stock-room door in Port Sarim (wydindoor 2069), the user's rev 242 capture PiratesTreasure ticks
    // 935-939 (in) and 973-975 (out): Open puts inviswall 38848 on the doorway and wydindooropen (2070) on the
    // tile west, sound 62, the player steps across and the door is back two ticks later. From the shop only
    // Wydin's employee in the white apron goes in: PiratesTreasure's door:toggle.
    Object.freeze({
      closed: [[O.DOOR_56, 3012, 3204, 0, 0]],
      opened: [[NAMELESS_DOOR_LEAF_IDS.INVISWALL, 3012, 3204, 0, 0], [NAMELESS_DOOR_LEAF_IDS.WYDIN_DOOR_OPEN, 3011, 3204, 0, 1]],
      crossX: 3012,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 62,
    }),
    // The house north of Varrock's Zamorakian chapel (vmq1_bandit_door 50048, east edge), rsprox_transcripts
    // 232/03218.txt ticks 1664-1668 (in) and 1765-1767 (out), 226/01629.txt ticks 69-73 and 74-76: Open plays sound 62,
    // puts inviswall 38848 on the doorway and vmq1_bandit_door_open (50049) on the tile inside, the player steps across
    // and the door is back two ticks later. Going in, the player waits on the doorstep for two ticks after the sound.
    // Children of the Sun's eavesdrop runs before this (door:toggle).
    Object.freeze({
      closed: [[O.DOOR_695, 3259, 3400, 0, 2]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 3259, 3400, 0, 2],
        [core.CacheDefinitions.getLocId("vmq1_bandit_door_open"), 3260, 3400, 0, 3],
      ],
      crossX: 3260,
      walkOver: true,
      crossDelay: (from) => (from.getX() < 3260 ? 2 : 0),
      closeTicks: 2,
      openSoundId: 62,
    }),
    // Temple of Ikov's trap-lever door (ikov_trapleverdoor 92), rsprox_transcripts/242/912156.txt ticks 1764-1768,
    // 1885-1893 and 2014-2019: Open puts inviswall 38848 on the doorway and inactiveposhdoor (1542) on the tile
    // north, sound 62, the player steps across (either way) and the door is back two ticks later. TempleOfIkov
    // keeps it shut until the trapped lever is pulled safely (door:toggle).
    Object.freeze({
      closed: [[O.DOOR_10, 2648, 9857, 0, 1]],
      opened: [[NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2648, 9857, 0, 1], [NAMELESS_DOOR_LEAF_IDS.HAROLD_DOOR_OPEN, 2648, 9858, 0, 2]],
      crossY: 9858,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 62,
    }),
    // Waterfall guide xWBSnGkQTi4 3:53.2-3:54.4: Golrie's panel opens, the player walks
    // through, then it closes (~1.2s). Its open leaf is the nameless prison door (rsprox.com 885e3d5b t3311-3313).
    Object.freeze({
      closed: [[O.DOOR_46, 2515, 9575, 0, 1]],
      opened: [[NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2515, 9575, 0, 1], [NAMELESS_DOOR_LEAF_IDS.PRISON_DOOR_OPEN, 2515, 9576, 0, 2]],
      crossY: 9576,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 62,
    }),
    // Guidor's gate, south-east Varrock (rsprox 1663, 3218, 3220): on Open the leaves swing to the
    // south edges of the two tiles west, the player steps through, and the gate shuts two ticks
    // later. Live also puts a solid inviswall where the closed leaves stood; it is left out, as
    // the step here moves after it would be placed and the gate has nothing to guard.
    Object.freeze({
      closed: [[O.GATE_42, 3264, 3405, 0, 0], [O.GATE_43, 3264, 3406, 0, 0]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.GUIDOR_GATE_LEFT_OPEN, 3263, 3405, 0, 3],
        [NAMELESS_DOOR_LEAF_IDS.GUIDOR_GATE_RIGHT_OPEN, 3262, 3405, 0, 3],
      ],
      crossX: 3264,
      closeTicks: 2,
    }),
    // West Ardougne's wall gate, four leaves over four tiles (x 2557-2558, y 3299-3300). The map's
    // terrain sets the blocked-tile flag on all four tiles, open or closed, so a swapped loc can never
    // make them walkable: the leaves swing open and the player is carried across the three tiles
    // from x 2556 to 2559 (or back), then the leaves close. NOT CAPTURED (nothing in the RSProx
    // archive shows this gate): the crossing, its timing and the open faces are inferred. The closed
    // leaves are the map's shape-10 centrepieces; the open forms are the cache's 8740/8741 walls,
    // each folded to the edge of its own row (south row face 3, north row face 1).
    Object.freeze({
      closed: [
        [O.ARDOUGNE_WALL_DOOR_2, 2557, 3299, 0, 2, 10],
        [O.ARDOUGNE_WALL_DOOR, 2558, 3299, 0, 0, 10],
        [O.ARDOUGNE_WALL_DOOR, 2557, 3300, 0, 2, 10],
        [O.ARDOUGNE_WALL_DOOR_2, 2558, 3300, 0, 0, 10],
      ],
      opened: [
        [O.ARDOUGNE_WALL_DOOR_4, 2557, 3299, 0, 3, 0],
        [O.ARDOUGNE_WALL_DOOR_3, 2558, 3299, 0, 3, 0],
        [O.ARDOUGNE_WALL_DOOR_3, 2557, 3300, 0, 1, 0],
        [O.ARDOUGNE_WALL_DOOR_4, 2558, 3300, 0, 1, 0],
      ],
      crossBetween: [2556, 2559],
      crossRows: [3299, 3300],
      closeTicks: 5,
    }),
    // Mort Myre: capture 1638 ticks 1005/1014/1016. Open puts inviswall 38848 on both gate tiles
    // (226/01638.txt:21703, :21806) and the open leaves on the tiles south; the opener walks over the
    // blocker, which stops anyone following. Both Open-only leaves close behind the player.
    Object.freeze({
      closed: [[O.GATE_73, 3443, 3458, 0, 3], [O.GATE_72, 3444, 3458, 0, 3]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 3443, 3458, 0, 3],
        [NAMELESS_DOOR_LEAF_IDS.MORT_MYRE_GATE_LEFT_OPEN, 3443, 3457, 0, 0],
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 3444, 3458, 0, 3],
        [NAMELESS_DOOR_LEAF_IDS.MORT_MYRE_GATE_RIGHT_OPEN, 3444, 3457, 0, 2],
      ],
      crossY: 3458,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 71,
    }),
    // Troll arena (Troll Stronghold), the entrance in the west wall and the exit in the north wall: only the
    // clicked leaf opens, inviswall 38848 keeps its doorway shut to everyone else and the opener walks over it.
    // rsprox.com ddea51bff7a64971af5b0ad9cd810bb4 t506, t647, eccb0e8991794333b2b680e655c7bfc1 t467, t640,
    // 13e499ba511e42998cd4ae7c54da083c t7426, t7519, 6246aaf50a0b49e09046af97d38ae021 t22021, t22185.
    // Differs still, at all eight: live's opener steps on the tick the leaf opens, ours a tick later (the gates' shared order).
    // Inferred: the exit's east leaf (2917), which nobody uses there, mirrors its west one as the entrance's leaves do.
    ...[
      [O.ARENA_ENTRANCE, 2897, 3618, 0, NAMELESS_DOOR_LEAF_IDS.ARENA_ENTRANCE_OPEN, 2896, 3618, 3, { crossX: 2897 }],
      [O.ARENA_ENTRANCE_2, 2897, 3619, 0, NAMELESS_DOOR_LEAF_IDS.ARENA_ENTRANCE_OPEN, 2896, 3619, 1, { crossX: 2897 }],
      [O.ARENA_EXIT, 2916, 3629, 3, NAMELESS_DOOR_LEAF_IDS.ARENA_EXIT_OPEN, 2916, 3628, 0, { crossY: 3629 }],
      [O.ARENA_EXIT_2, 2917, 3629, 3, NAMELESS_DOOR_LEAF_IDS.ARENA_EXIT_OPEN, 2917, 3628, 2, { crossY: 3629 }],
    ].map(([closed, x, y, face, leaf, leafX, leafY, leafFace, cross]) => Object.freeze({
      closed: [[closed, x, y, 0, face]],
      opened: [[leaf, leafX, leafY, 0, leafFace], [NAMELESS_DOOR_LEAF_IDS.INVISWALL, x, y, 0, face]],
      ...cross,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 71,
    })),
    // Troll Stronghold prison door (capture 740 ticks 1470-1473): an "Unlock" loc the quest opens
    // through door:open. The leaf swings to the tile west and shuts two ticks later. Live puts inviswall
    // 38848 on the doorway for those ticks, so the opening stays shut to ordinary walking and following:
    // the key-holding opener walks over it (walkOver) and anyone else is stopped by the real clipping. An
    // ordinary step, not a forced one: rsprox.com ddea51bff7a64971af5b0ad9cd810bb4 t972, eccb0e8991794333b2b680e655c7bfc1
    // t1077, 13e499ba511e42998cd4ae7c54da083c t8011, 6246aaf50a0b49e09046af97d38ae021 t22744.
    // There the step comes on the tick the leaf opens; ours comes one tick later (the shared walkOver step).
    Object.freeze({
      closed: [[O.PRISON_DOOR_9, 2848, 10107, 1, 0]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.PRISON_DOOR_9_OPEN, 2847, 10107, 1, 1],
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2848, 10107, 1, 0],
      ],
      crossX: 2848,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 62,
    }),
    // Eadgar's Ruse storeroom door (3810 at 2869,10085): a walk-through like the prison door above.
    // Recordings 105679 tick 6351 and 739 ticks 3751/4921: the open leaf 3811 on the tile south,
    // inviswall on the doorway and sound 62 while the player steps across; shut two ticks later.
    // EadgarsRuse.Quest.js checks the key first (door:toggle).
    Object.freeze({
      closed: [[O.STOREROOM_DOOR, 2869, 10085, 0, 3]],
      opened: [
        [O.STOREROOM_DOOR + 1, 2869, 10084, 0, 0],
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2869, 10085, 0, 3],
      ],
      crossY: 10085,
      carry: true,
      closeTicks: 2,
      openSoundId: 62,
    }),
    // Horror from the Deep's lighthouse doorway (4577), the real one and its copy the quest uses
    // (capture HorrorFromTheDeep, rev 243, ticks 603-615): the player is put on the near side, then
    // horror_lighthouse_inactive (4578) stands on the doorway while they step across, with sound 62, and
    // the doorway is back two ticks later. HorrorFromTheDeep.Quest moves the player and opens it through door:open.
    ...[[2509, 3636], [2445, 4596]].map(([x, y]) => Object.freeze({
      closed: [[O.DOORWAY_6, x, y, 0, 3]],
      opened: [[core.CacheDefinitions.getLocId("horror_lighthouse_inactive"), x, y, 0, 3]],
      crossY: y,
      carry: true,
      guardCarry: true,
      closeTicks: 2,
      openSoundId: 62,
    })),
    // The strange wall's two far doors under the lighthouse, in the real basement (y 10003) and the
    // cave copy the quest uses (y 4627). Capture HorrorFromTheDeep ticks 830-833 and 856-860: the
    // inactive door stands on the tile south, inviswall on the doorway, strangedoor_open (1626), and
    // both go back two ticks later with strangedoor_close (1625). HorrorFromTheDeep.Quest checks the
    // wall and the side first, then opens them through door:open.
    ...[4627, 10003].flatMap((y) => [
      [O.STRANGE_WALL_3, 2516, "horror_far_right_door_inactive"],
      [O.STRANGE_WALL_4, 2513, "horror_far_left_door_inactive"],
    ].map(([id, x, inactive]) => Object.freeze({
      closed: [[id, x, y, 0, 3]],
      opened: [
        [core.CacheDefinitions.getLocId(inactive), x, y - 1, 0, 0],
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, x, y, 0, 3],
      ],
      crossY: y,
      carry: true,
      guardCarry: true,
      closeTicks: 2,
      openSoundId: 1626,
      closeSoundId: 1625,
    }))),
    // Sheep Herder's pen gate (plaguesheep_gatel/r): 12 openings in six local recordings, e.g. 1001592
    // tick 22511 and 1001677 tick 6574. The opener steps across, inviswall 38848 goes on both gate
    // tiles and the open leaves on 2595-2596,3362, and the gate is back two ticks later, so nobody
    // follows in unsuited. SheepHerder.Quest's suit check runs first (door:toggle).
    Object.freeze({
      closed: [[O.GATE_14, 2594, 3362, 0, 2], [O.GATE_15, 2594, 3361, 0, 2]],
      opened: [
        [core.CacheDefinitions.getLocId("plaguesheep_gatel_open"), 2595, 3362, 0, 1],
        [core.CacheDefinitions.getLocId("plaguesheep_gater_open"), 2596, 3362, 0, 1],
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2594, 3362, 0, 2],
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2594, 3361, 0, 2],
      ],
      crossX: 2595,
      carry: true,
      closeTicks: 2,
    }),
    // Forthos Dungeon's east Temple Door (hosdun_east_door at 1825,9973, face 0; rsprox capture 3926
    // ticks 613-616): inviswall on the doorway and hosdun_grubby_door_open on the tile west, sound
    // 62, the opener's plain walk step east (no exactmove in player_info, tick 614) over the
    // clipped doorway, and the door back two ticks later. Only through door:open:
    // areas/ForthosDungeon.plugin.js owns who may pass, and which way. The west door (1802,9957, face 1)
    // opens the same way, unrecorded.
    Object.freeze({
      closed: [[core.CacheDefinitions.getLocId("hosdun_west_door"), 1802, 9957, 0, 1]],
      opened: [
        [core.CacheDefinitions.getLocId("hosdun_grubby_door_open"), 1802, 9958, 0, 2],
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 1802, 9957, 0, 1],
      ],
      crossY: 9958,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 62,
    }),
    Object.freeze({
      closed: [[core.CacheDefinitions.getLocId("hosdun_east_door"), 1825, 9973, 0, 0]],
      opened: [
        [core.CacheDefinitions.getLocId("hosdun_grubby_door_open"), 1824, 9973, 0, 1],
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 1825, 9973, 0, 0],
      ],
      crossX: 1825,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 62,
    }),
    // Keep Le Faye's large front doors (lefayeunopenabledoorl/r), Merlin's Crystal capture MerlinsCrystal.bin
    // (rev 242) tick 1254: from inside, inviswall in both doorways and the inactive leaves (73/74) on the tiles
    // inside, door_open (62); the player walks out and they are back two ticks later. From outside they stay
    // locked (MerlinsCrystal.Quest's door:toggle, tick 1264).
    Object.freeze({
      closed: [[O.LARGE_DOOR, 2763, 3402, 0, 2], [O.LARGE_DOOR_2, 2763, 3401, 0, 2]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2763, 3402, 0, 2],
        [O.LARGE_DOOR_3, 2764, 3402, 0, 1], // inaclefayeunopenabledoorl
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2763, 3401, 0, 2],
        [O.LARGE_DOOR_4, 2764, 3401, 0, 3], // inaclefayeunopenabledoorr
      ],
      crossX: 2764,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 62,
    }),
    // Grum's Gold Exchange, Port Sarim (capture 465 ticks 9416-9421 in, 9476-9479 out): DOOR_5 has
    // no Close partner. Open puts the open leaf on the north edge of the tile inside, the player
    // steps through and the door shuts two ticks later. Live also puts loc 38848 on the door's
    // own edge; it is left out as for Guidor's gate, because it blocks the step.
    Object.freeze({
      closed: [[O.DOOR_5, 3016, 3246, 0, 0]],
      opened: [[NAMELESS_DOOR_LEAF_IDS.GRUM_DOOR_OPEN, 3015, 3246, 0, 1]],
      crossX: 3016,
      closeTicks: 2,
      openSoundId: 62, // the door sound, as captured
    }),
    // Priest in Peril mausoleum gates (RSProx recordings 2026-10-17 tick 1117, 2026-11-02 ticks
    // 11016, 11664-11666 and 11708-11710): Open swaps the gate for INVISWALL on its own tile and
    // the one inactive leaf on the tile beyond, the player steps through, and the gate is back two
    // ticks later. The opener crosses with an ordinary walk (no exactmove in either recording), so
    // they walk over the blocker (walkOver) instead of being carried; anyone else is stopped by it,
    // which keeps the first gate's golden-key lock. The quest's key rule runs before this
    // (door:toggle).
    Object.freeze({
      closed: [[O.GATE_70, 3405, 9895, 0, 3]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 3405, 9895, 0, 3],
        [NAMELESS_DOOR_LEAF_IDS.PIP_MAUSOLEUM_GATE_OPEN, 3405, 9894, 0, 0],
      ],
      crossY: 9895,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 69,
    }),
    Object.freeze({
      closed: [[O.GATE_71, 3431, 9897, 0, 2]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 3431, 9897, 0, 2],
        [NAMELESS_DOOR_LEAF_IDS.PIP_MAUSOLEUM_GATE_OPEN, 3432, 9897, 0, 3],
      ],
      crossX: 3432,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 69,
    }),
    // Paterdomus' large doors (Priest in Peril capture 2026-11-02, in at ticks 10840-10847, out at
    // 10980-10982; issue 4130): Open puts INVISWALL on both doorway tiles and the open leaves on the
    // tiles east, sound 62, the player steps across in the same tick and the doors are back two
    // ticks later. The quest decides who may open them (door:toggle).
    Object.freeze({
      closed: [[O.LARGE_DOOR_22, 3408, 3488, 0, 2], [O.LARGE_DOOR_21, 3408, 3489, 0, 2]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 3408, 3488, 0, 2],
        [NAMELESS_DOOR_LEAF_IDS.PIP_TEMPLE_DOOR_RIGHT_OPEN, 3409, 3488, 0, 3],
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 3408, 3489, 0, 2],
        [NAMELESS_DOOR_LEAF_IDS.PIP_TEMPLE_DOOR_LEFT_OPEN, 3409, 3489, 0, 1],
      ],
      crossX: 3409,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 62,
    }),
    // Drezel's cell gate once unlocked (capture 2026-10-17 ticks 1311-1314 in, 1315-1317 out; rsprox 365): INVISWALL on
    // the gate's tile and inactive_pipprisondoor on the tile east, sound 71, the player walks across
    // and the gate is back two ticks later. The quest opens it through door:open.
    Object.freeze({
      closed: [[O.CELL_GATE_7, 3415, 3489, 2, 2]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 3415, 3489, 2, 2],
        [NAMELESS_DOOR_LEAF_IDS.PIP_CELL_GATE_OPEN, 3416, 3489, 2, 3],
      ],
      crossX: 3416,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 71,
    }),
    // Necrovarus's tomb door in the Temple of Phasmatys once unlocked (Ghosts Ahoy capture
    // 20261112T092603-5ab63b4 ticks 1691-1693 in, 1711-1713 out): INVISWALL on the door's tile and
    // the open door on the tile west, sound 56, the player walks across and the door is back two
    // ticks later. The quest keeps it locked until the bone key is used on it (door:toggle).
    Object.freeze({
      closed: [[O.DOOR_144, 3656, 3514, 1, 0]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 3656, 3514, 1, 0],
        [O.DOOR_145, 3655, 3514, 1, 1],
      ],
      crossX: 3656,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 56,
    }),
    // Dragon Slayer's secret wall into Crandor's dungeon (capture 2951 ticks 85-89): the quest opens it
    // through door:open once the shortcut is unlocked. The player walks 2836,9598 -> 9599 -> 9600 while
    // dragonsecretdoor (2606, 2836,9600 rot 3) becomes dragonsecretdoor_open (25039, 2836,9599 rot 0)
    // with sound 2410, and it shuts two ticks later. Sounds 400 and 2768 (delay 20) arrive in that same
    // tick as a fight hit on the player, so they are unattributed and not played here. Live puts the
    // actionless blocker 38848 on the doorway for those two ticks, so the opening is kept shut to
    // ordinary walking and following: the quest-gated opener is carried over it by a forced movement
    // (carry) and anyone else is stopped by the real clipping. Captured going north only; the way back
    // south is the same wall in reverse. The wall is reachable only from the tiles beside it, so every
    // crossing is one step.
    // The Champions' Guild door, Varrock (revision 242 capture 20261106T101002, ticks 969-973 in,
    // 1029-1031 and 1106-1108 out): Open swaps the door for INVISWALL on its own tile and
    // championdoor_open (23637) on the tile inside, with sound 46; the player walks across and the door
    // is back two ticks later. ChampionsGuild.plugin's Quest point check runs before this (door:toggle).
    Object.freeze({
      closed: [[O.DOOR_45, 3191, 3363, 0, 3]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 3191, 3363, 0, 3],
        [O.DOOR_465, 3191, 3362, 0, 0], // championdoor_open
      ],
      crossY: 3363,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 46,
    }),
    // Warriors' Guild's front door (warguild_door_front 24318, west edge). Live, both ways in and out
    // (243/921456 ticks 7342-7344 in, 8619-8621 out; 242/911785 ticks 24473-24475, 242/912107 ticks
    // 35101-35103): INVISWALL on the doorway and the actionless warguild_door_inactive_front (24320,
    // not the Close-able 24319) on the tile inside, with new_door_open (79), and the door is back two
    // ticks later. Entrance.WarriorsGuild's requirement check runs before this (door:toggle).
    Object.freeze({
      closed: [[O.DOOR_485, 2877, 3546, 0, 0]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2877, 3546, 0, 0],
        [NAMELESS_DOOR_LEAF_IDS.WARRIORS_GUILD_DOOR_OPEN, 2876, 3546, 0, 1],
      ],
      crossX: 2877,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 79,
    }),
    // Warriors' Guild top-floor cyclops room double door (24306/24309, west edge of x=2847). Live, both
    // ways in and out (rev 242 6b0bfc11 t2483-2485, 5796-5798, 7078-7080, 7098-7100; 23aa1883 t2747,
    // 3809-3811; d2db050d t12055-12057; rev 243 6f2d0236 t814-816, 1644, 5041-5043): INVISWALL on both
    // doorway tiles, actionless open leaves 24308 (rot 3) and 24311 (rot 1) on x=2846, private synth 44
    // (big_wooden_door_open), and the closed leaves return two ticks later. Cyclopes.WarriorsGuild gates
    // entry and opens it through door:open.
    Object.freeze({
      closed: [
        [O.DOOR_477, 2847, 3540, 2, 0],
        [O.DOOR_479, 2847, 3541, 2, 0],
      ],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2847, 3540, 2, 0],
        [NAMELESS_DOOR_LEAF_IDS.WARRIORS_GUILD_CYCLOPS_DOOR_SOUTH_OPEN, 2846, 3540, 2, 3],
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2847, 3541, 2, 0],
        [NAMELESS_DOOR_LEAF_IDS.WARRIORS_GUILD_CYCLOPS_DOOR_NORTH_OPEN, 2846, 3541, 2, 1],
      ],
      crossX: 2847,
      walkOver: true,
      strictCrossing: true,
      closeTicks: 2,
      openSoundId: 44,
    }),
    // Warriors' Guild basement cyclops room door (10043, east edge of 2911,9968,0). Live (rev 242
    // 4bdb1923 t808-810, rev 243 fe1eb0e6 t7604-7606): INVISWALL on the doorway (rot 2) and actionless
    // open leaf 10044 on 2912,9968,0 (rot 3), private synth 79 (new_door_open), and the closed leaf
    // returns two ticks later. Cyclopes.WarriorsGuild gates entry and opens it through door:open.
    Object.freeze({
      closed: [[O.DOOR_232, 2911, 9968, 0, 2]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2911, 9968, 0, 2],
        [NAMELESS_DOOR_LEAF_IDS.WARRIORS_GUILD_BASEMENT_DOOR_OPEN, 2912, 9968, 0, 3],
      ],
      crossX: 2912,
      walkOver: true,
      strictCrossing: true,
      closeTicks: 2,
      openSoundId: 79,
    }),
    // The Warriors' Guild shot put room's heavy doors (15660 war_strength_door_m and 15658, east edge of x=2852).
    // Live, 15660 going in (rsprox 226/1698 ticks 3660-3662): INVISWALL on the doorway and the actionless leaf 15661 on
    // the tile inside (rot 3), shut two ticks later. No recording shows 15658: its leaf 15659 turns the other way, as
    // the cyclops room's pair does. ShotPut.WarriorsGuild has the push, its sounds and the Strength check, and opens
    // them through door:open.
    ...[[O.HEAVY_DOOR_3, O.HEAVY_DOOR_4, 3551, 3], [O.HEAVY_DOOR, O.HEAVY_DOOR_2, 3552, 1]].map(([door, leaf, y, face]) => Object.freeze({
      closed: [[door, 2852, y, 1, 2]],
      opened: [[NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2852, y, 1, 2], [leaf, 2853, y, 1, face]],
      crossX: 2853,
      walkOver: true,
      strictCrossing: true,
      closeTicks: 2,
      silent: true,
    })),
    // Tower of Life's entrance (21814 tol_tower_wall_door, a south-edge wall, face 3, at 2649,3225; the
    // tower is south). The Wiki: the builder's outfit is needed to enter the tower at any time during the
    // quest, so the door lets only the checked player through and shuts behind them, as the guild doors
    // do; left open like an ordinary door, anyone could follow. No capture of this door: the layout
    // mirrors the Champions' Guild door's (same edge, inside to the south), with the cache's open leaf
    // 21815 (tol_tower_wall_door_open) on the tile inside and the door sound.
    // TowerOfLife.Quest's stage and outfit checks run before this (door:toggle).
    Object.freeze({
      closed: [[O.TOWER_DOOR, 2649, 3225, 0, 3]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2649, 3225, 0, 3],
        [O.TOWER_DOOR + 1, 2649, 3224, 0, 0], // tol_tower_wall_door_open
      ],
      crossY: 3225,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 62,
    }),
    // The Varrock Museum's south doors into the cleaning area (north-edge walls at 3265,3441 and
    // 3264,3441). rsprox local 1003041 ticks 670-672, 1003208 2777-2779, 1002900 18708-18713 and
    // 18731-18733: only the clicked leaf opens. Its doorway gets inviswall and the tile north the
    // other leaf's open loc, with door_open (62); shut two ticks later.
    // MuseumEntrance.plugin.js decides who may enter (door:toggle).
    Object.freeze({
      closed: [[O.DOOR_494, 3265, 3441, 0, 1]],
      opened: [[NAMELESS_DOOR_LEAF_IDS.INVISWALL, 3265, 3441, 0, 1], [O.DOOR_497, 3265, 3442, 0, 2]],
      crossY: 3442,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 62,
    }),
    Object.freeze({
      closed: [[O.DOOR_496, 3264, 3441, 0, 1]],
      opened: [[NAMELESS_DOOR_LEAF_IDS.INVISWALL, 3264, 3441, 0, 1], [O.DOOR_495, 3264, 3442, 0, 0]],
      crossY: 3442,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 62,
    }),
    // The Forsaken Tower's entrance (33491 lovaquest_tower_entry_door, a south-edge wall, face 3, at
    // 1382,3817; the tower is north). rsprox local 1002193 (oploc1 at tick 759, ticks 763-765) and
    // 1002135 (ticks 27386-27388): inviswall on the doorway, the actionless same-model 33492 (face 0)
    // on the tile outside, iron_door_open (71), and the closed door back two ticks later — a
    // walk-through that shuts behind the player, not a door left open. The Wiki attaches no
    // requirement to the door itself, so there is no quest gate before this (door:toggle).
    Object.freeze({
      closed: [[O.DOOR_571, 1382, 3817, 0, 3]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 1382, 3817, 0, 3],
        [NAMELESS_DOOR_LEAF_IDS.FORSAKEN_TOWER_DOOR_OPEN, 1382, 3816, 0, 0],
      ],
      crossY: 3817,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 71,
    }),
    // Creature of Fenkenstrain's three locked doors (the user's revision 243 capture): each puts
    // inviswall on its doorway and its actionless open leaf on the tile across, the player steps
    // through on the same tick and the door is back two ticks later. The quest's key and unlocked
    // checks run first (door:toggle, and the mausoleum's Open, which is an "Entrance").
    // The mausoleum's door in the Experiment cave (5170, east edge, face 2, at 3510,9957; the
    // mausoleum is west): ticks 1081-1083 (in) and 1254-1256 (out), iron_door_open (71).
    Object.freeze({
      closed: [[O.ENTRANCE_7, 3510, 9957, 0, 2]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 3510, 9957, 0, 2],
        [NAMELESS_DOOR_LEAF_IDS.FENK_MAUSOLEUM_DOOR_OPEN, 3511, 9957, 0, 3],
      ],
      crossX: 3511,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 71,
    }),
    // The gardener's shed (5174, west edge, face 0, at 3548,3565; the shed is west): ticks 1515-1517
    // (in) and 1525-1527 (out), door_open (62).
    Object.freeze({
      closed: [[O.DOOR_139, 3548, 3565, 0, 0]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 3548, 3565, 0, 0],
        [NAMELESS_DOOR_LEAF_IDS.FENK_SHED_DOOR_OPEN, 3547, 3565, 0, 1],
      ],
      crossX: 3548,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 62,
    }),
    // The tower's door on the first floor (5172, north edge, face 1, at 3548,3551,1; the tower is
    // north): ticks 1927-1929 (in), 2176-2178 (out), 2311 and 2356, iron_door_open (71).
    Object.freeze({
      closed: [[O.DOOR_138, 3548, 3551, 1, 1]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 3548, 3551, 1, 1],
        [NAMELESS_DOOR_LEAF_IDS.FENK_TOWER_DOOR_OPEN, 3548, 3552, 1, 2],
      ],
      crossY: 3552,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 71,
    }),
    // The castle's first-floor double door to the conductor's ladder (5186 west, 5183 east, south
    // edge, face 3, at 3548-3549,3543,1): inviswall on both doorway tiles and the open leaves a tile
    // south, the west one to face 0 and the east one to face 2, nicedoor_open (81); the player
    // walks through and the door is back two ticks later, either way (ticks 1809-1811 south,
    // 1841-1843 north). The ground floor's doors are ordinary double doors (namedMirrorDoubleDoors).
    Object.freeze({
      closed: [[O.DOOR_141, 3548, 3543, 1, 3], [O.DOOR_140, 3549, 3543, 1, 3]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 3548, 3543, 1, 3],
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 3549, 3543, 1, 3],
        [O.DOOR_143, 3548, 3542, 1, 0],
        [O.DOOR_142, 3549, 3542, 1, 2],
      ],
      crossY: 3543,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 81,
    }),
    // Clock Tower's cellar (the user's revision 242 capture, local recording 1002024). The blue cog
    // cell's wall (secretdoor2 1597, east edge, face 2, at 2575,9631; the cell is west): Push puts
    // inviswall on the wall's tile and inactivesecretdoor2 on the tile east, turned a quarter, with
    // scrape (2410); the player steps on to the wall's tile the same tick and the wall is back two
    // ticks later (ticks 11135-11139). Any player may push it, so ClockTower.Quest asks for it with
    // door:open.
    Object.freeze({
      closed: [[O.WALL_5, 2575, 9631, 0, 2]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2575, 9631, 0, 2],
        [NAMELESS_DOOR_LEAF_IDS.CLOCK_TOWER_SECRET_WALL_OPEN, 2576, 9631, 0, 3],
      ],
      crossX: 2576,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 2410,
    }),
    // The white cog room's gate (ctratgatec 39, west edge, face 0, at 2579,9656; the room is west),
    // once the rats are poisoned: after the message box is continued, inviswall on the gate's tile
    // and inactiveprisondoor on the tile west, iron_door_open (71); the player walks west the same
    // tick and the gate is back two ticks later (ticks 11466-11469). ClockTower.Quest decides and
    // asks with door:open.
    Object.freeze({
      closed: [[O.GATE_3, 2579, 9656, 0, 0]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2579, 9656, 0, 0],
        [NAMELESS_DOOR_LEAF_IDS.CLOCK_TOWER_RAT_GATE_OPEN, 2578, 9656, 0, 1],
      ],
      crossX: 2579,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 71,
    }),
    // Witch's House, Taverley (revision 242 capture 20261108T030409): the front door (ticks 154-156),
    // back door (389-391) and shed door (652-654) each swap for INVISWALL on their own tile and an
    // inactive leaf on the tile across, with sound 62; the player walks one tile and the door is back
    // two ticks later. The basement shock gate (215-217) opens both leaves the same way with sound 71.
    // WitchsHouse.Quest's key, stage and gloves checks run before this (door:toggle).
    Object.freeze({
      closed: [[O.DOOR_102, 2900, 3473, 0, 2]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2900, 3473, 0, 2],
        [NAMELESS_DOOR_LEAF_IDS.WITCH_HOUSE_DOOR_OPEN, 2901, 3473, 0, 3],
      ],
      crossX: 2901,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 62,
    }),
    Object.freeze({
      closed: [[O.DOOR_103, 2901, 3465, 0, 1]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2901, 3465, 0, 1],
        [NAMELESS_DOOR_LEAF_IDS.WITCH_HOUSE_DOOR_OPEN, 2900, 3466, 0, 2],
      ],
      crossY: 3466,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 62,
    }),
    Object.freeze({
      closed: [[O.DOOR_104, 2934, 3463, 0, 0]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2934, 3463, 0, 0],
        [NAMELESS_DOOR_LEAF_IDS.MELZAR_DOOR_OPEN, 2933, 3463, 0, 1],
      ],
      crossX: 2934,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 62,
    }),
    Object.freeze({
      closed: [[O.GATE_67, 2902, 9873, 0, 2], [O.GATE_66, 2902, 9874, 0, 2]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2902, 9873, 0, 2],
        [NAMELESS_DOOR_LEAF_IDS.MORT_MYRE_GATE_LEFT_OPEN, 2903, 9873, 0, 3],
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2902, 9874, 0, 2],
        [NAMELESS_DOOR_LEAF_IDS.MORT_MYRE_GATE_RIGHT_OPEN, 2903, 9874, 0, 1],
      ],
      crossX: 2903,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 71,
    }),
    // The Ranging Guild's entrance (11665 at 2658,3438, a diagonal wall, Open only). Rev 243 capture
    // local 1003245 (six crossings, both ways: ticks 5, 13, 21, 76, 109, 340): the opener's route ends
    // on a tile beside the door (2657,3438 or 2658,3439 outside, 2658,3437 or 2659,3438 inside), the
    // next tick they walk one step onto the corner tile on their side (2657,3439 outside, 2659,3437
    // inside), and the tick after that the door swaps for an inviswall plus inactivepoordoor (1539, no
    // action) at 2658,3439, gate_open (67) plays and they move the two tiles across the diagonal as an
    // ordinary move at walk speed (player info "walk", no exact_move); the door is back three ticks
    // later. Revs 229-232 (2601, 2966, 3142) played the sound on arrival and crossed two ticks after;
    // the newest revision is followed. RangingGuild.plugin's 40 Ranged check runs before this
    // (door:toggle). The inviswall keeps anyone else from following.
    Object.freeze({
      closed: [[O.GUILD_DOOR, 2658, 3438, 0, 0, 9]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2658, 3438, 0, 0, 9],
        [NAMELESS_DOOR_LEAF_IDS.MELZAR_DOOR_OPEN, 2658, 3439, 0, 1, 9], // inactivepoordoor
      ],
      crossDiagonal: { outside: [2657, 3439], inside: [2659, 3437] },
      // The fence is diagonal, so the side comes from x - y, not x alone: 2658,3439 (the doorman's
      // tile) shares the leaf's x but is outside.
      eastwardFrom: (here) => here.getX() - here.getY() <= 2658 - 3438,
      closeTicks: 3,
      openSoundId: 67, // gate_open, with the swap and the crossing (1003245)
    }),
    Object.freeze({
      closed: [[O.WALL_9, 2836, 9600, 0, 3]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.CRANDOR_SECRET_DOOR_OPEN, 2836, 9599, 0, 0],
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2836, 9600, 0, 3],
      ],
      crossY: 9600,
      carry: true,
      closeTicks: 2,
      openSoundId: 2410,
    }),
    // Handelmort Mansion's front door and KURT combination door (Tribal Totem; rsprox local 106061 ticks
    // 16226-16228 and 16463-16465): inviswall 38848 in the doorway, inactiveposhdoor (1542) on the tile
    // beside it and door_open (62); the player walks over and the door is back two ticks later.
    // TribalTotem.Quest locks the front door from outside and the other until its code is entered
    // (door:toggle).
    Object.freeze({
      closed: [[O.DOOR_101, 2635, 3321, 0, 1]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2635, 3321, 0, 1],
        [NAMELESS_DOOR_LEAF_IDS.HANDELMORT_DOOR_OPEN, 2635, 3322, 0, 2],
      ],
      crossY: 3322,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 62,
    }),
    Object.freeze({
      closed: [[O.DOOR_100, 2634, 3323, 0, 0]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2634, 3323, 0, 0],
        [NAMELESS_DOOR_LEAF_IDS.HANDELMORT_DOOR_OPEN, 2633, 3323, 0, 1],
      ],
      crossX: 2634,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 62,
    }),
    // The Tower of Magic's double door (The Ascent of Arceuus; rsprox local 1002701, 1002734, 1002943, rev 242-243):
    // inviswall on both leaves' tiles, each open leaf (33571/33573) one tile west, private synth nicedoor_open (81),
    // the player walks west across and both leaves are back two ticks later. AscentOfArceuus.Quest decides who may go
    // in (door:toggle) and plays the same opening in its instanced copy of the tower (door:open).
    Object.freeze({
      closed: [[O.DOOR_576, 1596, 3819, 0, 0], [O.DOOR_574, 1596, 3820, 0, 0]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 1596, 3819, 0, 0],
        [core.CacheDefinitions.getLocId("arcquest_tower_door_left_open"), 1595, 3819, 0, 3],
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 1596, 3820, 0, 0],
        [core.CacheDefinitions.getLocId("arcquest_tower_door_right_open"), 1595, 3820, 0, 1],
      ],
      crossX: 1596,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 81,
    }),
    // Port Roberts' cell door, opened only by a prisoner who picks it (PortRobertsJail.Thieving.js; its "Open" outside is
    // locked). The cache has a third form of it without an option, taken here for the leaf as it stands open. Ours, with no
    // recording of it: the swing, two ticks open and the metal gates' sound.
    Object.freeze({
      closed: [[core.CacheDefinitions.getLocId("port_roberts_cell_door"), 1885, 3273, 0, 2]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 1885, 3273, 0, 2],
        [core.CacheDefinitions.getLocId("port_roberts_cell_door_inactive"), 1886, 3273, 0, 3],
      ],
      crossX: 1886,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 71,
    }),
    // The door to the tapestry in Zemouregal's Fort (The Curse of Arrav, rev 243 recording ticks 10465-10467): iron_door_open,
    // the open leaf west of the doorway. Fort.CurseOfArrav.js has Arrav stop the player first (door:toggle).
    Object.freeze({
      closed: [[core.CacheDefinitions.getLocId("mah3_door_to_tapestry"), 2859, 3870, 0, 0]],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, 2859, 3870, 0, 0],
        [core.CacheDefinitions.getLocId("mah3_door_to_tapestry_open"), 2858, 3870, 0, 1],
      ],
      crossX: 2859,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 71,
    }),
    // The Water Ravine Dungeon's two double doors (Spirits of the Elid; rsprox 3bcd4d93, rev 243: the ancestral doors
    // t1012-1014, the lake doors t1280-1282): inviswall on both leaves' tiles, the open leaves one tile north, the opener walks across and the doors
    // are back two ticks later. SpiritsOfTheElid.Quest decides who may pass (door:toggle).
    ...[
      ["elid_underground_robe_door", 3353, 9544],
      ["elid_underground_lake_door", 3354, 9558],
    ].map(([door, x, y]) => Object.freeze({
      closed: [
        [core.CacheDefinitions.getLocId(door), x, y, 0, 1],
        [core.CacheDefinitions.getLocId(`${door}_mirror`), x + 1, y, 0, 1],
      ],
      opened: [
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, x, y, 0, 1],
        [core.CacheDefinitions.getLocId(`${door}_open`), x, y + 1, 0, 0],
        [NAMELESS_DOOR_LEAF_IDS.INVISWALL, x + 1, y, 0, 1],
        [core.CacheDefinitions.getLocId(`${door}_open_mirror`), x + 1, y + 1, 0, 2],
      ],
      crossY: y + 1,
      walkOver: true,
      closeTicks: 2,
      openSoundId: 62,
    })),
  ]);
  // Pass-through doors placed many times, as a family: every placement of the door works like a
  // PASS_THROUGH_GATES entry built from its own tile and face. Open puts INVISWALL on the door's
  // tile and its open leaf on the tile past the edge the door blocks, turned a quarter (face + 1),
  // with the sound; the opener walks over the blocker and the door is back two ticks later. The open
  // leaf is the cache's `<name>_open` loc (reddoor -> reddoor_open, funexit -> funexit_open), as
  // Chests.plugin pairs chests by gameval; `open` names it only where the cache doesn't pair it.
  // Melzar's Maze (Dragon Slayer I capture 20261106T101002): the front door at tick 2070, every
  // colour door and the exit doors (ticks 2109-2688), crossed both ways with the leaf always on the
  // same side. The quest's key rules run before this (door:toggle) and open them through door:open.
  PASS_THROUGH_FAMILIES = new Map([
    // Same guide 7:15.37-7:16.50: the Baxtorian doors close behind the walking player.
    [O.DOOR_48, { open: NAMELESS_DOOR_LEAF_IDS.DOOR_48_OPEN }],
    [O.DOOR_91, { open: NAMELESS_DOOR_LEAF_IDS.MELZAR_DOOR_OPEN }],
    [O.RED_DOOR, {}], [O.ORANGE_DOOR, {}], [O.YELLOW_DOOR, {}], [O.BLUE_DOOR, {}],
    [O.MAGENTA_DOOR, {}], [O.GREEN_DOOR, {}], [O.EXIT_DOOR, {}],
    // The Mourner Headquarters' front door (mournerstewdoor 2036 -> mournerstewdooropen 2037),
    // Biohazard capture 20261110T121228-5ab63b4 ticks 483 (in) and 598 (out). Biohazard decides
    // who may pass (door:toggle); its back door stays locked by the quest.
    [O.DOOR_51, { open: O.DOOR_52 }],
    // Its upstairs door to the sickest mourner (mournerstewdoorup 2034 -> 2035 at 2547,3325,1),
    // the same capture's ticks 499 (in) and 586 (out).
    [O.DOOR_49, { open: O.DOOR_50 }],
    // Elena's front door in East Ardougne (2592,3339): rsprox.com 3dbbd0ed20244e8bbb768da411822849 ticks 1744-1746 (in) and 1795-1797 (out).
    [O.DOOR_55, { open: NAMELESS_DOOR_LEAF_IDS.ELENA_DOOR_OPEN }],
    // Guidor's bedroom door in Varrock (3282,3382): the same recording's ticks 1451-1453.
    // Biohazard decides who may pass and opens it through door:open.
    [O.BEDROOM_DOOR, { open: O.BEDROOM_DOOR_2 }],
    // Plague City (revision 242 capture 20261110T113734-5ab63b4): the Rehnisons' door (ticks 424-426,
    // 480-482), Bravek's door (614-616, 695-697), the plague house's two doors (734-736, 838-840) and
    // Elena's cell door (752-754, 757-759, 788-790). PlagueCity.Quest decides who may pass (door:toggle).
    [O.DOOR_85, { open: O.DOOR_86 }],
    [O.DOOR_80, { open: O.DOOR_81 }],
    [NAMELESS_DOOR_LEAF_IDS.PLAGUE_HOUSE_DOOR, { open: NAMELESS_DOOR_LEAF_IDS.PLAGUE_HOUSE_DOOR_OPEN, openSoundId: 81 }],
    [O.DOOR_78, { open: O.DOOR_79, openSoundId: 67 }],
    // Zemouregal's Base's two mist gates (dov_base_gate_closed_1/2 at 3536,4571 and 3540,4597; the user's
    // revision 243 Defender of Varrock recording, ticks 1613-1615 and 1938-1940): inviswall on the gate's
    // tile, dov_base_gate_open on the tile west turned a quarter, sound 71, shut two ticks later. A family,
    // so the gates of a player's own copy of the base work as the map's do. DefenderOfVarrock.Quest decides
    // who may pass (door:toggle).
    [O.GATE_290, { open: NAMELESS_DOOR_LEAF_IDS.DOV_BASE_GATE_OPEN, openSoundId: 71 }],
    [O.GATE_291, { open: NAMELESS_DOOR_LEAF_IDS.DOV_BASE_GATE_OPEN, openSoundId: 71 }],
    // The way into the base's inner section: the door (dov_base_door_closed 50152 at 3576,4604) and the gates
    // past it (mah3_base_gate_closed2 50537: the kitchen 3605,4603, the storage room 3609,4572 and the
    // corridor 3602,4592). rsprox 3227 (rev 232), both ways: the door at ticks 7-9, the kitchen gate at
    // 707-711 from the west and 785-790 from the east. CurseOfArrav.Quest decides who may open the door
    // (door:toggle); the gates have no lock.
    [O.DOOR_699, { open: O.DOOR_698, openSoundId: 71 }],
    [O.GATE_293, { open: O.GATE_292, openSoundId: 71 }],
    // The Poison Waste Dungeon's gate to its last chamber (pog_sewer_grate_door_instance_closed 49889 at
    // 1506,4319,1), rsprox 1694 (rev 226): inviswall, open leaf and sound 69 together at tick 4073.
    [O.METAL_GATE_5, { open: O.METAL_GATE_8, openSoundId: 69 }],
    // Slepe dungeon corridor doors (slp_dungeon_door 39510 at 3728,9766/9775, 3738,9780 and 3746,9780 and
    // slp_dungeon_door_2 39512 at 3728,9752, plane 1; rsprox 392 rev 231): inviswall on the gate tile,
    // slp_dungeon_door_open (39511) on the tile past the face turned a quarter, sound 71, the player
    // steps across and the door is back two ticks later (clicks t210/t216/t2351/t2363, swaps
    // t214/t220/t2357/t2365). A family, so every placement of the two ids works.
    [O.GATE_209, { open: core.CacheDefinitions.getLocId("slp_dungeon_door_open"), openSoundId: 71, operateBeforeMovement: true }],
    [O.GATE_210, { open: core.CacheDefinitions.getLocId("slp_dungeon_door_open"), openSoundId: 71, operateBeforeMovement: true }],
    // The three golems' doors in the Water Ravine Dungeon (Spirits of the Elid; rsprox 3bcd4d93, rev 243, t1086-1088,
    // 1104-1106, 1161-1163, 1180-1182), one open leaf for all three. The quest decides who may pass (door:toggle).
    ...["elid_blackgolem_door", "elid_whitegolem_door", "elid_greygolem_door"].map((door) =>
      [core.CacheDefinitions.getLocId(door), { open: core.CacheDefinitions.getLocId("elid_underground_inactive_door") }]),
    // The genie's door under the crevice (3bcd4d93 t1669-1671 in, t1762-1764 out).
    [core.CacheDefinitions.getLocId("elid_genie_door"), { openSoundId: 56 }],
  ].map(([closed, family]) => [closed, Object.freeze({ openSoundId: 62, closeTicks: 2, ...family })]));
  DOUBLE_DOOR_FAMILY_IDS_BY_ID = new Map(
    DOUBLE_DOOR_ID_FAMILIES.flatMap((familyIds) =>
      familyIds.map((id) => [id, familyIds])
    )
  );
}

function woodenGate(hinge, extension, openHinge, openExtension) {
  return Object.freeze({
    closed: Object.freeze({ hinge, extension }),
    opened: Object.freeze({ hinge: openHinge, extension: openExtension }),
  });
}

const COORD_OFFSETS = Object.freeze([
  [-1, 0],
  [0, 1],
  [1, 0],
  [0, -1],
]);

// Normals of each closed diagonal leaf, used to retain the opener's approach side.
const DIAGONAL_DOOR_NORMALS = Object.freeze([[1, -1], [-1, -1], [-1, 1], [1, 1]]);

// Double-door leaves turn opposite ways when they open: the face each closed face turns to.
const LEFT_LEAF_OPEN_FACES = Object.freeze([3, 0, 1, 0]);
const RIGHT_LEAF_OPEN_FACES = Object.freeze([1, 2, 3, 2]);
// Double doors outside the SPECIAL_* maps pair by id: per closed face, where the left leaf
// sits from the right one and how its id differs (the right leaf is the mirror).
const LEFT_LEAF_OFFSETS = Object.freeze([[0, -1, -3], [-1, 0, -3], [0, 1, -3], [-1, 0, 3]]);

const GATE_PARTNER_OFFSETS = Object.freeze([
  [0, 1],
  [0, -1],
  [1, 0],
  [-1, 0],
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
]);

let DOOR_CATALOG = null;
// Leaves of double doors found by buildDoorCatalog. They only act as a double door where both
// leaves stand side by side, so a lone one stays a single door.
const CATALOG_DOUBLE_DOOR_IDS = new Set();
const OPEN_OBJECT_STATES = new Map();
/** Pass-through gates swung open right now, by anchor key. */
const OPEN_PASS_THROUGH_GATES = new Set();
// Pass-through gates whose opener is held through their crossDelay; other clicks wait for it.
const PENDING_PASS_THROUGH_GATES = new Set();
// standOnRow openers between the Push and the start of their hold: clicks that would walk them elsewhere
// are ignored (as movement is during the hold), so the queued step onto the stand tile is the one they take.
const STAND_STEPPING = new WeakSet();
// The world clicks that route the player, so would replace that step. Inventory clicks (Eat, prayer) still run.
const STEP_REPLACING_INPUT = new Set([
  "move", "world_map_click", "npc_option", "object_option", "world_entity_option", "player_option",
  "ground_item_action", "item_on_player", "item_on_npc", "item_on_object", "item_on_ground",
  "spell_on_player", "spell_on_npc", "spell_on_object", "spell_on_ground",
]);
const RUNTIME_DOUBLE_DOOR_RECORDS = [];
const PRIVATE_AREA_IDS = new WeakMap();
let nextPrivateAreaId = 0;

function doorStateKey(key, privateArea) {
  if (!privateArea) return key;
  if (!PRIVATE_AREA_IDS.has(privateArea)) PRIVATE_AREA_IDS.set(privateArea, ++nextPrivateAreaId);
  return `${key}:area:${PRIVATE_AREA_IDS.get(privateArea)}`;
}
function hasAction(actions, keyword) {
  return Array.isArray(actions) && actions.some((action) => typeof action === "string" && action.toLowerCase() === keyword);
}
function buildDoorCatalog() {
  const closedToOpen = new Map();
  const openToClosed = new Map();
  const total = core.CacheDefinitions.getCounts().objects;
  const sameModelPairs = [];
  for (let id = 0; id < total; id++) {
    const def = core.CacheDefinitions.getObject(id);
    if (!def || !DOOR_NAMES.has(def.name) || !hasAction(def.actions, "open")) {
      continue;
    }
    // Wooden gates are tracked by WOODEN_GATES, never by the generic pairing heuristics.
    if (WOODEN_GATE_BY_ID.has(id)) {
      continue;
    }
    if (SELF_OPENING_DOOR_IDS.has(id)) {
      closedToOpen.set(id, id);
      continue;
    }
    // Gameval names can identify the open leaf even when its id comes first
    // (canafis_door_ground_open / canafis_door_ground). Keep paired gates with
    // their family handler and require a matching, Close-only cache definition.
    // A leaf of a same-model double door (fai_varrock_member_gatel/r 11766/11767) also has a
    // gameval-named open loc; leave it to the pairing below, which registers both leaves.
    const namedOpenId = namedOpenLeaf(id);
    const namedOpen = namedOpenId == null ? null : core.CacheDefinitions.getObject(namedOpenId);
    // "_reverse" doors open on their own tile: Ardougne's poshdoor_reverse 46863 at 2570,3271
    // face 0 opens as 46864 face 1 on that tile (rsprox 3279 tick 6704), as do
    // fortis_door_l_reverse 52600 (rsprox 1098) and pandemonium_door_reverse 58064 (rsprox 3457).
    if (core.CacheDefinitions.getLocNames().get(id)?.endsWith("_reverse")) OWN_TILE_DOOR_IDS.add(id);
    if (
      !isSameModelLeafPair(id, id + 1) && !isSameModelLeafPair(id - 1, id) &&
      !DOUBLE_DOOR_FAMILY_IDS_BY_ID.has(id) &&
      !DOUBLE_DOOR_FAMILY_IDS_BY_ID.has(namedOpenId) &&
      namedOpen?.name === def.name &&
      hasAction(namedOpen.actions, "close") && !hasAction(namedOpen.actions, "open")
    ) {
      closedToOpen.set(id, namedOpenId);
      openToClosed.set(namedOpenId, id);
      continue;
    }
    const partner = core.CacheDefinitions.getObject(id + 1);
    if (!partner || partner.name !== def.name) {
      continue;
    }
    if (hasAction(partner.actions, "close")) {
      // The open variant only closes back (the classic closed id N, open id N+1).
      if (!hasAction(partner.actions, "open")) {
        closedToOpen.set(id, id + 1);
        openToClosed.set(id + 1, id);
      }
      continue;
    }
    // Two consecutive same-model locs that both offer only "Open" are two closed doors, never a
    // door and its open form: Varrock Palace's 32464 opens as 32464 again (rsprox 3220), and
    // Ardougne's picklock1/picklock2 (11719/11720) stand on opposite walls of one house. Each
    // swings open under its own id. Skip double-door leaves and already-paired ids so chains
    // don't form. The same pair is also how the cache builds a double door's two leaves
    // (11766/11767, the second mirrored), so it is registered as one too; see addSameModelDoubleDoor.
    if (
      hasAction(partner.actions, "open") &&
      !SELF_OPENING_DOOR_IDS.has(id + 1) &&
      JSON.stringify(partner.models) === JSON.stringify(def.models) &&
      !DOUBLE_DOOR_FAMILY_IDS_BY_ID.has(id) && !DOUBLE_DOOR_FAMILY_IDS_BY_ID.has(id + 1) &&
      !openToClosed.has(id) && !closedToOpen.has(id) &&
      !closedToOpen.has(id + 1)
    ) {
      closedToOpen.set(id, id);
      closedToOpen.set(id + 1, id + 1);
      sameModelPairs.push(id);
    }
    // An unused, actionless variant can sit between a door and its open loc: Varrock's
    // 11780 -> 11782 (Katrine's hideout, the Phoenix Gang ladder house), Lassar's 48262 -> 48264.
    const skipped = core.CacheDefinitions.getObject(id + 2);
    if (
      !partner.actions?.some(Boolean) &&
      skipped?.name === def.name &&
      hasAction(skipped.actions, "close") && !hasAction(skipped.actions, "open") &&
      JSON.stringify(skipped.models) === JSON.stringify(def.models) &&
      !DOUBLE_DOOR_FAMILY_IDS_BY_ID.has(id) && !DOUBLE_DOOR_FAMILY_IDS_BY_ID.has(id + 2) &&
      !openToClosed.has(id) && !closedToOpen.has(id)
    ) {
      closedToOpen.set(id, id + 2);
      openToClosed.set(id + 2, id);
    }
    // Some pairs interleave: closed A, closed B, open B, open A. Require both
    // matching model pairs so the neighbouring door is never used as A's open leaf.
    const outerOpen = core.CacheDefinitions.getObject(id + 3);
    if (
      !closedToOpen.has(id) && !openToClosed.has(id + 3) &&
      Array.isArray(def.models) && def.models.length > 0 &&
      Array.isArray(partner.models) && partner.models.length > 0 &&
      hasAction(partner.actions, "open") && !hasAction(partner.actions, "close") &&
      skipped?.name === def.name &&
      hasAction(skipped.actions, "close") && !hasAction(skipped.actions, "open") &&
      JSON.stringify(partner.models) === JSON.stringify(skipped.models) &&
      outerOpen?.name === def.name &&
      hasAction(outerOpen.actions, "close") && !hasAction(outerOpen.actions, "open") &&
      JSON.stringify(outerOpen.models) === JSON.stringify(def.models) &&
      ![id, id + 1, id + 2, id + 3].some((candidate) => DOUBLE_DOOR_FAMILY_IDS_BY_ID.has(candidate))
    ) {
      closedToOpen.set(id, id + 3);
      openToClosed.set(id + 3, id);
    }
  }
  for (const [closedId, openId] of SINGLE_DOOR_OPEN_IDS) {
    closedToOpen.set(closedId, openId);
    // A shared open leaf keeps the door the scan already paired it with (1544 stays 1543's); an
    // opened door closes by its own state (currentSingleDoorState).
    if (!openToClosed.has(openId)) openToClosed.set(openId, closedId);
  }
  for (const left of sameModelPairs) {
    if (!SINGLE_DOOR_OPEN_IDS.has(left) && !SINGLE_DOOR_OPEN_IDS.has(left + 1)) addSameModelDoubleDoor(left, left + 1);
  }
  for (const [left, right, leftOpen, rightOpen] of namedMirrorDoubleDoors()) {
    closedToOpen.set(left, leftOpen);
    closedToOpen.set(right, rightOpen);
    openToClosed.set(leftOpen, left);
    openToClosed.set(rightOpen, right);
    addCatalogDoubleDoor(left, right, leftOpen, rightOpen);
  }
  for (const [left, right, leftOpen, rightOpen] of ARCEUUS_DOUBLE_DOORS) {
    addCatalogDoubleDoor(left, right, leftOpen, rightOpen);
  }
  // The map also mixes colours in one doorway (blue left 28459 beside green right 28461 at
  // 1678,3784-3785, opened as a pair in rsprox 1702 tick 767; turquoise left beside red right at
  // 1678,3802-3803), so any Arceuus left leaf partners any right leaf in the same state.
  const arceuusFamily = ARCEUUS_DOUBLE_DOORS.flat();
  const arceuusSide = (index) => ARCEUUS_DOUBLE_DOORS.map((set) => set[index]);
  for (const [leaves, partners] of [[0, 1], [1, 0], [2, 3], [3, 2]].map(([a, b]) => [arceuusSide(a), arceuusSide(b)])) {
    for (const id of leaves) SPECIAL_DOUBLE_DOOR_PARTNER_IDS_BY_ID.set(id, partners);
  }
  for (const id of arceuusFamily) DOUBLE_DOOR_FAMILY_IDS_BY_ID.set(id, arceuusFamily);
  // Mirrored leaves that each have their own "Close" loc (w_ardougnedoubledoorl 2546 -> 2547,
  // w_ardougnedoubledoorr 2548 -> 2549) are one double door too: paired as two single doors,
  // both leaves turned the same way. Live opens them as a pair (rsprox 1694 tick 8364; also
  // Yanille 17091/17093 in 3271, Camelot 25638/25640 and Seers' 25825/25827 in 1149).
  for (const [closedId, openId] of closedToOpen) {
    const partnerId = closedId + 2;
    const family = [closedId, partnerId, openId, partnerId + 1];
    if (
      openId === closedId + 1 && closedToOpen.get(partnerId) === partnerId + 1 &&
      !family.some((id) => DOUBLE_DOOR_FAMILY_IDS_BY_ID.has(id) || SINGLE_DOOR_OPEN_IDS.has(id)) &&
      isMirroredLeafName(core.CacheDefinitions.getLocNames().get(closedId), core.CacheDefinitions.getLocNames().get(partnerId))
    ) {
      addCatalogDoubleDoor(closedId, partnerId, openId, partnerId + 1);
    }
  }
  return { closedToOpen, openToClosed };
}

// Two consecutive locs that are the closed leaves of one same-model double door: same name and
// models, both offering only "Open", and each with a gameval-named open loc.
function isSameModelLeafPair(a, b) {
  const left = core.CacheDefinitions.getObject(a);
  const right = core.CacheDefinitions.getObject(b);
  if (!left || !right || left.name !== right.name) return false;
  if (!Array.isArray(left.models) || left.models.length === 0) return false;
  if (JSON.stringify(left.models) !== JSON.stringify(right.models)) return false;
  const openOnly = (def) => hasAction(def.actions, "open") && !hasAction(def.actions, "close");
  if (!openOnly(left) || !openOnly(right)) return false;
  const names = core.CacheDefinitions.getLocNames();
  return isMirroredLeafName(names.get(a), names.get(b)) && namedOpenLeaf(a) != null && namedOpenLeaf(b) != null;
}

// Double doors the cache names <door> and <door>_mirror (or _mirr), each opening into its own
// Close-only loc, <door>_open and <door>_open_mirror or <door>_mirror_open, all of one model. Their
// ids need not be neighbours (fenk_door 5183 / fenk_door_mirror 5186 -> 5187 / 5188), so the id
// scan above pairs neither as a double door. Live opens Fenkenstrain's castle pair with the left
// leaf turned to face 0 and the right to face 2 (Creature of Fenkenstrain capture, tick 1377).
function namedMirrorDoubleDoors() {
  const names = core.CacheDefinitions.getLocNames();
  const models = (id) => JSON.stringify(core.CacheDefinitions.getObject(id)?.models ?? null);
  const leaf = (id, open) => {
    const def = core.CacheDefinitions.getObject(id);
    return def != null && DOOR_NAMES.has(def.name) && hasAction(def.actions, open ? "close" : "open") &&
      !hasAction(def.actions, open ? "open" : "close");
  };
  const pairs = [];
  for (const [right, name] of names) {
    const match = /^(.+)(_mirr(?:or)?)$/.exec(name);
    if (!match) continue;
    const [, base, suffix] = match;
    const left = core.CacheDefinitions.getLocId(base);
    const leftOpen = core.CacheDefinitions.getLocId(`${base}_open`);
    const rightOpen = core.CacheDefinitions.getLocId(`${base}_open${suffix}`) ?? core.CacheDefinitions.getLocId(`${name}_open`);
    const family = [left, right, leftOpen, rightOpen];
    if (family.some((id) => id == null || DOUBLE_DOOR_FAMILY_IDS_BY_ID.has(id) || SINGLE_DOOR_OPEN_IDS.has(id))) continue;
    if (!leaf(left, false) || !leaf(right, false) || !leaf(leftOpen, true) || !leaf(rightOpen, true)) continue;
    if (new Set(family.map(models)).size !== 1 || models(left) === "null") continue;
    pairs.push(family);
  }
  return pairs;
}

// The two gameval names differ only by the leaf's side: gatel/gater, _left/_right, door/doorl,
// face/face_mirr. Neighbouring variants (archeuus_door_double_left_green/_red) are not leaves.
const LEAF_SIDE_SUFFIXES = new Set(["l|r", "left|right", "|l", "|r", "|_mirr", "|_mirror"]);
function isMirroredLeafName(a, b) {
  if (!a || !b || a === b) return false;
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  // Back the shared tail off a letter at a time: left_closed/right_closed share "t_closed".
  for (; end >= 0; end--) {
    const [x, y] = [a.slice(start, a.length - end), b.slice(start, b.length - end)].sort();
    if (LEAF_SIDE_SUFFIXES.has(`${x}|${y}`)) return true;
  }
  return false;
}

// The open loc the cache's gameval names for a closed leaf (fai_varrock_member_gatel ->
// fai_varrock_member_gatel_open, kr_camelot_metalgateclosedl -> kr_camelot_metalgateopenl).
function namedOpenLeaf(closedId) {
  const name = core.CacheDefinitions.getLocNames().get(closedId);
  if (!name) return null;
  const models = JSON.stringify(core.CacheDefinitions.getObject(closedId)?.models);
  // The cache spells it three ways: <name>_open, closed -> open, and "open_" before the last word
  // (Meiyerditch's area_sanguine_ghetto_door1 17600 -> area_sanguine_ghetto_open_door1 18031, the
  // Darkness of Hallowvale capture t841; only door1/door2 in the cache use that form).
  const openWord = name.replace(/_((?:door|gate)\d*)$/, "_open_$1");
  for (const candidate of [`${name}_open`, name.replace("closed", "open"), openWord]) {
    const id = candidate === name ? null : core.CacheDefinitions.getLocId(candidate);
    if (id != null && JSON.stringify(core.CacheDefinitions.getObject(id)?.models) === models) return id;
  }
  return null;
}

// Registers two same-model "Open" leaves as a double door that opens into their gameval-named
// open locs, or swings them in place under their own ids when the cache names none.
function addSameModelDoubleDoor(a, b) {
  const openA = namedOpenLeaf(a);
  const openB = namedOpenLeaf(b);
  const [nextA, nextB] = openA != null && openB != null ? [openA, openB] : [a, b];
  addCatalogDoubleDoor(a, b, nextA, nextB);
}

// Registers closed leaves a and b as one double door whose leaves open into nextA and nextB.
function addCatalogDoubleDoor(a, b, nextA, nextB) {
  const family = [...new Set([a, b, nextA, nextB])];
  for (const id of family) {
    DOUBLE_DOOR_FAMILY_IDS_BY_ID.set(id, family);
    CATALOG_DOUBLE_DOOR_IDS.add(id);
  }
  for (const [id, partner] of [[a, b], [b, a], [nextA, nextB], [nextB, nextA]]) {
    SPECIAL_DOUBLE_DOOR_PARTNER_IDS_BY_ID.set(id, [partner]);
  }
  SPECIAL_DOUBLE_DOOR_OPEN_IDS_BY_CLOSED_ID.set(a, nextA);
  SPECIAL_DOUBLE_DOOR_OPEN_IDS_BY_CLOSED_ID.set(b, nextB);
}

function getDoorCatalog() {
  if (!DOOR_CATALOG) {
    DOOR_CATALOG = buildDoorCatalog();
  }
  return DOOR_CATALOG;
}

function doorSound(id, open) {
  const gate = core.CacheDefinitions.getObject(id)?.name === "Gate";
  return gate ? (open ? core.Sound.GATE_OPEN : core.Sound.GATE_CLOSE) : (open ? core.Sound.DOOR_OPEN : core.Sound.DOOR_CLOSE);
}

function cloneLocation(x, y, z) {
  return new core.Location(x, y, z);
}

function locationKey(location) {
  if (!location) {
    return "0,0,0";
  }
  const x = location.getX?.() ?? location.x ?? 0;
  const y = location.getY?.() ?? location.y ?? 0;
  const z = location.getZ?.() ?? location.z ?? 0;
  return `${x},${y},${z}`;
}

function locationRegionId(location) {
  const x = location.getX?.() ?? location.x ?? 0;
  const y = location.getY?.() ?? location.y ?? 0;
  return ((x >> 6) << 8) | (y >> 6);
}

function toObjectSnapshot(object) {
  const location = object?.getLocation?.() ?? object?.location;
  return {
    id: Number(object?.getId?.() ?? object?.id ?? -1),
    type: Number(object?.getType?.() ?? object?.type ?? 0),
    face: Number(object?.getFace?.() ?? object?.face ?? 0) & 0x3,
    location: {
      x: location?.getX?.() ?? location?.x ?? 0,
      y: location?.getY?.() ?? location?.y ?? 0,
      z: location?.getZ?.() ?? location?.z ?? 0,
    },
    privateArea: object?.getPrivateArea?.() ?? object?.privateArea ?? null,
  };
}

function objectFromSnapshot(snapshot, privateArea = null) {
  const area = privateArea ?? snapshot.privateArea ?? null;
  const existing = area?.getObjects?.().find((object) =>
    object.getId?.() === snapshot.id && object.getType?.() === snapshot.type && object.getFace?.() === snapshot.face &&
    locationKey(object.getLocation?.()) === locationKey(snapshot.location)
  );
  if (existing) return existing;
  return new core.GameObject(
    snapshot.id,
    cloneLocation(snapshot.location.x, snapshot.location.y, snapshot.location.z),
    snapshot.type,
    snapshot.face,
    area
  );
}

function objectForArea(object, privateArea) {
  // Unchanged scenery in a private area can resolve to the shared map's object.
  return (object.getPrivateArea?.() ?? null) === privateArea
    ? object
    : objectFromSnapshot(toObjectSnapshot(object), privateArea);
}

function resolveClosedId(objectId) {
  const catalog = getDoorCatalog();
  if (catalog.closedToOpen.has(objectId)) {
    return objectId;
  }
  const closedId = catalog.openToClosed.get(objectId);
  return closedId ?? null;
}

// Several closed variants can share one open cache loc. The live leaf's full
// identity identifies its retained original; the cache reverse map alone cannot.
function currentSingleDoorState(object, privateArea) {
  if (object.getOwner?.()) return null;
  for (const state of OPEN_OBJECT_STATES.values()) {
    if (state.closed?.length !== 1 || state.current?.length !== 1) continue;
    const current = state.current[0];
    if ((current.privateArea ?? null) === privateArea
        && current.id === object.getId() && current.type === object.getType()
        && current.face === object.getFace()
        && locationKey(current.location) === locationKey(object.getLocation())) return state;
  }
  return null;
}

function findOpenDoorState(closedId, location, privateArea) {
  const directKey = doorStateKey(locationKey(location), privateArea);
  const direct = OPEN_OBJECT_STATES.get(directKey);
  if (direct?.closed?.length === 1 && (direct.closedId ?? direct.closed[0]?.id) === closedId) {
    return [directKey, direct];
  }

  for (const [anchorKey, state] of OPEN_OBJECT_STATES.entries()) {
    if (state.closed?.length !== 1 || (state.closedId ?? state.closed[0]?.id) !== closedId ||
        (state.closed[0]?.privateArea ?? null) !== privateArea) {
      continue;
    }
    if (locationKey(state.current[0]?.location) === locationKey(location)) {
      return [anchorKey, state];
    }
  }

  return [directKey, null];
}

function rememberOpenObjects(anchorKey, closedObjects, currentObjects, closedId) {
  OPEN_OBJECT_STATES.set(anchorKey, {
    closedId,
    closed: closedObjects.map(toObjectSnapshot),
    current: currentObjects.map(toObjectSnapshot),
  });
  scheduleAutoClose(anchorKey);
}

function clearOpenDoor(anchorKey) {
  OPEN_OBJECT_STATES.delete(anchorKey);
  core.TaskManager.cancelTasks(anchorKey);
}

// Reverts every object tracked under an anchor back to its closed snapshot.
function autoCloseDoor(anchorKey) {
  const state = OPEN_OBJECT_STATES.get(anchorKey);
  if (!state) {
    return;
  }
  const destroyed = state.closed?.[0]?.privateArea?.isDestroyed?.() ?? false;
  if (!destroyed) {
    for (const snapshot of state.current ?? []) {
      const object = objectFromSnapshot(snapshot);
      core.ObjectManager.deregister(object, true);
    }
    for (const snapshot of state.closed ?? []) {
      core.ObjectManager.register(objectFromSnapshot(snapshot), true);
    }
  }
  forgetDoubleDoorRecords(doubleDoorRecordsFor(state));
  OPEN_OBJECT_STATES.delete(anchorKey);
  const closedSample = state.closed?.[0];
  if (closedSample && !destroyed && !DOOR_CLICK_SOUNDS?.get(closedSample.id)?.silentTimedClose) {
    core.Sounds.sendSound(objectFromSnapshot(closedSample), doorSound(closedSample.id, false));
  }
}

function scheduleAutoClose(anchorKey) {
  core.TaskManager.cancelTasks(anchorKey);
  const task = new core.Task(DOOR_AUTO_CLOSE_TICKS, anchorKey);
  task.execute = () => {
    task.stop();
    autoCloseDoor(anchorKey);
  };
  core.TaskManager.submit(task);
}

// The shared map's own copy of a snapshot, read without loading the region it is in.
function mapObjectFor(snapshot) {
  const { x, y, z } = snapshot.location;
  return core.MapObjects.mapObjects.get(core.MapObjects.getHash(x, y, z))?.find((object) =>
    object.getId() === snapshot.id && object.getType() === snapshot.type && object.getFace() === snapshot.face
  ) ?? null;
}

function sameSharedObject(object, snapshot) {
  return !object.getPrivateArea?.() && object.getId() === snapshot.id && object.getType() === snapshot.type &&
    object.getFace() === snapshot.face && locationKey(object.getLocation()) === locationKey(snapshot.location);
}

// Opening a map door leaves its closed loc in World's removed objects; a runtime-spawned door has none.
function isRemovedMapObject(snapshot) {
  return core.World.getRemovedObjects().some((removed) => sameSharedObject(removed, snapshot));
}

// Core replays World's removed objects before this hook, so a closed leaf the load placed may already
// be gone again; RegionManager remembers those.
function placedByLoad(snapshot) {
  const { x, y, z } = snapshot.location;
  return Boolean(mapObjectFor(snapshot)) ||
    core.RegionManager.wasRemovedOnLoad(snapshot.id, snapshot.type, snapshot.face, x, y, z);
}

// A region reload rebuilt from new map data (a region replacement) that no longer has the closed
// door: the open leaves are stale, so they go and the door is forgotten instead of re-applied.
function isStaleAfterReload(state, regionId) {
  return state.closed.some((snapshot) => locationRegionId(snapshot.location) === regionId &&
    isRemovedMapObject(snapshot) && !placedByLoad(snapshot));
}

function dropStaleDoor(anchorKey, state) {
  const removed = core.World.getRemovedObjects();
  for (let i = removed.length - 1; i >= 0; i--) {
    if (state.closed.some((snapshot) => sameSharedObject(removed[i], snapshot))) removed.splice(i, 1);
  }
  for (const snapshot of state.current) {
    core.ObjectManager.deregister(objectFromSnapshot(snapshot), true);
    // The despawn cleared the leaf's edges, which the new map may use too.
    const { x, y, z } = snapshot.location;
    for (const object of core.MapObjects.mapObjects.get(core.MapObjects.getHash(x, y, z)) ?? []) {
      core.RegionManager.addObjectClipping(object);
    }
  }
  forgetDoubleDoorRecords(doubleDoorRecordsFor(state));
  clearOpenDoor(anchorKey);
}

// A loaded region holds the map's closed doors again: hide those of open doors and put their open
// leaves back. Idempotent, so a door across two regions is not added twice to the loaded one.
function reapplyOpenDoorsForRegion(regionId) {
  for (const [anchorKey, state] of [...OPEN_OBJECT_STATES]) {
    // Private overlays already own their removals; this hook reloads the shared map.
    if (state.closed?.[0]?.privateArea) continue;
    const inRegion = [...(state.closed ?? []), ...(state.current ?? [])].some(
      (snapshot) => locationRegionId(snapshot.location) === regionId
    );
    if (!inRegion) {
      continue;
    }
    if (isStaleAfterReload(state, regionId)) {
      dropStaleDoor(anchorKey, state);
      continue;
    }
    for (const snapshot of state.closed ?? []) {
      const placed = mapObjectFor(snapshot);
      if (placed) core.MapObjects.remove(placed);
    }
    for (const snapshot of state.current ?? []) {
      if (!mapObjectFor(snapshot)) core.MapObjects.add(objectFromSnapshot(snapshot));
    }
  }
}
// OSRS swings a wooden gate 90 degrees around its hinge post, so both panels land on the
// perpendicular tile line and face the same direction. Ported 1:1 from the original elvarg
// gate state manager (computeGateHingeOpenTransform / computeGateHingeCloseTransform).
function gateHingeTransform(x, y, rotation, opening) {
  switch (rotation & 0x3) {
    case 0:
      return opening
        ? { hinge: [x - 1, y], extension: [x - 2, y], face: 3 }
        : { hinge: [x, y - 1], extension: [x + 1, y - 1], face: 1 };
    case 1:
      return opening
        ? { hinge: [x, y + 1], extension: [x, y + 2], face: 0 }
        : { hinge: [x - 1, y], extension: [x - 1, y - 1], face: 2 };
    case 2:
      return opening
        ? { hinge: [x + 1, y], extension: [x + 2, y], face: 1 }
        : { hinge: [x, y + 1], extension: [x - 1, y + 1], face: 3 };
    case 3:
      return opening
        ? { hinge: [x, y - 1], extension: [x, y - 2], face: 2 }
        : { hinge: [x + 1, y], extension: [x + 1, y + 1], face: 0 };
    default:
      return null;
  }
}

function findAdjacentGatePartner(objectId, x, y, z, privateArea) {
  for (const [dx, dy] of GATE_PARTNER_OFFSETS) {
    const location = cloneLocation(x + dx, y + dy, z);
    // An instance's copied map keeps its own locs, which are not in MapObjects.
    const partner = core.MapObjects.get(objectId, location, privateArea ?? null)
      ?? privateArea?.resolveObject?.(objectId, location);
    if (partner) {
      return partner;
    }
  }
  return null;
}

// Opens/closes a wooden gate by swinging its hinge and extension panels together. Tracks
// both pieces as one open-object state so auto-close reverts the whole gate.
function handleWoodenGate(player, object, objectId, location) {
  const gate = WOODEN_GATE_BY_ID.get(objectId);
  if (!gate || !object || !location) {
    return false;
  }

  const privateArea = player?.getPrivateArea?.() ?? null;
  const isClosed = objectId === gate.closed.hinge || objectId === gate.closed.extension;
  // Closing a gate this plugin opened puts back exactly the panels it replaced.
  if (!isClosed) {
    const key = locationKey(location);
    for (const [anchorKey, state] of OPEN_OBJECT_STATES) {
      if (anchorKey.startsWith("wooden-gate:") &&
          state.current.some((snapshot) => snapshot.id === objectId && snapshot.privateArea === privateArea &&
            locationKey(snapshot.location) === key)) {
        core.TaskManager.cancelTasks(anchorKey);
        autoCloseDoor(anchorKey);
        return true;
      }
    }
  }
  const isHinge = objectId === gate.closed.hinge || objectId === gate.opened.hinge;

  const oldHingeId = isClosed ? gate.closed.hinge : gate.opened.hinge;
  const oldExtensionId = isClosed ? gate.closed.extension : gate.opened.extension;
  const newHingeId = isClosed ? gate.opened.hinge : gate.closed.hinge;
  const newExtensionId = isClosed ? gate.opened.extension : gate.closed.extension;
  const partnerId = isHinge ? oldExtensionId : oldHingeId;

  const x = Number(location.getX?.() ?? location.x ?? 0);
  const y = Number(location.getY?.() ?? location.y ?? 0);
  const z = Number(location.getZ?.() ?? location.z ?? 0);
  const rotation = Number(object.getFace?.() ?? object.face ?? 0) & 0x3;

  const partner = findAdjacentGatePartner(partnerId, x, y, z, privateArea);
  if (!partner) {
    return false;
  }

  const clickedPart = {
    object: objectForArea(object, privateArea),
    x,
    y,
    rotation,
    type: Number(object.getType?.() ?? object.type ?? 0),
  };
  const partnerPart = {
    object: objectForArea(partner, privateArea),
    x: Number(partner.getLocation?.().getX?.() ?? 0),
    y: Number(partner.getLocation?.().getY?.() ?? 0),
    rotation: Number(partner.getFace?.() ?? 0) & 0x3,
    type: Number(partner.getType?.() ?? 0),
  };
  const hingeOld = isHinge ? clickedPart : partnerPart;
  const extensionOld = isHinge ? partnerPart : clickedPart;

  const transform = gateHingeTransform(hingeOld.x, hingeOld.y, hingeOld.rotation, isClosed);
  if (!transform) {
    return false;
  }

  const hingeNew = new core.GameObject(
    newHingeId,
    cloneLocation(transform.hinge[0], transform.hinge[1], z),
    hingeOld.type,
    transform.face,
    privateArea
  );
  const extensionNew = new core.GameObject(
    newExtensionId,
    cloneLocation(transform.extension[0], transform.extension[1], z),
    extensionOld.type,
    transform.face,
    privateArea
  );

  core.ObjectManager.deregister(hingeOld.object, true);
  core.ObjectManager.deregister(extensionOld.object, true);
  core.ObjectManager.register(hingeNew, true);
  core.ObjectManager.register(extensionNew, true);

  // Anchor on the CLOSED hinge tile so open and close compute the same key for auto-close.
  const closedHingeX = isClosed ? hingeOld.x : transform.hinge[0];
  const closedHingeY = isClosed ? hingeOld.y : transform.hinge[1];
  const anchorKey = doorStateKey(`wooden-gate:${gate.closed.hinge}:${closedHingeX},${closedHingeY},${z}`, privateArea);
  if (isClosed) {
    rememberOpenObjects(anchorKey, [hingeOld.object, extensionOld.object], [hingeNew, extensionNew]);
  } else {
    clearOpenDoor(anchorKey);
  }

  core.Sounds.sendSound(player, doorSound(gate.closed.hinge, isClosed));

  return true;
}

function handleCompositeDoor(player, object, objectId) {
  const opening = COMPOSITE_DOOR_OPENINGS.get(objectId);
  if (!opening) return false;
  const location = object.getLocation();
  const privateArea = player.getPrivateArea?.() ?? null;
  object = objectForArea(object, privateArea);
  const opened = opening.map(([id, dx, dy, face]) => new core.GameObject(
    id,
    cloneLocation(location.getX() + dx, location.getY() + dy, location.getZ()),
    object.getType(), face, privateArea
  ));
  core.ObjectManager.deregister(object, true);
  for (const leaf of opened) core.ObjectManager.register(leaf, true);
  rememberOpenObjects(doorStateKey(locationKey(location), privateArea), [object], opened);
  core.Sounds.sendSound(player, doorSound(objectId, true));
  return true;
}

function handleMappedDoor(player, object, objectId, location) {
  if (!object || !location) {
    return false;
  }

  const visibleObjectId = core.ObjectDefinition?.forPlayer?.(object.getId?.() ?? objectId, player)?.id
    ?? objectId;
  const privateArea = player?.getPrivateArea?.() ?? null;
  const tracked = currentSingleDoorState(object, privateArea);
  const closedId = tracked ? (tracked.closedId ?? tracked.closed[0].id) : resolveClosedId(visibleObjectId);
  if (closedId == null) {
    return false;
  }

  const [anchorKey, existingState] = findOpenDoorState(closedId, location, privateArea);
  const activeObject = existingState?.current?.[0]
    ? objectFromSnapshot(existingState.current[0], privateArea)
    : objectForArea(object, privateArea);
  const activeLocation = activeObject.getLocation?.() ?? location;
  const openId = getDoorCatalog().closedToOpen.get(closedId);
  // A self-opening door keeps its id, so only the tracked state says it is open.
  const activeVisibleId = core.ObjectDefinition?.forPlayer?.(activeObject.getId?.() ?? visibleObjectId, player)?.id
    ?? visibleObjectId;
  const open = openId === closedId
    ? existingState != null
    : activeVisibleId !== closedId;
  const nextId = open ? closedId : openId;
  const type = Number(activeObject.getType?.() ?? activeObject.type ?? 0);
  const rotation = Number(activeObject.getFace?.() ?? activeObject.face ?? 0) & 0x3;
  const inPlace = IN_PLACE_DOOR_IDS.has(closedId);
  const nextRotation = open ? ((rotation + 1) & 0x3) : rotation;
  const offsetIndex = type === 9 ? ((nextRotation + 1) & 0x3) : nextRotation;
  const [dx, dy] = inPlace || OWN_TILE_DOOR_IDS.has(closedId) ? [0, 0] : (COORD_OFFSETS[offsetIndex] ?? [0, 0]);
  const approach = DIAGONAL_DOOR_APPROACHES.get(player);
  DIAGONAL_DOOR_APPROACHES.delete(player);
  const previousObject = activeObject;
  const closedSnapshot = open ? existingState?.closed?.[0] : null;
  const nextLocation = closedSnapshot
    ? cloneLocation(closedSnapshot.location.x, closedSnapshot.location.y, closedSnapshot.location.z)
    : cloneLocation(
      (activeLocation.getX?.() ?? activeLocation.x ?? 0) + dx,
      (activeLocation.getY?.() ?? activeLocation.y ?? 0) + dy,
      activeLocation.getZ?.() ?? activeLocation.z ?? 0
    );
  const nextFace = closedSnapshot?.face ?? (inPlace ? rotation : (rotation + (open ? -1 : 1)) & 3);
  if (type === 9 && player.getLocation().equals(nextLocation)) {
    // A reachable leaf can swing onto the opener: keep their original approach side clear.
    const closedLocation = open ? nextLocation : activeLocation;
    const [normalX, normalY] = DIAGONAL_DOOR_NORMALS[open ? nextFace : rotation];
    const [stepX, stepY] = open ? [normalX, normalY] : COORD_OFFSETS[rotation];
    const source = approach?.object === object && approach.area === privateArea && approach.source?.z === nextLocation.getZ()
      ? approach.source : player.getLocation();
    const sideOf = (at) => (at.x - closedLocation.getX()) * normalX + (at.y - closedLocation.getY()) * normalY;
    const normalSide = Math.sign(sideOf(source)) || Math.sign(sideOf(player.getLocation())) || 1;
    const reverse = normalSide * (stepX * normalX + stepY * normalY) < 0 ? -1 : 1;
    const steps = [[stepX * reverse, stepY * reverse], [normalX * normalSide, 0], [0, normalY * normalSide]];
    const destination = steps.map(([x, y]) => cloneLocation(nextLocation.getX() + x,
      nextLocation.getY() + y, nextLocation.getZ()))
      .find((at) => sideOf(at) * normalSide > 0 && player.getMovementQueue().canWalkTo(at));
    if (!destination) return true;
    player.moveTo(destination);
  }
  const nextObject = closedSnapshot
    ? objectFromSnapshot(closedSnapshot)
    : new core.GameObject(nextId, nextLocation, type, nextFace, privateArea);

  core.ObjectManager.deregister(previousObject, true);
  core.ObjectManager.register(nextObject, true);

  if (open) {
    clearOpenDoor(anchorKey);
  } else {
    rememberOpenObjects(anchorKey, [previousObject], [nextObject], closedId);
  }

  const clickSounds = DOOR_CLICK_SOUNDS.get(closedId);
  core.Sounds.sendSound(player, (open ? clickSounds?.close : clickSounds?.open) ?? doorSound(closedId, !open));

  return true;
}

function findDoubleDoorRecord(id, x, y, z, privateArea) {
  return RUNTIME_DOUBLE_DOOR_RECORDS.find(
    (record) => record.currentId === id && record.x === x && record.y === y && record.z === z &&
      record.privateArea === privateArea
  ) ?? null;
}

// Removes records by identity; one already gone (indexOf -1) must not splice the last record.
function forgetDoubleDoorRecords(records) {
  for (const record of records) {
    const index = RUNTIME_DOUBLE_DOOR_RECORDS.indexOf(record);
    if (index >= 0) RUNTIME_DOUBLE_DOOR_RECORDS.splice(index, 1);
  }
}

// The records of the leaves an open-door state closes back to.
function doubleDoorRecordsFor(state) {
  return RUNTIME_DOUBLE_DOOR_RECORDS.filter((record) => state.closed.some((snapshot) =>
    snapshot.id === record.originalId && snapshot.location.x === record.originalX &&
    snapshot.location.y === record.originalY && snapshot.location.z === record.z &&
    snapshot.privateArea === record.privateArea));
}

function createDynamicDoubleDoorRecord(object, location, originalId, privateArea) {
  return {
    originalId,
    currentId: Number(object.getId?.() ?? object.id ?? originalId),
    x: Number(location.getX?.() ?? location.x ?? 0),
    y: Number(location.getY?.() ?? location.y ?? 0),
    z: Number(location.getZ?.() ?? location.z ?? 0),
    originalX: Number(location.getX?.() ?? location.x ?? 0),
    originalY: Number(location.getY?.() ?? location.y ?? 0),
    currentFace: Number(object.getFace?.() ?? object.face ?? 0) & 0x3,
    originalFace: Number(object.getFace?.() ?? object.face ?? 0) & 0x3,
    type: Number(object.getType?.() ?? object.type ?? 0),
    privateArea,
  };
}

function ensureDynamicDoubleDoorRecords(object, objectId, location, privateArea = null) {
  if (!object || !location) {
    return null;
  }

  const familyIds = DOUBLE_DOOR_FAMILY_IDS_BY_ID.get(objectId);
  if (!familyIds) {
    return null;
  }

  for (const [dx, dy] of COORD_OFFSETS) {
    const candidateLocation = cloneLocation(
      (location.getX?.() ?? location.x ?? 0) + dx,
      (location.getY?.() ?? location.y ?? 0) + dy,
      location.getZ?.() ?? location.z ?? 0
    );
    for (const partnerId of familyIds) {
      const partnerObject = core.MapObjects.get(partnerId, candidateLocation, privateArea)
        ?? privateArea?.resolveObject?.(partnerId, candidateLocation);
      if (!partnerObject || !isCatalogLeafPartner(object, objectId, partnerObject)) {
        continue;
      }

      const clickedRecord = createDynamicDoubleDoorRecord(
        object,
        location,
        Number(object.getId?.() ?? object.id ?? objectId),
        privateArea
      );
      const partnerCurrentId = Number(partnerObject.getId?.() ?? partnerObject.id ?? partnerId);
      // A leaf already paired with another neighbour keeps its one record.
      const existingPartner = findDoubleDoorRecord(partnerCurrentId, candidateLocation.getX(),
        candidateLocation.getY(), candidateLocation.getZ(), privateArea);
      const partnerRecord = existingPartner
        ?? createDynamicDoubleDoorRecord(partnerObject, candidateLocation, partnerCurrentId, privateArea);
      RUNTIME_DOUBLE_DOOR_RECORDS.push(clickedRecord);
      if (!existingPartner) RUNTIME_DOUBLE_DOOR_RECORDS.push(partnerRecord);
      return [clickedRecord, partnerRecord];
    }
  }

  return null;
}

// A catalog leaf pairs only with a leaf in the same wall line, never with a lone open door.
function isCatalogLeafPartner(object, objectId, partnerObject) {
  if (!CATALOG_DOUBLE_DOOR_IDS.has(objectId)) return true;
  return (Number(object.getFace?.() ?? object.face ?? 0) & 0x3) === (Number(partnerObject.getFace?.() ?? 0) & 0x3) &&
    Number(object.getType?.() ?? object.type ?? 0) === Number(partnerObject.getType?.() ?? 0);
}

function buildDoubleDoorAnchorKey(records) {
  return doorStateKey(records
    .map((record) => `${record.originalId}:${record.originalX},${record.originalY},${record.z}`)
    .sort()
    .join("|"), records[0].privateArea);
}

function isDoubleDoorOpen(record) {
  return (
    record.currentId !== record.originalId ||
    record.x !== record.originalX ||
    record.y !== record.originalY ||
    record.currentFace !== record.originalFace
  );
}

function doubleDoorRecordToObject(record, privateArea = record.privateArea ?? null) {
  const existing = privateArea?.getObjects?.().find((object) =>
    object.getId?.() === record.currentId && object.getType?.() === record.type && object.getFace?.() === record.currentFace &&
    object.getLocation?.().getX?.() === record.x && object.getLocation?.().getY?.() === record.y && object.getLocation?.().getZ?.() === record.z
  );
  if (existing) return existing;
  return new core.GameObject(
    record.currentId,
    cloneLocation(record.x, record.y, record.z),
    Number(record.type ?? 0),
    record.currentFace,
    privateArea
  );
}

function resolveOpenedDoubleDoorId(record) {
  return SPECIAL_DOUBLE_DOOR_OPEN_IDS_BY_CLOSED_ID.get(record.originalId) ?? (record.originalId + 1);
}

// Swings one leaf of a double door: opening steps it a tile along its closed face (or keeps it on
// its tile, see OWN_TILE_DOOR_IDS) and turns it to openFaces[closed face], closing puts it back.
function toggleDoubleDoorLeaf(record, openFaces, openId = resolveOpenedDoubleDoorId(record)) {
  const closedPose = record.currentFace === record.originalFace;
  const [dx, dy] = closedPose && !OWN_TILE_DOOR_IDS.has(record.originalId) ? COORD_OFFSETS[record.originalFace] : [0, 0];
  if (record.x === record.originalX && record.y === record.originalY) {
    record.x += dx;
    record.y += dy;
  } else {
    record.x = record.originalX;
    record.y = record.originalY;
  }
  record.currentId = record.currentId === record.originalId ? openId : record.originalId;
  record.currentFace = closedPose ? openFaces[record.originalFace] : record.originalFace;
}

function resolveDoubleDoorPair(clicked) {
  const specialPartnerIds = SPECIAL_DOUBLE_DOOR_PARTNER_IDS_BY_ID.get(clicked.currentId);
  if (specialPartnerIds) {
    for (const [dx, dy] of COORD_OFFSETS) {
      const candidateX = clicked.x + dx;
      const candidateY = clicked.y + dy;
      for (const partnerId of specialPartnerIds) {
        const partner = findDoubleDoorRecord(partnerId, candidateX, candidateY, clicked.z, clicked.privateArea);
        if (!partner) {
          continue;
        }
        // The cache places these pairs in both leaf orders (1728 west of 1727 on some
        // walls), so the left leaf comes from the closed layout, never from the id.
        // Closed positions keep this right while the leaves are swung open too.
        const [leftDx, leftDy] = LEFT_LEAF_OFFSETS[clicked.originalFace];
        const partnerIsLeft = partner.originalX - clicked.originalX === leftDx &&
          partner.originalY - clicked.originalY === leftDy;
        return partnerIsLeft ? [partner, clicked] : [clicked, partner];
      }
    }
  }

  const { currentId: id, x, y, z, originalFace } = clicked;
  const [dx, dy, idDelta] = LEFT_LEAF_OFFSETS[originalFace];
  const left = findDoubleDoorRecord(id + idDelta, x + dx, y + dy, z, clicked.privateArea);
  if (left) return [left, clicked];
  const right = findDoubleDoorRecord(id - idDelta, x - dx, y - dy, z, clicked.privateArea);
  return right ? [clicked, right] : null;
}

function handleDoubleDoor(player, object, objectId, location) {
  const x = location?.getX?.() ?? location?.x;
  const y = location?.getY?.() ?? location?.y;
  const z = location?.getZ?.() ?? location?.z ?? 0;
  const privateArea = player?.getPrivateArea?.() ?? null;
  const recordCount = RUNTIME_DOUBLE_DOOR_RECORDS.length;
  const clickedDoor = findDoubleDoorRecord(objectId, x, y, z, privateArea)
    ?? ensureDynamicDoubleDoorRecords(object, objectId, location, privateArea)?.[0];
  if (!clickedDoor) {
    return false;
  }

  const pair = resolveDoubleDoorPair(clickedDoor);
  if (!pair) {
    // No partner on its left or right after all: drop the records this click made.
    forgetDoubleDoorRecords(RUNTIME_DOUBLE_DOOR_RECORDS.slice(recordCount));
    return false;
  }

  const previousObjects = pair.map((record) => doubleDoorRecordToObject(record));

  const roleOpenIds = DOUBLE_DOOR_CLICKED_LEAF_OPEN_IDS.get(clickedDoor.originalId);
  const openIdOf = (record) => roleOpenIds
    ? (record === clickedDoor ? roleOpenIds.clicked : roleOpenIds.partner)
    : resolveOpenedDoubleDoorId(record);
  toggleDoubleDoorLeaf(pair[0], LEFT_LEAF_OPEN_FACES, openIdOf(pair[0]));
  toggleDoubleDoorLeaf(pair[1], RIGHT_LEAF_OPEN_FACES, openIdOf(pair[1]));

  const currentObjects = pair.map((record) => doubleDoorRecordToObject(record));
  for (const previousObject of previousObjects) {
    core.ObjectManager.deregister(previousObject, true);
  }
  for (const currentObject of currentObjects) {
    core.ObjectManager.register(currentObject, true);
  }


  const anchorKey = buildDoubleDoorAnchorKey(pair);
  if (pair.some(isDoubleDoorOpen)) {
    rememberOpenObjects(anchorKey, previousObjects, currentObjects);
  } else {
    clearOpenDoor(anchorKey);
    if (privateArea) forgetDoubleDoorRecords(pair);
  }

  const opened = pair.some(isDoubleDoorOpen);
  const clickSounds = DOOR_CLICK_SOUNDS.get(pair[0].originalId) ?? DOOR_CLICK_SOUNDS.get(pair[1].originalId);
  const sound = (opened ? clickSounds?.open : clickSounds?.close) ?? doorSound(pair[0].originalId, opened);
  if (clickSounds?.areaRadius != null) {
    // On the clicked leaf's tile, heard by the players around it (the opener's private area only).
    core.Sounds.playAreaSound({
      soundId: sound.getId(), x, y, level: z, loops: 1, delay: sound.getDelay(),
      radius: clickSounds.areaRadius, source: player,
    });
  } else {
    core.Sounds.sendSound(player, sound);
  }

  return true;
}

/** Tile offsets past a wall loc's blocked edge, by face (0 west, 1 north, 2 east, 3 south). */
const PAST_EDGE = [[-1, 0], [0, 1], [1, 0], [0, -1]];

/** The cache's `<gameval>_open` loc for a closed loc, or null. */
function openLeafByName(closedId) {
  const name = core.CacheDefinitions.getLocNames().get(closedId);
  return name ? core.CacheDefinitions.getLocId(`${name}_open`) : null;
}

/** A PASS_THROUGH_FAMILIES door's gate at its own placement, or null. */
function familyGateAt(objectId, x, y, z, face) {
  const family = PASS_THROUGH_FAMILIES.get(objectId);
  if (!family || !Number.isInteger(face)) return null;
  const open = family.open ?? openLeafByName(objectId);
  if (open == null) return null;
  const f = face & 3, [dx, dy] = PAST_EDGE[f];
  return {
    closed: [[objectId, x, y, z, f]],
    opened: [[NAMELESS_DOOR_LEAF_IDS.INVISWALL, x, y, z, f], [open, x + dx, y + dy, z, (f + 1) & 3]],
    // The boundary crossed is the blocked edge: x for west, x + 1 for east, y + 1 for north, y for south.
    ...(f === 0 || f === 2 ? { crossX: f === 0 ? x : x + 1 } : { crossY: f === 1 ? y + 1 : y }),
    walkOver: true,
    operateBeforeMovement: family.operateBeforeMovement === true,
    closeTicks: family.closeTicks,
    openSoundId: family.openSoundId,
  };
}

function passThroughGateAt(objectId, x, y, z) {
  return PASS_THROUGH_GATES.find((gate) =>
    [...gate.closed, ...gate.opened].some(([id, gx, gy, gz]) => id === objectId && gx === x && gy === y && gz === z)) ?? null;
}

/** Gates moved into an instanced copy, by gate and offset, so a copy's gate keeps one identity while it plays. */
const COPIED_GATES = new WeakMap();

/**
 * A PASS_THROUGH_GATES entry inside an unrotated instanced copy of its map (a quest scene's copy, whose area answers
 * `toSource(location)`): the copy's tile is looked up at the source tile it stands for, and the gate comes back moved
 * by the copy's offset. Only gates placed by their rows and a crossX/crossY line move; the ones with other geometry
 * (crossBetween, crossDiagonal, a crossDelay of the opener's tile) stay on the real map.
 */
function passThroughGateIn(objectId, x, y, z, privateArea) {
  const direct = passThroughGateAt(objectId, x, y, z);
  if (direct || typeof privateArea?.toSource !== "function" || privateArea.contains?.(cloneLocation(x, y, z)) !== true) return direct;
  const source = privateArea.toSource(cloneLocation(x, y, z));
  const dx = x - source.getX(), dy = y - source.getY();
  if ((dx === 0 && dy === 0) || source.getZ() !== z) return null;
  const gate = passThroughGateAt(objectId, source.getX(), source.getY(), z);
  if (!gate || gate.crossBetween || gate.crossDiagonal || gate.crossRows || typeof gate.crossDelay === "function") return null;
  const byOffset = COPIED_GATES.get(gate) ?? new Map();
  COPIED_GATES.set(gate, byOffset);
  const key = `${dx},${dy}`;
  if (!byOffset.has(key)) {
    const move = ([id, gx, gy, ...rest]) => [id, gx + dx, gy + dy, ...rest];
    byOffset.set(key, Object.freeze({
      ...gate,
      closed: gate.closed.map(move),
      opened: gate.opened.map(move),
      ...(gate.openedByLeaf ? { openedByLeaf: gate.openedByLeaf.map((leaves) => leaves.map(move)) } : {}),
      ...(gate.crossX != null ? { crossX: gate.crossX + dx } : {}),
      ...(gate.crossY != null ? { crossY: gate.crossY + dy } : {}),
    }));
  }
  return byOffset.get(key);
}

function wallLoc([id, x, y, z, face, shape = 0], privateArea) {
  return new core.GameObject(id, cloneLocation(x, y, z), shape, face, privateArea);
}

function swapLocs(remove, add, privateArea) {
  for (const leaf of remove) core.ObjectManager.deregister(wallLoc(leaf, privateArea), true);
  for (const leaf of add) core.ObjectManager.register(wallLoc(leaf, privateArea), true);
}

const GATE_WALK_ANIMATION = 819;

/** A thick gate whose tiles the map blocks: carry the player across it, on their own row, in both directions. */
function carryAcrossGate(player, gate, y, z) {
  const [low, high] = gate.crossBetween;
  const here = player.getLocation();
  // A single-row gate crosses on that row whatever the clicked leaf's own y is: once the gate is
  // open the leaf has swung off the passage, and following its y carried the opener along the fence.
  const row = gate.crossRows.includes(here.getY()) ? here.getY()
    : gate.crossRows.length === 1 ? gate.crossRows[0] : y;
  // A diagonal gate's two sides are not the two halves of x: a player standing north of the leaf
  // shares its x, so the gate says which side is which.
  const eastward = gate.eastwardFrom ? gate.eastwardFrom(here) : here.getX() < (low + high) / 2;
  const from = cloneLocation(eastward ? low : high, row, z);
  if (Math.abs(here.getX() - from.getX()) > 1 || Math.abs(here.getY() - from.getY()) > 1) return;
  if (!here.equals(from)) player.moveTo(from.clone());
  const span = high - low;
  core.TaskManager.submit(landing(new core.ForceMovementTask(player, span,
    new core.ForceMovement(from.clone(), new core.Location(eastward ? span : -span, 0, 0), 0, 30 * span,
      eastward ? 1 : 3, GATE_WALK_ANIMATION)), player));
}

/**
 * A gate that keeps a collision blocker on its doorway while open: the opener, standing on the tile beside
 * it, is carried the one tile over (forced movement ignores the blocker); nobody else can walk across.
 */
function carryOneTile(player, gate, x, y, z) {
  const here = player.getLocation();
  const acrossX = gate.crossX != null;
  if (acrossX ? here.getY() !== y : here.getX() !== x) return;
  const cross = acrossX ? gate.crossX : gate.crossY;
  const position = acrossX ? here.getX() : here.getY();
  const delta = (position < cross ? cross : cross - 1) - position;
  if (Math.abs(delta) !== 1) return;
  const direction = acrossX ? (delta > 0 ? 1 : 3) : (delta > 0 ? 0 : 2);
  const task = landing(new core.ForceMovementTask(player, 1,
    new core.ForceMovement(cloneLocation(here.getX(), here.getY(), z),
      new core.Location(acrossX ? delta : 0, acrossX ? 0 : delta, 0), 0, 30, direction, GATE_WALK_ANIMATION)), player);
  if (gate.guardCarry) {
    const start = here.clone(), area = player.getArea(), privateArea = player.getPrivateArea();
    const teleportSerial = player.getTeleportSerial();
    const execute = task.execute.bind(task);
    task.execute = () => {
      if (!player.isRegistered() || player.getHitpoints() <= 0 || player.getArea() !== area
        || player.getPrivateArea() !== privateArea || player.getTeleportSerial() !== teleportSerial
        || !player.getLocation().equals(start)) { task.stop(); return; }
      execute();
    };
  }
  // The anchor's separate close task still owns shared restoration if this actor cancels.
  core.TaskManager.submit(task);
}

/** Players walking over a walkOver gate's blocker, with whether they had the flag before. */
const WALKING_OVER = new WeakMap();

function endWalkOver(player, token) {
  const state = WALKING_OVER.get(player);
  if (token && state?.token !== token) return;
  const previous = state ? state.previous : player.getAttribute(WALK_OVER_ATTRIBUTE);
  if (!state && typeof previous !== "boolean") return;
  WALKING_OVER.delete(player);
  state?.task.stop();
  player.setAttribute(WALK_OVER_ATTRIBUTE, null);
  if (previous === false) player.removeFlag?.(IGNORE_CLIPPING_FLAG);
}

function settleWalkOver({ player }) {
  endWalkOver(player);
}

/**
 * A gate that keeps a blocker on its doorway while open, crossed with an ordinary walk: the opener's
 * one step ignores clipping and the flag ends once they are across (at most WALK_OVER_MAX_TICKS),
 * so the blocker stops everyone else and no forced movement is sent.
 */
function walkOverGate(player, destination, doorLocation = null, strict = false) {
  const queue = player.getMovementQueue();
  const here = player.getLocation();
  // A strictCrossing gate takes only a one-tile step the opener can make now; other walk-over
  // gates keep their own reach and mobility rules (a cage gate crossed from two tiles off).
  if (strict && (!queue.getMobility?.().canMove() || here.getZ() !== destination.getZ() ||
    Math.abs(here.getX() - destination.getX()) + Math.abs(here.getY() - destination.getY()) !== 1)) return false;
  endWalkOver(player);
  const token = {};
  const previous = player.hasFlag?.(IGNORE_CLIPPING_FLAG) === true;
  const task = new core.Task(1, false);
  WALKING_OVER.set(player, { token, previous, task });
  // An autosave during the borrowed step must be recoverable without clearing unrelated flags.
  player.setAttribute(WALK_OVER_ATTRIBUTE, previous);
  player.setFlag?.(IGNORE_CLIPPING_FLAG, true);
  queue.reset();
  queue.addSteps(destination);
  if (strict && (queue.size?.() ?? 0) !== 1) {
    endWalkOver(player, token);
    return false;
  }
  // The capture has no face mask on the crossing itself. On a westward crossing, turn back toward
  // the doorway on the following tick only if the player is still on the crossed-to tile.
  if (doorLocation) {
    player.setPositionToFace(null);
    if (destination.getX() !== doorLocation.getX() || destination.getY() !== doorLocation.getY()) {
      const face = new core.Task(1, false);
      face.execute = () => {
        face.stop();
        const current = player.getLocation();
        if (player.isRegistered?.() !== false && current.getX() === destination.getX() &&
          current.getY() === destination.getY() && current.getZ() === destination.getZ()) {
          player.forcePositionToFace(doorLocation.clone());
        }
      };
      core.TaskManager.submit(face);
    }
  }
  let ticks = WALK_OVER_MAX_TICKS;
  task.execute = () => {
    if (WALKING_OVER.get(player)?.token !== token) { task.stop(); return; }
    const here = player.getLocation();
    const across = here.getX() === destination.getX() && here.getY() === destination.getY();
    if (!player.isRegistered() || player.getHitpoints() <= 0
      || across || --ticks <= 0 || (queue.size?.() ?? 0) === 0) {
      endWalkOver(player, token);
    }
  };
  core.TaskManager.submit(task);
  return true;
}

/**
 * A diagonal door crossed corner to corner (the Ranging Guild's): the opener, on the corner tile on
 * their side, moves the two tiles across in one tick as an ordinary move at walk speed (1003245: a
 * player-info walk, no exact_move), over the door tile whose wall the map keeps. False when they are
 * not on that corner.
 */
function carryAcrossDiagonal(player, gate, z) {
  const here = player.getLocation();
  const entering = gate.eastwardFrom(here);
  const [fromX, fromY] = entering ? gate.crossDiagonal.outside : gate.crossDiagonal.inside;
  if (here.getZ() !== z || here.getX() !== fromX || here.getY() !== fromY) return false;
  const [toX, toY] = entering ? gate.crossDiagonal.inside : gate.crossDiagonal.outside;
  const dx = Math.sign(toX - fromX), dy = Math.sign(toY - fromY);
  player.getMovementQueue().reset();
  // Two steps in one tick, sent as a run step with the temporary move speed set to walk, the way the
  // agility runner takes its walk steps (ObstacleRunner.Agility stepTowards).
  player.setLocation(cloneLocation(fromX + dx, fromY + dy, z));
  player.setWalkingDirection(core.Direction.fromDeltas(dx, dy));
  player.setLocation(cloneLocation(toX, toY, z));
  player.setRunningDirection(core.Direction.fromDeltas(dx, dy));
  player.getMovementQueue().handleRegionChange?.();
  player.setTemporaryMovementType?.(1);
  return true;
}

/** The diagonal's corner tile on the opener's side; null when they are not on it or beside it. */
function standTileOnDiagonal(player, gate, z) {
  const here = player.getLocation();
  if (here.getZ() !== z) return null;
  const [fromX, fromY] = gate.eastwardFrom(here) ? gate.crossDiagonal.outside : gate.crossDiagonal.inside;
  if (Math.abs(here.getX() - fromX) > 1 || Math.abs(here.getY() - fromY) > 1) return null;
  return cloneLocation(fromX, fromY, z);
}

/** The player crosses on the clicked row or column, from whichever side they stand on. */
function stepThroughGate(player, gate, x, y, z) {
  if (gate.crossDiagonal) return carryAcrossDiagonal(player, gate, z);
  if (gate.crossBetween) {
    carryAcrossGate(player, gate, y, z);
    return true;
  }
  if (gate.carry) {
    carryOneTile(player, gate, x, y, z);
    return true;
  }
  const destination = gate.crossX != null
    ? cloneLocation(player.getLocation().getX() < gate.crossX ? gate.crossX : gate.crossX - 1, y, z)
    : cloneLocation(x, player.getLocation().getY() < gate.crossY ? gate.crossY : gate.crossY - 1, z);
  if (gate.walkOver) {
    return walkOverGate(player, destination, gate.faceTowardDoorOnCross ? cloneLocation(x, y, z) : null,
      gate.strictCrossing === true);
  }
  const queue = player.getMovementQueue();
  queue.reset();
  queue.addSteps(destination);
  return true;
}

/** The leaves a click on the closed leaf at x, y opens the gate onto. */
function openedLeaves(gate, x, y) {
  const clicked = gate.closed.findIndex(([, leafX, leafY]) => leafX === x && leafY === y);
  return gate.openedByLeaf?.[clicked] ?? gate.opened;
}

/** Opens a pass-through gate, steps the player across it and shuts it again (see PASS_THROUGH_GATES). */
function handlePassThroughGate(player, objectId, location, object = null, outcome = null) {
  const x = location?.getX?.() ?? location?.x;
  const y = location?.getY?.() ?? location?.y;
  const z = location?.getZ?.() ?? location?.z ?? 0;
  const privateArea = player.getPrivateArea?.() ?? null;
  const gate = passThroughGateIn(objectId, x, y, z, privateArea) ?? familyGateAt(objectId, x, y, z, object?.getFace?.());
  if (!gate) return false;
  const anchorKey = doorStateKey(`pass-through:${gate.closed[0].slice(1).join(",")}`, privateArea);
  // Someone else's opening: step through it while it stands open.
  if (OPEN_PASS_THROUGH_GATES.has(anchorKey)) {
    const accepted = stepThroughGate(player, gate, x, y, z);
    if (outcome) outcome.crossingAccepted = accepted;
    return true;
  }
  if (PENDING_PASS_THROUGH_GATES.has(anchorKey)) {
    if (outcome) outcome.crossingAccepted = false;
    return true;
  }

  // Captured: the opening sound only; the gate shuts silently (1636, 1663, 3220). A strictCrossing
  // gate waits until its crossing step is accepted, so a frozen or held opener opens nothing.
  const sendOpenSound = () => {
    if (gate.silent) return;
    core.Sounds.sendSound(player, gate.openSoundId == null ? core.Sound.GATE_OPEN : new core.Sound(gate.openSoundId, 1, 0, 0));
    // `delayedSound` [id, cycles]: a second synth sent with the opening one, delayed (Bea's gate's gate_close).
    if (gate.delayedSound) core.Sounds.sendSound(player, new core.Sound(gate.delayedSound[0], 1, gate.delayedSound[1], 0));
  };
  // standOnRow: an opener beside the wall's end (in reach, off the clicked row) first steps onto the
  // clicked leaf's tile on their side, so the crossing is straight along the row. The step is queued
  // on the next tick (the interaction runs after this turn's movement) and the gate's hold starts with it.
  // crossDiagonal: the same, onto the diagonal's corner tile on their side (1003245).
  const stand = gate.standOnRow ? standTileOnRow(player, gate, y, z)
    : gate.crossDiagonal ? standTileOnDiagonal(player, gate, z) : null;
  if ((gate.standOnRow || gate.crossDiagonal) && !stand) return true;
  const crossDelay = typeof gate.crossDelay === "function" ? gate.crossDelay(stand ?? player.getLocation()) : gate.crossDelay;
  const open = () => openPassThroughGate(player, gate, x, y, z, privateArea, anchorKey);
  if (stand && !player.getLocation().equals(stand)) {
    PENDING_PASS_THROUGH_GATES.add(anchorKey);
    STAND_STEPPING.add(player);
    const from = player.getLocation().clone();
    const step = new core.Task(1, false);
    step.execute = () => {
      step.stop();
      PENDING_PASS_THROUGH_GATES.delete(anchorKey);
      // An opener who was moved off, logged out or died meanwhile leaves the gate shut.
      if (player.isRegistered?.() === false || player.getHitpoints?.() === 0 || !player.getLocation().equals(from)) {
        STAND_STEPPING.delete(player);
        return;
      }
      const queue = player.getMovementQueue();
      queue.reset();
      queue.addSteps(stand.clone());
      // With a hold the sound is on arrival (east side of the odd looking wall); without one, with the swap.
      if (crossDelay) sendOpenSound();
      holdForPassThroughGate(player, gate, z, anchorKey, crossDelay || 1, stand,
        crossDelay ? open : () => { if (open()) sendOpenSound(); });
    };
    core.TaskManager.submit(step);
    if (outcome) outcome.crossingAccepted = false;
    return true;
  }
  if (gate.crossDiagonal && !crossDelay) {
    // Already on the corner: they cross a tick later, the sound with the swap. Ours: 1003245 always
    // stepped onto the corner first, crossing the tick after that step.
    holdForPassThroughGate(player, gate, z, anchorKey, 1, stand, () => { if (open()) sendOpenSound(); });
    if (outcome) outcome.crossingAccepted = false;
    return true;
  }
  if (!gate.strictCrossing || crossDelay) sendOpenSound();
  if (crossDelay) {
    holdForPassThroughGate(player, gate, z, anchorKey, crossDelay, stand, open);
    if (outcome) outcome.crossingAccepted = false;
    return true;
  }
  const opened = openPassThroughGate(player, gate, x, y, z, privateArea, anchorKey);
  if (outcome) outcome.crossingAccepted = opened;
  if (opened && gate.strictCrossing) sendOpenSound();
  return true;
}

/** "player:world-input": a standOnRow opener's routing clicks during the stand step are ignored. */
function holdStandStepInput(event) {
  const packet = event?.packet;
  if (!event?.player || !STAND_STEPPING.has(event.player)) return;
  // The web client sends every item-on-world click as inventory_use_on with a target kind; item-on-item still runs.
  if (STEP_REPLACING_INPUT.has(packet?.type) || (packet?.type === "inventory_use_on" && packet.target?.kind !== "inventory")) {
    event.handled = true;
  }
}

/**
 * Holds the opener still (on the diagonal's corner tile) for `ticks`, then runs `open`. With a `stand`
 * tile (standOnRow) the opener's one queued step onto it is taken first and the hold starts there. An
 * opener who is not on that tile, or without one not where the hold began, when it ends (a teleport) leaves the gate shut.
 */
function holdForPassThroughGate(player, gate, z, anchorKey, ticks, stand, open) {
  PENDING_PASS_THROUGH_GATES.add(anchorKey);
  const heldAt = stand ?? player.getLocation().clone();
  const queue = player.getMovementQueue();
  const wasBlocked = queue.isMovementBlocked() === true;
  const stepping = stand != null && !player.getLocation().equals(stand);
  let generation = null;
  const block = () => {
    queue.reset();
    queue.setBlockMovement(true);
    // Released only while the hold is still ours (MovementQueue.getBlockMovementGeneration).
    generation = queue.getBlockMovementGeneration();
  };
  // The step onto the stand tile is taken in this turn's movement; the hold begins on the next tick.
  if (stepping && ticks > 1) {
    const settle = new core.Task(1, false);
    settle.execute = () => { settle.stop(); STAND_STEPPING.delete(player); block(); };
    core.TaskManager.submit(settle);
  } else if (!stepping) {
    block();
  }
  const hold = new core.Task(ticks, false);
  hold.execute = () => {
    hold.stop();
    PENDING_PASS_THROUGH_GATES.delete(anchorKey);
    STAND_STEPPING.delete(player);
    if (generation != null && !wasBlocked && queue.getBlockMovementGeneration() === generation) queue.setBlockMovement(false);
    // An opener who logged out (or died) while held, or never reached the stand tile, leaves it shut.
    if (player.isRegistered?.() === false || player.getHitpoints?.() === 0) return;
    if (!player.getLocation().equals(heldAt)) return;
    open();
  };
  core.TaskManager.submit(hold);
}

/**
 * The clicked leaf's tile on the opener's side of a crossX gate, or null when the opener is not on it
 * or one orthogonal step from it on that side.
 */
function standTileOnRow(player, gate, y, z) {
  const here = player.getLocation();
  if (gate.crossX == null || here.getZ() !== z) return null;
  const standX = here.getX() < gate.crossX ? gate.crossX - 1 : gate.crossX;
  const steps = Math.abs(here.getX() - standX) + Math.abs(here.getY() - y);
  return steps <= 1 ? cloneLocation(standX, y, z) : null;
}

/** Swaps the gate open, steps the player across and shuts it `closeTicks` later. */
function openPassThroughGate(player, gate, x, y, z, privateArea, anchorKey) {
  // A strictCrossing gate opens only once its crossing step is accepted.
  if (gate.strictCrossing && !stepThroughGate(player, gate, x, y, z)) return false;
  const opened = openedLeaves(gate, x, y);
  swapLocs(gate.closed, opened, privateArea);
  OPEN_PASS_THROUGH_GATES.add(anchorKey);
  if (!gate.strictCrossing) stepThroughGate(player, gate, x, y, z);

  const task = new core.Task(gate.closeTicks, anchorKey);
  task.execute = () => {
    task.stop();
    OPEN_PASS_THROUGH_GATES.delete(anchorKey);
    if (privateArea?.isDestroyed?.()) return;
    swapLocs(opened, gate.closed, privateArea);
    // `closeSoundId`: a gate whose closing has its own sound (the strange wall's strangedoor_close).
    if (gate.closeSoundId != null) core.Sounds.sendSound(player, new core.Sound(gate.closeSoundId, 1, 0, 0));
  };
  core.TaskManager.submit(task);
  return true;
}

function toggleDoor({ player, object, objectId, definition, location, clickType }) {
  if (!player || !object || !location) return false;
  if (DORGESH_CITY_DOOR_IDS.has(objectId) || DORGESH_CITY_DOOR_IDS.has(definition?.id)) return false;
  // The members' gate at its two ordinary placements (2935,3450-3451 and 2816,3182-3183) is
  // members-only: on a free world the generic border-object refusal in FreeToPlay is not enough
  // here (at 2816 every neighbouring tile is free land, so it does not fire), so refuse explicitly
  // with its line. The Edgeville Dungeon placement keeps its own warning flow.
  const gateX = location.getX?.() ?? location.x;
  const gateY = location.getY?.() ?? location.y;
  if ((objectId === 1727 || objectId === 1728)
    && core.WorldDefinition?.isMembersWorld?.() === false
    && ((gateX === 2935 && (gateY === 3450 || gateY === 3451))
      || (gateX === 2816 && (gateY === 3182 || gateY === 3183)))) {
    player.sendMessage("You need to be on a members' world to go through here.");
    return true;
  }
  const request = { player, object, objectId, definition, location, clickType, handled: false };
  api.emitCustomEvent("door:toggle", request);
  if (request.handled) return true;
  if (handlePassThroughGate(player, objectId, location, object)) return true;
  if (handleCompositeDoor(player, object, objectId)) return true;
  if (handleWoodenGate(player, object, objectId, location)) return true;
  if (handleDoubleDoor(player, object, objectId, location)) return true;
  return handleMappedDoor(player, object, definition?.id ?? objectId, location);
}

/** Push on a wall that is a PASS_THROUGH_GATES entry; any other pushed wall falls through. */
function pushPassThroughWall({ player, object, objectId, location }) {
  if (!player || !object || !location) return false;
  return handlePassThroughGate(player, objectId, location, object);
}

/** Key-on-object and other content request an Open, never toggle an open door shut. */
function requestDoorOpen(event) {
  if (event.handled || !event.player || !event.object) return;
  const objectId = event.object.getId();
  const location = event.object.getLocation();
  const definition = core.ObjectDefinition.forPlayer(objectId, event.player) ?? event.object.getDefinition();
  // A pass-through gate may have no "Open" of its own (the troll prison door is "Unlock").
  const gateOutcome = {};
  const gate = passThroughGateAt(objectId, location.getX(), location.getY(), location.getZ());
  const ownArea = event.object.getPrivateArea?.() ?? null;
  if (gate?.holdOpenOnRequest && ownArea) {
    // A scene staging the door in its own area: it walks its actors through, and the area takes the leaves with it.
    // Without the leaf that fills the doorway while a player is carried through: it would block the actors' way.
    swapLocs(gate.closed, gate.opened.filter(([id]) => id !== NAMELESS_DOOR_LEAF_IDS.INVISWALL), ownArea);
    core.Sounds.sendSound(event.player, new core.Sound(gate.openSoundId, 1, 0, 0));
    event.handled = true;
    return;
  }
  if (handlePassThroughGate(event.player, objectId, location, event.object, gateOutcome)) {
    event.handled = true;
    event.crossingAccepted = gateOutcome.crossingAccepted;
    return;
  }
  const area = event.player.getPrivateArea?.() ?? null;
  const existing = [...OPEN_OBJECT_STATES.values()].some(state => state.current?.some(snapshot =>
    snapshot.id === objectId && locationKey(snapshot.location) === locationKey(location)
    && (snapshot.privateArea ?? null) === area));
  if (existing) {
    event.handled = true;
    return;
  }
  const clickType = (definition?.getInteractions?.() ?? []).findIndex(action => action?.toLowerCase() === "open") + 1;
  if (clickType < 1) return;
  event.handled = toggleDoor({ player: event.player, object: event.object, objectId, definition,
    location: { x: location.getX(), y: location.getY(), z: location.getZ() }, clickType });
}

// Read the shared world's current leaves without changing the door or its auto-close timer.
function readDoorState(event) {
  const requested = event.objects ?? [];
  const current = new Set(requested);
  for (const state of OPEN_OBJECT_STATES.values()) {
    if (state.closed[0]?.privateArea) continue;
    const replaced = requested.filter(object => state.closed.some(snapshot =>
      (object.getPrivateArea() ?? null) === (snapshot.privateArea ?? null) &&
      object.getId() === snapshot.id && object.getType() === snapshot.type && object.getFace() === snapshot.face &&
      locationKey(object.getLocation()) === locationKey(snapshot.location)));
    if (!replaced.length) continue;
    for (const object of replaced) current.delete(object);
    for (const snapshot of state.current) current.add(objectFromSnapshot(snapshot));
  }
  event.objects = [...current];
}

const DIAGONAL_DOOR_APPROACHES = new WeakMap();

function routeWallDoor(event) {
  DIAGONAL_DOOR_APPROACHES.delete(event.player);
  const name = event.definition?.getName?.() ?? "";
  if (!DOOR_NAMES.has(name) && !/\b(?:doors?|doorway|gates?)\b/i.test(name)) return;
  if (event.object?.getType?.() === 9) {
    DIAGONAL_DOOR_APPROACHES.set(event.player, { object: event.object, area: event.player.getPrivateArea?.() ?? null, source: { ...event.sourceLocation } });
    return;
  }
  if (event.object?.getType?.() !== 0) return;
  // A closed straight wall door is used across its face, never from either end of the wall.
  // An open leaf stands across the doorway instead, and the tile inside the doorway is at its
  // end, so it keeps ordinary wall reach: closing it from inside doesn't walk the player out.
  if (isOpenLeaf(event.definition)) return;
  // An open leaf of a pass-through gate keeps its Open option (it takes the click that carries the
  // player across) but stands beside the doorway like any open leaf, so it keeps ordinary wall reach.
  if (isPassThroughOpenLeaf(event.object)) return;
  event.blockAccessFlags = (event.blockAccessFlags ?? 0) | 0x5;
  const at = event.object.getLocation();
  const gate = passThroughGateAt(event.objectId, at.getX(), at.getY(), at.getZ())
    ?? familyGateAt(event.objectId, at.getX(), at.getY(), at.getZ(), event.object.getFace?.());
  if (event.clickType === 1 && gate?.operateBeforeMovement === true) {
    event.operateBeforeMovement = true;
    event.operateBeforeMovementApproachDelay = gate.operateBeforeMovementApproachDelay;
    event.deferInitialFaceUntilApproachDelay = gate.deferInitialFaceUntilApproachDelay === true;
  }
}

function isPassThroughOpenLeaf(object) {
  const at = object?.getLocation?.();
  if (!at) return false;
  return PASS_THROUGH_GATES.some((gate) => gate.opened.some(([id, x, y, z]) =>
    id === object.getId() && x === at.getX() && y === at.getY() && z === at.getZ()));
}

function isOpenLeaf(definition) {
  const actions = definition?.getInteractions?.();
  return hasAction(actions, "close") && !hasAction(actions, "open");
}

// Lletya's elf treegate (elf_village_treegate 8742, Pass): two scenery leaves at 2305,3191 (face 0)
// and 2305,3195 (face 2) stay in place and animate. Live (rsprox 2968 rev 230 click t26 beside the
// gate; rsprox 2972 rev 230 clicks t22083/t22769; rsprox 1103 rev 237 click t1382 on the north leaf):
// the approach is routed to the stand tile on the clicked leaf's side — row 3194 for the south
// leaf, row 3195 for the north leaf, on the player's side of the gate line. On the opening tick
// both leaves play treegate_open (2315) and synth 93 plays twice; the next tick the player glides
// straight across on that row to the opposite stand tile (exactmove start 30, end 100 cycles, with
// a loc_merge on the clicked leaf); four ticks after opening the other leaf plays
// treegate_close (2313) with synth 92.
const TREEGATE_ID = 8742;
const TREEGATE_LEAVES = Object.freeze([[2305, 3191, 0], [2305, 3195, 2]]);
const TREEGATE_OPEN_ANIM = 2315;
const TREEGATE_CLOSE_ANIM = 2313;
const TREEGATE_OPEN_SOUND = 93;
const TREEGATE_CLOSE_SOUND = 92;
const TREEGATE_CLOSE_TICKS = 4;
const treegatesBusy = new WeakSet();

/** The stand row for a clicked treegate leaf: the south leaf is used from row 3194, the north from 3195. */
function treegateStandRow(leafY) {
  return leafY === 3195 ? 3195 : 3194;
}

/** Pass clicks walk to the stand tile on the player's side before the gate opens (2972 t22083-22088). */
function routeTreegate(event) {
  if (event.objectId !== TREEGATE_ID || event.clickType !== 1) return;
  const at = event.object?.getLocation?.();
  if (!at || at.getZ() !== 0 || !TREEGATE_LEAVES.some(([x, y]) => x === at.getX() && y === at.getY())) return;
  const here = event.player.getLocation();
  if (here.getZ() !== 0) return;
  event.destination = { x: here.getX() <= 2305 ? 2304 : 2306, y: treegateStandRow(at.getY()), z: 0 };
}

function passTreegate({ player, object, objectId }) {
  if (objectId !== TREEGATE_ID || !player || !object || treegatesBusy.has(player)) return false;
  // Only the two Lletya placements: the same loc id also stands in Burning Lletya, whose quest
  // exit owns that gate.
  const clickedAt = object.getLocation();
  if (clickedAt.getZ() !== 0 || !TREEGATE_LEAVES.some(([x, y]) => x === clickedAt.getX() && y === clickedAt.getY())) return false;
  const clickedY = clickedAt.getY();
  const standRow = treegateStandRow(clickedY);
  const here = player.getLocation();
  if (here.getZ() !== 0 || here.getY() !== standRow || (here.getX() !== 2304 && here.getX() !== 2306)) return false;
  const eastward = here.getX() === 2304;
  const destination = new core.Location(eastward ? 2306 : 2304, standRow, 0);
  treegatesBusy.add(player);
  const sender = player.getPacketSender();
  const leaves = TREEGATE_LEAVES
    .map(([x, y]) => core.MapObjects.get(TREEGATE_ID, new core.Location(x, y, 0), null))
    .filter(Boolean);
  for (const leaf of leaves) sender.sendObjectAnimation(leaf, new core.Animation(TREEGATE_OPEN_ANIM));
  sender.sendSound(TREEGATE_OPEN_SOUND, 1, 0);
  sender.sendSound(TREEGATE_OPEN_SOUND, 1, 0);

  const from = here.clone();
  const there = staying(player);
  const glide = new core.Task(1, false);
  glide.execute = () => {
    glide.stop();
    if (player.isRegistered?.() === false || !there() || !player.getLocation().equals(from)) {
      treegatesBusy.delete(player);
      return;
    }
    const fm = new core.ForceMovement(from.clone(),
      new core.Location(destination.getX() - from.getX(), 0, 0), 30, 100, eastward ? 1 : 3, -1);
    player.setForceMovement(fm);
    player.moveTo(destination.clone());
    player.mergeObject(object, 30, 100, eastward
      ? { minX: -1, minZ: 0, maxX: 1, maxZ: 3 }
      : { minX: 1, minZ: 0, maxX: -1, maxZ: 3 });
    // Release the gate's own forced movement once its packet has gone out, so the player can
    // walk again; another movement that has since taken over is left alone.
    const release = new core.Task(1, false);
    release.execute = () => {
      release.stop();
      if (player.getForceMovement?.() === fm) player.setForceMovement(null);
    };
    core.TaskManager.submit(release);
  };
  core.TaskManager.submit(glide);

  const otherLeaf = leaves.find((leaf) => leaf.getLocation().getY() !== clickedY) ?? null;
  const shut = new core.Task(TREEGATE_CLOSE_TICKS, false);
  shut.execute = () => {
    shut.stop();
    treegatesBusy.delete(player);
    if (player.isRegistered?.() === false || !otherLeaf) return;
    sender.sendObjectAnimation(otherLeaf, new core.Animation(TREEGATE_CLOSE_ANIM));
    sender.sendSound(TREEGATE_CLOSE_SOUND, 1, 0);
  };
  core.TaskManager.submit(shut);
  return true;
}

function registerWallDoorRoutes() {
  // Explicit routes retain priority for objects whose usable tile differs from the wall edge.
  api.onObjectRoute(routeWallDoor);
  api.onObjectRoute(routeTreegate);
}

module.exports = {
  name: "Doors",
  description: "Opens and closes doors, gates and double doors, swapping between closed and open locs, with route handling and reapplied state on region load.",
  register: (pluginApi) => {
    api = pluginApi;
    core = pluginApi.core;
    defineDoorData(core);
    // Warm the door catalog at startup. It scans every loc definition (~185ms for ~60k
    // objects); building it lazily on the first door click stalled a live game tick.
    getDoorCatalog();
    for (const name of DOOR_NAMES) {
      // Some gates (e.g. 60760/60763) expose "Release" instead of "Open".
      api.onObjectInteraction(name, { Open: toggleDoor, Close: toggleDoor, Release: toggleDoor });
    }
    // Pushed walls that are pass-through gates (Edgeville Dungeon's odd looking wall).
    api.onObjectInteraction("Odd looking wall", { Push: pushPassThroughWall });
    // Lletya's animated treegate (Pass, not Open): guarded to loc 8742 inside.
    api.onObjectInteraction("Tree", { Pass: passTreegate });
    api.onRegionLoaded(({ regionId }) => reapplyOpenDoorsForRegion(regionId));
    api.onServerStartup(registerWallDoorRoutes);
    api.onCustomEvent("player:world-input", holdStandStepInput);
    api.onCustomEvent("door:open", requestDoorOpen);
    api.onCustomEvent("door:state", readDoorState);
    api.persistAttribute(WALK_OVER_ATTRIBUTE, null);
    api.onPlayerLogout(settleWalkOver);
    api.onPlayerDeath(settleWalkOver);
    api.onPlayerLogin(settleWalkOver);
  },
  __internals: { OPEN_OBJECT_STATES, RUNTIME_DOUBLE_DOOR_RECORDS },
};
