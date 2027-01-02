/**
 * Holy Grail (members).
 *
 * Every speaking NPC is indexed on the "Holy Grail" transcript page, so the ask
 * King Arthur -> Merlin -> High Priest chain, Galahad's napkin, the Fisher King
 * and Sir Percival's whistle hand-over are all transcript-driven. This plugin
 * selects the variant by stage, answers the page's prose conditions, gives the
 * quest items on the dump's receive actions and runs the world mechanics the
 * transcript only describes. Behaviour follows the OSRS Wiki walkthrough and
 * transcript; stage values, tiles, menus and timings follow the user's RSProx
 * capture of a whole run on live (HolyGrail+SteelRing.bin, revision 243; the
 * ticks quoted below are that capture's).
 *
 * Stages (varp 5): 2 started, 3 spoken to Merlin, 4 spoken to the crone,
 * 8 spoken to the Fisher King, 9 gave Percival the whistle, 10 complete. Each
 * is set when the player continues past one line (tick 321 "I'd enjoy trying
 * that.", 532 Merlin's holy island, 743 the crone's six heads, 2732 "I shall go
 * and see if I can find him.", 3214 Percival's "Ok, I will see you there then!",
 * 3930 Arthur's "Wow! Incredible!"). 7 is the Black Knight Titan beaten
 * without Excalibur (E t12); killing him with it (tick 2388) leaves the varp at 4.
 * Both go on to 8.
 *
 * World mechanics:
 * - The two magic whistles on the top floor of Draynor Manor appear (privately)
 *   only while the player carries Galahad's napkin, topped up on entering the room.
 * - A whistle blown under the tower north-west of Brimhaven crosses into the
 *   Fisher Realm: the withered realm until Percival is king (stage 9), the
 *   restored one (the same map, 128 tiles west) after. Blown in either realm it
 *   returns to the tower. The move is instant, with no animation or message
 *   (ticks 1745, 1751, 3449).
 * - The Black Knight Titan holds the one-tile bridge (his tile is cache-blocked)
 *   and never leaves it (Wiki; idle on 2791,4722 through the whole fight).
 *   He regenerates unless the killing blow lands while Excalibur is wielded; a
 *   valid kill carries the player past him, and he is back 4 ticks after his
 *   removal (the capture removes him at tick 2390 and adds him at 2394; it
 *   beats the Wiki's respawn 5). Every crossing needs a kill until the realm is restored.
 * - The crone appears beside the High Priest as her first line opens (tick
 *   740: added at 2851,3342 facing south, then N, N, NW, N to stand beside the
 *   player, ticks 741-745). She is the player's own, and one only.
 * - Asking the fisherman how to get into the castle leaves a Grail bell by the
 *   dismantled bricks as his last line is continued, one per ask, for 500 ticks
 *   (two lay there at tick 2534); ringing it there takes the player inside.
 * - The feather points to Sir Percival's sacks in Goblin Village, and opening
 *   them with the feather frees him. Once he is found it does nothing.
 * - King Arthur keeps the Grail when the quest completes (tick 3930).
 *
 * - The fairy ring BJR opens once the crone has been spoken to (FairyRings
 *   locks it before) and lands in whichever realm the whistle would.
 *
 * Later details follow public normal-world recordings of revision 243 on rsprox.com, cited as:
 *   A da9e4dcf8a2040388b5ddd5f90ba1af8 (start to the whistles), B 0fbd6c2925f642fab47e62900ccd9fae (the Titan to the end),
 *   C 2868d44e310244c49f1501c15a083ea2 (the whole quest), D c051e554137447bc9633ee0510425c1c (Galahad before the quest),
 *   E 69e77f2e35164ea5bc05ee030bded49a (the Titan beaten without Excalibur).
 *
 * The transcript misses a few things the capture shows, which this plugin adds:
 * the High Priest's "Ask about the Holy Grail Quest." menu (and the crone's
 * "Wait!" once she has spoken), the menus that drop an option once asked,
 * Galahad lending the napkin after "Why did you leave?", King Arthur's line when
 * the feather is already carried, and Merlin's line once the Grail is found.
 *
 * Gaps: when the crone leaves is not recorded (the capture loses her from view
 * 15 ticks after the talk, still wandering); ours removes her once the player is
 * out of view of her or logs out. Talk-to on her (Wiki: her only option) is not
 * recorded either; ours plays her part of the High Priest's Grail talk. The
 * feather's compass directions follow the transcript; the capture's eleven
 * readings do not fit a simple rule around the sacks.
 */
module.exports = function registerHolyGrailQuest(api) {
  const {
    Skill, ItemIdentifiers, NpcIdentifiers, ObjectIdentifiers, Equipment, Location, Item, ItemOnGroundManager,
    DialogueChainBuilder, StatementDialogue,
  } = api.core;
  const { registerQuest, getRegisteredQuests, startTranscript, loadTranscripts } = require("../QuestRuntime");
  const PAGE = "Holy Grail";
  // The whistle-room door opens for two ticks and walks the player through, like the manor's
  // other doors (bug report 2026-12-05; see objects/PassThroughLoc.js).
  const PassThroughLoc = require("../../objects/PassThroughLoc");
  /** whistledoor 22, the top floor's whistle room; its open leaf is the closet's panelled one. */
  const WHISTLE_ROOM_DOOR = ObjectIdentifiers.DOOR_3;
  const WHISTLE_ROOM_DOOR_OPEN = "draynorpanelleddoor_inactive";

  const KING_ARTHUR_NPC_IDS = new Set([
    NpcIdentifiers.KING_ARTHUR,
    NpcIdentifiers.ARTHUR,
    NpcIdentifiers.KING_ARTHUR_2,
    NpcIdentifiers.KING_ARTHUR_3,
  ]);
  const MERLIN_NPC_IDS = new Set([NpcIdentifiers.MERLIN, NpcIdentifiers.MERLIN_2]);
  const HIGH_PRIEST_NPC_IDS = new Set([
    NpcIdentifiers.HIGH_PRIEST,
    NpcIdentifiers.CRONE,
    NpcIdentifiers.HIGH_PRIEST_3,
  ]);
  const SIR_PERCIVAL_NPC_ID = NpcIdentifiers.SIR_PERCIVAL;
  const KING_PERCIVAL_NPC_ID = NpcIdentifiers.KING_PERCIVAL;
  const GALAHAD_NPC_ID = NpcIdentifiers.GALAHAD;
  const FISHERMAN_NPC_ID = NpcIdentifiers.FISHERMAN_2;
  const FISHER_KING_NPC_ID = NpcIdentifiers.THE_FISHER_KING;
  const GRAIL_MAIDEN_NPC_ID = NpcIdentifiers.GRAIL_MAIDEN;
  const BLACK_KNIGHT_TITAN_NPC_ID = NpcIdentifiers.BLACK_KNIGHT_TITAN;
  const CRONE_NPC_ID = NpcIdentifiers.CRONE;
  /** The withered realm's peasants (4060) and the restored realm's (4061). */
  const WITHERED_PEASANT_NPC_ID = NpcIdentifiers.PEASANT;
  const RESTORED_PEASANT_NPC_ID = NpcIdentifiers.PEASANT_2;

  const KNIGHT_VARIANTS = new Map([
    [NpcIdentifiers.SIR_LANCELOT, "asking-the-other-knights-talking-to-sir-lancelot"],
    [NpcIdentifiers.SIR_GAWAIN, "asking-the-other-knights-talking-to-sir-gawain"],
    [NpcIdentifiers.SIR_KAY, "asking-the-other-knights-talking-to-sir-kay"],
    [NpcIdentifiers.SIR_BEDIVERE, "asking-the-other-knights-talking-to-sir-bedivere"],
    [NpcIdentifiers.SIR_PELLEAS, "asking-the-other-knights-talking-to-sir-pellas"],
    [NpcIdentifiers.SIR_LUCAN, "asking-the-other-knights-talking-to-sir-lucan"],
    [NpcIdentifiers.SIR_PELLEAS_3, "asking-the-other-knights-talking-to-sir-pellas"],
    [NpcIdentifiers.SIR_GAWAIN_3, "asking-the-other-knights-talking-to-sir-gawain"],
    [NpcIdentifiers.SIR_KAY_3, "asking-the-other-knights-talking-to-sir-kay"],
  ]);

  /** NPCs whose transcripts this plugin owns; dialogue conditions from anyone else are not ours. */
  const DIALOGUE_NPC_IDS = new Set([
    ...KING_ARTHUR_NPC_IDS,
    ...MERLIN_NPC_IDS,
    ...HIGH_PRIEST_NPC_IDS,
    ...KNIGHT_VARIANTS.keys(),
    SIR_PERCIVAL_NPC_ID,
    KING_PERCIVAL_NPC_ID,
    WITHERED_PEASANT_NPC_ID,
    GALAHAD_NPC_ID,
    FISHERMAN_NPC_ID,
    FISHER_KING_NPC_ID,
    GRAIL_MAIDEN_NPC_ID,
    BLACK_KNIGHT_TITAN_NPC_ID,
  ]);

  const VARP_HOLY_GRAIL = 5;
  const STAGE_STARTED = 2;
  const STAGE_SPOKEN_MERLIN = 3;
  const STAGE_SPOKEN_CRONE = 4;
  /** The Titan beaten without Excalibur (E t12). Saves of older builds have it from his death. */
  const STAGE_TITAN_INVINCIBLE = 7;
  const STAGE_FINDING_PERCIVAL = 8;
  const STAGE_GIVEN_WHISTLE = 9;
  /** Devious Minds' stages from the altar to the dead monk, when its High Priest talk comes first. */
  const DEVIOUS_MINDS_ALTAR_STAGE = 6;
  const DEVIOUS_MINDS_DEAD_MONK_STAGE = 8;
  const STAGE_COMPLETE = 10;

  const NAPKIN_ITEM_ID = ItemIdentifiers.HOLY_TABLE_NAPKIN;
  const MAGIC_WHISTLE_ITEM_ID = ItemIdentifiers.MAGIC_WHISTLE;
  const GRAIL_BELL_ITEM_ID = ItemIdentifiers.GRAIL_BELL;
  const MAGIC_FEATHER_ITEM_ID = ItemIdentifiers.MAGIC_GOLD_FEATHER;
  const HOLY_GRAIL_ITEM_ID = ItemIdentifiers.HOLY_GRAIL;
  const EXCALIBUR_ITEM_ID = ItemIdentifiers.EXCALIBUR;
  /** 1978, the drinkable cup of tea (712 is the display one). */
  const CUP_OF_TEA_ITEM_ID = ItemIdentifiers.CUP_OF_TEA_2;

  // Under the tower north of the Brimhaven gold rocks, where the six heads point
  // (Quest Helper's whistle zone; the capture's blows at 2741,3233 failed and at
  // 2741,3235 and 2742,3236 worked). Blowing in the realm comes back to 2741,3235 (tick 1751).
  const WHISTLE_AREA = { minX: 2740, maxX: 2743, minY: 3234, maxY: 3237 };
  const BRIMHAVEN_TILE = { x: 2741, y: 3235, z: 0 };
  // The withered realm is the restored realm's map 128 tiles east. Both arrivals
  // are on the east bank, before the Titan's bridge (2806,4715 at tick 1745, 2678,4715 at 3449).
  const REALM_OFFSET_X = 128;
  const WITHERED_REALM_BOUNDS = { minX: 2740, maxX: 2815, minY: 4665, maxY: 4740 };
  const RESTORED_REALM_BOUNDS = { minX: 2600, maxX: 2700, minY: 4665, maxY: 4740 };
  const WITHERED_ARRIVAL_TILE = { x: 2806, y: 4715, z: 0 };
  const RESTORED_ARRIVAL_TILE = { x: WITHERED_ARRIVAL_TILE.x - REALM_OFFSET_X, y: WITHERED_ARRIVAL_TILE.y, z: 0 };
  // The bridge is one tile wide (y 4722) over the river at x 2790-2792; the
  // Titan's tile in its middle is cache-blocked, so a kill steps the player over.
  const TITAN_TILE = { x: 2791, y: 4722, z: 0 };
  const BRIDGE_EAST_TILE = { x: 2792, y: 4722, z: 0 };
  const BRIDGE_WEST_TILE = { x: 2790, y: 4722, z: 0 };
  // The Grail bell lies north of the dismantled bricks (2761-2762, 4693);
  // ringing it within four tiles of them takes the player inside.
  const BELL_TILE = { x: 2762, y: 4694, z: 0 };
  const BRICK_TILES = [{ x: 2761, y: 4693, z: 0 }, { x: 2762, y: 4693, z: 0 }];
  const BELL_RADIUS = 4;
  /** The capture's bells were seen with 480 and 491 ticks left about 20 ticks after each ask. */
  const BELL_DESPAWN_TICKS = 500;
  /** grail_bell, as it is rung (B t678, t685; C t7367). */
  const BELL_SOUND = 3018;
  /** How near the Grail Maiden who answers stands: one 5 tiles away did, with 8 to the nearest nobody came (B t691, t683). */
  const MAIDEN_ANSWER_DISTANCE = 5;
  /** Tick 740: the crone is added here, facing south, as her first line opens. */
  const CRONE_SPAWN_TILE = { x: 2851, y: 3342, z: 0 };
  /** Ours: she goes once the player is further than this from her (out of view). */
  const CRONE_VIEW_DISTANCE = 15;
  /** Ours: how often an existing crone checks whether her player is still in view. */
  const CRONE_CHECK_TICKS = 5;
  /** Tick 2574: moved here as "Somehow you are now inside the castle." shows. */
  const CASTLE_INSIDE_TILE = { x: 2761, y: 4692, z: 0 };
  // The whistle room south of Professor Oddenstein, top floor of Draynor Manor (Quest Helper's
  // magicWhistleRoom); the door at 3106,3361 lands on its north row.
  const WHISTLE_ROOM_ZONE = { minX: 3104, maxX: 3112, minY: 3357, maxY: 3361, levels: [2] };
  const WHISTLE_TABLE_TILE = { x: 3107, y: 3359, z: 2 };
  const WHISTLES_ON_TABLE = 2;
  /** They lie there this long, never public (A t725, C t6609). */
  const WHISTLE_DESPAWN_TICKS = 35;
  // Sir Percival is trapped in the sacks in the east house of Goblin Village.
  // He steps out south-west of the sacks (tick 3176).
  const SACKS_TILE = { x: 2962, y: 3506, z: 0 };
  const PERCIVAL_TILE = { x: 2961, y: 3505, z: 0 };
  const PERCIVAL_HOUSE = { minX: 2958, maxX: 2963, minY: 3504, maxY: 3508 };
  const FEATHER_NEARBY_RADIUS = 5;
  /** Underground maps start here; the feather does not work in dungeons. */
  const DUNGEON_MIN_Y = 6400;
  const PERCIVAL_REVEALED_ATTRIBUTE = "holy-grail:percival-revealed";

  const NAPKIN_ACTION_ID = "IWEKeT";
  const FEATHER_ACTION_ID = "QFSQAR";
  const WHISTLE_ACTION_IDS = new Set(["xUC5cW", "2gqQDZ"]);
  const COMPLETE_ACTION_ID = "MtgzHp";
  const TELEPORT_ACTION_ID = "jbdCvp";
  const TEA_RECEIVE_ACTION_IDS = new Set(["7SPxqF", "rAfHgn"]);
  /** "Sir Galahad gives you a cup of tea." on each of his four paths. */
  const TEA_MESSAGE_IDS = new Set(["UM_Nt9", "B7B2V7", "y1Y3N3", "lIuD4R"]);
  const SACK_OPENED_MESSAGE_ID = "VHDHnK";
  const INSIDE_CASTLE_MESSAGE_ID = "TXKuhf";
  /** "Ting-a-ling-a-ling!", away from the bricks and by them. */
  const BELL_RUNG_MESSAGE_IDS = ["Afwqnt", "d7cNoK"];
  const FEATHER_GIVEN_MESSAGE_ID = "Vfcrb6";
  /** The transcript's boxed lines ({{tbox}}); its other messages are chat ({{mes}}). */
  const STATEMENT_MESSAGE_IDS = new Set([
    "Nf9LIy", // Arthur: the combat level warning
    "J6t5U2", "-FDStc", // Galahad hangs a kettle over the fire (before the quest too, D t1300)
    ...TEA_MESSAGE_IDS,
    "TCOaoy", // Galahad passes you a small cloth
    "rp1SrY", // I am the Black Knight Titan!
    ...BELL_RUNG_MESSAGE_IDS,
    INSIDE_CASTLE_MESSAGE_ID,
    "UgU-C8", SACK_OPENED_MESSAGE_ID,
    ...WHISTLE_ACTION_IDS,
  ]);
  const TITAN_CHALLENGE_OPTION = "Okay, have at ye oh evil knight!";
  /** Each ask's bell lies there from the tick this line is continued (B t637, C t7309, from the time it had left later). */
  const FISHERMAN_BELL_LINE = "You must be blind then. There's ALWAYS bells there when I go to the castle.";

  /** Continuing past these lines sets the stage (see the header for the ticks). */
  const STAGE_LINES = new Map([
    ["I'd enjoy trying that.", { from: [0], to: STAGE_STARTED }],
    ["I believe there is a holy island somewhere not far away... I'm not entirely sure... I spent too long inside that crystal! Anyway, go and talk to someone over there.",
      { from: [STAGE_STARTED], to: STAGE_SPOKEN_MERLIN }],
    ["Go to where the six heads face, blow the whistle and away you go!", { from: [STAGE_SPOKEN_MERLIN], to: STAGE_SPOKEN_CRONE }],
    ["I shall go and see if I can find him.", { from: [STAGE_SPOKEN_CRONE, STAGE_TITAN_INVINCIBLE], to: STAGE_FINDING_PERCIVAL }],
    ["Ok, I will see you there then!", { from: [STAGE_FINDING_PERCIVAL], to: STAGE_GIVEN_WHISTLE }],
  ]);

  // King Arthur's start prompt (tick 319); the dump leaves the menu's title blank.
  const START_PROMPT = "Start the Holy Grail quest?";
  const START_ACCEPT_LINE = "I'd enjoy trying that.";
  // The High Priest's menu (tick 725), which the transcript leaves out.
  const PRIEST_ASK_OPTION = "Ask about the Holy Grail Quest.";
  const PRIEST_POLITE_OPTION = "Make polite conversation.";
  const PRIEST_POLITE_LINE = "Enjoy your stay here. May it be spiritually uplifting!";
  // The crone's "Wait!" (tick 768) once she has told the player of the six heads.
  const CRONE_WAIT_LINE = "Wait!";
  // King Arthur when the player already has a feather (tick 2961).
  const FEATHER_CARRIED_LINE = "You've got one of the feathers somewhere - off you go.";
  // Merlin once the Grail is carried (tick 3880).
  const MERLIN_GRAIL_LINE = "My magic powers tell me that you have discovered the Grail! Take it to Arthur immediately!";
  // Galahad's "Why did you leave?" goes on to lend the napkin (ticks 1030-1032).
  const GALAHAD_KEEPSAKE_LINE = "Leaving was tough for me, so I took this small cloth from the table as a keepsake.";
  const GALAHAD_ITEM_OPTION = "I seek an item from the realm of the Fisher King.";
  const GALAHAD_BORROW_LINE = "I don't suppose I could borrow that? It could come in useful on my quest.";
  /** Percival's "How did you end up in a sack?" ends on this action, which goes back to his menu (tick 3198). */
  const PERCIVAL_MENU_ACTION_ID = "qp35mx";

  /**
   * Menus that change as options are asked, as captured. `options` is the menu the
   * player sees after asking `chosen` (null: the first time it is shown).
   */
  const CRONE_MENU = ["What are the six heads?", "What's a Fisher King?", "Ok, I will go searching.", "What do you mean by the whistle?"];
  const CRONE_REALM_OPTION = "The point of realm crossing?";
  const GALAHAD_GRAIL_MENU = ["So how can I find it?", "What are you talking about?", "Why did you leave?",
    "Why didn't you bring the Grail with you?", "Well, I'd better be going then."];
  const FISHER_KING_MENU = ["How did you know what I have been doing?", "I seek the Holy Grail.", "You don't look too well."];
  const FISHER_KING_LOOK_OPTION = "Do you mind if I have a look around?";
  const PERCIVAL_MENU = ["How did you end up in a sack?", "Come with me, I shall make you a king.", "Your father wishes to speak to you."];

  let quest;

  const hasItem = (player, itemId) => player.getInventory().getAmount(itemId) > 0;
  const ownsGrail = (player) => hasItem(player, HOLY_GRAIL_ITEM_ID);

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>I returned the Holy Grail to Camelot.</str>",
        "<str>Percival took his father's place in the Fisher Realm.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage >= STAGE_GIVEN_WHISTLE) {
      return ["Percival has returned to the Fisher Realm. I should take", "the <col=800000>Holy Grail</col> back to <col=800000>King Arthur</col>."];
    }
    if (stage >= STAGE_FINDING_PERCIVAL) {
      return ["The Fisher King wants his son <col=800000>Percival</col>, a Knight", "of the Round Table, to return to his castle."];
    }
    if (stage >= STAGE_SPOKEN_CRONE) {
      return ["A crone told me to blow a whistle where the six stone", "heads face to reach the <col=800000>Fisher King</col>."];
    }
    if (stage >= STAGE_SPOKEN_MERLIN) {
      return ["<str>King Arthur sent me to recover the Holy Grail.</str>", "Merlin suggested a holy island, or <col=800000>Sir Galahad</col>."];
    }
    if (stage >= STAGE_STARTED) {
      return ["<str>King Arthur sent me to recover the Holy Grail.</str>", "I should speak to <col=800000>Merlin</col> in his Camelot workshop."];
    }
    return ["I can start this quest by talking to <col=800000>King Arthur</col> in <col=800000>Camelot</col>."];
  }

  function grantReward(player) {
    player.getSkillManager().addExperiences(Skill.PRAYER, 11000);
    player.getSkillManager().addExperiences(Skill.DEFENCE, 15300);
  }

  function questComplete(player, key) {
    const entry = getRegisteredQuests().find((registered) => registered.key === key);
    return Boolean(entry && entry.isComplete(player));
  }

  function merlinsCrystalIncomplete(player) {
    const merlinsCrystal = getRegisteredQuests().find((entry) => entry.key === "merlins_crystal");
    return Boolean(merlinsCrystal && !merlinsCrystal.isComplete(player));
  }

  function arthurVariant(player, stage) {
    if (stage >= STAGE_COMPLETE) {
      // King's Ransom has its own after-quest lines.
      if (questComplete(player, "kings_ransom")) return null;
      return { page: "King Arthur", variant: "standard-dialogue-after-completing-holy-grail" };
    }
    if (stage >= STAGE_GIVEN_WHISTLE) {
      return ownsGrail(player) ? "talking-to-king-arthur-2" : "talking-to-merlin-updating-king-arthur";
    }
    if (stage >= STAGE_FINDING_PERCIVAL) return "talking-to-king-arthur";
    if (stage >= STAGE_SPOKEN_MERLIN) return "talking-to-merlin-updating-king-arthur";
    if (stage >= STAGE_STARTED) return "starting-off-subsequent-dialogue-with-king-arthur";
    return "starting-off";
  }

  function merlinVariant(player, stage) {
    if (stage >= STAGE_COMPLETE) {
      if (questComplete(player, "kings_ransom")) return null;
      return { page: "Merlin", variant: "after-holy-grail" };
    }
    if (stage < STAGE_STARTED) return null;
    return "talking-to-merlin";
  }

  function inBounds(place, bounds) {
    const { x, y } = coords(place);
    return x >= bounds.minX && x <= bounds.maxX && y >= bounds.minY && y <= bounds.maxY;
  }

  function percivalVariant(stage) {
    if (stage >= STAGE_COMPLETE) return { page: "Sir Percival", variant: "standard-dialogue-after-holy-grail-in-the-goblin-village" };
    if (stage >= STAGE_GIVEN_WHISTLE) return "talking-to-sir-percival-subsequent-dialogue-with-sir-percival";
    if (stage >= STAGE_FINDING_PERCIVAL) return "talking-to-sir-percival";
    return null;
  }

  function selectVariant({ npcId, player, npc }) {
    const stage = quest.getStage(player);
    const during = stage >= STAGE_STARTED && stage < STAGE_COMPLETE;
    if (KING_ARTHUR_NPC_IDS.has(npcId)) {
      // Arthur's Merlin's Crystal start comes first; Holy Grail only opens once it is done.
      if (merlinsCrystalIncomplete(player)) return null;
      return arthurVariant(player, stage);
    }
    if (MERLIN_NPC_IDS.has(npcId)) {
      // Merlin's Crystal owns Merlin until it is finished; Holy Grail's chain only starts after Arthur.
      if (merlinsCrystalIncomplete(player)) return null;
      return merlinVariant(player, stage);
    }
    // The High Priest's Grail talk opens from his own menu (talkToHighPriest).
    if (npcId === GALAHAD_NPC_ID) return during ? "talking-to-sir-galahad" : null;
    if (npcId === FISHERMAN_NPC_ID) return "talking-to-the-fisherman";
    if (npcId === FISHER_KING_NPC_ID) return "talking-to-the-fisher-king";
    if (npcId === GRAIL_MAIDEN_NPC_ID) {
      const place = npc?.getLocation?.() ?? player.getLocation();
      return inBounds(place, RESTORED_REALM_BOUNDS)
        ? { page: "Grail Maiden", variant: "talking-to-them-inside-the-castle" }
        : "ringing-the-grail-bell-talking-to-a-grail-maiden";
    }
    if (npcId === SIR_PERCIVAL_NPC_ID) return percivalVariant(stage);
    if (KNIGHT_VARIANTS.has(npcId)) {
      // The Grail round-table talk is only Holy Grail's after Merlin's Crystal and its own start.
      if (merlinsCrystalIncomplete(player) || !during) return null;
      return KNIGHT_VARIANTS.get(npcId);
    }
    if (npcId === WITHERED_PEASANT_NPC_ID) return "talking-to-the-fisherman-peasant";
    if (npcId === RESTORED_PEASANT_NPC_ID) return { page: "Peasant", variant: "standard-dialogue-after-holy-grail" };
    return null;
  }

  function answerCondition({ player, npcId, text }) {
    if (!DIALOGUE_NPC_IDS.has(npcId)) return null;
    const value = String(text).toLowerCase();
    const skills = player.getSkillManager();
    const combat = typeof skills.getCombatLevel === "function" ? skills.getCombatLevel() : 999;
    if (value.includes("combat level is less than 50")) return combat < 50;
    if (value.includes("combat level is more than 50")) return combat >= 50;
    if (value.includes("talked to the high priest of entrana first")) return quest.getStage(player) >= STAGE_SPOKEN_CRONE;
    // The Titan's defeat lines play when he dies (handleTitanDeath), not when he is challenged.
    if (value.includes("defeats the black knight titan") || value.includes("uses the excalibur")) return false;
    if (value.includes("does not have the whistle")) return !hasItem(player, MAGIC_WHISTLE_ITEM_ID);
    if (value.includes("has the magic whistle")) return hasItem(player, MAGIC_WHISTLE_ITEM_ID);
    if (value.includes("loses the feather")) return !hasItem(player, MAGIC_FEATHER_ITEM_ID);
    // A player who already has a feather is told so on the hand-over line (handleMessage).
    if (value.includes("does not have enough inventory space")) return player.getInventory().isFull() && !hasItem(player, MAGIC_FEATHER_ITEM_ID);
    if (value.includes("has one free inventory space")) return !player.getInventory().isFull() || hasItem(player, MAGIC_FEATHER_ITEM_ID);
    if (value.includes("talks to him again")) return false;
    if (value.includes("rings the grail bell but is not by")) return !byTheBricks(player.getLocation());
    if (value.includes("at least four tiles by the dismantled bricks")) return byTheBricks(player.getLocation());
    // The sack prose belongs to opening the sack (openSacks), not to talking to Percival after.
    if (value.includes("prods at the sacks")) return false;
    if (value.includes("attempts to open the sack")) return openingSack.has(player);
    return null;
  }

  /** Wiki: 20 Attack. */
  const ATTACK_REQUIREMENT = 20;

  function meetsSkillRequirements(player) {
    return player.getSkillManager().getMaxLevel(Skill.ATTACK) >= ATTACK_REQUIREMENT;
  }

  function notifySkillRequirements(player) {
    if (!meetsSkillRequirements(player)) {
      player.sendMessage(
        `You need an Attack level of at least ${ATTACK_REQUIREMENT} to start this quest.`
      );
    }
  }

  /**
   * King Arthur's "Yes." is refused here when the requirements are not met; the
   * quest itself starts once the player continues past "I'd enjoy trying that."
   * (STAGE_LINES). The same NPC and choice text accept Merlin's Crystal's start
   * while that quest is incomplete, and that choice is not ours.
   */
  function refuseStart(choice) {
    const { player, option } = choice;
    if (quest.getStage(player) !== 0 || merlinsCrystalIncomplete(player)) return;
    if (String(option ?? "").replace(/[^a-z]/gi, "").toLowerCase() !== "yes") return;
    if (meetsSkillRequirements(player)) return;
    notifySkillRequirements(player);
    choice.end = true;
  }

  /** Sets the stage once the player continues past its line (STAGE_LINES). */
  function advanceStage(player, npcId, text) {
    const step = STAGE_LINES.get(text);
    if (!step || !DIALOGUE_NPC_IDS.has(npcId)) return;
    if (!step.from.includes(quest.getStage(player))) return;
    if (step.to === STAGE_STARTED && (merlinsCrystalIncomplete(player) || !meetsSkillRequirements(player))) return;
    // Tick 3214: the whistle leaves the inventory on the same tick as stage 9.
    if (step.to === STAGE_GIVEN_WHISTLE) player.getInventory().deleteNumber(MAGIC_WHISTLE_ITEM_ID, 1);
    quest.setStage(player, step.to);
  }

  function handleLine(request) {
    const { player, npcId, text } = request;
    if (!DIALOGUE_NPC_IDS.has(npcId)) return;
    // Tick 740: she is added as her first line opens, not when the option is picked.
    if (HIGH_PRIEST_NPC_IDS.has(npcId) && request.step?.speaker === "Crone") {
      const shown = request.before;
      const priest = request.npc ?? null;
      request.before = () => {
        shown?.();
        const known = croneByPlayer.has(player);
        const crone = showCrone(player, priest);
        // The player turns to her on each of her lines (ticks 740, 742, 755, 768); once she has
        // walked over she faces the player too (from tick 755).
        if (known && crone) {
          player.setPositionToFace(crone.getLocation());
          crone.setPositionToFace?.(player.getLocation());
        }
      };
    }
    if (npcId === GRAIL_MAIDEN_NPC_ID && request.playing?.variant === BELL_VARIANT) {
      const shown = request.before;
      request.before = () => {
        shown?.();
        faceMaiden(player);
      };
    }
    if (npcId === FISHERMAN_NPC_ID && text === FISHERMAN_BELL_LINE) {
      const said = request.after;
      request.after = () => {
        said?.();
        leaveBell(player);
      };
      return;
    }
    if (STAGE_LINES.has(text)) {
      const before = request.after;
      request.after = () => {
        before?.();
        advanceStage(player, npcId, text);
      };
      return;
    }
    // "Why did you leave?" ends on the keepsake line in the transcript; live goes on to lend it.
    if (npcId === GALAHAD_NPC_ID && text === GALAHAD_KEEPSAKE_LINE && !hasItem(player, NAPKIN_ITEM_ID)) {
      request.after = () => startTranscript(api, player, GALAHAD_NPC_ID, PAGE, "talking-to-sir-galahad", lendNapkinSteps, request.npc ?? null);
    }
  }

  /** The napkin hand-over from "I seek an item from the realm of the Fisher King.", from its borrow line on. */
  function lendNapkinSteps(raw) {
    const option = optionsIn(raw).find((entry) => entry.text === GALAHAD_ITEM_OPTION);
    const steps = option?.steps ?? [];
    const from = steps.findIndex((step) => step.player === GALAHAD_BORROW_LINE);
    return from >= 0 ? steps.slice(from) : [];
  }

  /** Every menu option in a list of transcript steps, nested ones included. */
  function optionsIn(steps, found = []) {
    for (const step of steps ?? []) {
      if (step?.type === "choice") {
        for (const option of step.options ?? []) {
          found.push(option);
          optionsIn(option.steps, found);
        }
      } else if (Array.isArray(step?.steps)) {
        optionsIn(step.steps, found);
      }
    }
    return found;
  }

  /** The page's option nodes by text, for menus the capture shows with options from elsewhere. */
  let pageOptions = null;
  function pageOption(text) {
    if (!pageOptions) {
      pageOptions = new Map();
      const record = loadTranscripts(api)?.[PAGE];
      for (const steps of Object.values(record?.variants ?? {})) {
        for (const option of optionsIn(steps)) {
          // A bare jump ("same as above") is not the option's own body.
          const body = (option.steps ?? []).some((step) => step.player || step.type === "line");
          if (body && !pageOptions.has(option.text)) pageOptions.set(option.text, option);
        }
      }
    }
    return pageOptions.get(text);
  }

  /** Picks `texts` from the menu being shown, else from the page. */
  function menuOptions(notice, texts) {
    const shown = [...(notice.options ?? []), ...(notice.history ?? []).flatMap((menu) => menu?.step?.options ?? [])];
    return texts.map((text) => shown.find((option) => option.text === text) ?? pageOption(text)).filter(Boolean);
  }

  /**
   * Menus as captured: King Arthur's start prompt, Galahad's napkin option only
   * while the napkin is not carried, and the menus that drop the option just asked.
   */
  function adjustMenu(notice) {
    const { player, npcId } = notice;
    if (!DIALOGUE_NPC_IDS.has(npcId)) return;
    const texts = (notice.options ?? []).map((option) => option.text);
    const chosen = notice.chosen ?? null;
    if (KING_ARTHUR_NPC_IDS.has(npcId) && texts.join("|") === "Yes.|No."
      && notice.options[0]?.steps?.some((step) => step.player === START_ACCEPT_LINE)) {
      notice.prompt = START_PROMPT;
      return;
    }
    if (texts.includes(GALAHAD_ITEM_OPTION) && hasItem(player, NAPKIN_ITEM_ID)) {
      notice.options = notice.options.filter((option) => option.text !== GALAHAD_ITEM_OPTION);
      return;
    }
    if (texts.includes("Ok, I will go searching.")) {
      // Ticks 743, 757, 778, 787: the first four, less the one just asked; the realm crossing follows the six heads.
      // Her "initial" jumps return to her own menu, not the High Priest's question before it.
      const history = notice.history ?? [];
      for (let i = history.length - 1; i >= 0; i--) {
        if ((history[i]?.step?.options ?? []).some((option) => option.text === PRIEST_ASK_OPTION)) history.splice(i, 1);
      }
      const wanted = CRONE_MENU.filter((text) => text !== chosen);
      if (chosen === CRONE_MENU[0]) wanted.push(CRONE_REALM_OPTION);
      notice.options = menuOptions(notice, wanted);
      return;
    }
    if (texts.includes("Why did you leave?")) {
      // Ticks 995, 1002, 1021: four of the five, leaving out the one just asked (at first, the goodbye).
      const leaveOut = GALAHAD_GRAIL_MENU.includes(chosen) ? chosen : GALAHAD_GRAIL_MENU[4];
      notice.options = menuOptions(notice, GALAHAD_GRAIL_MENU.filter((text) => text !== leaveOut));
      return;
    }
    if (texts.includes(FISHER_KING_MENU[2]) && chosen === FISHER_KING_MENU[0]) {
      // Tick 2680: after "How did you know...", the other two and "Do you mind if I have a look around?".
      notice.options = menuOptions(notice, [FISHER_KING_MENU[1], FISHER_KING_MENU[2], FISHER_KING_LOOK_OPTION]);
      return;
    }
    if (texts.includes(PERCIVAL_MENU[1]) && chosen === PERCIVAL_MENU[0]) {
      // Tick 3198: back to his menu without the sack question.
      notice.options = menuOptions(notice, PERCIVAL_MENU.slice(1));
    }
  }

  /**
   * The High Priest asks first (tick 725); "Ask about the Holy Grail Quest." goes on into
   * the Grail talk, and once the crone has spoken she opens with "Wait!" (tick 768).
   */
  function talkToHighPriest({ player, npcId, npc }) {
    if (!HIGH_PRIEST_NPC_IDS.has(npcId)) return false;
    const stage = quest.getStage(player);
    if (stage < STAGE_SPOKEN_MERLIN || stage >= STAGE_COMPLETE) return false;
    if (deviousMindsAtPriest(player)) return false;
    return startTranscript(api, player, npcId, PAGE, "talking-to-the-high-priest-of-entrana", (raw) => {
      const [greeting, ...rest] = raw;
      const grail = grailTalk(rest, stage);
      return [greeting, {
        type: "choice",
        options: [
          { text: PRIEST_ASK_OPTION, steps: grail },
          { text: PRIEST_POLITE_OPTION, steps: [{ ...greeting, text: PRIEST_POLITE_LINE }] },
        ],
      }];
    }, npc);
  }

  /** The Grail talk after the priest's greeting; once the crone has spoken she opens with "Wait!" (tick 768). */
  function grailTalk(steps, stage) {
    const grail = [...steps];
    const crone = grail.findIndex((step) => step.speaker === "Crone");
    if (stage >= STAGE_SPOKEN_CRONE && crone >= 0) {
      grail.splice(crone, 0, { ...grail[crone], text: CRONE_WAIT_LINE });
    }
    return grail;
  }

  /** Ours (not recorded): Talk-to on the crone plays her part of the High Priest's Grail talk. */
  function talkToCrone({ player, npcId, npc }) {
    if (npcId !== CRONE_NPC_ID) return false;
    const stage = quest.getStage(player);
    if (stage < STAGE_SPOKEN_MERLIN || stage >= STAGE_COMPLETE) return false;
    return startTranscript(api, player, npcId, PAGE, "talking-to-the-high-priest-of-entrana", (raw) => {
      const grail = grailTalk(raw.slice(1), stage);
      return grail.slice(Math.max(0, grail.findIndex((step) => step.speaker === "Crone")));
    }, npc);
  }

  /** Devious Minds' High Priest stages (6-8) speak first, as Desert Treasure I defers to them. */
  function deviousMindsAtPriest(player) {
    const request = { player, key: "devious_minds", stage: 0 };
    api.emitCustomEvent("quest:get-stage", request);
    return request.stage >= DEVIOUS_MINDS_ALTAR_STAGE && request.stage <= DEVIOUS_MINDS_DEAD_MONK_STAGE;
  }

  /** Merlin once the Grail is carried (tick 3880); the transcript has no line for it. */
  function talkToMerlin({ player, npcId, npc }) {
    if (!MERLIN_NPC_IDS.has(npcId) || merlinsCrystalIncomplete(player)) return false;
    const stage = quest.getStage(player);
    if (stage < STAGE_GIVEN_WHISTLE || stage >= STAGE_COMPLETE || !ownsGrail(player)) return false;
    return startTranscript(api, player, npcId, PAGE, "talking-to-merlin", (raw) => {
      const merlin = raw.find((step) => step.speaker === "Merlin");
      return merlin ? [{ ...merlin, text: MERLIN_GRAIL_LINE }] : [];
    }, npc);
  }

  function handleChoice(choice) {
    const { player, npc, npcId, option } = choice;
    if (KING_ARTHUR_NPC_IDS.has(npcId)) {
      refuseStart(choice);
      return;
    }
    if (npcId === BLACK_KNIGHT_TITAN_NPC_ID && option === TITAN_CHALLENGE_OPTION) {
      // Wiki: not aggressive until spoken to.
      npc?.getCombat?.()?.attack?.(player);
    }
  }

  function giveOnce(player, itemId, label) {
    if (hasItem(player, itemId) || player.getInventory().isFull()) return;
    player.getInventory().adds(itemId, 1);
    if (label) player.sendMessage(label);
  }

  /** Reads a Location or a plain { x, y, z } into tile numbers. */
  function coords(value) {
    return {
      x: typeof value?.getX === "function" ? value.getX() : value?.x,
      y: typeof value?.getY === "function" ? value.getY() : value?.y,
      z: typeof value?.getZ === "function" ? value.getZ() : value?.z ?? 0,
    };
  }

  const toLocation = (tile) => new Location(tile.x, tile.y, tile.z);

  function within(place, tile, radius) {
    const from = coords(place);
    return from.z === tile.z
      && Math.abs(from.x - tile.x) <= radius
      && Math.abs(from.y - tile.y) <= radius;
  }

  function inFisherRealm(location) {
    // The Grail castles' upper floors are planes 1 and 2, so ignore the plane.
    return inBounds(location, WITHERED_REALM_BOUNDS) || inBounds(location, RESTORED_REALM_BOUNDS);
  }

  function inWhistleArea(location) {
    const { z } = coords(location);
    return z === 0 && inBounds(location, WHISTLE_AREA);
  }

  function byTheBricks(location) {
    return BRICK_TILES.some((tile) => within(location, tile, BELL_RADIUS));
  }

  function statement(player, text, after) {
    const chain = new DialogueChainBuilder();
    chain.add(new StatementDialogue(0, text));
    if (after) chain.add(new api.core.ActionDialogue(1, { execute: after }));
    player.getDialogueManager().startDialogues(chain);
  }

  /**
   * The whistle travels between the Brimhaven tower and the Fisher Realm. It follows the usual
   * teleport rules (busy, Tele Block, areas that forbid it), but the move itself is instant: no
   * animation, graphic or message on the tick it is blown (ticks 1745, 1751, 3449).
   */
  function whistleTo(player, tile) {
    const { TeleportHandler } = api.core;
    const destination = toLocation(tile);
    if (!TeleportHandler.checkReqs(player, destination)) return;
    TeleportHandler.confirm(player, destination, () => player.moveTo(destination));
  }

  function describeTeleports({ list }) {
    for (const [key, name, tile] of [["brimhaven", "Brimhaven tower", BRIMHAVEN_TILE],
      ["withered", "Fisher Realm (withered)", WITHERED_ARRIVAL_TILE], ["restored", "Fisher Realm (restored)", RESTORED_ARRIVAL_TILE]]) {
      list.push({ path: ["Items", "Magic whistle"], key, name, tile: [tile.x, tile.y, tile.z] });
    }
  }

  function blowWhistle({ player }) {
    const location = player.getLocation();
    if (inFisherRealm(location)) {
      whistleTo(player, BRIMHAVEN_TILE);
      return;
    }
    if (!inWhistleArea(location)) {
      statement(player, "The whistle makes no noise. It will not work in this location.");
      return;
    }
    const restored = quest.getStage(player) >= STAGE_GIVEN_WHISTLE;
    whistleTo(player, restored ? RESTORED_ARRIVAL_TILE : WITHERED_ARRIVAL_TILE);
  }

  /**
   * BJR: the cache's tile is in the restored realm; before Percival is king the
   * ring there is the withered realm's, 128 tiles east (as the whistle).
   */
  function resolveFairyRingDestination(request) {
    const { player, code, destination } = request;
    if (code !== "BJR" || !destination || quest.getStage(player) >= STAGE_GIVEN_WHISTLE) return;
    request.destination = new Location(destination.getX() + REALM_OFFSET_X, destination.getY(), destination.getZ());
  }

  const BELL_VARIANT = "ringing-the-grail-bell";

  /** Ringing the bell by the dismantled bricks: the transcript's two conditions pick the outcome. */
  function ringGrailBell({ player }) {
    startTranscript(api, player, GRAIL_MAIDEN_NPC_ID, PAGE, BELL_VARIANT);
  }

  /** The player turns to the nearest Grail Maiden as she answers the bell (B t691, C t7370). */
  function faceMaiden(player) {
    const at = coords(player.getLocation());
    const distance = (npc) => {
      const { x, y, z } = coords(npc.getLocation());
      return z === at.z ? Math.max(Math.abs(x - at.x), Math.abs(y - at.y)) : Infinity;
    };
    const maidens = player.getLocalNpcs()
      .filter((npc) => npc.getId() === GRAIL_MAIDEN_NPC_ID && distance(npc) <= MAIDEN_ANSWER_DISTANCE)
      .sort((a, b) => distance(a) - distance(b));
    if (maidens.length) player.setPositionToFace(maidens[0].getLocation());
  }

  /**
   * The feather points to Percival's sacks: in his house, near them, or a compass direction.
   * Once he has the whistle it does nothing (ticks 3226, 3400, 3429).
   */
  function blowFeather({ player }) {
    if (quest.getStage(player) !== STAGE_FINDING_PERCIVAL) {
      player.sendMessage("Nothing interesting happens.");
      return;
    }
    const location = coords(player.getLocation());
    if (location.z !== 0 || location.y >= DUNGEON_MIN_Y) {
      player.sendMessage("The feather doesn't seem to work here...");
      return;
    }
    if (inBounds(location, PERCIVAL_HOUSE)) {
      player.sendMessage("The feather points at the sacks.");
      return;
    }
    const dx = SACKS_TILE.x - location.x;
    const dy = SACKS_TILE.y - location.y;
    if (Math.abs(dx) <= FEATHER_NEARBY_RADIUS && Math.abs(dy) <= FEATHER_NEARBY_RADIUS) {
      player.sendMessage("The feather points to somewhere nearby.");
      return;
    }
    const northSouth = dy > 0 ? "north" : "south";
    const eastWest = dx > 0 ? "east" : "west";
    if (Math.abs(dx) === Math.abs(dy)) player.sendMessage(`The feather points to the ${northSouth}${eastWest}.`);
    else if (Math.abs(dx) > Math.abs(dy)) player.sendMessage(`The feather points to the ${eastWest}.`);
    else player.sendMessage(`The feather points to the ${northSouth}.`);
  }

  /** Private ground items of `itemId` the player has lying on `tile`. */
  function lyingFor(player, itemId, tile) {
    return ItemOnGroundManager.ownedBy(player.getUsername()).filter((groundItem) => {
      const position = groundItem.getPosition();
      return groundItem.getItem().getId() === itemId
        && position.getX() === tile.x && position.getY() === tile.y && position.getZ() === tile.z;
    });
  }

  function leaveForPlayer(player, itemId, tile, count, despawnDelay) {
    for (let lying = lyingFor(player, itemId, tile).length; lying < count; lying++) {
      ItemOnGroundManager.registerLocation(player, new Item(itemId, 1), toLocation(tile), player.getPrivateArea(),
        { goesGlobal: false, despawnDelay });
    }
  }

  /** Wiki: the two whistles are only perceived while carrying the napkin; re-entering the room respawns them. */
  function enterWhistleRoom({ player }) {
    if (!hasItem(player, NAPKIN_ITEM_ID)) return;
    leaveForPlayer(player, MAGIC_WHISTLE_ITEM_ID, WHISTLE_TABLE_TILE, WHISTLES_ON_TABLE, WHISTLE_DESPAWN_TICKS);
  }

  /**
   * The whistle room's door (22, whistledoor): opens for two ticks and walks the player through
   * to the other side, both ways. The capture has no recording of this door, so its leaf and
   * sound follow the panelled doors' captured pattern. Before-interaction, because Doors claims
   * every plain "Door" Open by name first and would only swing it.
   */
  function openWhistleRoomDoor(event) {
    if (event.handled || event.objectId !== WHISTLE_ROOM_DOOR) return;
    const { player, object } = event;
    const wall = api.core.CacheDefinitions.getLocId("inviswall");
    const leaf = api.core.CacheDefinitions.getLocId(WHISTLE_ROOM_DOOR_OPEN);
    if (wall == null || leaf == null) return;
    const at = object.getLocation();
    const face = object.getFace() & 3;
    const [dx, dy] = PassThroughLoc.PAST_EDGE[face];
    const restore = PassThroughLoc.swapLocs(api.core,
      [[object.getId(), at.getX(), at.getY(), at.getZ()]],
      [
        [wall, at.getX(), at.getY(), at.getZ(), 0, face],
        [leaf, at.getX() + dx, at.getY() + dy, at.getZ(), 0, (face + 1) & 3],
      ]);
    player.getPacketSender().sendSoundEffect(62, 1, 0); // door_open, as the panelled doors
    PassThroughLoc.walk(api, player, [PassThroughLoc.wallDoorDestination(object, player.getLocation())]);
    api.core.TaskManager.submit(new api.core.CountdownTask(null, 2, restore));
    event.handled = true;
  }

  /**
   * Each ask leaves another bell for 500 ticks (the capture had two lying at once,
   * tick 2534), but none while one is carried, and none once the quest is done.
   */
  function leaveBell(player) {
    if (quest.getStage(player) >= STAGE_COMPLETE || hasItem(player, GRAIL_BELL_ITEM_ID)) return;
    ItemOnGroundManager.registerLocation(player, new Item(GRAIL_BELL_ITEM_ID, 1), toLocation(BELL_TILE), player.getPrivateArea(),
      { goesGlobal: false, despawnDelay: BELL_DESPAWN_TICKS });
  }

  /** The Grail can't be taken before Percival is king, nor twice. */
  function pickUpGrail(event) {
    if (event.groundItemId !== HOLY_GRAIL_ITEM_ID) return;
    const { player } = event;
    if (ownsGrail(player)) {
      statement(player, "You feel that taking more than one Holy Grail might be greedy...");
      event.handled = true;
      return;
    }
    if (quest.getStage(player) < STAGE_GIVEN_WHISTLE) {
      statement(player, "You feel that the Grail shouldn't be moved. You must complete some task here before you are worthy.");
      event.handled = true;
    }
  }

  /**
   * Wiki: "He does not move from his tile." The capture's Titan stays idle on 2791,4722 while the
   * player steps away and back (tick 2387). Rooted on every add, so a respawned copy is too
   * (Nightmare Zone's Titans are other ids).
   */
  function rootTitan({ npc }) {
    if (npc?.getId?.() !== BLACK_KNIGHT_TITAN_NPC_ID) return;
    npc.getMovementQueue().reset().setBlockMovement(true);
  }

  /** The player whose hit last landed on each Titan: Excalibur must be wielded for the killing blow. */
  const lastTitanHitter = new WeakMap();

  function trackTitanHit({ npc, hit }) {
    if (npc?.getId?.() !== BLACK_KNIGHT_TITAN_NPC_ID) return;
    const attacker = hit?.getAttacker?.();
    if (attacker?.isPlayer?.()) lastTitanHitter.set(npc, attacker.getAsPlayer?.() ?? attacker);
  }

  function wieldsExcalibur(player) {
    return player.getEquipment().get(Equipment.WEAPON_SLOT)?.getId?.() === EXCALIBUR_ITEM_ID;
  }

  const TITAN_VARIANT = "encountering-the-black-knight-titan";
  /** His two lines in place of his death (E t12-18), as live colours them; the transcript has the first as a message. */
  const TITAN_INVINCIBLE_LINES = ["<col=ff0000>Puny mortal... <col=ff0000>You cannot defeat me...", "<col=ff0000>I... <col=ff0000>Am... <col=ff0000>INVINCIBLE!!!"]
    .map((text) => ({ type: "line", speaker: "Black Knight Titan", text }));

  /** Wiki: without Excalibur he regenerates to full; with it the player may pass. */
  function handleTitanDeath(event) {
    const { npc } = event;
    if (npc?.getId?.() !== BLACK_KNIGHT_TITAN_NPC_ID) return;
    const player = lastTitanHitter.get(npc) ?? npc.getCombat?.()?.getKiller?.(false);
    lastTitanHitter.delete(npc);
    if (!player) return;
    if (!wieldsExcalibur(player)) {
      event.preventDeath = true;
      npc.setHitpoints(npc.getDefinition().getHitpoints());
      npc.getCombat?.()?.reset?.();
      if (quest.getStage(player) === STAGE_SPOKEN_CRONE) quest.setStage(player, STAGE_TITAN_INVINCIBLE);
      player.sendMessage("Maybe you need something more to beat the titan?");
      startTranscript(api, player, BLACK_KNIGHT_TITAN_NPC_ID, PAGE, TITAN_VARIANT, () => TITAN_INVINCIBLE_LINES);
      return;
    }
    // Tick 2388: the message and the move past him, and the stage stays as it was.
    player.sendMessage("Well done! You have defeated the Black Knight Titan!");
    const east = coords(player.getLocation()).x > TITAN_TILE.x;
    player.getCombat?.()?.reset?.();
    player.moveTo(toLocation(east ? BRIDGE_WEST_TILE : BRIDGE_EAST_TILE));
  }

  /**
   * The dialogue index binds neither the Titan (his lines are boxes, not speech) nor King
   * Percival (only his own page) to the Holy Grail page, so their Talk-to starts it here.
   */
  function talkToTitan({ player, npcId, npc }) {
    if (npcId !== BLACK_KNIGHT_TITAN_NPC_ID || quest.getStage(player) < STAGE_STARTED) return false;
    return startTranscript(api, player, npcId, PAGE, TITAN_VARIANT, undefined, npc);
  }

  function talkToKingPercival({ player, npcId, npc }) {
    if (quest.getStage(player) < STAGE_GIVEN_WHISTLE) return false;
    return startTranscript(api, player, npcId, "Holy Grail", "talking-to-sir-percival-talking-to-sir-percival-at-the-fisher-realm", undefined, npc);
  }

  /** Owner-only Percival spawns when his sack is opened. */
  const percivalByPlayer = new Map();
  /** Players opening the sack: the transcript's "attempts to open the sack" branch is theirs. */
  const openingSack = new WeakSet();

  function percivalRevealed(player) {
    return player.getAttribute(PERCIVAL_REVEALED_ATTRIBUTE) === true;
  }

  function revealPercival(player) {
    player.setAttribute(PERCIVAL_REVEALED_ATTRIBUTE, true);
    if (percivalByPlayer.has(player)) return percivalByPlayer.get(player);
    const npc = api.spawnNpc({
      id: SIR_PERCIVAL_NPC_ID,
      x: PERCIVAL_TILE.x,
      y: PERCIVAL_TILE.y,
      z: PERCIVAL_TILE.z,
      wanderRadius: 0,
      owner: player,
      ownerOnly: true,
    });
    if (npc) percivalByPlayer.set(player, npc);
    return npc;
  }

  function clearPercival(player) {
    const npc = percivalByPlayer.get(player);
    if (npc) api.removeNpc(npc);
    percivalByPlayer.delete(player);
  }

  /** He is out, and he and the player turn to each other: the player to his tile, he to the player (B t1008, C t7790). */
  function stepOut(player) {
    const percival = revealPercival(player);
    if (!percival) return;
    player.setPositionToFace(toLocation(PERCIVAL_TILE));
    percival.setMobileInteraction(player);
  }

  /** Each player's own crone on Entrana, while she is about. */
  const croneByPlayer = new Map();

  /**
   * Tick 740: added at 2851,3342 facing south as her first line opens. Ticks 741-745: north, north,
   * north-west, north, to the tile south of the player (2850,3346 beside 2850,3347); ours steps on
   * consecutive ticks, where live pauses at 742. One per player: the capture's later "Wait!" talk
   * (tick 768) adds none.
   */
  function showCrone(player, priest = null) {
    if (croneByPlayer.has(player)) return croneByPlayer.get(player);
    const npc = api.spawnNpc({
      id: CRONE_NPC_ID,
      ...CRONE_SPAWN_TILE,
      face: api.core.Direction.SOUTH.getId(),
      wanderRadius: 0,
      owner: player,
      ownerOnly: true,
    });
    if (!npc) return null;
    croneByPlayer.set(player, npc);
    // Tick 740: the player turns to her as she appears.
    player.setPositionToFace(toLocation(CRONE_SPAWN_TILE));
    // She steps from the tick after her add, as live.
    api.core.TaskManager.submit(new api.core.CountdownTask(null, 1, () => walkCroneToPlayer(player, npc, priest)));
    watchCrone(player, npc);
    return npc;
  }

  /** Beside the player, south first as live; ours skips a blocked tile or the priest's. */
  const CRONE_BESIDE = [[0, -1], [-1, -1], [1, -1], [-1, 0], [1, 0], [0, 1], [-1, 1], [1, 1]];

  function croneTarget(player, priest) {
    const at = coords(player.getLocation());
    const taken = priest?.getLocation ? coords(priest.getLocation()) : null;
    for (const [dx, dy] of CRONE_BESIDE) {
      const tile = { x: at.x + dx, y: at.y + dy, z: at.z };
      if (taken && taken.x === tile.x && taken.y === tile.y) continue;
      if (api.core.RegionManager?.blocked?.(toLocation(tile), null) === true) continue;
      return tile;
    }
    return { x: at.x, y: at.y - 1, z: at.z };
  }

  /** The two legs live walks: straight north, then on to the tile beside the player. */
  function croneWalk(player, priest) {
    const target = croneTarget(player, priest);
    const legs = [];
    if (target.y - 2 > CRONE_SPAWN_TILE.y) legs.push({ x: CRONE_SPAWN_TILE.x, y: target.y - 2 });
    legs.push(target);
    return legs;
  }

  function walkCroneToPlayer(player, npc, priest) {
    if (croneByPlayer.get(player) !== npc) return;
    if (!within(player.getLocation(), CRONE_SPAWN_TILE, CRONE_VIEW_DISTANCE)) return;
    const movement = npc.getMovementQueue();
    movement.reset();
    for (const { x, y } of croneWalk(player, priest)) movement.addSteps(new Location(x, y, CRONE_SPAWN_TILE.z));
  }

  /** Ours: the capture never shows her leave, so she goes once her player is out of view of her. */
  function watchCrone(player, npc) {
    api.core.TaskManager.submit(new api.core.CountdownTask(null, CRONE_CHECK_TICKS, () => {
      if (croneByPlayer.get(player) !== npc) return;
      const there = coords(npc.getLocation?.() ?? CRONE_SPAWN_TILE);
      if (player.isRegistered?.() !== false && within(player.getLocation(), there, CRONE_VIEW_DISTANCE)) {
        watchCrone(player, npc);
        return;
      }
      clearCrone(player);
    }));
  }

  function clearCrone(player) {
    const npc = croneByPlayer.get(player);
    if (npc) api.removeNpc(npc);
    croneByPlayer.delete(player);
  }

  function handleLogout({ player }) {
    if (!player) return;
    // A crossing's borrowed clipping must not survive the logout or disconnect save.
    PassThroughLoc.endWalk(player);
    clearPercival(player);
    clearCrone(player);
  }

  /** Other "Sacks" locs share the name; Percival's are the pair in the east house. */
  function percivalsSacks(event) {
    return within(event.location, SACKS_TILE, 1);
  }

  function prodSacks(event) {
    if (!percivalsSacks(event)) return false;
    statement(event.player, "You hear a muffled groan. The sack wriggles slightly.");
    event.handled = true;
    return true;
  }

  /** Wiki: open (not prod) with the feather in the inventory, and Percival comes out. */
  function openSacks(event) {
    const { player } = event;
    if (!percivalsSacks(event)) return false;
    const ready = quest.getStage(player) === STAGE_FINDING_PERCIVAL
      && hasItem(player, MAGIC_FEATHER_ITEM_ID)
      && !percivalRevealed(player);
    if (!ready) return prodSacks(event);
    openingSack.add(player);
    startTranscript(api, player, SIR_PERCIVAL_NPC_ID, "Holy Grail", "talking-to-sir-percival");
    event.handled = true;
    return true;
  }

  /** Boxes the transcript's {{tbox}} lines, and runs the ones that move or give something. */
  function handleMessage(event) {
    const { player, stepId } = event;
    if (STATEMENT_MESSAGE_IDS.has(stepId)) event.box = { statement: true };
    if (stepId === FEATHER_GIVEN_MESSAGE_ID) {
      if (hasItem(player, MAGIC_FEATHER_ITEM_ID)) {
        event.steps = [{ type: "line", speaker: "King Arthur", text: FEATHER_CARRIED_LINE, speaker_ids: [...KING_ARTHUR_NPC_IDS] }];
        event.handled = true;
      } else {
        // B t844, C t7604: in the pack as the box shows.
        giveOnce(player, MAGIC_FEATHER_ITEM_ID);
        event.box = { items: [MAGIC_FEATHER_ITEM_ID] };
      }
    }
    if (TEA_MESSAGE_IDS.has(stepId)) {
      // D t1317-1321: the tea and the diary's task as the box is continued.
      event.after = () => {
        giveOnce(player, CUP_OF_TEA_ITEM_ID);
        api.emitCustomEvent("diary:task", { player, diary: "kandarin", task: "have-galahad-make-you-a-cup-of-tea" });
      };
    }
    if (stepId === SACK_OPENED_MESSAGE_ID) {
      openingSack.delete(player);
      // B t1004-1008, C t7785-7790: he is out as the box is continued, with his first line.
      event.after = () => stepOut(player);
    }
    if (BELL_RUNG_MESSAGE_IDS.includes(stepId)) player.getPacketSender().sendSoundEffect(BELL_SOUND, 1, 0);
    // Tick 2574: inside as the box shows, not once it is continued.
    if (stepId === INSIDE_CASTLE_MESSAGE_ID) player.moveTo(toLocation(CASTLE_INSIDE_TILE));
  }

  function handleAction(event) {
    if (event.kind === "message") {
      handleMessage(event);
      return;
    }
    const { player, stepId } = event;
    if (stepId === COMPLETE_ACTION_ID) {
      // Tick 3930: King Arthur keeps the Grail.
      if (!quest.isComplete(player) && quest.getStage(player) >= STAGE_GIVEN_WHISTLE && ownsGrail(player)) {
        player.getInventory().deleteNumber(HOLY_GRAIL_ITEM_ID, 1);
        quest.complete(player);
      }
      event.handled = true;
      event.end = true;
      return;
    }
    if (stepId === NAPKIN_ACTION_ID) {
      giveOnce(player, NAPKIN_ITEM_ID);
      event.handled = true;
      return;
    }
    // The feather came with its box (handleMessage); the receive marker repeats it.
    if (stepId === FEATHER_ACTION_ID) {
      event.handled = true;
      return;
    }
    // The tea is handed over on Galahad's message line; the receive marker repeats it.
    if (TEA_RECEIVE_ACTION_IDS.has(stepId)) {
      event.handled = true;
      return;
    }
    if (stepId === PERCIVAL_MENU_ACTION_ID) {
      const menu = (loadTranscripts(api)?.[PAGE]?.variants?.["talking-to-sir-percival"] ?? []).find((step) => step.type === "choice");
      if (menu) event.steps = [menu];
      event.handled = true;
      return;
    }
    if (stepId === TELEPORT_ACTION_ID) {
      player.moveTo(toLocation(BRIMHAVEN_TILE));
      event.handled = true;
    }
  }

  quest = registerQuest(api, {
    key: "holy_grail",
    name: "Holy Grail",
    varpId: VARP_HOLY_GRAIL,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    completionJingleId: 153,
    completionJingleLengthMs: 9955,
    scrollItemZoom: 400,
    scrollItemPosition: [77, 128],
    questPoints: 2,
    xpRewards: [
      { skillId: Skill.PRAYER.getIndex(), amount: 11000, label: "Prayer" },
      { skillId: Skill.DEFENCE.getIndex(), amount: 15300, label: "Defence" },
    ],
    // The Grail is the scroll's picture (tick 3930); King Arthur has just taken it.
    scrollItemId: HOLY_GRAIL_ITEM_ID,
    buildJournal,
    onReward: grantReward,
  });

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:choice", handleChoice);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("npc-dialogue:line", require("./ChatHeads.HolyGrail")(PAGE, (player) => quest.isComplete(player)));
  api.onCustomEvent("npc-dialogue:menu", adjustMenu);
  api.onCustomEvent("adminpanel:teleport-destinations", describeTeleports);
  api.onItemAction("Magic whistle", { Blow: blowWhistle });
  api.onItemAction("Grail bell", { Ring: ringGrailBell });
  api.onItemAction("Magic gold feather", { "Blow-on": blowFeather });
  api.onNpcInteraction("Black Knight Titan", { "Talk-to": talkToTitan });
  api.onNpcInteraction("King Percival", { "Talk-to": talkToKingPercival });
  api.onNpcInteraction("High Priest", { "Talk-to": talkToHighPriest });
  api.onNpcInteraction("Crone", { "Talk-to": talkToCrone });
  api.onNpcInteraction("Merlin", { "Talk-to": talkToMerlin });
  api.onObjectInteraction("Sacks", { Prod: prodSacks, Open: openSacks });
  api.onBeforeObjectInteraction(openWhistleRoomDoor);
  api.onZoneEnter(WHISTLE_ROOM_ZONE, enterWhistleRoom);
  api.onGroundItemPickup(pickUpGrail);
  api.onNpcHitModify(trackTitanHit);
  api.onNpcBeforeDeath(handleTitanDeath);
  api.onCustomEvent("npc:added", rootTitan);
  api.onPlayerLogout(handleLogout);
  api.onPlayerDisconnect(handleLogout);
  api.onCustomEvent("fairy-rings:destination", resolveFairyRingDestination);
};
