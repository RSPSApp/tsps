/**
 * Pandemonium (members).
 *
 * The words come from the "Pandemonium" transcript page; this plugin supplies the
 * variant selector for 'Squawking' Steve Beanie, Ribs, Junior Jim and the port
 * masters, the Talk-to takeover for Will and Anne (their spawned cache ids are not
 * the indexed ones, so the NpcDialogues id lookup cannot reach the quest page), the
 * prose-condition answers, the cached boat scene and shipyard interactions, the
 * ledger hand-ins, the journal and the rewards.
 *
 * Stages (varbit 18314 "sailing_intro", varp 4959 bits 0-5), exactly as live sends them and as
 * Quest Helper's loadSteps keys on them; each comes with the line in docs/quests/pandemonium
 * (rsprox 242 20261104T121356-9573646, a full run; rsprox 231/235 agree on the values):
 *   2 accepted the interview, 4 interview finished, 6 boarded Will and Anne's ship,
 *   8 briefed, 10 took the helm, 12 stopped at the wreck, 14 salvaging explained,
 *  16 washed ashore at the Pandemonium (Steve greets the player), 18 mid-welcome, 20 sent to Ribs,
 *  22 Ribs's tale done, 24 sent to Junior Jim, 26 cup offered, 28 cup given and the raft granted,
 *  30 cargo hold built (Jim provides its materials), 32 log given, 34 Jim's cargo request logged,
 *  36 boarded the raft, 38 docked at Port Sarim, 40 boarded again with the crate,
 *  42 docked at the Pandemonium, 44 crate delivered, 46 told Jim, 48 Old Grog departs, 50 complete.
 * Sibling bits of the same varp, re-sent on login: 18315 reached-wreck,
 * 18316 received-repair-kits (Jim stows them in the raft's hold at 44).
 *
 * Rewards (OSRS Wiki): 1 Quest point, 300 Sailing XP (plus 100 on delivering the cargo), access to
 * Sailing and The Pandemonium, a raft, 25 sawmill coupon (wood plank) and 2 repair kits (in the
 * raft's cargo hold) and a spyglass. Live has Chartin' Charles hand the spyglass out (rsprox 242,
 * 20261105T101904), not this quest, so the completion doesn't grant it (charting/Tutor.Charting.js).
 *
 * The intro HUD (345) with its step text (clientscript 627), the hint arrows, the crew's overhead
 * lines on the voyage and the quest's item boxes follow the rev 242 capture.
 *
 * Gaps/approximations:
 * - Will and Anne's tutorial ship is the shared `pandemonium_tutorial_ship` static ship
 *   (owner-only), with its rev 242 deck (helm, mast, sails, hook). Taking the helm uses the
 *   canonical controls and raising the sails starts a real BoatManager voyage; the player steers
 *   and stops at the wreck. Exact journey timing is not reproduced. Will or Anne points the way to the
 *   wreck (8-way compass) every 35 ticks outside gusts and calls the stop within 14 tiles of it.
 * - The raft and cargo route use the real Sailing system: Junior Jim grants a raft in the player's
 *   boat slot, the shipyard visit shows it and the cargo hold is built on its hotspot, and the crate
 *   is port task 599 (crate 32807) collected and delivered through the real ledger tables and
 *   Sailing's board/dock/leave events. Its delivery is only the quest's box and 100 XP.
 * - Deploy uses the captured private ship/shore maps, actors, cameras and human sequences;
 *   native Continue drives its canonical text.
 * - Old Grog has no transcript page of his own: his Talk-to and Steve's both play the finale
 *   variant on Steve's page; he is owner-spawned from the delivery and removed on "Old Grog departs.".
 * - Will and Anne have no post-quest variant in the dump, so a completed player falls through to
 *   their standard page. Their short "after starting the quest" variants lost their jump targets
 *   (and the offer variant its boarding action), so the full interview is replayed at stage 2 or 4.
 */
module.exports = function registerPandemoniumQuest(api) {
  const {
    GameObject,
    ItemIdentifiers,
    Location,
    NpcIdentifiers,
    ObjectIdentifiers,
    ObjectManager,
    ShopManager,
    Skill,
    TeleportHandler,
    TeleportType,
  } = api.core;
  const { registerQuest, questClosed, refreshQuestList, startTranscript } = require("../QuestRuntime");
  const { createQuestScenes, holdSceneClicks } = require("../QuestScenes");
  const Scenes = createQuestScenes(api);
  const { Sailing, BoatManager } = api.core;
  const StaticShips = require("../../skills/sailing/StaticShips.Sailing");
  const sailingContent = require("../../skills/sailing/SailingContent.Sailing");
  const Shipyard = require("../../skills/sailing/Shipyard.Sailing.js");
  const BoatFacilities = require("../../skills/sailing/BoatFacilities.Sailing");
  const Cargo = require("../../skills/sailing/Cargo.Sailing");
  const PortTasks = require("../../skills/sailing/porttasks/Common.PortTasks");
  const { ownsAnywhere } = require("../OwnedItems.Quests");
  const { aboard, onTheWay } = require("../../world/Landing");
  const { createTalkGuard, holdsChat, closeChat } = require("../pandemonium/Talk.Pandemonium");

  // NPCs (cache ids; NpcIdentifiers comments).
  const WILL_NPC_ID = NpcIdentifiers.WILL; // 14959, the cached boat scene's Will
  const ANNE_NPC_ID = NpcIdentifiers.ANNE_3; // 14964, the cached boat scene's Anne
  // Canonical base ids: the cache transform publishes the dialogue children above.
  const WILL_DOCK_RAW_NPC_ID = 14957; // sailing_intro_will_sarim -> 14959
  const WILL_BOAT_RAW_NPC_ID = 14958; // sailing_intro_will_boat -> 14959
  const ANNE_DOCK_RAW_NPC_ID = 14962; // sailing_intro_anne_sarim -> 14964
  const ANNE_BOAT_RAW_NPC_ID = 14963; // sailing_intro_anne_boat -> 14964
  const STEVE_RAW_NPC_ID = 14967; // steve_beanie -> 14968/14969
  const RIBS_RAW_NPC_ID = 14970; // sailing_intro_ribs -> 14971
  const JIM_RAW_NPC_ID = 14972; // junior_jim -> 14974
  const WILL_DOCK_HEAD_ID = WILL_DOCK_RAW_NPC_ID;
  const WILL_BOAT_HEAD_ID = WILL_BOAT_RAW_NPC_ID;
  const ANNE_DOCK_HEAD_ID = ANNE_DOCK_RAW_NPC_ID;
  const ANNE_BOAT_HEAD_ID = ANNE_BOAT_RAW_NPC_ID;
  const OLD_GROG_HEAD_ID = 14976;
  const OLD_GROG_RAW_NPC_ID = 14976; // sailing_intro_grog -> 14977
  const JIM_SHIPYARD_RAW_NPC_ID = 14973; // junior_jim_shipyard -> 14974
  const STEVE_NPC_ID = NpcIdentifiers.SQUAWKING_STEVE_BEANIE; // 14968
  const STEVE_NPC_ID_2 = NpcIdentifiers.SQUAWKING_STEVE_BEANIE_2; // 14969
  const RIBS_NPC_ID = NpcIdentifiers.RIBS; // 14971
  const JIM_NPC_ID = NpcIdentifiers.JUNIOR_JIM_2; // 14975, Junior Jim on the docks
  const OLD_GROG_NPC_ID = NpcIdentifiers.OLD_GROG; // 14977
  const PORT_MASTER_SARIM_NPC_ID = NpcIdentifiers.PORT_MASTER; // 15459, Port Sarim
  const PORT_MASTER_PANDEMONIUM_NPC_ID = NpcIdentifiers.PORT_MASTER_3; // 15461, The Pandemonium
  const STEVE_NPC_IDS = new Set([STEVE_NPC_ID, STEVE_NPC_ID_2]);
  const JIM_NPC_IDS = new Set([
    NpcIdentifiers.JUNIOR_JIM, // 14974
    JIM_NPC_ID,
  ]);

  // Items (cache ids; ItemIdentifiers comments).
  const OLD_CUP_ITEM_ID = ItemIdentifiers.OLD_CUP; // 31338
  const HAMMER_ITEM_ID = ItemIdentifiers.HAMMER; // 2347
  const SAW_ITEM_ID = ItemIdentifiers.SAW; // 8794
  const CAPTAINS_LOG_ITEM_ID = ItemIdentifiers.CAPTAINS_LOG; // 31985, sailing_log_initial
  const SAILING_LOG_ITEM_ID = ItemIdentifiers.CAPTAINS_LOG_2; // 31986, sailing_log: swapped in at stage 46
  const CRATE_OF_SHIP_PARTS_ITEM_ID = ItemIdentifiers.CRATE_OF_SHIP_PARTS_7; // 32807, quest crate
  const SAWMILL_COUPON_ITEM_ID = ItemIdentifiers.SAWMILL_COUPON_WOOD_PLANK_; // 32083
  const REPAIR_KIT_ITEM_ID = ItemIdentifiers.REPAIR_KIT; // 31964
  // Tutorial-box icons (rsprox 242: objectbox models).
  const SHIPWRIGHT_ICON_ITEM_ID = 32916; // shipwright_icon_dummy
  const PORT_TASK_ICON_ITEM_ID = 32913; // port_task_board_icon_dummy
  const DOCK_ICON_ITEM_ID = 32914;
  const LEDGER_ICON_ITEM_ID = 32915; // ledger_table_icon_dummy

  const SALVAGING_HOOK_BASE_OBJECT_ID = api.core.CacheDefinitions.getLocId("sailing_intro_salvaging_hook");
  // The native client sends the placed parent; a visible-child click resolves to the same hook.
  const SALVAGING_HOOK_OBJECT_ID = ObjectIdentifiers.SALVAGING_HOOK_2;

  const VARP_SAILING_INTRO = 4959; // "sailing_intro_primary"
  const VARBIT_SAILING_INTRO = 18314; // sailing_intro, varp 4959 bits 0-5
  const VARBIT_REACHED_WRECK = 18315; // sailing_intro_reached_wreck, bit 6
  const VARBIT_RECEIVED_REPAIR_KITS = 18316; // sailing_intro_received_repairkits, bit 7
  const SHOP_PANDEMONIUM_PUB = 1415; // shops.json "The Pandemonium (pub)"

  // The values are the ones live sends (381/PandemoniumDiscord captures), and the ones
  // Quest Helper's loadSteps keys on. The old 1..16 ladder was invented and never matched
  // the client's quest state.
  const STAGE_INTERVIEW_DONE = 4;
  const STAGE_BOARDED = 6;
  const STAGE_SAILING = 8;
  const STAGE_SAIL_ACCEPTED = 10;
  const STAGE_ARRIVED = 12;
  const STAGE_SALVAGE_READY = 14;
  const STAGE_SALVAGED = 16;
  const STAGE_WELCOMED = 18;
  const STAGE_SENT_TO_RIBS = 20;
  const STAGE_RIBS_DONE = 22;
  const STAGE_SENT_TO_JIM = 24;
  const STAGE_CUP_OFFERED = 26;
  const STAGE_CUP_GIVEN = 28;
  const STAGE_HOLD_BUILT = 30;
  const STAGE_LOG_GIVEN = 32;
  const STAGE_JOB_ACCEPTED = 34;
  const STAGE_RAFT_BOARDED = 36;
  const STAGE_PORT_SARIM = 38;
  const STAGE_CARGO_BOARDED = 40;
  const STAGE_PANDEMONIUM = 42;
  const STAGE_CARGO_DELIVERED = 44;
  const STAGE_JIM_DONE = 46;
  const STAGE_GROG_DONE = 48;
  const STAGE_COMPLETE = 50;
  const STAGE_STARTED = 2;

  const SAILING_XP = 300;
  const CARGO_DELIVERY_XP = 100;
  const SAWMILL_COUPONS = 25;
  const REPAIR_KITS = 2;
  const COMPLETION_JINGLE = 152; // "quest complete 1", in every public recording

  const STAGE_VERSION_ATTRIBUTE = "pandemonium:stage-version";
  const STAGE_VERSION = 3;
  const PAGE = "Pandemonium";
  const CARGO_GIFTS_ATTRIBUTE = "pandemonium:cargo-hold-gifts";
  /** Where Will and Anne's ship is ({ fineX, fineY, angle }), from the helm being taken; null before. */
  const TUTORIAL_POSITION_ATTRIBUTE = "pandemonium:tutorial-position";
  /** Off the ship during the voyage (by Will or Anne, the gangplank, a teleport or a death): a login stays ashore. */
  const TUTORIAL_ASHORE_ATTRIBUTE = "pandemonium:tutorial-ashore";
  const HINT_ARROW_VARBIT = 14192;
  // The intro HUD and its step text (overlay_hud, interface 345 sailing_intro_hud; clientscript 627
  // sailing_intro_hint picks the text, 0 or less hides it). Steps as rsprox 242 sends them.
  const OVERLAY_HUD_UID = (161 << 16) | 8;
  const SAILING_INTRO_HUD = 345;
  const SCRIPT_INTRO_HINT = 627;
  const HINT = Object.freeze({
    HIDDEN: 0, HELM: 1, HEADING: 2, STOP: 3, RESTART: 4, TRIM: 5, BOOST: 6, HOOK: 7,
    SAW: 8, HAMMER: 9, GANGPLANK: 10, HOTSPOT: 11, STOP_HERE: 12, DONE: -1,
  });
  // Deck-local hint arrows on the 2x5 tutorial ship and on the raft (rsprox 242).
  const ARROW_HELM = { x: 4, y: 5, height: 70, position: 3 };
  const ARROW_SAILS = { x: 4, y: 3, height: 250, position: 5 };
  const ARROW_HOOK = { x: 3, y: 2, height: 90, position: 3 };
  const ARROW_RAFT_HOTSPOT = { x: 3, y: 2, height: 30, position: 2 };
  // Shipyard arrows, world tiles.
  const ARROW_SAWS = { x: 2082, y: 2720, height: 60, position: 2 };
  const ARROW_HAMMERS = { x: 2082, y: 2721, height: 60, position: 2 };
  const ARROW_GANGPLANK = { x: 2087, y: 2724, height: 30, position: 5 };
  const START_HOOK = "quest:pandemonium:start";

  // Variant names (npc-dialogues.json, "Pandemonium" page).
  const WILL_START_VARIANT = "starting-off-talking-to-anne-or-will";
  const WILL_ABOARD_VARIANT = "at-the-boat-talking-to-anne-or-will";
  const WILL_SAIL_OFF_VARIANT = "at-the-boat-talking-to-will-or-anne-before-sailing-off";
  const WILL_DEPLOY_EARLY_VARIANT = "at-the-boat-deploying-the-salvaging-hook-before-sailing-off";
  const WILL_BACK_AT_PORT_VARIANT = "at-the-boat-talking-to-will-or-anne-back-at-port-sarim";
  const WILL_ARRIVAL_VARIANT = "reaching-the-salvaging-point";
  const WILL_ARRIVAL_AGAIN_VARIANT =
    "reaching-the-salvaging-point-talking-to-anne-or-will-after-they-explain-salvaging-or-interacting-with-the-helm-or-sails";
  const WILL_DEPLOY_VARIANT = "reaching-the-salvaging-point-deploying-the-salvaging-hook";
  const WILL_SWIM_VARIANT = "reaching-the-salvaging-point-swimming-to-shore";
  const STEVE_FIRST_VARIANT = "at-the-pandemonium-talking-to-squawking-steve-beanie";
  const STEVE_ASKED_AGAIN_VARIANT = "at-the-pandemonium-talking-to-squaking-steve-beanie-again";
  const STEVE_AFTER_RIBS_VARIANT = "at-the-pandemonium-talking-to-squawking-steve-beanie-again";
  const STEVE_SUBSEQUENT_VARIANT = "at-the-pandemonium-subsequent-dialogue-with-squawking-steve-beanie";
  const STEVE_FINALE_VARIANT = "talking-to-steve";
  const STEVE_POST_QUEST_VARIANT = "talking-to-steve-talking-to-steve-again-after-old-grog-departs";
  const RIBS_FIRST_VARIANT = "at-the-pandemonium-talking-to-ribs";
  const RIBS_AGAIN_VARIANT = "at-the-pandemonium-talking-to-ribs-again";
  const JIM_TRADE_VARIANT = "talking-to-junior-jim";
  const JIM_NO_CUP_VARIANT =
    "talking-to-junior-jim-talking-to-junior-jim-again-before-showing-him-the-cup-or-using-the-cup-on-him";
  const JIM_SHIPYARD_RETURN_VARIANT = "the-shipyard-talking-to-junior-jim-again-2";
  const JIM_SHIPYARD_AGAIN_VARIANT = "the-shipyard-talking-to-junior-jim-again";
  const JIM_AFTER_CUP_VARIANT = "talking-to-junior-jim-talking-to-junior-jim-after-giving-him-the-cup";
  const JIM_AFTER_LOG_VARIANT = "the-shipyard-talking-to-junior-jim-after-he-gives-you-the-captain-s-log";
  const JIM_CARGO_PROGRESS_VARIANT = "at-the-pandemonium-talking-to-junior-jim-after-he-asks-for-the-cargo";
  const JIM_DELIVERED_VARIANT = "at-the-pandemonium-talking-to-junior-jim-after-depositing-the-cargo";
  const JIM_CRATE_HAMMERS_VARIANT = "the-shipyard-taking-from-the-crate-of-hammers";
  const JIM_CRATE_SAWS_VARIANT = "the-shipyard-taking-from-the-crate-of-saws";
  const JIM_SCHEMATICS_BEFORE_VARIANT = "the-shipyard-modify-boat-schematics-before-building-the-cargo-hold";
  const JIM_SCHEMATICS_AFTER_VARIANT = "the-shipyard-attempting-to-modify-the-cargo-hold";
  const JIM_BUILD_VARIANT = "the-shipyard-building-the-cargo-hold";
  const PORT_MASTER_SARIM_VARIANT = "at-port-sarim-talking-to-the-port-master";
  const PORT_MASTER_PANDEMONIUM_VARIANT = "at-the-pandemonium-talking-to-the-port-master";
  const PORT_MASTER_DONE_VARIANT = "at-the-pandemonium-talking-to-the-port-master-after-dropping-off-the-cargo";

  // Condition step ids on the "Pandemonium" page (research pack).
  const CANNOT_START_CONDITION_ID = "W3C3C9";
  const INTERVIEW_NO_SPACE_CONDITION_ID = "CCJ1aq";
  const BACK_NO_SPACE_CONDITION_ID = "jS98T4";
  const DEPLOY_NO_SPACE_CONDITION_ID = "XUpDAq";
  const STEVE_NOT_ASKED_CONDITION_ID = "CNjUL8";
  const CUP_RECOVERY_NO_SPACE_CONDITION_ID = "43Ms0-";
  const LOST_OLD_CUP_CONDITION_ID = "A7s0Gf";
  const LOST_CUP_CONDITION_ID = "hf2_5G";
  /** "I think I might have lost a cup here." in each of Steve's menus: before Ribs, after him, and once sent to Jim. */
  const ASK_STEVE_FOR_CUP_CONDITION_IDS = new Set(["-1Fgxk", "pAfp8-", "4sgadi"]);
  const HAS_CUP_CONDITION_ID = "a8695u";
  const NO_BOTH_TOOLS_CONDITION_ID = "WjitRI";
  const HAS_BOTH_TOOLS_CONDITION_ID = "3rjK-a";
  const NO_HAMMER_CONDITION_ID = "Q7H8oK";
  const HAS_HAMMER_CONDITION_ID = "xuFc3_";
  const NO_SAW_CONDITION_ID = "N0YXhs";
  const HAS_SAW_CONDITION_ID = "VWaptx";
  const LOG_NO_SPACE_CONDITION_ID = "K30w8b";
  const LOG_AGAIN_NO_SPACE_CONDITION_ID = "JFe9GO";
  const SARIM_HAS_CARGO_CONDITION_ID = "abPgqO";
  const JIM_NO_CARGO_CONDITION_ID = "dnoJFg";
  const JIM_HAS_CARGO_CONDITION_ID = "p6q3K5";
  const PAN_NO_CARGO_CONDITION_ID = "ypYvbi";
  const PAN_HAS_CARGO_CONDITION_ID = "TpqvDF";

  // Message/action step ids whose side effects this plugin performs.
  const BOARD_SHIP_ACTION_ID = "BDfVg8";
  const GO_BACK_TO_PORT_ACTION_ID = "VuZpfc";
  const GO_BACK_TO_SHIP_ACTION_ID = "Nm7LVw";
  const SALVAGE_MESSAGE_ID = "p40qKY";
  const SHOW_SALVAGE_MESSAGE_ID = "tHqfi7";
  const PUSH_OVERBOARD_ACTION_ID = "hQBGdU";
  const WALK_TO_PANDEMONIUM_ACTION_ID = "dpOs4I";
  const CUP_RECOVERY_MESSAGE_ID = "P7HYtI";
  const GIVE_CUP_MESSAGE_ID = "jkS3Ej";
  const GO_TO_SHIPYARD_ACTION_ID = "TIfJ86";
  const TAKE_HAMMER_MESSAGE_ID = "niwCRR";
  const TAKE_SAW_MESSAGE_ID = "CnlEDp";
  const BUILD_HOLD_MESSAGE_ID = "bu1EIn";
  const BACK_TO_PANDEMONIUM_ACTION_ID = "HrNl3J";
  const LOG_GIVEN_MESSAGE_ID = "7jgwOg";
  const LOG_AGAIN_GIVEN_MESSAGE_ID = "g4CUrq";
  const CARGO_REQUEST_MESSAGE_ID = "DgYchr";
  const TAKE_CARGO_MESSAGE_ID = "8bdD6i";
  const DELIVER_CARGO_MESSAGE_ID = "Bvs9Sf";
  const OLD_GROG_DEPARTS_MESSAGE_ID = "C5l2Ww";
  const QUEST_COMPLETE_ACTION_ID = "SJ3WVd";
  const OPEN_SHOP_ACTION_ID = "n-AhO0";

  // Option and line texts the stage changes key on.
  const BOARDING_DONE_LINE = "Take the helm when ready.";
  const INTERVIEW_DONE_LINE = "Just let us know when you're ready, and we'll hop aboard!";
  // Live's stage lines (rsprox 242 20261104T121356, matching Quest Helper's 16..28 steps).
  const STEVE_WELCOME_LINE = "Aye! To be sure! This here is the finest establishment";
  const STEVE_RIBS_LINE = "speak to Ribs";
  const RIBS_END_LINE = "You should talk to Steve. He already put out a bounty";
  const STEVE_BOUNTY_END_LINE = "Jolly Roger!";
  const JIM_FETCH_TOOLS_LINE = "You'll want to grab yourself some tools from the crates over there, mate. After that, just use the gangplank to hop onto your raft. Once you're on board, you can get to work.";
  const JIM_HAS_TOOLS_LINE = "Just use the gangplank over there to hop onto your raft. Once you're on board, you can use your tools to build a cargo hold. Don't worry about the materials, mate. I'm supplying those this time.";
  const JIM_CUP_LINE = "Er... I do have this cup I found.";
  const SIGH_LINE = "*sigh*";
  /**
   * Head animations by speaker ("player" for the player) and transcript text, from the recordings the quest's docs page
   * lists. A line with the player's name has the animation of its one-row form.
   */
  const CHATHEADS = require("../data/pandemonium-chatheads.json");
  const NAME_PLACEHOLDER = "[player name]";
  const JIM_CARGO_HOLD_GIFTS_LINE = "I've also chucked some useful bits and bobs in your cargo hold.";
  const JIM_FAREWELL_LINE = "Don't mention it, mate.";

  // Quest-only scenery and teleport tiles (quest-helper/cache positions; the ledgers and
  // gangplank are absent from this world's maps, the boat deck is the cache's own scene).
  // The tutorial ship is the shared static-ship blueprint (owner-only for this player), with
  // its captured helm, sails and salvaging hook. The wreck is already in the real world map.
  const TUTORIAL_SHIP_ID = "pandemonium_tutorial_ship";
  const TUTORIAL_SHIP_TRACKS = StaticShips.definitions.get(TUTORIAL_SHIP_ID).musicTracks;
  const TUTORIAL_WILL_TILE = { x: 4, y: 3 };
  const TUTORIAL_ANNE_TILE = { x: 3, y: 2 };
  /** On the dock beside Will (3024,3208) and Anne (3025,3209), where live's players talk to them (rsprox 242). */
  const PORT_SARIM_TILE = { x: 3025, y: 3208, z: 0 };
  const PORT_SARIM_DOCK_ID = "port_sarim";
  const SOUND_BOARD_SHIP = 10754;
  const PANDEMONIUM_LANDING_TILE = { x: 3069, y: 2987, z: 0 };
  const PANDEMONIUM_PUB_TILE = { x: 3050, y: 2967, z: 0 };
  const SHIPYARD_TILE = { x: 2084, y: 2730, z: 0 };
  const STEVE_SPAWN_TILE = { x: 3050, y: 2966, z: 0 };
  const RIBS_SPAWN_TILE = { x: 3051, y: 2974, z: 0 };
  const OLD_GROG_SPAWN_TILE = { x: 3049, y: 2968, z: 0 }; // rsprox 242, from the cargo delivery
  const JIM_SHIPYARD_TILE = { x: 2083, y: 2724, z: 0 }; // rsprox 242, the quest's shipyard visit
  // The table's access mask (27) leaves one side open, south at rotation 0; live uses Port Sarim's
  // from the east (3029,3194) and the Pandemonium's from the west (3060,2985) (rsprox 242, local
  // 1002482). At rotation 0 the Pandemonium's open side is a barrel of fish, so it was unreachable.
  const PORT_SARIM_LEDGER_TILE = { x: 3028, y: 3194, rotation: 3 };
  const PANDEMONIUM_LEDGER_TILE = { x: 3061, y: 2985, rotation: 1 };
  const PORT_SARIM_LEDGER_BASE = api.core.CacheDefinitions.getLocId("dock_loading_bay_ledger_table_port_sarim");
  const PANDEMONIUM_LEDGER_BASE = api.core.CacheDefinitions.getLocId("dock_loading_bay_ledger_table_pandemonium");

  let quest;
  let questObjectsInstalled = false;
  const steveByPlayer = new WeakMap();
  const ribsByPlayer = new WeakMap();
  const boatCrewByPlayer = new WeakMap();
  const oldGrogByPlayer = new WeakMap();

  /** Alive, logged in and not on a teleport. */
  const settled = (player) => player.isRegistered() && player.getHitpoints() > 0 && !player.isDying && !player.isTeleportingReturn?.();
  /** Every talk, menu and box of the quest goes on only where its player is. */
  const Talk = createTalkGuard({ page: PAGE, settled, tasks: api.core });
  /** The quest's talks have an owner, which tells their chatbox from any other. */
  const play = (player, npcId, page, variant, select, npc) => startTranscript(api, player, npcId, page, variant, select, npc, { scoped: true });
  /** Any chatbox at all: a talk, a menu, or a message or item box sent on its own, which no dialogue stands behind. */
  const chatboxUp = (player) => player.getPacketSender().getChatboxGroupId() >= 0;
  const inChat = (player) => Scenes.chatOpen(player) || chatboxUp(player);
  const held = (player, itemId, amount = 1) => player.getInventory().getAmount(itemId) >= amount;
  /** Carried, banked or on the ground: Steve hands out no second cup. Junior Jim wants the one in the pack. */
  const ownsCup = (player) => ownsAnywhere(api, player, OLD_CUP_ITEM_ID);
  /** The log Jim gives, or the full one it becomes. */
  const ownsLog = (player) => ownsAnywhere(api, player, CAPTAINS_LOG_ITEM_ID) || ownsAnywhere(api, player, SAILING_LOG_ITEM_ID);
  const freeSlots = (player) => player.getInventory().getFreeSlots();
  const isSteve = (npcId) => STEVE_NPC_IDS.has(npcId);
  const isJim = (npcId) => JIM_NPC_IDS.has(npcId);

  const QUEST_PORT_TASK_ID = 599; // "Pandemonium ship part delivery" (data/port-tasks.json)
  const PANDEMONIUM_DOCK_ID = "the_pandemonium";

  /** Jim gives the cup's new owner a raft in their next free boat slot, as live does. */
  function grantRaft(player) {
    const state = player.getSailing?.();
    if (!state) return;
    if (state.boats.some((boat) => boat.type === "raft")) return;
    const raft = Sailing.giveBoat(player, "raft", PANDEMONIUM_DOCK_ID);
    if (!raft) return;
    // The quest gives a bare raft: the cargo hold is built at the shipyard.
    raft.facilities = new Array(BoatFacilities.hotspotsOf(raft.type).length).fill(0);
  }

  /** Puts Jim's cargo task in the player's first port-task slot, as the log does. */
  function assignCargoTask(player) {
    const slots = PortTasks.slots(player);
    if (slots.some((slot) => slot?.id === QUEST_PORT_TASK_ID)) return true;
    const index = slots.findIndex((slot) => !slot);
    if (index < 0) return false;
    slots[index] = { id: QUEST_PORT_TASK_ID, taken: 0, delivered: 0 };
    PortTasks.setSlots(player, slots);
    return true;
  }

  function questRaft(player) {
    return player.getSailing?.()?.boats.find((boat) => boat.type === "raft");
  }

  /**
   * `::quest pandemonium reset` starts the quest over, so the crate it handed out and the task
   * slot it took go with it. Otherwise the slot keeps a crate counted as taken that no longer
   * exists, and the cargo port refuses to hand out a replacement (#6878).
   */
  function resetCargo(player) {
    PortTasks.releaseTask(player, QUEST_PORT_TASK_ID);
    if (PortTasks.heldCrate(player) === CRATE_OF_SHIP_PARTS_ITEM_ID) PortTasks.putDown(player);
    for (const boat of player.getSailing?.()?.boats ?? []) {
      if (!(boat.cargo ?? []).some((slot) => slot?.id === CRATE_OF_SHIP_PARTS_ITEM_ID)) continue;
      boat.cargo = boat.cargo.map((slot) => (slot?.id === CRATE_OF_SHIP_PARTS_ITEM_ID ? null : slot));
    }
  }

  /** Live words the warning for Jim's crate itself, with two answers (rsprox 242, tick 3941). */
  function questCargoWarning(prompt) {
    const raft = questRaft(prompt.player);
    if (quest.isComplete(prompt.player) || !raft || prompt.boat?.slot !== raft.slot
      || Cargo.countIn(raft, CRATE_OF_SHIP_PARTS_ITEM_ID) < 1) return;
    prompt.title = "Jim's cargo is still in the cargo hold.";
    prompt.options = [prompt.options[0], prompt.options[prompt.options.length - 1]];
  }

  /** Sailing's own board/leave events carry the quest's boat legs. */
  function handleBoarded({ player }) {
    handleShipyardBoarded({ player });
    const stage = quest.getStage(player);
    if (stage === STAGE_JOB_ACCEPTED) {
      quest.setStage(player, STAGE_RAFT_BOARDED);
      return;
    }
    if (stage === STAGE_PORT_SARIM) quest.setStage(player, STAGE_CARGO_BOARDED);
  }

  function handleLeft({ player, reason }) {
    if (reason !== "disembark") return;
    shipyardHint(player);
    const stage = quest.getStage(player);
    if (stage === STAGE_RAFT_BOARDED) quest.setStage(player, STAGE_PORT_SARIM);
    else if (stage === STAGE_CARGO_BOARDED) quest.setStage(player, STAGE_PANDEMONIUM);
  }

  function teleport(player, tile, onArrival) {
    TeleportHandler.teleport(player, new Location(tile.x, tile.y, tile.z), TeleportType.NORMAL, false, onArrival);
  }

  /**
   * Moves the player once the dialogue has closed. A step's teleport closes the chatbox
   * (TeleportHandler.onTeleporting), which would cut off the lines that follow it in the
   * transcript (TIfJ86, HrNl3J, dpOs4I), so those wait for the chatbox to be gone.
   */
  function teleportAfterDialogue(player, tile, onArrival, here = onTheWay(player)) {
    const { CountdownTask, TaskManager, MultiChatboxPrompt } = api.core;
    TaskManager.submit(
      new CountdownTask(player, 1, () => {
        if (!settled(player) || !here()) return;
        const chatbox = player.getDialogueManager?.()?.isActive?.() === true
          || (MultiChatboxPrompt?.getPending?.(player) ?? null) !== null;
        if (chatbox) {
          teleportAfterDialogue(player, tile, onArrival, here);
          return;
        }
        teleport(player, tile);
        onArrival?.();
      })
    );
  }

  function removeTracked(player, map) {
    const npc = map.get(player);
    if (npc) api.removeNpc(npc);
    map.delete(player);
  }

  function hasNpcNear(player, npcId, tile, range = 10) {
    for (const npc of api.getWorld().getNpcs()) {
      if (npc.getId?.() !== npcId) continue;
      // Another player's owner-only spawn is invisible here and must not stand in for ours.
      if (npc.isOwnerOnly?.() && npc.getOwner?.() !== player) continue;
      const location = npc.getLocation?.();
      if (!location || location.getZ() !== tile.z) continue;
      if (Math.max(Math.abs(location.getX() - tile.x), Math.abs(location.getY() - tile.y)) <= range) {
        return true;
      }
    }
    return false;
  }

  function spawnOwnerNpc(npcId, tile, owner) {
    return api.spawnNpc({
      id: npcId,
      x: tile.x,
      y: tile.y,
      z: tile.z,
      wanderRadius: 0,
      owner,
      ownerOnly: true,
    });
  }

  const TRAVEL_FADE_CYCLES = 15;
  const MINIMAP_STATE_VARBIT = 6719;
  const MINIMAP_OFF = 2;
  const tutorialScenes = new Map();
  const salvageScenes = new Map();
  /** Players in the dark outside the salvage set (playHeld). */
  const heldScenes = new Map();
  const inHeldScene = (player) => heldScenes.has(player) || salvageScenes.has(player);
  // Live's two sets after Deploy (rsprox 242, 1002482 ticks 3322 and 3408): 13x13 chunks of the sea round the
  // Pandemonium, with the 8x8 ship map laid over the middle of the first.
  const SET_CHUNKS = 13;
  const SHIP_CHUNKS = 8;
  const SHIP_OFFSET = 3;
  const SEA_MAP = { x: 2984, y: 2984 };
  const SALVAGE_MAP = { x: 1472, y: 4480 };
  const SHORE_MAP = { x: 2984, y: 2944 };
  const SHORE_EXIT = { x: 3049, y: 2970, z: 0 };
  const WILL_CUTSCENE_ID = api.core.CacheDefinitions.getNpcId("sailing_intro_will_cutscene");
  const ANNE_CUTSCENE_ID = api.core.CacheDefinitions.getNpcId("sailing_intro_anne_cutscene");
  // The player walks these as the beach fades out (rsprox 242, 1002482 ticks 3417-3420).
  const SHORE_WALK = [[1, -1], [1, -1], [0, -1], [0, -1]];
  const SHORE_FADE_CYCLES = 80;
  const FOV_CLAMP_VARBIT = 4606;
  const SALVAGE_FOV_CLAMP = 3;
  const JIM_FOV_CLAMP = 4;
  const DRAW_DISTANCE_OVERRIDE_VARBIT = 18141;
  const HIDE_ROOFTOPS_OVERRIDE_VARBIT = 17775;
  const AREA_SOUNDS_OVERRIDE_VARP = 5588;
  const AREA_SOUNDS_VOLUME_VARP = 5589;
  const SCRIPT_SET_DRAW_DISTANCE = 6021;
  const MEDALLION_ITEM_ID = api.core.CacheDefinitions.getObjId("sailing_intro_medallion");
  const SCENE_SEQUENCES = Object.fromEntries(Object.entries({
    lower: "sailing_human_salvage_hook_kandarin_2x5_drop01",
    reset: "sailing_human_salvage_hook_kandarin_2x5_reset01",
    overboard: "sailing_intro_human_overboard",
    push: "sailing_intro_anne_push",
    floor: "human_onfloor",
    getUp: "human_getup_priority_10",
  }).map(([key, name]) => [key, api.core.CacheDefinitions.getSeqId(name)]));

  class SalvageSceneArea extends api.core.TemplatedInstanceArea {
    constructor(scene) {
      super(SET_CHUNKS, SET_CHUNKS);
      this.scene = scene;
      this.copyMap(SEA_MAP, SET_CHUNKS, 0);
      this.copyMap(SALVAGE_MAP, SHIP_CHUNKS, SHIP_OFFSET);
      this.source = { x: SALVAGE_MAP.x - SHIP_OFFSET * 8, y: SALVAGE_MAP.y - SHIP_OFFSET * 8 };
    }
    getName() { return "Pandemonium"; }
    sourceTile(x, y, z) { return this.tile(x - this.source.x, y - this.source.y, z); }
    /** Copies `size` x `size` chunks of every plane to `offset` chunks in from the set's south-west corner. */
    copyMap(source, size, offset) {
      for (let z = 0; z < 4; z++) this.copySquare(size, source.x / 8, source.y / 8, z, offset, offset, z, 0);
    }
    showShore() {
      this.copyMap(SHORE_MAP, SET_CHUNKS, 0);
      this.source = SHORE_MAP;
    }
    getMusicTrack() { return this.scene.silent ? api.core.Music.SILENCE_TRACK : null; }
    getMusicTracks() { return this.scene.silent ? null : TUTORIAL_SHIP_TRACKS; }
    canTeleport() { return false; }
    canAttack() { return false; }
    npcAggression() { return false; }
    process(mobile) {
      if (mobile === this.scene.player && !canContinueSalvage(this.scene)) endSalvageScene(mobile);
    }
    postLeave(mobile, logout) {
      if (mobile === this.scene.player && salvageScenes.get(mobile) === this.scene) {
        endSalvageScene(mobile, { logout, restore: false, relocate: logout });
      }
      super.postLeave(mobile, logout);
    }
  }

  function canContinueSalvage(scene) {
    const player = scene.player;
    if (salvageScenes.get(player) !== scene || !player.isRegistered() || player.getHitpoints() <= 0 || player.isDying
      || quest.getStage(player) !== STAGE_SALVAGE_READY) return false;
    // The screen goes dark aboard the ship; the set follows two ticks later.
    // The set lets go of someone moved out of it only later in the tick, so their tile answers.
    if (scene.area ? player.getPrivateArea() !== scene.area || !scene.area.contains(player.getLocation())
      : !onShip(player, tutorialScene(player))) return false;
    // A message or item box sent on its own leaves the dialogue as it is, so the chatbox answers too.
    return scene.phase === "dialogue" ? holdsChat(player, scene.dialogueOwner)
      : player.getDialogueManager().getCurrent() === scene.holdDialogue && player.getPacketSender().getChatboxOwner() === scene.holdOwner;
  }

  function salvageLater(scene, ticks, action) {
    Scenes.later(scene, ticks, () => {
      if (salvageScenes.get(scene.player) !== scene) return;
      if (!canContinueSalvage(scene)) return endSalvageScene(scene.player);
      action();
    });
  }

  function holdSalvage(scene, phase) {
    const player = scene.player;
    const previousPlayback = scene.playback;
    scene.playback?.cancel?.();
    // A synchronous close callback may have opened a different feature's prompt.
    if (previousPlayback && inChat(player)) { endSalvageScene(player); return false; }
    scene.phase = phase;
    scene.holdOwner = Object.freeze({});
    player.getPacketSender().withChatboxOwner(scene.holdOwner, () => Scenes.hold(player));
    scene.holdDialogue = player.getDialogueManager().getCurrent();
    return true;
  }

  /**
   * A look at the scene on every tick, before the player's packets: another chat has ended it by then, so its Continue
   * is its own. The set's own look comes after them, and there is none while the scene is still aboard.
   */
  function watchSalvage(scene) {
    const { Task, TaskManager } = api.core;
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, scene, false); }
      execute() {
        if (salvageScenes.get(scene.player) !== scene) this.stop();
        else if (!canContinueSalvage(scene)) endSalvageScene(scene.player);
      }
    })());
  }

  function salvagePose(scene, mobile, sequence) {
    const animation = new api.core.Animation(sequence);
    mobile.performAnimation(animation);
    if (mobile === scene.player && mobile.getAnimation() === animation) scene.playerAnimationGeneration = mobile.getAnimationGeneration();
  }

  function salvageCamera(scene, move, look) {
    const from = scene.area.sourceTile(move[0], move[1], scene.plane);
    const to = scene.area.sourceTile(look[0], look[1], scene.plane);
    scene.player.getPacketSender()
      .sendCameraMoveTo(from.getX(), from.getY(), 550, { rate: 232, rate2: 100, heightRelative: false })
      .sendCameraLookAt(to.getX(), to.getY(), 350, { rate: 232, rate2: 100, heightRelative: false });
  }

  function playSalvage(scene, variant = WILL_DEPLOY_VARIANT, select) {
    scene.phase = "dialogue";
    scene.variant = variant;
    const npc = variant === WILL_DEPLOY_VARIANT ? scene.will : null;
    scene.playback = { player: scene.player, npc, npcId: npc?.getId() ?? STEVE_NPC_ID,
      variant: { page: PAGE, variant }, exact: true, select };
    api.emitCustomEvent("npc-dialogue:start", scene.playback);
    scene.dialogueOwner = scene.player.getDialogueManager().getOwner();
    if (!scene.playback.handled || !scene.player.getDialogueManager().isActive()) endSalvageScene(scene.player);
  }

  /** Live's view of a cutscene beside cutscene_status: field of view, draw distance, roofs and area sounds. */
  function salvageView(player, on) {
    player.getPacketSender().sendVarbit(FOV_CLAMP_VARBIT, on ? SALVAGE_FOV_CLAMP : 0)
      .sendVarbit(DRAW_DISTANCE_OVERRIDE_VARBIT, on ? 1 : 0).sendVarbit(HIDE_ROOFTOPS_OVERRIDE_VARBIT, on ? 1 : 0)
      .sendConfig(AREA_SOUNDS_VOLUME_VARP, on ? 25 : 0).sendConfig(AREA_SOUNDS_OVERRIDE_VARP, on ? 1 : 0)
      .sendInterfaceScript(SCRIPT_SET_DRAW_DISTANCE);
  }

  /**
   * rsprox 242, ticks from the hook: 0 the screen fades out aboard the ship, 2 the player is in the set, 3 the
   * camera, 4 the fade in, 6 "Right then" (1001910, 1001955, 1002185 and 1002482 alike).
   */
  function beginSalvageScene(player) {
    if (salvageScenes.has(player)) return;
    const ship = tutorialScene(player);
    const scene = { player, actors: [], phase: "opening", plane: 1, area: null };
    salvageScenes.set(player, scene);
    player.getMovementQueue().reset().setBlockMovement(true);
    ship?.will?.setPositionToFace?.(player.getLocation());
    closeIntroHud(player);
    clearArrow(player);
    Scenes.fade(player, true);
    if (!holdSalvage(scene, "opening")) return;
    watchSalvage(scene);
    salvageLater(scene, 2, () => enterSalvageSet(scene));
    // The owner and actors must receive their new native map/NPC context before the camera.
    salvageLater(scene, 3, () => salvageCamera(scene, [1490, 4513], [1510, 4508]));
    salvageLater(scene, 4, () => Scenes.fade(player, false));
    salvageLater(scene, 6, () => playSalvage(scene));
  }

  function enterSalvageSet(scene) {
    const { player } = scene;
    endTutorialShip(player, undefined, true);
    scene.area = new SalvageSceneArea(scene);
    scene.area.enter(player);
    player.moveTo(scene.area.sourceTile(1498, 4510, 1));
    player.setPositionToFace(scene.area.sourceTile(1493, 4510, 1));
    Scenes.controls(player, true, true);
    salvageView(player, true);
    for (const [key, id, x, y] of [["will", WILL_CUTSCENE_ID, 1498, 4512], ["anne", ANNE_CUTSCENE_ID, 1499, 4511]]) {
      const at = scene.area.sourceTile(x, y, 1);
      const npc = api.spawnNpc({ id, x: at.getX(), y: at.getY(), z: 1, owner: player, ownerOnly: true, wanderRadius: 0 });
      scene.area.add(npc);
      scene.actors.push(npc);
      scene[key] = npc;
      npc.setPositionToFace(scene.area.sourceTile(1498, 4510, 1));
    }
    player.getPacketSender().sendCameraTarget({ player: player.getIndex() });
  }

  function lowerSalvageHook(scene) {
    if (!holdSalvage(scene, "lowering")) return;
    salvagePose(scene, scene.player, SCENE_SEQUENCES.lower);
    salvageLater(scene, 3, () => salvagePose(scene, scene.player, SCENE_SEQUENCES.reset));
    salvageLater(scene, 5, () => {
      salvagePose(scene, scene.player, api.core.Animation.DEFAULT_RESET_ANIMATION.getId());
      playSalvage(scene, WILL_DEPLOY_VARIANT,
        steps => !ownsCup(scene.player) && freeSlots(scene.player) < 1
          ? steps.slice(0, 1) : steps.slice(steps.findIndex(step => step.id === SALVAGE_MESSAGE_ID)));
    });
  }

  /** A step towards Will before "What do you make of these?"; live shows an empty box for that one tick. */
  function approachSalvageCrew(scene) {
    scene.player.getMovementQueue().stepWhileHeld(0, 1);
    salvageLater(scene, 1, () => {
      scene.player.setPositionToFace(scene.will.getLocation());
      scene.anne.setPositionToFace(scene.area.sourceTile(1498, 4511, 1));
    });
  }

  /** rsprox 242, ticks from Anne's last line: 0 the push, 1 the fade out, 7 the shore, 11 the fade in, 14 "Eugh...". */
  function pushFromSalvageShip(scene) {
    if (!holdSalvage(scene, "overboard")) return;
    const { player } = scene;
    salvagePose(scene, player, SCENE_SEQUENCES.overboard);
    salvagePose(scene, scene.anne, SCENE_SEQUENCES.push);
    salvageLater(scene, 1, () => {
      scene.silent = true;
      Scenes.fade(player, true);
    });
    salvageLater(scene, 7, () => {
      for (const npc of scene.actors.splice(0)) api.removeNpc(npc);
      scene.area.showShore();
      scene.plane = 0;
      player.moveTo(scene.area.sourceTile(3034, 2995, 0));
      player.setPositionToFace(scene.area.sourceTile(3039, 2995, 0));
    });
    salvageLater(scene, 8, () => {
      salvagePose(scene, player, SCENE_SEQUENCES.floor);
      salvageCamera(scene, [3026, 3000], [3036, 2993]);
    });
    salvageLater(scene, 11, () => Scenes.fade(player, false, SHORE_FADE_CYCLES));
    salvageLater(scene, 12, () => salvagePose(scene, player, SCENE_SEQUENCES.getUp));
    salvageLater(scene, 14, () => playSalvage(scene, WILL_SWIM_VARIANT));
  }

  /** rsprox 242, ticks from "Where am I?": the player walks up the beach, 2 the fade out, 4 the pub's door. */
  function finishSalvageScene(scene) {
    if (!holdSalvage(scene, "finishing")) return;
    const { player } = scene;
    const step = ([dx, dy]) => player.getMovementQueue().stepWhileHeld(dx, dy);
    step(SHORE_WALK[0]);
    SHORE_WALK.slice(1).forEach((delta, index) => salvageLater(scene, index + 1, () => step(delta)));
    salvageLater(scene, 2, () => Scenes.fade(player, true));
    salvageLater(scene, 4, () => {
      scene.finished = true;
      // Commit with the normal-world landing; a saved16 can never refer to this temporary map.
      quest.setStage(player, STAGE_SALVAGED);
      endSalvageScene(player, { restore: false, relocate: false, keepFade: true });
      player.moveTo(new Location(SHORE_EXIT.x, SHORE_EXIT.y, SHORE_EXIT.z));
      // The cup comes with the stage, not with the box that shows it (rsprox.com ef724086e59c45818cc3bb4adb258ec6 tick 829).
      if (!ownsCup(player)) player.getInventory().adds(OLD_CUP_ITEM_ID, 1);
      ensureSteve(player);
      walkIntoPub(player);
    });
  }

  /**
   * `steps`, one a tick, that hold the player. Whoever dies, or no longer `stays()`, is let go at the next one and the rest
   * never comes. Ours: no public recording leaves a scene of this quest.
   */
  function playHeld(player, { stays, close }, steps) {
    const scene = { close };
    heldScenes.set(player, scene);
    steps.forEach((step, index) => Scenes.later(scene, index + 1, () => {
      if (heldScenes.get(player) !== scene) return;
      if (!settled(player) || !stays()) return breakOff(player);
      if (index === steps.length - 1) heldScenes.delete(player);
      step?.();
    }));
  }

  /** Lets go of a held player: the box, the dark and the controls. */
  function breakOff(player) {
    const scene = heldScenes.get(player);
    if (!scene) return;
    heldScenes.delete(player);
    api.core.TaskManager.cancelTasks(scene);
    scene.close();
    Scenes.closeFade(player);
    freeControls(player);
  }

  /** The controls back; a death or a teleport keeps its own hold on the player. */
  function freeControls(player) {
    const movement = player.getMovementQueue();
    const blocked = !settled(player) && movement.isMovementBlocked(), untargetable = !settled(player) && player.isUntargetable();
    Scenes.controls(player, false);
    if (blocked) movement.setBlockMovement(true);
    if (untargetable) player.setUntargetable(true);
  }

  /** Still dark: two steps in, the fade in on the second, and Steve greets the player unprompted 2 ticks on. */
  function walkIntoPub(player) {
    const sender = player.getPacketSender(), manager = player.getDialogueManager(), movement = player.getMovementQueue();
    const owner = Object.freeze({});
    sender.withChatboxOwner(owner, () => Scenes.hold(player));
    const held = manager.getCurrent();
    movement.setBlockMovement(true);
    const here = onTheWay(player);
    const close = () => {
      if (manager.getCurrent() !== held) return;
      sender.closeChatboxFor(owner);
      if (manager.getCurrent() === held) manager.reset();
    };
    playHeld(player, { stays: () => here() && manager.getCurrent() === held && sender.getChatboxOwner() === owner, close }, [
      () => movement.stepWhileHeld(1, -1),
      () => {
        movement.stepWhileHeld(0, -1);
        Scenes.fade(player, false);
      },
      null,
      () => {
        movement.setBlockMovement(false);
        close();
        greetWashedUpPlayer(player);
      },
    ]);
  }

  function greetWashedUpPlayer(player) {
    if (!player.isRegistered() || quest.getStage(player) !== STAGE_SALVAGED || inChat(player)) return;
    const steve = steveNear(player);
    if (steve) steve.setPositionToFace?.(player.getLocation());
    play(player, STEVE_NPC_ID, PAGE, STEVE_FIRST_VARIANT, undefined, steve);
  }

  /** The Steve this player sees in the pub: ours, or Prying Times' owner spawn. */
  function steveNear(player) {
    const own = steveByPlayer.get(player);
    if (own?.isRegistered?.()) return own;
    for (const npc of api.getWorld().getNpcs()) {
      if (npc?.getId?.() !== STEVE_RAW_NPC_ID || (npc.isOwnerOnly?.() && npc.getOwner?.() !== player)) continue;
      const at = npc.getLocation();
      if (Math.abs(at.getX() - STEVE_SPAWN_TILE.x) <= 10 && Math.abs(at.getY() - STEVE_SPAWN_TILE.y) <= 10) return npc;
    }
    return null;
  }

  /**
   * `restore` puts the player back on the ship to try again and `relocate` moves them out of the set; a scene
   * that has only gone dark is still aboard, so it just gives the ship back. `keepFade` leaves the screen dark.
   */
  function endSalvageScene(player, { logout = false, restore = true, relocate = true, keepFade = false } = {}) {
    const scene = salvageScenes.get(player);
    if (!scene) return;
    salvageScenes.delete(player);
    api.core.TaskManager.cancelTasks(scene);
    scene.playback?.cancel?.();
    const manager = player.getDialogueManager();
    if (manager.getCurrent() === scene.holdDialogue) {
      player.getPacketSender().closeChatboxFor(scene.holdOwner);
      if (manager.getCurrent() === scene.holdDialogue) manager.reset();
    }
    for (const npc of scene.actors.splice(0)) api.removeNpc(npc);
    const { area } = scene;
    // Whoever something has moved out of the set stays where that took them, also after a login.
    const gone = Boolean(area) && !area.contains(player.getLocation());
    if (area && !scene.finished && (gone || !relocate && !logout)) leftShip(player);
    if (area) {
      if (player.getPrivateArea() === area) area.leave(player, logout);
      area.destroy();
      salvageView(player, false);
    }
    const dead = player.getHitpoints() <= 0 || player.isDying;
    if (!keepFade) Scenes.closeFade(player);
    freeControls(player);
    if (!dead && scene.playerAnimationGeneration !== undefined && player.getAnimationGeneration() === scene.playerAnimationGeneration) {
      player.performAnimation(api.core.Animation.DEFAULT_RESET_ANIMATION);
    }
    player.getPacketSender().sendCameraReset();
    if (!area) {
      const ship = tutorialScene(player);
      if (ship && !logout && !dead) showHookStep(player, ship);
      return;
    }
    if (relocate && !gone) {
      player.moveTo(new Location(PORT_SARIM_TILE.x, PORT_SARIM_TILE.y, PORT_SARIM_TILE.z));
      if (restore && !logout && !dead && player.isRegistered() && quest.getStage(player) === STAGE_SALVAGE_READY) {
        startTutorialShip(player);
      }
    }
  }

  function handleSalvageDeath({ player }) {
    if (salvageScenes.has(player)) player.setAttribute(TUTORIAL_ASHORE_ATTRIBUTE, true);
    endSalvageScene(player, { restore: false });
  }

  function ownsSalvageSource(event, scene) {
    return scene && scene.phase === "dialogue" && scene.player.isRegistered()
      && scene.player.getHitpoints() > 0 && !scene.player.isDying
      && quest.getStage(scene.player) === STAGE_SALVAGE_READY && scene.player.getPrivateArea() === scene.area
      && event.pages?.some(({ page, variants }) => page === PAGE && variants?.includes(scene.variant));
  }

  function handleSalvageLine(event) {
    const scene = salvageScenes.get(event.player);
    if (!ownsSalvageSource(event, scene)) return false;
    if (event.step?.speaker === "Will") event.speakerId = WILL_CUTSCENE_ID;
    if (event.step?.speaker === "Anne") event.speakerId = ANNE_CUTSCENE_ID;
    if (scene.variant === WILL_DEPLOY_VARIANT) {
      if (event.text === "Right then, let's give this a go.") event.after = () => lowerSalvageHook(scene);
      if (event.text === "Well?") {
        event.before = () => scene.player.setPositionToFace(scene.will.getLocation());
        event.after = () => approachSalvageCrew(scene);
      }
      if (event.text === "That's right! And now that we've found it, I'm afraid we don't really need you anymore.") {
        event.before = () => scene.player.setPositionToFace(scene.anne.getLocation());
      }
    }
    return true;
  }
  // rsprox 242: every recording's ship starts at 3054.5,3193.5. One of their stops at the wreck (they
  // are 5 to 10 tiles from it) stands in for a save with no position of its own.
  const TUTORIAL_START_FINE = { fineX: 3054 * 128 + 64, fineY: 3193 * 128 + 64 };
  const WORLD_WRECK_FINE = { fineX: 3032 * 128, fineY: 3039 * 128 + 96 };
  /**
   * The wreck (loc 58208 at 3031,3035). The crew call the stop on the first tick the boat's tile
   * is within 14 tiles of it, square, from any side; live switches the HUD back once it is 15 out
   * (rsprox captures: rev 242 local 1001900, 1001910, 1001955, 1001993, 1002134, 1002185 and
   * 1002482 approach from the north and are called on the first tick at y <= 3049; rev 235 3651 from the east at x 3044, tick 577,
   * and clips the corner for one tick at 3045,3048, ticks 511-512).
   */
  const WRECK_TILE = { x: 3031, y: 3035 };
  const WRECK_ARRIVAL_RANGE = 14;
  /** The crew's compass word is the 8-way bearing from the boat to here (all 14 captured lines fit). */
  const WRECK_BEARING_TILE = { x: 3030, y: 3036 };
  // Capture381's headings at367/393/399/429 are client inputs, not an automatic course.

  function tutorialScene(player) {
    return tutorialScenes.get(player) ?? null;
  }

  /** Still on this ship: what a timer aboard asks before it does anything. */
  function onShip(player, scene) {
    const at = player.getLocation();
    // The deck lets go of someone moved off it only later in the tick, so their tile answers.
    return scene !== null && tutorialScene(player) === scene && settled(player) && StaticShips.isAboard(player, scene.staticShip)
      && scene.boat.containsDeckTile(at.getX(), at.getY());
  }

  function tutorialPartIds(scene, part) {
    const spec = scene && BoatManager.getSpec(scene.boat);
    return new Set((spec?.locs ?? []).filter((loc) => loc.part === part).map((loc) => loc.id));
  }

  // ==========================================================================
  // Intro HUD, step text and hint arrows (rsprox 242)
  // ==========================================================================

  function openIntroHud(player) {
    player.getPacketSender().sendSubInterface(OVERLAY_HUD_UID, SAILING_INTRO_HUD, 1);
  }

  function closeIntroHud(player) {
    player.getPacketSender().closeSubInterface(OVERLAY_HUD_UID);
  }

  /** Live resets the arrow and its varbit before each new one. */
  function pointAt(player, { x, y, z = 0, height, position }) {
    player.getPacketSender().sendVarbit(HINT_ARROW_VARBIT, 0).clearHintArrow()
      .sendVarbit(HINT_ARROW_VARBIT, 1)
      .sendPositionalHint(new Location(x, y, z), position, height, z);
  }

  function clearArrow(player) {
    player.getPacketSender().sendVarbit(HINT_ARROW_VARBIT, 0).clearHintArrow();
  }

  /** A deck-local arrow on a boat, in the deck's own tiles. */
  function deckArrow(boat, arrow) {
    return boat ? { ...arrow, x: boat.deckBaseX + arrow.x, y: boat.deckBaseY + arrow.y } : null;
  }

  /** The HUD's step text, and the arrow live shows with it (none clears it). */
  function introHint(player, step, arrow = null) {
    player.getPacketSender().sendClientScript(SCRIPT_INTRO_HINT, step);
    if (arrow) pointAt(player, arrow);
    else clearArrow(player);
  }

  /** Where the ship was left, if a usable position was saved. */
  function savedPosition(player) {
    const { fineX, fineY, angle } = player.getAttribute(TUTORIAL_POSITION_ATTRIBUTE) ?? {};
    return [fineX, fineY, angle].every(Number.isFinite) ? { fineX, fineY, angle } : null;
  }

  /** Records where the ship is, as Sailing does for a player's own boats, so a login finds it there. */
  function recordPosition(player, { fineX, fineY, angle }) {
    const saved = savedPosition(player);
    if (saved?.fineX === fineX && saved.fineY === fineY && saved.angle === angle) return;
    player.setAttribute(TUTORIAL_POSITION_ATTRIBUTE, { fineX, fineY, angle });
  }

  /** `boarding`: the screen is already dark (boardShip), so it only fades back in. */
  function startTutorialShip(player, { boarding = false } = {}) {
    endTutorialShip(player);
    const stage = quest.getStage(player);
    const atWreck = stage >= STAGE_ARRIVED;
    const ship = StaticShips.spawn(TUTORIAL_SHIP_ID, {
      owner: player,
      ownerOnly: true,
      ...(savedPosition(player) ?? { ...(atWreck ? WORLD_WRECK_FINE : TUTORIAL_START_FINE), angle: 0 }),
    });
    if (!ship) return false;
    const deck = BoatManager.getDeck(ship.boat);
    const will = StaticShips.addDeckNpc(ship, WILL_BOAT_RAW_NPC_ID, TUTORIAL_WILL_TILE.x, TUTORIAL_WILL_TILE.y, player);
    const anne = StaticShips.addDeckNpc(ship, ANNE_BOAT_RAW_NPC_ID, TUTORIAL_ANNE_TILE.x, TUTORIAL_ANNE_TILE.y, player);
    StaticShips.board(player, ship);
    // A rebuilt ship never starts with the player at the helm, as an owned boat's login doesn't:
    // the helm taken from a login hook comes before the client's bootstrap and its boat, so the
    // client never steers, and Navigate then finds the helm already taken. Navigate takes it again.
    const scene = { boat: ship.boat, deck, will, anne, staticShip: ship, atHelm: false, voyageStarted: false,
      arrived: atWreck, ticks: 0, headingSaidAt: undefined, lullAt: undefined, wind: "calm", toldToStop: false };
    tutorialScenes.set(player, scene);
    player.setAttribute(TUTORIAL_ASHORE_ATTRIBUTE, false);
    api.emitCustomEvent("sailing:board-supplied-panel", { player, boat: scene.boat, stopped: atWreck, accepted: false });
    scene.boat.moveMode = sailingContent.MOVE_MODE.STOPPED;
    tutorialFadeIn(player, scene, boarding);
    if (stage === STAGE_SALVAGE_READY) {
      showHookStep(player, scene);
      return true;
    }
    openIntroHud(player);
    if (stage === STAGE_SAILING || stage === STAGE_SAIL_ACCEPTED) introHint(player, HINT.HELM, deckArrow(scene.boat, ARROW_HELM));
    return true;
  }

  function showHookStep(player, scene) {
    openIntroHud(player);
    introHint(player, HINT.HOOK, deckArrow(scene.boat, ARROW_HOOK));
  }

  /** A crewmate's overhead line, also in the chatbox as theirs (rsprox 242: npc_say). */
  function crewSays(player, npc, name, text) {
    if (!npc?.isRegistered?.()) return;
    const line = text.replace("[player name]", player.getUsername());
    npc.forceChat?.(line);
    player.getPacketSender().sendTypedMessage(api.core.ChatType.NPC_SAY, line, name);
  }

  function pickLine(lines) {
    return lines[Math.floor(Math.random() * lines.length)];
  }

  /** Live has Will or Anne say any of the voyage lines (rsprox 242: both speak every kind). */
  function eitherCrewSays(player, scene, text) {
    if (Math.random() < 0.5) crewSays(player, scene.anne, "Anne", text);
    else crewSays(player, scene.will, "Will", text);
  }

  // The crew's lines on the voyage, by kind (rsprox captures: rev 242 local 1001900, 1001910,
  // 1001955, 1001993, 1002134, 1002185, 1002482; rev 235 3448 and 3651 for "Good work!" and
  // "Nicely done!"). {dir} is the compass word towards the wreck.
  const HEADING_LINES = Object.freeze([
    "We need to be going {dir}.",
    "You need to head {dir}.",
    "The wreck should be {dir} of here.",
  ]);
  const TRIM_LINES = Object.freeze([
    "[player name]! The sails need trimming! Don't miss out on that wind!",
    "The wind's picked up, [player name]! You'll need to trim the sails!",
    "You need to trim the sails, [player name]! We need to catch that wind!",
  ]);
  const TRIMMED_LINES = Object.freeze(["Very good!", "Good work!", "Nicely done!"]);
  const STOP_HERE_LINES = Object.freeze([
    "Stop here, [player name]! This is where we want to be!",
    "I think this is it! Let's stop here!",
    "We're here, [player name]! Bring us to a stop!",
  ]);
  const COMPASS = Object.freeze(["south", "south west", "west", "north west", "north", "north east", "east", "south east"]);
  /**
   * A heading reminder is due 35 ticks after the last one, or after the crew's reply to a trim; it
   * waits out a gust and comes just after the lull (rev 242: 35 after the helm line, then 57-60,
   * 1-4 ticks after each lull; 1002482's reply at 3260 pushed it past the stop call at 3293.
   * Rev 235 3651 t519 and 3448 t744 instead gave a heading during the boost; rev 242 is followed).
   */
  const HEADING_REPEAT_TICKS = 35;
  /** Ours: live's gap after a lull was 1 to 4 ticks; two is the middle of that. */
  const HEADING_AFTER_LULL_TICKS = 2;
  /**
   * The crew only answer a trim that comes at least two ticks after their gust call. Trimmed one
   * tick after the call, nobody replied (rev 243 921850 t690-691, 921875 t683-684). Two or more
   * ticks after it, they replied (rev 242 900167 (earlier id 1002482) t3257-3259; rev 235 3448 t728-730, 3651
   * t452-455 and t505-508).
   */
  const TRIM_REPLY_AFTER_GUST_TICKS = 2;

  /** The 8-way compass word from the boat towards the wreck. */
  function wreckDirection(boat) {
    const dx = WRECK_BEARING_TILE.x - boat.tileX;
    const dy = WRECK_BEARING_TILE.y - boat.tileY;
    if (dx === 0 && dy === 0) return COMPASS[0];
    // Clockwise from south, as the client's own angles run (0 south, 512 west, 1024 north).
    const angle = (Math.atan2(-dx, -dy) * 180 / Math.PI + 360) % 360;
    return COMPASS[Math.floor(((angle + 22.5) % 360) / 45)];
  }

  function sayHeading(player, scene) {
    eitherCrewSays(player, scene, pickLine(HEADING_LINES).replace("{dir}", wreckDirection(scene.boat)));
    scene.headingSaidAt = scene.ticks;
  }

  function voyageScene(player, boat) {
    const scene = tutorialScene(player);
    return scene && scene.boat === boat && !scene.arrived && quest.getStage(player) === STAGE_SAIL_ACCEPTED ? scene : null;
  }

  /** The HUD step while under way: stop here once called, else the wind's state. */
  function sailingHint(player, scene) {
    if (scene.toldToStop) introHint(player, HINT.STOP_HERE);
    else if (scene.wind === "gust") introHint(player, HINT.TRIM, deckArrow(scene.boat, ARROW_SAILS));
    else if (scene.wind === "boost") introHint(player, HINT.BOOST);
    else introHint(player, HINT.STOP);
  }

  function handleTutorialGust({ player, boat }) {
    const scene = voyageScene(player, boat);
    if (!scene) return;
    scene.wind = "gust";
    scene.gustCalledAt = scene.ticks;
    eitherCrewSays(player, scene, pickLine(TRIM_LINES));
    introHint(player, HINT.TRIM, deckArrow(scene.boat, ARROW_SAILS));
  }

  function handleTrimmed({ player, boat }) {
    const scene = voyageScene(player, boat);
    if (!scene) return;
    scene.wind = "boost";
    // Only a spoken reply restarts the heading wait.
    if (scene.gustCalledAt === undefined || scene.ticks - scene.gustCalledAt >= TRIM_REPLY_AFTER_GUST_TICKS) {
      eitherCrewSays(player, scene, pickLine(TRIMMED_LINES));
      if (scene.headingSaidAt !== undefined) scene.headingSaidAt = scene.ticks;
    }
    introHint(player, HINT.BOOST);
  }

  function handleTutorialLull({ player, boat }) {
    const scene = voyageScene(player, boat);
    if (!scene) return;
    scene.wind = "calm";
    scene.lullAt = scene.ticks;
    if (boat.moveMode !== sailingContent.MOVE_MODE.STOPPED) sailingHint(player, scene);
  }

  function headingDue(scene) {
    return scene.headingSaidAt !== undefined && !scene.toldToStop && scene.wind === "calm"
      && scene.ticks - scene.headingSaidAt >= HEADING_REPEAT_TICKS
      && (scene.lullAt === undefined || scene.ticks - scene.lullAt >= HEADING_AFTER_LULL_TICKS);
  }

  function nearWreck(boat) {
    return Math.max(Math.abs(boat.tileX - WRECK_TILE.x), Math.abs(boat.tileY - WRECK_TILE.y)) <= WRECK_ARRIVAL_RANGE;
  }

  /** The camera stays on the player: live puts it on the ship only when the helm is taken (rsprox 242). */
  function tutorialFadeIn(player, scene, boarding) {
    if (!boarding) Scenes.fade(player, true);
    Scenes.later(player, boarding ? 1 : 2, () => {
      if (tutorialScene(player) !== scene) return;
      if (boarding) travelFade(player, false);
      else Scenes.fade(player, false);
    });
  }

  /** Live's quick fade for boarding and the shipyard trip: 15 cycles, the minimap going with it. */
  function travelFade(player, out) {
    Scenes.fade(player, out, TRAVEL_FADE_CYCLES);
    player.getPacketSender().sendVarbit(MINIMAP_STATE_VARBIT, out ? MINIMAP_OFF : 0);
  }

  /**
   * What the crew have to say once the player is back on deck: the briefing, or at the wreck the
   * explanation that was cut short. A ship left beside the wreck with the voyage unfinished has arrived.
   */
  function startDeckDialogue(player, scene) {
    if (!onShip(player, scene)) return;
    const stage = quest.getStage(player);
    // The next tick's watch sees it stopped in range.
    if (stage === STAGE_SAIL_ACCEPTED && nearWreck(scene.boat)) scene.voyageStarted = true;
    if (inChat(player) || player.getPacketSender().hasInterruptibleInterface()) return;
    if (stage === STAGE_BOARDED) {
      scene.will.setMobileInteraction(player);
      play(player, WILL_NPC_ID, PAGE, WILL_ABOARD_VARIANT, undefined, scene.will);
    } else if (stage === STAGE_ARRIVED) {
      explainSalvaging(player);
    }
  }

  /** Live replays the explanation until its "*sigh*" sets 14 (rsprox 242, 1002482 ticks 3306-3316). */
  function explainSalvaging(player) {
    const scene = tutorialScene(player);
    if (scene) scene.explained = true;
    play(player, WILL_NPC_ID, PAGE, WILL_ARRIVAL_VARIANT);
  }

  function handleTutorialDialogueLine(event) {
    const { player, step, pages } = event;
    const scene = tutorialScene(player);
    const actor = step?.speaker === "Will" ? scene?.will : step?.speaker === "Anne" ? scene?.anne : null;
    if (!actor || !pages?.some(({ page }) => page === PAGE)
      || (event.npc && event.npc !== scene.will && event.npc !== scene.anne)) return;
    const previous = event.before;
    event.before = () => {
      const current = player.getDialogueManager().getCurrent();
      previous?.();
      if (player.getDialogueManager().getCurrent() !== current || tutorialScene(player) !== scene
        || !player.isRegistered() || player.getHitpoints() <= 0 || player.isDying
        || !StaticShips.isAboard(player, scene.staticShip) || !actor.isRegistered() || actor.getOwner() !== player
        || actor.getPrivateArea() !== player.getPrivateArea()
        || quest.getStage(player) < STAGE_BOARDED || quest.getStage(player) > STAGE_SALVAGE_READY) return;
      player.setMobileInteraction(null);
      player.setPositionToFace(actor.getLocation());
      if (quest.getStage(player) === STAGE_BOARDED && step.speaker === "Anne"
        && event.text.endsWith(BOARDING_DONE_LINE)
        && pages.some(({ page, variants }) => page === PAGE && variants?.includes(WILL_ABOARD_VARIANT))) {
        quest.setStage(player, STAGE_SAILING);
        // The step comes while the line still shows (rsprox.com ef724086e59c45818cc3bb4adb258ec6 ticks 609-610).
        Scenes.later(player, 1, () => {
          if (!onShip(player, scene) || scene.atHelm || quest.getStage(player) !== STAGE_SAILING) return;
          introHint(player, HINT.HELM, deckArrow(scene.boat, ARROW_HELM));
        });
      }
    };
  }

  /** The player has left the ship: a login no longer puts them aboard, and short of the wreck the voyage starts over. */
  function leftShip(player) {
    player.setAttribute(TUTORIAL_ASHORE_ATTRIBUTE, true);
    if (quest.getStage(player) < STAGE_ARRIVED) player.setAttribute(TUTORIAL_POSITION_ATTRIBUTE, null);
  }

  /**
   * Back to Port Sarim, by Will or Anne or over the gangplank, with the fade of leaving a boat. Ours:
   * no recording goes back, but nothing on the Wiki or live says it is a teleport.
   */
  function goAshore(player, message) {
    const scene = tutorialScene(player);
    if (!scene || scene.goingAshore) return;
    scene.goingAshore = true;
    Scenes.fade(player, true);
    Scenes.later(player, 1, () => {
      if (tutorialScene(player) !== scene) return;
      // A chat opened in the dark keeps them aboard, too.
      if (!onShip(player, scene) || inChat(player)) {
        scene.goingAshore = false;
        Scenes.fade(player, false);
        return;
      }
      endTutorialShip(player);
      leftShip(player);
      player.moveTo(new Location(PORT_SARIM_TILE.x, PORT_SARIM_TILE.y, PORT_SARIM_TILE.z));
      sailingContent.playSound(player, SOUND_BOARD_SHIP);
      if (message) sailingContent.spam(player, message);
      Scenes.fade(player, false);
    });
  }

  /** Disembark on Port Sarim's gangplank does what asking Will or Anne does. */
  function handleSuppliedDisembark(event) {
    const { player, boat, dock } = event;
    if (dock.id !== PORT_SARIM_DOCK_ID || tutorialScene(player)?.boat !== boat) return;
    event.accepted = true;
    if (inChat(player)) return;
    goAshore(player, `You disembark at ${dock.theName}.`);
  }

  function endTutorialShip(player, reason, keepFade = false) {
    const scene = tutorialScenes.get(player);
    if (!scene) return;
    tutorialScenes.delete(player);
    closeIntroHud(player);
    clearArrow(player);
    api.emitCustomEvent("sailing:leave-helm", { player, boat: scene.boat });
    api.emitCustomEvent("sailing:leave-supplied-panel", { player, boat: scene.boat, reason });
    Scenes.cancel(player);
    if (!keepFade) Scenes.closeFade(player);
    if (scene.will) api.removeNpc(scene.will);
    if (scene.anne) api.removeNpc(scene.anne);
    if (StaticShips.isAboard(player, scene.staticShip)) StaticShips.leave(player);
    StaticShips.dispose(scene.staticShip);
    Scenes.controls(player, false);
    player.getPacketSender().sendCameraReset();
  }

  /** Old Grog drinks in the pub from the cargo delivery until he departs (rsprox 242). */
  function ensureOldGrog(player) {
    if (oldGrogByPlayer.get(player)?.isRegistered?.()) return;
    const npc = spawnOwnerNpc(OLD_GROG_RAW_NPC_ID, OLD_GROG_SPAWN_TILE, player);
    if (npc) oldGrogByPlayer.set(player, npc);
  }

  /** Talking to Old Grog himself starts the finale, as live's run did (opnpc1 sailing_intro_grog). */
  function grogTalkTo({ player, npc }) {
    if (quest.isComplete(player) || quest.getStage(player) < STAGE_JIM_DONE || quest.getStage(player) >= STAGE_GROG_DONE) return false;
    // Opened on the way to him: the click itself has closed any other.
    if (inChat(player)) return true;
    play(player, OLD_GROG_NPC_ID, PAGE, STEVE_FINALE_VARIANT, undefined, npc);
    return true;
  }

  /**
   * He goes while the screen is dark, and it fades back in with the box's continue (rsprox 242, ticks 4114-4118). Live's
   * stage changes in the dark too, three ticks after the box (rsprox.com ef724086e59c45818cc3bb4adb258ec6 tick 1841).
   * Ours: a player who leaves before that finds him still drinking; one who leaves after it has only Steve to talk to.
   */
  function oldGrogDeparts(event) {
    const { player } = event;
    // rsprox 242: a blank-continue message box for four ticks, then its continue.
    event.box = { statement: true, holdTicks: 4 };
    const owner = player.getDialogueManager().getOwner(), here = aboard(player);
    player.getMovementQueue().reset().setBlockMovement(true);
    Scenes.fade(player, true);
    playHeld(player, { stays: () => here() && holdsChat(player, owner), close: () => closeChat(player, owner) }, [
      () => Scenes.controls(player, true),
      null,
      () => grogLeaves(player),
      () => {
        Scenes.controls(player, false);
        Scenes.fade(player, false);
      },
    ]);
  }

  function grogLeaves(player) {
    removeOldGrog(player);
    if (quest.getStage(player) === STAGE_JIM_DONE) quest.setStage(player, STAGE_GROG_DONE);
  }

  function removeOldGrog(player) {
    removeTracked(player, oldGrogByPlayer);
  }

  function ensureRibs(player) {
    if (ribsByPlayer.get(player)?.isRegistered?.()) return;
    const npc = spawnOwnerNpc(RIBS_RAW_NPC_ID, RIBS_SPAWN_TILE, player);
    if (npc) ribsByPlayer.set(player, npc);
  }

  /**
   * Steve is spawned one tick late: Prying Times owner-spawns him at the same tile in
   * its own login hook, so waiting a tick lets this plugin find and keep that one
   * instead of putting two Steves on top of each other.
   */
  function scheduleEnsureSteve(player) {
    const { CountdownTask, TaskManager } = api.core;
    TaskManager.submit(new CountdownTask(player, 1, () => ensureSteve(player)));
  }

  function ensureSteve(player) {
    if (steveByPlayer.get(player)?.isRegistered?.()) return;
    // Prying Times already owner-spawns the raw base 14967 here.
    if (hasNpcNear(player, STEVE_RAW_NPC_ID, STEVE_SPAWN_TILE)) return;
    const npc = spawnOwnerNpc(STEVE_RAW_NPC_ID, STEVE_SPAWN_TILE, player);
    if (npc) steveByPlayer.set(player, npc);
  }

  function openPandemoniumShop(player) {
    const { CountdownTask, TaskManager } = api.core;
    const here = onTheWay(player);
    TaskManager.submit(new CountdownTask(player, 1, () => {
      if (settled(player) && here() && !inChat(player)) ShopManager.open(player, SHOP_PANDEMONIUM_PUB);
    }));
  }

  // ==========================================================================
  // Variant selection and condition answers
  // ==========================================================================

  function jimVariant(player, stage) {
    if (quest.isComplete(player)) return null; // his standard page takes over
    const atShipyard = Shipyard.visitedBoat(player) !== undefined;
    switch (stage) {
      case STAGE_SENT_TO_JIM:
        return JIM_TRADE_VARIANT;
      case STAGE_CUP_OFFERED:
        return JIM_NO_CUP_VARIANT;
      case STAGE_CUP_GIVEN:
        // At the shipyard: "What should I do now?". On the docks the cup's already his, and his
        // after-the-cup variant jumps to the TIfJ86 shipyard action.
        return atShipyard ? JIM_SHIPYARD_AGAIN_VARIANT : JIM_AFTER_CUP_VARIANT;
      case STAGE_HOLD_BUILT:
        return JIM_SHIPYARD_RETURN_VARIANT;
      case STAGE_LOG_GIVEN:
        return JIM_AFTER_LOG_VARIANT;
      case STAGE_JOB_ACCEPTED:
        return JIM_CARGO_PROGRESS_VARIANT;
      case STAGE_CARGO_DELIVERED:
        return JIM_DELIVERED_VARIANT;
      default:
        return null;
    }
  }

  /** Which transcript variant the NPC plays, scoped to the quest's own NPCs and stages. */
  function selectVariant({ npcId, player }) {
    const complete = quest.isComplete(player);
    const stage = quest.getStage(player);
    if (isSteve(npcId)) {
      // 48: Grog's gone and only the rewards are left; the "again" variant jumps to them.
      if (complete || stage >= STAGE_GROG_DONE) {
        removeOldGrog(player);
        return STEVE_POST_QUEST_VARIANT;
      }
      if (stage >= STAGE_JIM_DONE) {
        ensureOldGrog(player);
        return STEVE_FINALE_VARIANT;
      }
      if (stage < STAGE_CARGO_DELIVERED) removeOldGrog(player);
      // Live: 16 welcome, 18 mid-welcome, 20 sent to Ribs, 22 back from Ribs, 24 sent to Jim.
      if (stage >= STAGE_SENT_TO_JIM) return STEVE_SUBSEQUENT_VARIANT;
      if (stage >= STAGE_RIBS_DONE) return STEVE_AFTER_RIBS_VARIANT;
      if (stage >= STAGE_WELCOMED) return STEVE_ASKED_AGAIN_VARIANT;
      if (stage >= STAGE_SALVAGED) return STEVE_FIRST_VARIANT;
      return null;
    }
    if (npcId === RIBS_NPC_ID) {
      if (complete || stage >= STAGE_RIBS_DONE) return RIBS_AGAIN_VARIANT;
      if (stage >= STAGE_SENT_TO_RIBS) return RIBS_FIRST_VARIANT;
      return null;
    }
    if (npcId === OLD_GROG_NPC_ID) {
      if (!complete && stage >= STAGE_JIM_DONE && stage < STAGE_GROG_DONE) return STEVE_FINALE_VARIANT;
      return null;
    }
    if (isJim(npcId)) return jimVariant(player, stage);
    if (npcId === PORT_MASTER_SARIM_NPC_ID) {
      return stage >= STAGE_LOG_GIVEN && stage < STAGE_PORT_SARIM ? PORT_MASTER_SARIM_VARIANT : null;
    }
    if (npcId === PORT_MASTER_PANDEMONIUM_NPC_ID) {
      if (stage === STAGE_PANDEMONIUM) return PORT_MASTER_PANDEMONIUM_VARIANT;
      if (stage >= STAGE_CARGO_DELIVERED && stage < STAGE_JIM_DONE) return PORT_MASTER_DONE_VARIANT;
      return null;
    }
    return null;
  }

  /** No requirements, but a league has no Sailing: Will and Anne turn the player away and their ship stays shut. */
  const closed = (player) => questClosed(api, player, "pandemonium");

  const hasTools = (player) => held(player, HAMMER_ITEM_ID) && held(player, SAW_ITEM_ID);

  /** Answers the wiki prose conditions, scoped by the page's own step ids. */
  function answerCondition({ player, stepId }) {
    if (ASK_STEVE_FOR_CUP_CONDITION_IDS.has(stepId)) return quest.getStage(player) < STAGE_CUP_GIVEN && !ownsCup(player);
    switch (stepId) {
      case CANNOT_START_CONDITION_ID:
        return closed(player);
      case INTERVIEW_NO_SPACE_CONDITION_ID:
      case BACK_NO_SPACE_CONDITION_ID:
      case CUP_RECOVERY_NO_SPACE_CONDITION_ID:
      case LOG_NO_SPACE_CONDITION_ID:
      case LOG_AGAIN_NO_SPACE_CONDITION_ID:
        return freeSlots(player) < 1;
      case DEPLOY_NO_SPACE_CONDITION_ID:
        return !ownsCup(player) && freeSlots(player) < 1;
      case STEVE_NOT_ASKED_CONDITION_ID:
        // The question comes after the welcome's 18 line; 20 is set once it's answered.
        return quest.getStage(player) < STAGE_SENT_TO_RIBS;
      case LOST_OLD_CUP_CONDITION_ID:
      case LOST_CUP_CONDITION_ID:
        return !held(player, OLD_CUP_ITEM_ID);
      case HAS_CUP_CONDITION_ID:
        return held(player, OLD_CUP_ITEM_ID);
      case NO_BOTH_TOOLS_CONDITION_ID:
        return !hasTools(player);
      case HAS_BOTH_TOOLS_CONDITION_ID:
        return hasTools(player);
      case NO_HAMMER_CONDITION_ID:
        return !held(player, HAMMER_ITEM_ID);
      case HAS_HAMMER_CONDITION_ID:
        return held(player, HAMMER_ITEM_ID);
      case NO_SAW_CONDITION_ID:
        return !held(player, SAW_ITEM_ID);
      case HAS_SAW_CONDITION_ID:
        return held(player, SAW_ITEM_ID);
      case SARIM_HAS_CARGO_CONDITION_ID:
      case JIM_HAS_CARGO_CONDITION_ID:
      case PAN_HAS_CARGO_CONDITION_ID:
        return held(player, CRATE_OF_SHIP_PARTS_ITEM_ID);
      case JIM_NO_CARGO_CONDITION_ID:
      case PAN_NO_CARGO_CONDITION_ID:
        return !held(player, CRATE_OF_SHIP_PARTS_ITEM_ID);
      default:
        return null;
    }
  }

  // ==========================================================================
  // Talk-to: Will and Anne are not in npc-dialogue-index.json under their spawned
  // ids, so their whole conversation is replayed through startTranscript.
  // ==========================================================================

  /** Steve, Ribs, Junior Jim and the port masters play the page's own variants, as talks of the quest's with an owner. */
  function questTalkTo(event) {
    const { player, npcId, npc, definition, clickType } = event;
    if (definition?.getActions?.()?.[clickType - 1]?.toLowerCase() !== "talk-to") return;
    const variant = selectVariant({ npcId, player });
    // After the quest another may have the person first: Steve is Prying Times' until that is done.
    if (!variant || (quest.isComplete(player)
      && api.core.PluginManager.emitNpcDialogueVariant({ player, npc, npcId, definition }) !== variant)) return;
    event.handled = true;
    if (inChat(player)) return;
    const request = { player, npc, npcId };
    api.emitCustomEvent("npc-dialogue:start", request);
    event.handled = request.handled === true;
  }

  function willAnneTalkTo(event) {
    const { player, npcId, definition } = event;
    const name = definition?.getName?.();
    if (name !== "Will" && name !== "Anne") return false;
    if (quest.isComplete(player)) return false; // no post-quest variant in the dump
    if (inChat(player)) return true;
    const stage = quest.getStage(player);
    if (stage >= STAGE_BOARDED && stage <= STAGE_SALVAGE_READY
      && !StaticShips.isAboard(player, tutorialScene(player)?.staticShip)) {
      endTutorialShip(player);
      play(player, npcId, PAGE, WILL_BACK_AT_PORT_VARIANT);
      return true;
    }
    if (stage === 0 || stage === STAGE_STARTED || stage === STAGE_INTERVIEW_DONE) {
      // The two short "after starting"/"after being offered" variants lose their jump
      // targets (and the offer variant its boarding action) in the dump, so the full
      // interview is replayed; it reaches the boarding action reliably.
      play(player, npcId, PAGE, WILL_START_VARIANT);
      return true;
    }
    if (stage === STAGE_BOARDED) {
      play(player, npcId, PAGE, WILL_ABOARD_VARIANT, undefined, event.npc);
      return true;
    }
    if (stage === STAGE_SAILING || stage === STAGE_SAIL_ACCEPTED) {
      play(player, npcId, PAGE, WILL_SAIL_OFF_VARIANT);
      return true;
    }
    if (stage === STAGE_ARRIVED) {
      explainSalvaging(player);
      return true;
    }
    if (stage === STAGE_SALVAGE_READY) {
      play(player, npcId, PAGE, WILL_ARRIVAL_AGAIN_VARIANT);
      return true;
    }
    return false;
  }

  // ==========================================================================
  // Dialogue side effects
  // ==========================================================================

  function handleStartHook(event) {
    const { player, hook } = event;
    if (hook !== START_HOOK || Talk.endsAt(event) || closed(player)) return;
    player.setAttribute(STAGE_VERSION_ATTRIBUTE, STAGE_VERSION);
    if (quest.getStage(player) === 0) quest.setStage(player, STAGE_STARTED);
  }

  /**
   * The recorded head animation of a line, for this page only: common words ("What?") have other heads elsewhere. A line
   * no public recording shows has none. Live has one animation per number of rows, which the player's name can change.
   */
  function recordedHead({ player, step, text, definition, playing }) {
    if (!step || playing?.page !== PAGE) return undefined;
    const speaker = typeof step.player === "string" ? "player" : step.speaker ?? definition?.getName?.();
    const words = (step.player ?? step.npc ?? step.text)?.replace(/\s+/g, " ").trim();
    const head = CHATHEADS[speaker]?.[words];
    if (head === undefined || !words.includes(NAME_PLACEHOLDER)) return head;
    // The event's words still have the placeholder; the client is sent the name.
    return head + api.core.ChatTextLayout.wrap(text.replaceAll(NAME_PLACEHOLDER, player.getDisplayName())).length - 1;
  }

  /** Whoever arrives at the shipyard with a hammer and saw isn't sent to the crates (rsprox.com ef724086e59c45818cc3bb4adb258ec6 tick 1192). */
  function skipToolCrates(event) {
    if (event.text !== JIM_FETCH_TOOLS_LINE || !hasTools(event.player)) return;
    event.text = JIM_HAS_TOOLS_LINE;
    event.step = { ...event.step, text: JIM_HAS_TOOLS_LINE };
  }

  /** The transcript has no end-of-branch action for these; their lines carry the stage. */
  function handleDialogueLine(event) {
    if (Talk.skipsLine(event)) return;
    skipToolCrates(event);
    const head = recordedHead(event);
    if (head !== undefined) event.expression = head;
    if (handleSalvageLine(event)) return;
    handleTutorialDialogueLine(event);
    const { player, npcId, text, step } = event;
    if (typeof text !== "string") return;
    const stage = quest.getStage(player);
    const speaker = step?.speaker;
    if (speaker === "Will") event.speakerId = stage >= STAGE_BOARDED && stage <= STAGE_SALVAGED ? WILL_BOAT_HEAD_ID : WILL_DOCK_HEAD_ID;
    if (speaker === "Anne") event.speakerId = stage >= STAGE_BOARDED && stage <= STAGE_SALVAGED ? ANNE_BOAT_HEAD_ID : ANNE_DOCK_HEAD_ID;
    if (speaker === "Old Grog") event.speakerId = OLD_GROG_HEAD_ID;
    // A line's event comes when its chain is built, ahead of the line; live changes the stage as the
    // line shows, so each change runs from `before` and checks the stage then.
    const variants = event.pages?.flatMap(({ page, variants: names }) => page === PAGE ? names ?? [] : []) ?? [];
    const advance = (from, to, also) => onShow(event, () => {
      if (!from.includes(quest.getStage(player))) return;
      quest.setStage(player, to);
      also?.();
    });
    if ((npcId === WILL_NPC_ID || npcId === ANNE_NPC_ID) && text.includes(INTERVIEW_DONE_LINE)) {
      advance([STAGE_STARTED], STAGE_INTERVIEW_DONE);
    } else if (text === SIGH_LINE && stage === STAGE_ARRIVED && variants.includes(WILL_ARRIVAL_VARIANT)) {
      advance([STAGE_ARRIVED], STAGE_SALVAGE_READY, () => {
        const scene = tutorialScene(player);
        if (scene) introHint(player, HINT.HOOK, deckArrow(scene.boat, ARROW_HOOK));
      });
    } else if (isSteve(npcId) && text.startsWith(STEVE_WELCOME_LINE)) {
      advance([STAGE_SALVAGED], STAGE_WELCOMED);
    } else if (isSteve(npcId) && text.includes(STEVE_RIBS_LINE)) {
      advance([STAGE_SALVAGED, STAGE_WELCOMED], STAGE_SENT_TO_RIBS);
    } else if (npcId === RIBS_NPC_ID && text.startsWith(RIBS_END_LINE)) {
      advance([STAGE_SENT_TO_RIBS], STAGE_RIBS_DONE);
    } else if (isSteve(npcId) && text === STEVE_BOUNTY_END_LINE && variants.includes(STEVE_AFTER_RIBS_VARIANT)) {
      advance([STAGE_RIBS_DONE], STAGE_SENT_TO_JIM);
    } else if (isJim(npcId) && text.startsWith(JIM_CUP_LINE)) {
      advance([STAGE_SENT_TO_JIM], STAGE_CUP_OFFERED);
    } else if (isJim(npcId) && text.includes(JIM_CARGO_HOLD_GIFTS_LINE)) {
      onShow(event, () => { if (quest.getStage(player) === STAGE_CARGO_DELIVERED) stowCargoHoldGifts(player); });
    } else if (isJim(npcId) && text === JIM_FAREWELL_LINE) {
      advance([STAGE_CARGO_DELIVERED], STAGE_JIM_DONE, () => upgradeCaptainsLog(player));
    }
  }

  /** Runs `fn` as the line shows, after any earlier `before` on it. */
  function onShow(event, fn) {
    const previous = event.before;
    event.before = () => { previous?.(); fn(); };
  }

  /**
   * Jim's repair kits go in the raft's cargo hold, with varbit 18316, when he says so (rsprox 242:
   * the two kits are in hold 963 later). What the hold can't take goes to the player.
   */
  function stowCargoHoldGifts(player) {
    if (player.getAttribute(CARGO_GIFTS_ATTRIBUTE) === true) return;
    player.setAttribute(CARGO_GIFTS_ATTRIBUTE, true);
    player.getPacketSender().sendVarbit(VARBIT_RECEIVED_REPAIR_KITS, 1);
    const raft = questRaft(player);
    const Item = api.core.Item;
    // Only the kits: live's hold has the two kits and no spyglass, which Chartin' Charles hands
    // out instead (rsprox 242, 20261104T150914 hold 963; 20261105T101904 "Charles thrusts a spyglass").
    for (const [itemId, amount] of [[REPAIR_KIT_ITEM_ID, REPAIR_KITS]]) {
      const stored = raft ? Cargo.store(raft, itemId, amount) : 0;
      for (let i = stored; i < amount; i++) player.getInventory().forceAdd(player, new Item(itemId, 1));
    }
  }

  /** Stage 46 replaces the starter log (31985) with the full captain's log (31986) in its slot. */
  function upgradeCaptainsLog(player) {
    const inventory = player.getInventory();
    const slot = inventory.getSlotForItemId(CAPTAINS_LOG_ITEM_ID);
    if (slot < 0) return;
    inventory.setItem(slot, new api.core.Item(SAILING_LOG_ITEM_ID, 1)).refreshItems();
  }

  /** rsprox 242, 1002482: the fade out (3171), aboard (3172), the fade in (3173), then Will speaks (3174). */
  function boardShip(player) {
    if (closed(player)) {
      player.sendMessage("Sailing is disabled in this League.");
      return;
    }
    player.setAttribute(STAGE_VERSION_ATTRIBUTE, STAGE_VERSION);
    travelFade(player, true);
    const here = onTheWay(player);
    Scenes.later(player, 1, () => {
      if (!settled(player) || !here() || inChat(player) || quest.getStage(player) > STAGE_SALVAGE_READY
        || !startTutorialShip(player, { boarding: true })) {
        travelFade(player, false);
        return;
      }
      if (quest.getStage(player) < STAGE_BOARDED) quest.setStage(player, STAGE_BOARDED);
      sailingContent.playSound(player, SOUND_BOARD_SHIP);
      sailingContent.spam(player, "You board the boat.");
      scheduleDeckDialogue(player);
    });
  }

  function scheduleDeckDialogue(player) {
    const scene = tutorialScene(player);
    Scenes.later(player, 2, () => startDeckDialogue(player, scene));
  }

  /** Drops a trailing wiki "the conversation continues below" jump (the cutscene tail). */
  function dropJumps(steps) {
    return steps.filter((step) => step.type !== "jump");
  }

  function pushOverboard(player) {
    const scene = salvageScenes.get(player);
    if (scene) { pushFromSalvageShip(scene); return; }
    endTutorialShip(player);
    teleport(player, PANDEMONIUM_LANDING_TILE, () => {
      if (player.isRegistered?.() === false) return;
      play(player, STEVE_NPC_ID, PAGE, WILL_SWIM_VARIANT, dropJumps);
    });
  }

  function completeQuest(player) {
    if (!quest.isComplete(player) && quest.getStage(player) >= STAGE_GROG_DONE) {
      quest.complete(player);
    }
    removeOldGrog(player);
  }

  /**
   * The quest's hand-outs and tutorials are item boxes on live (rsprox 242 objectbox models), some
   * with a camera and a hint arrow on what they describe; the rest play as chat messages.
   */
  // Docking points (rsprox.com ef724086e59c45818cc3bb4adb258ec6 ticks 1267-1272).
  const DOCKING_POINT_BOX = { item: DOCK_ICON_ITEM_ID, arrow: { x: 3070, y: 2987, height: 30, position: 3 },
    camera: [[3065, 2985, 360], [3070, 2987, 60]] };
  const MESSAGE_BOXES = {
    "LXQu-W": { item: OLD_CUP_ITEM_ID },
    [GIVE_CUP_MESSAGE_ID]: { item: OLD_CUP_ITEM_ID },
    [CUP_RECOVERY_MESSAGE_ID]: { item: OLD_CUP_ITEM_ID },
    [TAKE_SAW_MESSAGE_ID]: { item: SAW_ITEM_ID },
    OgmTuK: { item: SAW_ITEM_ID },
    [TAKE_HAMMER_MESSAGE_ID]: { item: HAMMER_ITEM_ID },
    aWG1rA: { item: HAMMER_ITEM_ID },
    [LOG_GIVEN_MESSAGE_ID]: { item: CAPTAINS_LOG_ITEM_ID },
    [LOG_AGAIN_GIVEN_MESSAGE_ID]: { item: CAPTAINS_LOG_ITEM_ID },
    [CARGO_REQUEST_MESSAGE_ID]: { item: CAPTAINS_LOG_ITEM_ID },
    [TAKE_CARGO_MESSAGE_ID]: { item: CRATE_OF_SHIP_PARTS_ITEM_ID },
    [DELIVER_CARGO_MESSAGE_ID]: { item: CRATE_OF_SHIP_PARTS_ITEM_ID },
    LhIFh_: DOCKING_POINT_BOX,
    _mDPVw: DOCKING_POINT_BOX,
    teg4gz: DOCKING_POINT_BOX,
    EIOEfn: { item: SHIPWRIGHT_ICON_ITEM_ID },
    VOIS_P: { item: PORT_TASK_ICON_ITEM_ID, arrow: { x: 3058, y: 2986, height: 140, position: 2 },
      camera: [[3063, 2985, 640], [3058, 2986, 280]] },
    mBygf3: { item: SAILING_LOG_ITEM_ID, arrow: { x: 3046, y: 2997, height: 110, position: 6 },
      camera: [[3042, 2991, 720], [3046, 2998, 120]] },
    // The Port Sarim port master's ledger-table box (rsprox 3448 ticks 1438-1440): fov clamp 3, every menu
    // hidden, the arrow on the table at (3028, 3194), all restored as the box is continued from. Hide-loc-ops has
    // no packet here yet (as Secrets of the North notes), so it is called optionally and never throws the box away.
    GXKRAn: { item: LEDGER_ICON_ITEM_ID, arrow: { x: 3028, y: 3194, height: 70, position: 2 },
      camera: [[3033, 3192, 380], [3028, 3194, 80]], fov: 3 },
  };

  function showMessageBox(event) {
    const box = event.kind === "message" ? MESSAGE_BOXES[event.stepId] : undefined;
    if (!box) return;
    const { player } = event;
    const sender = player.getPacketSender(), here = onTheWay(player);
    event.box = { items: [box.item] };
    if (box.camera) {
      const [[mx, my, mh], [lx, ly, lh]] = box.camera;
      shotView(player, true);
      if (box.fov) { sender.sendVarbit(FOV_CLAMP_VARBIT, box.fov); sender.sendHideLocOps?.(true); }
      sender.sendCameraMoveTo(mx, my, mh, { rate: 232, rate2: 100, heightRelative: false })
        .sendCameraLookAt(lx, ly, lh, { rate: 232, rate2: 100, heightRelative: false });
    }
    if (box.arrow) pointAt(player, { ...box.arrow, z: 0 });
    if (box.arrow || box.camera) {
      const previous = event.after;
      let over = false;
      const release = () => {
        if (over) return;
        over = true;
        if (box.arrow) clearArrow(player);
        if (!box.camera) return;
        shotView(player, false);
        if (box.fov) sender.sendHideLocOps?.(false);
        sender.sendCameraReset();
      };
      event.after = () => {
        previous?.();
        release();
      };
      // Walking away closes the box without its continue, a move by the server leaves it open and another dialogue takes its
      // place: the camera and menus still come back.
      const owner = player.getDialogueManager().getOwner();
      if (box.camera) Scenes.later(player, 1, () => whileShown(player, owner, { over: () => over, here, release }));
    }
  }

  function whileShown(player, owner, { over, here, release }) {
    if (over()) return;
    if (!holdsChat(player, owner) || !settled(player) || !here()) {
      closeChat(player, owner);
      return release();
    }
    Scenes.later(player, 1, () => whileShown(player, owner, { over, here, release }));
  }

  /** Live narrows the view and hides every menu while Jim's camera shots play (rsprox 242, ticks 3973-3996). */
  function shotView(player, on) {
    player.getPacketSender().sendVarbit(FOV_CLAMP_VARBIT, on ? JIM_FOV_CLAMP : 0).sendHideNpcOps(on).sendHideObjOps(on);
  }

  /** Gives an item unless `had`. Ours: a full pack ends the talk with the usual line, with no box and no stage. */
  function handOut(event, itemId, had = held(event.player, itemId)) {
    if (had) return true;
    const inventory = event.player.getInventory();
    if (freeSlots(event.player) < 1) {
      inventory.full();
      event.box = undefined;
      event.handled = true;
      event.end = true;
      return false;
    }
    inventory.adds(itemId, 1);
    return true;
  }

  function handleAction(event) {
    const { player, npcId, stepId } = event;
    if (Talk.isOurs(event) && Talk.endsAt(event)) return;
    showMessageBox(event);
    switch (stepId) {
      case BOARD_SHIP_ACTION_ID:
        event.handled = true;
        event.end = true;
        boardShip(player);
        return;
      case GO_BACK_TO_PORT_ACTION_ID:
        event.handled = true;
        event.end = true;
        goAshore(player);
        return;
      case GO_BACK_TO_SHIP_ACTION_ID:
        event.handled = true;
        event.end = true;
        boardShip(player);
        return;
      case PUSH_OVERBOARD_ACTION_ID:
        event.handled = true;
        event.end = true;
        pushOverboard(player);
        return;
      case WALK_TO_PANDEMONIUM_ACTION_ID:
        event.handled = true;
        if (ownsSalvageSource(event, salvageScenes.get(player))) {
          event.end = true;
          finishSalvageScene(salvageScenes.get(player));
          return;
        }
        teleportAfterDialogue(player, PANDEMONIUM_PUB_TILE);
        return;
      case GO_TO_SHIPYARD_ACTION_ID: {
        event.handled = true;
        const raft = questRaft(player);
        const dock = sailingContent.content().docks.find((entry) => entry.id === PANDEMONIUM_DOCK_ID);
        if (raft && dock) {
          event.wait = (resume) => travelToShipyard(player, dock, raft, () => {
            Talk.carried(event);
            resume();
          });
        } else teleportAfterDialogue(player, SHIPYARD_TILE);
        return;
      }
      case BACK_TO_PANDEMONIUM_ACTION_ID:
        event.handled = true;
        // Already on the docks (back through the portal), Jim just carries on.
        if (Shipyard.visitedBoat(player) === undefined) {
          endShipyardTutorial(player);
          return;
        }
        // The portal's own way back, and Jim goes on there (rsprox.com ef724086e59c45818cc3bb4adb258ec6 ticks 1220-1223).
        event.end = true;
        Shipyard.exitShipyard({ player });
        return;
      case OPEN_SHOP_ACTION_ID:
        if (!isSteve(npcId)) return;
        event.handled = true;
        event.end = true;
        openPandemoniumShop(player);
        return;
      case QUEST_COMPLETE_ACTION_ID:
        event.handled = true;
        event.end = true;
        completeQuest(player);
        return;
      case SALVAGE_MESSAGE_ID:
        if (ownsSalvageSource(event, salvageScenes.get(player))) {
          event.handled = true;
          event.box = { items: [MEDALLION_ITEM_ID, OLD_CUP_ITEM_ID] };
        } else handOut(event, OLD_CUP_ITEM_ID, ownsCup(player));
        return;
      case SHOW_SALVAGE_MESSAGE_ID:
        if (ownsSalvageSource(event, salvageScenes.get(player))) {
          event.handled = true;
          event.box = { items: [MEDALLION_ITEM_ID, OLD_CUP_ITEM_ID] };
        }
        return;
      case CUP_RECOVERY_MESSAGE_ID:
        handOut(event, OLD_CUP_ITEM_ID, ownsCup(player));
        return;
      case GIVE_CUP_MESSAGE_ID:
        if (!held(player, OLD_CUP_ITEM_ID)) {
          event.box = undefined;
          event.handled = true;
          event.end = true;
          return;
        }
        player.getInventory().deleteNumber(OLD_CUP_ITEM_ID, 1);
        if (quest.getStage(player) < STAGE_CUP_OFFERED) quest.setStage(player, STAGE_CUP_OFFERED);
        grantRaft(player);
        if (quest.getStage(player) < STAGE_CUP_GIVEN) quest.setStage(player, STAGE_CUP_GIVEN);
        return;
      case TAKE_HAMMER_MESSAGE_ID:
        if (handOut(event, HAMMER_ITEM_ID)) shipyardHint(player);
        return;
      case TAKE_SAW_MESSAGE_ID:
        if (handOut(event, SAW_ITEM_ID)) shipyardHint(player);
        return;
      case LOG_GIVEN_MESSAGE_ID:
        if (handOut(event, CAPTAINS_LOG_ITEM_ID, ownsLog(player)) && quest.getStage(player) < STAGE_LOG_GIVEN) quest.setStage(player, STAGE_LOG_GIVEN);
        return;
      case LOG_AGAIN_GIVEN_MESSAGE_ID:
        if (handOut(event, CAPTAINS_LOG_ITEM_ID, ownsLog(player)) && assignCargoTask(player) && quest.getStage(player) < STAGE_JOB_ACCEPTED) quest.setStage(player, STAGE_JOB_ACCEPTED);
        return;
      case CARGO_REQUEST_MESSAGE_ID:
        if (quest.getStage(player) === STAGE_LOG_GIVEN && assignCargoTask(player)) quest.setStage(player, STAGE_JOB_ACCEPTED);
        return;
      case TAKE_CARGO_MESSAGE_ID:
        handOut(event, CRATE_OF_SHIP_PARTS_ITEM_ID);
        return;
      case DELIVER_CARGO_MESSAGE_ID:
        if (held(player, CRATE_OF_SHIP_PARTS_ITEM_ID)) {
          player.getInventory().deleteNumber(CRATE_OF_SHIP_PARTS_ITEM_ID, 1);
        }
        if (quest.getStage(player) < STAGE_CARGO_DELIVERED) quest.setStage(player, STAGE_CARGO_DELIVERED);
        ensureOldGrog(player);
        return;
      case OLD_GROG_DEPARTS_MESSAGE_ID:
        oldGrogDeparts(event);
        return;
      default:
    }
  }

  // ==========================================================================
  // Objects: the boat's salvaging hook and the shipyard crates/schematics. Each case no-ops
  // (leaving `handled` false) when the quest is not in the stage that owns it.
  // ==========================================================================

  function deploySalvagingHook(event) {
    const { player } = event;
    if (salvageScenes.has(player)) { event.handled = true; return; }
    const ship = tutorialScene(player);
    if (!ship || !StaticShips.isAboard(player, ship.staticShip)) return;
    event.handled = true;
    // Opened on the way to the hook: the click itself has closed any other. The same for the helm and the crates.
    if (inChat(player)) return;
    const stage = quest.getStage(player);
    if (stage === STAGE_SALVAGE_READY) {
      beginSalvageScene(player);
    } else if (stage === STAGE_ARRIVED) {
      explainSalvaging(player);
    } else if (stage >= STAGE_BOARDED && stage < STAGE_SALVAGE_READY) {
      play(player, WILL_NPC_ID, PAGE, WILL_DEPLOY_EARLY_VARIANT);
    }
  }

  function takeFromCrate(event, variant) {
    const stage = quest.getStage(event.player);
    if (stage < STAGE_CUP_GIVEN || stage >= STAGE_HOLD_BUILT) return;
    event.handled = true;
    if (inChat(event.player)) return;
    play(event.player, JIM_NPC_ID, PAGE, variant);
  }

  function modifySchematics(event) {
    const { player } = event;
    const stage = quest.getStage(player);
    if (stage < STAGE_CUP_GIVEN || quest.isComplete(player)) return;
    event.handled = true;
    if (inChat(player)) return;
    play(player, JIM_NPC_ID, PAGE, stage < STAGE_HOLD_BUILT ? JIM_SCHEMATICS_BEFORE_VARIANT : JIM_SCHEMATICS_AFTER_VARIANT);
  }

  // ==========================================================================
  // The quest's shipyard visit (rsprox 242, ticks 3544-3594)
  // ==========================================================================

  /** The raft's cargo hold (facility row 8462): the one the client lets stage 28 build free. */
  const RAFT_CARGO_HOLD_FACILITY = 8462;
  const shipyardJimByPlayer = new WeakMap();

  function isQuestRaftHold(player, boat, hotspot, facility) {
    const raft = questRaft(player);
    return quest.getStage(player) === STAGE_CUP_GIVEN && hotspot === 0 && facility === RAFT_CARGO_HOLD_FACILITY
      && !!raft && raft.slot === boat?.slot;
  }

  /** rsprox 242, 1002482: the fade out (3544), the shipyard (3545), the fade in (3546), then Jim carries on (3547). */
  function travelToShipyard(player, dock, raft, resume) {
    const visiting = () => settled(player) && Shipyard.visitedBoat(player) !== undefined;
    const manager = player.getDialogueManager(), waiting = manager.getCurrent();
    const here = onTheWay(player);
    // The talk waits with its chatbox closed; one that is up is another's.
    const waits = () => manager.getCurrent() === waiting && !chatboxUp(player);
    travelFade(player, true);
    Scenes.later(player, 1, () => {
      if (settled(player) && here() && waits()) {
        Shipyard.beginVisit(player, dock, raft.slot, undefined, { questVisit: true });
        ensureShipyardJim(player);
      }
      Scenes.later(player, 1, () => travelFade(player, false));
      Scenes.later(player, 2, () => {
        if (!visiting()) {
          if (waiting && manager.getCurrent() === waiting) manager.reset();
          return;
        }
        beginShipyardTutorial(player);
        if (waits()) resume();
        else if (waiting && manager.getCurrent() === waiting) manager.reset();
      });
    });
  }

  function beginShipyardTutorial(player) {
    ensureShipyardJim(player);
    openIntroHud(player);
    shipyardHint(player);
  }

  function ensureShipyardJim(player) {
    if (shipyardJimByPlayer.get(player)?.isRegistered?.()) return;
    const npc = spawnOwnerNpc(JIM_SHIPYARD_RAW_NPC_ID, JIM_SHIPYARD_TILE, player);
    if (npc) shipyardJimByPlayer.set(player, npc);
  }

  /** Tools first (the saws, then the hammers), then the gangplank, then the raft's hotspot. */
  function shipyardHint(player) {
    if (quest.getStage(player) !== STAGE_CUP_GIVEN || Shipyard.visitedBoat(player) === undefined) return;
    if (!held(player, SAW_ITEM_ID)) return introHint(player, HINT.SAW, ARROW_SAWS);
    if (!held(player, HAMMER_ITEM_ID)) return introHint(player, HINT.HAMMER, ARROW_HAMMERS);
    const visit = Shipyard.aboardVisit(player);
    if (!visit) return introHint(player, HINT.GANGPLANK, ARROW_GANGPLANK);
    introHint(player, HINT.HOTSPOT, deckArrow(visit.shown, ARROW_RAFT_HOTSPOT));
  }

  /** Jim covers the raft cargo hold's materials at stage 28 (client scripts 8828/8839, rsprox 242). */
  function handleFacilityCost(event) {
    if (isQuestRaftHold(event.player, event.boat, event.hotspot, event.facility)) event.provided = true;
  }

  /** The shipped shipyard UI's completed facility build advances the quest exactly once. */
  function handleFacilityBuilt({ player, boat, hotspot, facility }) {
    if (!isQuestRaftHold(player, boat, hotspot, facility)) return;
    quest.setStage(player, STAGE_HOLD_BUILT);
    introHint(player, HINT.DONE);
    if (inChat(player)) return;
    // Its message ("Junior Jim helpfully provides ...") is a chat message on live, then his line.
    play(player, JIM_NPC_ID, PAGE, JIM_BUILD_VARIANT, undefined, shipyardJimByPlayer.get(player) ?? null);
  }

  /** The portal at stage 30: back on the docks, Jim carries on from his shipyard return line. */
  function endShipyardTutorial(player) {
    if (!shipyardJimByPlayer.has(player)) return;
    closeIntroHud(player);
    clearArrow(player);
    removeTracked(player, shipyardJimByPlayer);
  }

  function handleShipyardExited({ player }) {
    endShipyardTutorial(player);
    if (quest.getStage(player) !== STAGE_HOLD_BUILT) return;
    const landed = aboard(player);
    Scenes.later(player, 1, () => {
      // Whoever has gone from the landing, or is dying, asks Jim on the docks: he has the same line there.
      if (!settled(player) || !landed() || quest.getStage(player) !== STAGE_HOLD_BUILT || inChat(player)) return;
      play(player, JIM_NPC_ID, PAGE, JIM_SHIPYARD_RETURN_VARIANT, afterShipyardReturn);
    });
  }

  /** The return variant from after its teleport (HrNl3J): "Okay, looks like that's you all sorted". */
  function afterShipyardReturn(steps) {
    const at = steps.findIndex((step) => step.id === BACK_TO_PANDEMONIUM_ACTION_ID);
    return at < 0 ? steps : steps.slice(at + 1);
  }

  function handleShipyardBoarded({ player }) {
    shipyardHint(player);
  }

  /**
   * Jim's crate handed in: the stage comes with the delivery itself (rsprox.com ef724086e59c45818cc3bb4adb258ec6 tick 1702),
   * however the player brought the crate, as there is no second one to deliver.
   */
  function handleTaskCompleted({ player, task }) {
    const stage = quest.getStage(player);
    if (task.id !== QUEST_PORT_TASK_ID || stage < STAGE_JOB_ACCEPTED || stage >= STAGE_CARGO_DELIVERED) return;
    quest.setStage(player, STAGE_CARGO_DELIVERED);
    ensureOldGrog(player);
  }

  /**
   * A save from when the stage came a tick after the delivery, and a logout in between lost it, has 42 and no task (it can't
   * be cancelled): the task is given again. Ours.
   */
  function recoverCargoTask(player) {
    if (quest.getStage(player) === STAGE_PANDEMONIUM) assignCargoTask(player);
  }

  /** The option clicked on the ship's helm or sails, or null for anything else. */
  function tutorialControl(event, scene) {
    const name = event.definition?.getName?.();
    const option = event.definition?.getInteractions?.()?.[event.clickType - 1];
    const helm = name === "Helm" || tutorialPartIds(scene, "helm").has(event.objectId);
    const sails = name === "Sails" || tutorialPartIds(scene, "sails").has(event.objectId);
    return helm || sails ? { helm, option } : null;
  }

  /**
   * The ship's helm and sails. Navigate takes the helm for the voyage; before the briefing is over
   * or once at the wreck, the crew talk instead. The rest (the sails, Stop-navigating) is Sailing's.
   */
  function handleTutorialControls(event) {
    const { player } = event;
    const scene = tutorialScene(player);
    if (!scene || !StaticShips.isAboard(player, scene.staticShip)) return false;
    const control = tutorialControl(event, scene);
    if (!control) return false;
    const stage = quest.getStage(player);
    if (stage === STAGE_ARRIVED || stage === STAGE_SALVAGE_READY) {
      event.handled = true;
      if (inChat(player)) return true;
      if (stage === STAGE_ARRIVED) explainSalvaging(player);
      else play(player, WILL_NPC_ID, PAGE, WILL_ARRIVAL_AGAIN_VARIANT);
      return true;
    }
    if (!control.helm || control.option !== "Navigate") return false;
    event.handled = true;
    if (inChat(player)) return true;
    if (stage === STAGE_BOARDED) startDeckDialogue(player, scene);
    else takeTutorialHelm(player, scene, stage);
    return true;
  }

  function takeTutorialHelm(player, scene, stage) {
    if (scene.will?.getInteractingMobile?.() === player) scene.will.setMobileInteraction(null);
    const request = { player, boat: scene.boat, accepted: false };
    api.emitCustomEvent("sailing:take-helm", request);
    if (request.accepted !== true || scene.atHelm) return;
    scene.atHelm = true;
    if (stage === STAGE_SAILING) quest.setStage(player, STAGE_SAIL_ACCEPTED);
    Scenes.cancel(player);
    Scenes.closeFade(player);
    // The crew speak up a tick after the wheel is taken (rsprox.com ef724086e59c45818cc3bb4adb258ec6 ticks 615-616).
    Scenes.later(player, 1, () => {
      if (!onShip(player, scene) || scene.boat.helmPlayerId !== player.getIndex() || scene.arrived) return;
      sayHeading(player, scene);
      // Sails set in the same tick have shown their own step already.
      if (scene.boat.moveMode === sailingContent.MOVE_MODE.STOPPED) introHint(player, HINT.HEADING);
    });
  }

  /** Observe an accepted canonical mode change; repeated inputs never restart a voyage. */
  function handleTutorialSailModeChanged({ player, boat, mode }) {
    const scene = tutorialScene(player);
    // The sails' panel can still be open on someone moved away this tick.
    if (!onShip(player, scene)) return;
    if (scene.boat === boat && !scene.arrived && scene.atHelm
      && quest.getStage(player) === STAGE_SAIL_ACCEPTED) {
      // Live arrives when the player stops the boat at the wreck (rsprox 242, tick 3300).
      if (mode === "stop") {
        if (scene.voyageStarted && nearWreck(boat)) arriveAtWreck(player, scene);
        else introHint(player, HINT.RESTART);
        return;
      }
      if (mode === "full" || mode === "half") introHint(player, scene.toldToStop ? HINT.STOP_HERE : HINT.STOP);
    }
    const moveMode = mode === "full" ? sailingContent.MOVE_MODE.FULL
      : mode === "half" ? sailingContent.MOVE_MODE.HALF
      : mode === "reverse" ? sailingContent.MOVE_MODE.REVERSE : undefined;
    if (scene.boat !== boat || scene.arrived || scene.voyageStarted || moveMode === undefined
      || quest.getStage(player) !== STAGE_SAIL_ACCEPTED || !scene.atHelm
      || !boat.ownerOnly || boat.ownerPlayerId !== player.getIndex()
      || boat.helmPlayerId !== player.getIndex() || boat.moveMode !== moveMode
      || sailingContent.getVarbit(player, sailingContent.VARBIT.SIDEPANEL_BOAT_MOVE_MODE) !== moveMode) return;
    scene.voyageStarted = true;
  }

  /**
   * A boat-mounted hook is operated over the side from where the player already stands; the
   * cache's 1x1 hook carries clipMask 15, so the generic object route cannot find a reachable
   * side. Use the engine's route destination contract to operate from the current deck tile.
   */
  function routeTutorialHook(event) {
    if (event.clickType !== 1 || (event.objectId !== SALVAGING_HOOK_BASE_OBJECT_ID
      && event.objectId !== SALVAGING_HOOK_OBJECT_ID) || !tutorialScene(event.player)) return;
    const at = event.player.getLocation();
    const object = event.object.getLocation();
    if (Math.max(Math.abs(object.getX() - at.getX()), Math.abs(object.getY() - at.getY())) > 3) return;
    event.destination = { x: at.getX(), y: at.getY(), z: at.getZ() };
  }

  /** Observe arrival without replaying a recorder's heading inputs over the player's controls. */
  function watchTutorialVoyages() {
    for (const [player, scene] of tutorialScenes) {
      if (!StaticShips.isAboard(player, scene.staticShip)) {
        // A teleport or a death took them off; a logout has its own handler.
        const left = player.isRegistered?.() !== false;
        endTutorialShip(player);
        if (left) leftShip(player);
        continue;
      }
      scene.ticks++;
      if (!settled(player)) continue;
      const stage = quest.getStage(player);
      const boat = scene.boat;
      if (stage >= STAGE_SAIL_ACCEPTED) recordPosition(player, boat);
      if (stage !== STAGE_SAIL_ACCEPTED || scene.arrived) continue;
      if (scene.voyageStarted && boat.moveMode === sailingContent.MOVE_MODE.STOPPED && nearWreck(boat)) {
        // Stopped by letting go of the helm, or before a logout; the sails' own stop arrives at once.
        arriveAtWreck(player, scene);
        continue;
      }
      if (boat.helmPlayerId !== player.getIndex()) {
        // Away from the helm the gust passes with no lull event (Trim.Helm), so don't wait on one.
        scene.wind = "calm";
        if (scene.atHelm) {
          scene.atHelm = false;
          introHint(player, HINT.HELM, deckArrow(boat, ARROW_HELM));
        }
      }
      if (scene.voyageStarted) {
        const near = nearWreck(boat);
        if (near && !scene.toldToStop && boat.moveMode !== sailingContent.MOVE_MODE.STOPPED) {
          scene.toldToStop = true;
          eitherCrewSays(player, scene, pickLine(STOP_HERE_LINES));
          introHint(player, HINT.STOP_HERE);
        } else if (!near && scene.toldToStop) {
          // Live puts the HUD back on leaving (rsprox 235 3651, tick 512); a return calls it again.
          scene.toldToStop = false;
          if (boat.moveMode !== sailingContent.MOVE_MODE.STOPPED) sailingHint(player, scene);
        }
      }
      if (headingDue(scene)) sayHeading(player, scene);
    }
  }

  /** Will explains as the ship stops. Ours: a chat something else has open is left alone, and he starts once it is gone. */
  function explainOnArrival(player, scene) {
    if (!onShip(player, scene) || scene.explained || quest.getStage(player) !== STAGE_ARRIVED) return;
    if (inChat(player)) Scenes.later(player, 1, () => explainOnArrival(player, scene));
    else explainSalvaging(player);
  }

  function arriveAtWreck(player, scene) {
    scene.arrived = true;
    // Capture381 releases the helm/hand pose when stage12 is reached, before the hook.
    api.emitCustomEvent("sailing:leave-helm", { player, boat: scene.boat });
    scene.boat.moveMode = sailingContent.MOVE_MODE.STOPPED;
    scene.boat.velocity = 0;
    quest.setStage(player, STAGE_ARRIVED);
    player.getPacketSender().sendVarbit(VARBIT_REACHED_WRECK, 1);
    // Ticks 729-730.
    Scenes.later(player, 1, () => {
      if (onShip(player, scene) && quest.getStage(player) === STAGE_ARRIVED) introHint(player, HINT.HIDDEN);
    });
    explainOnArrival(player, scene);
  }

  function handleObjectInteraction(event) {
    // The sails' Set is option 2, so these come before the clickType-1 guard of the rest.
    if (handleTutorialControls(event)) return;
    if (event.clickType !== 1) return;
    switch (event.objectId) {
      case SALVAGING_HOOK_BASE_OBJECT_ID:
      case SALVAGING_HOOK_OBJECT_ID:
        deploySalvagingHook(event);
        return;
      case ObjectIdentifiers.CRATE_OF_HAMMERS:
        takeFromCrate(event, JIM_CRATE_HAMMERS_VARIANT);
        return;
      case ObjectIdentifiers.CRATE_OF_SAWS:
        takeFromCrate(event, JIM_CRATE_SAWS_VARIANT);
        return;
      case ObjectIdentifiers.BOAT_SCHEMATICS:
        modifySchematics(event);
        return;
      default:
    }
  }

  function registerQuestObject(objectId, tile) {
    const object = new GameObject(objectId, new Location(tile.x, tile.y, 0), 10, tile.rotation ?? 0, null);
    ObjectManager.register(object, true);
    return object;
  }

  /** Ledger tables the world's maps lack at the two ports the quest uses. */
  function installQuestObjects() {
    if (questObjectsInstalled) return;
    questObjectsInstalled = true;
    registerQuestObject(PORT_SARIM_LEDGER_BASE, PORT_SARIM_LEDGER_TILE);
    registerQuestObject(PANDEMONIUM_LEDGER_BASE, PANDEMONIUM_LEDGER_TILE);
  }

  /** The quest's sibling varbits in varp 4959 are not stage-writable, so re-send them. */
  function sendIntroVarbits(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_ARRIVED) player.getPacketSender().sendVarbit(VARBIT_REACHED_WRECK, 1);
    if (player.getAttribute(CARGO_GIFTS_ATTRIBUTE) === true || stage >= STAGE_COMPLETE) {
      player.getPacketSender().sendVarbit(VARBIT_RECEIVED_REPAIR_KITS, 1);
    }
  }

  /** The login bootstrap's all-spells-unlocked send clobbers shared varps; re-send ours. */
  function handleBootstrap({ player }) {
    if (player) sendIntroVarbits(player);
  }

  // ==========================================================================
  // Session lifecycle
  // ==========================================================================

  /** Maps saves written by the old invented 1..16 ladder onto the live stage values once. */
  /** Saves from the invented 1..16 ladder (version 0/1) onto version 2's values. */
  const LEGACY_STAGES = { 1: 2, 2: 6, 3: 8, 4: 8, 5: 10, 6: 12, 7: 16, 8: 18, 9: 20, 10: 22, 11: 26, 12: 30, 13: 32, 14: 38, 15: 44, 16: 46 };
  /**
   * Version 2 set 18 on Steve's Ribs line, 20 on Ribs's choice and 22 on Steve's Jim line; live
   * (and Quest Helper) set them one line earlier each: 18 mid-welcome, 20 Ribs line, 22 Ribs's last
   * line, 24 Steve's "Jolly Roger!". A version 2 save at 18/20/22 is at live's 20/22/24.
   */
  const V2_STAGES = { 18: 20, 20: 22, 22: 24 };

  function migrateStage({ player }) {
    const version = Number(player.getAttribute(STAGE_VERSION_ATTRIBUTE)) || 0;
    if (version === STAGE_VERSION) return;
    let stage = quest.getStage(player);
    if (version < 2) stage = LEGACY_STAGES[stage] ?? stage;
    if (version < 3) stage = V2_STAGES[stage] ?? stage;
    if (stage !== quest.getStage(player)) quest.setStage(player, stage);
    player.setAttribute(STAGE_VERSION_ATTRIBUTE, STAGE_VERSION);
  }

  function handleLogin({ player }) {
    refreshQuestList(player);
    recoverCargoTask(player);
    installQuestObjects();
    ensureRibs(player);
    scheduleEnsureSteve(player);
    const stage = quest.getStage(player);
    if (stage >= STAGE_BOARDED && stage <= STAGE_SALVAGE_READY && player.getAttribute(TUTORIAL_ASHORE_ATTRIBUTE) !== true
      && startTutorialShip(player)) scheduleDeckDialogue(player);
    if (stage >= STAGE_CARGO_DELIVERED && stage < STAGE_GROG_DONE) ensureOldGrog(player);
    sendIntroVarbits(player);
  }

  function handleLogout({ player }) {
    if (!player) return;
    breakOff(player);
    Scenes.cancel(player);
    endSalvageScene(player, { logout: true, restore: false });
    const ship = tutorialScene(player), at = player.getLocation();
    // Moved off the deck this tick, before the voyage's watch saw it: a login doesn't bring them back aboard.
    if (ship && !ship.boat.containsDeckTile(at.getX(), at.getY())) leftShip(player);
    endTutorialShip(player, "logout");
    removeTracked(player, shipyardJimByPlayer);
    removeOldGrog(player);
    removeTracked(player, steveByPlayer);
    removeTracked(player, ribsByPlayer);
  }

  // ==========================================================================
  // Journal and rewards
  // ==========================================================================

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>I returned to Steve and he introduced me to Old Grog, a</str>",
        "<str>privateer hunting Will and Anne. Old Grog agreed to let me</str>",
        "<str>join him once I get more experience out at sea.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage >= STAGE_JIM_DONE) {
      return [
        "<str>I sailed to Port Sarim and collected Jim's Cargo before</str>",
        "<str>delivering it to The Pandemonium. I should now check back in</str>",
        "with <col=800000>Steve</col> and see if he has an update on Will and Anne.",
      ];
    }
    if (stage >= STAGE_CARGO_DELIVERED) {
      return [
        "<str>I sailed to Port Sarim and collected Jim's Cargo before</str>",
        "<str>delivering it to The Pandemonium.</str>",
        "",
        "I should let <col=800000>Jim</col> know.",
      ];
    }
    if (stage >= STAGE_PANDEMONIUM) {
      return [
        "<str>For my first adventure on my new Raft, Junior Jim</str>",
        "<str>suggested I pick up some Cargo from Port Sarim for him.</str>",
        "<str>I sailed there and collected the Cargo.</str>",
        "",
        "I should now deliver it to the <col=800000>Port Master</col> on",
        "<col=800000>The Pandemonium</col>.",
      ];
    }
    if (stage >= STAGE_LOG_GIVEN) {
      return [
        "<str>Junior Jim traded the Cup I found for a Raft, helped me</str>",
        "<str>build a Cargo Hold on it and gave me a Captain's Log.</str>",
        "",
        "I should board my <col=800000>Raft</col> at The Pandemonium and sail",
        "to <col=800000>Port Sarim</col> to collect Jim's Cargo.",
      ];
    }
    if (stage >= STAGE_HOLD_BUILT) {
      return [
        "<str>Junior Jim traded the Cup I found for a Raft and helped me</str>",
        "<str>build a Cargo Hold on it.</str>",
        "",
        "I should speak to <col=800000>Jim</col> again about heading out to sea.",
      ];
    }
    if (stage >= STAGE_CUP_GIVEN) {
      return [
        "<str>I traded the Cup I found in exchange for a Raft.</str>",
        "",
        "I should gather a <col=800000>hammer</col> and a <col=800000>saw</col>,",
        "board my Raft and build a <col=800000>Cargo Hold</col>.",
      ];
    }
    if (stage >= STAGE_SENT_TO_JIM) {
      return [
        "<str>Steve told me I'd need a Boat of my own and directed me to</str>",
        "<str>Junior Jim on the docks of The Pandemonium.</str>",
        "",
        "I should speak to <col=800000>Junior Jim</col>.",
      ];
    }
    if (stage >= STAGE_RIBS_DONE) {
      return [
        "<str>At Steve's suggestion I spoke with Ribs, the previous owner</str>",
        "<str>of the Map. He believed the Medallion taken by Will and Anne</str>",
        "<str>to be cursed.</str>",
        "",
        "I should discuss this with <col=800000>Steve</col>.",
      ];
    }
    if (stage >= STAGE_SENT_TO_RIBS) {
      return [
        "<str>I spoke to Steve Beanie, who told me Will and Anne stole a</str>",
        "<str>Map from The Pandemonium and it led them to the Medallion.</str>",
        "",
        "He suggested I discuss the Map with <col=800000>Ribs</col>.",
      ];
    }
    if (stage >= STAGE_SALVAGED) {
      return [
        "<str>I manned the Salvaging Hook and collected a Cup and a</str>",
        "<str>Medallion. Will and Anne betrayed me and pushed me overboard,</str>",
        "<str>but I washed up on a nearby island.</str>",
        "",
        "I should discuss my situation with <col=800000>Steve Beanie</col>.",
      ];
    }
    if (stage >= STAGE_ARRIVED) {
      return [
        "<str>I joined Will and Anne on their Boat and sailed them to a</str>",
        "<str>spot east of the Karamja Shipyard to gather some salvage.</str>",
        "",
        "I should man the <col=800000>Salvaging Hook</col> when ready.",
      ];
    }
    if (stage >= STAGE_SAILING) {
      return [
        "<str>I joined Will and Anne on their Boat and they asked me to</str>",
        "<str>sail them to a spot east of the Karamja Shipyard to gather</str>",
        "<str>some salvage.</str>",
      ];
    }
    if (stage >= STAGE_STARTED) {
      return [
        "<str>I spoke to Will and Anne on the Port Sarim docks. They</str>",
        "<str>offered me a job and asked me to join them on their Boat to</str>",
        "<str>discuss the details.</str>",
        "",
        "I should let them know when I'm ready to board the Boat.",
      ];
    }
    return [
      "I can start this quest by talking to <col=800000>Will</col> and",
      "<col=800000>Anne</col> on the docks of <col=800000>Port Sarim</col>.",
    ];
  }

  function grantReward(player) {
    const skills = player.getSkillManager();
    skills.addExperiences(Skill.SAILING, SAILING_XP);
    const inventory = player.getInventory();
    const Item = api.core.Item;
    // registerQuest adds the first coupon; top the stack up to 25. forceAdd merges the
    // stackable coupons and drops overflow instead of silently losing the quest rewards.
    inventory.forceAdd(player, new Item(SAWMILL_COUPON_ITEM_ID, SAWMILL_COUPONS - 1));
    // Jim stows the kits in the raft's hold first (stage 44's dialogue); a completion that never
    // went through it still gets them.
    stowCargoHoldGifts(player);
    player.getPacketSender().sendVarbit(VARBIT_RECEIVED_REPAIR_KITS, 1);
  }

  quest = registerQuest(api, {
    key: "pandemonium",
    name: "Pandemonium",
    varpId: VARP_SAILING_INTRO,
    varbitId: VARBIT_SAILING_INTRO,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 1,
    xpRewards: [{ skillId: Skill.SAILING.getIndex(), amount: SAILING_XP, label: "Sailing" }],
    rewardItemId: SAWMILL_COUPON_ITEM_ID,
    // The scroll as live sends it (rsprox.com ef724086e59c45818cc3bb4adb258ec6 tick 1860).
    rewardText: ["1 Quest Point", "Access to the Sailing skill", "Access to the Pandemonium", "A raft",
      `${SAILING_XP} Sailing XP`, `${SAWMILL_COUPONS} Sawmill coupons`],
    scrollItemId: MEDALLION_ITEM_ID,
    scrollItemZoom: 400,
    scrollItemPosition: [77, 127],
    completionJingleId: COMPLETION_JINGLE,
    completionJingleLengthMs: 6325,
    buildJournal,
    onReward: grantReward,
    onReset(player) {
      resetCargo(player);
      player.setAttribute(TUTORIAL_POSITION_ATTRIBUTE, null);
      player.setAttribute(TUTORIAL_ASHORE_ATTRIBUTE, false);
    },
  });

  StaticShips.attach(api);
  api.persistAttribute(STAGE_VERSION_ATTRIBUTE, 0);
  api.persistAttribute(CARGO_GIFTS_ATTRIBUTE, false);
  api.persistAttribute(TUTORIAL_POSITION_ATTRIBUTE, null);
  api.persistAttribute(TUTORIAL_ASHORE_ATTRIBUTE, false);
  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onNpcInteraction("Will", { "Talk-to": willAnneTalkTo });
  api.onNpcInteraction("Anne", { "Talk-to": willAnneTalkTo });
  api.onNpcInteraction("Old Grog", { "Talk-to": grogTalkTo });
  api.onNpcInteraction(questTalkTo);
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("npc-dialogue:line", handleDialogueLine);
  api.onCustomEvent("npc-dialogue:line", Talk.holdLine);
  api.onCustomEvent("npc-dialogue:choice", Talk.holdChoice);
  api.onCustomEvent("npc-dialogue:menu", Talk.holdMenu);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:action", Talk.holdAction);
  api.onObjectInteraction(handleObjectInteraction);
  BoatManager.onAfterTick(watchTutorialVoyages);
  holdSceneClicks(api, inHeldScene);
  api.onObjectRoute(routeTutorialHook);
  api.onCustomEvent("sailing:facility-cost", handleFacilityCost);
  api.onCustomEvent("sailing:facility-built", handleFacilityBuilt);
  api.onCustomEvent("sailing:shipyard-exited", handleShipyardExited);
  api.onCustomEvent("sailing:shipyard-visit-ended", ({ player }) => endShipyardTutorial(player));
  api.onCustomEvent("port-tasks:hold-warning", questCargoWarning);
  api.onCustomEvent("port-tasks:task-completed", handleTaskCompleted);
  api.onCustomEvent("sailing:gust", handleTutorialGust);
  api.onCustomEvent("sailing:trimmed", handleTrimmed);
  api.onCustomEvent("sailing:lull", handleTutorialLull);
  api.onCustomEvent("sailing:sail-mode-changed", handleTutorialSailModeChanged);
  api.onCustomEvent("sailing:disembark-supplied", handleSuppliedDisembark);
  api.onCustomEvent("sailing:boarded", handleBoarded);
  api.onCustomEvent("sailing:left", handleLeft);
  api.onPlayerLogin(migrateStage);
  api.onServerStartup(installQuestObjects);
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
  api.onPlayerDeath(handleSalvageDeath);
  api.onCustomEvent("player:bootstrap-complete", handleBootstrap);
};
