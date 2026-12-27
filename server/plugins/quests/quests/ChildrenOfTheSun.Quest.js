/**
 * Children of the Sun (members).
 *
 * The words come from the "Children of the Sun" transcript page (OSRS Wiki). The
 * stage lives in varbit 9632 ("vmq1", varp 4075, bits 0-6):
 *   0 not started, 2 accepted Alina's invitation, 4 the delegation arrives,
 *   6 tailing the suspicious guard, 8 the guard entered the house (eavesdrop),
 *   10 report to Sergeant Tobyn, 12 marking the disguised bandits,
 *   14 the bandits arrested, 16 escorted to the palace roof, 18 in the
 *   bandit cell, 20 left the cell, 22 Itzla departs, 24 complete.
 * On completion varbit 9645 ("vmq1_questcomplete_type") is set to 2 and varbit
 * 9652 ("vmq2_first_travel", varp 4076, bits 9-11) is set to 1, matching the
 * live-game transition recorded for this quest. A later first trip (2 and above)
 * is left alone. Varbit 9646 ("vmq1_met_alina") is set on the first Alina/Noah
 * conversation.
 *
 * The ten 2-bit guard varbits 9633-9644 ("vmq1_guard_1..10") pick each post's
 * transform, as live sends them (RSProx 1637): 3 a plain guard (stage 10), 1 Mark
 * (from Tobyn's "Now get to it." at 12), 2 marked, 0 nobody. Live keeps stage 12
 * through the marks; the arrest after Tobyn checks four marks sets 14, the four
 * bandits go to 0 and the real six stay at 3; from 16 all are 0. The four bandits
 * posing as guards are the first four: outside Aris's tent (3208,3422), south-east
 * of Benny's news stand (3222,3430), the mace north-west of the east bank
 * (3244,3429) and the one leaning on Lowe's north wall (3237,3427). The other six
 * are real guards; marking any of them is what Tobyn's "incorrectly marked" branch
 * answers. The ten posts use the cache's plain 12670+3i, Mark 12668+3i and Unmark 12669+3i ids.
 *
 * The suspicious guard is the primary 12661 ("Guard" with the big bag); 12662
 * is the cache's visible sibling and has no transform. Alina/Noah are
 * 12644/12646, Sergeant Tobyn 12648 and Prince Itzla Arkan 12650.
 * The bandit house door is object 50048 at (3259,3400), claimed through the shared
 * Doors plugin's "door:toggle" event. The delegation, the guard's route and the
 * house scene are taken from live recordings (RSProx 1637, revision 226.1):
 * the delegation walks west into the square and stops in formation, the guard's
 * route is the captured one with its 15-tick stops, and the four bandits and
 * the bag guard are waiting inside the house while the player listens outside its window.
 * The eavesdrop starts on its own once the guard is in (the door is not clicked live).
 * Alina and Noah leave the square once the tail is done (stage 8).
 * Sergeant Tobyn stands in the square at stages 6-14 only and on the palace roof from 16 on, also after the quest,
 * with one of the bandits in the cell beside him: the cache's own transforms of 6780, 6781 and 6791 on varbit 9632.
 *
 * Scenes follow the capture's timing: a fade out (overlay 174) with controls and the
 * minimap off, the scene set two ticks later, the fade in two ticks after that, and
 * the transcript held meanwhile behind live's empty statement box. The arrest, the
 * escort and Itzla's exit are statement boxes over the fade, not game messages, and
 * the escort's box goes straight on to "Ah, nilsal, sergeant." on the roof. Scene
 * tracks unlock and play as live does: Children of the Sun (776) with the delegation,
 * Plots and Plans (774) with the tail and the eavesdrop, The Burning Sun (775) in the
 * cell; the area's track comes back when each scene ends. Speakers the Wiki labels by
 * description ("Bandit (woman)") get live's name ("Bandit") and chathead.
 *
 * Source: OSRS Wiki "Children of the Sun" page, quick guide and transcript; guard
 * varbit checkpoints, guard posts and the tail route cross-checked against cache
 * ids (NpcIdentifiers 12644-12697, ObjectIdentifiers.DOOR_695), the route walk
 * verified against the cache map/collision and RSProx 1637 (ticks 7743-8148).
 *
 * Rewards per the OSRS Wiki: 1 Quest point and access to Varlamore. No XP, no item.
 * Itzla's word is spelled "Kuaini" as the Wiki has it; live shows "Kuani".
 *
 * Gaps: the guard notices a player within one tile, or in his view while he looks back; both are recorded, how far he sees
 * is not. No public recording has a player who fell too far behind (14 tiles is the most any of them is). The delegation, guard, eavesdrop
 * and roof cell camera tracks use the captured coordinates and resets. A relog after
 * the cell (20) plays the interrogation from Itzla's "I think we got what we needed
 * there.", since the Wiki's "same as above" there has no target in the dump. All
 * Varrock quest NPCs are per-player owner-only spawns because none exist in npc-spawns.json.
 */
const { died } = require("../../world/Landing");
const CHATHEADS = require("../data/children-of-the-sun-chatheads.json");

module.exports = function registerChildrenOfTheSunQuest(api) {
  const { ActionDialogue, ChatTextLayout, ChatType, ItemIdentifiers, DialogueChainBuilder, StatementDialogue, Location, NpcIdentifiers, ObjectIdentifiers, PathFinder, RegionManager, GameObject, ObjectManager, MapObjects } = api.core;
  const { registerQuest, refreshQuestList, startTranscript } = require("../QuestRuntime");
  const { createQuestScenes, holdSceneClicks } = require("../QuestScenes");
  const Scenes = createQuestScenes(api);

  const PAGE = "Children of the Sun";
  const START_HOOK = "quest:children-of-the-sun:start";

  // Varp 4075 "vmq1" (scripts/lookup-gameval.ts varbit vmq1).
  const VARP_CHILDREN_OF_THE_SUN = 4075;
  const STAGE_VARBIT = 9632;
  const GUARD_VARBIT_IDS = [9633, 9634, 9635, 9636, 9637, 9640, 9641, 9642, 9643, 9644];
  const QUESTCOMPLETE_TYPE_VARBIT = 9645;
  const FIRST_TRAVEL_VARBIT = 9652; // vmq2_first_travel; 1 at completion, then 2+ on the trip
  const MET_ALINA_VARBIT = 9646;
  // Guard varbit values select the guard bases' transforms ([-1, Mark, Unmark, plain]):
  // RSProx 1637 sends 3 for all ten at stage 10, 1 for all at 12, 2 per mark, then 0 for the
  // arrested four and 3 for the real six at 14, and 0 for all ten at 16.
  const GUARD_HIDDEN_VALUE = 0;
  const GUARD_MARKABLE_VALUE = 1;
  const GUARD_MARKED_VALUE = 2;
  const GUARD_PLAIN_VALUE = 3;

  // Tracks the scenes unlock and play (RSProx 1637: ticks 7761, 7806 and 8102).
  const MUSIC_CHILDREN_OF_THE_SUN = 776;
  const MUSIC_PLOTS_AND_PLANS = 774;
  const MUSIC_THE_BURNING_SUN = 775;
  const COMPLETION_JINGLE = 152;
  const SONG_FADES = { fadeOutDelay: 0, fadeOutSpeed: 60, fadeInDelay: 60, fadeInSpeed: 0 };

  // Stage values (varbit 9632; the same even checkpoints the live quest uses).
  const STAGE_STARTED = 2;
  const STAGE_DELEGATION = 4;
  const STAGE_TAILING = 6;
  const STAGE_TAILED = 8;
  const STAGE_REPORT = 10;
  const STAGE_MARKING = 12;
  const STAGE_ARRESTED = 14; // live sets 14 at the arrest, not at the fourth mark (1637 tick 8076)
  const STAGE_ROOF = 16;
  const STAGE_CELL = 18;
  const STAGE_LEFT_CELL = 20;
  const STAGE_ITZLA_LEFT = 22;
  const STAGE_COMPLETE = 24;

  const MET_ALINA_ATTRIBUTE = "quest.children_of_the_sun.met-alina";
  const GUARDS_ATTRIBUTE = "quest.children_of_the_sun.guards";
  const TAIL_FAIL_ATTRIBUTE = "quest.children_of_the_sun.tail-fail";
  const SCHEMA_ATTRIBUTE = "children-of-the-sun:schema";
  const SCHEMA_VERSION = 2;
  const TAIL_FAIL_SPOTTED = 1;
  const TAIL_FAIL_FAR = 2;

  const ALINA_NPC_ID = NpcIdentifiers.ALINA; // 12644
  const NOAH_NPC_ID = NpcIdentifiers.NOAH; // 12646
  const TOBYN_NPC_ID = NpcIdentifiers.SERGEANT_TOBYN; // 12648
  const ITZLA_NPC_ID = NpcIdentifiers.PRINCE_ITZLA_ARKAN; // 12650
  const BAG_GUARD_NPC_ID = NpcIdentifiers.GUARD_185; // 12661 primary; 12662 is the visible sibling

  const ALINA_NPC_IDS = new Set([NpcIdentifiers.ALINA, NpcIdentifiers.ALINA_2]);
  const NOAH_NPC_IDS = new Set([NpcIdentifiers.NOAH, NpcIdentifiers.NOAH_2]);
  const TOBYN_NPC_IDS = new Set([NpcIdentifiers.SERGEANT_TOBYN, NpcIdentifiers.SERGEANT_TOBYN_2]);
  const ITZLA_NPC_IDS = new Set([
    NpcIdentifiers.PRINCE_ITZLA_ARKAN,
    NpcIdentifiers.PRINCE_ITZLA_ARKAN_2,
  ]);

  // Guard 1..10 Mark/Unmark ids from NpcIdentifiers (12668..12697).
  const GUARD_UNMARKED_IDS = [
    NpcIdentifiers.GUARD_187,
    NpcIdentifiers.GUARD_190,
    NpcIdentifiers.GUARD_193,
    NpcIdentifiers.GUARD_196,
    NpcIdentifiers.GUARD_199,
    NpcIdentifiers.GUARD_202,
    NpcIdentifiers.GUARD_205,
    NpcIdentifiers.GUARD_208,
    NpcIdentifiers.GUARD_211,
    NpcIdentifiers.GUARD_214,
  ];
  const GUARD_MARKED_IDS = [
    NpcIdentifiers.GUARD_188,
    NpcIdentifiers.GUARD_191,
    NpcIdentifiers.GUARD_194,
    NpcIdentifiers.GUARD_197,
    NpcIdentifiers.GUARD_200,
    NpcIdentifiers.GUARD_203,
    NpcIdentifiers.GUARD_206,
    NpcIdentifiers.GUARD_209,
    NpcIdentifiers.GUARD_212,
    NpcIdentifiers.GUARD_215,
  ];
  // The third transform of each guard: no option (before Tobyn's briefing, and the real six after the arrest).
  const GUARD_PLAIN_IDS = [
    NpcIdentifiers.GUARD_189,
    NpcIdentifiers.GUARD_192,
    NpcIdentifiers.GUARD_195,
    NpcIdentifiers.GUARD_198,
    NpcIdentifiers.GUARD_201,
    NpcIdentifiers.GUARD_204,
    NpcIdentifiers.GUARD_207,
    NpcIdentifiers.GUARD_210,
    NpcIdentifiers.GUARD_213,
    NpcIdentifiers.GUARD_216,
  ];
  const GUARD_MARKABLE_IDS = new Set([...GUARD_UNMARKED_IDS, ...GUARD_MARKED_IDS]);
  const CORRECT_GUARD_COUNT = 4;
  const GUARD_MARK_RANGE = 3;

  // Posts 1-4 are the disguised bandits, 5-10 the real guards. The first and the fourth stand still; each of the others
  // walks the five by five tiles round its post, in every recording in docs/quests/children-of-the-sun/README.md.
  const GUARD_WANDER = 2;
  const GUARD_POSTS = [
    { x: 3208, y: 3422, face: 4, wanderRadius: 0 }, // facing east (fd0123f7 t445)
    { x: 3222, y: 3430, face: 7, wanderRadius: GUARD_WANDER },
    { x: 3244, y: 3429, face: 0, wanderRadius: GUARD_WANDER },
    { x: 3237, y: 3427, face: 1, wanderRadius: 0 }, // against Lowe's wall, facing north (fd0123f7 t530)
    { x: 3227, y: 3426, face: 6, wanderRadius: GUARD_WANDER },
    { x: 3218, y: 3425, face: 6, wanderRadius: GUARD_WANDER },
    { x: 3232, y: 3430, face: 4, wanderRadius: GUARD_WANDER },
    { x: 3207, y: 3432, face: 4, wanderRadius: GUARD_WANDER },
    { x: 3239, y: 3433, face: 3, wanderRadius: GUARD_WANDER },
    { x: 3217, y: 3433, face: 3, wanderRadius: GUARD_WANDER },
  ];

  // The suspicious guard's route (RSProx 1637, ticks 7806-7964). At `look` he stops, turns that way and looks back;
  // at `wait` he only stands for that many ticks more.
  const TAIL_WAYPOINTS = [
    { x: 3228, y: 3430 },
    { x: 3236, y: 3430 },
    { x: 3237, y: 3429 },
    { x: 3239, y: 3429, look: [-1, 0] },
    { x: 3241, y: 3429 },
    { x: 3242, y: 3428 },
    { x: 3242, y: 3424 },
    { x: 3243, y: 3423 },
    { x: 3243, y: 3412, look: [0, 1] },
    { x: 3243, y: 3410 },
    { x: 3242, y: 3409 },
    { x: 3242, y: 3402 },
    { x: 3241, y: 3401 },
    { x: 3239, y: 3401, look: [1, 0] },
    { x: 3237, y: 3401 },
    { x: 3235, y: 3399 },
    { x: 3235, y: 3390 },
    { x: 3236, y: 3389 },
    { x: 3243, y: 3389, look: [-1, 0] },
    { x: 3248, y: 3389 },
    { x: 3249, y: 3390 },
    { x: 3249, y: 3396 },
    { x: 3250, y: 3397, wait: 1 },
    { x: 3253, y: 3397, look: [-1, 0] },
    { x: 3255, y: 3397 },
    { x: 3258, y: 3400 },
    { x: 3259, y: 3400 },
  ];
  const TAIL_DOOR_FACE = { x: 3269, y: 3400 };
  const TAIL_DOOR_TICKS = 3; // from arriving at the door to stage 8
  const TAIL_GUARD_WAITS = 2; // his first step is the fourth tick after the fade begins
  // The five look-backs, the same in every recording in docs/quests/children-of-the-sun/README.md.
  const LOOK_BACK_TICKS = 15; // from arriving to the next step
  const LOOK_TURN_AT = 7; // he turns round here, and sees from the next tick on
  const TAIL_FAIL_DISTANCE = 14;
  const TAIL_SPOTTED_DISTANCE = 1;
  // shortcut: how far he sees is in no public recording. This is Carl's range in Sins of the Father, whose look-backs have
  // the same ticks.
  const TAIL_VIEW_RANGE = 10;
  /** A player this far off, or on another floor, has teleported or died rather than fallen behind. */
  const TAIL_LEFT_DISTANCE = TAIL_FAIL_DISTANCE + 3;
  const TAIL_SEEN_SHOUT = "Hey! What are you doing?";
  const TAIL_SEEN_MESSAGE = "You failed to stay hidden from the guard.";
  const TAIL_FAR_MESSAGE = "You failed to stay close enough to the guard.";
  /** Beside Alina and Noah: where the delegation's scene puts the player (fd0123f7 t137, the same in all five recordings), and a failed tail. */
  const SQUARE_PLAYER_TILE = { x: 3225, y: 3427 };
  const TAIL_PLAYER_TILE = { x: 3226, y: 3428 };

  const BANDIT_DOOR_OBJECT_ID = ObjectIdentifiers.DOOR_695; // 50048 at (3259,3400)
  const BANDIT_DOOR_TILE = { x: 3259, y: 3400 };
  const ROOF_LANDING = { x: 3203, y: 3474, z: 2 };
  const TOBYN_ROOF_TILE = { x: 3202, y: 3473 };
  /** The arrested bandit walks about the roof cell: npc 6791, which the cache shows as 12666 from stage 16 on. */
  const ROOF_BANDIT_ID = NpcIdentifiers.BANDIT_19; // 12666
  const ROOF_BANDIT_TILE = { x: 3201, y: 3470 };
  const ROOF_BANDIT_WANDER = 3;
  const ITZLA_ROOF_TILE = { x: 3204, y: 3473 };

  const ALINA_TILE = { x: 3225, y: 3426 };
  const NOAH_TILE = { x: 3224, y: 3427 };
  const TOBYN_TILE = { x: 3211, y: 3437 };

  // The delegation walks west into the square (RSProx 1637, ticks 7761-7777).
  // Each entry is the captured first tile and the tile it stops on.
  const DELEGATION_SPAWNS = [
    { key: "delegation-itzla", id: NpcIdentifiers.PRINCE_ITZLA_ARKAN_2, from: { x: 3233, y: 3430 }, to: { x: 3219, y: 3430 } },
    { key: "delegation-servius", id: NpcIdentifiers.SERVIUS_TEOKAN_OF_RALOS, from: { x: 3233, y: 3429 }, to: { x: 3219, y: 3429 } },
    { key: "delegation-furia", id: NpcIdentifiers.FURIA_TULLUS, from: { x: 3234, y: 3430 }, to: { x: 3220, y: 3430 } },
    { key: "delegation-ennius", id: NpcIdentifiers.ENNIUS_TULLUS, from: { x: 3234, y: 3429 }, to: { x: 3220, y: 3429 } },
    { key: "delegation-knight-1", id: NpcIdentifiers.KNIGHT_OF_VARLAMORE_3, from: { x: 3232, y: 3430 }, to: { x: 3219, y: 3431 } },
    { key: "delegation-knight-2", id: NpcIdentifiers.KNIGHT_OF_VARLAMORE_4, from: { x: 3232, y: 3429 }, to: { x: 3219, y: 3428 } },
    { key: "delegation-knight-3", id: NpcIdentifiers.KNIGHT_OF_VARLAMORE_5, from: { x: 3234, y: 3430 }, to: { x: 3220, y: 3431 } },
    { key: "delegation-knight-4", id: NpcIdentifiers.KNIGHT_OF_VARLAMORE_6, from: { x: 3234, y: 3429 }, to: { x: 3220, y: 3428 } },
    { key: "delegation-knight-5", id: NpcIdentifiers.KNIGHT_OF_VARLAMORE_7, from: { x: 3236, y: 3430 }, to: { x: 3221, y: 3430 } },
    { key: "delegation-knight-6", id: NpcIdentifiers.KNIGHT_OF_VARLAMORE_8, from: { x: 3236, y: 3429 }, to: { x: 3221, y: 3429 } },
  ];

  // King Roald's party, waiting for the delegation in the middle of the square, facing east.
  const KINGS_PARTY = [
    { key: "party-guard-1", id: NpcIdentifiers.GUARD_216, x: 3217, y: 3428 },
    { key: "party-aeonisig", id: NpcIdentifiers.AEONISIG_RAISPHER_4, x: 3217, y: 3429 },
    { key: "party-king", id: NpcIdentifiers.KING_ROALD_8, x: 3217, y: 3430 },
    { key: "party-guard-2", id: NpcIdentifiers.GUARD_207, x: 3217, y: 3431 },
  ];
  // Spawn facings (Direction ids).
  const FACE_NORTH = 1, FACE_WEST = 3, FACE_EAST = 4, FACE_SOUTH = 6;

  // The bandits waiting inside the house (RSProx 1637, tick 7968), mapped
  // from the capture's instance back onto the real house.
  const EAVESDROP_BAG_GUARD_ID = NpcIdentifiers.GUARD_186; // 12662, the visible sibling
  const EAVESDROP_BANDIT_IDS = [NpcIdentifiers.BANDIT_16, NpcIdentifiers.BANDIT_17, NpcIdentifiers.BANDIT_18, NpcIdentifiers.BANDIT_19];
  const EAVESDROP_SPAWNS = [
    { key: "eavesdrop-guard", id: EAVESDROP_BAG_GUARD_ID, x: 3260, y: 3400, face: FACE_EAST },
    { key: "eavesdrop-bandit-1", id: EAVESDROP_BANDIT_IDS[0], x: 3261, y: 3398, face: FACE_NORTH },
    { key: "eavesdrop-bandit-2", id: EAVESDROP_BANDIT_IDS[1], x: 3263, y: 3399, face: FACE_WEST },
    { key: "eavesdrop-bandit-3", id: EAVESDROP_BANDIT_IDS[2], x: 3263, y: 3401, face: FACE_WEST },
    { key: "eavesdrop-bandit-4", id: EAVESDROP_BANDIT_IDS[3], x: 3261, y: 3402, face: FACE_SOUTH },
  ];
  const EAVESDROP_PLAYER_TILE = { x: 3259, y: 3398 };
  // The scene opens with the player five steps back and walks them to the window, a tile a tick whatever their run setting, the
  // same in all five recordings (fd0123f7 t367-372).
  const EAVESDROP_APPROACH_TILE = { x: 3254, y: 3397 };
  const EAVESDROP_APPROACH = [{ x: 3255, y: 3397 }, { x: 3256, y: 3397 }, { x: 3257, y: 3398 }, { x: 3258, y: 3398 }, EAVESDROP_PLAYER_TILE];

  // The bag guard in the delegation scene (RSProx 1637 ticks 7783-7805, mapped from the
  // instance by -4448/+416): out of the castle gate to Sergeant Tobyn, then past Alina and Noah.
  const SCENE_GUARD_ID = NpcIdentifiers.GUARD_186; // 12662
  const SCENE_TOBYN_ID = NpcIdentifiers.SERGEANT_TOBYN_2; // 12649, without a Talk-to
  const SCENE_GUARD_GATE = { x: 3212, y: 3442 };
  const SCENE_GUARD_AT_TOBYN = { x: 3212, y: 3437 };
  const SCENE_GUARD_PASS = [{ x: 3216, y: 3433 }];
  // The second shot cuts to the guard nearer the square (tick 7796).
  const SCENE_GUARD_CUT = { x: 3223, y: 3433 };
  const SCENE_GUARD_ON = [{ x: 3223, y: 3431 }, { x: 3225, y: 3429 }, { x: 3230, y: 3429 }];

  // Chatheads and names live shows for the speakers the Wiki labels by description (1637 ticks 7976-8124).
  const SPEAKER_HEADS = new Map([
    ["Guard", { id: NpcIdentifiers.GUARD_186, name: "Guard" }],
    ["Bandit (red hood)", { id: NpcIdentifiers.BANDIT_16, name: "Bandit" }],
    ["Bandit (woman)", { id: NpcIdentifiers.BANDIT_17, name: "Bandit" }],
    ["Bandit (tanned)", { id: NpcIdentifiers.BANDIT_18, name: "Bandit" }],
    ["Bandit (bearded)", { id: NpcIdentifiers.BANDIT_19, name: "Bandit" }],
    ["Bandit", { id: NpcIdentifiers.BANDIT_20, name: "Bandit" }],
  ]);
  const ROOF_KEYS = ["tobyn-roof", "roof-bandit", "itzla"];
  const EAVESDROP_KEYS = EAVESDROP_SPAWNS.map((spawn) => spawn.key);

  // Captured cell scene: the roof is dressed as a cell, the bandit and the
  // enhanced Tobyn/Itzla variants appear, and Itzla walks to the bars.
  const CELL_BANDIT_ID = NpcIdentifiers.BANDIT_20; // 12667
  const CELL_TOBYN_ID = 12649; // enhanced roof variant
  const CELL_ITZLA_ID = 12651;
  const CELL_PLAYER_TILE = { x: 3204, y: 3473 };
  /** They follow Itzla in, a tile a tick from the tick after he goes through the gate (fd0123f7 t661-663, the same in all five recordings). */
  const CELL_PLAYER_WALK = [{ x: 3205, y: 3472 }, { x: 3205, y: 3471 }, { x: 3204, y: 3471 }];
  /** Where a logout in the cell can leave its player. */
  const CELL_PLAYER_TILES = [CELL_PLAYER_TILE, ...CELL_PLAYER_WALK];
  const CELL_BANDIT_TILE = { x: 3201, y: 3470 };
  const CELL_TOBYN_TILE = { x: 3203, y: 3473 };
  const CELL_ITZLA_TILE = { x: 3205, y: 3473 };
  const CELL_ITZLA_BARS = { x: 3204, y: 3470 };
  // Old scene code briefly used this raw instance source as a destination; a logout could save it.
  const LEGACY_CELL_EXIT = { x: 10172, y: 3399, z: 2 };
  // Captured cell cutaways (1637, tick 8102); 44066 has cutaway wall models and no clipping.
  const CELL_CUTAWAY_OBJECT_ID = 44066;
  const CELL_WALL_OBJECT_ID = 23818;
  const CELL_GATE_OBJECT_ID = ObjectIdentifiers.GATE_287; // 50053, the non-interactive scene gate
  const CELL_GATE_OPENS = 3, CELL_GATE_CLOSES = 7; // ticks into the scene
  const CELL_GATE_OPEN_SOUND = 71, CELL_GATE_CLOSE_SOUND = 70;
  const CELL_SCENERY = [
    [CELL_CUTAWAY_OBJECT_ID, 3207, 3471, 0, 0],
    [CELL_CUTAWAY_OBJECT_ID, 3207, 3470, 1, 0],
    [CELL_CUTAWAY_OBJECT_ID, 3206, 3470, 9, 0],
    [CELL_CUTAWAY_OBJECT_ID, 3206, 3469, 1, 0],
    [CELL_CUTAWAY_OBJECT_ID, 3205, 3469, 9, 0],
    [CELL_GATE_OBJECT_ID, 3205, 3471, 0, 1],
    [CELL_WALL_OBJECT_ID, 3205, 3468, 0, 1],
  ];

  // Condition step ids on the "Children of the Sun" page.
  const F2P_CONDITION_IDS = new Set(["i6hlqM", "uSwN8S"]);
  const MEMBERS_CONDITION_IDS = new Set(["qtA270", "YlcV3Z"]);
  const SPOTTED_CONDITION_ID = "4VoF4Q";
  const TOO_FAR_CONDITION_ID = "NvaK4l";
  const FOUR_MARKED_CONDITION_ID = "BYupI1";
  const INCORRECT_CONDITION_ID = "sIdt4l";
  const CORRECT_CONDITION_ID = "5o6brO";
  const BEFORE_VARLAMORE_CONDITION_ID = "-Jy7tc";
  const AFTER_VARLAMORE_CONDITION_ID = "bGkS46";

  // Action/message step ids on the page.
  const DELEGATION_SCENE_STEP = "wltzqo";
  const BAG_GUARD_OUT_STEP = "-vBZ7r";
  const GUARD_PASSES_STEP = "P8ojsR";
  const TAIL_BEGIN_STEP = "I40DOA";
  const TAIL_RESTART_STEP = "r2Pt3E";
  const EAVESDROP_BEGIN_STEP = "V-D092";
  const EAVESDROP_END_STEP = "HrKPFI";
  const ESCORT_STEP = "PiLgte";
  const ARREST_STEP = "_7iCtM";
  const ENTER_CELL_STEP = "D5boc3";
  const LEAVE_CELL_STEP = "4aa1xN";
  const ITZLA_DEPARTS_STEP = "VS01WH";
  const COMPLETE_STEP = "9QLQQG";
  const INTERROGATION_BEGIN_STEP = "D6DBki";

  // Captured camera tracks (RSProx 1637, rev 226.1): [offset, move, look, rates?].
  // The delegation's three shots open the scene (7762), follow the guard out to Tobyn (7783) and
  // watch him pass (7797); the tail's fade resets the camera (7805).
  const CAMERA_DELEGATION = [[3, [3213, 3433, 460], [3225, 3427, 260]]];
  const CAMERA_GUARD_OUT = [[0, [3216, 3434, 390], [3211, 3438, 190]]];
  const CAMERA_GUARD_PASSES = [[4, [3223, 3434, 390], [3225, 3425, 190]]];
  // The eavesdrop shows the player at the window for their own lines and the room while the bandits talk; the shot changes with the
  // line, however long it is read, and goes back to the player once the talk has ended.
  const SHOT_WINDOW = [[3252, 3396, 490], [3260, 3400, 290]];
  const SHOT_ROOM = [[3263, 3395, 340], [3260, 3403, 300]];
  const CAMERA_EAVESDROP = [[1, ...SHOT_WINDOW]];
  // The house's south wall is cut away with the shot inside, until the scene ends (fd0123f7 t377-419): [id, x, y, type, rotation].
  const HOUSE_CUTAWAY_ORNAMENT_ID = 50055;
  const HOUSE_CUTAWAYS = [
    [CELL_CUTAWAY_OBJECT_ID, 3262, 3396, 0, 3],
    [CELL_CUTAWAY_OBJECT_ID, 3263, 3396, 0, 3],
    [HOUSE_CUTAWAY_ORNAMENT_ID, 3263, 3398, 4, 2],
    [HOUSE_CUTAWAY_ORNAMENT_ID, 3262, 3396, 5, 3],
    [HOUSE_CUTAWAY_ORNAMENT_ID, 3263, 3396, 5, 3],
  ];
  /** What happens as a line comes up (fd0123f7 t104, t377, t413, t507 and t652). */
  const LINE_STEPS = new Map([
    ["Bah! Boring! What about you, stranger?", setMetAlina],
    ["You're late.", showRoom],
    ["This doesn't sound good. I'd better let that sergeant know.", (player) => shoot(player, SHOT_WINDOW)],
    ["Alright, I'll get to it.", startMarking],
    ["Excellent! Let's get started then.", enterCellStage],
  ]);
  // The song breaks off for two ticks, 23 ticks into the eavesdrop, in each of the five recordings of it.
  const MUSIC_SILENCE = 147;
  const EAVESDROP_SONG_STOPS = 23, EAVESDROP_SONG_AGAIN = 25;
  const SONG_STOP_FADES = { fadeOutDelay: 0, fadeOutSpeed: 20, fadeInDelay: 0, fadeInSpeed: 0 };
  const SONG_NO_FADES = { fadeOutDelay: 0, fadeOutSpeed: 0, fadeInDelay: 0, fadeInSpeed: 0 };
  // Held until the player leaves the roof cell (RSProx 1637, 8103).
  const CAMERA_CELL = [[1, [3207, 3471, 311], [3197, 3469, 300]]];

  // His talk after the quest is shorter for one who has been to Varlamore (rsprox.net 3220 t11691-11695).
  const TOBYN_PAGE = "Sergeant Tobyn";
  const VARLAMORE_VISITED_VARBIT = 9650;
  const TOBYN_ASKS = "Glad to hear it. Did you end up travelling to Varlamore?";
  const TOBYN_GLAD = "Glad to hear it.";
  const TOBYN_NOT_BEEN = new Set([
    "Not yet.",
    "Prince Itzla said that one of his people would meet you just outside the eastern gates. Might be worth heading over there.",
    "I might just do that. Thanks!",
  ]);
  const TOBYN_AFTER_HEADS = new Map([
    ["Good to see you, adventurer. Hope everything is going well for you out there.", 568],
    ["Not bad, thanks.", 567],
    [TOBYN_GLAD, 567],
  ]);

  const V_MEET = "delegation-talking-to-noah-or-alina";
  const V_BEFORE_START = "delegation-subsequent-dialogues-before-starting-the-quest";
  const V_STARTED = "delegation-subsequent-dialogues-after-starting-the-quest";
  const V_TAIL_RESTART = "investigation-talking-to-noah-or-alina-after-starting-to-tail-the-guard";
  const V_TOBYN_MOVE_ALONG = "investigation-talking-to-sergeant-tobyn-after-starting-to-tail-the-guard";
  const V_TOBYN_REPORT = "investigation-talking-to-sergeant-tobyn";
  const V_TOBYN_REMIND = "investigation-talking-to-sergeant-tobyn-talking-to-sergeant-tobyn-again";
  const V_TOBYN_MARKED = "investigation-talking-to-sergeant-tobyn-after-marking-the-imposters";
  const V_TOBYN_TURNED_IN = "investigation-talking-to-sergeant-tobyn-after-turning-in-the-guards";
  const V_MARK = "investigation-marking-a-guard";
  const V_UNMARK = "investigation-unmarking-a-guard";
  const V_EAVESDROP = "investigation-successfully-following-the-guard";
  const V_INTERROGATION = "interrogation-talking-to-the-prince-or-sergeant";
  const V_INTERROGATION_DONE_TOBYN = "interrogation-talking-again-after-itzla-departs";
  const V_INTERROGATION_DONE_ITZLA = "interrogation-talking-again-after-finishing-the-interrogation";

  /** Tracked per-player owner-only spawns, keyed by role. */
  const trackedNpcs = new WeakMap();
  /** Mark-state NPC per guard slot, rebuilt whenever a guard is marked/unmarked. */
  const rosterNpcs = new WeakMap();
  /** The active tail: { npc, index, pauseTicks, grace, stuck, lastX, lastY }. */
  const tailSessions = new WeakMap();
  /** The finished guard standing at the house until the door is used. */
  const doorGuards = new WeakMap();
  /** One-shot "already marked enough" decision for the marking transcript. */
  const markRejections = new WeakMap();
  const cellScenery = new WeakMap();
  /** Players who are shown the house without its south wall. */
  const houseCutaways = new WeakSet();
  /** Bumped by each scene (and logout) so a superseded scene's queued steps stop. */
  const sceneGenerations = new WeakMap();
  /** Players a scene holds: their clicks do nothing until it lets go (`holdSceneClicks`), and its steps need its box open. */
  const lockedScenes = new WeakSet();
  /** Players in one of the three cutscenes, with their side tabs closed. */
  const cutscenes = new WeakSet();
  /** Where the running scene has its player: the spot it began on or last put them on (`spotOf`). Gone once the scene is left. */
  const sceneSpots = new WeakMap();
  /** The talk the player is in ({ startedOn }) and the spot it is had on, which moves only as a scene of it moves the player. */
  const talks = new WeakMap();
  /** Whose chatbox the running scene has up: the token of the talk or held box it is played in; none before it has opened one. */
  const chatOwners = new WeakMap();
  /** How many scenes each player has left early. */
  const scenesLeft = new WeakMap();
  /** Players who hear a scene's own song and not the area's. */
  const sceneSongs = new WeakSet();
  /** Further than any scene walks its player. */
  const SCENE_REACH = 8;
  /** As far as anyone may be from where their talk began (world/LastClick.js). */
  const TALK_REACH = 3;

  let quest;

  // ==========================================================================
  // State helpers
  // ==========================================================================

  function metAlina(player) {
    return player.getAttribute(MET_ALINA_ATTRIBUTE) === true;
  }

  function setMetAlina(player) {
    player.setAttribute(MET_ALINA_ATTRIBUTE, true);
    player.getPacketSender().sendVarbit(MET_ALINA_VARBIT, 1);
  }

  function guardsMask(player) {
    return Number(player.getAttribute(GUARDS_ATTRIBUTE)) || 0;
  }

  function isGuardMarked(player, index) {
    return (guardsMask(player) & (1 << index)) !== 0;
  }

  function setGuardMarked(player, index, marked) {
    const mask = guardsMask(player);
    const bit = 1 << index;
    player.setAttribute(GUARDS_ATTRIBUTE, marked ? mask | bit : mask & ~bit);
    player.getPacketSender().sendVarbit(GUARD_VARBIT_IDS[index], guardValue(player, index));
  }

  /** What guard `index` shows at the player's stage (the value live puts in its varbit). */
  function guardValue(player, index) {
    const stage = quest.getStage(player);
    if (stage < STAGE_REPORT || stage >= STAGE_ROOF) return GUARD_HIDDEN_VALUE;
    if (stage < STAGE_MARKING) return GUARD_PLAIN_VALUE;
    if (stage < STAGE_ARRESTED) return isGuardMarked(player, index) ? GUARD_MARKED_VALUE : GUARD_MARKABLE_VALUE;
    // The arrest takes the four bandits away; the six real guards stay at their posts.
    return index < CORRECT_GUARD_COUNT ? GUARD_HIDDEN_VALUE : GUARD_PLAIN_VALUE;
  }

  function markedGuardCount(player) {
    let count = 0;
    for (let index = 0; index < GUARD_POSTS.length; index++) if (isGuardMarked(player, index)) count++;
    return count;
  }

  function correctGuardsMarked(player) {
    let count = 0;
    for (let index = 0; index < CORRECT_GUARD_COUNT; index++) if (isGuardMarked(player, index)) count++;
    return count;
  }

  function anyWrongGuardMarked(player) {
    for (let index = CORRECT_GUARD_COUNT; index < GUARD_POSTS.length; index++) {
      if (isGuardMarked(player, index)) return true;
    }
    return false;
  }

  function tailFailReason(player) {
    return Number(player.getAttribute(TAIL_FAIL_ATTRIBUTE)) || 0;
  }

  function isQuestPage(pages) {
    return Array.isArray(pages) && pages.some((page) => page?.page === PAGE);
  }

  function playTranscript(player, npcId, variant) {
    api.emitCustomEvent("npc-dialogue:start", { player, npcId, variant });
  }

  function playCamera(player, shots) {
    Scenes.cancel(player);
    for (const [ticks, move, look, rates] of shots) {
      Scenes.later(player, ticks, () => {
        if (player.isRegistered?.() === false) return;
        if (!move) player.getPacketSender().sendCameraReset();
        else Scenes.camera(player, move, look, rates);
      });
    }
  }

  function resetCamera(player) {
    Scenes.cancel(player);
    player.getPacketSender().sendCameraReset();
  }

  function later(player, ticks, fn) {
    const { CountdownTask, TaskManager } = api.core;
    if (!CountdownTask || !TaskManager) { fn(); return; }
    TaskManager.submit(new CountdownTask({}, ticks, () => {
      if (player.isRegistered?.() === false) return;
      fn();
    }));
  }

  /**
   * Scene steps run only while no newer scene (or a logout) has replaced the one that queued them, the player is in it and its own
   * chatbox is up.
   */
  function sceneLater(player, generation, ticks, fn) {
    later(player, ticks, () => {
      if (sceneGenerations.get(player) !== generation) return;
      if (sceneIsOver(player)) leaveScene(player);
      else fn();
    });
  }

  function sceneIsOver(player) {
    return hasLeftScene(player) || !hasOwnChat(player);
  }

  /** The talk that is up now is the scene's: its token stays the same from line to line and through each held box. */
  function takeChat(player) {
    chatOwners.set(player, player.getDialogueManager().getOwner());
  }

  /** Whether the chatbox is still the scene's own; any other talk, box or menu has taken its place. Before it has one, none is up. */
  function hasOwnChat(player) {
    const owner = chatOwners.get(player), sender = player.getPacketSender();
    if (owner === undefined) return !Scenes.chatOpen(player) && sender.getChatboxGroupId() < 0;
    return player.getDialogueManager().getOwner() === owner && sender.getChatboxOwner() === owner;
  }

  /** Closes the scene's own chatbox, and not one that has taken its place. */
  function closeOwnChat(player) {
    const owner = chatOwners.get(player), manager = player.getDialogueManager();
    chatOwners.delete(player);
    if (owner === undefined) return;
    player.getPacketSender().closeChatboxFor(owner);
    if (manager.getOwner() === owner) manager.reset();
  }

  /** A statement box without its continue, in the talk or chain `owner`. */
  function sendHeldBox(player, owner, text = "") {
    player.getPacketSender().withChatboxOwner(owner, () => StatementDialogue.send(player, text, false));
  }

  /** The empty statement box live holds over a scene that no talk has opened. */
  function openHeldBox(player, text = "") {
    const owner = {};
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      new ActionDialogue(0, { execute: () => sendHeldBox(player, owner, text) }, true)), owner);
    takeChat(player);
  }

  /** A death or a teleport has the player from its first tick, and lets go of them itself. */
  function heldElsewhere(player) {
    return died(player) || player.isTeleportingReturn?.() === true;
  }

  /** The tile the player is on, and the count of the times anything has put them on another. */
  function spotOf(player) {
    return { tile: player.getLocation().clone(), serial: player.getTeleportSerial?.() };
  }

  /** Whether a death, a teleport or anything else that moves a player has taken them from `spot`. */
  function takenFrom(player, spot, reach) {
    if (!spot || heldElsewhere(player) || player.getTeleportSerial?.() !== spot.serial) return true;
    const { tile } = spot, here = player.getLocation();
    return tile.getZ() !== here.getZ() || Math.max(Math.abs(tile.getX() - here.getX()), Math.abs(tile.getY() - here.getY())) > reach;
  }

  function hasLeftScene(player) {
    return takenFrom(player, sceneSpots.get(player), SCENE_REACH);
  }

  /**
   * The one guard of every line, menu, choice, action and box of the quest's talks: for a player who is no longer where the talk is had, it
   * ends there. Nothing of it moves the quest or the player on.
   */
  function leftTalk({ player, startedOn }) {
    let talk = talks.get(player);
    if (!talk || talk.startedOn !== startedOn) {
      talk = { startedOn, spot: startedOn ? { ...spotOf(player), tile: startedOn } : null };
      talks.set(player, talk);
    }
    if (!takenFrom(player, talk.spot, TALK_REACH)) return false;
    if (lockedScenes.has(player)) leaveScene(player);
    else player.getPacketSender().sendInterfaceRemoval();
    return true;
  }

  /** They stay where that took them, with the stage they had, and keep a chatbox that is not the scene's. */
  function leaveScene(player) {
    // One still in the cell goes back to the landing; one whom anything else has moved stays there, however near.
    const inCell = cellScenery.has(player) && !hasLeftScene(player);
    closeOwnChat(player);
    releaseScene(player);
    if (inCell) place(player, ROOF_LANDING);
  }

  /** Moves the scene's player. */
  function place(player, { x, y, z = 0 }) {
    const to = new Location(x, y, z);
    player.moveTo(to);
    const spot = spotOf(player), talk = talks.get(player);
    sceneSpots.set(player, spot);
    if (talk) talk.spot = spot;
  }

  /** A scene begins where the player is; its talk has made sure they are still there (`leftTalk`). */
  function newScene(player) {
    sceneSpots.set(player, spotOf(player));
    return nextGeneration(player);
  }

  function nextGeneration(player) {
    const generation = (sceneGenerations.get(player) ?? 0) + 1;
    sceneGenerations.set(player, generation);
    return generation;
  }

  /** The scene is over before its time: none of its steps run any more, nor the talk it held. */
  function dropScene(player) {
    nextGeneration(player);
    sceneSpots.delete(player);
    scenesLeft.set(player, (scenesLeft.get(player) ?? 0) + 1);
  }

  /** The player's controls and minimap off; being out of others' reach stays as it is but for a cutscene, which takes it. */
  function hold(player, cutscene = false) {
    const untargetable = player.isUntargetable?.() === true;
    Scenes.controls(player, true, cutscene);
    if (untargetable) player.setUntargetable(true);
  }

  /** Gives back what the scene took, and nothing that a death or a teleport holds. */
  function letGo(player) {
    const elsewhere = heldElsewhere(player);
    const untargetable = elsewhere || (!cutscenes.has(player) && player.isUntargetable?.() === true);
    cutscenes.delete(player);
    Scenes.controls(player, false);
    if (elsewhere) player.getMovementQueue().setBlockMovement(true);
    if (untargetable) player.setUntargetable(true);
  }

  /** Live's fade-out/in (overlay 174); controls and the minimap are off while it is dark. */
  function fadeOut(player) {
    lockedScenes.add(player);
    hold(player);
    Scenes.fade(player, true);
  }

  function fadeIn(player, release = true) {
    Scenes.fade(player, false);
    if (!release) return;
    lockedScenes.delete(player);
    letGo(player);
  }

  /**
   * The three cutscenes (the delegation, the eavesdrop, the cell) close the side tabs and hide the menus of NPCs and floor items
   * with the first dark tick of theirs, and give them back with the first of the fade that ends them (fd0123f7 t137 and 204).
   * The arrest, the escort and Itzla's leave only take the minimap.
   */
  function startCutscene(player) {
    cutscenes.add(player);
    hold(player, true);
  }

  /** `dark`: the minimap stays off until the fade is over, as before the tail; the player is held until then in any case. */
  function endCutscene(player, dark = false) {
    if (!cutscenes.has(player)) return;
    letGo(player);
    if (dark) hold(player);
    else player.getMovementQueue().setBlockMovement(true);
  }

  /** Hands back controls, camera and the screen of a scene that ends before its time. */
  function releaseScene(player) {
    dropScene(player);
    lockedScenes.delete(player);
    Scenes.closeFade(player);
    letGo(player);
    resetCamera(player);
    if (sceneSongs.has(player)) restoreAreaSong(player);
    removeTracked(player, "scene-guard");
    removeTracked(player, "scene-tobyn");
    // A scene closed early leaves none of its actors behind, and those of the player's stage are where they belong. A tail that
    // was only beginning is left to Alina and Noah.
    removeTailGuard(player);
    removeDoorGuard(player);
    removeEavesdropScene(player);
    ensureQuestNpcs(player);
  }

  /**
   * An action step that holds the conversation `ticks` while its scene plays, behind the
   * empty statement box live sends for it, then carries on with the transcript.
   */
  function holdTranscript(event, ticks) {
    const { player } = event;
    event.handled = true;
    event.wait = (resume) => {
      sendHeldBox(player, player.getDialogueManager().getOwner());
      const left = scenesLeft.get(player);
      later(player, ticks, () => {
        if (scenesLeft.get(player) !== left) return;
        if (sceneIsOver(player)) leaveScene(player);
        else resume();
      });
    };
  }

  /** A scene's own track: unlocked as it starts ("You have unlocked a new music track"), then played. */
  function playSceneSong(player, trackId) {
    api.emitCustomEvent("music:unlock-track", { player, trackId });
    sceneSongs.add(player);
    player.getPacketSender().sendSong?.(trackId, SONG_FADES);
  }

  /** The area's track again once a scene ends (live's rebuild back to the real map does this). */
  function restoreAreaSong(player) {
    sceneSongs.delete(player);
    const track = player.getSession?.()?.getCurrentMusicTrack?.();
    if (Number.isInteger(track) && track >= 0) player.getPacketSender().sendSong?.(track, SONG_FADES);
  }

  // ==========================================================================
  // NPC spawns
  // ==========================================================================

  function spawnTracked(player, key, definition) {
    const tracked = trackedNpcs.get(player) ?? new Map();
    trackedNpcs.set(player, tracked);
    if (tracked.get(key)) return tracked.get(key);
    const npc = api.spawnNpc({ ...definition, owner: player, ownerOnly: true });
    if (npc) tracked.set(key, npc);
    return npc;
  }

  function removeTracked(player, key) {
    const tracked = trackedNpcs.get(player);
    const npc = tracked?.get(key);
    if (npc) {
      api.removeNpc(npc);
      tracked.delete(key);
    }
  }

  /**
   * Alina and Noah leave the square once the suspicious guard reaches the house (OSRS Wiki "Alina"),
   * so from stage 8, and after the quest, there is nobody to offer the start again. Tobyn is there for stages 6-14, and
   * after a failed tail in an older save, which put the stage back to 2.
   */
  function ensureGroundNpcs(player) {
    if (quest.getStage(player) < STAGE_TAILED) {
      spawnTracked(player, "alina", { id: ALINA_NPC_ID, ...ALINA_TILE, z: 0, face: FACE_NORTH, wanderRadius: 0 });
      spawnTracked(player, "noah", { id: NOAH_NPC_ID, ...NOAH_TILE, z: 0, face: FACE_EAST, wanderRadius: 0 });
    } else {
      removeTracked(player, "alina");
      removeTracked(player, "noah");
    }
    if (tobynInSquare(player)) spawnTracked(player, "tobyn", { id: TOBYN_NPC_ID, ...TOBYN_TILE, z: 0, face: FACE_SOUTH, wanderRadius: 0 });
    else removeTracked(player, "tobyn");
  }

  function tobynInSquare(player) {
    const stage = quest.getStage(player);
    return (stage >= STAGE_TAILING && stage < STAGE_ROOF) || (stage >= STAGE_STARTED && stage < STAGE_TAILING && tailFailReason(player) !== 0);
  }

  function ensureRoofNpcs(player) {
    spawnTracked(player, "tobyn-roof", { id: TOBYN_NPC_ID, ...TOBYN_ROOF_TILE, z: 2, face: FACE_EAST, wanderRadius: 0 });
    spawnTracked(player, "roof-bandit", { id: ROOF_BANDIT_ID, ...ROOF_BANDIT_TILE, z: 2, face: FACE_WEST, wanderRadius: ROOF_BANDIT_WANDER });
    // Itzla goes at stage 22.
    if (quest.getStage(player) < STAGE_ITZLA_LEFT) spawnTracked(player, "itzla", { id: ITZLA_NPC_ID, ...ITZLA_ROOF_TILE, z: 2, face: FACE_WEST, wanderRadius: 0 });
  }

  /** Brings the ten posts in line with the stage: plain, markable/marked, the real six, or nobody. */
  function ensureGuards(player) {
    for (let index = 0; index < GUARD_POSTS.length; index++) syncGuardNpc(player, index);
  }

  function guardNpcId(player, index) {
    switch (guardValue(player, index)) {
      case GUARD_MARKABLE_VALUE: return GUARD_UNMARKED_IDS[index];
      case GUARD_MARKED_VALUE: return GUARD_MARKED_IDS[index];
      case GUARD_PLAIN_VALUE: return GUARD_PLAIN_IDS[index];
      default: return null;
    }
  }

  function syncGuardNpc(player, index) {
    const roster = rosterNpcs.get(player) ?? new Map();
    rosterNpcs.set(player, roster);
    const id = guardNpcId(player, index);
    const previous = roster.get(index);
    if (previous && previous.getId() === id && previous.isRegistered?.() !== false && !previous.removed) return;
    // The same guard shows another option and walks on from where he is (fd0123f7 t532-537).
    if (previous && id !== null && previous.isRegistered?.() !== false && !previous.removed) {
      previous.setNpcTransformationId(id);
      return;
    }
    if (previous) api.removeNpc(previous);
    roster.delete(index);
    if (id === null) return;
    const post = GUARD_POSTS[index];
    const npc = api.spawnNpc({
      id,
      x: post.x,
      y: post.y,
      z: 0,
      face: post.face,
      wanderRadius: post.wanderRadius ?? 0,
      owner: player,
      ownerOnly: true,
    });
    if (npc) roster.set(index, npc);
  }

  function removeGuards(player) {
    const roster = rosterNpcs.get(player);
    if (!roster) return;
    for (const npc of roster.values()) api.removeNpc(npc);
    rosterNpcs.delete(player);
  }

  function syncGuardVarbits(player) {
    const sender = player.getPacketSender();
    for (let index = 0; index < GUARD_VARBIT_IDS.length; index++) {
      sender.sendVarbit(GUARD_VARBIT_IDS[index], guardValue(player, index));
    }
    if (metAlina(player)) sender.sendVarbit(MET_ALINA_VARBIT, 1);
    if (quest.isComplete(player)) {
      sender.sendVarbit(QUESTCOMPLETE_TYPE_VARBIT, 2);
      // 0 is "not set". Primio uses 2+ once the first trip has been offered.
      if (Number(sender.getVarbit(FIRST_TRAVEL_VARBIT)) === 0) sender.sendVarbit(FIRST_TRAVEL_VARBIT, 1);
    }
  }

  function removeCellScene(player) {
    removeTracked(player, "cell-bandit");
    removeTracked(player, "cell-tobyn");
    removeTracked(player, "cell-itzla");
    const objects = cellScenery.get(player);
    cellScenery.delete(player);
    for (const object of objects?.values() ?? []) {
      ObjectManager.deregister(object, true);
      const original = MapObjects.getType(object.getLocation(), object.getType(), null);
      if (original) player.getPacketSender().sendObject(original);
    }
  }

  function setCellScenery(player, objects, [id, x, y, type, rotation]) {
    const original = MapObjects.getType(new Location(x, y, 2), type, null);
    if (original?.getId() === id && original.getFace() === rotation) return;
    const object = new GameObject(id, new Location(x, y, 2), type, rotation, null).setOwner(player);
    ObjectManager.register(object, true);
    objects.set(`${x},${y},${type}`, object);
  }

  function recoverCellScene(player) {
    resetCamera(player);
    removeCellScene(player);
    ensureRoofNpcs(player);
  }

  /**
   * A held player's own clicks close nothing (`holdSceneClicks`), but the server can: a hit, a teleport, a death, another talk. A
   * scene whose own box is gone ends there, with nothing more of it played: the next line of its talk opens within the tick.
   */
  function handleInterfaceClosed({ player }) {
    if (!player || !lockedScenes.has(player)) return;
    const generation = sceneGenerations.get(player);
    later(player, 1, () => {
      if (sceneGenerations.get(player) === generation && lockedScenes.has(player) && !hasOwnChat(player)) leaveScene(player);
    });
  }

  /** The client's word that it has closed an interface, which `holdSceneClicks` does not cover. */
  function holdClosedWidget(event) {
    if (event.packet?.type === "widget" && event.packet.action === "close" && lockedScenes.has(event.player)) event.handled = true;
  }

  function removeDelegation(player) {
    for (const spawn of DELEGATION_SPAWNS) removeTracked(player, spawn.key);
    for (const spawn of KINGS_PARTY) removeTracked(player, spawn.key);
  }

  /**
   * The delegation walks in from the palace side. On login after the scene it
   * is already in formation, so `arriving` is only set by the scene step.
   */
  function ensureDelegation(player, arriving) {
    for (const { key, id, x, y } of KINGS_PARTY) spawnTracked(player, key, { id, x, y, z: 0, face: FACE_EAST, wanderRadius: 0 });
    for (const spawn of DELEGATION_SPAWNS) {
      const npc = spawnTracked(player, spawn.key, {
        id: spawn.id,
        x: arriving ? spawn.from.x : spawn.to.x,
        y: arriving ? spawn.from.y : spawn.to.y,
        z: 0,
        face: 3,
        wanderRadius: 0,
        owner: player,
        ownerOnly: true,
      });
      if (!npc) continue;
      // The scene drives this walk; without it the radius-0 wander coordinator
      // treats the first step away from the spawn as "away" and walks back.
      npc.setScriptedMovement?.(true);
      // moveTo teleports (it resets the queue and moves the location immediately),
      // so the scene would open with the delegation already in formation. Queue
      // the collision-valid route instead; login recovery still spawns on `to`.
      if (arriving) PathFinder.calculateWalkRoute(npc, spawn.to.x, spawn.to.y);
    }
  }

  /** The shot inside the room, with the wall before the camera cut away on this player's screen only. */
  function showRoom(player) {
    if (quest.getStage(player) !== STAGE_TAILED) return;
    houseCutaways.add(player);
    for (const [id, x, y, type, rotation] of HOUSE_CUTAWAYS) {
      player.getPacketSender().sendObject(new GameObject(id, new Location(x, y, 0), type, rotation, null));
    }
    Scenes.camera(player, ...SHOT_ROOM);
  }

  function restoreHouse(player) {
    if (!houseCutaways.delete(player)) return;
    for (const [id, x, y, type, rotation] of HOUSE_CUTAWAYS) {
      const original = MapObjects.getType(new Location(x, y, 0), type, null);
      if (original) player.getPacketSender().sendObject(original);
      else player.getPacketSender().sendObjectRemoval(new GameObject(id, new Location(x, y, 0), type, rotation, null));
    }
  }

  function removeEavesdropScene(player) {
    restoreHouse(player);
    for (const key of EAVESDROP_KEYS) removeTracked(player, key);
  }

  /**
   * The bandits wait inside the house; the player listens outside its window. With `approach`
   * the player starts five steps back, as the capture's scene opens, for the walk to the window.
   */
  function enterEavesdropScene(player, approach = false) {
    for (const spawn of EAVESDROP_SPAWNS) {
      spawnTracked(player, spawn.key, {
        id: spawn.id,
        x: spawn.x,
        y: spawn.y,
        z: 0,
        face: spawn.face,
        wanderRadius: 0,
        owner: player,
        ownerOnly: true,
      });
    }
    const at = approach ? EAVESDROP_APPROACH_TILE : EAVESDROP_PLAYER_TILE;
    place(player, at);
  }

  /** The bag guard walks out of the castle gate and stops at Sergeant Tobyn, who is there for the scene and turns to him. */
  function guardLeavesCastle(player) {
    removeTracked(player, "scene-guard");
    spawnTracked(player, "scene-tobyn", { id: SCENE_TOBYN_ID, ...TOBYN_TILE, z: 0, face: FACE_SOUTH, wanderRadius: 0 });
    const guard = spawnTracked(player, "scene-guard", { id: SCENE_GUARD_ID, ...SCENE_GUARD_GATE, z: 0, face: 6, wanderRadius: 0 });
    if (!guard) return;
    guard.setScriptedMovement?.(true);
    walkScene(guard, [SCENE_GUARD_AT_TOBYN]);
    const generation = sceneGenerations.get(player);
    sceneLater(player, generation, 6, () => {
      const tobyn = trackedNpcs.get(player)?.get("scene-tobyn");
      guard.setPositionToFace?.(new Location(SCENE_GUARD_AT_TOBYN.x - 10, SCENE_GUARD_AT_TOBYN.y, 0));
      tobyn?.setPositionToFace?.(new Location(TOBYN_TILE.x + 10, TOBYN_TILE.y, 0));
    });
  }

  /** The guard walks off past Alina and Noah; the second shot picks him up nearer the square. */
  function guardPassesAlina(player) {
    const guard = trackedNpcs.get(player)?.get("scene-guard");
    if (!guard) return;
    guard.setPositionToFace?.(null);
    walkScene(guard, SCENE_GUARD_PASS);
    sceneLater(player, sceneGenerations.get(player), 3, () => {
      guard.moveTo(new Location(SCENE_GUARD_CUT.x, SCENE_GUARD_CUT.y, 0));
      walkScene(guard, SCENE_GUARD_ON);
    });
  }

  function walkScene(mobile, tiles) {
    const queue = mobile.getMovementQueue();
    for (const tile of tiles) queue.addCheckpoint(new Location(tile.x, tile.y, mobile.getLocation().getZ()));
  }

  function enterCellScene(player) {
    for (const key of ROOF_KEYS) removeTracked(player, key);
    removeCellScene(player);
    const objects = new Map();
    cellScenery.set(player, objects);
    for (const placement of CELL_SCENERY) setCellScenery(player, objects, placement);
    const generation = sceneGenerations.get(player);
    const inCell = (ticks, step) => sceneLater(player, generation, ticks, step);
    // The gate opens for Itzla, who steps in with the player after him, and closes behind them (fd0123f7 t657-664).
    inCell(CELL_GATE_OPENS, () => {
      setCellScenery(player, objects, [CELL_CUTAWAY_OBJECT_ID, 3205, 3471, 0, 1]);
      setCellScenery(player, objects, [CELL_GATE_OBJECT_ID, 3205, 3472, 0, 2]);
      player.getPacketSender().sendSoundEffect(CELL_GATE_OPEN_SOUND, 1, 0);
      itzla?.moveTo?.(new Location(CELL_ITZLA_TILE.x, CELL_ITZLA_TILE.y - 2, 2));
    });
    inCell(CELL_GATE_OPENS + 1, () => itzla?.moveTo?.(new Location(CELL_ITZLA_BARS.x, CELL_ITZLA_BARS.y, 2)));
    inCell(CELL_GATE_OPENS + 2, () => itzla?.setPositionToFace?.(new Location(CELL_BANDIT_TILE.x, CELL_BANDIT_TILE.y, 2)));
    CELL_PLAYER_WALK.forEach((tile, step) => inCell(CELL_GATE_OPENS + 1 + step, () => {
      player.getMovementQueue().reset().setBlockMovement(false);
      walkScene(player, [tile]);
    }));
    inCell(CELL_GATE_CLOSES, () => {
      player.getMovementQueue().reset().setBlockMovement(true);
      setCellScenery(player, objects, [CELL_CUTAWAY_OBJECT_ID, 3205, 3472, 0, 2]);
      setCellScenery(player, objects, [CELL_GATE_OBJECT_ID, 3205, 3471, 0, 1]);
      player.getPacketSender().sendSoundEffect(CELL_GATE_CLOSE_SOUND, 1, 0);
    });
    spawnTracked(player, "cell-bandit", { id: CELL_BANDIT_ID, ...CELL_BANDIT_TILE, z: 2, face: FACE_EAST, wanderRadius: 0 });
    spawnTracked(player, "cell-tobyn", { id: CELL_TOBYN_ID, ...CELL_TOBYN_TILE, z: 2, wanderRadius: 0 });
    const itzla = spawnTracked(player, "cell-itzla", { id: CELL_ITZLA_ID, ...CELL_ITZLA_TILE, z: 2, wanderRadius: 0 });
    place(player, { ...CELL_PLAYER_TILE, z: 2 });
  }

  function leaveCellScene(player) {
    resetCamera(player);
    removeCellScene(player);
    place(player, ROOF_LANDING);
    ensureRoofNpcs(player);
  }

  function ensureQuestNpcs(player) {
    if (!player) return;
    ensureGroundNpcs(player);
    const stage = quest.getStage(player);
    if (stage >= STAGE_DELEGATION && stage < STAGE_TAILING) ensureDelegation(player, false);
    else removeDelegation(player);
    if (stage >= STAGE_REPORT && stage < STAGE_ROOF) ensureGuards(player);
    else removeGuards(player);
    if (stage === STAGE_CELL || cellScenery.has(player)) { recoverCellScene(player); return; }
    if (stage >= STAGE_ROOF) ensureRoofNpcs(player);
  }

  // ==========================================================================
  // Tailing the suspicious guard
  // ==========================================================================

  function removeTailGuard(player) {
    const session = tailSessions.get(player);
    if (session?.npc) api.removeNpc(session.npc);
    tailSessions.delete(player);
  }

  function removeDoorGuard(player) {
    const npc = doorGuards.get(player);
    if (npc) api.removeNpc(npc);
    doorGuards.delete(player);
  }

  /** Adjacent route between captured corners on the real map, including diagonal steps. */
  function walkableTailTile(x, y) {
    try {
      return !RegionManager.blocked(new Location(x, y, 0), null);
    } catch {
      return false;
    }
  }

  function tailSegment(from, to) {
    const startKey = `${from.x},${from.y}`;
    const goalKey = `${to.x},${to.y}`;
    const queue = [[from.x, from.y]];
    const parent = new Map([[startKey, null]]);
    for (let index = 0; index < queue.length; index++) {
      const [x, y] = queue[index];
      if (`${x},${y}` === goalKey) break;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const nx = x + dx, ny = y + dy;
        const key = `${nx},${ny}`;
        if (parent.has(key) || Math.abs(nx - from.x) > 30 || Math.abs(ny - from.y) > 30) continue;
        if (!walkableTailTile(nx, ny)) continue;
        if (RegionManager.canMove(x, y, nx, ny, 0, 1, 1, null) === false) continue;
        parent.set(key, `${x},${y}`);
        queue.push([nx, ny]);
      }
    }
    if (!parent.has(goalKey)) return null;
    const path = [];
    for (let key = goalKey; key && key !== startKey; key = parent.get(key)) {
      const [x, y] = key.split(",").map(Number);
      path.push({ x, y });
    }
    return path.reverse();
  }

  let tailRouteCache;
  function buildTailRoute() {
    if (tailRouteCache !== undefined) return tailRouteCache;
    const route = [];
    for (let index = 1; index < TAIL_WAYPOINTS.length; index++) {
      const from = TAIL_WAYPOINTS[index - 1];
      const to = TAIL_WAYPOINTS[index];
      const segment = tailSegment(from, to);
      if (!segment) { tailRouteCache = null; return null; }
      Object.assign(segment[segment.length - 1], to);
      route.push(...segment);
    }
    tailRouteCache = route;
    return route;
  }

  /** `delay`: ticks the guard waits first, while the tail's opening fade is dark. */
  function startTail(player, delay = 0) {
    removeTailGuard(player);
    removeDoorGuard(player);
    const start = TAIL_WAYPOINTS[0];
    const npc = api.spawnNpc({
      id: BAG_GUARD_NPC_ID,
      x: start.x,
      y: start.y,
      z: 0,
      wanderRadius: 0,
      owner: player,
      ownerOnly: true,
    });
    player.setAttribute(TAIL_FAIL_ATTRIBUTE, 0);
    if (!npc) return;
    npc.setScriptedMovement?.(true);
    // Ours: he walks through every NPC. Live's tail has the townspeople in it, and he steps onto the one that is in his way, a stray
    // dog (f5e4a7bb t8535, 077a870d t378). No recording has another in his way; one who held him up here could end the tail.
    npc.setFlag?.(api.core.NPC?.WALK_THROUGH_NPCS_FLAG);
    tailSessions.set(player, {
      npc,
      route: buildTailRoute() ?? TAIL_WAYPOINTS.slice(1),
      index: 0,
      delay,
      grace: delay + 2, // until the player has been put on their starting tile
      arrived: 0,
      stuck: 0,
      lastX: start.x,
      lastY: start.y,
    });
    quest.setStage(player, STAGE_TAILING);
  }

  /**
   * He stops and turns to a player he has noticed, shouts on the next tick, and the screen fades on the square with Alina and
   * Noah, whose talk starts the tail again (7c77a94f t8134-8144 and t8231-8241). The stage stays 6.
   */
  function failTail(player, reason) {
    const session = tailSessions.get(player);
    if (!session) return;
    const { npc } = session;
    tailSessions.delete(player);
    doorGuards.set(player, npc); // his place until the fade
    player.setAttribute(TAIL_FAIL_ATTRIBUTE, reason);
    const seen = reason === TAIL_FAIL_SPOTTED;
    const message = seen ? TAIL_SEEN_MESSAGE : TAIL_FAR_MESSAGE;
    npc.getMovementQueue().reset();
    if (seen) npc.setPositionToFace(player.getLocation().clone());
    player.getMovementQueue().reset().setBlockMovement(true);
    lockedScenes.add(player);
    const generation = newScene(player);
    // Its box opens a tick later, in place of what is up now; anything that opens in between ends the scene.
    chatOwners.delete(player);
    player.getPacketSender().closeInterface(player.getPacketSender().getChatboxGroupId());
    sceneLater(player, generation, 1, () => {
      if (seen) {
        npc.forceChat(TAIL_SEEN_SHOUT);
        player.getPacketSender().sendTypedMessage(ChatType.NPC_SAY, `Guard|${TAIL_SEEN_SHOUT}`);
      }
      openHeldBox(player, message);
      fadeOut(player);
    });
    sceneLater(player, generation, 3, () => {
      removeDoorGuard(player);
      place(player, SQUARE_PLAYER_TILE);
    });
    sceneLater(player, generation, 4, () => restoreAreaSong(player));
    sceneLater(player, generation, 5, () => {
      fadeIn(player);
      player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, message)));
    });
  }

  /** One who teleported or died on the way stays where that took them; Alina and Noah start the tail again. */
  function abandonTail(player) {
    removeTailGuard(player);
    player.setAttribute(TAIL_FAIL_ATTRIBUTE, TAIL_FAIL_FAR);
    player.sendMessage(TAIL_FAR_MESSAGE);
    restoreAreaSong(player);
  }

  function finishTail(player) {
    const session = tailSessions.get(player);
    if (!session) return;
    tailSessions.delete(player);
    doorGuards.set(player, session.npc);
    player.setAttribute(TAIL_FAIL_ATTRIBUTE, 0);
    quest.setStage(player, STAGE_TAILED);
    ensureGroundNpcs(player);
    startEavesdrop(player);
  }

  /**
   * Live plays the eavesdrop as soon as the guard is at the house, with no click (RSProx 1637:
   * stage 8 and the fade at 7966, the scene at 7968, the camera at 7969, the fade in at 7970, the
   * player at the window at 7973 and "What are you up to in there...?" at 7974).
   */
  function startEavesdrop(player) {
    const generation = newScene(player);
    fadeOut(player);
    openHeldBox(player);
    sceneLater(player, generation, 2, () => {
      removeDoorGuard(player);
      startCutscene(player);
      enterEavesdropScene(player, true);
      playSceneSong(player, MUSIC_PLOTS_AND_PLANS);
      // The offsets count from here: the first shot lands on 7969. The camera's reset cancels the song's as well.
      playCamera(player, CAMERA_EAVESDROP);
      Scenes.later(player, EAVESDROP_SONG_STOPS, () => player.getPacketSender().sendSong?.(MUSIC_SILENCE, SONG_STOP_FADES));
      Scenes.later(player, EAVESDROP_SONG_AGAIN, () => player.getPacketSender().sendSong?.(MUSIC_PLOTS_AND_PLANS, SONG_NO_FADES));
    });
    EAVESDROP_APPROACH.forEach((tile, step) => sceneLater(player, generation, 3 + step, () => {
      player.getMovementQueue().reset().setBlockMovement(false);
      walkScene(player, [tile]);
    }));
    sceneLater(player, generation, 4, () => fadeIn(player, false));
    sceneLater(player, generation, 8, () => {
      player.getMovementQueue().reset().setBlockMovement(true);
      playTranscript(player, BAG_GUARD_NPC_ID, V_EAVESDROP);
      takeChat(player);
    });
  }

  function tickTail(player, session) {
    const npc = session.npc;
    if (!npc || quest.getStage(player) !== STAGE_TAILING) {
      removeTailGuard(player);
      return;
    }
    const guard = npc.getLocation();
    const here = player.getLocation();
    const distance = Math.max(
      Math.abs(here.getX() - guard.getX()),
      Math.abs(here.getY() - guard.getY())
    );
    if (heldElsewhere(player) || here.getZ() !== guard.getZ() || distance > TAIL_LEFT_DISTANCE) {
      abandonTail(player);
      return;
    }
    if (session.grace > 0) {
      session.grace--;
    } else if (distance <= TAIL_SPOTTED_DISTANCE) {
      failTail(player, TAIL_FAIL_SPOTTED);
      return;
    } else if (distance > TAIL_FAIL_DISTANCE) {
      failTail(player, TAIL_FAIL_FAR);
      return;
    }

    if (session.delay > 0) {
      session.delay--;
      return;
    }

    const target = session.route[session.index];
    if (guard.getX() !== target.x || guard.getY() !== target.y) {
      walkTail(session, guard, target);
      return;
    }
    session.stuck = 0;
    const ticks = session.arrived++; // since the tick he arrived on
    if (session.index === session.route.length - 1) {
      if (ticks === 1) npc.setPositionToFace?.(new Location(TAIL_DOOR_FACE.x, TAIL_DOOR_FACE.y, 0));
      if (ticks >= TAIL_DOOR_TICKS) finishTail(player);
      return;
    }
    if (target.look) {
      if (ticks === LOOK_TURN_AT) npc.setPositionToFace?.(new Location(target.x + target.look[0], target.y + target.look[1], 0));
      if (ticks > LOOK_TURN_AT && guardSees(guard, target.look, here)) {
        failTail(player, TAIL_FAIL_SPOTTED);
        return;
      }
      if (ticks < LOOK_BACK_TICKS - 1) return; // the step queued now is taken on the next tick
    } else if (ticks < (target.wait ?? 0)) {
      return;
    }
    session.arrived = 0;
    session.index++;
    npc.setPositionToFace?.(null);
    const next = session.route[session.index];
    npc.getMovementQueue().addFirstStep(new Location(next.x, next.y, 0));
  }

  /** On the way to `target`; a queue that stalls is started again. */
  function walkTail(session, guard, target) {
    const queue = session.npc.getMovementQueue();
    const moved = guard.getX() !== session.lastX || guard.getY() !== session.lastY;
    session.stuck = moved ? 0 : session.stuck + 1;
    session.lastX = guard.getX();
    session.lastY = guard.getY();
    if (queue.hasPendingWork()) {
      if (session.stuck <= 8) return;
      queue.reset();
      session.stuck = 0;
    }
    queue.addFirstStep(new Location(target.x, target.y, 0));
  }

  /**
   * "Hide behind a building in order to avoid his sight" (Wiki): in range, in the quarter he looks to and with nothing in the
   * way. The quarter and the walls let every recorded hiding place pass, among them two in the open to his south-west.
   */
  function guardSees(guard, [lookX, lookY], here) {
    const dx = here.getX() - guard.getX();
    const dy = here.getY() - guard.getY();
    const ahead = lookX * dx + lookY * dy;
    const aside = Math.abs(lookX * dy - lookY * dx);
    return ahead > aside && ahead <= TAIL_VIEW_RANGE && !lineBlocked(guard, dx, dy);
  }

  /** Whether a wall or prop is between `from` and the tile (dx, dy) away. */
  function lineBlocked(from, dx, dy) {
    const steps = Math.max(Math.abs(dx), Math.abs(dy));
    let x = from.getX(), y = from.getY();
    for (let step = 1; step <= steps; step++) {
      const nextX = Math.round(from.getX() + dx * step / steps);
      const nextY = Math.round(from.getY() + dy * step / steps);
      if (RegionManager.canMove(x, y, nextX, nextY, 0, 1, 1, null) === false) return true;
      x = nextX;
      y = nextY;
    }
    return false;
  }

  function handlePlayerProcess({ player }) {
    if (!player) return;
    if (lockedScenes.has(player) && sceneIsOver(player)) leaveScene(player);
    const session = tailSessions.get(player);
    if (session) tickTail(player, session);
  }

  // ==========================================================================
  // Escort and completion
  // ==========================================================================

  /** Stage 16: the roof, with the arrested bandits' posts cleared. An earned later stage is kept. */
  function escortToRoof(player) {
    removeGuards(player);
    removeDoorGuard(player);
    if (quest.getStage(player) < STAGE_ROOF) quest.setStage(player, STAGE_ROOF);
    syncGuardVarbits(player);
    place(player, ROOF_LANDING);
    ensureRoofNpcs(player);
    ensureGroundNpcs(player);
  }

  // ==========================================================================
  // Transcript wiring
  // ==========================================================================

  /** Which variant an NPC plays, by stage. */
  function selectVariant({ npcId, player }) {
    if (ALINA_NPC_IDS.has(npcId) || NOAH_NPC_IDS.has(npcId)) return selectDelegationVariant(player);
    if (TOBYN_NPC_IDS.has(npcId)) return selectTobynVariant(player);
    if (ITZLA_NPC_IDS.has(npcId)) return selectItzlaVariant(player);
    return null;
  }

  function selectDelegationVariant(player) {
    const stage = quest.getStage(player);
    // Alina and Noah have left by stage 8; a talk that still reaches them keeps to the tail.
    if (quest.isComplete(player) || stage >= STAGE_TAILED) return null;
    if (tailFailReason(player) !== 0) return V_TAIL_RESTART;
    if (stage >= STAGE_TAILING) return V_TAIL_RESTART;
    if (stage >= STAGE_STARTED) return V_STARTED;
    return metAlina(player) ? V_BEFORE_START : V_MEET;
  }

  /**
   * The roof talk picks up where it was left (the Wiki's "Talking again" sections): the whole
   * interrogation before the cell is left, Itzla's summing-up after it, Tobyn's last word after Itzla goes.
   */
  function roofVariant(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_ITZLA_LEFT) return V_INTERROGATION_DONE_TOBYN;
    if (stage >= STAGE_LEFT_CELL) return V_INTERROGATION_DONE_ITZLA;
    return V_INTERROGATION;
  }

  function selectTobynVariant(player) {
    const stage = quest.getStage(player);
    const onRoof = player.getLocation().getZ() === 2;
    if (quest.isComplete(player)) return null; // his own page, "Transcript:Sergeant Tobyn", has the talk after the quest
    if (stage >= STAGE_ROOF) return onRoof ? roofVariant(player) : V_TOBYN_TURNED_IN;
    if (stage >= STAGE_ARRESTED) return V_TOBYN_TURNED_IN;
    if (stage >= STAGE_MARKING) {
      // "Alright, I've pointed out all the bandits." once four guards are marked; Tobyn checks them.
      return markedGuardCount(player) >= CORRECT_GUARD_COUNT ? V_TOBYN_MARKED : V_TOBYN_REMIND;
    }
    if (stage >= STAGE_REPORT) return V_TOBYN_REPORT;
    return V_TOBYN_MOVE_ALONG;
  }

  /**
   * Talk-to on the roof after a relog at 20. The Wiki's "talking again after finishing the interrogation"
   * is Itzla's "I think we got what we needed there." and "same as above", a jump the dump cannot link,
   * so the box would end there. Play the interrogation from that line instead.
   */
  function resumeAfterCell(event) {
    const { player, npcId } = event;
    if (quest.isComplete(player) || quest.getStage(player) !== STAGE_LEFT_CELL) return false;
    if (!TOBYN_NPC_IDS.has(npcId) && !ITZLA_NPC_IDS.has(npcId)) return false;
    if (player.getLocation().getZ() !== 2) return false;
    const fromLeftCell = (steps) => {
      const index = steps.findIndex((step) => step?.id === LEAVE_CELL_STEP);
      return index >= 0 ? steps.slice(index + 1) : [];
    };
    return startTranscript(api, player, npcId, PAGE, V_INTERROGATION, fromLeftCell, event.npc ?? null, { scoped: true }) !== false;
  }

  /** Talk-to: the quest's own talks are played by name, which gives each a token its scenes know it by (`takeChat`). */
  function talkTo(event) {
    if (resumeAfterCell(event)) return true;
    const { player, npc, npcId } = event;
    const variant = selectVariant(event);
    if (!variant) return false;
    const request = { player, npc, npcId, variant };
    api.emitCustomEvent("npc-dialogue:start", request);
    return request.handled === true;
  }

  function selectItzlaVariant(player) {
    return quest.isComplete(player) ? V_INTERROGATION_DONE_ITZLA : roofVariant(player);
  }

  /** Answers the wiki prose conditions with gameplay state. */
  function answerCondition(event) {
    const { npcId, player, stepId } = event;
    if (!isQuestPage(event.pages)) return null;
    if (F2P_CONDITION_IDS.has(stepId)) return false;
    if (MEMBERS_CONDITION_IDS.has(stepId)) return true;
    if (stepId === SPOTTED_CONDITION_ID) return tailFailReason(player) === TAIL_FAIL_SPOTTED;
    if (stepId === TOO_FAR_CONDITION_ID) return tailFailReason(player) === TAIL_FAIL_FAR;
    if (stepId === FOUR_MARKED_CONDITION_ID) {
      if (!GUARD_MARKABLE_IDS.has(npcId)) return null;
      const forced = markRejections.get(player);
      return typeof forced === "boolean" ? forced : markedGuardCount(player) >= CORRECT_GUARD_COUNT;
    }
    if (stepId === INCORRECT_CONDITION_ID) {
      return TOBYN_NPC_IDS.has(npcId) ? anyWrongGuardMarked(player) : null;
    }
    if (stepId === CORRECT_CONDITION_ID) {
      return TOBYN_NPC_IDS.has(npcId) ? correctGuardsMarked(player) === CORRECT_GUARD_COUNT : null;
    }
    if (stepId === BEFORE_VARLAMORE_CONDITION_ID) return false;
    if (stepId === AFTER_VARLAMORE_CONDITION_ID) return true;
    return null;
  }

  function handleStartHook(event) {
    const { player, npcId, hook } = event;
    if (hook !== START_HOOK) return;
    if (!ALINA_NPC_IDS.has(npcId) && !NOAH_NPC_IDS.has(npcId)) return;
    if (leftTalk(event)) {
      event.end = true;
      return;
    }
    if (quest.getStage(player) === 0) quest.setStage(player, STAGE_STARTED);
  }

  /**
   * Speakers the Wiki labels by description get live's name and head, the eavesdrop's shots change with their lines, and a line that
   * moves the quest on does so as it is shown.
   */
  function handleDialogueLine(event) {
    if (event.pages?.some?.((page) => page?.page === TOBYN_PAGE) && quest.isComplete(event.player)) tobynAfterQuest(event);
    if (!isQuestPage(event.pages)) return;
    const { player, text } = event;
    const head = SPEAKER_HEADS.get(event.step?.speaker);
    if (head) {
      event.speakerId = head.id;
      event.speakerName = head.name;
    }
    if (event.playing?.page === PAGE) setRecordedHead(event, head?.name ?? event.step?.speaker);
    const step = LINE_STEPS.get(text);
    event.before = () => { if (!leftTalk(event)) step?.(player); };
  }

  /** A menu comes up after a line or an option, with no line of its own ("shows other options"): Alina's, in both her talks. */
  function handleDialogueMenu(event) {
    const { player, playing } = event;
    if (playing?.page === PAGE && leftTalk({ player, startedOn: talks.get(player)?.startedOn })) event.handled = true;
  }

  /** The recorded chat head of a line; one no public recording shows keeps the default. */
  function setRecordedHead(event, speaker) {
    const { player, step } = event;
    const speech = String(step.player ?? step.text ?? "").replace(/\s+/g, " ").trim();
    const head = CHATHEADS[typeof step.player === "string" ? "player" : speaker]?.[speech];
    if (head === undefined) return;
    // Two heads: the line's length turns on the player's name, and the head on whether it fills a third row.
    const [short, long] = Array.isArray(head) ? head : [head, head];
    const rows = short === long ? 0 : ChatTextLayout.wrap(speech.replace("[player name]", player.getDisplayName())).length;
    event.expression = rows > 2 ? long : short;
  }

  function shoot(player, shot) {
    if (quest.getStage(player) === STAGE_TAILED) Scenes.camera(player, ...shot);
  }

  /** Tobyn's briefing is over: the posts can be marked. */
  function startMarking(player) {
    if (quest.getStage(player) !== STAGE_REPORT) return;
    quest.setStage(player, STAGE_MARKING);
    syncGuardVarbits(player);
    ensureGuards(player);
  }

  function enterCellStage(player) {
    if (quest.getStage(player) === STAGE_ROOF) quest.setStage(player, STAGE_CELL);
  }

  function tobynAfterQuest(event) {
    if (event.player.getPacketSender().getVarbit(VARLAMORE_VISITED_VARBIT) === 1) {
      if (event.text === TOBYN_ASKS) event.text = TOBYN_GLAD;
      else if (TOBYN_NOT_BEEN.has(event.text)) event.skip = true;
    }
    event.expression = TOBYN_AFTER_HEADS.get(event.text) ?? event.expression;
  }

  /** A statement box held without its continue while the screen is dark (live's fades in the roof talk). */
  function fadedBox(event, holdTicks) {
    event.handled = true;
    event.box = { statement: true, holdTicks };
  }

  /** Scene directions and hand-ins carried by action/message steps. */
  function handleAction(event) {
    const { player, stepId } = event;
    if (isQuestPage(event.pages)) {
      if (leftTalk(event)) {
        event.handled = true;
        event.end = true;
        return;
      }
      takeChat(player);
    }
    switch (stepId) {
      case DELEGATION_SCENE_STEP: {
        // 1637: stage 4 and the fade at 7759, the delegation, music and camera at 7761-7762,
        // the fade in at 7763 and Alina again at 7776 once the delegation has walked in.
        holdTranscript(event, 17);
        if (quest.getStage(player) < STAGE_DELEGATION) quest.setStage(player, STAGE_DELEGATION);
        const generation = newScene(player);
        fadeOut(player);
        playCamera(player, CAMERA_DELEGATION);
        sceneLater(player, generation, 2, () => {
          startCutscene(player);
          place(player, SQUARE_PLAYER_TILE);
          player.getMovementQueue().setBlockMovement(true);
          playSceneSong(player, MUSIC_CHILDREN_OF_THE_SUN);
          ensureDelegation(player, true);
        });
        sceneLater(player, generation, 4, () => fadeIn(player, false));
        return;
      }
      case BAG_GUARD_OUT_STEP:
        // 1637 ticks 7783-7790: the guard walks out to Tobyn behind an empty box.
        holdTranscript(event, 7);
        playCamera(player, CAMERA_GUARD_OUT);
        guardLeavesCastle(player);
        return;
      case GUARD_PASSES_STEP:
        // 1637 ticks 7793-7801.
        holdTranscript(event, 8);
        playCamera(player, CAMERA_GUARD_PASSES);
        guardPassesAlina(player);
        return;
      case TAIL_BEGIN_STEP:
      case TAIL_RESTART_STEP: {
        // 1637: stage 6 and the fade at 7803, the camera back at 7805, Plots and Plans at 7806,
        // the fade in at 7808; the guard sets off a tick before it.
        if (quest.getStage(player) > STAGE_TAILING || tailSessions.has(player)) { // he is on his way already
          event.handled = true;
          event.end = true;
          return;
        }
        holdTranscript(event, 5);
        const generation = newScene(player);
        fadeOut(player);
        startTail(player, TAIL_GUARD_WAITS);
        sceneLater(player, generation, 2, () => {
          removeTracked(player, "scene-guard");
          removeTracked(player, "scene-tobyn");
          removeDelegation(player);
          ensureGroundNpcs(player);
          resetCamera(player);
          endCutscene(player, true);
        });
        sceneLater(player, generation, 3, () => {
          place(player, TAIL_PLAYER_TILE);
          playSceneSong(player, MUSIC_PLOTS_AND_PLANS);
        });
        sceneLater(player, generation, 5, () => fadeIn(player));
        return;
      }
      case EAVESDROP_BEGIN_STEP: // startEavesdrop has set the scene
      case INTERROGATION_BEGIN_STEP:
        event.handled = true;
        return;
      case EAVESDROP_END_STEP: {
        // 1637: stage 10 and the fade at 7985, back on the real map at the window at 7987, the fade in at 7989.
        holdTranscript(event, 4);
        const generation = newScene(player);
        if (quest.getStage(player) < STAGE_REPORT) quest.setStage(player, STAGE_REPORT);
        syncGuardVarbits(player);
        fadeOut(player);
        sceneLater(player, generation, 2, () => {
          removeEavesdropScene(player);
          removeDoorGuard(player);
          place(player, EAVESDROP_PLAYER_TILE);
          resetCamera(player);
          endCutscene(player);
          ensureGuards(player);
        });
        // 1637: the area's track (157) comes back with the fade-in at 7989.
        sceneLater(player, generation, 4, () => {
          restoreAreaSong(player);
          fadeIn(player);
        });
        return;
      }
      case ARREST_STEP: {
        // 1637: the fade and the box at 8073, the bandits gone at 8076 (stage 14), the fade in at 8077.
        fadedBox(event, 4);
        const generation = newScene(player);
        fadeOut(player);
        sceneLater(player, generation, 3, () => {
          if (quest.getStage(player) < STAGE_ARRESTED) quest.setStage(player, STAGE_ARRESTED);
          syncGuardVarbits(player);
          ensureGuards(player);
        });
        sceneLater(player, generation, 4, () => fadeIn(player));
        return;
      }
      case ESCORT_STEP: {
        // 1637: the fade and the box at 8085, the roof at 8088 (stage 16), the fade in at 8089, and the
        // interrogation's first line ("Ah, nilsal, sergeant.") as the box is continued.
        fadedBox(event, 4);
        event.box.pauseTicks = 1;
        event.after = () => { if (!leftTalk(event)) playTranscript(player, ITZLA_NPC_ID, roofVariant(player)); };
        const generation = newScene(player);
        fadeOut(player);
        sceneLater(player, generation, 3, () => escortToRoof(player));
        sceneLater(player, generation, 4, () => fadeIn(player));
        return;
      }
      case ENTER_CELL_STEP: {
        // 1637: stage 18 with the line before (8099), the fade at 8100, the cell, The Burning Sun and its camera at 8102-8103,
        // the fade in at 8104 and the first cell line at 8110.
        holdTranscript(event, 10);
        if (quest.getStage(player) < STAGE_CELL) quest.setStage(player, STAGE_CELL);
        const generation = newScene(player);
        fadeOut(player);
        sceneLater(player, generation, 2, () => {
          startCutscene(player);
          enterCellScene(player);
          playSceneSong(player, MUSIC_THE_BURNING_SUN);
          playCamera(player, CAMERA_CELL);
        });
        sceneLater(player, generation, 4, () => fadeIn(player, false));
        return;
      }
      case LEAVE_CELL_STEP: {
        // 1637: stage 20 and the fade at 8126, the roof at 8128, the fade in at 8130, Itzla at 8132.
        holdTranscript(event, 6);
        if (quest.getStage(player) < STAGE_LEFT_CELL) quest.setStage(player, STAGE_LEFT_CELL);
        const generation = newScene(player);
        fadeOut(player);
        sceneLater(player, generation, 2, () => {
          leaveCellScene(player);
          endCutscene(player);
        });
        sceneLater(player, generation, 4, () => {
          restoreAreaSong(player);
          fadeIn(player, false);
          letGo(player);
          player.getMovementQueue().setBlockMovement(true); // until his line is up
        });
        sceneLater(player, generation, 6, () => {
          lockedScenes.delete(player);
          player.getMovementQueue().setBlockMovement(false);
        });
        return;
      }
      case ITZLA_DEPARTS_STEP: {
        // 1637: the fade and the box at 8139, stage 22 and Itzla gone at 8142, the fade in at 8143.
        fadedBox(event, 4);
        const generation = newScene(player);
        fadeOut(player);
        sceneLater(player, generation, 3, () => {
          if (quest.getStage(player) < STAGE_ITZLA_LEFT) quest.setStage(player, STAGE_ITZLA_LEFT);
          removeTracked(player, "itzla");
        });
        sceneLater(player, generation, 4, () => fadeIn(player));
        return;
      }
      case COMPLETE_STEP:
        event.handled = true;
        removeCellScene(player);
        if (!quest.isComplete(player)) {
          player.getPacketSender().sendVarbit(QUESTCOMPLETE_TYPE_VARBIT, 2);
          quest.complete(player);
          syncGuardVarbits(player);
        }
        return;
      default:
        return;
    }
  }

  /**
   * The bandit-house door at stage 8. The eavesdrop starts by itself when the tail ends; the door
   * starts it for a save left at stage 8 (a logout mid-scene) and is claimed while it plays.
   */
  function handleDoorToggle(request) {
    if (request.handled) return;
    if (request.objectId !== BANDIT_DOOR_OBJECT_ID) return;
    const location = request.location;
    if (!location || location.x !== BANDIT_DOOR_TILE.x || location.y !== BANDIT_DOOR_TILE.y) return;
    const { player } = request;
    if (quest.getStage(player) !== STAGE_TAILED) return;
    request.handled = true;
    if (trackedNpcs.get(player)?.has(EAVESDROP_KEYS[0]) || doorGuards.has(player)) return;
    startEavesdrop(player);
  }

  /** Live marks a guard from up to three tiles off, without walking up to him (f5e4a7bb t8794). */
  function reachGuard(event) {
    if (GUARD_MARKABLE_IDS.has(event.npcId) && event.itemId === undefined) event.range = GUARD_MARK_RANGE;
  }

  function markGuard(event) {
    const { player, npcId } = event;
    const index = GUARD_UNMARKED_IDS.indexOf(npcId);
    if (index === -1) return false;
    const stage = quest.getStage(player);
    if (stage < STAGE_MARKING || stage >= STAGE_ARRESTED) return true;
    // Decide the message before mutating: the fourth mark must play the normal
    // variant even though the guard count reaches four. The stage stays 12 until the arrest.
    const rejected = markedGuardCount(player) >= CORRECT_GUARD_COUNT;
    if (!rejected) {
      setGuardMarked(player, index, true);
      syncGuardNpc(player, index);
    }
    markRejections.set(player, rejected);
    playTranscript(player, npcId, V_MARK);
    markRejections.delete(player);
    return true;
  }

  function unmarkGuard(event) {
    const { player, npcId } = event;
    const index = GUARD_MARKED_IDS.indexOf(npcId);
    if (index === -1) return false;
    const stage = quest.getStage(player);
    // Outside the marking there is no roster to update: a respawn here would stay in the square.
    if (stage < STAGE_MARKING || stage >= STAGE_ARRESTED) return true;
    setGuardMarked(player, index, false);
    syncGuardNpc(player, index);
    playTranscript(player, npcId, V_UNMARK);
    return true;
  }

  function markSchema(player) {
    if (Number(player.getAttribute(SCHEMA_ATTRIBUTE)) === SCHEMA_VERSION) return;
    player.setAttribute(SCHEMA_ATTRIBUTE, SCHEMA_VERSION);
  }

  /**
   * Before the native stage split, 22 meant "quest complete". Only saves
   * without the schema marker can be old, so they are moved to native 24.
   * Rewards are never re-paid: this only changes the stage.
   */
  function migrateLegacyStage(player) {
    if (Number(player.getAttribute(SCHEMA_ATTRIBUTE)) === SCHEMA_VERSION) return;
    if (quest.getStage(player) === 22) quest.setStage(player, STAGE_COMPLETE);
    markSchema(player);
  }

  function handleStageChanged(event) {
    if (event.key !== "children_of_the_sun" || !event.player) return;
    markSchema(event.player);
  }

  /** A save from the cell: the tiles its scene has the player on, up to the leaving fade, or the old instance tile. Nowhere else. */
  function strandedInCell(player) {
    const stage = quest.getStage(player), here = player.getLocation();
    const isAt = ({ x, y }) => here.equals(new Location(x, y, 2));
    if (stage >= STAGE_LEFT_CELL && isAt(LEGACY_CELL_EXIT)) return true;
    return stage >= STAGE_CELL && stage < STAGE_ITZLA_LEFT && CELL_PLAYER_TILES.some(isAt);
  }

  function handleLogin({ player }) {
    migrateLegacyStage(player);
    if (strandedInCell(player)) player.moveTo(new Location(ROOF_LANDING.x, ROOF_LANDING.y, ROOF_LANDING.z));
    ensureQuestNpcs(player);
    syncGuardVarbits(player);
    refreshQuestList(player);
  }

  /** Login bootstrap can clobber varps after the login hooks. Send the completion bits again. */
  function handleBootstrap({ player }) {
    if (!player) return;
    syncGuardVarbits(player);
  }

  function handleLogout({ player }) {
    if (!player) return;
    dropScene(player);
    chatOwners.delete(player);
    talks.delete(player);
    sceneSongs.delete(player);
    if (lockedScenes.delete(player)) letGo(player);
    resetCamera(player);
    removeTailGuard(player);
    removeDoorGuard(player);
    removeGuards(player);
    removeDelegation(player);
    removeEavesdropScene(player);
    removeCellScene(player);
    const tracked = trackedNpcs.get(player);
    if (tracked) {
      for (const npc of tracked.values()) api.removeNpc(npc);
      trackedNpcs.delete(player);
    }
  }

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>Alina told me about the Varlamorian delegation and I agreed to help.</str>",
        "<str>I tailed a suspicious guard and overheard a bandit plot to attack the</str>",
        "<str>delegation, then helped Sergeant Tobyn catch the four disguised bandits.</str>",
        "<str>Prince Itzla Arkan questioned one of the bandits, who revealed that the</str>",
        "<str>Teokan of Ralos was the target. Varlamore is now open for travel.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage >= STAGE_ROOF) {
      return [
        "Sergeant Tobyn has arrested the bandits.",
        "",
        "I should speak to <col=800000>Sergeant Tobyn</col> on the palace roof",
        "to help with the interrogation.",
      ];
    }
    if (stage >= STAGE_ARRESTED) {
      return [
        "Sergeant Tobyn has arrested the four bandits I pointed out.",
        "",
        "I should speak to <col=800000>Sergeant Tobyn</col> in Varrock Square.",
      ];
    }
    if (stage >= STAGE_MARKING) {
      // Counts every mark, right or wrong: the journal doesn't give the bandits away.
      const marked = markedGuardCount(player);
      return [
        "Sergeant Tobyn asked me to point out the four bandits disguised as guards.",
        "They are in the square or on the eastern road to the bank.",
        "",
        marked >= CORRECT_GUARD_COUNT
          ? "I have marked four guards. I should report back to <col=800000>Sergeant Tobyn</col>."
          : `I have marked ${marked} of the four guards.`,
      ];
    }
    if (stage >= STAGE_REPORT) {
      return [
        "<str>I followed the suspicious guard and overheard bandits planning to</str>",
        "<str>attack the Varlamorian delegation disguised as guards.</str>",
        "",
        "I should tell <col=800000>Sergeant Tobyn</col> in Varrock Square.",
      ];
    }
    if (stage >= STAGE_TAILED) {
      return [
        "The suspicious guard entered a house in south-east Varrock.",
        "",
        "I should listen at its door to hear what he is up to.",
      ];
    }
    if (stage >= STAGE_TAILING && !tailSessions.has(player)) {
      return [
        "I lost the suspicious guard with the large bag.",
        "",
        "I should speak to <col=800000>Alina</col> or <col=800000>Noah</col> in Varrock Square to try again.",
      ];
    }
    if (stage >= STAGE_TAILING) {
      return [
        "I am following the suspicious guard through south-east Varrock.",
        "",
        "I must stay hidden from him and not fall too far behind.",
      ];
    }
    if (stage >= STAGE_DELEGATION) {
      return [
        "The Varlamorian delegation has arrived at Varrock Palace.",
        "",
        "I noticed a guard carrying a suspiciously large bag.",
      ];
    }
    if (stage >= STAGE_STARTED) {
      return [
        "Alina told me about the delegation from Varlamore.",
        "",
        "I should ask her when the delegation will arrive.",
      ];
    }
    return [
      "I can start this quest by talking to <col=800000>Noah</col> or",
      "<col=800000>Alina</col> in Varrock Square, behind Eliza's stall.",
    ];
  }

  api.persistAttribute(MET_ALINA_ATTRIBUTE);
  api.persistAttribute(GUARDS_ATTRIBUTE);
  api.persistAttribute(TAIL_FAIL_ATTRIBUTE);
  api.persistAttribute(SCHEMA_ATTRIBUTE, 0);

  quest = registerQuest(api, {
    key: "children_of_the_sun",
    name: "Children of the Sun",
    varpId: VARP_CHILDREN_OF_THE_SUN,
    varbitId: STAGE_VARBIT,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 1,
    xpRewards: [],
    // The completion scroll's line (RSProx 1637 tick 8148).
    otherRewards: ["Access to Varlamore"],
    // The scroll shows a cooked chicken (fd0123f7 t845).
    scrollItemId: ItemIdentifiers.COOKED_CHICKEN,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    completionJingleId: COMPLETION_JINGLE,
    completionJingleLengthMs: 6325,
    buildJournal,
  });

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("npc-dialogue:line", handleDialogueLine);
  api.onCustomEvent("npc-dialogue:menu", handleDialogueMenu);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("quest:stage-changed", handleStageChanged);
  api.onCustomEvent("door:toggle", handleDoorToggle);
  api.onCustomEvent("interface:closed", handleInterfaceClosed);
  api.onCustomEvent("player:input", holdClosedWidget);
  holdSceneClicks(api, (player) => lockedScenes.has(player), leaveScene);
  api.onNpcRoute(reachGuard);
  api.onNpcInteraction("Guard", { Mark: markGuard, Unmark: unmarkGuard });
  api.onNpcsInteraction(["Alina", "Noah", "Sergeant Tobyn", "Prince Itzla Arkan"], { "Talk-to": talkTo });
  api.onPlayerProcess(handlePlayerProcess);
  api.onPlayerLogin(handleLogin);
  api.onCustomEvent("player:bootstrap-complete", handleBootstrap);
  api.onPlayerLogout(handleLogout);
};
