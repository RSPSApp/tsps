/**
 * The Ascent of Arceuus (members).
 *
 * The words come from the "The Ascent of Arceuus" transcript page; this plugin
 * supplies the variant selectors for Mori, Councillor Andrews, the Tower Mages,
 * Asteros Arceuus, the three Tasakaal and Lord Trobin Arceuus, the requirements
 * gate, the Tower of Magic soul fight, the ancient-grave tracking trail, the
 * trapped soul, the Dark Altar device and the completion.
 *
 * Stage (varbit 7856 "arcquest", varp 2071 "arcquest_main" bits 0-5; the stub's
 * varp 7900 is a placeholder). The stage values are the cache multi-loc
 * checkpoints, confirmed by reading every varbit-loc transform table in the
 * maps and the quest NPC transforms:
 *   0 not started
 *   1 accepted the search from Mori
 *   2 told Councillor Andrews (Kourend Castle)
 *   3 Mori sent me to Lord Arceuus in the Tower of Magic
 *   4 entered the Tower (5 Tormented Souls, action l8anSu)
 *   5 souls dealt with, Asteros upstairs
 *   6 Asteros is telling me what happened (Thana's body and Mori are gone)
 *   7 Asteros sent me to the Tasakaal at Mount Karuulm
 *   8 task given: free the trapped soul (grave opens; 34602 at 1347,3736
 *     resolves to 33578 "Ancient Grave" Inspect from value 8)
 *   9 grave inspected, tracks found (trail objects 34621-34625 resolve to
 *     their Inspect children from value 9)
 *  10 the trapped soul has jumped out
 *  11 trapped soul freed
 *  12 Tasakaal revealed the device (Dark Altar rocks 34626/34627 resolve to
 *     33593/33595 Inspect from value 12; device location in varbit 7865)
 *  13 device smashed, Asteros waiting to thank me, Lord Trobin talkable
 *     (entranced Lord Trobin NPC 8624 disappears at 13)
 *  14 complete (Mori's post-quest id 8502 first appears at 14; the world
 *     Mori 7208 stops resolving from stage 6)
 * Other cache evidence: the pond object 34601 at 1700,3742 shows Dead Body
 * (0), Thana (1-5) and the Bright crystal (6+), matching stage 6.
 *
 * Wiki requirements: Client of Kourend (with X Marks the Spot) and 12 Hunter
 * (not boostable). Kourend favour was removed on 10 January 2024, so none is
 * required or rewarded. Rewards: 1 Quest point, 2,000 coins, 1,500 Hunter,
 * 500 Runecraft and the A Dark Disposition page for Kharedst's memoirs.
 *
 * Source: OSRS Wiki "The Ascent of Arceuus", its quick guide and transcript;
 * cache ids from the generated identifiers and the cache's varbit-loc tables.
 *
 * Gaps/approximations:
 *  - the trail is six Inspect clicks on its Bush / Plant / Tree stump multi-locs
 *    (34621-34625), in path order, as six public rsprox.com recordings show them
 *    (docs/quests/the-ascent-of-arceuus/README.md): each is a two-tick search that
 *    reveals the next footprint varbit (7859-7864), and the last brings out the
 *    trapped soul. No public recording inspects a stop out of order or twice, or
 *    the grave again: ours, nothing happens.
 *  - the device rock is picked at random (varbit 7865); inspecting the other
 *    three rocks finds nothing. Only two of the four ever have it, as in every
 *    recording that shows the varbit; ours: either is as likely.
 *  - the Tower of Magic, as captured (rsprox local 1002701, 1002734, 1002943; docs/quests/the-ascent-of-arceuus):
 *    the Tower Mage at the door lets the player in at stage 3 (stage 4 as "You'd better go in." shows). Talked to,
 *    the mage ends there; a click on the door starts the same talk and goes on to the door's question. The door asks
 *    "Are you sure you want to enter the Tower of Magic?", and "Yes." builds
 *    an instanced copy of the tower (9 x 9 chunks from chunk 193,473) with five Tormented Souls fighting the
 *    Tower Mages: each soul strikes its mage every 4 ticks (seq 5532, area sound 436) for a blocked 0 while the
 *    mage shouts, one soul comes for the player, and a soul the player attacks fights back. The upstairs stairs
 *    are refused until all five are dead (stage 5) and then lead out to the real tower's first floor. The door
 *    itself is a Doors.plugin PASS_THROUGH_GATES entry (both leaves open a tile west, nicedoor_open, shut two
 *    ticks later), guarded here through door:toggle. Ours: a doorway click before stage 3 is refused with our
 *    own line, the mages wander up to 3 tiles (fitted to the captured walks), and re-entering after leaving
 *    the copy starts the fight afresh.
 *  - the world Mori (7208) resolves to her named variant 8501 only while the
 *    stage varbit is 0-5; the separate world spawn 7375 transforms to post-quest
 *    Mori 8502 at stage 14.
 *  - Lord Trobin is the map's: entranced (8624, shown as 8504) until stage 13,
 *    and from then on awake (8625, shown as 8505 by varbit 12147).
 *    Andrews and Asteros use their canonical world transforms (11152/10889).
 *  - Mount Karuulm travel uses the shared 34359 elevator and 34514 cave-exit
 *    loc-teleport rows; the plugin itself does not move the player there.
 *  - a lost A Dark Disposition page is replaced by Lord Trobin's canonical
 *    lost-page branch only before varbit 7917 records it in the memoir.
 *  - a struck Tower Mage shouts "Clear off!", "Get out of it!" or "Somebody
 *    deal with this!", the only shouts in the recorded fights (f9557f42 ticks
 *    14792-14892, 3191da84 4502-4623, 58d96786 1014-1139, ec0ac4a8 3552-3637,
 *    c8df92f4 739-829: 364 shouts). The transcript's Overhead dialogue also
 *    lists "Someone sort out these souls!" and "We need to deal with these
 *    souls!", which none of them shows, so they are not played. Ours: the line
 *    is picked at random. A Tower Mage talked to during the fight says the
 *    one-line ghost-busting variant.
 */
module.exports = function registerAscentOfArceuusQuest(api) {
  const { settleAtShutdown } = require("../QuestShutdown");
  const { giveReward } = require("../QuestRuntime");
  const {
    Location,
    Skill,
    ItemIdentifiers,
    NpcIdentifiers,
    ObjectIdentifiers,
    CountdownTask,
    DialogueChainBuilder,
    ItemStatementDialogue,
    StatementDialogue,
    Task,
    TaskManager,
  } = api.core;
  const { registerQuest, refreshQuestList, startTranscript, questStartMessage } = require("../QuestRuntime");
  const { createQuestScenes } = require("../QuestScenes");
  const { afterArrival, ignoreInputWhenDue } = require("../../objects/ArriveDelay");

  const PAGE = "The Ascent of Arceuus";
  const CLIENT_OF_KOUREND_KEY = "client_of_kourend";
  const AKD_KEY = "a_kingdom_divided";
  const QUEST_KEY = "the_ascent_of_arceuus";
  // A Kingdom Divided's Lord Arceuus favour window owns the shared Tasakaal.
  const AKD_STAGE_MEETING = 122;
  const AKD_STAGE_ACCORD = 138;

  // Varp 2071 "arcquest_main" (scripts/lookup-gameval.ts varbit arcquest).
  const VARP_ARCEUUS_QUESTS = 2071;
  const VARBIT_STAGE = 7856; // "arcquest", bits 0-5
  const VARBIT_REWARD = 7857; // "arcquest_reward", bit 6: 1 with the completion
  const VARBIT_DEVICE_LOCATION = 7865; // "arcquest_device_location", bits 14-15
  const VARBIT_TROBIN_AWAKE = 12147; // "trobin_arceuus_tower_vis", bit 16: shows the map's awake Lord Trobin (8625)
  const TRAIL_VARBITS = [7859, 7860, 7861, 7862, 7863, 7864]; // "arcquest_hunting_trail_1..6"

  const STAGE_STARTED = 1;
  const STAGE_ANDREWS = 2;
  const STAGE_MORI_RETURNED = 3;
  const STAGE_TOWER = 4;
  const STAGE_SOULS_CLEARED = 5;
  const STAGE_ASTEROS = 6;
  const STAGE_TASAKAAL = 7;
  const STAGE_GRAVE = 8;
  const STAGE_TRACKING = 9;
  const STAGE_SOUL_FOUND = 10;
  const STAGE_SOUL_FREED = 11;
  const STAGE_DEVICE = 12;
  const STAGE_DEVICE_DESTROYED = 13;
  const STAGE_COMPLETE = 14;

  const HUNTER_REQUIREMENT = 12;
  const TRAIL_STEPS = TRAIL_VARBITS.length;
  const SOUL_COUNT = 5;

  // Condition step ids on the "The Ascent of Arceuus" page.
  const NO_REQUIREMENTS_CONDITION_ID = "N4RBsP";
  const HAS_REQUIREMENTS_CONDITION_ID = "1lc8lO";
  // Action/message step ids.
  const ENTER_TOWER_VARIANT = "a-death-entering-the-tower-of-magic";
  const GHOST_BUSTING_VARIANT = "a-death-entering-the-tower-of-magic-ghost-busting";
  const DEVICE_SMASH_MESSAGE_ID = "mMumh3";
  const COMPLETE_ACTION_ID = "vkpouM";

  const MORI_PRE_QUEST_NPC_ID = NpcIdentifiers.MORI; // 8501, from world parent 7208
  const MORI_POST_QUEST_NPC_ID = NpcIdentifiers.MORI_2; // 8502, from world parent 7375
  const MORI_NPC_IDS = new Set([MORI_PRE_QUEST_NPC_ID, MORI_POST_QUEST_NPC_ID]);
  const ANDREWS_NPC_IDS = new Set([
    NpcIdentifiers.COUNCILLOR_ANDREWS, // 10926
    NpcIdentifiers.COUNCILLOR_ANDREWS_2, // 11152
  ]);
  const TOWER_MAGE_NPC_IDS = new Set([
    NpcIdentifiers.TOWER_MAGE, // 7052, at the doors
    NpcIdentifiers.TOWER_MAGE_2, // 8507
    NpcIdentifiers.TOWER_MAGE_3, // 8508
    NpcIdentifiers.TOWER_MAGE_4, // 8509
    NpcIdentifiers.TOWER_MAGE_5, // 8510
    NpcIdentifiers.TOWER_MAGE_6, // 8511
  ]);
  const ASTEROS_NPC_IDS = new Set([
    NpcIdentifiers.ASTEROS_ARCEUUS, // 10889
    NpcIdentifiers.ASTEROS_ARCEUUS_2, // 10978
    NpcIdentifiers.ASTEROS_ARCEUUS_3, // 10979
  ]);
  const TASAKAAL_NPC_IDS = new Set([
    NpcIdentifiers.KAAL_KET_JOR, // 8602
    NpcIdentifiers.KAAL_MEJ_SAN, // 8603
    NpcIdentifiers.KAAL_XIL_DAR, // 8604
  ]);
  const LORD_TROBIN_NPC_IDS = new Set([
    NpcIdentifiers.LORD_TROBIN_ARCEUUS, // 8504, entranced (not spawned here)
    NpcIdentifiers.LORD_TROBIN_ARCEUUS_2, // 8505
    NpcIdentifiers.LORD_TROBIN_ARCEUUS_3, // 10961
    NpcIdentifiers.LORD_TROBIN_ARCEUUS_4, // 10962
  ]);
  const TORMENTED_SOUL_NPC_IDS = new Set([
    NpcIdentifiers.TORMENTED_SOUL, // 8512
    NpcIdentifiers.TORMENTED_SOUL_2, // 8513
  ]);
  const TRAPPED_SOUL_NPC_ID = NpcIdentifiers.TRAPPED_SOUL; // 8514

  const TROBIN_NPC_ID = NpcIdentifiers.LORD_TROBIN_ARCEUUS_2;
  // The entranced Lord Trobin (8504) has no chathead models in the cache, so his lines would show an empty
  // head; his other forms (8505, 10961, 10962) share chathead model 36355. Live's one captured Trobin talk
  // (rsprox local 1002701, 1002734, 1002943) heads the box with his 8625 parent shown as 8505.
  const ENTRANCED_TROBIN_NPC_ID = NpcIdentifiers.LORD_TROBIN_ARCEUUS;
  /**
   * The completion, as six public rsprox.com recordings have it (c8df92f4cf4b4463ae64a527ce666da5 tick 1925): the
   * scroll's words, its model and place, and the jingle; then, once the scroll is closed (tick 1927), Lord Trobin's
   * last line and his usual menu, without its greeting.
   */
  const REWARD_TEXT = ["1 Quest Point", "2,000 Coins", "1,500 Hunter XP", "500 Runecraft XP", "A Memoir Page"];
  const SCROLL_ITEM_ID = 22778; // arcquest_altar_dummy, which has no name in the cache
  const SCROLL_ITEM_ZOOM = 400;
  const SCROLL_ITEM_POSITION = [78, 128];
  const COMPLETION_JINGLE = 153; // quest complete 2
  const FINISHING_VARIANT = "finishing-up-talking-to-lord-arceuus";
  const HELP_LINE = "Now, can I help you further?";
  const TROBIN_PAGE = "Lord Trobin Arceuus";
  const TROBIN_MENU_VARIANT = "standard-dialogue";
  const TROBIN_AT = { x: 1577, y: 3820 };
  const TROBIN_EARSHOT_TILES = 10; // ours
  /** Players whose completion scroll is up: closing it brings Lord Trobin's last line. */
  const awaitingHelpLine = new WeakSet();
  const KAAL_XIL_DAR_NPC_ID = NpcIdentifiers.KAAL_XIL_DAR;
  const TOWER_MAGE_NPC_ID = NpcIdentifiers.TOWER_MAGE; // 7052, guards the tower doors

  const COINS_ITEM_ID = ItemIdentifiers.COINS; // 995
  const DARK_DISPOSITION_ITEM_ID = ItemIdentifiers.A_DARK_DISPOSITION; // 21770
  const MEMOIRS_ITEM_IDS = new Set([
    ItemIdentifiers.KHAREDSTS_MEMOIRS, // 21760
    ItemIdentifiers.KHAREDSTS_MEMOIRS_2, // 21761
    ItemIdentifiers.BOOK_OF_THE_DEAD, // 25818, the memoirs after A Kingdom Divided
  ]);
  const MEMOIR_ARC_TELEPORT_VARBIT = 7917; // kourend_diary_arc_teleport
  const MEMOIR_PAGE_ATTRIBUTE = "quest.the_ascent_of_arceuus.memoir-page";
  const LOST_PAGE_VARIANT = "if-the-player-lost-the-memoir-page-before-using-it-on-the-memoir";
  const LOST_PAGE_GIFT_LINE = "Thank you for helping our people. Please accept these gifts, they are the least you deserve.";

  // Tower doors (Door 33570/33572 at 1596,3820/3819): a Doors.plugin pass-through gate, guarded here (door:toggle).
  const TOWER_DOOR_IDS = new Set([
    ObjectIdentifiers.DOOR_574, // 33570
    ObjectIdentifiers.DOOR_576, // 33572
  ]);

  // Cache arcquest_stairs_lower/upper_right/left: each pair has only one destination floor.
  const TOWER_STAIRS_UP = new Set([ObjectIdentifiers.STAIRS_174, ObjectIdentifiers.STAIRS_175]);
  const TOWER_STAIRS_DOWN = new Set([ObjectIdentifiers.STAIRS_176, ObjectIdentifiers.STAIRS_177]);

  // Quest multi-locs (cache parents, not named by ObjectIdentifiers; the click
  // carries the parent id while event.definition is the varbit-resolved child).
  const GRAVE_MULTILOC = 34602; // -> 33579 closed / 33578 Inspect (stage 8-11)
  const TRAIL_MULTILOC_IDS = new Set([34621, 34622, 34623, 34624, 34625]);
  // Cache gameval ids 34621 stump, 34622 bush, 34623 plant, 34624 plant2,
  // 34625 final plant. These are the QH inspectTrack1..6 route tiles, using the
  // 2x2 objects' cache origins (QH markers sit inside their footprints).
  const TRAIL_STOPS = [
    { id: 34622, x: 1335, y: 3743 }, // QH track 1 bush
    { id: 34623, x: 1317, y: 3750 }, // QH track 2 plant
    { id: 34623, x: 1305, y: 3750 }, // QH track 3 plant
    { id: 34621, x: 1287, y: 3750 }, // QH track 4 tree stump (marker 1288,3751)
    { id: 34624, x: 1285, y: 3737 }, // QH track 5 plant2 (marker 1286,3738)
    { id: 34625, x: 1281, y: 3725 }, // QH track 6 final plant (marker 1282,3726)
  ];
  const TRAIL_STUMP_ID = 34621;
  /**
   * One search of the trail (rsprox.com c8df92f4cf4b4463ae64a527ce666da5 ticks 1355-1358 after a walk,
   * ec0ac4a8dcc448f7881f9295ec3c5f49 ticks 4339-4341 from beside it): hunting_searching_bushes, and two ticks later
   * what it finds, with the player held until then. busy goes on with the animation after a walk, a tick later without.
   */
  const TRAIL_SEARCH = { animation: 5216, ticks: 2 };
  const BUSY_VARBIT = 12393; // busy
  const GRAVE_MESSAGE = "The grave is empty but it looks to have been disturbed recently.<br>There are some tracks leading away from it.";
  const PLANT_MESSAGE = "The plant has been disturbed recently. Something came this way.";
  const STUMP_MESSAGE = "The tree stump has been disturbed recently. Something came this way.";
  const SOUL_MESSAGE = "A trapped soul that was lurking in the plants jumps out and attacks you!";
  const UNDER_ATTACK_MESSAGE = "You can't do that while you're under attack!";
  // current_hint_arrow, which live sets to 7 with the arrow over the soul and leaves there.
  const HINT_ARROW_VARBIT = 14192;
  const HINT_ARROW_SOUL = 7;
  const SOUL_REACH_TILES = 2; // it comes out this close to the player in all six recordings (soulTile)
  const ROCKS_MULTILOC_IDS = new Set([
    34626, // -> Rocks 33594/33593, Inspect from stage 12
    34627, // -> Rocks 33596/33595
  ]);

  const TOWER_ZONE = { minX: 1568, maxX: 1600, minY: 3804, maxY: 3840, levels: [0, 1] };
  const TRAPPED_SOUL_TILE = { x: 1281, y: 3724 };

  // The Tower of Magic fight, as captured (rsprox local 1002943 ticks 1010-1155; 1002701, 1002734 the same).
  const TOWER_DOOR_X = 1596; // the doorway's east (outside) tile; the door blocks its west edge
  const TOWER_DOOR_ROWS = [3819, 3820];
  const ENTER_TOWER_PROMPT = "Are you sure you want to enter the Tower of Magic?";
  const GO_IN_LINE = "A death? This isn't good. The death you speak of may be connected to the issue we are currently facing. You'd better go in.";
  // Lord Trobin in his trance, clicked at stage 5 (rsprox.com c8df92f4cf4b4463ae64a527ce666da5 ticks 865-873 and
  // 521d9861c8cf4d6b88f819b244ae9ee6 ticks 809-817): the player's line with chatquiz1, Asteros' answer with chatneu2, a
  // step to Asteros, and then his own talk.
  const TRANCE_LINE = { text: "Lord Arceuus?", head: 554 };
  const TRANCE_ANSWER = { text: "I'm afraid my father is deep in concentration and is unable to talk.", head: 589 };
  const ASTEROS_SEARCH_TILES = 15; // the view; he walks about the room
  /** Players whose talk with the Tower Mage came from a click on the door: it goes on to the door's question. */
  const askedAtDoor = new WeakSet();
  const GHOST_BUSTING_LINE = "Somebody deal with these souls!";
  const SOULS_FIRST_MESSAGE = "You should deal with the tormented souls before going upstairs.";
  const SOULS_FIRST_LINE = "I should probably deal with these souls first.";
  const MAGE_SHOUTS = ["Clear off!", "Get out of it!", "Somebody deal with this!"];
  // rebuild_region: 9 x 9 chunks of every plane from 1544,3784, unturned; the player stays on the door tile.
  const TOWER_INSTANCE = { sourceChunk: [193, 473], size: 9 };
  const TOWER_BOUNDS = [[1544, 1615, 3784, 3855, 0]];
  // Ours: where a logout inside the copy comes back (outside the door, between the guards).
  const TOWER_EXIT = [1597, 3819, 0];
  const SOUL_ATTACK_ANIMATION = 5532; // ghost_update_normal_attack
  const SOUL_ATTACK_SOUND = 436; // ghost_attack, an area sound of range 12 on the soul's tile
  const SOUL_ATTACK_RANGE = 12;
  const SOUL_ATTACK_TICKS = 4;
  const SOUL_HUNT_DELAY_TICKS = 2; // the hunting soul turns to the player two ticks after the copy is built
  const CHATANG1 = 614; // the Tower Mage's head on "Somebody deal with these souls!"
  const GHOST_BUSTING_HOLD_TICKS = 2; // the line shows without "Click here to continue" for two ticks
  const BLOCK_SPLAT = { mine: 12, others: 13 };
  const MAGE_WANDER_RADIUS = 3; // Ours: fitted to the captured mages' 1-3 tile walks
  const TOWER_COPY_LANDING = [1580, 3820, 1];
  const TOWER_COPY_LANDING_FACE = [1579, 3820, 1];
  const TOWER_GUARD_TILES = [[1597, 3818], [1597, 3821]];
  const TOWER_MAGES = [
    { key: "mage-1", id: NpcIdentifiers.TOWER_MAGE_2, at: [1573, 3815] }, // 8507
    { key: "mage-2-south", id: NpcIdentifiers.TOWER_MAGE_3, at: [1578, 3808] }, // 8508
    { key: "mage-2-north", id: NpcIdentifiers.TOWER_MAGE_3, at: [1579, 3834] }, // 8508
    { key: "mage-3", id: NpcIdentifiers.TOWER_MAGE_4, at: [1588, 3815] }, // 8509
    { key: "mage-4", id: NpcIdentifiers.TOWER_MAGE_5, at: [1574, 3825] }, // 8510
    { key: "mage-5", id: NpcIdentifiers.TOWER_MAGE_6, at: [1583, 3827] }, // 8511
  ];
  // `phase`: the tick (from the copy's build) of each soul's first strike; they then strike every 4 ticks.
  const TOWER_SOULS = [
    { id: NpcIdentifiers.TORMENTED_SOUL, at: [1588, 3822], hunts: true },
    { id: NpcIdentifiers.TORMENTED_SOUL_2, at: [1588, 3817], mage: "mage-3", phase: 1 },
    { id: NpcIdentifiers.TORMENTED_SOUL_2, at: [1582, 3827], mage: "mage-5", phase: 0 },
    { id: NpcIdentifiers.TORMENTED_SOUL_2, at: [1576, 3825], mage: "mage-4", phase: 1 },
    { id: NpcIdentifiers.TORMENTED_SOUL, at: [1574, 3812], mage: "mage-1", phase: 2 },
  ];
  // The two rocks that can hold the device; varbit 7865 is one more than the place in this list: 1 in five of the six
  // public rsprox.com recordings (c8df92f4 tick 1782), 2 in 3191da84 (tick 6262). The rocks at 1706,3888 and 1713,3875
  // never have it.
  const DEVICE_ROCK_TILES = [
    { x: 1722, y: 3881 }, // 34627
    { x: 1713, y: 3892 }, // 34626
  ];
  const NO_DEVICE_MESSAGE = "You inspect the rocks but find nothing of interest.";
  const DEVICE_SMASH_SOUND = 2127; // glass_break

  const TRAIL_ATTRIBUTE = "quest.the_ascent_of_arceuus.trail";
  const SOULS_ATTRIBUTE = "quest.the_ascent_of_arceuus.souls";
  const DEVICE_ATTRIBUTE = "quest.the_ascent_of_arceuus.device";
  const TOWER_EXIT_ATTRIBUTE = "quest.the_ascent_of_arceuus.tower-exit";

  let quest;
  const trackedNpcs = new Map();
  /** Players in the middle of a trail search. */
  const searching = new WeakSet();
  const Scenes = createQuestScenes(api, { recoveryAttribute: TOWER_EXIT_ATTRIBUTE });

  function questComplete(player, key) {
    const request = { player, key, complete: null };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function clientOfKourendComplete(player) {
    return questComplete(player, CLIENT_OF_KOUREND_KEY);
  }

  function questStage(player, key) {
    const request = { player, key, stage: null };
    api.emitCustomEvent("quest:get-stage", request);
    if (Number.isFinite(request.stage)) return request.stage | 0;
    return Number(player.getAttribute(`quest.${key}.stage`)) || 0;
  }

  function bankHasItem(player, itemId) {
    if (typeof player.getBanks === "function") {
      const banks = player.getBanks() ?? [];
      if (banks.some((bank) => bank?.getAmount?.(itemId) > 0)) return true;
    }
    return (player.getBank?.()?.getAmount?.(itemId) ?? 0) > 0;
  }

  function ownsItem(player, itemId) {
    return player.getInventory().getAmount(itemId) > 0 || bankHasItem(player, itemId);
  }

  /** Grants an item the way QuestRuntime does: a full bag drops it, never loses it. */
  function grantItem(player, itemId, amount = 1) {
    const inventory = player.getInventory();
    if (inventory.isFull()) inventory.forceAdd(player, new api.core.Item(itemId, amount));
    else inventory.adds(itemId, amount);
  }

  function pageAddedToMemoir(player) {
    return Number(player.getAttribute(MEMOIR_PAGE_ATTRIBUTE)) === 1 ||
      (player.getPacketSender().getVarbit(MEMOIR_ARC_TELEPORT_VARBIT) ?? 0) !== 0;
  }

  function pageAwaitingPickup(player) {
    const username = player.getUsername();
    return api.core.World.getItems().some((groundItem) =>
      !groundItem.isPendingRemoval() &&
      groundItem.getOwner() === username &&
      groundItem.getItem().getId() === DARK_DISPOSITION_ITEM_ID
    );
  }

  /** The canonical lost-page branch applies only before the page is added to the memoir. */
  function lostPagePending(player) {
    return quest.getStage(player) >= STAGE_COMPLETE &&
      !ownsItem(player, DARK_DISPOSITION_ITEM_ID) &&
      !pageAwaitingPickup(player) &&
      [...MEMOIRS_ITEM_IDS].some((id) => ownsItem(player, id)) &&
      !pageAddedToMemoir(player);
  }

  function meetsRequirements(player) {
    return clientOfKourendComplete(player) &&
      player.getSkillManager().getMaxLevel(Skill.HUNTER) >= HUNTER_REQUIREMENT;
  }

  function trailProgress(player) {
    return Number(player.getAttribute(TRAIL_ATTRIBUTE)) || 0;
  }

  function soulsKilled(player) {
    return Number(player.getAttribute(SOULS_ATTRIBUTE)) || 0;
  }

  function deviceLocation(player) {
    // A save from when any of four rocks could have it (0-3) keeps 1, the same rock then as now, and otherwise takes 0.
    const value = Number(player.getAttribute(DEVICE_ATTRIBUTE));
    return Number.isInteger(value) && value >= 0 && value < DEVICE_ROCK_TILES.length ? value : 0;
  }

  function setTrailVarbits(player, progress) {
    const sender = player.getPacketSender();
    for (let index = 0; index < TRAIL_VARBITS.length; index++) {
      sender.sendVarbit(TRAIL_VARBITS[index], index < progress ? 1 : 0);
    }
  }

  function trailVarbitCount(player) {
    // Live clears them as the Tasakaal's second task comes (c8df92f4 tick 1630).
    if (quest.getStage(player) < STAGE_TRACKING || quest.getStage(player) >= STAGE_DEVICE) return 0;
    return Math.min(TRAIL_VARBITS.length, trailProgress(player) + 1);
  }

  function syncVarbits(player) {
    player.getPacketSender().sendVarbit(VARBIT_REWARD, quest.isComplete(player) ? 1 : 0);
    setTrailVarbits(player, trailVarbitCount(player));
    if (quest.getStage(player) >= STAGE_DEVICE) {
      player.getPacketSender().sendVarbit(VARBIT_DEVICE_LOCATION, deviceLocation(player) + 1);
    }
    syncTrobin(player);
    if (Number(player.getAttribute(MEMOIR_PAGE_ATTRIBUTE)) === 1) {
      player.getPacketSender().sendVarbit(MEMOIR_ARC_TELEPORT_VARBIT, 1);
    }
  }

  function syncTrobin(player) {
    player.getPacketSender().sendVarbit(VARBIT_TROBIN_AWAKE, quest.getStage(player) >= STAGE_DEVICE_DESTROYED ? 1 : 0);
  }

  // ==========================================================================
  // The one NPC the quest spawns, the player's trapped soul; the others are the map's (npc-spawns.json)
  // ==========================================================================

  function ensureTracked(player, key, definition) {
    const tracked = trackedNpcs.get(player) ?? new Map();
    trackedNpcs.set(player, tracked);
    if (tracked.get(key)) return tracked.get(key);
    const npc = api.spawnNpc({ ...definition, owner: player });
    if (npc) tracked.set(key, npc);
    return npc;
  }

  function removeTracked(player, key) {
    const tracked = trackedNpcs.get(player);
    const npc = tracked?.get(key);
    if (!npc) return;
    api.removeNpc(npc);
    tracked.delete(key);
    // Ours: the arrow is taken down with the soul, so that a later NPC given its index cannot take it over.
    if (key === "trapped") player.getPacketSender().sendEntityHintRemoval();
  }

  function clearNpcs(player) {
    const tracked = trackedNpcs.get(player);
    if (!tracked) return;
    for (const npc of tracked.values()) api.removeNpc(npc);
    trackedNpcs.delete(player);
  }

  /** Keeps the player's soul in step with the stage. */
  function syncNpcs(player) {
    if (!player) return;
    const stage = quest.getStage(player);
    // The placed 7375 parent becomes canonical post-quest Mori 8502 at stage 14.
    if (stage === STAGE_SOUL_FOUND) {
      spawnSoul(player, TRAPPED_SOUL_TILE); // still out for a player who logs in: ours, where it always stood
    } else {
      removeTracked(player, "trapped");
    }
  }

  // ==========================================================================
  // Dialogue variants and conditions
  // ==========================================================================

  function selectMoriVariant(stage, player) {
    if (stage <= 0) return "a-death-talking-to-mori";
    if (stage === STAGE_STARTED) return "a-death-talking-to-mori-talking-to-mori-again";
    if (stage === STAGE_ANDREWS) return "a-death-returning-to-mori";
    if (stage >= STAGE_COMPLETE) {
      return questComplete(player, AKD_KEY)
        ? "standard-dialogue-after-a-kingdom-divided"
        : "standard-dialogue-after-the-ascent-of-arceuus";
    }
    return "a-death-returning-to-mori-talking-to-mori-again";
  }

  /** Asked for on Talk-to only, not for the talk a door click starts. */
  function selectTowerMageVariant(stage, player) {
    askedAtDoor.delete(player);
    if (stage === STAGE_MORI_RETURNED) return ENTER_TOWER_VARIANT;
    if (stage === STAGE_TOWER) return "a-death-entering-the-tower-of-magic-ghost-busting";
    if (stage === STAGE_SOULS_CLEARED) return "a-death-entering-the-tower-of-magic-post-ghost-bust";
    if (stage >= STAGE_ASTEROS) return "after-the-ascent-of-arceuus";
    return null;
  }

  function selectVariant({ npcId, player }) {
    const stage = quest.getStage(player);
    if (MORI_NPC_IDS.has(npcId)) return selectMoriVariant(stage, player);
    if (ANDREWS_NPC_IDS.has(npcId)) {
      if (stage === STAGE_STARTED) return "a-death-talking-to-councillor-andrews";
      if (stage === STAGE_ANDREWS) return "a-death-talking-to-councillor-andrews-talking-to-councillor-andrews-again";
      return null;
    }
    if (TOWER_MAGE_NPC_IDS.has(npcId)) return selectTowerMageVariant(stage, player);
    if (ASTEROS_NPC_IDS.has(npcId)) {
      // Ours at 6 (no public recording leaves this talk half-way): from the top, as he has not named the Tasakaal yet.
      if (stage === STAGE_SOULS_CLEARED || stage === STAGE_ASTEROS) return "a-death-talking-to-asteros-arceuus";
      if (stage >= STAGE_TASAKAAL && stage <= STAGE_DEVICE) {
        return "a-death-talking-to-asteros-arceuus-talking-to-asteros-again";
      }
      if (stage === STAGE_DEVICE_DESTROYED) return "finishing-up-talking-to-asteros";
      return null;
    }
    if (TASAKAAL_NPC_IDS.has(npcId)) {
      // A Kingdom Divided's meeting-to-accord window owns the shared Tasakaal.
      const akdStage = questStage(player, AKD_KEY);
      if (stage >= STAGE_DEVICE && akdStage >= AKD_STAGE_MEETING && akdStage < AKD_STAGE_ACCORD) return null;
      if (stage === STAGE_ASTEROS || stage === STAGE_TASAKAAL) return "the-tasakaal-first-encounter";
      if (stage > STAGE_TASAKAAL && stage <= STAGE_SOUL_FOUND) {
        return "the-tasakaal-first-encounter-talking-to-the-tasakaal-again";
      }
      if (stage === STAGE_SOUL_FREED) {
        return "the-tasakaal-returning-to-the-tasakaal-after-freeing-the-trapped-soul";
      }
      if (stage >= STAGE_DEVICE && stage < STAGE_COMPLETE) {
        return "the-tasakaal-returning-to-the-tasakaal-after-freeing-the-trapped-soul-talking-to-the-tasakaal-again";
      }
      if (stage >= STAGE_COMPLETE) {
        if (npcId === KAAL_XIL_DAR_NPC_ID) {
          // A Kingdom Divided has its own post-quest line for Kaal-Xil-Dar and
          // owns him only in its 122-137 window, so the Ascent yields it there.
          return questComplete(player, AKD_KEY)
            ? "after-a-kingdom-divided"
            : "after-the-ascent-of-arceuus";
        }
        return "the-tasakaal-returning-to-the-tasakaal-after-freeing-the-trapped-soul-talking-to-the-tasakaal-again";
      }
      return null;
    }
    if (LORD_TROBIN_NPC_IDS.has(npcId)) {
      if (stage === STAGE_DEVICE_DESTROYED) return FINISHING_VARIANT;
      if (lostPagePending(player)) return LOST_PAGE_VARIANT;
      return null;
    }
    return null;
  }

  // The chat animation live sends with each line, by speaker and words: six public rsprox.com recordings of the quest
  // (docs/quests/the-ascent-of-arceuus/README.md), which agree on every line they show, and 9405d6837b8244138374f753124a1f84
  // for Kaal-Mej-San's "The human returns." (tick 11860, in A Kingdom Divided). The words are the dump's; live
  // writes some with a capital ("the Council"), so the case is not compared.
  const CHATHEADS = new Map(Object.entries(require("../data/ascent-of-arceuus-chatheads.json"))
    .flatMap(([speaker, lines]) => Object.entries(lines).map(([words, head]) => [headKey(speaker, words), head])));

  function headKey(speaker, words) {
    return `${speaker}|${String(words).toLowerCase()}`;
  }

  /** Only for this quest's page: the player says "Hi there." with another head elsewhere. */
  function recordedHead({ playing, step, definition }) {
    if (playing?.page !== PAGE || !step) return undefined;
    if (typeof step.player === "string") return CHATHEADS.get(headKey("player", step.player));
    return CHATHEADS.get(headKey(step.speaker ?? definition?.getName?.(), step.npc ?? step.text));
  }

  /** A line Lord Trobin himself speaks in his own conversation (not the player's reply). */
  function trobinSpeaks(step) {
    if (!step || typeof step.player === "string") return false;
    if (typeof step.npc === "string") return true;
    return step.type === "line" && step.speaker === "Lord Trobin Arceuus";
  }

  /**
   * The mage's own talk ends after "You'd better go in." (rsprox.com 58d96786c5ea4535bc5b0f6f51a45e55 tick 1006 and
   * three more); one that a click on the door started goes on to the question (c8df92f4cf4b4463ae64a527ce666da5 tick 735 and
   * 521d9861c8cf4d6b88f819b244ae9ee6 tick 675).
   */
  function handleDialogueMenu(notice) {
    if (!TOWER_MAGE_NPC_IDS.has(notice.npcId) || notice.prompt !== ENTER_TOWER_PROMPT) return;
    notice.handled = true;
    if (askedAtDoor.delete(notice.player) && quest.getStage(notice.player) === STAGE_TOWER && atTowerDoor(notice.player)) {
      promptTowerEntry(notice.player);
      return;
    }
    notice.player.getDialogueManager().reset?.();
    notice.player.getPacketSender().sendInterfaceRemoval?.();
  }

  function answerCondition({ npcId, player, stepId }) {
    if (!MORI_NPC_IDS.has(npcId)) return null;
    if (stepId === NO_REQUIREMENTS_CONDITION_ID) return !meetsRequirements(player);
    if (stepId === HAS_REQUIREMENTS_CONDITION_ID) return meetsRequirements(player);
    return null;
  }

  /**
   * The lines live moves the quest on with, in six public rsprox.com recordings that agree (ticks: c8df92f4cf4b4463ae64a527ce666da5):
   * who the talk is with, the line's first words, the stages it moves on from, and the new one.
   */
  const STAGE_LINES = [
    { npcs: MORI_NPC_IDS, line: "Thank you... Could you head to Kourend Castle", from: [0], to: STAGE_STARTED }, // 438
    { npcs: ANDREWS_NPC_IDS, line: "If I could do something, I would.", from: [STAGE_STARTED], to: STAGE_ANDREWS }, // 514
    { npcs: MORI_NPC_IDS, line: "He'll be in the Tower of Magic", from: [STAGE_ANDREWS], to: STAGE_MORI_RETURNED }, // 639
    { npcs: ASTEROS_NPC_IDS, line: "Alas, whatever happened", from: [STAGE_SOULS_CLEARED], to: STAGE_ASTEROS }, // 896
    { npcs: ASTEROS_NPC_IDS, line: "I'd better not waste any time then.", from: [STAGE_ASTEROS], to: STAGE_TASAKAAL }, // 979
    { npcs: TASAKAAL_NPC_IDS, line: "Free this soul.", from: [STAGE_ASTEROS, STAGE_TASAKAAL], to: STAGE_GRAVE }, // 1268
    { npcs: TASAKAAL_NPC_IDS, line: "So I just have to go to the Dark Altar", from: [STAGE_SOUL_FREED], to: STAGE_DEVICE }, // 1630
  ];

  /** The stage changes as its line shows, not as the conversation is built. */
  function moveOnWithLine(event) {
    const { player, npcId, text } = event;
    const hop = STAGE_LINES.find((entry) => entry.npcs.has(npcId) && text.startsWith(entry.line));
    if (!hop) return;
    const previous = event.before;
    event.before = () => {
      previous?.();
      if (!hop.from.includes(quest.getStage(player))) return;
      if (hop.to === STAGE_STARTED && !meetsRequirements(player)) return;
      if (hop.to === STAGE_DEVICE) {
        player.setAttribute(DEVICE_ATTRIBUTE, Math.floor(Math.random() * DEVICE_ROCK_TILES.length));
      }
      quest.setStage(player, hop.to);
      if (hop.to === STAGE_STARTED) player.sendMessage(questStartMessage(player, PAGE));
      if (hop.to === STAGE_DEVICE) syncVarbits(player); // clears the trail, places the device
    };
  }

  /** What a line of the quest's talks does besides being said. */
  function handleDialogueLine(event) {
    const { player, npcId, text } = event;
    if (!player || typeof text !== "string") return;
    event.expression = recordedHead(event) ?? event.expression;
    if (npcId === ENTRANCED_TROBIN_NPC_ID && event.speakerId == null && trobinSpeaks(event.step)) {
      event.speakerId = TROBIN_NPC_ID;
    }
    if (LORD_TROBIN_NPC_IDS.has(npcId) && text === HELP_LINE && event.playing?.page === PAGE) {
      const previous = event.after;
      event.after = () => {
        previous?.();
        startTranscript(api, player, TROBIN_NPC_ID, TROBIN_PAGE, TROBIN_MENU_VARIANT,
          (steps) => steps.slice(steps.findIndex((step) => step.type === "choice")));
      };
      return;
    }
    const stage = quest.getStage(player);
    if (TOWER_MAGE_NPC_IDS.has(npcId) && stage === STAGE_MORI_RETURNED && text === GO_IN_LINE) {
      // Live sets stage 4 as the line shows (local 1002943 tick 1001); the talk ends with it.
      event.before = () => {
        if (quest.getStage(player) === STAGE_MORI_RETURNED) quest.setStage(player, STAGE_TOWER);
      };
      return;
    }
    const scene = Scenes.get(player);
    if (scene?.ghostBusting && TOWER_MAGE_NPC_IDS.has(npcId) && text === GHOST_BUSTING_LINE) {
      scene.ghostBusting = false;
      event.expression = CHATANG1;
      event.holdTicks = GHOST_BUSTING_HOLD_TICKS;
      return;
    }
    if (LORD_TROBIN_NPC_IDS.has(npcId) && text === LOST_PAGE_GIFT_LINE && lostPagePending(player)) {
      grantItem(player, DARK_DISPOSITION_ITEM_ID);
      return;
    }
    moveOnWithLine(event);
  }

  // ==========================================================================
  // Quest actions
  // ==========================================================================

  /** The player goes up to Asteros and his talk starts as they get there, the two facing each other (c8df92f4 tick 873, 521d9861 tick 817). */
  function goToAsteros(player) {
    const talk = (asteros) => {
      if (player.busy()) return;
      api.emitCustomEvent("npc-dialogue:start", {
        player, npc: asteros, npcId: NpcIdentifiers.ASTEROS_ARCEUUS,
        variant: selectVariant({ npcId: NpcIdentifiers.ASTEROS_ARCEUUS, player }),
      });
      if (!asteros) return;
      player.setPositionToFace(asteros.getLocation());
      asteros.setMobileInteraction(player);
    };
    const asteros = api.core.World.getNpcsNear(player.getLocation(), ASTEROS_SEARCH_TILES, player.getPrivateArea())
      .find((npc) => ASTEROS_NPC_IDS.has(npc.getContentId(player)));
    if (asteros) player.getMovementQueue().walkToEntity(asteros, () => talk(asteros));
    else talk();
  }

  /** Talk-to on Lord Trobin in his trance: Asteros answers for him, then has his own talk (TRANCE_LINE). */
  function talkToEntrancedTrobin(event) {
    const { player } = event;
    const stage = quest.getStage(player);
    if (event.npcId !== ENTRANCED_TROBIN_NPC_ID || stage < STAGE_SOULS_CLEARED || stage > STAGE_DEVICE) return false;
    event.handled = true;
    const { ActionDialogue, DialogueChainBuilder, NpcDialogue, PlayerDialogue } = api.core;
    const asterosTalks = new ActionDialogue(2, { execute: () => goToAsteros(player) });
    player.getDialogueManager().startDialogues(new DialogueChainBuilder()
      .add(new PlayerDialogue(0, TRANCE_LINE.text, TRANCE_LINE.head))
      .add(new NpcDialogue(1, NpcIdentifiers.ASTEROS_ARCEUUS, TRANCE_ANSWER.text, undefined, TRANCE_ANSWER.head))
      .add(asterosTalks));
    return true;
  }

  // ==========================================================================
  // The Tower of Magic: the instanced soul fight
  // ==========================================================================

  function alive(npc) {
    return npc?.isRegistered?.() !== false && (npc?.getHitpoints?.() ?? 1) > 0;
  }

  /** At the doorway's outside tile, on one of its two rows, on the real map. */
  function atTowerDoor(player) {
    const here = player.getLocation();
    return !Scenes.get(player) && here.getZ() === 0 && here.getX() === TOWER_DOOR_X && TOWER_DOOR_ROWS.includes(here.getY());
  }

  function promptTowerEntry(player) {
    api.sendMultiChatboxPrompt(player, ENTER_TOWER_PROMPT, "Yes.", () => enterTower(player), "No.", () => {});
  }

  /**
   * "Yes.": the copy is built with the player on the same door tile, facing in (local 1002943 tick 1014); a tick
   * later the doors swing open as they walk in and a Tower Mage calls for help (tick 1015).
   */
  function enterTower(player) {
    if (quest.getStage(player) !== STAGE_TOWER || !atTowerDoor(player)) return;
    const row = player.getLocation().getY();
    player.setAttribute(SOULS_ATTRIBUTE, 0);
    const scene = Scenes.open(player, "tower", TOWER_BOUNDS, {
      multi: true,
      canTeleport: () => null,
      npcAggression: () => false,
    }, { instance: TOWER_INSTANCE, at: [TOWER_DOOR_X, row, 0], exit: TOWER_EXIT });
    Scenes.face(player, [TOWER_DOOR_X - 1, row]);
    spawnTowerFight(scene);
    Scenes.later(scene, 1, () => {
      // The line first: opening a chat stops the player, and live walks them in with it showing.
      scene.ghostBusting = true;
      api.emitCustomEvent("npc-dialogue:start", {
        player, npcId: NpcIdentifiers.TOWER_MAGE_5, variant: GHOST_BUSTING_VARIANT,
      });
      openTowerDoor(scene, row);
    });
    // The build tick is the fight's tick 0: the soul at 1582,3827 strikes on it (local 1002943 tick 1014).
    towerTick(scene, 0);
  }

  /** The copy's leaf on `row`, opened by Doors as the tower's pass-through gate (door:open). */
  function openTowerDoor(scene, row) {
    const id = row === TOWER_DOOR_ROWS[0] ? ObjectIdentifiers.DOOR_576 : ObjectIdentifiers.DOOR_574;
    const at = Scenes.tileFor(scene, [TOWER_DOOR_X, row, 0]);
    const object = api.core.MapObjects.get(id, at, scene.area) ?? scene.area.getTemplateObject?.(at, 0);
    if (!object) return;
    api.emitCustomEvent("door:open", { player: scene.owner, object, handled: false });
  }

  function spawnTowerFight(scene) {
    for (const [x, y] of TOWER_GUARD_TILES) Scenes.actor(scene, TOWER_MAGE_NPC_ID, [x, y, 0], [x + 1, y]);
    const mages = new Map();
    for (const mage of TOWER_MAGES) {
      const [x, y] = mage.at;
      mages.set(mage.key, Scenes.actor(scene, mage.id, [x, y, 0], [x, y - 1], { wanderRadius: MAGE_WANDER_RADIUS }));
    }
    const souls = TOWER_SOULS.map((soul) => {
      const mage = soul.mage ? mages.get(soul.mage) : null;
      const npc = Scenes.actor(scene, soul.id, [...soul.at, 0], mage ? null : [soul.at[0], soul.at[1] - 1]);
      if (npc && mage) npc.setMobileInteraction?.(mage);
      return { ...soul, npc, target: mage };
    });
    scene.fight = { souls, mages };
  }

  /** Every tick of the copy: each soul still on its mage keeps beside it and strikes on its 4-tick beat. */
  function towerTick(scene, tick) {
    const player = scene.owner;
    // Ours (no recording leaves by the door): stepping back out through the doorway leaves the copy for the real
    // tile it stands for, so the player is never stranded outside in an empty copy of the city.
    const here = Scenes.toSource(player);
    if (here.getX() < TOWER_DOOR_X) scene.wentIn = true;
    else if (scene.wentIn && Scenes.get(player) === scene) {
      Scenes.end(player, false);
      return;
    }
    for (const soul of scene.fight?.souls ?? []) {
      const npc = soul.npc;
      if (!alive(npc)) continue;
      if (soul.hunts) {
        if (tick === SOUL_HUNT_DELAY_TICKS && npc.getCombat().getTarget() == null) npc.getCombat().attack(player);
        continue;
      }
      // A soul the player has drawn fights them as any monster does (it turned on the player at 1002943 t1062).
      if (npc.getCombat().getTarget() != null || !alive(soul.target)) continue;
      keepBeside(npc, soul.target);
      if (tick >= soul.phase && (tick - soul.phase) % SOUL_ATTACK_TICKS === 0) strikeMage(player, npc, soul.target);
    }
    Scenes.later(scene, 1, () => towerTick(scene, tick + 1));
  }

  /** The soul follows its mage onto the tile beside it, on the soul's side. */
  function keepBeside(npc, mage) {
    const from = npc.getLocation(), to = mage.getLocation();
    const dx = from.getX() - to.getX(), dy = from.getY() - to.getY();
    if (Math.max(Math.abs(dx), Math.abs(dy)) <= 1 || npc.getMovementQueue().size() > 0) return;
    Scenes.walk(npc, new Location(to.getX() + Math.sign(dx), to.getY() + Math.sign(dy), to.getZ()));
  }

  /** The captured strike: the soul's attack, its sound, a blocked 0 on the mage and the mage's shout. */
  function strikeMage(player, npc, mage) {
    npc.setMobileInteraction?.(mage);
    npc.performAnimation(new api.core.Animation(SOUL_ATTACK_ANIMATION));
    const at = npc.getLocation();
    player.getPacketSender().sendAreaSound(SOUL_ATTACK_SOUND, at.getX(), at.getY(), at.getZ(), 1, 0, SOUL_ATTACK_RANGE);
    mage.showHitsplat(0, BLOCK_SPLAT, undefined, npc);
    mage.forceChat(MAGE_SHOUTS[Math.floor(Math.random() * MAGE_SHOUTS.length)]);
  }

  function refuseStairs(player) {
    player.sendMessage(SOULS_FIRST_MESSAGE);
    const { PlayerDialogue } = api.core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new PlayerDialogue(0, SOULS_FIRST_LINE)));
  }

  function handleAction(event) {
    const { player, npcId, stepId } = event;
    if (stepId === DEVICE_SMASH_MESSAGE_ID && TASAKAAL_NPC_IDS.has(npcId)) {
      // Live shows the smash in an item box, with the stage, Lord Trobin and the sound on its tick (c8df92f4 tick 1782).
      event.box = { items: [ItemIdentifiers.DARK_RELIC] };
      if (quest.getStage(player) === STAGE_DEVICE) {
        quest.setStage(player, STAGE_DEVICE_DESTROYED);
        syncVarbits(player);
        player.getPacketSender().sendSound(DEVICE_SMASH_SOUND, 1, 0);
      }
      return;
    }
    if (stepId === COMPLETE_ACTION_ID && LORD_TROBIN_NPC_IDS.has(npcId)) {
      event.handled = true;
      event.end = true; // the rest waits for the scroll to close
      if (quest.getStage(player) === STAGE_DEVICE_DESTROYED && !quest.isComplete(player)) {
        awaitingHelpLine.add(player);
        quest.complete(player);
        syncNpcs(player);
        syncVarbits(player);
      }
    }
  }

  /**
   * The scroll's close button beside Lord Trobin brings "Now, can I help you further?". Ours: closed another way, which no
   * public recording shows, it brings nothing.
   */
  function closeCompletedScroll({ player, key }) {
    if (key !== QUEST_KEY || !awaitingHelpLine.delete(player)) return;
    const at = player.getLocation();
    const away = Math.max(Math.abs(at.getX() - TROBIN_AT.x), Math.abs(at.getY() - TROBIN_AT.y));
    if (at.getZ() !== 1 || away > TROBIN_EARSHOT_TILES) return;
    startTranscript(api, player, TROBIN_NPC_ID, PAGE, FINISHING_VARIANT,
      (steps) => steps.filter((step) => step.text === HELP_LINE));
  }

  // ==========================================================================
  // Objects
  // ==========================================================================

  /** The grave's box opens in the click's own tick from beside it (58d96786 tick 1568), a tick later after a walk (c8df92f4 ticks 1332-1334). */
  function inspectGrave(event) {
    const { player } = event;
    event.handled = true;
    if (quest.getStage(player) !== STAGE_GRAVE) return;
    afterArrival(api.core, player, () => {
      if (quest.getStage(player) !== STAGE_GRAVE) return;
      player.setAttribute(TRAIL_ATTRIBUTE, 0);
      quest.setStage(player, STAGE_TRACKING);
      setTrailVarbits(player, 1); // the grave itself reveals the first footprints
      player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, GRAVE_MESSAGE)));
    });
  }

  function inspectTrail(event) {
    const { player } = event;
    event.handled = true;
    if (searching.has(player)) return;
    const { x, y } = event.location;
    const stop = TRAIL_STOPS.findIndex((entry) => entry.id === event.objectId && entry.x === x && entry.y === y);
    if (quest.getStage(player) === STAGE_SOUL_FOUND && stop === TRAIL_STEPS - 1) {
      // rsprox.com ec0ac4a8 tick 4423, 58d96786 tick 1678, f9557f42 tick 15616 and 3191da84 tick 5582.
      if (player.getCombat().getAttacker()) player.sendMessage(UNDER_ATTACK_MESSAGE);
      return;
    }
    if (!isNextStop(player, stop)) return;
    const walkedUp = player.getMovementQueue().didMovePreviousCycle();
    afterArrival(api.core, player, () => {
      if (!searching.has(player) && isNextStop(player, stop)) searchTrail(player, stop, walkedUp);
    });
  }

  function isNextStop(player, stop) {
    return stop >= 0 && quest.getStage(player) === STAGE_TRACKING && trailProgress(player) === stop;
  }

  /** The search (TRAIL_SEARCH); a player who is gone, dead or moved by its end finds nothing. */
  function searchTrail(player, stop, walkedUp) {
    const sender = player.getPacketSender();
    const movement = player.getMovementQueue().reset().setBlockMovement(true);
    const generation = movement.getBlockMovementGeneration();
    const start = player.getLocation().clone();
    const area = player.getPrivateArea();
    searching.add(player);
    if (walkedUp) sender.sendVarbit(BUSY_VARBIT, 1);
    player.performAnimation(new api.core.Animation(TRAIL_SEARCH.animation));
    // Not keyed by the player: whatever cancels a player's tasks would leave them held.
    let ticks = 0;
    TaskManager.submit(new (class extends Task {
      execute() {
        ticks++;
        const here = player.isRegistered() && !player.isDyingReturn() && player.getHitpoints() > 0
          && player.getLocation().equals(start) && player.getPrivateArea() === area;
        if (here && ticks < TRAIL_SEARCH.ticks) {
          if (ticks === 1 && !walkedUp) sender.sendVarbit(BUSY_VARBIT, 1);
          return;
        }
        this.stop();
        searching.delete(player);
        if (movement.getBlockMovementGeneration() === generation) movement.setBlockMovement(false);
        if (here && isNextStop(player, stop)) findTrail(player, stop);
        sender.sendVarbit(BUSY_VARBIT, 0);
      }
    })(1));
  }

  function findTrail(player, stop) {
    const next = stop + 1;
    player.setAttribute(TRAIL_ATTRIBUTE, next);
    if (next < TRAIL_STEPS) {
      setTrailVarbits(player, next + 1);
      player.sendMessage(TRAIL_STOPS[stop].id === TRAIL_STUMP_ID ? STUMP_MESSAGE : PLANT_MESSAGE);
      return;
    }
    quest.setStage(player, STAGE_SOUL_FOUND);
    player.sendMessage(SOUL_MESSAGE);
    const soul = spawnSoul(player, soulTile(player));
    if (!soul) return;
    player.getPacketSender().sendVarbit(HINT_ARROW_VARBIT, HINT_ARROW_SOUL);
    player.getPacketSender().sendEntityHint(soul);
    // It turns on the player a tick later (c8df92f4 ticks 1434-1435 and the other five).
    TaskManager.submit(new CountdownTask(soul, 1, () => {
      const here = player.isRegistered() && !player.isDyingReturn() && player.getHitpoints() > 0;
      if (here && alive(soul) && trackedNpcs.get(player)?.get("trapped") === soul) soul.getCombat().attack(player);
    }));
  }

  /**
   * Where the soul jumps out. In all six recordings it is within two tiles of the player and beside them a step later,
   * attacking: 1283,3725 → 1283,3727 (c8df92f4) and 1284,3727 (ec0ac4a8), 1282,3727 → 1281,3727 (58d96786) and 1283,3729
   * (3191da84), 1281,3727 → 1282,3729 (f9557f42), 1280,3726 → 1281,3727 (521d9861). They do not show how live picks the
   * tile; ours is any that does the same, each as likely.
   */
  function soulTile(player) {
    const here = player.getLocation(), area = player.getPrivateArea();
    const { RegionManager, World } = api.core;
    const joined = (a, b) => [[a, b], [b, a]].every(([from, to]) =>
      RegionManager.canMove(from.x, from.y, to.x, to.y, here.getZ(), 1, 1, area));
    const near = ({ x, y }, steps) => steps.map(([dx, dy]) => ({ x: x + dx, y: y + dy })).filter((tile) => joined(tile, { x, y }));
    const sides = [[0, 1], [1, 0], [0, -1], [-1, 0]], around = [...sides, [1, 1], [1, -1], [-1, -1], [-1, 1]];
    const at = { x: here.getX(), y: here.getY() };
    const pick = (free) => {
      const tiles = new Map();
      for (const beside of near(at, sides).filter(free)) {
        for (const tile of [beside, ...near(beside, around).filter(free)]) {
          const across = Math.abs(tile.x - at.x), up = Math.abs(tile.y - at.y), away = Math.max(across, up);
          // From a corner an NPC steps along x (521d9861 tick 1384), so it is that side which must be free.
          const corner = across === 1 && up === 1 && beside.x !== at.x;
          if (away > 0 && away <= SOUL_REACH_TILES && !corner) tiles.set(`${tile.x},${tile.y}`, tile);
        }
      }
      return [...tiles.values()][Math.floor(Math.random() * tiles.size)];
    };
    const taken = ({ x, y }) => {
      const tile = new Location(x, y, here.getZ());
      return World.isNpcOccupyingTile(tile, null, 1, area) || World.isPlayerOccupyingTile(tile, null, 1, area);
    };
    return pick((tile) => !taken(tile)) ?? pick(() => true) ?? at;
  }

  /**
   * The player's soul. Everyone sees it, as another player's is seen in 69c9c9da099a4a46807693a128acd551 (tick 2923); only
   * its owner can fight it. When it is gone from the world the arrow goes, and dead, whoever or whatever killed it (a ring
   * of recoil and Vengeance give nobody the kill), it is freed.
   */
  function spawnSoul(player, { x, y }) {
    const standing = trackedNpcs.get(player)?.get("trapped");
    if (standing) return standing;
    const soul = ensureTracked(player, "trapped", { id: TRAPPED_SOUL_NPC_ID, x, y, z: 0, wanderRadius: 0 });
    if (soul) watchSoul(player, soul);
    return soul;
  }

  function watchSoul(player, soul) {
    const out = () => trackedNpcs.get(player)?.get("trapped") === soul;
    TaskManager.submit(new (class extends Task {
      execute() {
        if (out() && soul.isRegistered() && !api.core.World.getRemoveNPCQueue().includes(soul)) return;
        this.stop();
        if (out()) soulGone(player, soul);
      }
    })(1));
  }

  /** Watched again from here, after the death's own task, so that it is freed on the tick it leaves the world (c8df92f4 tick 1458). */
  function handleDeathAnimation({ npc }) {
    const owner = npc.getOwner?.();
    if (owner && trackedNpcs.get(owner)?.get("trapped") === npc) watchSoul(owner, npc);
  }

  function soulGone(player, soul) {
    removeTracked(player, "trapped");
    if (soul.getHitpoints() <= 0 && quest.getStage(player) === STAGE_SOUL_FOUND) quest.setStage(player, STAGE_SOUL_FREED);
    syncNpcs(player);
  }

  function usePageOnMemoirs(event) {
    const { player, usedItemId, usedWithItemId } = event;
    const pair = new Set([usedItemId, usedWithItemId]);
    if (!pair.has(DARK_DISPOSITION_ITEM_ID) || ![usedItemId, usedWithItemId].some((id) => MEMOIRS_ITEM_IDS.has(id))) return;
    if (pageAddedToMemoir(player)) return;
    event.handled = true;
    player.getInventory().deleteNumber(DARK_DISPOSITION_ITEM_ID, 1);
    player.setAttribute(MEMOIR_PAGE_ATTRIBUTE, 1);
    player.getPacketSender().sendVarbit(MEMOIR_ARC_TELEPORT_VARBIT, 1);
    // The Hosidius page's box (rsprox 241/911547 tick 134).
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      new ItemStatementDialogue(0, DARK_DISPOSITION_ITEM_ID, "You add an entry to Kharedst's Memoirs.")
    ));
  }

  function inspectRocks(event) {
    const { player } = event;
    event.handled = true;
    if (quest.getStage(player) !== STAGE_DEVICE) return;
    const target = DEVICE_ROCK_TILES[deviceLocation(player)];
    const location = event.location;
    if (location.x === target.x && location.y === target.y) {
      startTranscript(api, player, KAAL_XIL_DAR_NPC_ID, PAGE, "the-tasakaal-smashing-the-device");
      return;
    }
    const { DialogueChainBuilder, StatementDialogue } = api.core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, NO_DEVICE_MESSAGE)));
  }

  /**
   * door:toggle, before Doors opens the tower's pass-through gate: inside the copy, and once the souls are dealt
   * with, the door simply lets the player through. Outside at stage 4 it asks before building the copy.
   */
  function guardTowerDoor(request) {
    if (request.handled || !TOWER_DOOR_IDS.has(request.objectId) || !request.player) return;
    const { player } = request;
    if (Scenes.get(player)) return;
    const stage = quest.getStage(player);
    if (stage >= STAGE_SOULS_CLEARED) return;
    // A player saved inside the real tower at stage 4 (before it was instanced) walks out as usual.
    if (stage === STAGE_TOWER && player.getLocation().getX() < TOWER_DOOR_X) return;
    request.handled = true;
    if (stage === STAGE_TOWER) {
      if (atTowerDoor(player)) promptTowerEntry(player);
      return;
    }
    if (stage === STAGE_MORI_RETURNED) {
      // The Tower Mage beside the door answers (c8df92f4 ticks 717-731, 521d9861 ticks 656-671).
      api.emitCustomEvent("npc-dialogue:start", {
        player, npcId: TOWER_MAGE_NPC_ID, variant: ENTER_TOWER_VARIANT,
      });
      askedAtDoor.add(player);
      return;
    }
    player.sendMessage("The Tower of Magic is off limits.");
  }

  function climbTowerStairs(request) {
    if (request.handled || request.clickType !== 1) return;
    const up = TOWER_STAIRS_UP.has(request.objectId);
    if (!up && !TOWER_STAIRS_DOWN.has(request.objectId)) return;
    const { player } = request;
    request.handled = true;
    if (up && quest.getStage(player) === STAGE_TOWER) {
      refuseStairs(player);
      return;
    }
    // In the copy either staircase leads out to one real tile on the first floor, facing west, wherever the climb
    // starts (local 1002701 tick 14929, 1002734 tick 4653, 1002943 tick 1168; the real stairs keep the player's row).
    const leaving = up && Scenes.get(player);
    api.emitCustomEvent(up ? "ladders:climbUp" : "ladders:climbDown", {
      player, object: request.object, objectId: request.objectId,
      clickType: request.clickType, location: request.object.getLocation(),
      destination: leaving ? new Location(...TOWER_COPY_LANDING) : undefined,
      onArrival: leaving ? () => player.setPositionToFace(new Location(...TOWER_COPY_LANDING_FACE)) : undefined,
    });
  }

  function handleObjectInteraction(event) {
    if (event.clickType !== 1) return;
    const objectId = event.objectId;
    if (objectId === GRAVE_MULTILOC) {
      inspectGrave(event);
      return;
    }
    if (TRAIL_MULTILOC_IDS.has(objectId)) {
      inspectTrail(event);
      return;
    }
    if (ROCKS_MULTILOC_IDS.has(objectId)) inspectRocks(event);
  }

  // ==========================================================================
  // Deaths, login and journal
  // ==========================================================================

  function handleNpcDeath(event) {
    const player = event.killer?.isPlayer?.() ? event.killer : null;
    if (!player) return;
    if (!TORMENTED_SOUL_NPC_IDS.has(event.npcId) || quest.getStage(player) !== STAGE_TOWER) return;
    // Only the souls of the player's own copy count.
    const souls = Scenes.get(player)?.fight?.souls ?? [];
    if (event.npc && !souls.some((soul) => soul.npc === event.npc)) return;
    const killed = soulsKilled(player) + 1;
    player.setAttribute(SOULS_ATTRIBUTE, killed);
    if (killed >= SOUL_COUNT) quest.setStage(player, STAGE_SOULS_CLEARED);
  }

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>Thana, a citizen of Arceuus, died when the Dark Altar</str>",
        "<str>failed. I helped the Tasakaal free a trapped soul and they</str>",
        "<str>revealed a device was redirecting the Altar's power.</str>",
        "<str>I destroyed it and saved the people of Arceuus.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage <= 0) {
      return [
        "I can start this quest by speaking to <col=800000>Mori</col> in",
        "<col=800000>Arceuus</col>.",
        "",
        "I must have completed <col=800000>Client of Kourend</col> and",
        "have level 12 <col=800000>Hunter</col>.",
      ];
    }
    const lines = [
      "<str>Mori's friend Thana has died in Arceuus, something that</str>",
      "<str>should be impossible for her immortal people.</str>",
      "",
    ];
    if (stage === STAGE_STARTED) {
      lines.push("I should let <col=800000>Councillor Andrews</col> in",
        "<col=800000>Kourend Castle</col> know what has happened.");
    } else if (stage === STAGE_ANDREWS) {
      lines.push("<str>The Council won't help. I should tell Mori.</str>");
      lines.push("", "I should speak to <col=800000>Mori</col> again.");
    } else if (stage === STAGE_MORI_RETURNED) {
      lines.push("<str>The Council won't help.</str>");
      lines.push("", "Mori suggested speaking to <col=800000>Lord Arceuus</col>",
        "in the <col=800000>Tower of Magic</col>.");
    } else if (stage === STAGE_TOWER) {
      lines.push("I entered the <col=800000>Tower of Magic</col>. I should",
        "deal with the <col=800000>tormented souls</col> and head upstairs.");
    } else if (stage === STAGE_SOULS_CLEARED || stage === STAGE_ASTEROS) {
      lines.push("The tormented souls are dealt with. I should speak to",
        "<col=800000>Asteros Arceuus</col> upstairs.");
    } else if (stage === STAGE_TASAKAAL) {
      lines.push("Asteros asked me to find the <col=800000>Tasakaal</col> at",
        "<col=800000>Mount Karuulm</col>.");
    } else if (stage <= STAGE_GRAVE) {
      lines.push("The <col=800000>Tasakaal</col> will help Arceuus if I free a",
        "<col=800000>trapped soul</col> from a grave by the Battlefront.");
    } else if (stage === STAGE_TRACKING) {
      lines.push("I found tracks at the <col=800000>ancient grave</col>.",
        "I should follow them.");
    } else if (stage === STAGE_SOUL_FOUND) {
      lines.push("A <col=800000>trapped soul</col> jumped out of the plants.",
        "I should free it.");
    } else if (stage === STAGE_SOUL_FREED) {
      lines.push("I freed the trapped soul. I should return to the",
        "<col=800000>Tasakaal</col>.");
    } else if (stage === STAGE_DEVICE) {
      lines.push("The <col=800000>Tasakaal</col> found that a device is",
        "redirecting the <col=800000>Dark Altar's</col> power. I should",
        "find and destroy it.");
    } else {
      lines.push("I destroyed the device. I should tell <col=800000>Asteros</col>,",
        "then speak to <col=800000>Lord Trobin Arceuus</col>.");
    }
    return lines;
  }

  function grantReward(player) {
    const skills = player.getSkillManager();
    skills.addExperiences(Skill.HUNTER, 1500);
    skills.addExperiences(Skill.RUNECRAFTING, 500);
    giveReward(player, COINS_ITEM_ID, 2000);
  }

  function handleLogin({ player }) {
    syncNpcs(player);
    syncVarbits(player);
    refreshQuestList(player);
  }

  /** A soul killed and not yet gone counts, for a logout and a server stop. */
  function freeKilledSoul(player) {
    const soul = trackedNpcs.get(player)?.get("trapped");
    if (soul && !alive(soul)) soulGone(player, soul);
  }

  function handleLogout({ player }) {
    freeKilledSoul(player);
    clearNpcs(player);
  }

  function handleZoneEnter({ player }) {
    syncNpcs(player);
    syncTrobin(player); // a stage set elsewhere (a league, a command) sends no varbit but its own
  }

  function handleBootstrap({ player }) {
    syncVarbits(player);
  }

  api.persistAttribute(TRAIL_ATTRIBUTE);
  api.persistAttribute(SOULS_ATTRIBUTE);
  api.persistAttribute(DEVICE_ATTRIBUTE);
  api.persistAttribute(MEMOIR_PAGE_ATTRIBUTE);

  quest = registerQuest(api, {
    key: QUEST_KEY,
    name: "The Ascent of Arceuus",
    varpId: VARP_ARCEUUS_QUESTS,
    varbitId: VARBIT_STAGE,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 1,
    xpRewards: [
      { skillId: Skill.HUNTER.getIndex(), amount: 1500, label: "Hunter" },
      { skillId: Skill.RUNECRAFTING.getIndex(), amount: 500, label: "Runecraft" },
    ],
    rewardItemId: DARK_DISPOSITION_ITEM_ID,
    rewardText: REWARD_TEXT,
    scrollItemId: SCROLL_ITEM_ID,
    scrollItemZoom: SCROLL_ITEM_ZOOM,
    scrollItemPosition: SCROLL_ITEM_POSITION,
    completionJingleId: COMPLETION_JINGLE,
    completionJingleLengthMs: 9955,
    buildJournal,
    onReward: grantReward,
  });

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:line", handleDialogueLine);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:menu", handleDialogueMenu);
  api.onCustomEvent("quest:completed-scroll-closed", closeCompletedScroll);
  api.onCustomEvent("door:toggle", guardTowerDoor);
  api.onCustomEvent("player:bootstrap-complete", handleBootstrap);
  api.onCustomEvent("ladders:climb", climbTowerStairs);
  api.onObjectInteraction(handleObjectInteraction);
  ignoreInputWhenDue(api);
  api.onNpcDeathAnimation(handleDeathAnimation);
  api.onItemOnItem(usePageOnMemoirs);
  api.onNpcDeath(handleNpcDeath);
  api.onNpcInteraction("Lord Trobin Arceuus", { "Talk-to": talkToEntrancedTrobin });
  api.onZoneEnter(TOWER_ZONE, handleZoneEnter);
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
  settleAtShutdown(api, freeKilledSoul);
};
