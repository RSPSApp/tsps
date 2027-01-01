/**
 * Temple of Ikov (members).
 *
 * The words come from the "Temple of Ikov" transcript page; this plugin supplies
 * the variant selector for Lucien, Winelda and the Guardians of Armadyl (all
 * indexed), the start hook, the prose-condition answers, the limpwurt-root
 * teleport, the Fire Warrior kill and the two endings.
 *
 * Stages (varp 26, ikov), as live sets them (the user's rev 243 capture TempleOfIkov ticks 212-3173,
 * and rsprox 1002171): 10 started, 20 the trapped lever searched, 30 the lever pulled safely,
 * 40 the Fire Warrior killed, 50 Winelda met, 60 the roots handed in (she teleports the player
 * across the lava), 70 agreed to help the Guardians, 80 complete on their side. Helping Lucien stays
 * at 60 with the staff and completes at 90 (rsprox.com 7746f46d tick 3037). Saves from the old 10/50/60/70 numbering are moved once at login.
 *
 * Lucien is two world NPCs on ikov_lucien_vis (varbit 10753): ikov_lucien1 (13645) at the Flying
 * Horse Inn shows as 13609 while the value is 0; ikov_lucien2 (13644) at his house shows as
 * 13608 (Talk-to) at 1 and 13607 (Talk-to, Attack) at 2; 3 hides both. Live moves it 0 -> 1
 * when the trap is found, 1 -> 2 on "Ok! I'll help!" and 2 -> 3 at completion. A player who gave him
 * the staff keeps 1, so he stays at his house (7746f46d tick 3037).
 *
 * The player's side (varp-less attribute, read by the Varrock Museum) drives the Guardians:
 * agreeing to help them sets "guardians" and hands over the Armadyl pendant; taking the staff
 * after beating a guardian sets "lucien".
 */
const { landing } = require("../../world/Landing");

module.exports = function registerTempleOfIkovQuest(api) {
  const { Item, Skill, ItemIdentifiers, NpcIdentifiers } = api.core;
  const { registerQuest, refreshQuestList, startTranscript, questStartMessage } = require("../QuestRuntime");
  const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");
  const { talkMaySetOff, stillThere, placeOf, tileOf } = require("../../world/LastClick");
  const { ownsAnywhere } = require("../OwnedItems.Quests");
  ObstacleRunner.init(api);

  /** The world NPCs (ikov_lucien1, ikov_lucien2) and what they show as for one player. */
  const INN_LUCIEN_BASE_ID = 13645;
  const HOUSE_LUCIEN_BASE_ID = 13644;
  const INN_LUCIEN_NPC_ID = 13609; // ikov_lucien1_vis: Talk-to
  const HOUSE_LUCIEN_TALK_NPC_ID = 13608; // ikov_lucien2_vis_noattack: Talk-to
  const HOUSE_LUCIEN_NPC_ID = 13607; // ikov_lucien2_vis: Talk-to, Attack (level 14)
  const HOUSE_LUCIEN_IDS = new Set([HOUSE_LUCIEN_BASE_ID, HOUSE_LUCIEN_TALK_NPC_ID, HOUSE_LUCIEN_NPC_ID]);
  const LUCIEN_NPC_IDS = new Set([
    NpcIdentifiers.LUCIEN,
    NpcIdentifiers.LUCIEN_2,
    NpcIdentifiers.LUCIEN_3,
    NpcIdentifiers.LUCIEN_4,
    NpcIdentifiers.LUCIEN_5,
    NpcIdentifiers.LUCIEN_6,
    3443,
    3444,
    INN_LUCIEN_BASE_ID,
    INN_LUCIEN_NPC_ID,
    ...HOUSE_LUCIEN_IDS,
  ]);
  const LUCIEN_VIS_VARBIT = 10753; // ikov_lucien_vis
  const WINELDA_NPC_ID = NpcIdentifiers.WINELDA;
  /** Old saves only: the stages below replaced these flags. */
  const WINELDA_MET_ATTRIBUTE = "temple-of-ikov:met-winelda";
  const STAGE_LAYOUT_ATTRIBUTE = "temple-of-ikov:stage-layout";
  const STAGE_LAYOUT = 2;
  const GUARDIAN_NPC_IDS = new Set([
    NpcIdentifiers.GUARDIAN_OF_ARMADYL,
    NpcIdentifiers.GUARDIAN_OF_ARMADYL_2,
  ]);
  const FIRE_WARRIOR_NPC_ID = NpcIdentifiers.FIRE_WARRIOR_OF_LESARKUS;

  const VARP_TEMPLE_OF_IKOV = 26;
  const STAGE_STARTED = 10;
  const STAGE_TRAP_FOUND = 20;
  const STAGE_LEVER_PULLED = 30;
  const STAGE_FIRE_WARRIOR_KILLED = 40;
  const STAGE_MET_WINELDA = 50;
  const STAGE_CROSSED_LAVA = 60;
  const STAGE_HELPING_GUARDIANS = 70;
  const STAGE_COMPLETE = 80;
  /** What varp 26 ends on for a player who gave Lucien the staff; their stage is STAGE_COMPLETE too. */
  const VARP_COMPLETE_FOR_LUCIEN = 90;

  const PENDANT_OF_LUCIEN_ITEM_ID = ItemIdentifiers.PENDANT_OF_LUCIEN;
  const ARMADYL_PENDANT_ITEM_ID = ItemIdentifiers.ARMADYL_PENDANT;
  const STAFF_OF_ARMADYL_ITEM_ID = ItemIdentifiers.STAFF_OF_ARMADYL;
  const ICE_ARROWS_ITEM_ID = ItemIdentifiers.ICE_ARROWS;
  const LIMPWURT_ROOT_ITEM_ID = ItemIdentifiers.LIMPWURT_ROOT;
  const LIMPWURT_REQUIRED = 20;

  // World tiles (cache placements): the fire-warrior door, the wall north of the skeletons
  // and the Temple of Ikov ice chest.
  const DOOR_OF_FEAR_IDS = new Set([94, 95]); // ikov_dooroffearl, ikov_dooroffearr
  const DOOR_OF_FEAR_Y = 9815;
  const BOOTS_STAIRS_DOWN_ID = 98;
  const BOOTS_STAIRS_DOWN_TILE = { x: 2650, y: 9804, z: 0 };
  const FIRE_WARRIOR_DOOR_ID = 93;
  const FIRE_WARRIOR_DOOR_TILE = { x: 2646, y: 9870, z: 0 };
  /** The cache placement: a straight wall piece (shape 0) facing rotation 1. */
  const FIRE_WARRIOR_DOOR_TYPE = 0;
  const FIRE_WARRIOR_DOOR_FACE = 1;
  // The user's capture tick 1354 and rsprox 1002171: he appears two tiles inside the door.
  const FIRE_WARRIOR_TILE = { x: 2646, y: 9866, z: 0 };
  // The user's capture ticks 1353-1363: as he appears the camera cuts to (2641,9868) and turns to
  // him, turns to the door a tick after his Fire Blast, and comes back 3 ticks after the knock-back.
  const FIRE_WARRIOR_CAMERA_FROM = { x: 2641, y: 9868, height: 1000 };
  const FIRE_WARRIOR_CAMERA_HEIGHT = 50;
  const FIRE_WARRIOR_KNOCKBACK_TICKS = 3;
  const PUSH_WALL_ID = 1597;
  const PUSH_WALL_TILE = { x: 2643, y: 9892, z: 0 };
  // Counted from the scene's end, a tick after the knock-back starts: 3 after it, as live (1360-1363).
  const FIRE_WARRIOR_CAMERA_RESET_TICKS = 2;
  // Revision-242 cache gamevals ikov_leverbracket / ikov_mendedlever / ikov_leverdown.
  const LEVER_BRACKET_ID = api.core.ObjectIdentifiers.LEVER_BRACKET;
  const FITTED_LEVER_ID = api.core.ObjectIdentifiers.LEVER_5;
  const LOWERED_LEVER_ID = 88;
  const LEVER_BRACKET_TILE = { x: 2671, y: 9804, z: 0 };
  // Rsprox rev 242 recording 912156: ikov_leverdown at t539, then at t543 a mesbox with this text.
  const LEVER_PULL_TEXT = "You hear the clunking of some hidden machinery.";
  const LOCKED_SOUND = 2402; // locked
  const BRACKET_RESET_TICKS = 19;
  const ICE_GATE_IDS = new Set([api.core.ObjectIdentifiers.GATE_10, api.core.ObjectIdentifiers.GATE_11]);
  const ICE_GATE_UNLOCKED_ATTRIBUTE = "temple-of-ikov:ice-gate-unlocked";
  const TRAPPED_LEVER_ID = api.core.ObjectIdentifiers.LEVER_6;
  const TRAPPED_LEVER_TILE = { x: 2665, y: 9855, z: 0 };
  const TRAP_DOOR_ID = api.core.ObjectIdentifiers.DOOR_10;
  const TRAP_DOOR_TILE = { x: 2648, y: 9857, z: 0 };
  const TRAP_PIT_LADDER_ID = api.core.ObjectIdentifiers.LADDER_4;
  const TRAP_PIT_LADDER_TILE = { x: 2682, y: 9849, z: 0 };
  const TRAP_EXIT_ID = api.core.ObjectIdentifiers.TRAPDOOR;
  const TRAP_EXIT_TILE = { x: 2665, y: 9849, z: 0 };
  const TRAP_DISARM_LEVEL = 42;
  /** Where the unsearched pull drops the player (the user's capture tick 1261). */
  const TRAP_PIT_TILE = { x: 2682, y: 9855, z: 0 };
  const STUMBLE_LOOP_SOUND = 2493; // stumble_loop
  const TRAP_DAMAGE = 20;
  const TRAP_DISARMED_ATTRIBUTE = "temple-of-ikov:trap-disarmed";
  const TRAP_DOOR_UNLOCKED_ATTRIBUTE = "temple-of-ikov:trap-door-unlocked";
  const TRAP_LEVER_DOWN_TICKS = 5;
  const LEVER_SOUND = 2400; // lever
  const ICE_CHEST_CLOSED_ID = 103;
  const ICE_CHEST_OPEN_ID = 104;
  const ICE_CHEST_OPEN_TICKS = 300;
  const ICE_ARROWS_FOUND_SOUND = 1628;
  const CHEST_OPEN_SOUND = 52; // chest_open
  /** rsprox_transcripts/242/912156.txt ticks 796-797, 828-829: human_openchest and chest_open, the open loc a tick on. */
  const ICE_CHEST_OPEN_DELAY_TICKS = 1;
  const ICE_CHEST_TILES = [
    [2710, 9850], [2719, 9838], [2729, 9850], [2747, 9848], [2738, 9835], [2745, 9821],
  ];
  // Winelda's teleport, as recorded (rsprox capture 106174, rev 242.1, ticks 2063-2074): she casts
  // and the camera turns to the player, who vanishes in smoke, is put down across the lava 8 ticks
  // after the last continue and gets the camera back 3 ticks later.
  const WINELDA_LANDING_TILE = { x: 2664, y: 9876, z: 0 };
  const WINELDA_CAMERA_FROM = { x: 2659, y: 9880, height: 1500 };
  const WINELDA_CAMERA_LOOK_HEIGHT = 50;
  const WINELDA_CAMERA_CUT = { rate: 100, rate2: 232 };
  const WINELDA_CAMERA_PAN = { rate: 3, rate2: 10 };
  const WINELDA_CAST_SPOTANIM = 111; // teleport_casting
  const WINELDA_CAST_HEIGHT = 92;
  const SMOKEPUFF_DISAPPEAR_ANIM = 804; // human_smokepuff_tele_disappear
  const SMOKEPUFF_APPEAR_ANIM = 803; // human_smokepuff_tele_appear
  const SMOKEPUFF_SPOTANIM = 86;
  const WINELDA_TELEPORT_SOUND = 200;
  // The Fire Warrior's Fire Blast, as recorded (106174, ticks 1842-1870): every 4 ticks, the impact
  // 90 cycles after the cast. Only seen from 1 tile away, so the same timing serves every distance.
  const FIRE_WARRIOR_CAST_ANIM = 9144; // human_caststrike_walkmerge
  const FIRE_WARRIOR_CAST_HEIGHT = 92;
  const FIRE_WARRIOR_PROJECTILE_START = 51;
  const FIRE_WARRIOR_PROJECTILE_END = 90;
  const FIRE_WARRIOR_HIT_DELAY = 3;
  const FIRE_WARRIOR_IMPACT_HEIGHT = 124;
  const FIRE_WARRIOR_MAX_HIT = 8; // Wiki: Fire Warrior of Lesarkus
  const BRIDGE_WALL_ID = 3550;
  const BRIDGE_ROWS = new Set([9828, 9829]);
  // Attributed maintainer requirement 5911243892, not independently decoded parity.
  const BRIDGE_CROSSING_ROW = 9828;
  const BRIDGE_ORIGIN_ATTRIBUTE = "temple-of-ikov:bridge-origin";
  const BRIDGE_WEST_EDGE = 2648, BRIDGE_EAST_EDGE = 2650;
  const BRIDGE_WEST_BANK = 2647, BRIDGE_EAST_BANK = 2651;
  // Existing runner ownership key; this quest does not create another lock.
  const OBSTACLE_ATTRIBUTE = "agility.obstacle";
  const bridgeApproaches = new WeakMap(), bridgePassages = new WeakMap(), bridgeOrigins = new WeakMap();


  // The completion scroll as rsprox.com fd848627 tick 3143 has it (if_setobject, if_setposition, midi_jingle).
  const SCROLL_LONGBOW_ZOOM = 400;
  const SCROLL_LONGBOW_POSITION = [78, 128];
  const COMPLETION_JINGLE = 153;
  const START_LINE_PREFIX = "Here is my pendant.";
  const SKILL_WARNING_STEP_ID = "UdGTse";
  const LOST_PENDANT_STEP_ID = "BH3ct0";
  /** Winelda's root hand-in (UB9hSI) and her repeat teleport (7xhwuW). */
  const WINELDA_ROOT_TELEPORT_STEP_ID = "UB9hSI";
  const WINELDA_REPEAT_TELEPORT_STEP_ID = "7xhwuW";
  const WINELDA_INTRO_VARIANT = "inside-the-dungeon-talking-to-winelda";
  const WINELDA_INTRO_END_LINES = new Set([
    "Then we shows them some magic!",
    "Hehe! Ye'll come back! They always come back!",
  ]);
  /** The Fire Warrior's fire bolt knocks the player back from the door. */
  const FIRE_WARRIOR_KNOCKBACK_STEP_ID = "i4DijU";
  /** The guardian attacks when Lucien's follower takes the staff. */
  const TAKE_STAFF_ACTION_ID = "zJVI_k";
  /** Lucien's two quest-complete endings. */
  const LUCIEN_STAFF_COMPLETE_ACTION_ID = "f8loKo";
  const COMPLETE_ACTION_IDS = new Set([LUCIEN_STAFF_COMPLETE_ACTION_ID, "rgR_39"]);
  /** Every hostile Guardian action in the imported Temple of Ikov transcript. */
  const GUARDIAN_ATTACK_STEP_IDS = new Set([
    "ir-ZYZ", "Z00rUz", "GUJaTp", "yrI1iq", "yPcDYb", "yW7QWI", "KcVBoC", TAKE_STAFF_ACTION_ID,
    "1rbR2r", // after the quest, to a player who sided with Lucien
  ]);
  const PAGE = "Temple of Ikov";
  /** The Guardians' conversations after the quest are on their own page. */
  const GUARDIAN_PAGE = "Guardian of Armadyl";
  const GUARDIAN_AFTER_HELPING_VARIANT = "standard-dialogue-after-the-completion-of-temple-of-ikov-if-sided-against-lucien";
  const GUARDIAN_AFTER_LUCIEN_VARIANT = "standard-dialogue-after-the-completion-of-temple-of-ikov-if-sided-with-lucien";
  /** Lucien's conversation at his house after the quest, for a player who gave him the staff. */
  const LUCIEN_PAGE = "Lucien";
  const LUCIEN_AFTER_HELPING_VARIANT = "standard-dialogue-after-the-completion-of-temple-of-ikov-if-sided-with-lucien";
  const ANOTHER_LUCIEN_PENDANT_STEP_ID = "9JqbeA"; // "Lucien has given you another pendant!" after the quest
  const ANOTHER_ARMADYL_PENDANT_STEP_ID = "ASjFMa"; // "The guardian gives you another pendant."
  const GIVE_STAFF_STEP_ID = "VBn1hb"; // "You give Lucien the Staff of Armadyl."
  const FIRE_WARRIOR_ATTACK_STEP_ID = "Ro3B9M"; // "A mighty hero!"
  const GUARDIAN_INTRO_VARIANT = "inside-the-dungeon-talking-to-a-guardian-of-armadyl-while-not-wearing-the-pendant-of-lucien";
  const HELP_GUARDIANS_OPTION = "Ok! I'll help!";
  const LOST_ARMADYL_PENDANT_LINE = "Not yet, I've lost the pendant you gave me!";
  const PENDANT_GIVEN_STEP_ID = "UvrBfr"; // "The guardian has given you a pendant."
  const HOLY_WATER_STEP_ID = "SCMYbP"; // "The guardian splashes holy water over you." (a mesbox, tick 2496)
  /** Live's house conversation once the player has agreed to kill him (tick 3141; not on the Wiki). */
  const HOUSE_LUCIEN_GUARDIANS_VARIANT = "finishing-up-talking-to-lucien-after-agreeing-to-help-the-guardians";
  const STAFF_TABLE_TILE = { x: 2638, y: 9906, z: 0 };
  const STAFF_CHALLENGE_VARIANT = "inside-the-dungeon-taking-the-staff-of-armadyl-while-helping-lucien";

  const SIDE_ATTRIBUTE = "quest.temple_of_ikov.side";
  const SIDE_NONE = 0;
  const SIDE_GUARDIANS = 1;
  const SIDE_LUCIEN = 2;

  let quest;
  /** Private owner-only NPCs, one set per player, never world-visible. */
  const fireWarriorByPlayer = new WeakMap();
  const fireWarriorScenes = new WeakMap();
  const announcedFireWarriors = new WeakSet();
  const FIRE_WARRIOR_DEFEATED_ATTRIBUTE = "temple-of-ikov:fire-warrior-defeated";
  // Bounded local-actor acquisition, not a captured encounter delay.
  const FIRE_WARRIOR_LOCAL_WAIT_TICKS = 8;
  // rsprox_transcripts/242/912156.txt ticks 1779-1786: smokepuff on his tile, then he is added with
  // human_smokepuff_tele_appear and speaks 2 ticks later; "Amitus! Setitii!" comes with the fire blast,
  // and the knock-back is a one-tile exactmove (30/56 cycles, facing north) with human_stumble_back at delay 30.
  const FIRE_WARRIOR_APPEAR_HOLD_TICKS = 1;
  const FIRE_WARRIOR_BLAST_LINE = "Amitus! Setitii!";
  const SMOKEPUFF_SOUND = 1930; // smokepuff
  const FIRE_TELEPORT_SOUND = 1629; // fire_teleport
  const FIREBLAST_CAST_SOUND = 155; // fireblast_cast_and_fire
  const FIREBLAST_HIT_SOUND = 156; // fireblast_hit
  const FIRE_WARRIOR_SOUND_RANGE = 10;
  const STUMBLE_BACK_DELAY = 30;
  const iceChestsByPlayer = new WeakMap();
  const bracketByPlayer = new WeakMap();
  const trapLeverDownByPlayer = new WeakMap();
  const trapTasksByPlayer = new WeakMap();
  const FIRE_WARRIOR_PRIVATE_NPC_IDS = new Set([FIRE_WARRIOR_NPC_ID]);
  const guardianChallenges = new WeakMap();
  const defeatedGuardian = new WeakMap();
  /** The player's teleport serial as a Guardian called out over the staff: moved away since, it lets them be. */
  const staffChallenges = new WeakMap();
  const guardianConversations = new WeakMap();
  const lucienConversations = new WeakMap();

  const held = (player, itemId, amount = 1) =>
    player.getInventory().getAmount(itemId) >= amount;
  const limpwurtCount = (player) => player.getInventory().getAmount(LIMPWURT_ROOT_ITEM_ID);
  const thievingLevel = (player) => player.getSkillManager().getCurrentLevel(Skill.THIEVING);
  const sideOf = (player) => Number(player.getAttribute(SIDE_ATTRIBUTE)) || SIDE_NONE;
  const wearingArmadylPendant = (player) =>
    (player.getEquipment().getItems() || []).some(
      (item) => item && item.getId?.() === ARMADYL_PENDANT_ITEM_ID
    );
  const ownsQuestItem = (player, itemId) => ownsAnywhere(api, player, itemId);
  /** Into the inventory, or on the floor when it is full (the Wiki transcript's note on both pendants). */
  function giveOrDrop(player, itemId) {
    const item = new Item(itemId, 1);
    if (player.getInventory().getAddableAmount(item) > 0) player.getInventory().adds(itemId, 1);
    else api.core.ItemOnGroundManager.registerLocation(player, item, player.getLocation().clone());
  }
  const wearingLucienPendant = player =>
    player.getEquipment().getItems().some(item => item?.getId?.() === PENDANT_OF_LUCIEN_ITEM_ID);

  function sameTile(location, tile) {
    return (
      Boolean(location) &&
      location.x === tile.x &&
      location.y === tile.y &&
      (location.z ?? 0) === tile.z
    );
  }

  function constructLocation(tile) {
    return new api.core.Location(tile.x, tile.y, tile.z);
  }

  const hl = (text) => `<col=800000>${text}</col>`;
  const struck = (lines) => lines.map((line) => `<str>${line}</str>`);
  /** Live's journal (the user's capture TempleOfIkov ticks 525/604, 1494, 1898 and 2507). */
  const JOURNAL_START = [
    `${hl("Lucien")} has asked me to retrieve the ${hl("Staff of Armadyl")} from`,
    `the ${hl("Temple of Ikov")}. The entrance is near ${hl("Hemenster")}. He has`,
    `given me a ${hl("pendant")} so I can enter the ${hl("chamber of fear")}.`,
  ];
  const JOURNAL_START_DONE = [
    "Lucien has asked me to retrieve the Staff of Armadyl from",
    "the Temple of Ikov. The entrance is near Hemenster. He has",
    "given me a pendant so I can enter the chamber of fear.",
  ];
  const JOURNAL_DUNGEON_DONE = [
    "I have entered the chamber of fear. I found a trap on a lever",
    "and have disabled it. I pulled the lever; I went into another",
    "chamber and was attacked by a Fire Warrior! I killed it using",
    "arrows made of ice and my trusty bow.",
  ];
  const JOURNAL_LAVA_DONE = [
    "My path was blocked by lava. Winelda teleported me across",
    "after I got her twenty limpwurt roots.",
  ];

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      // Ours: no public recording has the completed page.
      return [...struck(JOURNAL_START_DONE), ...struck(JOURNAL_DUNGEON_DONE), "", ...struck(JOURNAL_LAVA_DONE),
        "", "<col=ff0000>QUEST COMPLETE!</col>"];
    }
    if (stage >= STAGE_HELPING_GUARDIANS) {
      return [...struck(JOURNAL_START_DONE), ...struck(JOURNAL_DUNGEON_DONE), "",
        `I agreed to help the ${hl("Guardians of Armadyl")}, I will kill ${hl("Lucien")}. The`,
        `guardians gave me a ${hl("pendant")} that I will need to enable me to`,
        "attack him"];
    }
    if (stage >= STAGE_CROSSED_LAVA) {
      const lines = [...struck(JOURNAL_START_DONE), ...struck(JOURNAL_DUNGEON_DONE), "", ...struck(JOURNAL_LAVA_DONE)];
      // Ours (Quest Helper's step; no public recording opens the journal on Lucien's side).
      if (sideOf(player) === SIDE_LUCIEN) lines.push("", `I have the ${hl("Staff of Armadyl")}. I should take it to ${hl("Lucien")}.`);
      return lines;
    }
    if (stage >= STAGE_MET_WINELDA) {
      return [...struck(JOURNAL_START_DONE), ...struck(JOURNAL_DUNGEON_DONE), "",
        `My path is blocked by lava. ${hl("Winelda")} will teleport me across if I`,
        `first get her ${hl("twenty limpwurt roots")}`];
    }
    if (stage >= STAGE_TRAP_FOUND) {
      // Ours: no public recording opens the journal at stages 20-40; their lines are live's stage-50 summary as far as it goes.
      const lines = [...JOURNAL_START, "", "I have entered the chamber of fear. I found a trap on a lever",
        stage >= STAGE_LEVER_PULLED ? "and have disabled it. I pulled the lever." : "and have disabled it."];
      if (stage >= STAGE_FIRE_WARRIOR_KILLED) {
        lines[lines.length - 1] = "and have disabled it. I pulled the lever; I went into another";
        lines.push("chamber and was attacked by a Fire Warrior! I killed it using", "arrows made of ice and my trusty bow.");
      }
      return lines;
    }
    if (stage >= STAGE_STARTED) return JOURNAL_START;
    return [
      `I can start this quest by speaking to ${hl("Lucien")} in the`,
      `${hl("Flying Horse Inn")} in East Ardougne.`,
      "",
      `I must have level 42 ${hl("Thieving")} and level 40 ${hl("Ranged")}.`,
    ];
  }

  function grantReward(player, questHandle, options = {}) {
    removeSpawns(player);
    if (options.experience === false) return;
    player.getSkillManager().addExperiences(Skill.RANGED, 10500);
    player.getSkillManager().addExperiences(Skill.FLETCHING, 8000);
  }

  const lostLucienPendantAtHouse = (player) => {
    const stage = quest.getStage(player);
    return stage >= STAGE_TRAP_FOUND && stage < STAGE_HELPING_GUARDIANS && sideOf(player) !== SIDE_GUARDIANS
      && !ownsQuestItem(player, PENDANT_OF_LUCIEN_ITEM_ID);
  };
  /** The steps of the inn transcript's "If the player lost the pendant:" branch. */
  const lostPendantBranch = (steps) =>
    steps.find(step => step.type === "condition" && /lost the pendant/i.test(step.text ?? ""))?.steps ?? [];

  /** Which transcript variant each speaker plays, by quest stage and side. */
  function selectVariant({ npcId, player }) {
    const stage = quest.getStage(player);
    if (LUCIEN_NPC_IDS.has(npcId)) {
      if (HOUSE_LUCIEN_IDS.has(npcId) || npcId === 3443) {
        return stage >= STAGE_HELPING_GUARDIANS ? HOUSE_LUCIEN_GUARDIANS_VARIANT : "finishing-up-talking-to-lucien-near-varrock";
      }
      return stage < STAGE_STARTED ? "starting-out-talking-to-lucien" : "starting-out-talking-to-lucien-again";
    }
    if (npcId === WINELDA_NPC_ID) {
      // rsprox 1002171: with the twenty roots at the first talk she takes them at once (40 -> 60).
      if (stage >= STAGE_CROSSED_LAVA) return "inside-the-dungeon-talking-to-winelda-after-giving-the-limpwurts";
      if (stage >= STAGE_MET_WINELDA || (stage >= STAGE_STARTED && limpwurtCount(player) >= LIMPWURT_REQUIRED))
        return "inside-the-dungeon-talking-to-winelda-again";
      return "inside-the-dungeon-talking-to-winelda";
    }
    if (GUARDIAN_NPC_IDS.has(npcId)) {
      if (wearingLucienPendant(player)) {
        return "inside-the-dungeon-talking-to-a-guardian-of-armadyl-while-wearing-the-pendant-of-lucien";
      }
      if (quest.isComplete(player)) {
        return sideOf(player) === SIDE_LUCIEN ? GUARDIAN_AFTER_LUCIEN_VARIANT : GUARDIAN_AFTER_HELPING_VARIANT;
      }
      if (sideOf(player) === SIDE_LUCIEN && held(player, STAFF_OF_ARMADYL_ITEM_ID)) {
        return "inside-the-dungeon-talking-to-a-guardian-of-armadyl-while-carrying-the-staff-of-armadyl";
      }
      const side = sideOf(player);
      if (side === SIDE_GUARDIANS) {
        return "inside-the-dungeon-talking-to-the-guardian-of-armadyl-after-agreeing-to-kill-lucien";
      }
      if (side === SIDE_LUCIEN) {
        return "inside-the-dungeon-taking-the-staff-of-armadyl-while-helping-lucien";
      }
      return "inside-the-dungeon-talking-to-a-guardian-of-armadyl-while-not-wearing-the-pendant-of-lucien";
    }
    if (npcId === FIRE_WARRIOR_NPC_ID) {
      return "inside-the-dungeon-talking-to-the-fire-warrior-of-lesarkus";
    }
    return null;
  }

  /** Answer the page's prose conditions. */
  function answerCondition({ player, npcId, text }) {
    if (!LUCIEN_NPC_IDS.has(npcId) && !GUARDIAN_NPC_IDS.has(npcId) && npcId !== WINELDA_NPC_ID && npcId !== FIRE_WARRIOR_NPC_ID) return null;
    const value = String(text).toLowerCase();
    if (value.includes("inventory is full")) return player.getInventory().isFull();
    // Wiki transcript: a warning before the start, not a refusal; the levels are needed to finish.
    // Re-fetched (2026-12-22) as "Without the required skills or recommended combat level to complete it:".
    if (value.includes("skill levels are lower") || value.includes("without the required skills")) return startWarning(player) !== null;
    if (value.includes("lost the pendant")) return !ownsQuestItem(player, PENDANT_OF_LUCIEN_ITEM_ID);
    if (value.includes("doesn't have a pendant of lucien")) return !ownsQuestItem(player, PENDANT_OF_LUCIEN_ITEM_ID);
    if (value.includes("still has the pendant")) return ownsQuestItem(player, PENDANT_OF_LUCIEN_ITEM_ID);
    if (value.includes("with 42 thieving")) return thievingLevel(player) >= 42;
    if (value.includes("without 42 thieving")) return thievingLevel(player) < 42;
    if (value.includes("chest has arrows")) return false;
    if (value.includes("chest is empty")) return true;
    if (value.includes("no limpwurt roots")) return limpwurtCount(player) === 0;
    if (value.includes("1-19 limpwurt roots")) {
      const count = limpwurtCount(player);
      return count >= 1 && count <= 19;
    }
    if (value.includes("20 limpwurt roots")) return limpwurtCount(player) >= LIMPWURT_REQUIRED;
    if (value.includes("lost the armadyl pendant")) return !ownsQuestItem(player, ARMADYL_PENDANT_ITEM_ID);
    if (value.includes("still has the armadyl pendant")) return ownsQuestItem(player, ARMADYL_PENDANT_ITEM_ID);
    // The Guardians' page after the quest; a worn pendant counts as carried.
    if (value.includes("armadyl pendant in their")) {
      const owns = value.includes("bank") ? ownsQuestItem(player, ARMADYL_PENDANT_ITEM_ID)
        : held(player, ARMADYL_PENDANT_ITEM_ID) || wearingArmadylPendant(player);
      return value.includes("does not have") ? !owns : owns;
    }
    if (value.includes("does not have the staff")) return !held(player, STAFF_OF_ARMADYL_ITEM_ID);
    if (value.includes("has the staff")) return held(player, STAFF_OF_ARMADYL_ITEM_ID);
    return null;
  }

  // ==========================================================================
  // The private Fire Warrior; Lucien's visibility
  // ==========================================================================

  function spawnPrivateNpc(player, id, tile) {
    const npc = api.spawnNpc({
      id,
      x: tile.x,
      y: tile.y,
      z: tile.z,
      wanderRadius: 0,
      owner: player,
      ownerOnly: true,
    });
    // Without this the death task queues the definition's own respawn.
    if (npc) npc.__skipDefaultRespawn = true;
    return npc;
  }

  /**
   * A missed logout leaves a player's private NPCs in the world while the WeakMap
   * forgets them (it is keyed by the discarded player object). Clear any leftover
   * owner NPCs for this player before spawning a fresh set, so logins cannot pile
   * copies on one tile. Ownership is matched by object first, then by username for
   * spawns from an earlier session of the same account.
   */
  function removeStalePrivateSpawns(player, ids) {
    const stale = [];
    api.core.World.getNpcs().forEach((npc) => {
      if (!ids.has(npc.getId()) || !npc.isOwnerOnly?.()) return;
      const owner = npc.getOwner?.();
      if (owner === player || (owner != null && owner.getUsername?.() === player.getUsername())) {
        stale.push(npc);
      }
    });
    for (const npc of stale) api.removeNpc(npc);
  }

  /** A player who gave Lucien the staff finds him at his house until While Guthix Sleeps is over (Wiki, Pendant of Lucien). */
  function staysAtHisHouse(player) {
    if (sideOf(player) !== SIDE_LUCIEN) return false;
    const sequel = { player, key: "while_guthix_sleeps", complete: false };
    api.emitCustomEvent("quest:is-complete", sequel);
    return !sequel.complete;
  }

  /** ikov_lucien_vis for a stage: see the header. */
  function lucienVisibility(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_COMPLETE) return staysAtHisHouse(player) ? 1 : 3;
    if (stage >= STAGE_HELPING_GUARDIANS) return 2;
    if (stage >= STAGE_TRAP_FOUND) return 1;
    return 0;
  }

  function showLucien(player) {
    player.getPacketSender().sendVarbit(LUCIEN_VIS_VARBIT, lucienVisibility(player));
  }

  /**
   * Saves from before the live numbering: 50 crossed the lava, 60 killed the Fire Warrior after
   * crossing, 70 carried the staff on Lucien's side; the steps before them were flags.
   */
  function migrateStages(player) {
    if (player.getAttribute(STAGE_LAYOUT_ATTRIBUTE) === STAGE_LAYOUT) return;
    player.setAttribute(STAGE_LAYOUT_ATTRIBUTE, STAGE_LAYOUT);
    const old = quest.getStage(player);
    if (old <= 0 || old >= STAGE_COMPLETE) return;
    const flag = (key) => player.getAttribute(key) === 1;
    let stage = STAGE_STARTED;
    if (old > STAGE_STARTED) stage = STAGE_CROSSED_LAVA;
    else if (flag(FIRE_WARRIOR_DEFEATED_ATTRIBUTE)) stage = flag(WINELDA_MET_ATTRIBUTE) ? STAGE_MET_WINELDA : STAGE_FIRE_WARRIOR_KILLED;
    else if (flag(TRAP_DOOR_UNLOCKED_ATTRIBUTE)) stage = STAGE_LEVER_PULLED;
    else if (flag(TRAP_DISARMED_ATTRIBUTE)) stage = STAGE_TRAP_FOUND;
    if (stage === STAGE_CROSSED_LAVA && sideOf(player) === SIDE_GUARDIANS) stage = STAGE_HELPING_GUARDIANS;
    if (stage !== old) quest.setStage(player, stage);
  }

  function defeatedFireWarrior(player) {
    return quest.getStage(player) >= STAGE_FIRE_WARRIOR_KILLED;
  }

  function ensureFireWarrior(player) {
    if (defeatedFireWarrior(player)) return null;
    const existing = fireWarriorByPlayer.get(player);
    if (existing) return existing;
    removeStalePrivateSpawns(player, FIRE_WARRIOR_PRIVATE_NPC_IDS);
    const npc = spawnPrivateNpc(player, FIRE_WARRIOR_NPC_ID, FIRE_WARRIOR_TILE);
    if (npc) fireWarriorByPlayer.set(player, npc);
    return npc;
  }

  function removeFireWarrior(player) {
    endFireWarriorScene(player, fireWarriorScenes.get(player));
    const npc = fireWarriorByPlayer.get(player);
    if (!npc) return;
    fireWarriorByPlayer.delete(player);
    api.removeNpc(npc);
  }

  function removeSpawns(player) {
    lucienConversations.delete(player);
    removeFireWarrior(player);
  }

  // ==========================================================================
  // Dialogue hooks
  // ==========================================================================

  /** Wiki: 42 Thieving and 40 Ranged. */
  const RECOMMENDED_COMBAT_LEVEL = 45;
  const REQUIRED_SKILLS = [
    { skill: Skill.THIEVING, level: 42, label: "Thieving" },
    { skill: Skill.RANGED, level: 40, label: "Ranged" },
  ];

  function missingSkillRequirements(player) {
    const skills = player.getSkillManager();
    return REQUIRED_SKILLS.filter((requirement) => skills.getMaxLevel(requirement.skill) < requirement.level);
  }

  /**
   * The Wiki shows the start warning "without the required skills or recommended combat level" but gives only the
   * text for lacking both; the single-cause texts are the ones other quests' transcripts have.
   */
  function startWarning(player) {
    const skills = missingSkillRequirements(player).length > 0;
    const combat = player.getSkillManager().getCombatLevel() < RECOMMENDED_COMBAT_LEVEL;
    if (!skills && !combat) return null;
    const level = `lower than the recommended level of ${RECOMMENDED_COMBAT_LEVEL}.`;
    if (!skills) return `Before starting this quest, be aware that your combat level is ${level}`;
    return "Before starting this quest, be aware that one or more of your skill levels are lower than what is required to fully complete it."
      + (combat ? ` Your combat level is also ${level}` : "");
  }

  // The page hooks the start on "Yes."; live starts it, and hands over the pendant, as Lucien's
  // "Here is my pendant." line opens (the user's rev 243 capture TempleOfIkov tick 276).
  function startQuest(player) {
    if (quest.getStage(player) >= STAGE_STARTED) return;
    quest.setStage(player, STAGE_STARTED);
    player.sendMessage(questStartMessage(player, PAGE));
    if (!ownsQuestItem(player, PENDANT_OF_LUCIEN_ITEM_ID)) giveOrDrop(player, PENDANT_OF_LUCIEN_ITEM_ID);
  }

  /** The chat heads the recordings show, by speaker and words (docs/quests/temple-of-ikov/README.md, "Chat heads"). */
  const CHATHEADS = require("../data/temple-of-ikov-chatheads.json");

  function setRecordedHead(event) {
    const { playing: talk, step, definition } = event;
    if (talk?.page !== PAGE || !step) return;
    const speaker = typeof step.player === "string" ? "player" : step.speaker ?? definition?.getName?.();
    event.expression = CHATHEADS[speaker]?.[step.player ?? step.npc ?? step.text] ?? event.expression;
  }

  // A line, menu or box still on screen after its player was moved away, died or began a teleport goes on to nothing: no
  // stage, item, fight, scroll or next line. A walk closes the chat by itself. Ours: no public recording continues one.
  const QUEST_NPC_IDS = new Set([...LUCIEN_NPC_IDS, ...GUARDIAN_NPC_IDS, WINELDA_NPC_ID, FIRE_WARRIOR_NPC_ID]);
  const QUEST_PAGES = new Set([PAGE, GUARDIAN_PAGE, LUCIEN_PAGE]);
  /** Steps of the two scenes spoken overhead, which nobody continues and which check their player themselves. */
  const SCENE_STEP_IDS = new Set([TAKE_STAFF_ACTION_ID, FIRE_WARRIOR_KNOCKBACK_STEP_ID]);

  /** The tile each player's talk began on, for its menus, whose events don't say. */
  const talkTiles = new WeakMap();

  const isAway = (player) => !player.isRegistered() || player.getHitpoints() <= 0 || player.isDyingReturn() || player.isTeleportingReturn();
  /** Lucien is out of the world as his defeat's line can be continued: that talk is held to its own tile alone. */
  function lostItsPlayer(event) {
    const { player } = event, defeat = lucienDefeats.get(player);
    if (isAway(player)) return true;
    if (!defeat || defeat.npc !== event.npc) return !stillThere(player, placeOf(event));
    return player.getTeleportSerial() !== defeat.teleportSerial || !stillThere(player, { from: event.startedOn });
  }
  const isQuestTalk = (event) => QUEST_NPC_IDS.has(event.npcId) && QUEST_PAGES.has(event.playing?.page)
    && event.step?.presentation !== "overhead" && !SCENE_STEP_IDS.has(event.stepId);

  /**
   * A chat that is not `owner`'s, whatever its kind: a dialogue, or a lone message box (229), menu (219) or item box (193).
   * Without an `owner`, any chat. A scene of ours whose player has one stops there and leaves it be.
   */
  function hasOtherChat(player, owner) {
    const manager = player.getDialogueManager(), sender = player.getPacketSender();
    return (manager.isActive() && (!owner || manager.getOwner() !== owner))
      || (sender.getChatboxGroupId() >= 0 && (!owner || sender.getChatboxOwner() !== owner));
  }

  function endTalk(player) {
    player.getDialogueManager().reset();
    player.getPacketSender().sendInterfaceRemoval();
  }

  /** The last of the line handlers: what they set to happen as the line shows or is continued waits for the check. */
  function holdLine(event) {
    if (!isQuestTalk(event)) return;
    talkTiles.set(event.player, event.startedOn);
    const { before, after } = event;
    if (before) event.before = () => (lostItsPlayer(event) ? endTalk(event.player) : before());
    else if (lostItsPlayer(event)) event.before = () => endTalk(event.player); // reached from a box
    event.after = () => (lostItsPlayer(event) ? endTalk(event.player) : after?.());
  }

  /** An option picked or a step reached: true when the talk ends there. */
  function endsStaleTalk(event) {
    if (!isQuestTalk(event)) return false;
    talkTiles.set(event.player, event.startedOn);
    if (!lostItsPlayer(event)) return false;
    event.handled = true;
    event.end = true;
    return true;
  }

  /** A menu reached from a box. */
  function holdMenu(event) {
    const { player, npc } = event;
    if (isQuestTalk(event) && lostItsPlayer({ player, npc, startedOn: talkTiles.get(player) })) event.handled = true;
  }

  /** Agreeing to help the Guardians hands over the Armadyl pendant (9p_LQ7). */
  function handleDialogueLine(event) {
    setRecordedHead(event);
    const baseId = event.npc?.getId?.();
    if ((baseId === INN_LUCIEN_BASE_ID || baseId === HOUSE_LUCIEN_BASE_ID)
      && ((event.step?.type === "line" && event.step.speaker === "Lucien") || event.step?.npc !== undefined)) {
      // Live heads Lucien's lines with the world NPC's own id (ikov_lucien1/ikov_lucien2).
      event.speakerId = baseId;
      event.speakerName = "Lucien"; // the base NPCs have no name of their own
      if (baseId === INN_LUCIEN_BASE_ID && event.text.startsWith(START_LINE_PREFIX)
        && quest.getStage(event.player) < STAGE_STARTED) {
        const { player } = event;
        event.before = () => startQuest(player);
      }
      if (event.text === LUCIEN_DEFEAT_LINE && lucienDefeats.has(event.player)) event.holdTicks = LUCIEN_DEFEAT_LINE_HOLD_TICKS;
      return;
    }
    if (event.npcId === WINELDA_NPC_ID && WINELDA_INTRO_END_LINES.has(event.text)
      && event.pages?.some(page => page.page === PAGE && page.variants?.includes(WINELDA_INTRO_VARIANT))) {
      // Lines are compiled ahead of time. Mark only when this final line is
      // actually reached, so interrupting or double-clicking cannot skip the introduction.
      // Live: 50 as this last line of her introduction shows (the user's capture tick 1493).
      event.before = () => {
        if (quest.getStage(event.player) === STAGE_FIRE_WARRIOR_KILLED) quest.setStage(event.player, STAGE_MET_WINELDA);
      };
      return;
    }
    if (event.npcId === FIRE_WARRIOR_NPC_ID && event.step?.presentation === "overhead"
      && event.pages?.some(page => page.page === PAGE
        && page.variants?.includes("inside-the-dungeon-opening-door-in-the-fire-warrior-room"))) {
      const scene = fireWarriorScenes.get(event.player);
      event.actors = scene && scene.npc === event.npc && currentFireWarriorScene(event.player, scene)
        ? [scene.npc] : [];
      const blast = event.text === FIRE_WARRIOR_BLAST_LINE;
      // Live (ticks 1356-1360): his second line a tick after the first, the knock-back 3 ticks after that.
      event.overheadTicks = blast ? FIRE_WARRIOR_KNOCKBACK_TICKS : 1;
      event.before = () => {
        if (scene && !currentFireWarriorScene(event.player, scene)) endFireWarriorScene(event.player, scene);
        else if (scene && blast) playFireWarriorBlast(event.player, scene.npc);
        else if (scene) fireWarriorCameraAt(event.player, FIRE_WARRIOR_TILE, WINELDA_CAMERA_PAN);
      };
      return;
    }
    if (!GUARDIAN_NPC_IDS.has(event.npcId)) return;
    if (event.step?.presentation === "overhead"
      && event.pages?.some(page => page.page === PAGE && page.variants?.includes(STAFF_CHALLENGE_VARIANT))) {
      // rsprox.com 20d69018 t1607-1608, 7746f46d t2786-2787: the Guardian turns on the player a tick after the words.
      event.overheadTicks = 1;
      staffChallenges.set(event.player, event.player.getTeleportSerial());
      return;
    }
    // Wiki (Armadyl pendant): a guardian gives another to a player helping them; the transcript's
    // lost-pendant branch shows no hand-over, so this reuses the recorded wording (Ours, as a game message).
    if (event.text === LOST_ARMADYL_PENDANT_LINE && event.step?.player === LOST_ARMADYL_PENDANT_LINE) {
      const { player } = event;
      event.before = () => {
        if (quest.getStage(player) !== STAGE_HELPING_GUARDIANS || sideOf(player) !== SIDE_GUARDIANS
          || ownsQuestItem(player, ARMADYL_PENDANT_ITEM_ID)) return;
        giveOrDrop(player, ARMADYL_PENDANT_ITEM_ID);
        player.sendMessage("The guardian has given you a pendant.");
      };
      return;
    }
    // Live moves the quest to 70 (and Lucien to his attackable form) on the option itself (tick 2506).
    if (event.text === HELP_GUARDIANS_OPTION && event.step?.player === HELP_GUARDIANS_OPTION
      && event.pages?.some(page => page.page === PAGE && page.variants?.includes(GUARDIAN_INTRO_VARIANT))) {
      const { player } = event;
      event.before = () => {
        const stage = quest.getStage(player);
        if (stage < STAGE_CROSSED_LAVA || stage >= STAGE_HELPING_GUARDIANS || sideOf(player) === SIDE_LUCIEN) return;
        player.setAttribute(SIDE_ATTRIBUTE, SIDE_GUARDIANS);
        quest.setStage(player, STAGE_HELPING_GUARDIANS);
      };
    }
  }

  /** "The guardian has given you a pendant." is an objectbox with the pendant (tick 2519), the item given with it. */
  function handOverArmadylPendant(event) {
    const { player } = event;
    const conversation = guardianConversations.get(player);
    const manager = player.getDialogueManager();
    const npc = conversation?.npc;
    const here = player.getLocation(), there = npc?.getLocation();
    const finishHandover = () => {
      event.handled = true;
      event.end = true;
      if (guardianConversations.get(player) === conversation) guardianConversations.delete(player);
    };
    if (!conversation || manager.getOwner() !== conversation.owner || !(manager.getCurrent() instanceof api.core.ActionDialogue)
      || event.npc !== npc || event.npcId !== conversation.npcId || !player.isRegistered() || player.getHitpoints() <= 0
      || !npc?.isRegistered() || npc.getHitpoints() <= 0 || npc.getId() !== conversation.npcId
      || npc.getIndex() !== conversation.npcIndex
      || api.core.World.getNpcs().get(conversation.npcIndex) !== npc
      || (npc.getOwner() != null && npc.getOwner() !== player)
      || npc.getPrivateArea() !== conversation.privateArea || player.getPrivateArea() !== conversation.privateArea
      || here.getZ() !== conversation.plane || there.getZ() !== conversation.plane
      || Math.max(Math.abs(here.getX() - there.getX()), Math.abs(here.getY() - there.getY())) > 1
      || wearingLucienPendant(player) || quest.getStage(player) !== STAGE_HELPING_GUARDIANS
      || sideOf(player) !== SIDE_GUARDIANS) {
      finishHandover();
      return;
    }
    if (!ownsQuestItem(player, ARMADYL_PENDANT_ITEM_ID)) giveOrDrop(player, ARMADYL_PENDANT_ITEM_ID);
    event.box = { items: [ARMADYL_PENDANT_ITEM_ID] };
  }

  function takeLimpwurts(player) {
    let remaining = LIMPWURT_REQUIRED;
    while (remaining > 0 && player.getInventory().getAmount(LIMPWURT_ROOT_ITEM_ID) > 0) {
      player.getInventory().deleteNumber(LIMPWURT_ROOT_ITEM_ID, 1);
      remaining--;
    }
  }

  /** Only the root hand-in is in a public recording; her repeat teleport plays the same scene. */
  function playWineldaTeleport(player, winelda) {
    const { Graphic } = api.core;
    const from = player.getLocation().clone(), to = constructLocation(WINELDA_LANDING_TILE);
    const puff = (at) => player.getPacketSender().sendGlobalGraphic(new Graphic(SMOKEPUFF_SPOTANIM), at);
    const lookAt = (tile, motion) => player.getPacketSender()
      .sendCameraLookAt(tile.x, tile.y, WINELDA_CAMERA_LOOK_HEIGHT, motion);
    ObstacleRunner.run({ player }, [
      { run: () => {
        winelda?.performGraphic(Graphic.atHeight(WINELDA_CAST_SPOTANIM, WINELDA_CAST_HEIGHT));
        player.getPacketSender().sendCameraMoveTo(WINELDA_CAMERA_FROM.x, WINELDA_CAMERA_FROM.y,
          WINELDA_CAMERA_FROM.height, WINELDA_CAMERA_CUT);
        lookAt(from, WINELDA_CAMERA_CUT);
      } },
      { wait: 1 },
      { anim: SMOKEPUFF_DISAPPEAR_ANIM },
      { sound: WINELDA_TELEPORT_SOUND },
      { run: () => puff(from) },
      { wait: 3 },
      { run: () => lookAt(WINELDA_LANDING_TILE, WINELDA_CAMERA_PAN) },
      { wait: 4 },
      { tele: [to.getX(), to.getY(), to.getZ()] },
      { anim: SMOKEPUFF_APPEAR_ANIM },
      { run: () => puff(to) },
      { wait: 3 },
    // The camera comes back however the scene ends, a death or another teleport included.
    ], { keepAnimation: true, onFinish: () => player.getPacketSender().sendCameraReset() });
  }

  function handleAction(event) {
    if (endsStaleTalk(event)) return;
    const { player, npcId, stepId } = event;
    // Wiki transcript: "Lucien has given you another pendant!" as an item box; it drops to the floor
    // when the inventory is full. No public recording.
    if (stepId === LOST_PENDANT_STEP_ID && event.kind === "message" && LUCIEN_NPC_IDS.has(npcId)) {
      if (quest.getStage(player) < STAGE_STARTED || quest.isComplete(player)
        || ownsQuestItem(player, PENDANT_OF_LUCIEN_ITEM_ID)) { event.end = true; return; }
      giveOrDrop(player, PENDANT_OF_LUCIEN_ITEM_ID);
      event.box = { items: [PENDANT_OF_LUCIEN_ITEM_ID] };
      return;
    }
    // The same after the quest, for a player who sided with him (Wiki, Transcript:Lucien). No public recording.
    if (stepId === ANOTHER_LUCIEN_PENDANT_STEP_ID && event.kind === "message" && LUCIEN_NPC_IDS.has(npcId)) {
      if (!quest.isComplete(player) || !staysAtHisHouse(player) || ownsQuestItem(player, PENDANT_OF_LUCIEN_ITEM_ID)) { event.end = true; return; }
      giveOrDrop(player, PENDANT_OF_LUCIEN_ITEM_ID);
      event.box = { items: [PENDANT_OF_LUCIEN_ITEM_ID] };
      return;
    }
    // The Wiki's warning before the start menu, shown as a box as other quests' start warnings are (Ours).
    if (stepId === SKILL_WARNING_STEP_ID && event.kind === "message" && LUCIEN_NPC_IDS.has(npcId)) {
      event.text = startWarning(player) ?? event.text;
      event.box = { statement: true };
      return;
    }
    // An item box with the staff (Wiki transcript); the staff itself goes with the completion below.
    if (stepId === GIVE_STAFF_STEP_ID && event.kind === "message" && LUCIEN_NPC_IDS.has(npcId)) {
      event.box = { items: [STAFF_OF_ARMADYL_ITEM_ID] };
      return;
    }
    if (npcId === FIRE_WARRIOR_NPC_ID && stepId === FIRE_WARRIOR_ATTACK_STEP_ID) {
      const npc = event.npc;
      if (!npc?.isRegistered() || npc.getHitpoints() <= 0 || npc.getOwner() !== player) return;
      event.handled = true;
      event.end = true;
      player.getPacketSender().sendInterfaceRemoval();
      npc.getCombat().attack(player);
      return;
    }
    if (npcId === WINELDA_NPC_ID) {
      if (stepId === WINELDA_ROOT_TELEPORT_STEP_ID) {
        const stage = quest.getStage(player);
        if (stage < STAGE_FIRE_WARRIOR_KILLED || stage >= STAGE_CROSSED_LAVA) return;
        if (limpwurtCount(player) < LIMPWURT_REQUIRED || ObstacleRunner.isBusy(player) || !talkMaySetOff(event)) return;
        takeLimpwurts(player);
        quest.setStage(player, STAGE_CROSSED_LAVA);
        playWineldaTeleport(player, event.npc);
        return;
      }
      if (stepId === WINELDA_REPEAT_TELEPORT_STEP_ID) {
        if (quest.getStage(player) < STAGE_CROSSED_LAVA || ObstacleRunner.isBusy(player) || !talkMaySetOff(event)) return;
        playWineldaTeleport(player, event.npc);
        return;
      }
    }
    if (npcId === FIRE_WARRIOR_NPC_ID && stepId === FIRE_WARRIOR_KNOCKBACK_STEP_ID) {
      const scene = fireWarriorScenes.get(player);
      if (!scene || !scene.played || scene.npc !== event.npc || !currentFireWarriorScene(player, scene)) return;
      // Authored one-step retreat on the entry side, not a claimed retail landing tile.
      const here = player.getLocation();
      if (here.getX() !== FIRE_WARRIOR_DOOR_TILE.x || here.getY() > FIRE_WARRIOR_DOOR_TILE.y) return;
      const destination = here.transform(0, -1);
      if (!api.core.RegionManager.canMovestart(here, destination, player.getSize(), player.getSize(), null)) return;
      const stumble = api.core.CacheDefinitions.getSeqId("human_stumble_back") ?? -1;
      // Direction 0 is the recorded angle 1024: he stumbles back south still facing the door.
      const force = new api.core.ForceMovement(here.clone(), new api.core.Location(0, -1, 0), 30, 56, 0, stumble);
      if (stumble >= 0) player.performAnimation(new api.core.Animation(stumble, STUMBLE_BACK_DELAY));
      // A bounded authored retreat, using the existing force task with exact scene guards.
      const task = new (class extends api.core.ForceMovementTask {
        execute() {
          if (!currentFireWarriorScene(player, scene) || player.getForceMovement() !== force) {
            this.stop();
            return;
          }
          scene.knockedBack = true;
          super.execute();
          scene.teleportSerial = player.getTeleportSerial(); // the landing's own move
          announcedFireWarriors.add(scene.npc);
        }
        stop() {
          super.stop();
          if (!scene.knockedBack) endFireWarriorScene(player, scene); // cut short
        }
      })(player, 1, force);
      scene.knockback = task;
      api.getTaskManager().submit(task);
      return;
    }
    if (GUARDIAN_NPC_IDS.has(npcId) && event.kind === "message") {
      if (stepId === PENDANT_GIVEN_STEP_ID) handOverArmadylPendant(event);
      else if (stepId === HOLY_WATER_STEP_ID) event.box = { statement: true };
      else if (stepId === ANOTHER_ARMADYL_PENDANT_STEP_ID) {
        // Wiki (Armadyl pendant): replaced after the quest for a player who sided with the Guardians.
        if (!quest.isComplete(player) || sideOf(player) === SIDE_LUCIEN
          || ownsQuestItem(player, ARMADYL_PENDANT_ITEM_ID)) { event.end = true; return; }
        giveOrDrop(player, ARMADYL_PENDANT_ITEM_ID);
        event.box = { items: [ARMADYL_PENDANT_ITEM_ID] };
      }
      return;
    }
    if (GUARDIAN_NPC_IDS.has(npcId) && GUARDIAN_ATTACK_STEP_IDS.has(stepId)) {
      const npc = event.npc, overStaff = stepId === TAKE_STAFF_ACTION_ID;
      if (quest.getStage(player) < STAGE_STARTED || !player.isRegistered() || player.getHitpoints() <= 0 || !npc?.isRegistered()
        || api.core.World.getNpcs().get(npc.getIndex()) !== npc || npc.getId() !== npcId
        || (npc.getOwner() != null && npc.getOwner() !== player)
        || npc.getPrivateArea() !== player.getPrivateArea()
        || npc.getLocation().getZ() !== player.getLocation().getZ()
        || (overStaff && (staffChallenges.get(player) !== player.getTeleportSerial()
          || player.getPacketSender().getChatboxGroupId() >= 0))) {
        if (!overStaff) return;
        // His words are overhead: a box on screen is another's. The talk stops here, and the box stays.
        event.handled = true;
        player.getDialogueManager().reset();
        return;
      }
      event.handled = true;
      event.end = true;
      player.getPacketSender().sendInterfaceRemoval();
      // A conversation cannot steal another player's existing fight. Hostility
      // alone is not a permanent branch choice and never hands out the staff.
      const combat = npc.getCombat();
      if (combat.getTarget() == null || combat.getTarget() === player) {
        combat.attack(player);
        // The native engine may refuse an NPC that cannot fight back. Do not
        // seed combat stats or turn a failed attack into an earned permission.
        if (combat.getTarget() === player) guardianChallenges.set(player, { npc,
          privateArea: player.getPrivateArea(), plane: player.getLocation().getZ(), teleportSerial: player.getTeleportSerial() });
      }
      return;
    }
    if (LUCIEN_NPC_IDS.has(npcId) && COMPLETE_ACTION_IDS.has(stepId)) {
      if (stepId === LUCIEN_STAFF_COMPLETE_ACTION_ID) {
        // Preserve the existing atomic hand-in/completion boundary. The earlier
        // prose message is not a second transfer or a durable delivery receipt.
        const conversation = lucienConversations.get(player), npc = event.npc;
        const manager = player.getDialogueManager(), here = player.getLocation(), there = npc?.getLocation();
        event.handled = true;
        if (!conversation || conversation.npc !== npc || conversation.owner !== manager.getOwner()
          || !(manager.getCurrent() instanceof api.core.ActionDialogue)
          || !event.pages?.some(page => page.page === PAGE
            && page.variants?.includes("finishing-up-talking-to-lucien-near-varrock"))
          || !player.isRegistered() || player.getHitpoints() <= 0 || !npc?.isRegistered() || npc.getHitpoints() <= 0
          || !HOUSE_LUCIEN_IDS.has(npcId) || npc.getId() !== HOUSE_LUCIEN_BASE_ID || npc.getIndex() !== conversation.npcIndex
          || api.core.World.getNpcs().get(conversation.npcIndex) !== npc
          || player.getPrivateArea() !== conversation.privateArea || npc.getPrivateArea() !== conversation.privateArea
          || here.getZ() !== conversation.plane || there.getZ() !== conversation.plane
          || Math.max(Math.abs(here.getX() - there.getX()), Math.abs(here.getY() - there.getY())) > 1
          || quest.getStage(player) !== conversation.stage || sideOf(player) !== SIDE_LUCIEN
          || quest.isComplete(player) || !held(player, STAFF_OF_ARMADYL_ITEM_ID)) {
          event.end = true;
          if (lucienConversations.get(player) === conversation) lucienConversations.delete(player);
          return;
        }
        const inventory = player.getInventory(), before = inventory.getAmount(STAFF_OF_ARMADYL_ITEM_ID);
        inventory.deleteNumber(STAFF_OF_ARMADYL_ITEM_ID, 1);
        if (inventory.getAmount(STAFF_OF_ARMADYL_ITEM_ID) !== before - 1) { event.end = true; return; }
        quest.complete(player);
        return;
      }
      // Continuing Lucien's defeat line before the scripted completion completes it there.
      event.handled = true;
      const defeat = lucienDefeats.get(player);
      if (!defeat) return;
      if (hasOtherChat(player, defeat.owner)) { defeat.task.stop(); return; }
      lucienDefeats.delete(player);
      completeByDefeat(player);
    }
  }

  function isWorldStaff(groundItem) {
    const at = groundItem?.getPosition?.();
    return groundItem?.getItem?.()?.getId() === STAFF_OF_ARMADYL_ITEM_ID
      && groundItem.isStaticSpawn() && at?.getX() === STAFF_TABLE_TILE.x
      && at.getY() === STAFF_TABLE_TILE.y && at.getZ() === STAFF_TABLE_TILE.z;
  }

  function hasDefeatedGuardian(player) {
    const permit = defeatedGuardian.get(player);
    if (!permit) return false;
    if (player.isRegistered() && player.getHitpoints() > 0 && player.getPrivateArea() === permit.privateArea
      && player.getLocation().getZ() === permit.plane && player.getTeleportSerial() === permit.teleportSerial) return true;
    defeatedGuardian.delete(player);
    return false;
  }

  function refuseStaff(player, groundItem, source) {
    let reason;
    if (source === "telegrab") reason = "The staff cannot be telekinetically grabbed."; // Our refusal wording; Wiki rule.
    else if (quest.isComplete(player)) reason = "You have completed the quest of the Temple of Ikov.";
    // One they dropped themselves counts against the staff on the table, not against picking it up again.
    else if (ownsAnywhere(api, player, STAFF_OF_ARMADYL_ITEM_ID, { ground: isWorldStaff(groundItem) })) reason = "I already have the staff.";
    else if (isWorldStaff(groundItem) && sideOf(player) === SIDE_GUARDIANS) {
      reason = "You decide not to steal the staff as you have agreed to help the Guardians.";
    } else if (isWorldStaff(groundItem) && quest.getStage(player) < STAGE_STARTED) {
      reason = "You need to start Temple of Ikov before taking this staff."; // Our progression refusal.
    }
    if (reason) player.sendMessage(reason);
    return Boolean(reason);
  }

  function handleStaffPickup(event) {
    if (!isWorldStaff(event.groundItem)) return;
    const { player, groundItem } = event;
    if (refuseStaff(player, groundItem, "pickup")) { event.handled = true; return; }
    if (hasDefeatedGuardian(player)) return; // Continue through the ordinary physical transfer.
    event.handled = true;
    if (hasOtherChat(player)) return; // opened on the way here: the staff waits for another click
    if (player.getInventory().getAddableAmount(groundItem.getItem()) < 1) {
      player.getInventory().full(); return;
    }
    const table = groundItem.getPosition();
    const guardians = player.getLocalNpcs().filter(npc => npc?.isRegistered()
      && npc.getId() === api.core.NpcIdentifiers.GUARDIAN_OF_ARMADYL_2
      && api.core.World.getNpcs().get(npc.getIndex()) === npc
      && (npc.getOwner() == null || npc.getOwner() === player)
      && npc.getPrivateArea() === player.getPrivateArea() && npc.getLocation().getZ() === table.getZ()
      && (npc.getCombat().getTarget() == null || npc.getCombat().getTarget() === player));
    const cost = npc => (npc.getLocation().getX() - table.getX()) ** 2 + (npc.getLocation().getY() - table.getY()) ** 2;
    guardians.sort((a, b) => cost(a) - cost(b));
    const guardian = guardians[0];
    if (!guardian) { player.sendMessage("The staff is guarded."); return; } // Our failure-closed feedback.
    startTranscript(api, player, guardian.getId(), PAGE, STAFF_CHALLENGE_VARIANT, undefined, guardian);
  }

  function handleStaffTransfer(event) {
    if (event.itemId !== STAFF_OF_ARMADYL_ITEM_ID) return;
    if (refuseStaff(event.player, event.groundItem, event.source)
      || (isWorldStaff(event.groundItem) && !hasDefeatedGuardian(event.player))) event.allow = false;
  }

  function handleStaffTelegrab(event) {
    if (event.groundItem?.getItem?.()?.getId() !== STAFF_OF_ARMADYL_ITEM_ID) return;
    refuseStaff(event.player, event.groundItem, "telegrab");
    event.allow = false;
  }

  function handleStaffTaken(event) {
    if (event.source !== "pickup" || event.itemId !== STAFF_OF_ARMADYL_ITEM_ID
      || event.amount !== 1 || !isWorldStaff(event.groundItem) || !hasDefeatedGuardian(event.player)) return;
    const { player } = event;
    if (!held(player, STAFF_OF_ARMADYL_ITEM_ID) || quest.isComplete(player)
      || sideOf(player) === SIDE_GUARDIANS || quest.getStage(player) < STAGE_STARTED) return;
    defeatedGuardian.delete(player);
    // Quest Helper (pinned TempleOfIkov.java): the quest stays at 60 while the staff goes to Lucien.
    player.setAttribute(SIDE_ATTRIBUTE, SIDE_LUCIEN);
    refreshQuestList(player);
  }

  function handleGuardianDeath({ killer, npc, npcId }) {
    const challenge = killer && guardianChallenges.get(killer);
    if (!killer || !npc || !GUARDIAN_NPC_IDS.has(npcId) || challenge?.npc !== npc
      || !killer.isRegistered() || !npc.isRegistered()
      || api.core.World.getNpcs().get(npc.getIndex()) !== npc
      || (npc.getOwner() != null && npc.getOwner() !== killer)
      || npc.getPrivateArea() !== killer.getPrivateArea()
      || npc.getLocation().getZ() !== killer.getLocation().getZ()
      || killer.getPrivateArea() !== challenge.privateArea || killer.getLocation().getZ() !== challenge.plane
      || killer.getTeleportSerial() !== challenge.teleportSerial
      || quest.getStage(killer) < STAGE_STARTED || quest.isComplete(killer)) return;
    guardianChallenges.delete(killer);
    defeatedGuardian.set(killer, challenge);
  }

  /** A natural pre-Winelda kill is independent of her existing lava stage. */
  function handleFireWarriorDeath({ killer, npc, npcId }) {
    if (!killer || npcId !== FIRE_WARRIOR_NPC_ID || !npc
      || fireWarriorByPlayer.get(killer) !== npc || npc.getOwner() !== killer || !npc.isOwnerOnly()
      || !killer.isRegistered() || !npc.isRegistered() || npc.getPrivateArea() !== killer.getPrivateArea()
      || npc.getLocation().getZ() !== killer.getLocation().getZ()
      || quest.getStage(killer) < STAGE_STARTED) return;
    // The actual dying NPC may have zero HP; identity, not positive NPC HP, owns this credit.
    endFireWarriorScene(killer, fireWarriorScenes.get(killer));
    fireWarriorByPlayer.delete(killer);
    if (quest.getStage(killer) < STAGE_FIRE_WARRIOR_KILLED) quest.setStage(killer, STAGE_FIRE_WARRIOR_KILLED);
  }

  /**
   * Beating Lucien (the user's capture TempleOfIkov ticks 3164-3173): his hitpoints reach 0 with
   * no death animation; a tick later his line opens without its continue, two ticks after that he
   * vanishes in smoke (human_smokepuff_tele_disappear, smokepuff sound), he is gone at +7 as the
   * line gains its continue, and the quest completes at +9 whether or not it was continued.
   * Ours (no public recording): another chat opened meanwhile ends it there and stays, and he can be beaten again. One
   * already up as he falls (a level-up from that hit) is no part of it: his line takes its place, as any talk does.
   */
  const LUCIEN_DEFEAT_LINE = "You have defeated me for now! I shall reappear in the North!";
  const LUCIEN_DEFEAT_LINE_HOLD_TICKS = 6;
  const LUCIEN_SMOKE_TICKS = 3;
  const LUCIEN_COMPLETE_TICKS = 9;
  const LEVEL_UP_GROUP = 233; // levelup_display
  const lucienDefeats = new WeakMap();

  function lucienDefeatable(player) {
    return player?.isPlayer?.() && player.isRegistered() && !quest.isComplete(player)
      && quest.getStage(player) === STAGE_HELPING_GUARDIANS && sideOf(player) === SIDE_GUARDIANS;
  }

  function handleLucienBeforeDeath(event) {
    const { npc } = event;
    if (npc?.getId?.() !== HOUSE_LUCIEN_BASE_ID) return;
    const killer = npc.getCombat().getKiller(false);
    if (!lucienDefeatable(killer) || lucienDefeats.has(killer)) return;
    // His defeat is played from here: gone at +7 as captured, even if he was walking (NPCDeathTask).
    event.animateAtOnce = true;
    const defeat = { npc, teleportSerial: killer.getTeleportSerial(), owner: null, task: null };
    lucienDefeats.set(killer, defeat);
    const manager = killer.getDialogueManager(), sender = killer.getPacketSender();
    const opened = sender.getInterruptibleInterfaceOpens();
    // Before his line only a chat opened since he fell counts, and not the next of that hit's level-ups.
    const interrupted = () => hasOtherChat(killer, defeat.owner) && (defeat.owner !== null
      || (sender.getInterruptibleInterfaceOpens() !== opened && !sender.isChatboxInterface(LEVEL_UP_GROUP)));
    let ticks = 0;
    const task = defeat.task = new api.core.Task(1, killer, false), stop = task.stop.bind(task);
    // Cut short (the player dead, moved away, teleporting, in another chat or with their tasks cancelled): his own line closes, and he can be beaten again.
    task.stop = () => {
      stop();
      if (lucienDefeats.get(killer) !== defeat) return;
      lucienDefeats.delete(killer);
      if (!defeat.owner) return;
      sender.closeChatboxFor(defeat.owner);
      if (manager.getOwner() === defeat.owner) manager.reset();
    };
    task.execute = () => {
      ticks++;
      if (lucienDefeats.get(killer) !== defeat || !lucienDefeatable(killer) || isAway(killer)
        || killer.getTeleportSerial() !== defeat.teleportSerial || interrupted()) {
        task.stop();
        return;
      }
      if (ticks === 1) {
        startTranscript(api, killer, HOUSE_LUCIEN_NPC_ID, PAGE, "finishing-up-defeating-lucien", undefined, npc, { scoped: true });
        defeat.owner = manager.getOwner() ?? {};
      }
      if (ticks === LUCIEN_SMOKE_TICKS && npc.isRegistered()) {
        // Capture tick 3167: the animation, a smokepuff map_anim on his tile and an area sound (range 10) everyone
        // near him gets; he is a world NPC, so bystanders see and hear it too.
        npc.performAnimation(new api.core.Animation(SMOKEPUFF_DISAPPEAR_ANIM));
        const at = npc.getLocation().clone();
        killer.getPacketSender().sendGlobalGraphic(new api.core.Graphic(SMOKEPUFF_SPOTANIM), at);
        api.core.Sounds.playAreaSound({ soundId: SMOKEPUFF_SOUND, x: at.getX(), y: at.getY(), level: at.getZ(),
          loops: 1, delay: 0, radius: FIRE_WARRIOR_SOUND_RANGE, source: npc });
      }
      if (ticks >= LUCIEN_COMPLETE_TICKS) {
        lucienDefeats.delete(killer);
        task.stop();
        completeByDefeat(killer);
      }
    };
    api.getTaskManager().submit(task);
  }

  function completeByDefeat(player) {
    if (quest.isComplete(player)) return;
    player.getDialogueManager().reset();
    player.getPacketSender().sendInterfaceRemoval();
    quest.complete(player);
  }

  function fireWarriorSpell() {
    const { Animation, CombatSpells, Graphic, Projectile } = api.core;
    const spell = Object.create(CombatSpells.FIRE_BLAST);
    spell.castAnimation = () => new Animation(FIRE_WARRIOR_CAST_ANIM);
    spell.startGraphic = () => Graphic.atHeight(CombatSpells.FIRE_BLAST.startGraphic().getId(), FIRE_WARRIOR_CAST_HEIGHT);
    spell.endGraphic = () => Graphic.atHeight(CombatSpells.FIRE_BLAST.endGraphic().getId(), FIRE_WARRIOR_IMPACT_HEIGHT);
    spell.castProjectile = (source, target) => Projectile.createProjectile(source, target, 130,
      FIRE_WARRIOR_PROJECTILE_START, FIRE_WARRIOR_PROJECTILE_END, 43, 31);
    spell.maximumHit = () => FIRE_WARRIOR_MAX_HIT;
    spell.hitDelay = () => FIRE_WARRIOR_HIT_DELAY;
    return spell;
  }

  function fireWarriorCombat() {
    const spell = fireWarriorSpell();
    return class FireWarriorCombat extends api.core.MagicCombatMethod {
      start(npc, target) {
        npc.getCombat().setCastSpell(spell);
        super.start(npc, target);
      }
    };
  }

  function canLaunchFireWarriorAttack(player, method) {
    const { Ammunition, CombatType, Equipment, RangedWeapon, WeaponInterfaces } = api.core;
    const arrows = player.getEquipment().get(Equipment.AMMUNITION_SLOT);
    if (method?.type?.() !== CombatType.RANGED || arrows?.getId?.() !== ICE_ARROWS_ITEM_ID || arrows.getAmount() < 1) return false;
    const weapon = player.getWeapon();
    if (weapon && [WeaponInterfaces.DART, WeaponInterfaces.KNIFE, WeaponInterfaces.THROWNAXE,
      WeaponInterfaces.OBBY_RINGS, WeaponInterfaces.BLOWPIPE].filter(Boolean).includes(weapon)) return true;
    return Ammunition.firesFromAmmoSlot(player) &&
      RangedWeapon.getFor(player)?.getAmmunitionData()?.some(ammo => ammo.getItemId() === ICE_ARROWS_ITEM_ID) === true;
  }

  /**
   * With the last arrow gone the player's attack on him goes on one more turn, so it is refused with his boast in
   * place of the empty-quiver message (the user's capture: last arrow 1430, boast 1431, no message, no click).
   */
  function checkFireWarriorAmmo(player) {
    if (player.getCombat().getTarget()?.getId?.() !== FIRE_WARRIOR_NPC_ID || !api.core.Ammunition.firesFromAmmoSlot(player)) return null;
    return player.getEquipment().get(api.core.Equipment.AMMUNITION_SLOT)?.getId() > 0 ? null : true;
  }

  function handleCanAttack(event) {
    const { attacker, target, method } = event;
    // He answers no attack while his door scene plays (the user's rev 243 capture ticks 1353-1364).
    if (attacker?.isNpc?.() && attacker.getId?.() === FIRE_WARRIOR_NPC_ID && target?.isPlayer?.()
      && fireWarriorScenes.get(target)?.npc === attacker && !fireWarriorScenes.get(target).knockedBack) {
      event.allow = false;
      return;
    }
    if (!attacker?.getEquipment || !target) return;
    const targetId = typeof target.getId === "function" ? target.getId() : undefined;
    const lucien = targetId === HOUSE_LUCIEN_BASE_ID;
    if (targetId === FIRE_WARRIOR_NPC_ID && attacker.isPlayer?.() && method) {
      // Judge ordinary attacks before launch; previously queued and reflected damage is unchanged.
      if (canLaunchFireWarriorAttack(attacker, method)) return;
      event.allow = false;
      // Wiki walkthrough: with the wrong weapon or no ice arrows left "he will stop the fight and boast". An arrow
      // still in the air starts him again when it lands (the user's capture: boast 1431, hit 1432, his cast 1434).
      if (target.getCombat().getTarget() === attacker) target.getCombat().reset();
      // The user's capture tick 1431: his boast the tick after the quiver ran out of ice arrows.
      if (!attacker.getDialogueManager?.()?.isActive?.()) {
        startTranscript(api, attacker, FIRE_WARRIOR_NPC_ID, PAGE,
          "inside-the-dungeon-attacking-the-fire-warrior-of-lesarkus-without-ice-arrows", undefined, target);
      }
      return;
    }
    // Lucien instead requires the Armadyl pendant; his transcript explains a refusal.
    if (!lucien || !attacker.isPlayer?.()) return;
    if (wearingArmadylPendant(attacker) && quest.getStage(attacker) === STAGE_HELPING_GUARDIANS) return;
    event.allow = false;
    // Only the player's own attack comes with a method: what asks for a cannon or the like gets no talk.
    if (method && !attacker.getDialogueManager?.()?.isActive?.()) {
      startTranscript(api, attacker, HOUSE_LUCIEN_NPC_ID, PAGE,
        "finishing-up-attacking-lucien-without-wearing-the-armadyl-pendant", undefined, target);
    }
  }

  // ==========================================================================
  // Interactions
  // ==========================================================================

  function npcAction(event) {
    const actions = event.definition?.getActions?.() ?? [];
    return String(actions[event.clickType - 1] ?? "").toLowerCase();
  }

  /** Lucien's visible forms are not indexed, so their Talk-to is played here. */
  function handleNpcInteraction(event) {
    const { player, npcId } = event;
    const action = npcAction(event);
    if (npcId === WINELDA_NPC_ID) {
      if (action !== "talk-to" || !player.isRegistered() || !event.npc?.isRegistered()
        || api.core.World.getNpcs().get(event.npc.getIndex()) !== event.npc) return;
      const variant = selectVariant({ npcId, player });
      if (startTranscript(api, player, npcId, PAGE, variant, undefined, event.npc)) {
        event.handled = true;
      }
      return;
    }
    if (GUARDIAN_NPC_IDS.has(npcId)) {
      const npc = event.npc;
      if (action !== "talk-to" || !player.isRegistered() || !npc?.isRegistered()
        || api.core.World.getNpcs().get(npc.getIndex()) !== npc || npc.getId() !== npcId
        || (npc.getOwner() != null && npc.getOwner() !== player)
        || npc.getPrivateArea() !== player.getPrivateArea()
        || npc.getLocation().getZ() !== player.getLocation().getZ()) return;
      guardianConversations.delete(player);
      const variant = selectVariant({ player, npcId });
      const page = [GUARDIAN_AFTER_HELPING_VARIANT, GUARDIAN_AFTER_LUCIEN_VARIANT].includes(variant) ? GUARDIAN_PAGE : PAGE;
      if (startTranscript(api, player, npcId, page, variant, undefined, npc, { scoped: true })) {
        const owner = player.getDialogueManager().getOwner();
        if (owner) guardianConversations.set(player, { owner, npc, npcId, npcIndex: npc.getIndex(),
          privateArea: player.getPrivateArea(), plane: player.getLocation().getZ(), stage: quest.getStage(player) });
        event.handled = true;
      }
      return;
    }
    if (npcId === INN_LUCIEN_NPC_ID && event.npc?.getId() === INN_LUCIEN_BASE_ID) {
      if (action !== "talk-to") return;
      event.handled = true;
      startTranscript(api, player, npcId, PAGE, selectVariant({ npcId, player }), undefined, event.npc);
      return;
    }
    if ((npcId === HOUSE_LUCIEN_NPC_ID || npcId === HOUSE_LUCIEN_TALK_NPC_ID) && action === "talk-to") {
      const npc = event.npc;
      if (!player.isRegistered() || !npc?.isRegistered() || npc.getId() !== HOUSE_LUCIEN_BASE_ID
        || api.core.World.getNpcs().get(npc.getIndex()) !== npc
        || npc.getPrivateArea() !== player.getPrivateArea() || npc.getLocation().getZ() !== player.getLocation().getZ()) return;
      event.handled = true;
      lucienConversations.delete(player);
      if (quest.isComplete(player)) {
        if (!staysAtHisHouse(player)) return; // hidden from them by now
        startTranscript(api, player, npcId, LUCIEN_PAGE, LUCIEN_AFTER_HELPING_VARIANT, undefined, npc);
        return;
      }
      // Wiki (Pendant of Lucien): once he has moved to his house he gives another pendant to a player still on
      // his errand. The transcript has the exchange only at the inn, so its lost-pendant branch plays here.
      if (lostLucienPendantAtHouse(player)) {
        startTranscript(api, player, npcId, PAGE, "starting-out-talking-to-lucien-again", lostPendantBranch, npc);
        return;
      }
      if (startTranscript(api, player, npcId, PAGE, selectVariant({ npcId, player }), undefined, npc, { scoped: true })) {
        const owner = player.getDialogueManager().getOwner();
        if (owner) lucienConversations.set(player, { owner, npc, npcIndex:npc.getIndex(),
          privateArea:player.getPrivateArea(), plane:player.getLocation().getZ(), stage:quest.getStage(player) });
      }
    }
  }

  function iceChestIndex(location) {
    if ((location?.z ?? 0) !== 0) return -1;
    return ICE_CHEST_TILES.findIndex(([x, y]) => location.x === x && location.y === y);
  }

  function closeIceChest(player, state, index, object) {
    if (iceChestsByPlayer.get(player) !== state || state.open.get(index) !== object) return;
    state.open.delete(index);
    state.timers.get(index)?.stop();
    state.timers.delete(index);
    api.core.ObjectManager.deregister(object, true);
    api.core.ObjectManager.showMapObjectFor(player, ICE_CHEST_CLOSED_ID, object.getLocation());
  }

  function removeIceChests(player) {
    const state = iceChestsByPlayer.get(player);
    if (!state) return;
    for (const [index, object] of state.open) closeIceChest(player, state, index, object);
    iceChestsByPlayer.delete(player);
  }

  /** The open loc as the chest's animation ends; a logout or leaving the dungeon meanwhile drops it. */
  function openIceChest(player, state, index, object) {
    state.opening.delete(index);
    if (iceChestsByPlayer.get(player) !== state || state.open.has(index) || player.isRegistered?.() === false) return;
    if (!api.core.ObjectManager.hideMapObjectFor(player, ICE_CHEST_CLOSED_ID, object.getLocation())) return;
    const opened = new api.core.GameObject(ICE_CHEST_OPEN_ID, object.getLocation().clone(), object.getType(),
      object.getFace(), object.getPrivateArea()).setOwner(player);
    api.core.ObjectManager.register(opened, true);
    state.open.set(index, opened);
    const timer = new api.core.CountdownTask(opened, ICE_CHEST_OPEN_TICKS,
      () => closeIceChest(player, state, index, opened));
    state.timers.set(index, timer);
    api.core.TaskManager.submit(timer);
  }

  function handleIceChest(event, index) {
    const { player, object, objectId } = event;
    // These are shared cache chests; private-instance loc lookup has different ownership semantics.
    if (player.getPrivateArea() || object.getPrivateArea()) return;
    event.handled = true;
    let state = iceChestsByPlayer.get(player);
    if (!state) {
      state = { selected: api.core.Misc.random(0, ICE_CHEST_TILES.length - 1), amount: null, open: new Map(), opening: new Set(), timers: new Map() };
      iceChestsByPlayer.set(player, state);
    }
    const action = String(event.option ?? event.definition?.getInteractions?.()[event.clickType - 1]).toLowerCase();
    if (objectId === ICE_CHEST_CLOSED_ID && action === "open") {
      if (state.open.has(index) || state.opening.has(index)) return;
      state.opening.add(index);
      const sequence = api.core.CacheDefinitions.getSeqId("human_openchest");
      if (sequence != null) player.performAnimation(new api.core.Animation(sequence));
      player.getPacketSender().sendSound(CHEST_OPEN_SOUND, 10, 0);
      // Keyed to this stock, not the player: a cancelled player task would leave the chest stuck "opening".
      api.core.TaskManager.submit(new api.core.CountdownTask(state, ICE_CHEST_OPEN_DELAY_TICKS,
        () => openIceChest(player, state, index, object)));
      return;
    }
    if (objectId !== ICE_CHEST_OPEN_ID || state.open.get(index) !== object) return;
    if (action === "shut") {
      closeIceChest(player, state, index, object);
      return;
    }
    if (action !== "search") return;
    if (index !== state.selected) {
      player.sendMessage("You search the chest, but find nothing.");
      return;
    }
    const amount = state.amount ?? (state.amount = api.core.Misc.random(1, 5));
    if (player.getInventory().getAddableAmount(new Item(ICE_ARROWS_ITEM_ID, amount)) < amount) {
      player.sendMessage("You do not have enough space for the arrows.");
      return;
    }
    player.getInventory().adds(ICE_ARROWS_ITEM_ID, amount);
    // The quest guide explicitly permits searching this same open chest again:
    // it can be selected on consecutive successful searches. Opening is visual
    // state; it does not consume or reroll the one containing stock.
    state.selected = api.core.Misc.random(0, ICE_CHEST_TILES.length - 1);
    state.amount = null;
    // The user's capture: one arrow is "You found an ice arrow!" (tick 1012), more "some ice arrows".
    api.core.ItemStatementDialogue.send(player, ICE_ARROWS_ITEM_ID,
      amount === 1 ? "You found an ice arrow!" : "You found some ice arrows!");
    player.getPacketSender().sendSound(ICE_ARROWS_FOUND_SOUND, 10, 0);
  }

  function matchingFireWarriorScene(player, scene) {
    const npc = scene.npc;
    return fireWarriorScenes.get(player) === scene && fireWarriorByPlayer.get(player) === (npc ?? undefined)
      && player.isRegistered() && player.getHitpoints() > 0 && !defeatedFireWarrior(player)
      && quest.getStage(player) >= STAGE_STARTED && player.getPrivateArea() === null
      && player.getArea() === scene.area && player.getTeleportSerial() === scene.teleportSerial
      && player.getLocation().equals(scene.start) && (!npc || (npc.getOwner() === player && npc.isOwnerOnly()
        && npc.getHitpoints() > 0
        && npc.getPrivateArea() === null && npc.getLocation().getZ() === scene.start.getZ()));
  }

  function currentFireWarriorScene(player, scene) {
    const npc = scene.npc;
    return matchingFireWarriorScene(player, scene) && npc?.isRegistered()
      && api.core.World.getNpcs().get(npc.getIndex()) === npc && npc.isVisible()
      && player.getLocalNpcs().includes(npc);
  }

  /**
   * The one way a scene ends, whatever ends it: its tasks and its talk stop and the player has their camera back, at once.
   * After the knock-back the scene's own task calls it when live gives the camera back.
   */
  function endFireWarriorScene(player, scene) {
    if (!scene || scene.over) return;
    scene.over = true;
    if (fireWarriorScenes.get(player) === scene) fireWarriorScenes.delete(player);
    scene.task?.stop();
    scene.knockback?.stop();
    scene.cancel?.(); // exact scoped owner, preserving a replacement dialogue
    if (scene.camera && player.isRegistered()) player.getPacketSender().sendCameraReset();
  }

  function fireWarriorCameraAt(player, tile, motion) {
    player.getPacketSender().sendCameraLookAt(tile.x, tile.y, FIRE_WARRIOR_CAMERA_HEIGHT, motion);
  }

  /** The Warrior is the owner's private NPC, so his scene effects go to the owner alone. */
  function fireWarriorTileEffect(player, spotanim, tile, sound, { height = 0, delay = 0, soundDelay = 0, soundTile = tile } = {}) {
    const sender = player.getPacketSender(), id = api.core.CacheDefinitions.getSpotanimId(spotanim);
    if (id != null) sender.sendGraphic(api.core.Graphic.atHeight(id, height, delay), tile);
    sender.sendAreaSound(sound, soundTile.getX(), soundTile.getY(), soundTile.getZ(), 1, soundDelay, FIRE_WARRIOR_SOUND_RANGE);
  }

  function playFireWarriorArrival(player, npc) {
    const appear = api.core.CacheDefinitions.getSeqId("human_smokepuff_tele_appear");
    if (appear != null) npc.performAnimation(new api.core.Animation(appear));
    const at = npc.getLocation();
    player.getPacketSender().sendAreaSound(FIRE_TELEPORT_SOUND, at.getX(), at.getY(), at.getZ(), 1, 0, FIRE_WARRIOR_SOUND_RANGE);
  }

  function playFireWarriorBlast(player, npc) {
    const cast = api.core.CacheDefinitions.getSeqId("human_caststrike");
    const casting = api.core.CacheDefinitions.getSpotanimId("fireblast_casting");
    const travel = api.core.CacheDefinitions.getSpotanimId("fireblast_travel");
    if (cast != null) npc.performAnimation(new api.core.Animation(cast));
    if (casting != null) npc.performGraphic(api.core.Graphic.atHeight(casting, 92));
    npc.setPositionToFace(player.getLocation());
    const from = npc.getLocation(), door = constructLocation(FIRE_WARRIOR_DOOR_TILE), sender = player.getPacketSender();
    sender.sendAreaSound(FIREBLAST_CAST_SOUND, from.getX(), from.getY(), from.getZ(), 1, 0, FIRE_WARRIOR_SOUND_RANGE);
    // Recorded flight 76-130 cycles at height 124 (the packet field is a quarter of it), slope 32, start 128.
    if (travel != null) sender.sendProjectile(from, door, 0, 130, travel, 31, 31, null, 76, 32, 128);
    fireWarriorTileEffect(player, "fireblast_impact", door, FIREBLAST_HIT_SOUND,
      { height: 124, delay: 130, soundDelay: 124, soundTile: player.getLocation() });
    fireWarriorScenes.get(player).turnToDoor = true; // the camera, on the scene's next tick
  }

  function beginFireWarriorEncounter(event) {
    const { player, object } = event;
    if (!object || object.getId() !== FIRE_WARRIOR_DOOR_ID || object.getType() !== FIRE_WARRIOR_DOOR_TYPE
      || object.getFace() !== FIRE_WARRIOR_DOOR_FACE || object.getOwner() || object.getPrivateArea()
      || !sameTile(object.getLocation(), FIRE_WARRIOR_DOOR_TILE)
      || api.core.MapObjects.getPrivateArea(player, FIRE_WARRIOR_DOOR_ID, object.getLocation()) !== object) return;
    openFireWarriorDoor(player);
  }

  function openFireWarriorDoor(player) {
    if (quest.getStage(player) < STAGE_STARTED || defeatedFireWarrior(player)
      || !player.isRegistered() || player.getHitpoints() <= 0 || player.getPrivateArea()) return;
    if (fireWarriorScenes.has(player)) return;
    const npc = fireWarriorByPlayer.get(player) ?? null;
    if (npc && announcedFireWarriors.has(npc)) return;
    if (hasOtherChat(player)) return; // opened on the way here: the door waits for another click
    const scene = { npc, start: player.getLocation().clone(), area: player.getArea(),
      teleportSerial: player.getTeleportSerial(), task: null, played: false,
      over: false, camera: false, turnToDoor: false, knockback: null, knockedBack: false, resetIn: FIRE_WARRIOR_CAMERA_RESET_TICKS,
      hold: !npc ? FIRE_WARRIOR_APPEAR_HOLD_TICKS : 0 };
    fireWarriorScenes.set(player, scene);
    // Only a fresh spawn arrives in smoke; one still standing from an interrupted scene just speaks again.
    // Live has the smoke and the camera first and him the next tick (rsprox.com 20d69018 t920-921, 7746f46d t2037-2038).
    if (!npc) fireWarriorTileEffect(player, "smokepuff", constructLocation(FIRE_WARRIOR_TILE), SMOKEPUFF_SOUND);
    const sender = player.getPacketSender();
    sender.sendCameraMoveTo(FIRE_WARRIOR_CAMERA_FROM.x, FIRE_WARRIOR_CAMERA_FROM.y, FIRE_WARRIOR_CAMERA_FROM.height, WINELDA_CAMERA_CUT);
    fireWarriorCameraAt(player, FIRE_WARRIOR_DOOR_TILE, WINELDA_CAMERA_CUT);
    fireWarriorCameraAt(player, FIRE_WARRIOR_TILE, WINELDA_CAMERA_PAN);
    scene.camera = true;
    let left = FIRE_WARRIOR_LOCAL_WAIT_TICKS;
    const task = new (class extends api.core.Task {
      constructor() { super(1, player); }
      execute() {
        if (scene.knockedBack) {
          // They may walk by now. Only a death, a teleport or another chat brings the camera back before its time.
          if (--scene.resetIn <= 0 || player.getHitpoints() <= 0 || hasOtherChat(player, scene.dialogueOwner)
            || player.getTeleportSerial() !== scene.teleportSerial) endFireWarriorScene(player, scene);
          return;
        }
        // Another chat, of any kind, ends the scene and stays: before his first line, over it or after it.
        if (!matchingFireWarriorScene(player, scene) || hasOtherChat(player, scene.dialogueOwner)) {
          endFireWarriorScene(player, scene);
          return;
        }
        if (!scene.npc) {
          scene.npc = ensureFireWarrior(player);
          if (scene.npc) playFireWarriorArrival(player, scene.npc);
          else endFireWarriorScene(player, scene);
          return;
        }
        if (scene.played) {
          if (!currentFireWarriorScene(player, scene)
            || (!scene.knockback && player.getDialogueManager().getOwner() !== scene.dialogueOwner)) {
            endFireWarriorScene(player, scene);
          } else if (scene.turnToDoor) {
            scene.turnToDoor = false;
            fireWarriorCameraAt(player, FIRE_WARRIOR_DOOR_TILE, WINELDA_CAMERA_PAN);
          }
          return;
        }
        if (!currentFireWarriorScene(player, scene)) {
          if (--left <= 0) endFireWarriorScene(player, scene);
          return;
        }
        if (scene.hold > 0) { scene.hold--; return; } // his first line 2 ticks after he appears
        const request = { player, npc: scene.npc, npcId: FIRE_WARRIOR_NPC_ID,
          variant: { page: PAGE, variant: "inside-the-dungeon-opening-door-in-the-fire-warrior-room" },
          exact: true, handled: false };
        scene.played = true;
        api.emitCustomEvent("npc-dialogue:start", request);
        scene.cancel = request.cancel;
        scene.dialogueOwner = player.getDialogueManager().getOwner();
        if (!request.handled || !scene.dialogueOwner) endFireWarriorScene(player, scene);
      }
      stop() {
        super.stop();
        endFireWarriorScene(player, scene);
      }
    })();
    scene.task = task;
    api.getTaskManager().submit(task);
  }

  function guardFireWarriorDoor(event) {
    const { player, object, objectId, location } = event;
    if (objectId !== FIRE_WARRIOR_DOOR_ID || !location || player.getPrivateArea()
      || object.getPrivateArea() || location.x !== FIRE_WARRIOR_DOOR_TILE.x
      || (location.y !== FIRE_WARRIOR_DOOR_TILE.y && location.y !== FIRE_WARRIOR_DOOR_TILE.y + 1)
      || location.z !== 0) return;
    if (!defeatedFireWarrior(player)) {
      event.handled = true;
      // Doors claims this request before later object hooks; trigger here while the wall stays shut.
      beginFireWarriorEncounter(event);
    }
  }

  /**
   * The door of fear from the south without the Pendant of Lucien worn (the user's capture ticks
   * 1159-1222, the Wiki's transcript): the message, and the player stumbles back a tile
   * (human_stumble_back at delay 30, an exact move over cycles 30-56 still facing the door).
   * Wiki (Pendant of Lucien, 10 July 2024): not needed once the quest is complete.
   */
  function guardDoorOfFear(event) {
    const { player, objectId, location } = event;
    if (!DOOR_OF_FEAR_IDS.has(objectId) || !location || location.y !== DOOR_OF_FEAR_Y || location.z !== 0
      || (location.x !== 2661 && location.x !== 2662) || player.getPrivateArea()) return;
    const here = player.getLocation();
    if (here.getY() >= DOOR_OF_FEAR_Y || quest.isComplete(player) || wearingLucienPendant(player)) return;
    event.handled = true;
    if (player.getForceMovement() != null || ObstacleRunner.isBusy(player)) return;
    player.sendMessage("As you reach to open the door a great terror overcomes you!");
    const destination = here.transform(0, -1);
    if (!api.core.RegionManager.canMovestart(here, destination, player.getSize(), player.getSize(), null)) return;
    const stumble = api.core.CacheDefinitions.getSeqId("human_stumble_back") ?? -1;
    const force = new api.core.ForceMovement(here.clone(), new api.core.Location(0, -1, 0), 30, 56, 0, stumble);
    if (stumble >= 0) player.performAnimation(new api.core.Animation(stumble, STUMBLE_BACK_DELAY));
    api.getTaskManager().submit(landing(new api.core.ForceMovementTask(player, 1, force), player));
  }

  function guardBootsStairs(event) {
    if (event.objectId !== BOOTS_STAIRS_DOWN_ID
      || !sameTile(event.object?.getLocation(), BOOTS_STAIRS_DOWN_TILE)) return;
    if (require("../../world/Darkness.plugin.js").hasLightSource(event.player)) return;
    event.handled = true;
    // Wiki transcript (going downstairs without a light source), a box there; no public recording.
    api.core.StatementDialogue.send(event.player, "It's a bit dark down here! You decide not to venture far.");
  }

  function removeBracket(player) {
    const state = bracketByPlayer.get(player);
    if (!state) return;
    bracketByPlayer.delete(player);
    api.core.ObjectManager.deregister(state.object, true);
    api.core.ObjectManager.showMapObjectFor(player, LEVER_BRACKET_ID, state.base.getLocation());
  }

  function showBracket(player, base, id) {
    const old = bracketByPlayer.get(player);
    if (old) api.core.ObjectManager.deregister(old.object, true);
    const object = new api.core.GameObject(id, base.getLocation().clone(), base.getType(), base.getFace(), null)
      .setOwner(player);
    api.core.ObjectManager.register(object, true);
    bracketByPlayer.set(player, { base, object });
  }

  /**
   * The user's capture ticks 708-734: "You fit the lever into the bracket." as a box, the lever leaves
   * the inventory and ikov_mendedlever (87) appears as the box is continued. Pull: macro_lever_switch_down
   * a tick on, ikov_leverdown (88) with the lever sound the tick after, the locked sound on the next
   * three ticks, then the clunking box; the empty bracket is back 19 ticks after the lever went down.
   */
  function handleLeverOnBracket(event) {
    const { player, object, objectId, itemId, location } = event;
    if (objectId !== LEVER_BRACKET_ID || itemId !== ItemIdentifiers.LEVER
      || !sameTile(location, LEVER_BRACKET_TILE) || player.getPrivateArea() || object.getPrivateArea()) return false;
    event.handled = true;
    if (!player.isRegistered() || bracketByPlayer.has(player) || ObstacleRunner.isBusy(player) || !held(player, itemId)
      || api.core.MapObjects.getPrivateArea(player, objectId, object.getLocation()) !== object) return;
    const { DialogueChainBuilder, StatementDialogue, ActionDialogue } = api.core;
    const from = tileOf(player);
    const chain = new DialogueChainBuilder();
    chain.add(new StatementDialogue(0, "You fit the lever into the bracket."));
    chain.add(new ActionDialogue(1, { execute: () => {
      player.getPacketSender().sendInterfaceRemoval();
      if (isAway(player) || !stillThere(player, { from }) || bracketByPlayer.has(player) || !held(player, itemId)) return;
      if (!api.core.ObjectManager.hideMapObjectFor(player, LEVER_BRACKET_ID, object.getLocation())) return;
      player.getInventory().deleteNumber(itemId, 1);
      showBracket(player, object, FITTED_LEVER_ID);
    } }));
    player.getDialogueManager().startDialogues(chain);
  }

  function handleFittedLever(event) {
    const { player, object, objectId, location } = event;
    if (objectId !== FITTED_LEVER_ID || !sameTile(location, LEVER_BRACKET_TILE)
      || player.getPrivateArea() || object.getPrivateArea()) return false;
    event.handled = true;
    const state = bracketByPlayer.get(player);
    if (!player.isRegistered() || state?.object !== object || object.getOwner() !== player || ObstacleRunner.isBusy(player)) return;
    ObstacleRunner.run({ player }, [
      { wait: 1 },
      { anim: api.core.CacheDefinitions.getSeqId("macro_lever_switch_down") ?? -1 },
      { wait: 1 },
      { run: () => {
        if (bracketByPlayer.get(player) !== state) return;
        player.setAttribute(ICE_GATE_UNLOCKED_ATTRIBUTE, 1);
        showBracket(player, state.base, LOWERED_LEVER_ID);
        const lowered = bracketByPlayer.get(player);
        api.core.TaskManager.submit(new api.core.CountdownTask(lowered.object, BRACKET_RESET_TICKS, () => {
          if (bracketByPlayer.get(player) === lowered) removeBracket(player);
        }));
      } },
      { sound: LEVER_SOUND },
      { wait: 1 }, { sound: LOCKED_SOUND },
      { wait: 1 }, { sound: LOCKED_SOUND },
      { wait: 1 }, { sound: LOCKED_SOUND },
      { wait: 1 },
      { run: () => {
        if (!player.isRegistered()) return;
        if (hasOtherChat(player)) player.sendMessage(LEVER_PULL_TEXT); // the box would close it
        else api.core.StatementDialogue.send(player, LEVER_PULL_TEXT);
      } },
    ], { keepAnimation: true });
  }

  function isTrappedLever(event) {
    return event.objectId === TRAPPED_LEVER_ID && sameTile(event.location, TRAPPED_LEVER_TILE)
      && event.player.getPrivateArea() === null && event.object.getPrivateArea() === null;
  }

  function searchTrappedLever(event) {
    if (!isTrappedLever(event)) return false;
    event.handled = true;
    const { player, object } = event;
    if (!player.isRegistered() || ObstacleRunner.isBusy(player)
      || api.core.MapObjects.getPrivateArea(player, TRAPPED_LEVER_ID, object.getLocation()) !== object) return;
    const search = api.core.CacheDefinitions.getSeqId("lever_switch_up_down");
    if (search != null) player.performAnimation(new api.core.Animation(search));
    if (thievingLevel(player) < TRAP_DISARM_LEVEL) {
      api.core.StatementDialogue.send(player, "You find nothing.");
      return;
    }
    // Live: stage 20 and Lucien's move to his house with the box (tick 1281).
    if (quest.getStage(player) === STAGE_STARTED) quest.setStage(player, STAGE_TRAP_FOUND);
    api.core.StatementDialogue.send(player, "You find a trap on the lever! You disable the trap.");
  }

  /** Leaving the dungeon stops a fall part-way; a logout lands it (ObstacleRunner's fast-forward). */
  function stopTrapTask(player) {
    trapTasksByPlayer.get(player)?.stop();
    trapTasksByPlayer.delete(player);
    raiseTrapLever(player);
  }

  /** The pulled lever is the owner's view only; the shared lever never changes. */
  function lowerTrapLever(player, base) {
    raiseTrapLever(player);
    if (!api.core.ObjectManager.hideMapObjectFor(player, TRAPPED_LEVER_ID, base.getLocation())) return;
    const object = new api.core.GameObject(LOWERED_LEVER_ID, base.getLocation().clone(), base.getType(), base.getFace(), null)
      .setOwner(player);
    api.core.ObjectManager.register(object, true);
    const timer = new api.core.CountdownTask(object, TRAP_LEVER_DOWN_TICKS, () => raiseTrapLever(player, object));
    trapLeverDownByPlayer.set(player, { base, object, timer });
    api.core.TaskManager.submit(timer);
  }

  function raiseTrapLever(player, only = null) {
    const state = trapLeverDownByPlayer.get(player);
    if (!state || (only && state.object !== only)) return;
    trapLeverDownByPlayer.delete(player);
    state.timer.stop();
    api.core.ObjectManager.deregister(state.object, true);
    api.core.ObjectManager.showMapObjectFor(player, TRAPPED_LEVER_ID, state.base.getLocation());
  }

  /**
   * Pull, from the tick it is handled (H). Safe (rsprox 912156 ticks 1239-1247, the user's capture
   * tick 1291): the stage moves at H, macro_lever_switch_down at H+1, the lowered lever and its
   * sound at H+2, the lever back 5 ticks later. Unsearched (the user's capture ticks 1257-1266):
   * the same pull, then human_falling_4 with stumble_loop at H+3, the player put down in the spike
   * pit at H+4, one step south with "Ouch!" at H+6 and the 20 damage at H+9.
   */
  function pullTrappedLever(event) {
    if (!isTrappedLever(event)) return false;
    event.handled = true;
    const { player, object } = event;
    if (!player.isRegistered() || ObstacleRunner.isBusy(player) || player.getMovementQueue().isMovementBlocked()
      || api.core.MapObjects.getPrivateArea(player, TRAPPED_LEVER_ID, object.getLocation()) !== object) return;
    const stage = quest.getStage(player);
    const disarmed = stage >= STAGE_TRAP_FOUND || quest.isComplete(player);
    if (stage === STAGE_TRAP_FOUND) quest.setStage(player, STAGE_LEVER_PULLED);
    const pull = api.core.CacheDefinitions.getSeqId("macro_lever_switch_down") ?? -1;
    const steps = [
      { wait: 1 },
      { anim: pull },
      { wait: 1 },
      { run: () => lowerTrapLever(player, object) },
      { sound: LEVER_SOUND },
    ];
    if (!disarmed) {
      steps.push(
        { wait: 1 },
        { anim: api.core.CacheDefinitions.getSeqId("human_falling_4") ?? -1 },
        { sound: STUMBLE_LOOP_SOUND, loops: 10 },
        { wait: 1 },
        { tele: [TRAP_PIT_TILE.x, TRAP_PIT_TILE.y, TRAP_PIT_TILE.z] },
        { wait: 2 },
        { walk: [[TRAP_PIT_TILE.x, TRAP_PIT_TILE.y - 1]], arrive: true },
        { say: "Ouch!" },
        { wait: 3 },
        { hit: TRAP_DAMAGE },
      );
    }
    const task = ObstacleRunner.run({ player }, steps, {
      keepAnimation: true,
      onFinish: () => { if (trapTasksByPlayer.get(player) === task) trapTasksByPlayer.delete(player); },
    });
    trapTasksByPlayer.set(player, task);
  }

  function guardTrapDoor(event) {
    const { player, object, objectId, location } = event;
    if (objectId !== TRAP_DOOR_ID || !location || player.getPrivateArea() || object.getPrivateArea()) return;
    if (location.x !== TRAP_DOOR_TILE.x || (location.y !== TRAP_DOOR_TILE.y && location.y !== TRAP_DOOR_TILE.y + 1)
      || location.z !== 0) return;
    if (quest.getStage(player) >= STAGE_LEVER_PULLED) return;
    event.handled = true;
  }

  /** The spike pit's ladder puts the player on the trapdoor a tick after they reach it, with no climb (tick 1271). */
  function climbOutOfTrapPit(event) {
    const { player, object, objectId } = event;
    if (objectId !== TRAP_PIT_LADDER_ID || !sameTile(object?.getLocation(), TRAP_PIT_LADDER_TILE)
      || player.getPrivateArea() || object.getPrivateArea()) return;
    event.handled = true;
    if (!player.isRegistered() || ObstacleRunner.isBusy(player)
      || api.core.MapObjects.getPrivateArea(player, objectId, object.getLocation()) !== object) return;
    ObstacleRunner.run({ player }, [{ wait: 1 }, { tele: [TRAP_EXIT_TILE.x, TRAP_EXIT_TILE.y, TRAP_EXIT_TILE.z] }]);
  }

  function guardIceGate(event) {
    const { player, object, objectId, location } = event;
    if (!ICE_GATE_IDS.has(objectId) || !location || player.getPrivateArea() || object.getPrivateArea()) return;
    // The generic double-door handler retains IDs89/90 and moves each leaf one tile south.
    if ((location.x !== 2661 && location.x !== 2662)
      || (location.y !== 9803 && location.y !== 9802) || location.z !== 0) return;
    if (quest.isComplete(player) || player.getAttribute(ICE_GATE_UNLOCKED_ATTRIBUTE) === 1) return;
    event.handled = true;
    // Wiki transcript (opening the south gate while it's still locked), a box there; no public recording.
    api.core.StatementDialogue.send(player, "The door won't open!");
  }

  function handleObjectInteraction(event) {
    const { player, objectId, location } = event;
    if (objectId === FIRE_WARRIOR_DOOR_ID && sameTile(location, FIRE_WARRIOR_DOOR_TILE)) {
      if (quest.getStage(player) < STAGE_STARTED || quest.isComplete(player)) return;
      if (defeatedFireWarrior(player)) return;
      event.handled = true;
      beginFireWarriorEncounter(event);
      return;
    }
    // The wall to the Guardians is a walk-over door in Doors.plugin.js; Push asks it to open.
    if (objectId === PUSH_WALL_ID && sameTile(location, PUSH_WALL_TILE)) {
      const wall = api.core.MapObjects.get(PUSH_WALL_ID, constructLocation(PUSH_WALL_TILE), null);
      if (!wall) return;
      event.handled = true;
      api.emitCustomEvent("door:open", { player, object: wall, handled: false });
      return;
    }
    if (objectId === ICE_CHEST_CLOSED_ID || objectId === ICE_CHEST_OPEN_ID) {
      const index = iceChestIndex(location);
      if (index >= 0) handleIceChest(event, index);
    }
  }

  function handleLogin({ player }) {
    migrateStages(player);
    showLucien(player);
    refreshQuestList(player);
  }

  function handleStageChanged({ player, key }) {
    if (key === "temple_of_ikov" || key === "while_guthix_sleeps") showLucien(player);
  }

  // This slice covers the guide's negative displayed-weight region only.
  // Fractional-negative/displayed-zero, heavy falls and recovery keep their
  // current ordinary route; this is not a universal retail weight threshold.
  function documentedBridgeWeight(player) { return player.getWeightKg() < 0; }

  function stopBridgeApproach(player, clearPath = false) {
    const request = bridgeApproaches.get(player);
    if (!request) return;
    bridgeApproaches.delete(player);
    request.task?.stop();
    const queue = player.getMovementQueue();
    if (clearPath && player.getArea() === request.area
      && player.getTeleportSerial() === request.teleportSerial
      && queue.getBlockMovementGeneration() === request.blockGeneration
      && !ObstacleRunner.isBusy(player) && player.getForceMovement() == null
      && queue.getDestination()?.equals(request.approach)) queue.reset();
  }

  function clearBridgeOrigin(player) {
    bridgeOrigins.delete(player);
    if (player.getAttribute(BRIDGE_ORIGIN_ATTRIBUTE) != null
      && player.getAttribute(BRIDGE_ORIGIN_ATTRIBUTE) !== 0) player.setAttribute(BRIDGE_ORIGIN_ATTRIBUTE, 0);
  }

  function rememberBridgeOrigin(player, origin) {
    // Only an actual pre-entry edge creates provenance. Persist through the
    // established PlayerSave attribute contract, not a guessed relog side.
    player.setAttribute(BRIDGE_ORIGIN_ATTRIBUTE, { version: 1, entryX: origin.getX() });
    bridgeOrigins.set(player, { area: player.getArea(), teleportSerial: player.getTeleportSerial() });
  }

  function bridgeOrigin(player) {
    const record = player.getAttribute(BRIDGE_ORIGIN_ATTRIBUTE);
    if (record == null || record === 0) return null;
    const at = player.getLocation(), bound = bridgeOrigins.get(player);
    if (typeof record !== "object" || Array.isArray(record)
      || Object.keys(record).sort().join(",") !== "entryX,version" || record.version !== 1
      || ![BRIDGE_WEST_EDGE, BRIDGE_EAST_EDGE].includes(record.entryX)
      || !(player.getArea() instanceof TempleOfIkovIceChests) || player.getPrivateArea() !== null
      || at.getX() !== 2649 || at.getY() !== BRIDGE_CROSSING_ROW || at.getZ() !== 0
      || (bound && (bound.area !== player.getArea() || bound.teleportSerial !== player.getTeleportSerial()))) {
      clearBridgeOrigin(player); return null;
    }
    // A fresh Player loaded at the saved gap can bind this session only from
    // the persisted pre-entry record. A destination never supplies an entry.
    if (!bound) bridgeOrigins.set(player, { area: player.getArea(), teleportSerial: player.getTeleportSerial() });
    return new api.core.Location(record.entryX, BRIDGE_CROSSING_ROW, 0);
  }

  function stopBridgePassage(player) { bridgePassages.get(player)?.task.stop(); }

  function bridgeSceneCurrent(player, scene) {
    const at = player.getLocation();
    return bridgePassages.get(player) === scene && player.isRegistered()
      && player.getHitpoints() > 0 && !player.isNeedsPlacement()
      && player.getArea() === scene.area && player.getPrivateArea() === scene.privateArea
      && player.getTeleportSerial() === scene.teleportSerial
      && player.getForceMovement() == null
      && player.getAttribute(OBSTACLE_ATTRIBUTE) === scene.task
      && player.getMovementQueue().getBlockMovementGeneration() === scene.lockGeneration
      && at.getZ() === 0 && at.getY() === scene.y
      && at.getX() >= BRIDGE_WEST_BANK && at.getX() <= BRIDGE_EAST_BANK;
  }

  function startBridgePassage(player, request) {
    const at = player.getLocation(), queue = player.getMovementQueue();
    if (!(player.getArea() instanceof TempleOfIkovIceChests) || player.getArea() !== request.area
      || player.getPrivateArea() !== null || player.getTeleportSerial() !== request.teleportSerial
      || !player.isRegistered() || player.getHitpoints() <= 0 || player.isNeedsPlacement()
      || player.busy() || queue.isMovementBlocked() || ObstacleRunner.isBusy(player) || player.getForceMovement() != null
      || bridgePassages.has(player) || (!documentedBridgeWeight(player) && !request.returning)
      || !at.equals(request.approach)) return;
    // Exact cache wall placements bound this scoped scripted walk. No shared
    // collision change or movement:ignore-clipping privilege is granted.
    for (const [x, face] of [[BRIDGE_WEST_EDGE, 2], [BRIDGE_EAST_EDGE, 0]]) {
      const wall = api.core.MapObjects.get(BRIDGE_WALL_ID, new api.core.Location(x, request.y, 0), null);
      if (!wall || wall.getType() !== 0 || wall.getFace() !== face || wall.getOwner() != null) return;
    }
    const bank = new api.core.Location(request.westward ? BRIDGE_WEST_BANK : BRIDGE_EAST_BANK, request.y, 0);
    // Origin is known before run() performs its first immediate step. A resumed
    // scene inherits this prior origin; a new destination never invents one.
    const origin = request.origin.clone();
    if (origin.getY() !== BRIDGE_CROSSING_ROW
      || ![BRIDGE_WEST_EDGE, BRIDGE_EAST_EDGE].includes(origin.getX())) return;
    const scene = { area: request.area, privateArea: null, teleportSerial: request.teleportSerial,
      y: request.y, origin, returning: request.returning === true,
      task: null, expected: null, lockGeneration: null };
    rememberBridgeOrigin(player, origin);
    const target = scene.returning ? origin : bank;
    // A one-step resumed return must remain live until its instance finish is wrapped.
    const steps = [{ walk: [[target.getX(), target.getY()]], arrive: !scene.returning }];
    // Attributed review 5911478216 requirement: retain the existing owned hold
    // through arrival-turn packets, then release on the next owned task tick.
    if (!scene.returning) steps.push({ wait: 1 });
    const task = ObstacleRunner.run({ player }, steps, {
      onFinish: () => {
        if (bridgePassages.get(player) === scene) bridgePassages.delete(player);
        // The original click is consumed, including a successful crossing.
      },
    });
    scene.task = task;
    scene.expected = player.getLocation().clone(); // run() performs its first step immediately.
    scene.lockGeneration = queue.getBlockMovementGeneration();
    bridgePassages.set(player, scene);
    const execute = task.execute.bind(task);
    task.execute = () => {
      if (!bridgeSceneCurrent(player, scene) || !player.getLocation().equals(scene.expected)) {
        task.finish(false); return;
      }
      if (!scene.returning && !documentedBridgeWeight(player) && !player.getLocation().equals(bank)) {
        // Authored interim safety policy, not the unimplemented retail fall:
        // normal steps back to the remembered entry, never a free crossing.
        scene.returning = true;
        // A safety return is not a successful arrival and has no arrival tail.
        task.steps = [];
        task.index = 0;
        task.waitTicks = 0;
        task.walkPath = [[scene.origin.getX(), scene.origin.getY()]];
        task.walkedTiles = 0;
        task.walkArrives = true;
        task.walkTilesPerTick = 1;
      }
      execute();
      if (!task.finished) scene.expected = player.getLocation().clone();
    };
    // The unmodified runner releases CURRENT generic state and fast-forwards on
    // logout. This walk sets no render/animation/force, so finish only its own
    // exact BUSY and movement hold, leaving replacement work/force/render intact.
    task.finish = completed => {
      if (task.finished) return;
      const accepted = completed && !scene.returning && documentedBridgeWeight(player)
        && bridgeSceneCurrent(player, scene) && player.getLocation().equals(bank);
      const here = player.getLocation();
      // Keep the actual prior origin through temporary foreign work and logout
      // only while the same physical gap/scene/serial still matches. No movement
      // is resumed until ordinary input passes the current mobility/owner guards.
      const ownGap = here.getX() === 2649 && here.getY() === scene.y && here.getZ() === 0
        && here.equals(scene.expected) && player.getArea() === scene.area
        && player.getPrivateArea() === scene.privateArea && player.getTeleportSerial() === scene.teleportSerial;
      if (ownGap) rememberBridgeOrigin(player, scene.origin);
      else clearBridgeOrigin(player);
      task.finished = true;
      api.core.Task.prototype.stop.call(task);
      if (player.getAttribute(OBSTACLE_ATTRIBUTE) === task) player.setAttribute(OBSTACLE_ATTRIBUTE, null);
      // BUSY and the movement hold have independent owners.
      if (queue.getBlockMovementGeneration() === scene.lockGeneration) queue.setBlockMovement(false);
      task.complete(accepted);
    };
    task.fastForward = () => task.finish(false);
  }

  function routeBridgeWalk(event) {
    const { player, destination } = event;
    const old = bridgeApproaches.get(player);
    if (old?.routing) return; // The nested native request only routes to this bank.
    stopBridgeApproach(player);
    if (event.handled || !(player.getArea() instanceof TempleOfIkovIceChests) || !destination
      || player.getPrivateArea() !== null || player.busy() || ObstacleRunner.isBusy(player)
      || player.getForceMovement() != null || player.getMovementQueue().isMovementBlocked()
      || bridgePassages.has(player)) return;
    const from = player.getLocation();
    if (from.getZ() !== 0 || destination.z !== 0 || from.getX() < 2630 || from.getX() > 2665
      || from.getY() < 9827 || from.getY() > 9831 || destination.x < 2630 || destination.x > 2665
      || !BRIDGE_ROWS.has(destination.y)) return;
    const withinGap = from.getY() === BRIDGE_CROSSING_ROW && from.getX() === 2649;
    const knownOrigin = withinGap ? bridgeOrigin(player) : null;
    if (withinGap && !knownOrigin) return; // Never infer an entry side from this new click.
    const eligible = documentedBridgeWeight(player);
    if (!eligible && !knownOrigin) return;
    const westward = (from.getX() >= BRIDGE_EAST_EDGE || withinGap) && destination.x <= BRIDGE_WEST_EDGE;
    const eastward = (from.getX() <= BRIDGE_WEST_EDGE || withinGap) && destination.x >= BRIDGE_EAST_EDGE;
    if (!westward && !eastward) return;
    const y = BRIDGE_CROSSING_ROW, queue = player.getMovementQueue();
    const approach = withinGap ? from.clone()
      : new api.core.Location(westward ? BRIDGE_EAST_EDGE : BRIDGE_WEST_EDGE, y, 0);
    const request = { player, area: player.getArea(), teleportSerial: player.getTeleportSerial(),
      blockGeneration: queue.getBlockMovementGeneration(), westward, y, approach,
      origin: knownOrigin ? knownOrigin.clone() : approach.clone(), returning: !eligible,
      routing: false, task: null };
    event.handled = true;
    if (from.equals(request.approach)) { startBridgePassage(player, request); return; }
    bridgeApproaches.set(player, request);
    request.routing = true;
    queue.requestWalk(request.approach);
    request.routing = false;
    if (queue.isMovementBlocked() || ObstacleRunner.isBusy(player)
      || !queue.getDestination()?.equals(request.approach)) {
      stopBridgeApproach(player); return;
    }
    // A uniquely held task polls the real routed approach; it neither imports
    // the non-exported MovementTask nor cancels other tasks by a shared key.
    request.task = new api.core.Task(1, player, false);
    request.task.execute = () => {
      if (bridgeApproaches.get(player) !== request) { request.task.stop(); return; }
      if (player.getArea() !== request.area || player.getPrivateArea() !== null
        || player.getTeleportSerial() !== request.teleportSerial || !player.isRegistered()
        || player.getHitpoints() <= 0 || !documentedBridgeWeight(player)
        || queue.getBlockMovementGeneration() !== request.blockGeneration
        || ObstacleRunner.isBusy(player) || player.getForceMovement() != null) {
        stopBridgeApproach(player, true); return;
      }
      if (player.getLocation().equals(request.approach)) {
        stopBridgeApproach(player); startBridgePassage(player, request); return;
      }
      if (!queue.getDestination()?.equals(request.approach)) stopBridgeApproach(player);
    };
    api.getTaskManager().submit(request.task);
  }

  function handleLogout({ player }) {
    if (player) {
      guardianChallenges.delete(player);
      defeatedGuardian.delete(player);
      guardianConversations.delete(player);
      stopBridgeApproach(player, true);
      stopBridgePassage(player);
      removeSpawns(player);
      removeIceChests(player);
      removeBracket(player);
      stopTrapTask(player);
    }
  }

  // Volatile owner-only chest overlays are discarded when their player leaves the dungeon.
  // This is scene lifecycle cleanup, not an account-persistence or OSRS relog-stock claim.
  class TempleOfIkovIceChests extends api.core.Area {
    postEnter(mobile) {
      if (!mobile.isPlayer()) return;
      // AreaManager assigns getArea() after enter; provenance binds in process.
    }
    /**
     * Wiki walkthrough: after interrupting the player, the Fire Warrior "will not attack until you either attack him
     * first or talk to him". Recorded too: knock-back 1360, the player's attack 1370, his first cast 1374 (the user's
     * rev 243 capture); 1786, 1838 and 1842 in local recording 1002171.
     */
    npcAggression(player, npc) {
      return npc.getId() === FIRE_WARRIOR_NPC_ID ? false : null;
    }
    process(mobile) {
      if (mobile.isPlayer() && !bridgePassages.has(mobile.getAsPlayer())) bridgeOrigin(mobile.getAsPlayer());
    }
    postLeave(mobile, logout) {
      if (!mobile.isPlayer()) return;
      const player = mobile.getAsPlayer();
      guardianChallenges.delete(player);
      defeatedGuardian.delete(player);
      guardianConversations.delete(player);
      stopBridgeApproach(player, true);
      stopBridgePassage(player);
      if (!logout) clearBridgeOrigin(player);
      removeIceChests(player);
      removeBracket(player);
      stopTrapTask(player);
      removeFireWarrior(player);
    }
  }

  quest = registerQuest(api, {
    combatNpcIds: () => [FIRE_WARRIOR_NPC_ID],
    key: "temple_of_ikov",
    name: "Temple of Ikov",
    varpId: VARP_TEMPLE_OF_IKOV,
    varpValue: (stage, player) => stage >= STAGE_COMPLETE && sideOf(player) === SIDE_LUCIEN ? VARP_COMPLETE_FOR_LUCIEN : stage,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 1,
    xpRewards: [
      { skillId: Skill.RANGED.getIndex(), amount: 10500, label: "Ranged" },
      { skillId: Skill.FLETCHING.getIndex(), amount: 8000, label: "Fletching" },
    ],
    // The user's capture tick 3173 and rsprox.com fd848627 tick 3143: a yew longbow, and only these three lines.
    scrollItemId: ItemIdentifiers.YEW_LONGBOW,
    scrollItemZoom: SCROLL_LONGBOW_ZOOM,
    scrollItemPosition: SCROLL_LONGBOW_POSITION,
    completionJingleId: COMPLETION_JINGLE,
    completionJingleLengthMs: 9955,
    buildJournal,
    onReward: grantReward,
  });

  api.registerArea(new TempleOfIkovIceChests([new api.core.Boundary(2624, 2753, 9758, 9916, 0)]));
  api.persistAttribute(WINELDA_MET_ATTRIBUTE, 0);
  api.persistAttribute(STAGE_LAYOUT_ATTRIBUTE, 0);
  api.persistAttribute(BRIDGE_ORIGIN_ATTRIBUTE, 0);
  api.persistAttribute(SIDE_ATTRIBUTE);
  api.persistAttribute(ICE_GATE_UNLOCKED_ATTRIBUTE, 0);
  api.persistAttribute(TRAP_DISARMED_ATTRIBUTE, 0);
  api.persistAttribute(TRAP_DOOR_UNLOCKED_ATTRIBUTE, 0);
  api.persistAttribute(FIRE_WARRIOR_DEFEATED_ATTRIBUTE, 0);
  api.registerNpcCombatMethodProvider(FIRE_WARRIOR_NPC_ID, fireWarriorCombat());
  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:line", handleDialogueLine);
  api.onCustomEvent("npc-dialogue:line", holdLine);
  api.onCustomEvent("npc-dialogue:choice", endsStaleTalk);
  api.onCustomEvent("npc-dialogue:menu", holdMenu);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onNpcInteraction(handleNpcInteraction);
  api.onCustomEvent("ladders:climb", guardBootsStairs);
  api.onObjectInteraction(handleObjectInteraction);
  api.onItemOnObject("Lever", "Lever bracket", handleLeverOnBracket);
  api.onObjectInteraction("Lever", { Pull: handleFittedLever });
  api.onCustomEvent("door:toggle", guardIceGate);
  api.onCustomEvent("door:toggle", guardDoorOfFear);
  api.onCustomEvent("door:toggle", guardFireWarriorDoor);
  api.onObjectInteraction("Lever", { "Search for traps": searchTrappedLever, Pull: pullTrappedLever });
  api.onCustomEvent("door:toggle", guardTrapDoor);
  api.onCustomEvent("ladders:climb", climbOutOfTrapPit);
  api.onCanAttack(handleCanAttack);
  api.registerRangedAmmoHandler({ checkAmmo: checkFireWarriorAmmo, decrementAmmo: () => false });
  api.onNpcDeath(handleFireWarriorDeath);
  api.onNpcBeforeDeath(handleLucienBeforeDeath);
  api.onNpcDeath(handleGuardianDeath);
  api.onGroundItemPickup(handleStaffPickup);
  api.onCustomEvent("ground-items:take", handleStaffTransfer);
  api.onCustomEvent("ground-items:taken", handleStaffTaken);
  api.onCustomEvent("magic:can-telekinetic-grab", handleStaffTelegrab);
  api.onWalkRoute(routeBridgeWalk);
  api.onPlayerLogin(handleLogin);
  api.onCustomEvent("quest:stage-changed", handleStageChanged);
  api.onPlayerLogout(handleLogout);
};
