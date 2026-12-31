/**
 * Priest in Peril (members).
 *
 * The words come from the "Priest in Peril" transcript page; this plugin supplies
 * the variant selector for King Roald and Drezel (both indexed), the prose-
 * condition answers, the start hook, the monuments, the well, the cell gate, the
 * coffin and the essence hand-in. The monument lines come from the wiki's
 * "Transcript:Monument" page, which the dialogue dump does not cover.
 *
 * Saved stages (quest.priest_in_peril.stage): 10 started, 20 guardian killed,
 * 30 told King Roald, 40 met Drezel, 43 cell unlocked, 46 vampyre sealed,
 * 50 asked to meet in the mausoleum, 55 repairing the barrier, 60 complete.
 * Live sends 60 on completion and 61 once Drezel blesses the player at the end of the same
 * conversation, which goes on when the scroll closes (AWAITING_BLESSING_ATTRIBUTE holds the gap).
 * The client sees OSRS's own varp 302 values (see wireValue); saves made before
 * 43/46/55 existed keep their meaning (an old 50 had the vampyre sealed).
 */
module.exports = function registerPriestInPerilQuest(api) {
  const {
    Skill, ItemIdentifiers, NpcIdentifiers, ObjectIdentifiers, Location,
    StatementDialogue, ItemStatementDialogue, DoubleItemStatementDialogue, DialogueChainBuilder,
    HitDamage, HitMask, Item, ItemDefinition,
    CombatType, CombatMethod, MeleeCombatMethod, MagicCombatMethod, CombatSpells, Projectile, Animation, Graphic, GraphicHeight,
    Sounds, Sound,
  } = api.core;
  const { registerQuest, startTranscript, startDialogue, refreshQuestList, completionScrollKey } = require("../QuestRuntime");
  const { afterArrival, ignoreInputWhenDue } = require("../../objects/ArriveDelay");
  const { createQuestScenes } = require("../QuestScenes");

  const QUEST_KEY = "priest_in_peril";
  const PAGE = "Priest in Peril";
  const DREZEL_PAGE = "Drezel";

  const KING_ROALD_NPC_IDS = new Set([
    NpcIdentifiers.KING_ROALD,
    NpcIdentifiers.KING_ROALD_3,
    NpcIdentifiers.KING_ROALD_5,
    NpcIdentifiers.KING_ROALD_6,
    NpcIdentifiers.KING_ROALD_7,
  ]);
  const SHIELD_OF_ARRAV_HAND_IN_STAGE = 4;
  const SHIELD_OF_ARRAV_COMPLETE_STAGE = 7;
  const SHIELD_OF_ARRAV_HAND_IN_ITEMS = [
    ItemIdentifiers.CERTIFICATE, ItemIdentifiers.BROKEN_SHIELD, ItemIdentifiers.BROKEN_SHIELD_2,
    ItemIdentifiers.HALF_CERTIFICATE, ItemIdentifiers.HALF_CERTIFICATE_2,
  ];
  /** Both Drezels (cell 9804, mausoleum 9805) resolve to 9636; their tile tells them apart. */
  const DREZEL_NPC_ID = NpcIdentifiers.DREZEL;
  /** The world guardian 3487 resolves to the attackable 7620 at varp 302 values 0-2. */
  const TEMPLE_GUARDIAN_NPC_IDS = new Set([NpcIdentifiers.TEMPLE_GUARDIAN, 3487]);
  /** The hooded level 30 Monk of Zamorak (3486, shown as 16273): the only one with the golden key. */
  const HOODED_MONK_NPC_IDS = new Set([NpcIdentifiers.MONK_OF_ZAMORAK_6, NpcIdentifiers.MONK_OF_ZAMORAK_17]);

  const VARP_PRIEST_IN_PERIL = 302;
  const STAGE_STARTED = 10;
  const STAGE_GUARDIAN_KILLED = 20;
  const STAGE_TOLD_KING_ROALD = 30;
  const STAGE_MET_DREZEL = 40;
  const STAGE_CELL_UNLOCKED = 43;
  const STAGE_VAMPYRE_SEALED = 46;
  const STAGE_MEET_IN_MAUSOLEUM = 50;
  const STAGE_REPAIRING_BARRIER = 55;
  const STAGE_COMPLETE = 60;

  /**
   * Varp 302 as live OSRS sends it (Quest Helper's PriestInPeril steps; the cache's
   * transforms key on the same values): 1 started, 2 agreed to kill the dog,
   * 3 dog killed, 4 King told, 5 met Drezel, 6 cell unlocked, 7 coffin sealed,
   * 8 meet in the mausoleum, 10-59 essence (10 plus what is handed in, and 59 with the last of it), 60 complete,
   * 61 blessed for Morytania. Recordings up to 2 November 2026 went to 60 with the last hand-in; the six since,
   * 8 November to 6 December, keep 59 until the quest is complete.
   * The guardian 3487 shows at 0-2, the cell Drezel at 4-8, the mausoleum Drezel at 8-61.
   */
  function wireValue(stage, player) {
    if (stage >= STAGE_COMPLETE) return awaitingBlessing(player) ? 60 : 61;
    if (stage >= STAGE_REPAIRING_BARRIER) return Math.min(LAST_ESSENCE_VALUE, 10 + essenceHandedIn(player));
    if (stage >= STAGE_MEET_IN_MAUSOLEUM) return 8;
    if (stage >= STAGE_VAMPYRE_SEALED) return 7;
    if (stage >= STAGE_CELL_UNLOCKED) return 6;
    if (stage >= STAGE_MET_DREZEL) return 5;
    if (stage >= STAGE_TOLD_KING_ROALD) return 4;
    if (stage >= STAGE_GUARDIAN_KILLED) return 3;
    if (stage >= STAGE_STARTED) return agreedToKillDog(player) ? 2 : 1;
    return 0;
  }

  const GOLDEN_KEY_ITEM_ID = ItemIdentifiers.GOLDEN_KEY;
  const IRON_KEY_ITEM_ID = ItemIdentifiers.IRON_KEY;
  const BUCKET_ITEM_ID = ItemIdentifiers.BUCKET;
  const BUCKET_OF_WATER_ITEM_ID = ItemIdentifiers.BUCKET_OF_WATER;
  const MURKY_WATER_ITEM_ID = ItemIdentifiers.MURKY_WATER;
  const BLESSED_WATER_ITEM_ID = ItemIdentifiers.BLESSED_WATER;
  const RUNE_ESSENCE_ITEM_ID = ItemIdentifiers.RUNE_ESSENCE;
  const PURE_ESSENCE_ITEM_ID = ItemIdentifiers.PURE_ESSENCE;
  const NOTED_ESSENCE_ITEM_IDS = [ItemIdentifiers.RUNE_ESSENCE_2, ItemIdentifiers.PURE_ESSENCE_2];
  const ESSENCE_REQUIRED = 50;
  /** Varp 302 once all the essence is handed in. */
  const LAST_ESSENCE_VALUE = 59;

  const START_HOOK = "quest:priest-in-peril:start";
  /** Transcript action that ends the "giving the last of the essence" branch. */
  const COMPLETE_ACTION_ID = "5wj46V";
  /** "You give Drezel some essence." message steps (last batch and partial ones). */
  const ESSENCE_MESSAGE_IDS = new Set(["4daSZa", "ViQ2ji"]);
  const FINAL_ESSENCE_VARIANT = "giving-drezel-the-last-of-the-essence";
  /** "You give Drezel some essence." in the final variant; a paid-in-full resume starts after it. */
  const FINAL_ESSENCE_MESSAGE_ID = "4daSZa";
  /** "Drezel inspects the water. He then says some sort of prayer." */
  const BLESSING_MESSAGE_ID = "feQ9cD";
  /** "Drezel blesses you, allowing you to pass through the barrier into Morytania." (both copies). */
  const PLAYER_BLESSING_MESSAGE_IDS = new Set(["R9VGgf", "ab5TxS"]);
  /** Drezel's post-quest "receive" step that hands back a lost Wolfbane. */
  const WOLFBANE_RETURN_ACTION_ID = "cb-Z4u";
  const WOLFBANE_ITEM_IDS = [ItemIdentifiers.WOLFBANE, ItemIdentifiers.WOLFBANE_2];
  /** The King's and Drezel's own pages both name their talk after this quest so. */
  const POST_QUEST_VARIANT = "standard-dialogue-after-priest-in-peril";
  /** Set at "Quest complete!" and cleared by Drezel's blessing: varp 302 shows 60 until then. */
  const AWAITING_BLESSING_ATTRIBUTE = "priest-in-peril:awaiting-blessing";
  const ESSENCE_REMAINING_BLANK = "[1-50]";
  /** Drezel's reply before the hand-in, on the transcript page only: in the recordings the essence box follows at once. */
  const UNRECORDED_HAND_IN_LINE = "Quickly, give them to me!";
  /** The player's words for a first batch, and for any after it. */
  const FIRST_ESSENCE_LINE = "I brought you some rune essence.";
  const MORE_ESSENCE_LINE = "I brought you some more essence.";
  const PARTIAL_ESSENCE_VARIANT = "repairing-the-barrier-bringing-drezel-essence";
  /** The question after the blessing: the transcript page's words, and live's. */
  const TRANSCRIPT_HELP_OPTION = "Do you know of anything I can do in Morytania?";
  const HELP_OPTION = "Is there anything else I can do to help you out?";
  /** The quest completion scroll (questscroll), its jingle, and how it shows the dagger. */
  const COMPLETION_SCROLL_GROUP = 153;
  const COMPLETION_JINGLE = 153;
  const SCROLL_ITEM_ZOOM = 400;
  const SCROLL_ITEM_POSITION = [76, 128];
  const ESSENCE_HANDED_ATTRIBUTE = "priest-in-peril:essence-handed-in";
  /** How many times Drezel has blessed water: his "first time" lines follow the first blessing. */
  const BLESSINGS_ATTRIBUTE = "priest-in-peril:blessings";
  /** Bit per monument item (MONUMENTS) whose golden souvenir has been swapped out. */
  const SOUVENIRS_ATTRIBUTE = "priest-in-peril:souvenirs";
  /**
   * priestperilevilmonk_dead: hides the hooded monk (3486) from a player who has had his key. Set with the drop; the
   * temple keeps only the lesser monks for them.
   */
  const VARBIT_LEADER_DEAD = 15615;
  const LEADER_DEAD_ATTRIBUTE = "priest-in-peril:leader-dead";
  /** Transcript message shown only below the recommended combat level. */
  const COMBAT_WARNING_STEP_ID = "gtY6Dq";
  const RECOMMENDED_COMBAT_LEVEL = 15;

  // The mausoleum trapdoors, closed and open: 1579/1581 north of the temple (over the
  // mausoleum ladder) and 3432/3433 inside the church. LocTeleports plays their captured
  // Open/Close swaps (loc-swaps.json), the church one's Climb-down and the mausoleum ladder.
  const NORTH_TRAPDOOR_IDS = new Set([ObjectIdentifiers.TRAPDOOR_4, ObjectIdentifiers.TRAPDOOR_6]);
  const NORTH_TRAPDOOR_OPEN_ID = ObjectIdentifiers.TRAPDOOR_6; // 1581
  const CHURCH_TRAPDOOR_IDS = new Set([ObjectIdentifiers.TRAPDOOR_12, ObjectIdentifiers.TRAPDOOR_13]);
  const LARGE_DOOR_IDS = new Set([
    ObjectIdentifiers.LARGE_DOOR_21, // 3489
    ObjectIdentifiers.LARGE_DOOR_22, // 3490
  ]);
  const CELL_GATE_ID = ObjectIdentifiers.CELL_GATE_7; // 3463 at 3415,3489,2
  /** The mausoleum's first gate, south of the ladder room (3444 at 3405,9895). */
  const MAUSOLEUM_GATE_ID = ObjectIdentifiers.GATE_70;
  const MAUSOLEUM_GATE_LOCATION = { x: 3405, y: 9895, z: 0 };
  /** Set once the golden key has opened the mausoleum gate: it no longer needs the key. */
  const MAUSOLEUM_GATE_UNLOCKED_ATTRIBUTE = "priest-in-peril:mausoleum-gate-unlocked";
  const COFFIN_ID = ObjectIdentifiers.COFFIN_7; // 3480 at 3413,3486,2
  const WELL_ID = ObjectIdentifiers.WELL_6; // 3485 at 3423,9890,0
  const MYSTERIOUS_VOICE_NPC_ID = 12240;
  /** The temple's ground floor (Quest Helper's temple zones). */
  const TEMPLE_GROUND_FLOOR = { minX: 3409, maxX: 3419, minY: 3483, maxY: 3494 };
  const DOOR_ANSWERED_ATTRIBUTE = "priest-in-peril:door-answered";

  /**
   * What the seven monuments around the well hold: the iron key and six golden items, always in this order around
   * MONUMENT_OBJECT_IDS. Which monument the key is on differs from player to player (see keyPlace). The words and
   * their line breaks are live's; `bit` is the item's own in SOUVENIRS_ATTRIBUTE.
   */
  const MONUMENTS = [
    { name: "key", key: true,
      study: "Saradomin is the<br>key that unlocks<br>the mysteries<br>of life." },
    { name: "tinderbox", items: [ItemIdentifiers.TINDERBOX], golden: ItemIdentifiers.GOLDEN_TINDERBOX, bit: 1 << 5,
      study: "Saradomin is the<br>spark that lights<br>the fire in<br>our hearts." },
    { name: "candle", items: [ItemIdentifiers.CANDLE, ItemIdentifiers.LIT_CANDLE], golden: ItemIdentifiers.GOLDEN_CANDLE,
      bit: 1 << 6, study: "Saradomin is the<br>light that shines<br>throughout<br>our lives." },
    { name: "pot", items: [ItemIdentifiers.POT], golden: ItemIdentifiers.GOLDEN_POT, bit: 1 << 0,
      study: "Saradomin is the<br>vessel that<br>keeps us safe<br>from harm." },
    { name: "hammer", items: [ItemIdentifiers.HAMMER], golden: ItemIdentifiers.GOLDEN_HAMMER, bit: 1 << 1,
      study: "Saradomin is the<br>hammer that<br>crushes evil<br>everywhere." },
    { name: "feather", items: [ItemIdentifiers.FEATHER], golden: ItemIdentifiers.GOLDEN_FEATHER, bit: 1 << 2,
      study: "Saradomin is the<br>delicate touch<br>that brushes us<br>with love." },
    { name: "needle", items: [ItemIdentifiers.NEEDLE], golden: ItemIdentifiers.GOLDEN_NEEDLE, bit: 1 << 3,
      study: "Saradomin is the<br>needle that binds<br>our lives<br>together." },
  ];
  /** The monuments themselves: west, north, east, south, north-east, south-east and north-west of the well. */
  const MONUMENT_OBJECT_IDS = [
    ObjectIdentifiers.MONUMENT, ObjectIdentifiers.MONUMENT_2, ObjectIdentifiers.MONUMENT_3, ObjectIdentifiers.MONUMENT_4,
    ObjectIdentifiers.MONUMENT_5, ObjectIdentifiers.MONUMENT_6, ObjectIdentifiers.MONUMENT_7,
  ];
  /** Which of MONUMENT_OBJECT_IDS holds the player's iron key; -1 until it is drawn. */
  const KEY_PLACE_ATTRIBUTE = "priest-in-peril:key-monument";
  /** The key swap plays human_opencupboard and the pick-up sound. */
  const KEY_SWAP_SEQ_ID = 538;
  const KEY_SWAP_SOUND_ID = 2582;

  const MONUMENT_WINDOW_GROUP_ID = 272;
  const MONUMENT_WINDOW_TEXT_UID = (MONUMENT_WINDOW_GROUP_ID << 16) | 7;
  const MONUMENT_WINDOW_ITEM_UID = (MONUMENT_WINDOW_GROUP_ID << 16) | 8;
  /** The emblem's zoom, passed in the count field. */
  const MONUMENT_WINDOW_ITEM_ZOOM = 250;

  const NORTH_TRAPDOOR_LOCATION = { x: 3405, y: 3507, z: 0 };
  const CHURCH_TRAPDOOR_LOCATION = { x: 3422, y: 3485, z: 0 };
  const CELL_GATE_LOCATION = { x: 3415, y: 3489, z: 2 };
  const COFFIN_LOCATION = { x: 3413, y: 3486, z: 2 };
  const WELL_LOCATION = { x: 3423, y: 9890, z: 0 };
  // Walkable tiles beside each trapdoor to route to first (the trapdoor itself
  // is ground decoration, so walkToObject cannot find a side to stand on).
  const NORTH_TRAPDOOR_APPROACH = { x: 3405, y: 3506, z: 0 };
  const CHURCH_TRAPDOOR_APPROACH = { x: 3421, y: 3485, z: 0 };
  /** rsprox.net #365 and #4288: Climb-down lands beside the ladder below. */
  const NORTH_TRAPDOOR_LANDING = new Location(3405, 9906, 0);
  /**
   * The lines the quest moves on with, by how they start: live changes varp 302 on the tick each is shown, so a talk
   * broken off before it is told again. [speaker, start of the line, from stage, to stage]
   */
  const STAGE_LINES = [
    ["King Roald", "Now you get back there and get this mess sorted out.", STAGE_GUARDIAN_KILLED, STAGE_TOLD_KING_ROALD],
    ["player", "Right. So", STAGE_TOLD_KING_ROALD, STAGE_MET_DREZEL],
    ["Drezel", "Excellent work, adventurer! Now, meet me down in the mausoleum.", STAGE_VAMPYRE_SEALED, STAGE_MEET_IN_MAUSOLEUM],
    ["Drezel", "Exactly. If you could bring me fifty essence", STAGE_MEET_IN_MAUSOLEUM, STAGE_REPAIRING_BARRIER],
  ];
  /** Set once the King has heard about the job at the temple while the dog was alive: he was warned. */
  const KING_WARNED_ATTRIBUTE = "priest-in-peril:king-warned";
  const KING_WARNED_VARIANT = "at-the-temple-talking-to-king-roald-after-accepting-to-kill-the-dog";
  const MEETING_VARIANT = "saving-drezel-and-the-world-meeting-drezel";
  const CELL_FIRST = /^First, we need to get me out of this cell\./;
  /**
   * Lines live words differently from the transcript page since its update between 2 and 8 November 2026, with the chat
   * animation they came with: [start of the page's line, live's line, animation, when].
   */
  const NEWER_LINES = [
    ["I tried to tell you it was a bit suspicious", "Well, it was a bit suspicious, but you told me to help Drezel!", 576,
      (player) => !player.getAttribute(KING_WARNED_ATTRIBUTE)],
    ["Ah, [player name]. Glad you made it.", "Ah, [player name]. Glad you made it. Things are worse than I feared down here. It seems those Zamorakians were able to kill the guardian of this place. There was nothing to stop their desecration.", 613],
    ["How bad is it?", "Ah... that's... not good. How bad is the damage?", 554],
    ["From what I can tell, those Zamorakians used some kind of potion", "From what I can tell, they used some kind of potion to pollute the Salve. With this being the source, it has already started to spread down the river.", 612],
  ];
  /** Meeting Drezel with a key already in hand: the lines of the meeting that change. */
  const MEETING_WITH_KEY = [
    [CELL_FIRST, [{ type: "line", speaker: "Drezel", text: "First, we need to get me out of this cell. The leader of those Zamorakians probably has the key.", expression: 589 }]],
    [/^So I need to go and find this key\./, [
      { player: "Yes, I think I might have it here.", expression: 567 },
      { type: "line", speaker: "Drezel", text: "Excellent work! However, that isn't our only problem.", expression: 588 },
      { player: "What do you mean?", expression: 554 },
    ]],
    [/^I'm afraid so\. When the Salve/, [{ type: "line", speaker: "Drezel", text: "When the Salve was first blessed, a small number of vampyres were left trapped on this side of it. They were heavily weakened, but still posed a dangerous threat.", expression: 591 }]],
    [/^Right\. So, I need to find the key/, [{ player: "Right. So I need to unlock your cell and do something about the vampyre. Got it.", expression: 589 }]],
  ];
  /** The voice's last line before the player agrees to deal with the dog. */
  const DOG_REQUEST_LINE = "Then please, deal with that dog for me.";
  const HOLY_BARRIER_LANDING = new Location(3423, 3485, 0);
  /** The knock on the temple's large door, and a key or a hand on a lock that stays shut (knock_knock, locked). */
  const KNOCK_SOUND_ID = 1735;
  const LOCKED_SOUND_ID = 2402;
  /** "You use the key to unlock the cell gate." plays this (capture 2026-11-02 tick 11429). */
  const CELL_UNLOCK_SOUND_ID = 2419;
  // Rev 241 capture 2026-11-02. Drezel's blessings (water tick 11453, the player tick 13629):
  // heal_casting on the player at height 120, Drezel's human_castentangle and synth 166.
  const BLESSING_GFX_ID = 84;
  const BLESSING_GFX_HEIGHT = 120;
  const BLESSING_SEQ_ID = 710;
  const BLESSING_SOUND_ID = 166;
  // Bucket on the well (tick 11068): the player's human_pickuptable and synth 2615.
  const WELL_FILL_SEQ_ID = 832;
  const WELL_FILL_SOUND_ID = 2615;
  // Blessed water on the coffin (tick 11568): throw_bucketofwater, priestperil_coffin_spell on
  // both coffin tiles 34 cycles on, and synth 1733 30 cycles on.
  const COFFIN_POUR_SEQ_ID = 1077;
  const COFFIN_SPELL_GFX_ID = 272;
  const COFFIN_SPELL_GFX_DELAY = 34;
  const COFFIN_SPELL_TILES = [new Location(3413, 3486, 2), new Location(3413, 3487, 2)];
  const COFFIN_POUR_SOUND_ID = 1733;
  const COFFIN_POUR_SOUND_DELAY = 30;
  /**
   * The message steps live shows in a box: `statement` (messagebox 229) or the item it pictures (objectbox 193), with
   * the sound that comes with it. Recordings and ticks are in docs/quests/priest-in-peril/README.md. The knock before
   * the quest, "Doesn't seem like anyone's home." and the knock before the dog is dead are in none of them and follow
   * the recorded knocks (inferred). Drezel's essence box pictures what he is given (essenceBox).
   */
  const MESSAGE_BOXES = new Map([
    ["ch9R1D", { statement: true, sound: KNOCK_SOUND_ID }],
    ["I8itCC", { statement: true }],
    ["VZ0aSK", { statement: true, sound: KNOCK_SOUND_ID }],
    ["tLDqL4", { statement: true, sound: KNOCK_SOUND_ID }],
    ["dpW3H0", { statement: true, sound: KNOCK_SOUND_ID }],
    ["pPDIGQ", { statement: true }], // "You hear someone moving around..."
    ["GdAlnf", { statement: true, sound: LOCKED_SOUND_ID }], // "The gate is securely locked."
    ["mzretB", { items: [GOLDEN_KEY_ITEM_ID], sound: LOCKED_SOUND_ID }], // the golden key on the cell gate
    ["TtVTbz", { items: [IRON_KEY_ITEM_ID] }], // "You use the key to unlock the cell gate."
    ["q27ghK", { statement: true }], // looking down the well
    ["0VsEMK", { items: [MURKY_WATER_ITEM_ID] }], // "You fill the bucket from the well."
    ["feQ9cD", { items: [BLESSED_WATER_ITEM_ID] }], // Drezel's prayer over the water
    ["Xf1JK6", { items: [BLESSED_WATER_ITEM_ID] }], // "You pour the blessed water over the coffin..."
    ["R9VGgf", { statement: true }], // Drezel's blessing
    ["ab5TxS", { statement: true }],
  ]);
  /**
   * The quest's own varbits in varp 5662 that move with these boxes (b63de824 ticks 658 to 1278; five later recordings agree)
   * and with three later steps (ticks in docs/quests/priest-in-peril/README.md). No NPC or loc in the cache reads them.
   * priestperilevilmonk_hunt: 1 from the King's warning, 2 from meeting Drezel until his cell is unlocked, then 1 again.
   * The others are set once and stay.
   */
  const VARBIT_MONK_HUNT = 15614;
  const VARBIT_TRIED_GOLDEN_KEY = 15616; // priestperil_tried_fake_key: the golden key on the cell gate
  const VARBIT_SALVE_DIALOGUE = 15618; // priestperil_salve_dialogue: Drezel's prayer over the water
  const TRIED_GOLDEN_KEY_ATTRIBUTE = "priest-in-peril:tried-golden-key";
  const VARBIT_RETURNED_TO_VOICES = 15613; // priestperil_returned_to_fake_drezel: the voices told of the dog's death
  const RETURNED_TO_VOICES_ATTRIBUTE = "priest-in-peril:returned-to-voices";
  const VARBIT_ENDING_DIALOGUE = 15617; // priestperil_ending_dialogue: Drezel offers his dagger
  const DAGGER_OFFERED_ATTRIBUTE = "priest-in-peril:dagger-offered";
  const VARBIT_ALL_ESSENCE = 16799; // priestperil_all_essence_delivered: with the last of it
  /** The lines that set one of them, by how they start: [start of the line, its attribute]. */
  const VARBIT_LINES = [
    ["Okay... I guess I'd better go and let the King know.", RETURNED_TO_VOICES_ATTRIBUTE],
    ["For now though, please take this dagger.", DAGGER_OFFERED_ATTRIBUTE],
  ];
  /** Drezel's cell spawn is on the temple's top floor; the mausoleum one is underground. */
  const MAUSOLEUM_MIN_Y = 9000;

  /**
   * The dog's fight: a player who has agreed to it climbs down into a copy of the mausoleum of their own, with a guardian
   * made for it at 3405,9900. Climbing up, walking out or teleporting leaves it; the next climb down makes a new one.
   */
  const FIGHT_SCENE = "temple-guardian";
  const FIGHT_COPY = { sourceChunk: [424, 1235], size: [7, 5] };
  const FIGHT_BOUNDS = [[3392, 3447, 9880, 9919, 0]];
  const FIGHT_GUARDIAN_ID = 3487;
  const FIGHT_GUARDIAN_TILE = [3405, 9900, 0];
  const FIGHT_GUARDIAN_WANDER = 3;
  const FIGHT_LANDING = [3405, 9906, 0];
  const FIGHT_EXIT = [3405, 3506, 0];
  const FIGHT_EXIT_ATTRIBUTE = "priest-in-peril:fight-exit";
  const MAUSOLEUM_LADDER_ID = ObjectIdentifiers.LADDER_216; // 17385
  const MAUSOLEUM_LADDER_TILE = { x: 3405, y: 9907, z: 0 };
  /** The mausoleum's ladder room, where the guardian roams (north of gate 3444). */
  const GUARDIAN_ROOM = new api.core.Boundary(3398, 3412, 9896, 9910, 0);

  let quest;

  const held = (player, itemId, amount = 1) =>
    player.getInventory().getAmount(itemId) >= amount;

  function agreedToKillDog(player) {
    return Boolean(player.getAttribute(DOOR_ANSWERED_ATTRIBUTE));
  }

  function essenceCount(player) {
    return (
      player.getInventory().getAmount(RUNE_ESSENCE_ITEM_ID) +
      player.getInventory().getAmount(PURE_ESSENCE_ITEM_ID)
    );
  }

  /** Hand-ins are banked: 50 unnoted essence do not fit in one inventory. */
  function essenceHandedIn(player) {
    return Number(player.getAttribute(ESSENCE_HANDED_ATTRIBUTE)) || 0;
  }

  /** Takes only what is still owed, so a full inventory never overpays. */
  function giveEssenceToDrezel(player) {
    let owed = ESSENCE_REQUIRED - essenceHandedIn(player);
    for (const itemId of [RUNE_ESSENCE_ITEM_ID, PURE_ESSENCE_ITEM_ID]) {
      const amount = Math.min(owed, player.getInventory().getAmount(itemId));
      if (amount > 0) {
        player.getInventory().deleteNumber(itemId, amount);
        owed -= amount;
      }
    }
    player.setAttribute(ESSENCE_HANDED_ATTRIBUTE, ESSENCE_REQUIRED - owed);
    // The essence still owed is part of the varp (60 minus it).
    if (quest.getStage(player) === STAGE_REPAIRING_BARRIER) quest.setStage(player, STAGE_REPAIRING_BARRIER);
  }

  function sameTile(location, tile) {
    return Boolean(location) && location.x === tile.x && location.y === tile.y && (location.z ?? 0) === tile.z;
  }

  function adjacentTo(location, tile) {
    return Math.max(Math.abs(location.x - tile.x), Math.abs(location.y - tile.y)) <= 1;
  }

  function inMausoleum(npc) {
    return (npc?.getLocation?.()?.getY?.() ?? 0) >= MAUSOLEUM_MIN_Y;
  }

  function showStatement(player, text) {
    StatementDialogue.send(player, text);
  }

  function showMonumentWindow(player, monument) {
    player.getPacketSender()
      .sendInterface(MONUMENT_WINDOW_GROUP_ID)
      .sendString(monument.study, MONUMENT_WINDOW_TEXT_UID)
      .sendItemOnInterfaces(MONUMENT_WINDOW_ITEM_UID,
        monument.key ? IRON_KEY_ITEM_ID : monument.golden, MONUMENT_WINDOW_ITEM_ZOOM);
  }

  function showItemStatement(player, itemId, text) {
    player.getDialogueManager().startDialogues(
      new DialogueChainBuilder().add(new ItemStatementDialogue(0, itemId, text))
    );
  }

  function showSwap(player, givenItemId, takenItemId, text) {
    player.getDialogueManager().startDialogues(
      new DialogueChainBuilder().add(new DoubleItemStatementDialogue(0, givenItemId, takenItemId, text))
    );
  }

  function sayAsPlayer(player, line) {
    startDialogue(api, player, { npcId: DREZEL_NPC_ID }, [{ player: [line] }]);
  }

  function playPage(player, variant, npcId = DREZEL_NPC_ID) {
    return startTranscript(api, player, npcId, PAGE, variant);
  }

  /**
   * The trapdoors are ground decoration (shape 22): walkToObject cannot find a
   * side to stand on, so the click never reaches the interaction hooks. Route to
   * a walkable tile beside one first; an adjacent click stands still.
   */
  function handleTrapdoorRoute(event) {
    const objectLocation = event.object?.getLocation?.();
    if (NORTH_TRAPDOOR_IDS.has(event.objectId) && sameTile(objectLocation, NORTH_TRAPDOOR_LOCATION)) {
      event.destination = adjacentTo(event.sourceLocation, NORTH_TRAPDOOR_LOCATION)
        ? { ...event.sourceLocation }
        : { ...NORTH_TRAPDOOR_APPROACH };
      return;
    }
    if (CHURCH_TRAPDOOR_IDS.has(event.objectId) && sameTile(objectLocation, CHURCH_TRAPDOOR_LOCATION)) {
      event.destination = adjacentTo(event.sourceLocation, CHURCH_TRAPDOOR_LOCATION)
        ? { ...event.sourceLocation }
        : { ...CHURCH_TRAPDOOR_APPROACH };
    }
  }

  // The journal as rsprox.com b63de824bdba4e69aa92d65753388aa8 (normal world) opened it, line by line.
  const JOURNAL = require("../data/priest-in-peril-journal.json");
  /** The journal's font (p12_full) and width in pixels: every recorded line fits it and none leaves room for a word more. */
  const JOURNAL_FONT_ID = 495;
  const JOURNAL_WIDTH = 350;
  const BLUE = "<col=000080>";
  const RED = "<col=800000>";

  const struck = (...paragraphs) => paragraphs.flatMap((name) => JOURNAL.done[name].map((line) => `<str>${line}`));

  /** Ours: `text` with *names* in red, for a stage the recording does not show. */
  const ours = (text) => api.core.ChatTextLayout.colouredLines(
    BLUE + text.replace(/\*([^*]+)\*/g, `${RED}$1${BLUE}`), JOURNAL_WIDTH, JOURNAL_FONT_ID);

  /** "He needs 50 Essence in total.", then "He still needs 26 Essence.". */
  function essenceLines(owed) {
    const needs = owed >= ESSENCE_REQUIRED ? `needs *${owed} Essence* in total.` : `still needs *${owed} Essence*.`;
    return [...JOURNAL.now.essence, ...ours(`to bring *Drezel* some *Rune Essence*. He ${needs}`)];
  }

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage < STAGE_STARTED) return ["I can start this quest by speaking to", "<col=800000>King Roald</col> in Varrock Palace."];
    if (stage >= STAGE_COMPLETE) {
      const past = struck("sent", "dog", "king", "drezel", "vampyre");
      return awaitingBlessing(player)
        ? [...past, ...struck("restored"), "", "<col=ff0000>QUEST COMPLETE!", "", ...JOURNAL.now.unblessed]
        : [...past, ...struck("blessed"), "", "<col=ff0000>QUEST COMPLETE!"];
    }
    if (stage >= STAGE_REPAIRING_BARRIER) {
      return [...struck("sent", "dog", "king", "drezel", "vampyre"), ...essenceLines(ESSENCE_REQUIRED - essenceHandedIn(player))];
    }
    if (stage >= STAGE_MEET_IN_MAUSOLEUM) return [...struck("sent", "dog", "king", "drezel", "vampyre"), ...JOURNAL.now.sealed];
    if (stage >= STAGE_VAMPYRE_SEALED) {
      return [...struck("sent", "dog", "king", "drezel", "vampyre"), ...ours("I should talk to *Drezel* again.")];
    }
    if (stage >= STAGE_CELL_UNLOCKED) {
      return [...struck("sent", "dog", "king", "drezel"), ...(held(player, MURKY_WATER_ITEM_ID) ? JOURNAL.now.murkyWater
        : ours("I unlocked *Drezel's* cell. *Drezel* can bless water from the *River Salve* to deal with the *Vampyre* in the *Coffin*."))];
    }
    if (stage >= STAGE_MET_DREZEL) {
      return [...struck("sent", "dog", "king"), ...(held(player, GOLDEN_KEY_ITEM_ID) ? JOURNAL.now.goldenKey
        : ours("I found *Drezel* imprisoned at the top of the temple. I need to find the *Key* to his cell and deal with the *Vampyre* in the *Coffin*."))];
    }
    if (stage >= STAGE_TOLD_KING_ROALD) return [...struck("sent", "dog"), ...JOURNAL.now.king];
    if (stage >= STAGE_GUARDIAN_KILLED) return [...struck("sent"), ...JOURNAL.now.dog];
    return agreedToKillDog(player) ? [...struck("sent"), ...JOURNAL.now.voice] : JOURNAL.now.sent;
  }

  function grantReward(player) {
    player.getSkillManager().addExperiences(Skill.PRAYER, 1406);
  }

  function kingRoaldVariant(stage, player) {
    // Yield only when Shield of Arrav has a hand-in conversation to claim.
    const shieldStage = Number(player.getAttribute("quest.shield_of_arrav.stage")) || 0;
    if (shieldStage >= SHIELD_OF_ARRAV_HAND_IN_STAGE && shieldStage < SHIELD_OF_ARRAV_COMPLETE_STAGE
      && SHIELD_OF_ARRAV_HAND_IN_ITEMS.some((id) => held(player, id))) return null;
    if (stage >= STAGE_COMPLETE) {
      return { page: "King Roald", variant: POST_QUEST_VARIANT };
    }
    if (stage >= STAGE_MEET_IN_MAUSOLEUM) {
      return "after-drezel-is-freed-and-the-vampyre-is-sealed-talking-to-king-roald-again";
    }
    if (stage >= STAGE_CELL_UNLOCKED) return "talking-to-drezel-with-the-iron-key-updating-king-roald";
    if (stage >= STAGE_MET_DREZEL) return "saving-drezel-and-the-world-updating-king-roald";
    if (stage >= STAGE_TOLD_KING_ROALD) return "you-killed-a-dog-talking-to-him-again";
    if (stage >= STAGE_GUARDIAN_KILLED) return "you-killed-a-dog-talking-to-king-roald-about-the-now-dead-dog";
    if (stage >= STAGE_STARTED) {
      return agreedToKillDog(player)
        ? KING_WARNED_VARIANT
        : "starting-the-quest-talking-to-king-roald-again";
    }
    return "starting-the-quest";
  }

  /** The Drezel in the mausoleum takes the essence once the vampyre is sealed. */
  function mausoleumDrezelVariant(stage, player) {
    if (stage >= STAGE_COMPLETE) {
      // A later Myreque quest owns his post-quest conversation now.
      const laterDone = ["taste_of_hope", "sins_of_the_father", "the_blood_moon_rises"].some((key) => {
        const done = { player, key, complete: false };
        api.emitCustomEvent("quest:is-complete", done);
        return done.complete === true;
      });
      return laterDone ? null : { page: DREZEL_PAGE, variant: POST_QUEST_VARIANT };
    }
    if (stage >= STAGE_REPAIRING_BARRIER) {
      // Paid in full: talkToPaidMausoleumDrezel resumes after the hand-in.
      if (essenceAllHandedIn(player)) return FINAL_ESSENCE_VARIANT;
      if (essenceCount(player) > 0) {
        return essenceHandedIn(player) + essenceCount(player) >= ESSENCE_REQUIRED
          ? FINAL_ESSENCE_VARIANT
          : PARTIAL_ESSENCE_VARIANT;
      }
      if (NOTED_ESSENCE_ITEM_IDS.some((itemId) => held(player, itemId))) {
        return "repairing-the-barrier-bringing-drezel-noted-essence";
      }
      return essenceHandedIn(player) > 0
        ? "repairing-the-barrier-talking-to-drezel-again-2"
        : "repairing-the-barrier-talking-to-drezel-again";
    }
    if (stage >= STAGE_MEET_IN_MAUSOLEUM) return "repairing-the-barrier";
    return null;
  }

  /** The Drezel in the cell: the key, the blessing, the coffin and the move downstairs. */
  function cellDrezelVariant(stage, player) {
    if (stage >= STAGE_MEET_IN_MAUSOLEUM) {
      return "after-drezel-is-freed-and-the-vampyre-is-sealed-talking-to-drezel-again";
    }
    if (stage >= STAGE_VAMPYRE_SEALED) return "after-drezel-is-freed-and-the-vampyre-is-sealed";
    // Without blessed water, talkToUnlockedDrezel already played his conversation.
    if (stage >= STAGE_CELL_UNLOCKED) return "talking-to-drezel-with-the-iron-key-talking-to-drezel-with-blessed-water";
    if (stage >= STAGE_MET_DREZEL) {
      if (held(player, IRON_KEY_ITEM_ID)) return "talking-to-drezel-with-the-iron-key";
      if (held(player, GOLDEN_KEY_ITEM_ID)) return "saving-drezel-and-the-world-talking-to-drezel-with-the-golden-key";
      if (held(player, MURKY_WATER_ITEM_ID)) {
        return "saving-drezel-and-the-world-talking-to-drezel-with-murky-water-before-unlocking-the-cell";
      }
      return "saving-drezel-and-the-world-talking-to-drezel-again";
    }
    return MEETING_VARIANT;
  }

  /** Moves the quest on as one of STAGE_LINES is shown. */
  function advanceOnLine(event) {
    const { player, step } = event;
    if (event.playing?.page !== PAGE) return;
    const words = step.player ?? step.text ?? "";
    const line = STAGE_LINES.find(([speaker, start, from]) => speaker === (step.player ? "player" : step.speaker)
      && words.startsWith(start) && quest.getStage(player) === from);
    const warned = event.playing.variant === KING_WARNED_VARIANT && words === "But-";
    if (!line && !warned) return;
    const before = event.before;
    event.before = () => {
      before?.();
      if (warned) player.setAttribute(KING_WARNED_ATTRIBUTE, true);
      if (line && quest.getStage(player) === line[2]) quest.setStage(player, line[3]);
    };
  }

  /** Live's newer words for NEWER_LINES. */
  function speakNewerLines(event) {
    if (event.playing?.page !== PAGE) return;
    const words = event.step.player ?? event.step.text ?? "";
    const line = NEWER_LINES.find(([start, , , when]) => words.startsWith(start) && (when?.(event.player) ?? true));
    if (line) [, event.text, event.expression] = line;
  }

  /**
   * The meeting: "What do we do?" is said aloud, and with a key in hand Drezel's plan starts from it (MEETING_WITH_KEY).
   * The page's second answer only jumps into the first one's talk, so it is written out here.
   */
  function meetingSteps(steps, player) {
    const at = steps.findIndex((step) => step.type === "choice");
    const [warriors, plan] = steps[at]?.options ?? [];
    if (!warriors || !plan) return steps;
    const hasKey = held(player, GOLDEN_KEY_ITEM_ID) || held(player, IRON_KEY_ITEM_ID);
    const words = hasKey
      ? warriors.steps.flatMap((step) => MEETING_WITH_KEY.find(([line]) => line.test(step.player ?? step.text ?? ""))?.[1] ?? [step])
      : warriors.steps;
    const first = words.findIndex((step) => CELL_FIRST.test(step.text ?? ""));
    return [...steps.slice(0, at), { ...steps[at], options: [
      { ...warriors, steps: words },
      { ...plan, steps: [{ player: plan.text, expression: 554 }, ...words.slice(first)] },
    ] }, ...steps.slice(at + 1)];
  }

  /** Drezel's Talk-to for the meeting, as the cell gate's Open plays it. */
  function talkToMeetDrezel(event) {
    const { player, npc, npcId, clickType } = event;
    const stage = quest.getStage(player);
    if (event.handled || npcId !== DREZEL_NPC_ID || clickType !== 1 || inMausoleum(npc)) return;
    if (stage < STAGE_TOLD_KING_ROALD || stage >= STAGE_MET_DREZEL) return;
    event.handled = playMeeting(player, npc);
  }

  function playMeeting(player, npc = null) {
    return startTranscript(api, player, DREZEL_NPC_ID, PAGE, MEETING_VARIANT, (steps) => meetingSteps(steps, player), npc);
  }

  const UNLOCK_VARIANT = "talking-to-drezel-with-the-iron-key-unlocking-drezel-s-cell";
  /** The unlock message opens the variant; the player says "The key fit the lock!" again each time. */
  const UNLOCK_OPENING_STEPS = 1;

  function needsUnlockedTalk(player) {
    return quest.getStage(player) === STAGE_CELL_UNLOCKED
      && (held(player, MURKY_WATER_ITEM_ID) || !held(player, BLESSED_WATER_ITEM_ID));
  }

  /**
   * Talking to Drezel in his unlocked cell replays the unlocking conversation after
   * its "You use the key..." opening: the murky-water branch blesses it, the other
   * asks for water from the Salve. The transcript runtime cannot slice a variant, so
   * this claims the Talk-to before it (onNpcInteraction runs ahead of the runtime).
   */
  function talkToUnlockedDrezel(event) {
    const { player, npc, npcId, clickType } = event;
    if (npcId !== DREZEL_NPC_ID || clickType !== 1 || inMausoleum(npc) || !needsUnlockedTalk(player)) return;
    event.handled = startTranscript(api, player, DREZEL_NPC_ID, PAGE, UNLOCK_VARIANT,
      (steps) => steps.slice(UNLOCK_OPENING_STEPS), npc);
  }

  function essenceAllHandedIn(player) {
    return quest.getStage(player) === STAGE_REPAIRING_BARRIER && essenceHandedIn(player) >= ESSENCE_REQUIRED;
  }

  /**
   * All 50 essence handed in but the conversation was cut before "Quest complete!":
   * nothing more is owed, so resume the final conversation after the hand-in instead
   * of asking for "0 more" or replaying "You give Drezel some essence".
   */
  function talkToPaidMausoleumDrezel(event) {
    const { player, npc, npcId, clickType } = event;
    if (npcId !== DREZEL_NPC_ID || clickType !== 1 || !inMausoleum(npc) || !essenceAllHandedIn(player)) return;
    event.handled = startTranscript(api, player, DREZEL_NPC_ID, PAGE, FINAL_ESSENCE_VARIANT,
      (steps) => steps.slice(steps.findIndex((step) => step?.id === FINAL_ESSENCE_MESSAGE_ID) + 1), npc);
  }

  /**
   * Complete but walked off before the blessing (varp 302 still 60): talking to the mausoleum Drezel
   * resumes the final conversation after "Quest complete!" (rsprox.com f1af1a45 tick 1894).
   */
  function talkToUnblessedDrezel(event) {
    const { player, npc, npcId, clickType } = event;
    if (npcId !== DREZEL_NPC_ID || clickType !== 1 || !inMausoleum(npc)) return;
    if (!quest.isComplete(player) || !awaitingBlessing(player)) return;
    event.handled = playAfterCompletion(player, npc);
  }

  const LOST_DAGGER_LINE = "I've lost my wolfbane dagger.";
  const HEIRLOOM_LINE = "It's a family heirloom after all!";
  /** "If the player has lost their wolfbane dagger:" on Drezel's page. */
  const LOST_DAGGER_STEP_ID = "pepn_m";
  /**
   * The dagger's return as rsprox.net 365 plays it (t4930-4933): the player asks once, where the page has it again after
   * the dagger, Drezel's "Yes, I know!" has a comma and his last sentence is a box of its own. The heads are put on these
   * lines alone: the page's next talk, In Aid of the Myreque's lost library key, also ends with "Thanks for that!".
   */
  function returnDaggerSteps(page) {
    return page.map((step) => step.id === LOST_DAGGER_STEP_ID ? { ...step, steps: speakDaggerSteps(step.steps) } : step);
  }

  function speakDaggerSteps(steps) {
    return steps.flatMap((step, index) => {
      if (step.steps) return [{ ...step, steps: speakDaggerSteps(step.steps) }];
      if (step.player === LOST_DAGGER_LINE && steps[index - 1]?.id === WOLFBANE_RETURN_ACTION_ID) return [];
      if (!step.npc?.endsWith(` ${HEIRLOOM_LINE}`)) return [withDaggerHead(step)];
      const returned = step.npc.slice(0, -HEIRLOOM_LINE.length - 1).replace(/^Yes I know!/, "Yes, I know!");
      return [withDaggerHead({ ...step, npc: returned }), withDaggerHead({ npc: HEIRLOOM_LINE })];
    });
  }

  function withDaggerHead(step) {
    const expression = CHATHEADS.lostDagger.player[step.player] ?? CHATHEADS.lostDagger.npc[step.npc];
    return expression === undefined ? step : { ...step, expression };
  }

  /**
   * Drezel's post-quest page (Transcript:Drezel) opens with "If the player has lost their
   * wolfbane dagger:", but once the quest is done Nature Spirit's variants answer his Talk-to.
   * Ours (entry point): with the dagger lost, the Talk-to plays his page, whose lost-dagger
   * branch comes first, so it can be had back before, during and after Nature Spirit.
   */
  function talkToDrezelLostWolfbane(event) {
    const { player, npc, npcId, clickType } = event;
    if (event.handled || npcId !== DREZEL_NPC_ID || clickType !== 1) return;
    if (!quest.isComplete(player) || awaitingBlessing(player) || ownsWolfbane(player)) return;
    event.handled = startTranscript(api, player, DREZEL_NPC_ID, DREZEL_PAGE, POST_QUEST_VARIANT,
      returnDaggerSteps, npc);
  }

  /** Which transcript variant the speaker plays. */
  function selectVariant({ npcId, npc, player }) {
    const stage = quest.getStage(player);
    if (KING_ROALD_NPC_IDS.has(npcId)) return kingRoaldVariant(stage, player);
    if (npcId !== DREZEL_NPC_ID) return null;
    if (inMausoleum(npc)) return mausoleumDrezelVariant(stage, player);
    if (stage >= STAGE_COMPLETE) return null;
    return cellDrezelVariant(stage, player);
  }

  /** Answer the page's prose conditions. */
  function answerCondition({ player, npcId, text }) {
    const value = String(text).toLowerCase();
    if (value.includes("attempts to use magic spells on the guardian")) return true;
    if (value.includes("doesn't have murky water")) return !held(player, MURKY_WATER_ITEM_ID);
    if (value.includes("has murky water")) return held(player, MURKY_WATER_ITEM_ID);
    // Asked right after the blessing message, so the blessing just given counts.
    if (value.includes("first time blessing water")) return blessings(player) <= 1;
    if (npcId !== DREZEL_NPC_ID || !quest.isComplete(player)) return null;
    // Drezel's post-quest page opens with these (see talkToDrezelLostWolfbane).
    if (value.includes("has lost their wolfbane dagger")) return !ownsWolfbane(player);
    if (value.includes("inventory isn't full")) return !player.getInventory().isFull();
    if (value.includes("inventory is full")) return player.getInventory().isFull();
    return null;
  }

  function handleStartHook({ player, npcId, hook }) {
    if (!KING_ROALD_NPC_IDS.has(npcId) || hook !== START_HOOK) return;
    if (quest.getStage(player) < STAGE_STARTED) quest.setStage(player, STAGE_STARTED);
  }

  /** Drezel blesses every bucket of murky water the player carries. */
  function blessWater(player, npc) {
    const inventory = player.getInventory();
    const amount = inventory.getAmount(MURKY_WATER_ITEM_ID);
    if (amount <= 0) return;
    inventory.deleteNumber(MURKY_WATER_ITEM_ID, amount);
    inventory.adds(BLESSED_WATER_ITEM_ID, amount);
    player.setAttribute(BLESSINGS_ATTRIBUTE, blessings(player) + 1);
    sendQuestVarbits(player);
    playBlessing(player, npc);
  }

  /** Drezel's prayer, for the water and for the player alike (see BLESSING_GFX_ID). */
  function playBlessing(player, npc) {
    player.performGraphic(new Graphic(BLESSING_GFX_ID, 0, BLESSING_GFX_HEIGHT));
    npc?.performAnimation?.(new Animation(BLESSING_SEQ_ID));
    Sounds.sendSound(player, new Sound(BLESSING_SOUND_ID, 1, 0, 0));
  }

  function awaitingBlessing(player) {
    return player.getAttribute(AWAITING_BLESSING_ATTRIBUTE) === true;
  }

  /** "Drezel blesses you...": varp 302 goes from 60 to 61 (capture 2026-11-02 tick 13629). */
  function blessPlayer(player, npc) {
    if (!quest.isComplete(player) || !awaitingBlessing(player)) return;
    player.setAttribute(AWAITING_BLESSING_ATTRIBUTE, false);
    player.getPacketSender().sendConfig(VARP_PRIEST_IN_PERIL, wireValue(quest.getStage(player), player));
    playBlessing(player, npc);
  }

  /** Wolfbane anywhere the player keeps it: inventory, worn or banked. */
  function ownsWolfbane(player) {
    return api.core.Bank.owns(player, WOLFBANE_ITEM_IDS);
  }

  function blessings(player) {
    return Number(player.getAttribute(BLESSINGS_ATTRIBUTE)) || 0;
  }

  /** Shows a message step in the box live has for it (MESSAGE_BOXES). */
  function showRecordedBox(event) {
    if (event.kind !== "message" || event.handled) return;
    const box = ESSENCE_MESSAGE_IDS.has(event.stepId) ? essenceBox(event.player) : MESSAGE_BOXES.get(event.stepId);
    if (!box) return;
    event.box = box.statement ? { statement: true } : { items: box.items };
    if (box.sound) Sounds.sendSound(event.player, new Sound(box.sound, 1, 0, 0));
  }

  function monkHunt(stage) {
    if (stage < STAGE_TOLD_KING_ROALD) return 0;
    return stage >= STAGE_MET_DREZEL && stage < STAGE_CELL_UNLOCKED ? 2 : 1;
  }

  /**
   * Saves from before this know the prayer by their blessings, or by the coffin the blessed water sealed, and the essence
   * and the dagger by the completed quest. Nothing in them tells whether the player went back to the voices.
   */
  function sendQuestVarbits(player) {
    const stage = quest.getStage(player);
    player.getPacketSender()
      .sendVarbit(VARBIT_MONK_HUNT, monkHunt(stage))
      .sendVarbit(VARBIT_TRIED_GOLDEN_KEY, player.getAttribute(TRIED_GOLDEN_KEY_ATTRIBUTE) === true ? 1 : 0)
      .sendVarbit(VARBIT_SALVE_DIALOGUE, blessings(player) > 0 || stage >= STAGE_VAMPYRE_SEALED ? 1 : 0)
      .sendVarbit(VARBIT_RETURNED_TO_VOICES, player.getAttribute(RETURNED_TO_VOICES_ATTRIBUTE) === true ? 1 : 0)
      .sendVarbit(VARBIT_ENDING_DIALOGUE, player.getAttribute(DAGGER_OFFERED_ATTRIBUTE) === true || stage >= STAGE_COMPLETE ? 1 : 0)
      .sendVarbit(VARBIT_ALL_ESSENCE, essenceHandedIn(player) >= ESSENCE_REQUIRED || stage >= STAGE_COMPLETE ? 1 : 0);
  }

  function handleStageChanged({ player, key }) {
    if (key === quest.key) sendQuestVarbits(player);
  }

  /** Sets the varbit of one of VARBIT_LINES as the line is shown. */
  function setVarbitOnLine(event) {
    if (event.playing?.page !== PAGE) return;
    const words = event.step.player ?? event.step.text ?? "";
    const line = VARBIT_LINES.find(([start]) => words.startsWith(start));
    if (!line) return;
    const { player, before } = event;
    event.before = () => {
      before?.();
      player.setAttribute(line[1], true);
      sendQuestVarbits(player);
    };
  }

  /** The recordings hand in pure essence and show it; rune essence shows itself (inferred). */
  function essenceBox(player) {
    return { items: [held(player, RUNE_ESSENCE_ITEM_ID) ? RUNE_ESSENCE_ITEM_ID : PURE_ESSENCE_ITEM_ID] };
  }

  /** The transcript's blessing, hand-in and "Quest complete!" steps. */
  function handleAction(event) {
    const { player, npcId, stepId, kind } = event;
    // The wiki guards the warning below combat 15 but the parsed message is
    // unconditional; drop it for everyone who meets the recommendation.
    if (kind === "message" && stepId === COMBAT_WARNING_STEP_ID) {
      if (player.getSkillManager().getCombatLevel() >= RECOMMENDED_COMBAT_LEVEL) event.handled = true;
      return;
    }
    if (npcId !== DREZEL_NPC_ID) return;
    if (kind === "message" && stepId === BLESSING_MESSAGE_ID) {
      if (quest.getStage(player) === STAGE_CELL_UNLOCKED) blessWater(player, event.npc);
      return;
    }
    if (kind === "message" && PLAYER_BLESSING_MESSAGE_IDS.has(stepId)) {
      blessPlayer(player, event.npc);
      return;
    }
    if (stepId === WOLFBANE_RETURN_ACTION_ID) {
      if (quest.isComplete(player) && !ownsWolfbane(player) && !player.getInventory().isFull()) {
        player.getInventory().adds(ItemIdentifiers.WOLFBANE, 1);
      }
      event.handled = true;
      return;
    }
    if (kind === "message" && ESSENCE_MESSAGE_IDS.has(stepId)) {
      // Fire only on the message emission, not the generic action one.
      if (quest.getStage(player) === STAGE_REPAIRING_BARRIER) giveEssenceToDrezel(player);
      return;
    }
    if (stepId !== COMPLETE_ACTION_ID) return;
    if (quest.getStage(player) === STAGE_REPAIRING_BARRIER && essenceHandedIn(player) >= ESSENCE_REQUIRED) {
      // Set first, so completing sends 60; the blessing a few lines on sends 61.
      player.setAttribute(AWAITING_BLESSING_ATTRIBUTE, true);
      // The chat closes for the scroll, and the talk goes on once that is closed (resumeAfterScroll).
      afterScroll.set(player, { npc: event.npc, at: player.getLocation().clone() });
      event.handled = true;
      event.end = true;
      quest.complete(player);
    }
  }

  /** Players whose completion scroll is up, with the Drezel they were talking to and where they stood. */
  const afterScroll = new WeakMap();
  /** Players whose own IF_CLOSE is closing that scroll. */
  const closingScroll = new WeakSet();

  /**
   * "So can I pass through that barrier now?" comes on the tick the player closes the scroll. A player who left, or
   * closed it by walking off, picks the talk up again at Drezel (talkToUnblessedDrezel).
   */
  function resumeAfterScroll({ player }) {
    const talk = afterScroll.get(player);
    if (!talk || completionScrollKey(player) !== QUEST_KEY) return;
    afterScroll.delete(player);
    if (!awaitingBlessing(player) || !player.isRegistered() || player.isDyingReturn() || player.isTeleportingReturn()
      || !player.getLocation().equals(talk.at)) return;
    playAfterCompletion(player, talk.npc);
  }

  /** IF_CLOSE, which the scroll's button sends as well (quest:completed-scroll-closed); a walk closes it with neither. */
  function closeScroll({ player }) {
    if (afterScroll.has(player) && player.getInterfaceId() === COMPLETION_SCROLL_GROUP) closingScroll.add(player);
  }

  function scrollClosed(event) {
    if (event.interfaceId === COMPLETION_SCROLL_GROUP && closingScroll.delete(event.player)) resumeAfterScroll(event);
  }

  function playAfterCompletion(player, npc) {
    return startTranscript(api, player, DREZEL_NPC_ID, PAGE, FINAL_ESSENCE_VARIANT,
      (steps) => steps.slice(steps.findIndex((step) => step?.id === COMPLETE_ACTION_ID) + 1), npc);
  }

  /** The hand-in's words as recorded, on the quest's own page only. */
  function speakHandIn(event) {
    if (event.playing?.page !== PAGE) return;
    if (event.text === UNRECORDED_HAND_IN_LINE) event.skip = true;
    else if (event.text === FIRST_ESSENCE_LINE && event.playing.variant === PARTIAL_ESSENCE_VARIANT
      && essenceHandedIn(event.player) > 0) event.text = MORE_ESSENCE_LINE;
  }

  /** Live's words for the last menu's first option; what it leads to is in no public recording read. */
  function nameHelpOption(menu) {
    if (menu.npcId !== DREZEL_NPC_ID || !Array.isArray(menu.options)) return;
    if (!menu.options.some((option) => option.text === TRANSCRIPT_HELP_OPTION)) return;
    menu.options = menu.options.map((option) => option.text === TRANSCRIPT_HELP_OPTION ? { ...option, text: HELP_OPTION } : option);
  }

  /** Essence used on Drezel is handed in without a word from the player. */
  function useEssenceOnDrezel(event) {
    const { player, target: npc, itemId } = event;
    if (event.npcId !== DREZEL_NPC_ID || !inMausoleum(npc)) return;
    if (itemId !== RUNE_ESSENCE_ITEM_ID && itemId !== PURE_ESSENCE_ITEM_ID) return;
    if (quest.getStage(player) !== STAGE_REPAIRING_BARRIER || essenceAllHandedIn(player)) return;
    event.handled = startTranscript(api, player, DREZEL_NPC_ID, PAGE, mausoleumDrezelVariant(STAGE_REPAIRING_BARRIER, player),
      (steps) => steps.slice(steps.findIndex((step) => ESSENCE_MESSAGE_IDS.has(step?.id))), npc);
  }

  /** Fill Drezel's "[1-50] more" blank with the essence still owed. */
  function fillEssenceLine(event) {
    if (event.npcId !== DREZEL_NPC_ID || typeof event.text !== "string") return;
    if (!event.text.includes(ESSENCE_REMAINING_BLANK)) return;
    const remaining = Math.max(0, ESSENCE_REQUIRED - essenceHandedIn(event.player));
    event.text = event.text.replace(ESSENCE_REMAINING_BLANK, String(remaining));
  }

  /** Killing the temple guardian, once the monks asked for it, advances the quest. */
  function handleGuardianDeath({ killer, npcId }) {
    if (!killer || !TEMPLE_GUARDIAN_NPC_IDS.has(npcId)) return;
    if (quest.getStage(killer) !== STAGE_STARTED || !agreedToKillDog(killer)) return;
    quest.setStage(killer, STAGE_GUARDIAN_KILLED);
  }

  const Fights = createQuestScenes(api, { recoveryAttribute: FIGHT_EXIT_ATTRIBUTE });
  const FIGHT_RULES = {
    canTeleport: () => null, // as anywhere else
    npcAggression: () => null,
    canAttack: (attacker, target, method) => guardianAttack(attacker, target, method),
  };

  function openFight(player) {
    const scene = Fights.open(player, FIGHT_SCENE, FIGHT_BOUNDS, FIGHT_RULES,
      { instance: FIGHT_COPY, at: FIGHT_LANDING, exit: FIGHT_EXIT });
    Fights.actor(scene, FIGHT_GUARDIAN_ID, FIGHT_GUARDIAN_TILE, undefined, { wanderRadius: FIGHT_GUARDIAN_WANDER });
  }

  function facesGuardian(player) {
    return quest.getStage(player) === STAGE_STARTED && agreedToKillDog(player);
  }

  /** The copy's own ladder; the real one is LocTeleports'. */
  function claimFightLadder(request) {
    const { player } = request;
    if (request.handled || request.objectId !== MAUSOLEUM_LADDER_ID || !Fights.get(player)) return;
    if (!sameTile(Fights.toSource(player, request.object.getLocation()), MAUSOLEUM_LADDER_TILE)) return;
    api.emitCustomEvent("ladders:climbUp", { player, destination: new Location(...FIGHT_EXIT), arriveDelay: true });
    request.handled = true;
  }

  /**
   * The hooded monk drops the golden key from the King's warning until the player has it. The generated drop table lists it as a 1/1 tertiary without a quest
   * condition, which NpcDrops skips, so the quest drops it.
   */
  function handleHoodedMonkDeath({ killer, npc, npcId, location }) {
    if (!killer || !HOODED_MONK_NPC_IDS.has(npcId) || !location) return;
    const stage = quest.getStage(killer);
    if (stage < STAGE_TOLD_KING_ROALD || stage >= STAGE_VAMPYRE_SEALED) return;
    // One key each: ours for a player who got a key back from the ground or a grave, or hit him while he was hidden.
    if (leaderGone(killer) || ownsTempleKey(killer)) {
      settleLeader(killer);
      return;
    }
    api.getItemOnGroundManager().registerLocation(killer, new Item(GOLDEN_KEY_ITEM_ID, 1),
      new Location(location.x, location.y, location.z), npc?.getPrivateArea?.());
    // Live tells the killer about the untradeable drop (rev 241 capture, 2026-11-02).
    killer.sendMessage("<col=ef1020>Untradeable drop: Golden key</col>");
    killer.setAttribute(LEADER_DEAD_ATTRIBUTE, true);
    showLeader(killer);
  }

  /** The golden key or the iron key it is swapped for: carried or banked. */
  function ownsTempleKey(player) {
    return api.core.Bank.owns(player, [GOLDEN_KEY_ITEM_ID, IRON_KEY_ITEM_ID]);
  }

  /** Gone for a player who has had his key, and for good once the cell is unlocked. */
  function leaderGone(player) {
    return player.getAttribute(LEADER_DEAD_ATTRIBUTE) === true || quest.getStage(player) >= STAGE_CELL_UNLOCKED;
  }

  function showLeader(player) {
    player.getPacketSender().sendVarbit(VARBIT_LEADER_DEAD, leaderGone(player) ? 1 : 0);
  }

  /**
   * On logging in and at the temple door: a player who has a key has had his, also in a save from before he was hidden,
   * and one who has lost both finds him again. The Wiki (Monk of Zamorak (Paterdomus)): "After killing the level 30
   * hooded monk for the golden key, he will not respawn unless the player loses the key." Where and when he is back is
   * ours; no public recording read shows it.
   */
  function settleLeader(player) {
    if (quest.getStage(player) < STAGE_CELL_UNLOCKED) player.setAttribute(LEADER_DEAD_ATTRIBUTE, ownsTempleKey(player));
    showLeader(player);
  }

  /**
   * The temple's Monks of Zamorak punch every 4 ticks and now and then cast a spell instead
   * (eight public recordings, 16 October to 6 December 2026). All three cast Weaken, Confuse and Curse; only the
   * hooded one (3486) also casts Fire Bolt. Cast animation, projectile, launch and end cycle, the cast
   * (92) and impact (124) graphic heights and the landing tick are the captured ones: every
   * cast was from the next tile, Weaken ending at cycle 60 and landing 2 ticks after the cast,
   * Confuse, Curse and Fire Bolt ending at 90 and landing after 3. Their attack range is 1, so
   * no other distance occurs.
   * A splash, and a landed Weaken/Confuse/Curse, show no hitsplat, as live; a landed Fire Bolt
   * hits, up to the Wiki infobox's max hit of 5 (one captured hit, 4).
   * A landed Weaken/Confuse/Curse drains 5% of the level plus 1 (strength 63 -> 59, 28 -> 26,
   * attack 27 -> 25, defence 1 -> 0 in the captures) and says "You feel weakened.". The
   * floor-plus-one split of that rule could not be told from a ceiling in the data.
   * Not from the captures: the cast share (the captured share of swings, a small sample),
   * an even pick between a monk's spells, and leaving an already lowered skill alone
   * (every captured drain was from a full level; the standard curses' rule).
   */
  // Sequence, projectile and graphic ids as captured (the cache's names in the comments).
  const SEQ_CAST_WEAKEN = 11426; // human_castweaken_walkmerge
  const SEQ_CAST_CONFUSE = 11424; // human_castconfuse_walkmerge
  const SEQ_CAST_CURSE = 11428; // human_castcurse_walkmerge
  const SEQ_CAST_STRIKE = 9144; // human_caststrike_walkmerge
  const PROJ_WEAKEN = 106; // weaken_travel
  const PROJ_CONFUSE = 103; // confuse_travel
  const PROJ_CURSE = 109; // curse_travel
  const PROJ_FIRE_BOLT = 127; // firebolt_travel
  const GFX_WEAKEN_CAST = 105; // weaken_casting
  const GFX_WEAKEN_IMPACT = 107; // weaken_impact
  const GFX_CONFUSE_CAST = 102; // confuse_casting
  const GFX_CONFUSE_IMPACT = 104; // confuse_impact
  const GFX_CURSE_CAST = 108; // curse_casting
  const GFX_CURSE_IMPACT = 110; // curse_impact
  const GFX_FIRE_BOLT_CAST = 126; // firebolt_casting
  const GFX_FIRE_BOLT_IMPACT = 128; // firebolt_impact
  /** Monk of Zamorak (Paterdomus) infobox: one max hit, 5, for all three monks. */
  const MONK_MAX_HIT = 5;
  const MONK_SPELL_DEFS = {
    weaken: { base: () => CombatSpells.WEAKEN, anim: SEQ_CAST_WEAKEN, projectile: PROJ_WEAKEN, launch: 44, end: 60,
      cast: GFX_WEAKEN_CAST, impact: GFX_WEAKEN_IMPACT, skill: Skill.STRENGTH },
    confuse: { base: () => CombatSpells.CONFUSE, anim: SEQ_CAST_CONFUSE, projectile: PROJ_CONFUSE, launch: 61, end: 90,
      cast: GFX_CONFUSE_CAST, impact: GFX_CONFUSE_IMPACT, skill: Skill.ATTACK },
    curse: { base: () => CombatSpells.CURSE, anim: SEQ_CAST_CURSE, projectile: PROJ_CURSE, launch: 51, end: 90,
      cast: GFX_CURSE_CAST, impact: GFX_CURSE_IMPACT, skill: Skill.DEFENCE },
    firebolt: { base: () => CombatSpells.FIRE_BOLT, anim: SEQ_CAST_STRIKE, projectile: PROJ_FIRE_BOLT, launch: 51, end: 90,
      cast: GFX_FIRE_BOLT_CAST, impact: GFX_FIRE_BOLT_IMPACT, skill: null },
  };

  /**
   * Per monk (3484/3485/3486, and the 16271-16273 variants the world shows): spells and the share of swings that are
   * casts, as counted in the recordings (13 of 76, 11 of 64 and 7 of 11).
   */
  const CURSES = ["weaken", "confuse", "curse"];
  const MONK_CASTERS = new Map([
    [NpcIdentifiers.MONK_OF_ZAMORAK_4, { spells: CURSES, chance: 13 / 76 }],
    [NpcIdentifiers.MONK_OF_ZAMORAK_5, { spells: CURSES, chance: 11 / 64 }],
    [NpcIdentifiers.MONK_OF_ZAMORAK_6, { spells: [...CURSES, "firebolt"], chance: 7 / 11 }],
    [NpcIdentifiers.MONK_OF_ZAMORAK_15, { spells: CURSES, chance: 13 / 76 }],
    [NpcIdentifiers.MONK_OF_ZAMORAK_16, { spells: CURSES, chance: 11 / 64 }],
    [NpcIdentifiers.MONK_OF_ZAMORAK_17, { spells: [...CURSES, "firebolt"], chance: 7 / 11 }],
  ]);
  const monkSpellCache = new Map();

  function drainWeakened(target, skill) {
    if (!skill || !target?.isPlayer?.()) return;
    const skills = target.getSkillManager();
    const current = skills.getCurrentLevel(skill);
    // Not captured (see above): like the standard curses, a lowered skill is left alone.
    if (current < skills.getMaxLevel(skill)) return;
    skills.setCurrentLevelCombat(skill, Math.max(0, current - (Math.floor(current * 0.05) + 1)));
    skills.updateSkill(skill);
    target.sendMessage("You feel weakened.");
  }

  function monkSpell(name) {
    if (monkSpellCache.has(name)) return monkSpellCache.get(name);
    const def = MONK_SPELL_DEFS[name];
    const spell = Object.create(def.base());
    spell.castAnimation = () => new Animation(def.anim);
    spell.startGraphic = () => new Graphic(def.cast, GraphicHeight.SPELL_CAST);
    spell.endGraphic = () => new Graphic(def.impact, GraphicHeight.SURGE_IMPACT);
    spell.castProjectile = (source, target) => Projectile.createProjectile(source, target, def.projectile, def.launch,
      def.end, 43, 31);
    // The hit lands on the first tick after the projectile ends (60 -> 2 ticks, 90 -> 3).
    spell.hitDelay = () => Projectile.ticksToLand(def.end);
    if (def.skill) spell.spellEffect = (_source, target) => drainWeakened(target, def.skill);
    else spell.maximumHit = () => MONK_MAX_HIT;
    spell.__monkEffectOnly = !!def.skill;
    monkSpellCache.set(name, spell);
    return spell;
  }

  class MonkOfZamorakCombat extends CombatMethod {
    constructor() {
      super();
      this.melee = new MeleeCombatMethod();
      this.magic = new MagicCombatMethod();
      this.active = this.melee;
    }
    type() { return this.active.type(); }
    start(npc, target) {
      const caster = MONK_CASTERS.get(npc.getId()) ?? MONK_CASTERS.get(npc.getRealId?.());
      if (caster && Math.random() < caster.chance) {
        npc.getCombat().setCastSpell(monkSpell(caster.spells[Math.floor(Math.random() * caster.spells.length)]));
        this.active = this.magic;
      } else {
        this.active = this.melee;
      }
      this.active.start(npc, target);
    }
    hits(npc, target) {
      const hits = this.active.hits(npc, target);
      if (this.active !== this.magic) return hits;
      const spell = npc.getCombat().getSelectedSpell();
      // Live shows no splat for a splash, nor for a curse, which works on landing instead.
      for (const hit of hits) if (!hit.isAccurate() || spell?.__monkEffectOnly) hit.withoutHitsplat();
      return hits;
    }
    handleAfterHitEffects(hit) { this.active.handleAfterHitEffects(hit); }
    finished(npc, target) {
      this.active.finished(npc, target);
      npc.getCombat().setCastSpell(null);
    }
    // They close in to punch range; every captured cast was from the next tile.
    attackDistance() { return 1; }
    attackSpeed(npc) { return this.melee.attackSpeed(npc); }
  }

  /**
   * The open north trapdoor's Climb-down, as captured (rsprox.net #365, #4288): the
   * message and the floor animation, then the tile beside the mausoleum ladder. The
   * capture sync left this one to the quest, so Ladders would only guess from the map.
   * On the way to the dog there is no message, and the landing is in the player's own copy.
   */
  function claimNorthTrapdoorClimb(request) {
    if (request.handled || request.objectId !== NORTH_TRAPDOOR_OPEN_ID) return;
    const location = request.object?.getLocation?.();
    if (!location || location.getX() !== NORTH_TRAPDOOR_LOCATION.x || location.getY() !== NORTH_TRAPDOOR_LOCATION.y) return;
    const { player } = request;
    const fight = facesGuardian(player);
    if (!fight) player.getPacketSender().sendTypedMessage(api.core.ChatType.SPAM, "You climb down through the trapdoor...");
    api.emitCustomEvent("ladders:climbDown", {
      player, destination: NORTH_TRAPDOOR_LANDING.clone(), onArrival: fight ? () => openFight(player) : undefined,
    });
    request.handled = true;
  }

  function handleHolyBarrier({ player, objectId }) {
    if (objectId !== ObjectIdentifiers.HOLY_BARRIER) return false;
    if (!quest.isComplete(player)) {
      const stage = quest.getStage(player);
      if (stage >= STAGE_MEET_IN_MAUSOLEUM) {
        playPage(player, "after-drezel-is-freed-and-the-vampyre-is-sealed-attempting-to-pass-the-holy-barrier-before-securing-the-barrier");
      } else {
        player.sendMessage("You need to complete Priest in Peril before passing through this barrier.");
      }
      return true;
    }
    player.moveTo(HOLY_BARRIER_LANDING.clone());
    // rsprox: a spam line in every recording (226/01637.txt:36515, 237/01108.txt:95706, ...).
    player.getPacketSender().sendTypedMessage(api.core.ChatType.SPAM, "You pass through the holy barrier.");
    return true;
  }

  /**
   * Knocking the large door: the Mysterious Voice asks about the dog before the
   * kill and thanks the player after it. Once the King has been told, and for anyone
   * inside, the doors open: Doors swings them, walks the player through and shuts
   * them two ticks later, as captured (its PASS_THROUGH_GATES).
   */
  function handleLargeDoor(request) {
    if (!LARGE_DOOR_IDS.has(request.objectId)) return;
    const { player } = request;
    settleLeader(player);
    const stage = quest.getStage(player);
    if (stage >= STAGE_TOLD_KING_ROALD || inTemple(player)) return;
    if (stage < STAGE_STARTED) {
      startTranscript(api, player, MYSTERIOUS_VOICE_NPC_ID, PAGE, "pre-quest-at-the-temple-before-starting-the-quest");
      request.handled = true;
      return;
    }
    const variant = stage >= STAGE_GUARDIAN_KILLED
      ? "you-killed-a-dog-letting-the-monks-know-you-did-the-deed"
      : agreedToKillDog(player)
        ? "at-the-temple-knocking-on-the-door-after-accepting-to-kill-the-dog"
        : "at-the-temple";
    if (startTranscript(api, player, MYSTERIOUS_VOICE_NPC_ID, PAGE, variant)) request.handled = true;
  }

  function inTemple(player) {
    const location = player.getLocation();
    return location.getZ() === 0
      && location.getX() >= TEMPLE_GROUND_FLOOR.minX && location.getX() <= TEMPLE_GROUND_FLOOR.maxX
      && location.getY() >= TEMPLE_GROUND_FLOOR.minY && location.getY() <= TEMPLE_GROUND_FLOOR.maxY;
  }

  /**
   * The two voices behind the door wear monks' chat heads (rev 241 captures, 2026-11-02): the
   * guard "Mysterious Voice" shows 3484's head, "Mysterious Voice 2" (who calls himself Drevil)
   * shows 3486's. The names already come from the transcript's speakers.
   */
  const VOICE_HEADS = new Map([
    ["Mysterious Voice", NpcIdentifiers.MONK_OF_ZAMORAK_4],
    ["Mysterious Voice 2", NpcIdentifiers.MONK_OF_ZAMORAK_6],
  ]);

  // The chat animation live sends with each line, by speaker and words, from the public recordings listed in
  // docs/quests/priest-in-peril/README.md. Two lines live changed between 2 and 8 November 2026 have the newer head. A
  // line repeated in a talk none of them shows gets the same head there (inferred). `afterQuest`: the King's page,
  // which this plugin plays once the quest is done. `lostDagger`: Drezel's return of the dagger (see returnDaggerSteps).
  const CHATHEADS = require("../data/priest-in-peril-chatheads.json");

  /**
   * Only on the quest's own page and in the King's talk after it: Drezel, the King and the player say the same words with
   * other heads elsewhere. The dagger's return carries its heads itself (returnDaggerSteps).
   */
  function animateHead(event) {
    const { playing, step } = event;
    if (!playing || event.expression !== undefined) return;
    const isPlayer = typeof step.player === "string";
    if (playing.page === PAGE) {
      event.expression = isPlayer ? CHATHEADS.player[step.player] : CHATHEADS[step.speaker]?.[step.text];
    } else if (playing.variant === POST_QUEST_VARIANT) {
      const heads = CHATHEADS.afterQuest[playing.page];
      event.expression = isPlayer ? heads?.player[step.player] : heads?.npc[step.npc];
    }
  }

  function showVoiceHeads(event) {
    if (event.npcId !== MYSTERIOUS_VOICE_NPC_ID || event.speakerId != null) return;
    const head = VOICE_HEADS.get(event.step?.speaker);
    if (head != null) event.speakerId = head;
  }

  /**
   * The player agrees to deal with the dog once past the voice's request, the end of
   * the "King Roald sent me" branch; the other answers turn the player away. That is
   * varp 302 value 2, which shows the guardian.
   */
  function agreeToKillDog(event) {
    const { player, npcId, text } = event;
    if (npcId !== MYSTERIOUS_VOICE_NPC_ID || text !== DOG_REQUEST_LINE) return;
    if (quest.getStage(player) !== STAGE_STARTED || agreedToKillDog(player)) return;
    const after = event.after;
    event.after = () => {
      after?.();
      player.setAttribute(DOOR_ANSWERED_ATTRIBUTE, true);
      quest.setStage(player, STAGE_STARTED);
    };
  }

  /**
   * The mausoleum's first gate is "securely locked" until the hooded monk's golden key
   * opens it; after that first time it needs no key (Wiki, Golden key). The monument
   * side always opens, so nobody is shut in, and so does every later stage.
   */
  function handleMausoleumGate(request) {
    if (request.handled || request.objectId !== MAUSOLEUM_GATE_ID) return;
    const { player } = request;
    const place = request.object?.getLocation?.();
    // The fight's copy has the gate too.
    const location = place && Fights.toSource(player, place);
    if (!location || location.getX() !== MAUSOLEUM_GATE_LOCATION.x || location.getY() !== MAUSOLEUM_GATE_LOCATION.y) return;
    if (quest.getStage(player) >= STAGE_CELL_UNLOCKED || player.getAttribute(MAUSOLEUM_GATE_UNLOCKED_ATTRIBUTE)) return;
    if (Fights.toSource(player).getY() < MAUSOLEUM_GATE_LOCATION.y) return;
    if (held(player, GOLDEN_KEY_ITEM_ID)) {
      player.setAttribute(MAUSOLEUM_GATE_UNLOCKED_ATTRIBUTE, true);
      return;
    }
    playPage(player, "pre-quest-attempting-to-open-the-gate");
    request.handled = true;
  }

  /** Doors swings the unlocked gate open, walks the player across and shuts it (PASS_THROUGH_GATES). */
  function passCellGate(player, object) {
    if (object) api.emitCustomEvent("door:open", { player, object, handled: false });
  }

  /**
   * Live leaves the player outside the cell: the gate is only unlocked, and the iron key is
   * used up (capture 2026-11-02 tick 11429 clears its inventory slot).
   */
  function unlockCellGate(player) {
    player.getInventory().deleteNumber(IRON_KEY_ITEM_ID, 1);
    quest.setStage(player, STAGE_CELL_UNLOCKED);
    showLeader(player);
    Sounds.sendSound(player, new Sound(CELL_UNLOCK_SOUND_ID, 1, 0, 0));
    playPage(player, UNLOCK_VARIANT);
  }

  /**
   * The cell gate. Locked, its Open talks to Drezel through it (capture 2026-11-02 tick 11168: the
   * meeting starts there, with no Talk-to); with the iron key held it unlocks the gate instead
   * (tick 11429). Once unlocked it opens and shuts like a door.
   */
  function openCellGate(event) {
    const { player, objectId, location, object } = event;
    if (objectId !== CELL_GATE_ID || !sameTile(location, CELL_GATE_LOCATION)) return false;
    const stage = quest.getStage(player);
    if (stage >= STAGE_CELL_UNLOCKED) {
      passCellGate(player, object);
    } else if (stage >= STAGE_MET_DREZEL && held(player, IRON_KEY_ITEM_ID)) {
      unlockCellGate(player);
    } else if (stage >= STAGE_MET_DREZEL) {
      playPage(player, cellDrezelVariant(stage, player));
    } else if (stage >= STAGE_TOLD_KING_ROALD) {
      playMeeting(player);
    } else {
      playPage(player, "pre-quest-attempting-to-open-the-gate");
    }
    return true;
  }

  function useItemOnCellGate(player, itemId, object) {
    const stage = quest.getStage(player);
    if (itemId === IRON_KEY_ITEM_ID) {
      // Ours: the key on the unlocked gate opens it, as its Open does.
      if (stage >= STAGE_CELL_UNLOCKED) passCellGate(player, object);
      else if (stage >= STAGE_MET_DREZEL) unlockCellGate(player);
      else return false;
      return true;
    }
    if (itemId === GOLDEN_KEY_ITEM_ID && stage >= STAGE_MET_DREZEL && stage < STAGE_CELL_UNLOCKED) {
      player.setAttribute(TRIED_GOLDEN_KEY_ATTRIBUTE, true);
      sendQuestVarbits(player);
      playPage(player, "saving-drezel-and-the-world-using-the-golden-key-on-the-lock");
      return true;
    }
    return false;
  }

  function openCoffin(event) {
    const { player, objectId, location } = event;
    if (objectId !== COFFIN_ID || !sameTile(location, COFFIN_LOCATION)) return false;
    playPage(player, quest.getStage(player) >= STAGE_VAMPYRE_SEALED
      ? "talking-to-drezel-with-the-iron-key-attempting-to-open-the-coffin-again"
      : "saving-drezel-and-the-world-attempting-to-open-the-coffin-on-the-top-floor");
    return true;
  }

  /** The water is poured two ticks after the last step, or at once by a player standing there. */
  function useItemOnCoffin(player, itemId, slot) {
    const stage = quest.getStage(player);
    if (itemId === BLESSED_WATER_ITEM_ID) {
      if (stage !== STAGE_CELL_UNLOCKED) return false;
      afterArrival(api.core, player, () => pourBlessedWater(player, slot));
      return true;
    }
    if (stage >= STAGE_VAMPYRE_SEALED) return false;
    if (itemId === MURKY_WATER_ITEM_ID) {
      playPage(player, "talking-to-drezel-with-the-iron-key-attempting-to-pour-murky-water-on-the-coffin");
      return true;
    }
    if (itemId === BUCKET_OF_WATER_ITEM_ID) {
      playPage(player, "talking-to-drezel-with-the-iron-key-attempting-to-pour-normal-water-on-the-coffin");
      return true;
    }
    return false;
  }

  // Recheck the clicked slot after arrival. The result can fill an earlier gap (fa1a85db t20810).
  function exchangeBucket(player, slot, from, to) {
    const inventory = player.getInventory();
    if (inventory.get(slot)?.getId() !== from) return false;
    inventory.deleteAtSlot(slot, 1);
    inventory.adds(to, 1);
    return true;
  }

  function pourBlessedWater(player, slot) {
    if (quest.getStage(player) !== STAGE_CELL_UNLOCKED) return;
    if (!exchangeBucket(player, slot, BLESSED_WATER_ITEM_ID, BUCKET_ITEM_ID)) return;
    quest.setStage(player, STAGE_VAMPYRE_SEALED);
    player.performAnimation(new Animation(COFFIN_POUR_SEQ_ID));
    for (const tile of COFFIN_SPELL_TILES) {
      player.getPacketSender().sendGlobalGraphic(Graphic.delayed(COFFIN_SPELL_GFX_ID, COFFIN_SPELL_GFX_DELAY), tile);
    }
    Sounds.sendSound(player, new Sound(COFFIN_POUR_SOUND_ID, 1, COFFIN_POUR_SOUND_DELAY, 0));
    playPage(player, "talking-to-drezel-with-the-iron-key-pouring-blessed-water-on-the-coffin");
  }

  function inspectWell(event) {
    const { player, objectId, location } = event;
    if (objectId !== WELL_ID || !sameTile(location, WELL_LOCATION)) return false;
    if (quest.isComplete(player)) {
      // rsprox.net #365 and #4263 (post-quest): the Salve runs clean again.
      showStatement(player, "You look down the well and see the fresh water of the River Salve<br>moving swiftly along.");
    } else {
      playPage(player, "talking-to-drezel-with-the-iron-key-searching-the-well");
    }
    return true;
  }

  /** During the quest the well's water is the desecrated Salve: murky water. */
  function useItemOnWell(player, itemId, slot) {
    if (itemId !== BUCKET_ITEM_ID || quest.isComplete(player)) return false;
    if (!exchangeBucket(player, slot, BUCKET_ITEM_ID, MURKY_WATER_ITEM_ID)) return true;
    player.performAnimation(new Animation(WELL_FILL_SEQ_ID));
    Sounds.sendSound(player, new Sound(WELL_FILL_SOUND_ID, 1, 0, 0));
    playPage(player, "talking-to-drezel-with-the-iron-key-filling-a-bucket-from-the-well");
    return true;
  }

  /**
   * The monument with this player's iron key. Recordings have it north-west (b63de824 tick 1180), east (ff298b27
   * tick 18415, cd06b7e1 tick 1107), south-east (fe1eb0e6 tick 1130), south (fa1a85db tick 20800, 6128eda8 tick 1390)
   * and west (e17eda3c tick 8508), and it stays put for the player.
   * When live draws it is not known; ours does the first time a monument is used in the quest.
   */
  function keyPlace(player) {
    const saved = player.getAttribute(KEY_PLACE_ATTRIBUTE);
    if (Number.isInteger(saved) && saved >= 0 && saved < MONUMENTS.length) return saved;
    const place = Math.floor(Math.random() * MONUMENTS.length);
    player.setAttribute(KEY_PLACE_ATTRIBUTE, place);
    return place;
  }

  function monumentFor(player, objectId) {
    const place = MONUMENT_OBJECT_IDS.indexOf(objectId) - keyPlace(player);
    return MONUMENTS[(place + MONUMENTS.length) % MONUMENTS.length];
  }

  /** The monuments hold their items until the blessed water seals the coffin. */
  function monumentsGuarded(player) {
    return quest.getStage(player) < STAGE_VAMPYRE_SEALED;
  }

  /** Study acts a tick after the arrival when the player has just walked up, as every use of a monument does. */
  function studyMonument(event) {
    if (!MONUMENT_OBJECT_IDS.includes(event.objectId)) return false;
    const { player, objectId } = event;
    afterArrival(api.core, player, () => {
      if (quest.isStarted(player) && monumentsGuarded(player)) showMonumentWindow(player, monumentFor(player, objectId));
      else showStatement(player, "A monument dedicated to the fallen.");
    });
    return true;
  }

  function takeFromMonument(event) {
    if (!MONUMENT_OBJECT_IDS.includes(event.objectId)) return false;
    const { player, objectId } = event;
    afterArrival(api.core, player, () => {
      if (!quest.isStarted(player) || !monumentsGuarded(player)) {
        showStatement(player, "It would be wrong to dishonour this monument.");
        return;
      }
      player.sendMessage(`You try to take the ${monumentFor(player, objectId).name} from the monument but a holy power stops you!`);
      player.getCombat().getHitQueue().addPendingDamage([new HitDamage(1, HitMask.RED)]);
    });
    return true;
  }

  function souvenirsTaken(player) {
    return Number(player.getAttribute(SOUVENIRS_ATTRIBUTE)) || 0;
  }

  function useItemOnMonument(player, objectId, itemId) {
    if (!MONUMENT_OBJECT_IDS.includes(objectId) || !quest.isStarted(player) || !monumentsGuarded(player)) return false;
    afterArrival(api.core, player, () => {
      // The coffin may be sealed, or the item gone, since the click.
      if (!monumentsGuarded(player) || !held(player, itemId)) return;
      if (!swapAtMonument(player, monumentFor(player, objectId), itemId)) player.sendMessage("Nothing interesting happens.");
    });
    return true;
  }

  /** False when the monument has no use for the item. */
  function swapAtMonument(player, monument, itemId) {
    const inventory = player.getInventory();
    if (monument.key) {
      if (itemId === GOLDEN_KEY_ITEM_ID) {
        if (api.core.Bank.owns(player, IRON_KEY_ITEM_ID)) {
          showStatement(player, "You have already swapped the golden key for the iron key.");
          return true;
        }
        inventory.deleteNumber(GOLDEN_KEY_ITEM_ID, 1);
        inventory.adds(IRON_KEY_ITEM_ID, 1);
        player.performAnimation(new Animation(KEY_SWAP_SEQ_ID));
        Sounds.sendSound(player, new Sound(KEY_SWAP_SOUND_ID, 1, 0, 0));
        showSwap(player, GOLDEN_KEY_ITEM_ID, IRON_KEY_ITEM_ID, "You swap the golden key for the iron key.");
        return true;
      }
      if (itemId === IRON_KEY_ITEM_ID) {
        sayAsPlayer(player, "I think this key is more useful to me right now than the golden key is.");
        return true;
      }
      return false;
    }
    const { bit } = monument;
    if (itemId === monument.golden) {
      sayAsPlayer(player, `You know... I think I'd rather keep the valuable solid gold ${monument.name}.`);
      return true;
    }
    if (!monument.items.includes(itemId)) return false;
    if (souvenirsTaken(player) & bit) {
      showStatement(player, `You have already taken the Golden ${monument.name}.`);
      return true;
    }
    // Only a last item or an unstacked one frees the slot the golden souvenir takes.
    const freesSlot = inventory.getAmount(itemId) === 1 || ItemDefinition.forId(itemId)?.isStackable?.() !== true;
    if (inventory.isFull() && !freesSlot) {
      inventory.full();
      return true;
    }
    inventory.deleteNumber(itemId, 1);
    inventory.adds(monument.golden, 1);
    player.setAttribute(SOUVENIRS_ATTRIBUTE, souvenirsTaken(player) | bit);
    showSwap(player, itemId, monument.golden, `You swap your ${monument.name} for the golden ${monument.name}.`);
    return true;
  }

  function handleItemOnObject(event) {
    const { player, objectId, itemId, location, object } = event;
    let handled = false;
    if (objectId === CELL_GATE_ID && sameTile(location, CELL_GATE_LOCATION)) handled = useItemOnCellGate(player, itemId, object);
    else if (objectId === COFFIN_ID && sameTile(location, COFFIN_LOCATION)) handled = useItemOnCoffin(player, itemId, event.itemSlot);
    else if (objectId === WELL_ID && sameTile(location, WELL_LOCATION)) handled = useItemOnWell(player, itemId, event.itemSlot);
    else handled = useItemOnMonument(player, objectId, itemId);
    if (handled) event.handled = true;
    return handled;
  }

  /**
   * An attack that actually uses Magic. A staff's remembered autocast and a hand cast both
   * count; a default spell kept after equipping another weapon is only remembered, not cast
   * (Autocasting.isActive), so a bow or melee weapon still reaches the guardian.
   */
  function isMagicAttack(player, method) {
    if (typeof method?.type === "function") return method.type() === CombatType.MAGIC;
    const combat = player.getCombat();
    if (typeof combat.getCastSpell === "function" || typeof combat.getAutocastSpell === "function") {
      return combat.getCastSpell?.() != null
        || (combat.getAutocastSpell?.() != null && api.core.Autocasting.isActive(player));
    }
    return Boolean(combat.getSelectedSpell?.());
  }

  /**
   * The temple guardian before the quest, and against spells (Transcript:Priest in Peril):
   * "You have no reason to do that!" and "Your spells do not seem to affect it."
   */
  class GuardianRoomArea extends api.core.Area {
    getName() { return "Paterdomus mausoleum"; }
    canAttack(attacker, target, method) { return guardianAttack(attacker, target, method); }
  }

  function guardianAttack(attacker, target, method) {
    if (!attacker?.isPlayer?.() || !TEMPLE_GUARDIAN_NPC_IDS.has(target?.getId?.())) return null;
    const player = attacker.getAsPlayer();
    if (!quest.isStarted(player)) {
      player.sendMessage("You have no reason to do that!");
      return false;
    }
    if (isMagicAttack(player, method)) {
      player.sendMessage("Your spells do not seem to affect it.");
      return false;
    }
    return null;
  }

  function handleLogin({ player }) {
    refreshQuestList(player);
    sendQuestVarbits(player);
    settleLeader(player);
  }

  quest = registerQuest(api, {
    key: QUEST_KEY,
    name: "Priest in Peril",
    varpId: VARP_PRIEST_IN_PERIL,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 1,
    xpRewards: [{ skillId: Skill.PRAYER.getIndex(), amount: 1406, label: "Prayer" }],
    rewardItemId: ItemIdentifiers.WOLFBANE,
    // The scroll as sent on rsprox.com fe1eb0e6 tick 2174.
    rewardText: ["1 Quest Point", "Access to Morytania", "1,406 Prayer XP", "The Wolfbane Dagger"],
    scrollItemZoom: SCROLL_ITEM_ZOOM,
    scrollItemPosition: SCROLL_ITEM_POSITION,
    completionJingleId: COMPLETION_JINGLE,
    completionJingleLengthMs: 9955,
    buildJournal,
    journalAsSent: true, // JOURNAL has live's own colour tags
    onReward: grantReward,
    varpValue: wireValue,
  });

  api.persistAttribute(TRIED_GOLDEN_KEY_ATTRIBUTE, false);
  api.persistAttribute(RETURNED_TO_VOICES_ATTRIBUTE, false);
  api.persistAttribute(DAGGER_OFFERED_ATTRIBUTE, false);
  api.persistAttribute(DOOR_ANSWERED_ATTRIBUTE, false);
  api.persistAttribute(ESSENCE_HANDED_ATTRIBUTE, 0);
  api.persistAttribute(BLESSINGS_ATTRIBUTE, 0);
  api.persistAttribute(SOUVENIRS_ATTRIBUTE, 0);
  api.persistAttribute(KEY_PLACE_ATTRIBUTE, -1);
  api.persistAttribute(MAUSOLEUM_GATE_UNLOCKED_ATTRIBUTE, false);
  api.persistAttribute(AWAITING_BLESSING_ATTRIBUTE, false);
  api.persistAttribute(KING_WARNED_ATTRIBUTE, false);
  api.persistAttribute(LEADER_DEAD_ATTRIBUTE, false);

  ignoreInputWhenDue(api);
  api.registerArea(new GuardianRoomArea([GUARDIAN_ROOM]));
  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("npc-dialogue:action", showRecordedBox); // before the essence is taken
  api.onCustomEvent("quest:stage-changed", handleStageChanged);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:line", setVarbitOnLine);
  api.onCustomEvent("npc-dialogue:line", fillEssenceLine);
  api.onCustomEvent("npc-dialogue:line", speakHandIn);
  api.onCustomEvent("npc-dialogue:menu", nameHelpOption);
  api.onCustomEvent("interface:close", closeScroll);
  api.onCustomEvent("interface:closed", scrollClosed);
  api.onCustomEvent("quest:completed-scroll-closed", resumeAfterScroll);
  api.onItemOnNpc(useEssenceOnDrezel);
  api.onCustomEvent("door:toggle", handleLargeDoor);
  api.onCustomEvent("door:toggle", handleMausoleumGate);
  api.onCustomEvent("npc-dialogue:line", agreeToKillDog);
  api.onCustomEvent("npc-dialogue:line", speakNewerLines);
  api.onCustomEvent("npc-dialogue:line", advanceOnLine);
  api.onCustomEvent("npc-dialogue:line", showVoiceHeads);
  api.onCustomEvent("npc-dialogue:line", animateHead);
  api.onCustomEvent("ladders:climb", claimFightLadder);
  api.onCustomEvent("ladders:climb", claimNorthTrapdoorClimb);
  api.onNpcDeath(handleGuardianDeath);
  api.onNpcDeath(handleHoodedMonkDeath);
  api.registerNpcCombatMethodProvider([...MONK_CASTERS.keys()], MonkOfZamorakCombat, { singleton: false });
  api.onNpcInteraction(talkToMeetDrezel);
  api.onNpcInteraction(talkToUnlockedDrezel);
  api.onNpcInteraction(talkToPaidMausoleumDrezel);
  api.onNpcInteraction(talkToUnblessedDrezel);
  api.onNpcInteraction(talkToDrezelLostWolfbane);
  api.onObjectRoute(handleTrapdoorRoute);
  api.onObjectInteraction("Holy barrier", { "Pass-through": handleHolyBarrier });
  api.onObjectInteraction("Cell gate", { Open: openCellGate });
  api.onObjectInteraction("Coffin", { Open: openCoffin });
  api.onObjectInteraction("Well", { Inspect: inspectWell });
  api.onObjectInteraction("Monument", { Study: studyMonument, "Take-from": takeFromMonument });
  api.onItemOnObject(handleItemOnObject, { noted: false });
  api.onPlayerLogin(handleLogin);
};
