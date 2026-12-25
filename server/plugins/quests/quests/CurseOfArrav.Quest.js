/**
 * The Curse of Arrav (members).
 *
 * The words come from the "The Curse of Arrav" transcript page; this plugin
 * supplies the variant selector for Elias White (12610), the start hook, the
 * prose-condition answers for the lever/key sequence, the skeleton loot, the
 * canopic-jar chain, the fort/tapestry hand-in, the base infiltration and the
 * heart cutscene that completes the quest.
 *
 * The stage numbers below are durable plugin stages and say what is done. The native
 * varbit says what is next; nativeProgress translates (NEXT_PHASE, and
 * docs/quests/native-quest-state-a.md).
 *
 * Stage (varbit 11479 "coa", in varp 4498 "coa_primary"):
 *   0  not started            2  accepted the quest (start hook)
 *   4  entered the Uzer Mastaba (Entry 50201)
 *   6  first lever pulled      8  both levers pulled (imposing doors unlocked)
 *   10 golem guard defeated    12 reached the mastaba lower level (its varbit goes on when the recipe mural is read)
 *   14 canopic jar (oil) found 16 canopic jar filled (3 dwellberries + ring)
 *   18 showed the jar to Elias in the oasis
 *   20 entered the Trollweiss tunnels (rubble-mining stages 22-28 skipped)
 *   30 climbed into Zemouregal's Fort
 *   32 spoke to Arrav         34 searched the flame tapestry
 *   38 gave the plans to Elias (heist briefing)  42 Elias departs for the base
 *   44 met Elias outside the base (chose "Ready when you are.")
 *   46 opened the base's inner door with the Base key
 *   48 opened the vault's metal doors
 *   50 grappled over the fire traps
 *   52 took Arrav's heart (cutscene)
 *   56 Elias brought the player back to the oasis; talking to him there finishes the quest
 *   58 complete
 *
 * The two mastaba-lever varbits (11481 north / 11482 south, also from varp 4498) are 0, 1 with the key turned, 2 pulled.
 *
 * Source: OSRS Wiki (The Curse of Arrav, Transcript:The Curse of Arrav,
 * Transcript:The Curse of Arrav/Journal); ids from the cache gameval dump:
 * items 30308-30317, NPCs 12610/14125/14129, objects 50201-50211, 50348-50353,
 * 50508-50543, 55779-55796, varp 4498 / varbits 11479-11483.
 *
 * Gaps / approximations (no instance, mining, interface or transform support):
 * - the mastaba's upper floor is the shared map (live: the player's own copy); ../coa/Mastaba.CurseOfArrav.js has its
 *   levers and doors, ../coa/Golem.CurseOfArrav.js the golem guard, ../coa/FloorPuzzle.CurseOfArrav.js the lower floor
 *   with its coloured tiles;
 * - levels 20-28 are compressed:
 *   the tunnel Cave 55779 is registered at the closed entrance 50583 and moves
 *   the player straight to the fort cellar, skipping the rubble maze;
 * - the base trapdoor is registered (50689 is placed with no actions) and the
 *   sewer maze is compressed: the kitchen Pipe 50523 crosses straight to the
 *   corridor's Pipe 50526, by the storage room and the vault doors, and that one
 *   crosses straight back;
 * - the oasis Elias is the cache's multi-NPC 14123 on varbit 9658; the base's is still
 *   the player's own 12610, not the multi-NPC 14124;
 * - the Arrav fight and the vault-code interface are not fought/solved: the doors open
 *   without the code (the code key can be read), and the pedestal plays the full taking-the-heart + escape transcript in one go;
 * - the junk-skeleton variants and the east/west mural ids are placed by the
 *   wiki's wording, which names no coordinates - QuestHelper only fixes the two
 *   key skeletons (50350, 50353) and the south mural (55790), which are used;
 * - the mastaba spear traps (Odd markings) are in ../coa/SpearTraps.CurseOfArrav.js;
 * - quest requirement checks (Defender of Varrock, Troll Romance, the listed
 *   skills) are not enforced here; members gating is the quest list's job.
 */
module.exports = function registerCurseOfArravQuest(api) {
  const {
    Location,
    GameObject,
    MapObjects,
    ObjectManager,
    RegionManager,
    Skill,
    ItemIdentifiers,
    NpcIdentifiers,
    ObjectIdentifiers,
    DialogueChainBuilder,
    StatementDialogue,
  } = api.core;
  const { registerQuest, refreshQuestList, startTranscript, loadTranscripts } = require("../QuestRuntime");
  const { LEVER } = require("../coa/Mastaba.CurseOfArrav");

  const PAGE = "The Curse of Arrav";
  const START_HOOK = "quest:the-curse-of-arrav:start";

  const VARP_COA = 4498; // "coa_primary"
  const VARBIT_COA = 11479; // "coa"
  const VARBIT_LEVER_NORTH = 11481; // "coa_mastaba_lever_1"
  const VARBIT_LEVER_SOUTH = 11482; // "coa_mastaba_lever_2"
  const VARBIT_FLOOR_PUZZLE_DISABLED = 11483; // "coa_floor_puzzle_disabled"

  const STAGE_NOT_STARTED = 0;
  const STAGE_STARTED = 2;
  const STAGE_ENTERED_TOMB = 4;
  const STAGE_ONE_LEVER = 6;
  const STAGE_DOORS_OPEN = 8;
  const STAGE_GOLEM_DEAD = 10;
  const STAGE_LOWER_TOMB = 12;
  const STAGE_JAR_TAKEN = 14;
  const STAGE_JAR_FILLED = 16;
  const STAGE_JAR_SHOWN = 18;
  const STAGE_IN_TUNNELS = 20;
  const STAGE_AT_FORT = 30;
  const STAGE_ARRAV_MET = 32;
  const STAGE_TAPESTRY_SEARCHED = 34;
  const STAGE_PLANS_GIVEN = 38;
  const STAGE_ELIAS_DEPARTS = 42;
  const STAGE_MET_AT_BASE = 44;
  const STAGE_INNER_DOOR_OPEN = 46;
  const STAGE_METAL_DOORS_OPEN = 48;
  const STAGE_GRAPPLED = 50;
  const STAGE_HEART_TAKEN = 52;
  const STAGE_RESCUED = 56;
  const STAGE_COMPLETE = 58;

  const ELIAS_NPC_ID = NpcIdentifiers.ELIAS_WHITE; // 12610, indexed to the COA page
  // coa_elias_white_oasis: 12610 while varbit 9658 is 5, which DefenderOfVarrock.Quest keeps (eliasAfterQuest).
  const OASIS_ELIAS_NPC_ID = 14123;
  const ARRAV_NPC_ID = NpcIdentifiers.ARRAV_3; // 14129 "Arrav", Talk-to
  const GOLEM_GUARD_NPC_ID = NpcIdentifiers.GOLEM_GUARD; // 14125, combat 141
  const ZEMOUREGAL_NPC_ID = NpcIdentifiers.ZEMOUREGAL; // 12614, chathead for the cutscene

  const DWELLBERRIES_ITEM_ID = ItemIdentifiers.DWELLBERRIES; // 2126
  const RING_OF_LIFE_ITEM_ID = ItemIdentifiers.RING_OF_LIFE; // 2570
  const MASTABA_KEY_ITEM_ID = ItemIdentifiers.MASTABA_KEY; // 30308 (north lever)
  const MASTABA_KEY_2_ITEM_ID = ItemIdentifiers.MASTABA_KEY_2; // 30309 (south lever)
  const BASE_PLANS_ITEM_ID = ItemIdentifiers.BASE_PLANS; // 30310
  const BASE_KEY_ITEM_ID = ItemIdentifiers.BASE_KEY; // 30311
  const CANOPIC_JAR_OIL_ITEM_ID = ItemIdentifiers.CANOPIC_JAR_OIL_; // 30312
  const CANOPIC_JAR_BERRIES_ITEM_ID = ItemIdentifiers.CANOPIC_JAR_OIL_AND_BERRIES_; // 30313
  const CANOPIC_JAR_FULL_ITEM_ID = ItemIdentifiers.CANOPIC_JAR_FULL_; // 30314
  const CODE_KEY_ITEM_ID = ItemIdentifiers.CODE_KEY; // 30316
  const DECODER_STRIPS_ITEM_ID = ItemIdentifiers.DECODER_STRIPS; // 30317

  // The floor grid's lever is placed as the multiloc 55784 ("coa_mastaba_floor_puzzle_lever")
  // at 3735,4719 and 3863,4719; varbit 11483 picks 50205 (Pull) or 50206 (pulled, no ops).
  const FLOOR_PUZZLE_LEVER_OBJECT_ID = 55784;
  const TUNNEL_ENTRANCE_CLOSED_OBJECT_ID = 50583; // placed 4x4 "null", no actions
  const BASE_TRAPDOOR_CLOSED_OBJECT_ID = 50689; // placed "null", no actions

  // 50201 Entry and 50202 Stairs are in LocTeleports' captured data already.
  const IMPOSING_DOORS_OBJECT_ID = ObjectIdentifiers.IMPOSING_DOORS_4; // 50211 Open
  const TUNNEL_CAVE_OBJECT_ID = ObjectIdentifiers.CAVE_117; // 55779 Enter, registered at the entrance
  const SKELETON_OBJECT_IDS = new Map([
    [ObjectIdentifiers.SKELETON_134, "tomb-raiding-searching-the-skeleton-by-the-dais"], // 50348
    [ObjectIdentifiers.SKELETON_135, "tomb-raiding-searching-the-skeleton-by-the-entrance-of-the-room-with-the-boat"], // 50349
    [ObjectIdentifiers.SKELETON_136, "tomb-raiding-searching-the-south-skeleton-in-the-tunnel"], // 50350, first key
    [ObjectIdentifiers.SKELETON_137, "tomb-raiding-searching-the-skeleton-south-of-the-boat"], // 50351
    [ObjectIdentifiers.SKELETON_138, "tomb-raiding-searching-the-north-skeleton-in-the-tunnel"], // 50352
    [ObjectIdentifiers.SKELETON_139, "tomb-raiding-searching-the-skeleton-by-the-boat"], // 50353, second key
  ]);
  const SHELVES_OBJECT_ID = ObjectIdentifiers.SHELVES_164; // 55796 Search
  const RECIPE_MURAL_VARIANT = "tomb-raiding-inspecting-the-south-mural";
  // Each mural is three locs (middle, left, right), and all answer alike: rsprox 3168 t9246-t9428.
  const MURAL_OBJECT_IDS = new Map([
    [ObjectIdentifiers.MURAL_10, "tomb-raiding-inspecting-the-east-mural"], // 55787
    [ObjectIdentifiers.MURAL_11, "tomb-raiding-inspecting-the-east-mural"],
    [ObjectIdentifiers.MURAL_12, "tomb-raiding-inspecting-the-east-mural"],
    [ObjectIdentifiers.MURAL_13, RECIPE_MURAL_VARIANT], // 55790
    [ObjectIdentifiers.MURAL_14, RECIPE_MURAL_VARIANT],
    [ObjectIdentifiers.MURAL_15, RECIPE_MURAL_VARIANT],
    [ObjectIdentifiers.MURAL_16, "tomb-raiding-inspecting-the-west-mural"], // 55793
    [ObjectIdentifiers.MURAL_17, "tomb-raiding-inspecting-the-west-mural"],
    [ObjectIdentifiers.MURAL_18, "tomb-raiding-inspecting-the-west-mural"],
  ]);
  const FORT_STAIRS_OBJECT_ID = ObjectIdentifiers.STAIRS_264; // 50508 Climb-up (cellar -> fort)
  const FORT_STAIRS_DOWN_OBJECT_ID = ObjectIdentifiers.STAIRS_265; // 50509 Climb-down (fort -> cellar)
  const TUNNEL_EXIT_OBJECT_ID = ObjectIdentifiers.CAVE_108; // 50585 Exit (2755,10258)
  const FORT_DOOR_OBJECT_ID = ObjectIdentifiers.DOOR_702; // 50514 Open, into the tapestry room
  const TAPESTRY_OBJECT_ID = ObjectIdentifiers.TAPESTRY_3; // 50516 Search
  const BASE_WEST_DOOR_OBJECT_ID = ObjectIdentifiers.DOOR_704; // 50529 Open, securely locked
  const KITCHEN_PIPE_OBJECT_ID = ObjectIdentifiers.PIPE_27; // 50523 Squeeze-through
  const CORRIDOR_PIPE_OBJECT_ID = ObjectIdentifiers.PIPE_30; // 50526, the sewer's other end (3606,4579)
  const STORAGE_TABLE_IDS = new Set([
    ObjectIdentifiers.TABLE_405, // 50532
    ObjectIdentifiers.TABLE_406, // 50533, decoder strips
    ObjectIdentifiers.TABLE_407, // 50534
  ]);
  const STORAGE_CHEST_OBJECT_ID = ObjectIdentifiers.CHEST_237; // 50530 Open
  const METAL_DOORS_OBJECT_IDS = new Set([
    ObjectIdentifiers.METAL_DOORS, // 50517
    ObjectIdentifiers.METAL_DOORS_2, // 50518
  ]);
  const GRAPPLE_PIPE_OBJECT_IDS = new Set([
    ObjectIdentifiers.PIPE_31, // 50542 (west side)
    ObjectIdentifiers.PIPE_32, // 50543 (east side)
  ]);
  const PEDESTAL_OBJECT_ID = ObjectIdentifiers.PEDESTAL_28; // 50539 Take-from
  // The map places the actionless 2x2 pedestal 50538 (no identifier is generated for
  // it); the coa varbit swaps it to 50539, whose definition carries "Take-from".
  const HEART_PEDESTAL_OBJECT_ID = 50538;
  const BASE_TRAPDOOR_OPEN_OBJECT_ID = ObjectIdentifiers.TRAPDOOR_101; // 50142 Enter
  const BASE_TRAPDOOR_OPEN_REPLACEMENT_ID = ObjectIdentifiers.TRAPDOOR_100; // 50141 Open

  const BITS_ATTRIBUTE = "quest.curse_of_arrav.bits";
  /** The four letters on this player's code key, "" until it is first read. */
  const CODE_ATTRIBUTE = "curse-of-arrav:code";
  const CODE_LETTERS = "ABCDEFGHI"; // Quest Helper, MetalDoorSolver.java: "It reads ([A-I]{4})."
  const CODE_LENGTH = 4;
  const BIT_RECIPE_LEARNED = 1 << 3;
  const BIT_BASE_KEY_USED = 1 << 5;
  const BIT_TABLE_NOTES = 1 << 6;
  const BIT_LEVER_NORTH_PULLED = 1 << 7;
  const BIT_LEVER_SOUTH_PULLED = 1 << 8;
  const BIT_FLOOR_PUZZLE_DISABLED = 1 << 9;
  const BIT_LEVER_NORTH_KEYED = 1 << 20;
  const BIT_LEVER_SOUTH_KEYED = 1 << 21;
  /** Set from "Yes." to the last line of Elias' first briefing; not saved, so a login sends 4. */
  const BRIEFING_ATTRIBUTE = "curse-of-arrav:briefing";
  const BRIEFING_LAST_LINE = "Good luck in there. I will meet you here once you are done.";
  const TUNNELS_LINE = "The entrance is right on the top of Trollweiss."; // the start of it

  const BASE_ELIAS_TILE = { x: 3341, y: 3516 };
  const OASIS_ELIAS_TILE = { x: 3505, y: 3037 };
  const OASIS_LANDING = { x: 3505, y: 3036 }; // beside him, where "Elias then teleports the player and himself"
  const FORT_ARRAV_TILE = { x: 2856, y: 3871 };
  const BASE_INTERIOR_LANDING = { x: 3560, y: 4552 };
  const TUNNEL_CELLAR_LANDING = { x: 2811, y: 10266 };
  const FORT_LANDING = { x: 2850, y: 3871 };
  const TUNNEL_EXIT_LANDING = { x: 2807, y: 3859 }; // beside the tunnel's entrance on the mountain
  const CORRIDOR_LANDING = { x: 3607, y: 4579 }; // in front of the corridor's pipe
  const KITCHEN_LANDING = { x: 3609, y: 4599 };
  const GRAPPLE_EAST_X = 3627;
  const GRAPPLE_WEST_X = 3613;

  const LOWER_TOMB_ZONE = { minX: 3719, maxX: 3900, minY: 4674, maxY: 4732, levels: [0] };
  const MASTABA_ZONE = { minX: 3842, maxX: 3900, minY: 4547, maxY: 4603, levels: [0] };

  // Condition ids on the "The Curse of Arrav" page (gameplay prose branches).
  const CONDITION_LEVER_NO_KEY = "2cxLE0";
  const CONDITION_LEVER_WRONG_KEY = "xQ4fBc";
  const CONDITION_LEVER_RIGHT_KEY = "_xW2b5";
  const CONDITION_LEVER_USED = "Bc9dvD";
  const CONDITION_NO_LEVER_YET = "2yJM4V";
  const CONDITION_ONE_LEVER = "5aaE38";
  const CONDITION_TAPESTRY_NO_ROOM = "T2jv3H";
  const CONDITION_TAPESTRY_ROOM = "Tc9jJ8";
  const CONDITION_LOST_JAR = "pKHmJR";
  const CONDITION_HAS_JAR = "6bQt1o";
  const CONDITION_LOST_JAR_AGAIN = "8K0dI7";
  const CONDITION_HAS_JAR_AGAIN = "P9txhe";
  const CONDITION_NOT_ENTERED_TOMB = "lVsGF3";
  const CONDITION_ENTERED_TOMB = "QXZXpt";
  const CONDITION_LEARNED_RECIPE = "L54m1t";
  const CONDITION_JAR_EMPTY = "qRYEJO";
  const CONDITION_JAR_PARTIAL = "2_tSJQ";
  const CONDITION_ARRAV_DOOR_ATTEMPT = "xAKtDX";
  // The heart heist's three searches, "With a full inventory:" (Wiki transcript, re-fetched 2026-12-22).
  const CONDITION_LOST_JAR_FULL = "_28xV1"; // Elias at the base: the jar lost and no room for another
  const CONDITION_EAST_TABLE_FULL = "YED9Y0";
  const CONDITION_WEST_TABLE_FULL = "c5PL-8";
  const CONDITION_CHEST_FULL = "QBtMuS";

  const CONDITION_IDS = new Set([
    CONDITION_LEVER_NO_KEY,
    CONDITION_LEVER_WRONG_KEY,
    CONDITION_LEVER_RIGHT_KEY,
    CONDITION_LEVER_USED,
    CONDITION_NO_LEVER_YET,
    CONDITION_ONE_LEVER,
    CONDITION_TAPESTRY_NO_ROOM,
    CONDITION_TAPESTRY_ROOM,
    CONDITION_LOST_JAR,
    CONDITION_HAS_JAR,
    CONDITION_LOST_JAR_AGAIN,
    CONDITION_HAS_JAR_AGAIN,
    CONDITION_NOT_ENTERED_TOMB,
    CONDITION_ENTERED_TOMB,
    CONDITION_LEARNED_RECIPE,
    CONDITION_JAR_EMPTY,
    CONDITION_JAR_PARTIAL,
    CONDITION_ARRAV_DOOR_ATTEMPT,
    CONDITION_LOST_JAR_FULL,
    CONDITION_EAST_TABLE_FULL,
    CONDITION_WEST_TABLE_FULL,
    CONDITION_CHEST_FULL,
  ]);

  // Action / message step ids.
  const ACTION_JAR_FOUND = "rMlrad"; // "You search the shelves and find an oil-filled canopic jar."
  const ACTION_RECIPE_MURAL = "BPu3RX"; // the dwellberries/ring diagram
  /** Messages recorded as item boxes (2026-12-25: t8900, t8987, t9280, t9343, t9350, t9523): message id -> its item and sound. */
  const ITEM_BOXES = new Map([
    ["gZ2O0O", { item: MASTABA_KEY_ITEM_ID, sound: 2582 }], // the two skeletons' "You search the skeleton and find a key."
    ["8_s2SA", { item: MASTABA_KEY_2_ITEM_ID, sound: 2582 }],
    [ACTION_JAR_FOUND, { item: CANOPIC_JAR_OIL_ITEM_ID, sound: 2582 }],
    ["as-WlR", { item: CANOPIC_JAR_BERRIES_ITEM_ID, sound: 7793 }],
    ["GxW0yK", { item: CANOPIC_JAR_FULL_ITEM_ID, sound: 7794 }],
    ["uv7vDM", { item: CANOPIC_JAR_FULL_ITEM_ID }], // "You show the canopic jar to Elias."
  ]);
  const ACTION_PLANS_GIVEN = "oRUl9x"; // "You give the plans to Elias."
  const ACTION_ELIAS_DEPARTS = "Umb_at"; // "Elias departs."
  const ACTION_TAPESTRY_FOUND = "wLnYFS"; // "You find some plans and a key behind the tapestry."
  const ACTION_JAR_GIFT_BASE = "Gkvvt9"; // "Elias gives you a canopic jar."
  const ACTION_JAR_GIFT_AGAIN = "4QJiv7"; // "Elias gives you a canopic jar."
  const ACTION_NOTES_FOUND = "4cfDVS"; // notes on the east table
  const ACTION_STRIPS_FOUND = "O5mqcZ"; // "You search the table and find some strange pieces of paper with holes in."
  const ACTION_CODE_KEY_FOUND = "g3M02d"; // "You unlock the chest and find a code key inside."
  const ACTION_ELIAS_RESCUE = "On2cZY"; // "Elias then teleports the player and himself."
  const ACTION_QUEST_COMPLETE = "zKzGTb"; // "Congratulations! Quest complete!"
  const ACTION_ARRAV_TOLD = "arrav-told"; // ours, after his last line

  const ACTION_IDS = new Set([
    ACTION_JAR_FOUND,
    ACTION_RECIPE_MURAL,
    ACTION_PLANS_GIVEN,
    ACTION_ELIAS_DEPARTS,
    ACTION_TAPESTRY_FOUND,
    ACTION_JAR_GIFT_BASE,
    ACTION_JAR_GIFT_AGAIN,
    ACTION_NOTES_FOUND,
    ACTION_STRIPS_FOUND,
    ACTION_CODE_KEY_FOUND,
    ACTION_ELIAS_RESCUE,
    ACTION_QUEST_COMPLETE,
    ACTION_ARRAV_TOLD,
  ]);
  const PAGE_NPC_IDS = new Set([ELIAS_NPC_ID, ARRAV_NPC_ID, GOLEM_GUARD_NPC_ID, ZEMOUREGAL_NPC_ID]);

  const CUTSCENE_VARIANT = "heart-heist-taking-the-heart";
  const CUTSCENE_END_VARIANT = "heart-heist-escaping-and-finishing-up";

  let quest;
  let worldInstalled = false;
  const baseEliasByPlayer = new Map();

  // ==========================================================================
  // Small helpers
  // ==========================================================================

  function held(player, itemId, amount = 1) {
    return player.getInventory().getAmount(itemId) >= amount;
  }

  function bits(player) {
    return Number(player.getAttribute(BITS_ATTRIBUTE)) || 0;
  }

  function hasBit(player, bit) {
    return (bits(player) & bit) !== 0;
  }

  function setBit(player, bit) {
    player.setAttribute(BITS_ATTRIBUTE, bits(player) | bit);
  }

  function questActive(player) {
    return quest.getStage(player) >= STAGE_STARTED && !quest.isComplete(player);
  }

  /** Started or finished: what the quest opens stays open (Wiki's reward "Access to Zemouregal's Fort"). */
  function questBegun(player) {
    return quest.getStage(player) >= STAGE_STARTED;
  }

  /** Never rewinds a quest; milestones can be reached out of order. */
  function ensureStage(player, value) {
    if (quest.getStage(player) < value && !quest.isComplete(player)) {
      quest.setStage(player, value);
    }
  }

  function objectTile(event) {
    const location = event.location ?? event.object?.getLocation?.();
    return location ? { x: location.x ?? location.getX?.(), y: location.y ?? location.getY?.(), z: location.z ?? location.getZ?.() } : null;
  }

  /** Mirror the player to the first free tile on the far side of an object. */
  function stepAcross(player, location) {
    const current = player.getLocation();
    const dx = current.getX() - location.x;
    const dy = current.getY() - location.y;
    if (Math.abs(dx) >= Math.abs(dy)) {
      const step = dx >= 0 ? -1 : 1;
      for (let n = 1; n <= 3; n++) {
        const tile = new Location(location.x + step * n, current.getY(), current.getZ());
        if (!RegionManager.blocked(tile, null)) {
          player.moveTo(tile);
          return true;
        }
      }
      return false;
    }
    const step = dy >= 0 ? -1 : 1;
    for (let n = 1; n <= 3; n++) {
      const tile = new Location(current.getX(), location.y + step * n, current.getZ());
      if (!RegionManager.blocked(tile, null)) {
        player.moveTo(tile);
        return true;
      }
    }
    return false;
  }

  /** Mirror the player one tile past a blocking object (ClockTower's step-through). */
  function stepThrough(player, location) {
    const current = player.getLocation();
    const dx = current.getX() - location.x;
    const dy = current.getY() - location.y;
    const destination =
      Math.abs(dx) >= Math.abs(dy)
        ? new Location(location.x - (dx >= 0 ? 1 : -1), location.y, current.getZ())
        : new Location(location.x, location.y - (dy >= 0 ? 1 : -1), current.getZ());
    player.moveTo(destination);
  }

  function startPageTranscript(player, variant, npcId = GOLEM_GUARD_NPC_ID) {
    return startTranscript(api, player, npcId, PAGE, variant);
  }

  // ==========================================================================
  // World install: levers, tunnel entrance, base trapdoor, quest NPCs
  // ==========================================================================

  function replacePlacedObject(baseId, x, y, newId, type, face) {
    const location = new Location(x, y, 0);
    const base = MapObjects.get(baseId, location.clone(), null);
    if (base) {
      ObjectManager.deregister(base, true);
    }
    ObjectManager.register(new GameObject(newId, location, type, face, null), true);
  }

  function spawnIfMissing(id, tile, wanderRadius = 0) {
    const world = api.getWorld?.();
    const npcs = world?.getNpcs ? [...world.getNpcs()] : [];
    const present = npcs.some((npc) => {
      if (npc?.getId?.() !== id) return false;
      const location = npc.getLocation();
      return Math.abs(location.getX() - tile.x) < 12 && Math.abs(location.getY() - tile.y) < 12;
    });
    if (present) return;
    api.spawnNpc({ id, x: tile.x, y: tile.y, z: 0, wanderRadius });
  }

  function installWorld() {
    if (worldInstalled) return;
    worldInstalled = true;
    // The placed entrances carry no actions in this cache;
    // put the working locs on their tiles (LocTeleports handles the rest).
    replacePlacedObject(TUNNEL_ENTRANCE_CLOSED_OBJECT_ID, 2808, 3860, TUNNEL_CAVE_OBJECT_ID, 10, 1);
    replacePlacedObject(BASE_TRAPDOOR_CLOSED_OBJECT_ID, 3343, 3515, BASE_TRAPDOOR_OPEN_REPLACEMENT_ID, 10, 1);
    spawnIfMissing(OASIS_ELIAS_NPC_ID, OASIS_ELIAS_TILE);
    spawnIfMissing(ARRAV_NPC_ID, FORT_ARRAV_TILE);
    FloorPuzzle.installScarabs();
  }

  /** The base Elias exists only for players on the heist (QuestHelper's stage 42+), until he brings them back. */
  function syncBaseElias(player) {
    const stage = quest.getStage(player);
    const wanted = stage >= STAGE_ELIAS_DEPARTS && stage < STAGE_RESCUED;
    const existing = baseEliasByPlayer.get(player);
    if (wanted && !existing) {
      const npc = api.spawnNpc({
        id: ELIAS_NPC_ID,
        x: BASE_ELIAS_TILE.x,
        y: BASE_ELIAS_TILE.y,
        z: 0,
        wanderRadius: 0,
        owner: player,
        ownerOnly: true,
      });
      if (npc) baseEliasByPlayer.set(player, npc);
      return;
    }
    if (!wanted && existing) {
      api.removeNpc(existing);
      baseEliasByPlayer.delete(player);
    }
  }

  function sendLeverVarbits(player) {
    const sender = player.getPacketSender();
    // Rev 241-243 recordings: 143 of the 158 accounts that log in finished (coa = 60) get 11481 = 2, 11482 = 2 and
    // 11483 = 1 at tick 0, pulled here or not; the other 15 (rev 242, no coa_message_read either) look like
    // stage-set accounts and get none of them.
    const finished = quest.isComplete(player);
    sender.sendVarbit(VARBIT_LEVER_NORTH, finished ? LEVER.pulled : leverState(player, "north"));
    sender.sendVarbit(VARBIT_LEVER_SOUTH, finished ? LEVER.pulled : leverState(player, "south"));
    sender.sendVarbit(VARBIT_FLOOR_PUZZLE_DISABLED, hasBit(player, BIT_FLOOR_PUZZLE_DISABLED) || finished ? 1 : 0);
  }

  // ==========================================================================
  // Journal
  // ==========================================================================

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>I spoke to Elias White in the Uzer Oasis and agreed to help",
        "<str>free Arrav from Zemouregal by recovering his Heart.</str>",
        "<str>I prepared a Canopic Jar in the Uzer Mastaba and tracked",
        "<str>Arrav's Heart to Zemouregal's Base, where Elias and I",
        "<str>stole it back from under Zemouregal's nose.</str>",
        "<str>Elias took the Heart to research how to free Arrav, and",
        "<str>promised to contact me once he had made progress.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage >= STAGE_RESCUED) {
      // The Wiki's journal has no text for this step; the first part is its text for the finished quest.
      return [
        "<str>I spoke to Elias White in the Uzer Oasis and agreed to help</str>",
        "<str>free Arrav from Zemouregal by recovering his Heart.</str>",
        "<str>I prepared a Canopic Jar and followed the plans to</str>",
        "<str>Zemouregal's Base in Silvarea.</str>",
        "",
        "<col=800000>Elias</col> arrived and distracted <col=800000>Zemouregal</col>, giving me time",
        "to grab the <col=800000>Heart</col>. I should speak to <col=800000>Elias</col> in the",
        "<col=800000>Uzer Oasis</col>.",
      ];
    }
    if (stage >= STAGE_MET_AT_BASE) {
      return [
        "<str>I spoke to Elias White in the Uzer Oasis and agreed to help</str>",
        "<str>free Arrav from Zemouregal by recovering his Heart.</str>",
        "<str>I prepared a Canopic Jar and followed the plans to</str>",
        "<str>Zemouregal's Base in Silvarea.</str>",
        "",
        "I infiltrated <col=800000>Zemouregal's Base</col> with <col=800000>Elias'</col> help.",
        "I should recover <col=800000>Arrav's Heart</col> from the vault.",
      ];
    }
    if (stage >= STAGE_PLANS_GIVEN) {
      return [
        "<str>I recovered a Canopic Jar in the Uzer Mastaba and</str>",
        "<str>followed the plans from Zemouregal's Fort.</str>",
        "",
        "<col=800000>Elias</col> and I inspected the <col=800000>Plans</col> and formed a plan",
        "to steal <col=800000>Arrav's Heart</col>. I need insulated protection, a",
        "<col=800000>Crossbow</col>, a <col=800000>Grappling Hook</col>, the <col=800000>Canopic Jar</col> and the",
        "<col=800000>Base key</col>, then meet <col=800000>Elias</col> outside the base.",
      ];
    }
    if (stage >= STAGE_TAPESTRY_SEARCHED) {
      return [
        "<str>I entered the tunnels from the peak of Trollweiss Mountain</str>",
        "<str>and found a way through them into Zemouregal's Fort.</str>",
        "",
        "Inside the <col=800000>Fort</col> I met <col=800000>Arrav</col>. Before he was called",
        "away, he directed me to the <col=800000>Plans</col> hidden behind the",
        "<col=800000>Tapestry</col>. I should take them to <col=800000>Elias</col>.",
      ];
    }
    if (stage >= STAGE_AT_FORT) {
      return [
        "<str>I prepared a Canopic Jar from the Mastaba.</str>",
        "",
        "According to <col=800000>Elias'</col> contact, <col=800000>Zemouregal</col> was seen at a",
        "<col=800000>Fort</col> near <col=800000>Trollweiss Mountain</col>. I entered its tunnels",
        "and should explore the <col=800000>Fort</col>.",
      ];
    }
    if (stage >= STAGE_JAR_SHOWN) {
      return [
        "<str>Following Elias' suggestion, I entered the Mastaba in the</str>",
        "<str>Uzer Oasis and found how to preserve Arrav's Heart.</str>",
        "",
        "I showed the filled <col=800000>Canopic Jar</col> to <col=800000>Elias</col>. One of his",
        "contacts saw <col=800000>Zemouregal</col> entering a <col=800000>Fort</col> near",
        "<col=800000>Trollweiss Mountain</col>; I can reach it through tunnels on the peak.",
      ];
    }
    if (stage >= STAGE_JAR_FILLED) {
      return [
        "<str>I entered the Mastaba in the Uzer Oasis and found how to</str>",
        "<str>preserve Arrav's Heart.</str>",
        "",
        "I filled the <col=800000>Canopic Jar</col> with three <col=800000>Dwellberries</col> and a",
        "<col=800000>Ring of Life</col>. I should return to <col=800000>Elias</col> in the Uzer Oasis.",
      ];
    }
    if (stage >= STAGE_ENTERED_TOMB) {
      return [
        "<str>I spoke to Elias White in the Uzer Oasis. He asked for my</str>",
        "<str>help in freeing Arrav from Zemouregal by recovering his Heart.</str>",
        "",
        "Elias reckons the <col=800000>Mastaba</col> in the Uzer Oasis holds the",
        "knowledge to preserve the Heart. I should search it and find",
        "a way to keep the Heart beating.",
      ];
    }
    if (stage >= STAGE_STARTED) {
      return [
        "I spoke to <col=800000>Elias White</col> in the <col=800000>Uzer Oasis</col>. He asked",
        "for my help in freeing <col=800000>Arrav</col> from <col=800000>Zemouregal</col>.",
        "I should speak to him again and see how I can help.",
      ];
    }
    return [
      "I can start this quest by talking to <col=800000>Elias White</col> in the",
      "<col=800000>Uzer Oasis</col>.",
    ];
  }

  function grantReward(player) {
    const skills = player.getSkillManager();
    skills.addExperiences(Skill.MINING, 40000);
    skills.addExperiences(Skill.THIEVING, 40000);
    skills.addExperiences(Skill.AGILITY, 40000);
  }

  // ==========================================================================
  // Dialogue: variant, conditions, choices
  // ==========================================================================

  /** Which Elias conversation this stage plays (npc 12610 is indexed to the page). */
  function selectVariant(event) {
    const { npcId, player } = event;
    if (npcId !== ELIAS_NPC_ID || !player) return null;
    const stage = quest.getStage(player);
    if (stage >= STAGE_COMPLETE) return null; // he has gone to ground
    if (stage === STAGE_NOT_STARTED) return "starting-the-quest";
    if (stage < STAGE_JAR_SHOWN) {
      if (stage >= STAGE_JAR_FILLED && held(player, CANOPIC_JAR_FULL_ITEM_ID)) {
        return "fort-invasion-talking-to-elias";
      }
      endBriefing(player); // whoever walked out on it isn't told again
      return "tomb-raiding-talking-to-elias-again";
    }
    if (stage < STAGE_TAPESTRY_SEARCHED) return "fort-invasion-talking-to-elias-again";
    if (stage < STAGE_ELIAS_DEPARTS) return "heart-heist-talking-to-elias";
    // From "Elias departs." on he is only outside the base.
    return stage >= STAGE_MET_AT_BASE
      ? "heart-heist-talking-to-elias-again"
      : "heart-heist-meeting-elias-at-the-base";
  }

  function leverPulled(player, which) {
    return hasBit(player, which === "north" ? BIT_LEVER_NORTH_PULLED : BIT_LEVER_SOUTH_PULLED);
  }

  /** As its varbit: 0, 1 with the key turned, 2 pulled. */
  function leverState(player, which) {
    if (leverPulled(player, which)) return LEVER.pulled;
    return hasBit(player, which === "north" ? BIT_LEVER_NORTH_KEYED : BIT_LEVER_SOUTH_KEYED) ? LEVER.keyed : 0;
  }

  function setLever(player, which, state) {
    const north = which === "north", pulled = state === LEVER.pulled;
    setBit(player, north ? (pulled ? BIT_LEVER_NORTH_PULLED : BIT_LEVER_NORTH_KEYED) : (pulled ? BIT_LEVER_SOUTH_PULLED : BIT_LEVER_SOUTH_KEYED));
    player.getPacketSender().sendVarbit(north ? VARBIT_LEVER_NORTH : VARBIT_LEVER_SOUTH, state);
    if (pulled) ensureStage(player, pulledLevers(player) >= 2 ? STAGE_DOORS_OPEN : STAGE_ONE_LEVER);
  }

  const leverKey = (which) => which === "north" ? MASTABA_KEY_ITEM_ID : MASTABA_KEY_2_ITEM_ID;

  function pulledLevers(player) {
    let count = 0;
    if (hasBit(player, BIT_LEVER_NORTH_PULLED)) count++;
    if (hasBit(player, BIT_LEVER_SOUTH_PULLED)) count++;
    return count;
  }

  function answerCondition(event) {
    const { player, stepId } = event;
    if (!player || !CONDITION_IDS.has(stepId)) return null;
    const stage = quest.getStage(player);
    switch (stepId) {
      // Elias, tomb raiding
      case CONDITION_NOT_ENTERED_TOMB:
        return stage < STAGE_ENTERED_TOMB;
      case CONDITION_ENTERED_TOMB:
        // The learned-recipe branch (L54m1t) comes after this one and wins when it is true.
        return stage >= STAGE_ENTERED_TOMB && !hasBit(player, BIT_RECIPE_LEARNED);
      case CONDITION_LEARNED_RECIPE:
        return hasBit(player, BIT_RECIPE_LEARNED);
      case CONDITION_JAR_EMPTY:
        return !held(player, CANOPIC_JAR_BERRIES_ITEM_ID) && !held(player, CANOPIC_JAR_FULL_ITEM_ID);
      case CONDITION_JAR_PARTIAL:
        return held(player, CANOPIC_JAR_BERRIES_ITEM_ID) || held(player, CANOPIC_JAR_FULL_ITEM_ID);
      // The mastaba levers
      // Only without the right key: Mastaba.CurseOfArrav.js plays the rest of the page's steps itself.
      case CONDITION_LEVER_NO_KEY:
        if (!Mastaba.leverAt(player)) return null;
        return !held(player, MASTABA_KEY_ITEM_ID) && !held(player, MASTABA_KEY_2_ITEM_ID);
      case CONDITION_LEVER_WRONG_KEY:
        if (!Mastaba.leverAt(player)) return null;
        return held(player, MASTABA_KEY_ITEM_ID) || held(player, MASTABA_KEY_2_ITEM_ID);
      case CONDITION_LEVER_RIGHT_KEY:
      case CONDITION_LEVER_USED:
        return Mastaba.leverAt(player) ? false : null;
      case CONDITION_NO_LEVER_YET:
        return pulledLevers(player) === 0;
      case CONDITION_ONE_LEVER:
        return pulledLevers(player) === 1;
      // Tapestry
      case CONDITION_TAPESTRY_NO_ROOM:
        return player.getInventory().getFreeSlots() < 2;
      case CONDITION_TAPESTRY_ROOM:
        return player.getInventory().getFreeSlots() >= 2;
      // Elias at the base
      case CONDITION_LOST_JAR:
      case CONDITION_LOST_JAR_AGAIN:
        return !held(player, CANOPIC_JAR_FULL_ITEM_ID);
      case CONDITION_HAS_JAR:
      case CONDITION_HAS_JAR_AGAIN:
        return held(player, CANOPIC_JAR_FULL_ITEM_ID);
      // Arrav's "east door before talking" prelude
      case CONDITION_ARRAV_DOOR_ATTEMPT:
        return false;
      // The heart heist searches: a full pack plays the transcript's "not enough room" line and takes nothing.
      case CONDITION_LOST_JAR_FULL:
        return !held(player, CANOPIC_JAR_FULL_ITEM_ID) && player.getInventory().getFreeSlots() === 0;
      case CONDITION_EAST_TABLE_FULL:
      case CONDITION_WEST_TABLE_FULL:
      case CONDITION_CHEST_FULL:
        return player.getInventory().getFreeSlots() === 0;
      default:
        return null;
    }
  }

  /** Wiki: 64 Mining, 62 Thieving, 62 Ranged, 61 Agility, 58 Strength, 37 Slayer, Defender of Varrock and Troll Romance. */
  const REQUIRED_SKILLS = [
    { skill: Skill.MINING, level: 64, label: "Mining" },
    { skill: Skill.THIEVING, level: 62, label: "Thieving" },
    { skill: Skill.RANGED, level: 62, label: "Ranged" },
    { skill: Skill.AGILITY, level: 61, label: "Agility" },
    { skill: Skill.STRENGTH, level: 58, label: "Strength" },
    { skill: Skill.SLAYER, level: 37, label: "Slayer" },
  ];
  const REQUIRED_QUESTS = [
    { key: "defender_of_varrock", name: "Defender of Varrock" },
    { key: "troll_romance", name: "Troll Romance" },
  ];

  function questIsComplete(player, key) {
    const request = { player, key, complete: undefined };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function missingQuestRequirements(player) {
    return REQUIRED_QUESTS.filter(({ key }) => !questIsComplete(player, key));
  }

  function notifyQuestRequirements(player) {
    for (const requirement of missingQuestRequirements(player)) {
      player.sendMessage(`You must complete ${requirement.name} to start this quest.`);
    }
  }

  function missingSkillRequirements(player) {
    const skills = player.getSkillManager();
    return REQUIRED_SKILLS.filter((requirement) => skills.getMaxLevel(requirement.skill) < requirement.level);
  }

  function notifySkillRequirements(player) {
    for (const requirement of missingSkillRequirements(player)) {
      player.sendMessage(
        `You need a ${requirement.label} level of at least ${requirement.level} to start this quest.`
      );
    }
  }

  function handleDialogueHook(event) {
    if (event.hook !== START_HOOK || event.npcId !== ELIAS_NPC_ID) return;
    if (event.player && quest.getStage(event.player) < STAGE_STARTED) {
      if (missingSkillRequirements(event.player).length > 0) {
        event.end = true;
        notifySkillRequirements(event.player);
        return;
      }
      if (missingQuestRequirements(event.player).length > 0) {
        event.end = true;
        notifyQuestRequirements(event.player);
        return;
      }
    }
    if (quest.getStage(event.player) === STAGE_NOT_STARTED) event.player.setAttribute(BRIEFING_ATTRIBUTE, true);
    ensureStage(event.player, STAGE_STARTED);
  }

  function endBriefing(player) {
    if (!player.getAttribute(BRIEFING_ATTRIBUTE)) return;
    player.setAttribute(BRIEFING_ATTRIBUTE, null);
    sendProgress(player);
  }

  /** Recorded 2026-12-25: 11479 goes to 4 (t8803) and to 20 (t9573) as Elias says these lines, not before. */
  function handleDialogueLine(event) {
    const { player, npcId, text } = event;
    if (!player || npcId !== ELIAS_NPC_ID || typeof text !== "string") return;
    if (text === BRIEFING_LAST_LINE) {
      event.before = () => endBriefing(player);
    } else if (text.startsWith(TUNNELS_LINE)) {
      event.before = () => { if (quest.getStage(player) === STAGE_JAR_FILLED) ensureStage(player, STAGE_JAR_SHOWN); };
    }
  }

  function handleDialogueChoice(event) {
    if (event.npcId !== ELIAS_NPC_ID) return;
    if (event.option !== "Ready when you are.") return;
    ensureStage(event.player, STAGE_MET_AT_BASE);
  }

  function handleDialogueAction(event) {
    const { player, stepId, npcId } = event;
    if (player) Mastaba.leverStep(player, stepId);
    const found = player ? ITEM_BOXES.get(stepId) : null;
    if (found) {
      event.box = { items: [found.item] };
      if (found.sound) player.getPacketSender().sendSound(found.sound, 1, 0);
    } else if (event.kind === "message" && event.playing?.page === PAGE && event.playing.variant.startsWith("tomb-raiding-")) {
      // Every one of the mastaba's messages recorded (2026-12-25 and rsprox 3168) is a box, not a chat line.
      event.box = { statement: true };
    }
    if (!player || !ACTION_IDS.has(stepId)) return;
    if (npcId !== undefined && !PAGE_NPC_IDS.has(npcId)) return;
    switch (stepId) {
      case ACTION_JAR_FOUND:
        if (holdsAnyJar(player)) return;
        player.getInventory().adds(CANOPIC_JAR_OIL_ITEM_ID, 1);
        ensureStage(player, STAGE_JAR_TAKEN);
        return;
      case ACTION_RECIPE_MURAL:
        setBit(player, BIT_RECIPE_LEARNED);
        sendProgress(player);
        return;
      case ACTION_PLANS_GIVEN:
        if (held(player, BASE_PLANS_ITEM_ID)) player.getInventory().deleteNumber(BASE_PLANS_ITEM_ID, 1);
        ensureStage(player, STAGE_PLANS_GIVEN);
        return;
      case ACTION_ELIAS_DEPARTS:
        ensureStage(player, STAGE_ELIAS_DEPARTS);
        return;
      case ACTION_ARRAV_TOLD:
        ensureStage(player, STAGE_ARRAV_MET);
        return;
      case ACTION_TAPESTRY_FOUND:
        if (!baseKeySpent(player) && !held(player, BASE_KEY_ITEM_ID)) {
          player.getInventory().adds(BASE_KEY_ITEM_ID, 1);
        }
        if (!held(player, BASE_PLANS_ITEM_ID)) player.getInventory().adds(BASE_PLANS_ITEM_ID, 1);
        ensureStage(player, STAGE_TAPESTRY_SEARCHED);
        return;
      case ACTION_JAR_GIFT_BASE:
      case ACTION_JAR_GIFT_AGAIN:
        if (!held(player, CANOPIC_JAR_FULL_ITEM_ID)) {
          player.getInventory().adds(CANOPIC_JAR_FULL_ITEM_ID, 1);
        }
        return;
      case ACTION_NOTES_FOUND:
        setBit(player, BIT_TABLE_NOTES);
        return;
      case ACTION_STRIPS_FOUND:
        if (!held(player, DECODER_STRIPS_ITEM_ID)) player.getInventory().adds(DECODER_STRIPS_ITEM_ID, 1);
        return;
      case ACTION_CODE_KEY_FOUND:
        if (held(player, CODE_KEY_ITEM_ID)) return;
        player.getInventory().adds(CODE_KEY_ITEM_ID, 1);
        ensureStage(player, STAGE_INNER_DOOR_OPEN);
        return;
      case ACTION_ELIAS_RESCUE:
        // Wiki (rev 15429622): "Elias will teleport you and himself back to the Uzer Oasis."
        if (quest.getStage(player) >= STAGE_HEART_TAKEN && !quest.isComplete(player)) {
          player.moveTo(new Location(OASIS_LANDING.x, OASIS_LANDING.y, 0));
          ensureStage(player, STAGE_RESCUED); // whoever leaves now can still talk to him: talkToElias
        }
        return;
      case ACTION_QUEST_COMPLETE:
        event.handled = true;
        event.end = true;
        if (!quest.isComplete(player) && quest.getStage(player) >= STAGE_HEART_TAKEN) {
          quest.complete(player);
        }
        return;
      default:
        return;
    }
  }

  // ==========================================================================
  // Arrav at the fort (14129 is not in the dialogue index; play the page ourselves)
  // ==========================================================================

  function talkToArrav(event) {
    if (event.npcId !== ARRAV_NPC_ID) return false;
    event.handled = true;
    const { player } = event;
    if (!questActive(player)) return true;
    // The quest goes on once he has told it all: whoever leaves early can ask him again.
    startTranscript(api, player, ARRAV_NPC_ID, PAGE, "fort-invasion-talking-to-arrav-in-the-fort",
      (steps) => [...steps, { type: "action", id: ACTION_ARRAV_TOLD }]);
    return true;
  }

  /**
   * Elias at the oasis after the rescue, for a player who left before the end of what he had to say.
   * Quest Helper, TheCurseOfArrav.java: stage 58, "Talk to Elias to finish the quest." at 3505,3037. No
   * recording shows how he starts again; he goes on from the first line after the teleport.
   */
  function talkToElias(event) {
    const { npcId, player } = event;
    if (npcId !== ELIAS_NPC_ID && npcId !== OASIS_ELIAS_NPC_ID) return false;
    if (!player || quest.getStage(player) !== STAGE_RESCUED) return false;
    return startTranscript(api, player, ELIAS_NPC_ID, PAGE, CUTSCENE_END_VARIANT,
      (ending) => ending.slice(ending.findIndex((step) => step.id === ACTION_ELIAS_RESCUE) + 1), event.npc);
  }

  // ==========================================================================
  // Object interactions
  // ==========================================================================

  function handleLever(event) {
    const { player } = event;
    event.handled = true;
    if (!questActive(player)) return;
    if (quest.getStage(player) < STAGE_ENTERED_TOMB) return;
    Mastaba.pullLever(player, event.objectId);
  }

  function handleSkeleton(event) {
    const { player, objectId } = event;
    const variant = SKELETON_OBJECT_IDS.get(objectId);
    if (!variant) return;
    event.handled = true;
    // Wiki, Uzer Mastaba (rev 15356216): the skeletons "can be searched during and after the quest".
    if (!questBegun(player)) return;
    const key = objectId === ObjectIdentifiers.SKELETON_136
      ? { itemId: MASTABA_KEY_ITEM_ID, lever: "north" }
      : objectId === ObjectIdentifiers.SKELETON_139 ? { itemId: MASTABA_KEY_2_ITEM_ID, lever: "south" } : null;
    if (key) {
      // Rsprox 3168 t6402-t6448: live goes by what is held, so a dropped one is found again.
      // A key that has turned its lever is spent.
      if (held(player, key.itemId) || leverState(player, key.lever) > 0 || quest.isComplete(player)) {
        player.sendMessage("You search the skeleton, but find nothing of interest.");
        return;
      }
      if (!hasRoom(player)) return;
      player.getInventory().adds(key.itemId, 1);
    }
    startPageTranscript(player, variant);
  }

  function holdsAnyJar(player) {
    return [CANOPIC_JAR_OIL_ITEM_ID, CANOPIC_JAR_BERRIES_ITEM_ID, CANOPIC_JAR_FULL_ITEM_ID]
      .some((itemId) => held(player, itemId));
  }

  /** No capture of a full bag: the wording is ours, after The Final Dawn's Wiki lines. */
  function hasRoom(player) {
    if (player.getInventory().getFreeSlots() > 0) return true;
    player.sendMessage("You find something, but you don't have enough room to take it.");
    return false;
  }

  function handleImposingDoors(event) {
    const { player } = event;
    event.handled = true;
    if (!questBegun(player)) return;
    if (pulledLevers(player) >= 2 || quest.isComplete(player)) {
      Mastaba.passDoors(player, event.object);
      return;
    }
    startPageTranscript(player, "tomb-raiding-opening-the-imposing-stone-doors-without-pulling-the-levers");
  }

  function handleShelves(event) {
    const { player } = event;
    event.handled = true;
    if (!questActive(player)) return;
    if (quest.getStage(player) < STAGE_LOWER_TOMB) return;
    // Rsprox 3168 t9133-t9136: live goes by what is held.
    if (holdsAnyJar(player)) {
      player.sendMessage("You search the shelves, but find nothing of interest.");
      return;
    }
    if (!hasRoom(player)) return;
    startPageTranscript(player, "tomb-raiding-searching-the-shelves");
  }

  function handleMural(event) {
    const { player, objectId } = event;
    const variant = MURAL_OBJECT_IDS.get(objectId);
    if (!variant) return;
    event.handled = true;
    if (!questActive(player)) return;
    if (variant === RECIPE_MURAL_VARIANT) {
      setBit(player, BIT_RECIPE_LEARNED);
      sendProgress(player);
    }
    startPageTranscript(player, variant);
  }

  function handleTapestry(event) {
    const { player } = event;
    event.handled = true;
    if (!questActive(player)) return;
    const stage = quest.getStage(player);
    if (stage < STAGE_ARRAV_MET) return;
    // What was lost is found again until it has been used. The items' destroy texts (Wiki, Base key rev
    // 15192844 and Base plans rev 14798557): "You might be able to find another in Zemouregal's Fort.",
    // "You might be able to find some more in Zemouregal's Fort."
    const keyLost = !baseKeySpent(player) && !held(player, BASE_KEY_ITEM_ID);
    const plansLost = stage < STAGE_PLANS_GIVEN && !held(player, BASE_PLANS_ITEM_ID);
    if (stage >= STAGE_TAPESTRY_SEARCHED && !keyLost && !plansLost) return;
    startPageTranscript(player, "fort-invasion-searching-the-tapestry");
  }

  function handleFortDoor(event) {
    const { player } = event;
    event.handled = true;
    const tile = objectTile(event);
    if (tile) stepAcross(player, tile);
  }

  /** Doors.plugin.js opens 50514 by name before our object hook runs; mirror us through. */
  function handleDoorToggle(request) {
    if (request.handled || !request.player) return;
    // The base's west door is a "Door" too, so its answer has to come here, before Doors opens it.
    // The Wiki's transcript for the base's south and west doors is only "The door is securely
    // locked."; nothing says the base key opens it, so it neither takes the key nor lets anyone by.
    if (request.objectId === BASE_WEST_DOOR_OBJECT_ID) {
      request.handled = true;
      startPageTranscript(request.player, "fort-invasion-attempting-to-open-the-south-or-west-doors-in-the-base");
      return;
    }
    if (request.objectId !== FORT_DOOR_OBJECT_ID) return;
    if (!questActive(request.player)) return;
    const tile = request.location;
    if (tile) stepThrough(request.player, tile);
  }

  /** The base's inner door has been opened, or the key was used up by the kitchen gate in an older save. */
  function baseKeySpent(player) {
    return hasBit(player, BIT_BASE_KEY_USED) || quest.getStage(player) >= STAGE_INNER_DOOR_OPEN;
  }

  /**
   * The door into the base's inner section (50152 at 3576,4604); DefenderOfVarrock.Quest owns its
   * door:toggle and asks here. Wiki, Base key (rev 15192844): "used to enter the inner section of
   * Zemouregal's Base". Quest Helper: "44 -> 46 when opening door, consuming the base key". It stays
   * open to the player afterwards: rsprox 3227 passes it both ways with the quest done and no key.
   */
  function handleInnerDoor(request) {
    const { player } = request;
    if (!baseKeySpent(player)) {
      if (quest.getStage(player) < STAGE_MET_AT_BASE || !held(player, BASE_KEY_ITEM_ID)) return;
      player.getInventory().deleteNumber(BASE_KEY_ITEM_ID, 1);
      setBit(player, BIT_BASE_KEY_USED);
    }
    if (quest.getStage(player) >= STAGE_MET_AT_BASE) ensureStage(player, STAGE_INNER_DOOR_OPEN);
    request.opens = true;
  }

  /** The two ends of the sewer: the kitchen's pipe, and the corridor's back to the kitchen. */
  function handleSewerPipe(event) {
    const { player, objectId } = event;
    event.handled = true;
    // rsprox 3227 ticks 720-785: a finished account still goes through the kitchen's pipe, and
    // comes out of the sewer on 3609,4599.
    if (!questBegun(player)) return;
    const landing = objectId === KITCHEN_PIPE_OBJECT_ID ? CORRIDOR_LANDING : KITCHEN_LANDING;
    player.moveTo(new Location(landing.x, landing.y, 0));
  }

  function handleStorageTable(event) {
    const { player, objectId } = event;
    if (!STORAGE_TABLE_IDS.has(objectId)) return;
    event.handled = true;
    if (!questActive(player)) return;
    if (objectId === ObjectIdentifiers.TABLE_406) {
      // The strips come with the transcript's own line (ACTION_STRIPS_FOUND), after its full-pack check.
      startPageTranscript(player, "heart-heist-searching-the-west-table");
      return;
    }
    if (hasBit(player, BIT_TABLE_NOTES)) return;
    startPageTranscript(player, "heart-heist-searching-the-east-table");
  }

  function handleStorageChest(event) {
    const { player } = event;
    event.handled = true;
    if (!questActive(player)) return;
    if (quest.getStage(player) < STAGE_MET_AT_BASE) return;
    if (held(player, CODE_KEY_ITEM_ID)) return;
    // A full pack is the transcript's own "not enough room" branch (CONDITION_CHEST_FULL).
    startPageTranscript(player, "heart-heist-searching-the-chest");
  }

  /**
   * Wiki transcript: "It reads [code]." In the message box, where Quest Helper (MetalDoorSolver.java) reads it.
   * Our doors open without the code, but the guide goes on to them only once it has it.
   */
  function readCodeKey({ player }) {
    let code = player.getAttribute(CODE_ATTRIBUTE);
    if (!code) {
      code = Array.from({ length: CODE_LENGTH }, () => CODE_LETTERS[Math.floor(Math.random() * CODE_LETTERS.length)]).join("");
      player.setAttribute(CODE_ATTRIBUTE, code);
    }
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, `It reads ${code}.`)));
  }

  /**
   * The vault's doors put the player on their other side and stay shut: the next one needs them there to click.
   * Like the grapple pipes, open to a finished player: a save from before the rescue can still be in the vault.
   */
  function handleMetalDoors(event) {
    const { player } = event;
    event.handled = true;
    if (!questBegun(player)) return;
    const tile = objectTile(event);
    if (tile) {
      // The leaves are the east walls of their tiles, so a player on the door's own tile is still outside.
      const x = player.getLocation().getX() <= tile.x ? tile.x + 1 : tile.x;
      player.moveTo(new Location(x, tile.y, player.getLocation().getZ()));
    }
    ensureStage(player, STAGE_METAL_DOORS_OPEN);
  }

  function handleGrapplePipe(event) {
    const { player, objectId } = event;
    event.handled = true;
    if (!questBegun(player)) return;
    const location = player.getLocation();
    const x = objectId === ObjectIdentifiers.PIPE_31 ? GRAPPLE_EAST_X : GRAPPLE_WEST_X;
    player.moveTo(new Location(x, location.getY(), location.getZ()));
    ensureStage(player, STAGE_GRAPPLED);
  }

  function handlePedestal(event) {
    const { player } = event;
    event.handled = true;
    if (!questActive(player)) return;
    if (quest.getStage(player) < STAGE_MET_AT_BASE) return;
    ensureStage(player, STAGE_HEART_TAKEN);
    playHeartCutscene(player);
  }

  function handleTunnelCave(event) {
    const { player } = event;
    event.handled = true;
    if (quest.getStage(player) < STAGE_JAR_SHOWN) return;
    ensureStage(player, STAGE_IN_TUNNELS);
    player.moveTo(new Location(TUNNEL_CELLAR_LANDING.x, TUNNEL_CELLAR_LANDING.y, 0));
  }

  /** Nobody but a visitor of the fort gets in here, and its front doors stay shut: this is the way out on foot. */
  function handleTunnelExit(event) {
    event.handled = true;
    event.player.moveTo(new Location(TUNNEL_EXIT_LANDING.x, TUNNEL_EXIT_LANDING.y, 0));
  }

  /** Defender of Varrock has its own key/dialogue/entry on this shared trapdoor. */
  function defenderActive(player) {
    const started = { player, key: "defender_of_varrock", started: false };
    api.emitCustomEvent("quest:is-started", started);
    if (started.started !== true) return false;
    const complete = { player, key: "defender_of_varrock", complete: false };
    api.emitCustomEvent("quest:is-complete", complete);
    return complete.complete !== true;
  }

  function handleBaseTrapdoorOpen(event) {
    const { player } = event;
    if (defenderActive(player)) return; // let Defender play V_TRAPDOOR and consume its key
    event.handled = true;
    const tile = objectTile(event);
    if (tile) replacePlacedObject(BASE_TRAPDOOR_OPEN_REPLACEMENT_ID, tile.x, tile.y, BASE_TRAPDOOR_OPEN_OBJECT_ID, 10, 1);
  }

  function handleBaseTrapdoorEnter(event) {
    const { player } = event;
    if (defenderActive(player)) return; // Defender owns the active-quest crossing
    event.handled = true;
    player.moveTo(new Location(BASE_INTERIOR_LANDING.x, BASE_INTERIOR_LANDING.y, 0));
  }

  function handleObjectInteraction(event) {
    const { player, objectId } = event;
    if (!player) return;
    if (FloorPuzzle.useStairs(player, objectId)) {
      event.handled = true;
      return;
    }
    if (objectId === FLOOR_PUZZLE_LEVER_OBJECT_ID) {
      event.handled = true;
      FloorPuzzle.pullLever(player);
      return;
    }
    if (FloorPuzzle.TILE_IDS.has(objectId)) {
      if (!FloorPuzzle.sceneOf(player)) return;
      event.handled = true;
      FloorPuzzle.step(player, event.object.getLocation());
      return;
    }
    if (Mastaba.LEVERS[objectId]) return handleLever(event);
    if (SKELETON_OBJECT_IDS.has(objectId)) return handleSkeleton(event);
    if (objectId === IMPOSING_DOORS_OBJECT_ID) return handleImposingDoors(event);
    if (objectId === SHELVES_OBJECT_ID) return handleShelves(event);
    if (MURAL_OBJECT_IDS.has(objectId)) return handleMural(event);
    if (objectId === FORT_DOOR_OBJECT_ID) return handleFortDoor(event);
    if (objectId === TAPESTRY_OBJECT_ID) return handleTapestry(event);
    if (objectId === KITCHEN_PIPE_OBJECT_ID || objectId === CORRIDOR_PIPE_OBJECT_ID) return handleSewerPipe(event);
    if (STORAGE_TABLE_IDS.has(objectId)) return handleStorageTable(event);
    if (objectId === STORAGE_CHEST_OBJECT_ID) return handleStorageChest(event);
    if (METAL_DOORS_OBJECT_IDS.has(objectId)) return handleMetalDoors(event);
    if (GRAPPLE_PIPE_OBJECT_IDS.has(objectId)) return handleGrapplePipe(event);
    if (objectId === PEDESTAL_OBJECT_ID || objectId === HEART_PEDESTAL_OBJECT_ID) return handlePedestal(event);
    if (objectId === TUNNEL_CAVE_OBJECT_ID) return handleTunnelCave(event);
    if (objectId === TUNNEL_EXIT_OBJECT_ID) return handleTunnelExit(event);
    if (objectId === BASE_TRAPDOOR_OPEN_REPLACEMENT_ID) return handleBaseTrapdoorOpen(event);
    if (objectId === BASE_TRAPDOOR_OPEN_OBJECT_ID) return handleBaseTrapdoorEnter(event);
  }

  // ==========================================================================
  // The heart heist cutscene
  // ==========================================================================

  function playHeartCutscene(player) {
    const data = loadTranscripts(api);
    const ending = data?.[PAGE]?.variants?.[CUTSCENE_END_VARIANT];
    if (!Array.isArray(ending)) {
      startTranscript(api, player, ZEMOUREGAL_NPC_ID, PAGE, CUTSCENE_VARIANT);
      return;
    }
    startTranscript(api, player, ZEMOUREGAL_NPC_ID, PAGE, CUTSCENE_VARIANT, (taking) => [
      ...taking,
      ...ending,
    ]);
  }

  // ==========================================================================
  // Items
  // ==========================================================================

  function handleItemOnItem(event) {
    const { player, usedItemId, usedWithItemId } = event;
    const pair = new Set([usedItemId, usedWithItemId]);
    if (pair.has(DWELLBERRIES_ITEM_ID) && pair.has(CANOPIC_JAR_OIL_ITEM_ID)) {
      event.handled = true;
      if (!questActive(player)) return;
      if (!held(player, DWELLBERRIES_ITEM_ID, 3) || !held(player, CANOPIC_JAR_OIL_ITEM_ID)) return;
      player.getInventory().deleteNumber(DWELLBERRIES_ITEM_ID, 3);
      player.getInventory().deleteNumber(CANOPIC_JAR_OIL_ITEM_ID, 1);
      player.getInventory().adds(CANOPIC_JAR_BERRIES_ITEM_ID, 1);
      startPageTranscript(player, "tomb-raiding-using-dwellberries-on-the-canopic-jar");
      return;
    }
    if (pair.has(RING_OF_LIFE_ITEM_ID) && pair.has(CANOPIC_JAR_BERRIES_ITEM_ID)) {
      event.handled = true;
      if (!questActive(player)) return;
      player.getInventory().deleteNumber(RING_OF_LIFE_ITEM_ID, 1);
      player.getInventory().deleteNumber(CANOPIC_JAR_BERRIES_ITEM_ID, 1);
      player.getInventory().adds(CANOPIC_JAR_FULL_ITEM_ID, 1);
      ensureStage(player, STAGE_JAR_FILLED);
      startPageTranscript(player, "tomb-raiding-using-a-ring-of-life-on-the-canopic-jar");
    }
  }

  // ==========================================================================
  // Login / zones / stairs
  // ==========================================================================

  function handleLogin({ player }) {
    installWorld();
    refreshQuestList(player);
    sendLeverVarbits(player);
    syncBaseElias(player);
    syncGolem(player);
  }

  function handleLogout({ player }) {
    const npc = baseEliasByPlayer.get(player);
    if (npc) {
      api.removeNpc(npc);
      baseEliasByPlayer.delete(player);
    }
    Golem.remove(player);
  }

  function handleStageChanged(event) {
    if (event.key !== "curse_of_arrav" || !event.player) return;
    syncBaseElias(event.player);
    syncGolem(event.player);
  }

  /** The golem guard is there for whoever has yet to beat it. */
  function syncGolem(player) {
    const at = player.getLocation();
    const inside = at.getZ() === 0 && at.getX() >= MASTABA_ZONE.minX && at.getX() <= MASTABA_ZONE.maxX
      && at.getY() >= MASTABA_ZONE.minY && at.getY() <= MASTABA_ZONE.maxY;
    Golem.sync(player, inside && questActive(player) && quest.getStage(player) < STAGE_GOLEM_DEAD);
  }

  function handleMastabaEnter({ player }) {
    if (!player || !questActive(player)) return;
    ensureStage(player, STAGE_ENTERED_TOMB);
    syncGolem(player);
  }

  function handleMastabaExit({ player }) {
    if (player) Golem.remove(player);
  }

  function handleLowerTombEnter({ player }) {
    if (!player || !questActive(player)) return;
    if (quest.getStage(player) < STAGE_GOLEM_DEAD) return;
    ensureStage(player, STAGE_LOWER_TOMB);
  }

  /** The stairs between the cellar and the fort (50508, 50509) are outside LocTeleports' captured set: claim them. */
  function handleClimbRequest(request) {
    if (FloorPuzzle.useStairs(request.player, request.objectId)) {
      request.handled = true;
      return;
    }
    if (request.objectId === FORT_STAIRS_DOWN_OBJECT_ID) {
      request.handled = true;
      api.emitCustomEvent("ladders:climbDown", {
        player: request.player,
        destination: new Location(TUNNEL_CELLAR_LANDING.x, TUNNEL_CELLAR_LANDING.y, 0),
      });
      return;
    }
    if (request.objectId !== FORT_STAIRS_OBJECT_ID) return;
    request.handled = true;
    if (!questBegun(request.player)) return;
    api.emitCustomEvent("ladders:climbUp", {
      player: request.player,
      destination: new Location(FORT_LANDING.x, FORT_LANDING.y, 0),
    });
    ensureStage(request.player, STAGE_AT_FORT);
  }

  function handleNpcDeath(event) {
    if (event.npcId !== GOLEM_GUARD_NPC_ID) return;
    const player = event.killer?.isPlayer?.() ? event.killer : null;
    if (!player || !questActive(player)) return;
    ensureStage(player, STAGE_GOLEM_DEAD);
  }

  // ==========================================================================
  // Registration
  // ==========================================================================

  api.persistAttribute(BITS_ATTRIBUTE);
  api.persistAttribute(CODE_ATTRIBUTE, "");

  // QH 06da90's 58 is the final reward dialogue; cache DB completes coa at 60.
  // Saved 58 already records that reward, not a dialogue still waiting to be played.
  // A durable stage records what was done; OSRS's value is what comes next. Quest Helper's 2 is still the start talk and its 4 the
  // way into the tomb, and the cache opens the Trollweiss cave at 20, has Arrav at the fort at 32 only and empties the pedestal at 53.
  // Ours have no rubble to mine in the tunnel (20-28), so it is sent as 30, up the cellar stairs. From 48 on the guide has the code
  // key and the vault's doors; 46 has only the way to them.
  const NEXT_PHASE = new Map([
    [STAGE_STARTED, 4], [STAGE_ENTERED_TOMB, 6], [STAGE_DOORS_OPEN, 10], [STAGE_GOLEM_DEAD, 12],
    [STAGE_JAR_FILLED, 18], [STAGE_JAR_SHOWN, 20], [STAGE_IN_TUNNELS, 30], [STAGE_AT_FORT, 32], [STAGE_ARRAV_MET, 34], [STAGE_TAPESTRY_SEARCHED, 36],
    [STAGE_INNER_DOOR_OPEN, 48], [STAGE_METAL_DOORS_OPEN, 52], [STAGE_GRAPPLED, 52], [STAGE_HEART_TAKEN, 54],
  ]);
  function nativeProgress(stage, player) {
    if (stage >= STAGE_COMPLETE) return 60;
    if (stage === STAGE_STARTED && player?.getAttribute(BRIEFING_ATTRIBUTE)) return 2;
    // Recorded 2026-12-25: 14 on the lower floor (t9188), 16 once the recipe mural is read (t9327), jar or no jar.
    if (stage === STAGE_LOWER_TOMB || stage === STAGE_JAR_TAKEN) return player && hasBit(player, BIT_RECIPE_LEARNED) ? 16 : 14;
    // Quest Helper's 56 is the talk by the pedestal; its step for Elias at the oasis is 58.
    return stage >= STAGE_RESCUED ? 58 : NEXT_PHASE.get(stage) ?? stage;
  }

  function sendProgress(player) {
    player.getPacketSender().sendVarbit(VARBIT_COA, nativeProgress(quest.getStage(player), player));
  }

  const Golem = require("../coa/Golem.CurseOfArrav")(api);
  const Mastaba = require("../coa/Mastaba.CurseOfArrav")(api, {
    lever: leverState,
    setLever,
    hasKey: (player, which) => held(player, leverKey(which)),
    takeKey: (player, which) => player.getInventory().deleteNumber(leverKey(which), 1),
    play: (player, variant, select) => startTranscript(api, player, GOLEM_GUARD_NPC_ID, PAGE, variant, select),
  });
  const FloorPuzzle = require("../coa/FloorPuzzle.CurseOfArrav")(api, {
    begun: questBegun,
    disabled: (player) => hasBit(player, BIT_FLOOR_PUZZLE_DISABLED) || quest.isComplete(player),
    disable: (player) => {
      setBit(player, BIT_FLOOR_PUZZLE_DISABLED);
      player.getPacketSender().sendVarbit(VARBIT_FLOOR_PUZZLE_DISABLED, 1);
    },
    arrived: (player) => handleLowerTombEnter({ player }),
    play: startPageTranscript,
  });

  quest = registerQuest(api, {
    combatNpcIds: () => [GOLEM_GUARD_NPC_ID],
    key: "curse_of_arrav",
    name: "The Curse of Arrav",
    varpId: VARP_COA,
    varbitId: VARBIT_COA,
    varbitValue: nativeProgress,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 2,
    xpRewards: [
      { skillId: Skill.MINING.getIndex(), amount: 40000, label: "Mining" },
      { skillId: Skill.THIEVING.getIndex(), amount: 40000, label: "Thieving" },
      { skillId: Skill.AGILITY.getIndex(), amount: 40000, label: "Agility" },
    ],
    otherRewards: ["Access to Zemouregal's Fort"],
    buildJournal,
    onReward: grantReward,
  });

  api.onServerStartup(installWorld);
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:hook", handleDialogueHook);
  api.onCustomEvent("npc-dialogue:action", handleDialogueAction);
  api.onCustomEvent("npc-dialogue:choice", handleDialogueChoice);
  api.onCustomEvent("npc-dialogue:line", handleDialogueLine);
  api.onCustomEvent("quest:stage-changed", handleStageChanged);
  api.onCustomEvent("door:toggle", handleDoorToggle);
  api.onCustomEvent("curse-of-arrav:inner-door", handleInnerDoor);
  api.onCustomEvent("ladders:climb", handleClimbRequest);
  api.onNpcInteraction("Arrav", { "Talk-to": talkToArrav });
  api.onNpcInteraction("Elias White", { "Talk-to": talkToElias });
  api.onNpcDeath(handleNpcDeath);
  api.onObjectInteraction(handleObjectInteraction);
  api.onItemOnItem(handleItemOnItem);
  api.onItemAction("Code key", { Read: readCodeKey });
  api.onZoneEnter(MASTABA_ZONE, handleMastabaEnter);
  api.onZoneExit(MASTABA_ZONE, handleMastabaExit);
  api.onZoneEnter(LOWER_TOMB_ZONE, handleLowerTombEnter);
  require("../coa/SpearTraps.CurseOfArrav")(api);
};
