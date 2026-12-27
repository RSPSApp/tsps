/**
 * Heroes' Quest (members).
 *
 * The words come from the "Heroes' Quest" transcript page, and the fire feather's
 * pre-quest and Telekinetic Grab lines from its Wiki page. This plugin supplies
 * the variant selector for Achietties and the Phoenix / Black Arm contacts, the
 * start hook, the prose-condition answers, the three-proof hand-in, Gerrant's
 * slime, the blamish-oil / oily-rod crafting, the fire feather's take rules,
 * the Grip keyring and the two candlestick hand-ins.
 *
 * Stages (varp 188): 1 started, 2 Phoenix told by Straven, 3 Alfonse, 4 Charlie
 * 5 Grip (Phoenix), 6 Phoenix armband; 7 Black Arm told by Katrine, 8 Grubor,
 * 9 Trobert's papers, 10 mansion (Grip), 11 candlestick, 12 Katrine, 13 Black
 * Arm armband; 15 complete.
 *
 * Gaps (no dump/index support): Gerrant (2891) is not indexed, so he is replayed
 * from an interaction. Lava eels are already fished with the oily rod at the Fishing
 * spot NPCs (4928 in Taverley Dungeon, 6784 in the Lava Maze). Object 2630 is not
 * that spot.
 * The gang route is the player's Shield of Arrav gang (shield-of-arrav.gang): Straven and the Phoenix steps are for
 * Phoenix members, Katrine and the Black Arm steps for Black Arm members. Each gang step is written on the answer
 * that earns it (see handleChoice).
 *
 * Garv stands outside Scarface Pete's mansion (door 2627 at 2774,3187) and turns away anyone who is not a Black Arm
 * member past the infiltration (the Wiki's "Attempting to enter Scarface Pete's mansion from the front" and
 * "Infiltration"). The route stops an unauthorised click on the outside approach tile, so the real door walk cannot
 * carry the player through the doorway before Garv speaks. Grip is the head guard the Phoenix route kills; the Wiki's
 * "When trying to attack Grip" refuses everyone else. The sole exception is the documented solo-route deviation: the
 * Black Arm player kills Grip for the keyring at stages 11 and 12, because this server does not require a second player
 * (docs/quests/heroes-quest/README.md).
 *
 * Deviation (decision approved 2026-11-15, docs/quests/heroes-quest/README.md): live needs a second player from the
 * other gang (the candlestick and misc. key hand-over). Here either gang's route is finished solo, because on a
 * low-population server a partner from the other gang is often not online and would block the quest.
 *
 * The Phoenix Gang's route, the hand-in and the Heroes' Guild door follow the user's revision 243.1 captures
 * (HeroesQuest-PhoenixGangPt1 / HeroesQuest-PhoenixGangPt2+Unlocks, "Pt1"/"Pt2" below): the stage moves, which
 * message steps are boxes, the kitchen door, the secret panel, the side door, Grip's keyring on the ground, the
 * blamish oil and oily rod, the journal and the completion scroll. No capture covers the Black Arm Gang's route; it
 * follows the Wiki's walkthrough (OSRS Wiki, Heroes' Quest) and the transcript's Black Arm variants, with the same
 * door and box handling as the Phoenix side.
 *
 * Solo stand-ins (the deviation above):
 * - Phoenix: the side room behind door 2622 is walled off from the rest of the mansion, so the keyring Grip drops
 *   there (Pt2 tick 189, on his tile) is out of reach; live's Black Arm partner picks it up and brings a
 *   candlestick. Live's own journal says so at the kill ("A rival gang member collected a candlestick for me after
 *   I killed Grip"), so the killer who owns no candlestick is handed one there. The keyring still drops, for a Black
 *   Arm player who is there. The side door, locked in live without the misc. key, opens for a Phoenix member at
 *   stage 4 or 5, who has no Black Arm partner to get the key from.
 * - Black Arm: the player kills Grip (stage 11, or 12 to replace a lost keyring) and picks up his keyring from the floor.
 */
const { died, landing } = require("../../world/Landing");

module.exports = function registerHeroesQuest(api) {
  const { Area, Boundary, Equipment, HitDamage, HitMask, Skill, Item, ItemIdentifiers, NpcIdentifiers, Location, GameObject, ForceMovement, ForceMovementTask, CacheDefinitions, Task, TaskManager, ItemStatementDialogue } = api.core;
  const { registerQuest, refreshQuestList, QUEST_POINTS_ATTRIBUTE } = require("../QuestRuntime");
  const Herblore = require("../../skills/herblore/Common.Herblore");

  const PAGE = "Heroes' Quest";
  /** Alfonse's own page: his restaurant, which is no part of the quest. */
  const ALFONSE_PAGE = "Alfonse the waiter";
  const REQUIRED_QUEST_POINTS = 55;
  /** Quests that must be complete before Achietties will talk about membership. */
  const REQUIRED_QUESTS = [
    ["shield_of_arrav", "Shield of Arrav"],
    ["lost_city", "Lost City"],
    ["merlins_crystal", "Merlin's Crystal"],
    ["dragon_slayer_i", "Dragon Slayer I"],
  ];

  const ACHIETTIES_IDS = new Set([
    NpcIdentifiers.ACHIETTIES,
    NpcIdentifiers.ACHIETTIES_2,
    NpcIdentifiers.ACHIETTIES_3,
    NpcIdentifiers.ACHIETTIES_4,
    NpcIdentifiers.ACHIETTIES_5,
  ]);
  const STRAVEN_NPC_ID = NpcIdentifiers.STRAVEN;
  const ALFONSE_NPC_ID = NpcIdentifiers.ALFONSE_THE_WAITER;
  const CHARLIE_NPC_ID = NpcIdentifiers.CHARLIE_THE_COOK;
  const GARV_NPC_ID = NpcIdentifiers.GARV;
  const GRUBOR_NPC_ID = NpcIdentifiers.GRUBOR;
  const TROBERT_NPC_ID = NpcIdentifiers.TROBERT;
  const GRIP_NPC_ID = NpcIdentifiers.GRIP;
  const KATRINE_NPC_ID = NpcIdentifiers.KATRINE;
  const GERRANT_NPC_ID = NpcIdentifiers.GERRANT;
  const ICE_QUEEN_NPC_ID = NpcIdentifiers.ICE_QUEEN;
  const FIREBIRD_NPC_ID = NpcIdentifiers.ENTRANA_FIREBIRD;

  /** NPCs whose transcripts this plugin owns; dialogue conditions from anyone else are not ours. */
  const DIALOGUE_NPC_IDS = new Set([
    ...ACHIETTIES_IDS,
    STRAVEN_NPC_ID,
    ALFONSE_NPC_ID,
    CHARLIE_NPC_ID,
    GARV_NPC_ID,
    GRUBOR_NPC_ID,
    TROBERT_NPC_ID,
    GRIP_NPC_ID,
    KATRINE_NPC_ID,
    GERRANT_NPC_ID,
    ICE_QUEEN_NPC_ID,
    FIREBIRD_NPC_ID,
  ]);

  /** The people whose Talk-to the quest plays (Gerrant's is handleGerrant). */
  const TALKERS = ["Achietties", "Straven", "Katrine", "Alfonse the waiter", "Charlie the cook", "Garv", "Grubor", "Trobert", "Grip"];

  const { buildJournal: journalLines } = require("./Journal.HeroesQuest");
  const talks = require("./Talk.HeroesQuest")(api, { page: PAGE });

  /** The treasure room's chest (shutcandlechest / opencandlechest); Chests.plugin.js opens and shuts it. */
  const CANDLESTICK_CHEST_OPEN = CacheDefinitions.getLocId("opencandlechest");
  /** Grip's drinks cabinet, open (gripcbopen at 2775,3196): its Search is the transcript's cabinet scene. */
  const GRIP_CUPBOARD_OPEN = CacheDefinitions.getLocId("gripcbopen");
  const DRINKS_CABINET_VARIANT = "master-thieves-armband-black-arm-gang-when-searching-through-his-drinks-cabinet";
  /** The variant's "If there's no one to stop you:" condition and its "receive whisky" action. */
  const DRINKS_CABINET_UNGUARDED = "bRJtFP";
  const DRINKS_CABINET_WHISKY_ACTION_ID = "U02H3Y";
  const DRINKS_CABINET_SHOUT = "Stay out of my drinks cabinet!";
  /** The Shrimp and Parrot's kitchen door (herokitchendoor at 2788,3189): the kitchen is north of it. */
  const KITCHEN_DOOR = CacheDefinitions.getLocId("herokitchendoor");
  const KITCHEN_Y = 3190;
  /** The secret panel at the back of the kitchen (herokitchenpanel, "Wall", Push, at 2787,3190): the garden is west. */
  const KITCHEN_PANEL = CacheDefinitions.getLocId("herokitchenpanel");
  const KITCHEN_PANEL_X = 2787;
  /** Scarface Pete's old side entrance (pete_sidedoor at 2781,3197): the walled-off side room is north of it. */
  const SIDE_DOOR = CacheDefinitions.getLocId("pete_sidedoor");
  const SIDE_ROOM_Y = 3197;
  /** The treasure room's door (pete_treasuredoor at 2764,3197, rotation 0): the room is east of it. */
  const TREASURE_DOOR = CacheDefinitions.getLocId("pete_treasuredoor");
  const TREASURE_ROOM_X = 2764;
  /** The Black Arm Gang's Brimhaven hideout door (2626 at 2811,3170, rotation 0): Grubor answers it. */
  const HIDEOUT_DOOR = 2626;
  const HIDEOUT_DOOR_X = 2811;
  const SAMPLE_BOTTLE = ItemIdentifiers.SAMPLE_BOTTLE;
  const VIAL = ItemIdentifiers.VIAL;
  const DRAGON_BATTLEAXE = ItemIdentifiers.DRAGON_BATTLEAXE;

  const VARP_HEROES_QUEST = 188;
  const STAGE_STARTED = 1;
  const STAGE_PHOENIX_STRAVEN = 2;
  const STAGE_PHOENIX_ALFONSE = 3;
  const STAGE_PHOENIX_CHARLIE = 4;
  const STAGE_PHOENIX_GRIP = 5;
  const STAGE_PHOENIX_ARMBAND = 6;
  const STAGE_BLACK_KATRINE = 7;
  const STAGE_BLACK_HQ = 8;
  const STAGE_BLACK_PAPERS = 9;
  const STAGE_BLACK_MANSION = 10;
  const STAGE_BLACK_GRIP = 11;
  const STAGE_BLACK_CANDLESTICK = 12;
  const STAGE_BLACK_ARMBAND = 13;
  const STAGE_COMPLETE = 15;

  const FIRE_FEATHER = ItemIdentifiers.FIRE_FEATHER;
  const COOKED_LAVA_EEL = ItemIdentifiers.LAVA_EEL;
  const RAW_LAVA_EEL = ItemIdentifiers.RAW_LAVA_EEL;
  const ARMBAND = ItemIdentifiers.THIEVES_ARMBAND;
  const ICE_GLOVES = ItemIdentifiers.ICE_GLOVES;
  const SMITHS_GLOVES_I = ItemIdentifiers.SMITHS_GLOVES_I_; // 27031
  const BLAMISH_SLIME = ItemIdentifiers.BLAMISH_SNAIL_SLIME;
  const BLAMISH_OIL = ItemIdentifiers.BLAMISH_OIL;
  const HARRALANDER_UNF = ItemIdentifiers.HARRALANDER_POTION_UNF_;
  const FISHING_ROD = ItemIdentifiers.FISHING_ROD;
  const OILY_ROD = ItemIdentifiers.OILY_FISHING_ROD;
  const KEYRING = ItemIdentifiers.GRIPS_KEYRING;
  const MISC_KEY = ItemIdentifiers.MISCELLANEOUS_KEY;
  const CANDLESTICK = ItemIdentifiers.PETES_CANDLESTICK;
  const ID_PAPERS = ItemIdentifiers.ID_PAPERS;

  const START_HOOK = "quest:heroes-quest:start";
  /** "handing-in-the-items-speaking-to-achietties" completes with this action. */
  const COMPLETE_ACTION_ID = "AVQOM4";
  /** Gerrant's "Here is the slime" receive action. */
  const SLIME_ACTION_ID = "PTUCAO";
  const INITIAL_MISC_KEY_ACTION_ID = "uVczDc";
  const REPEAT_MISC_KEY_ACTION_ID = "pGJq5N";

  let quest;
  /** The Heroes' Guild door's two leaves, on the guild's east wall (x 2902: Helemos is inside at 2894, Achietties outside at 2903). */
  const GUILD_DOORS = new Set([2624, 2625]);
  const GUILD_DOOR_X = 2902;

  const has = (player, itemId) => player.getInventory().getAmount(itemId) > 0;
  const give = (player, itemId, amount = 1) => player.getInventory().adds(itemId, amount);
  const take = (player, itemId, amount = 1) => player.getInventory().deleteNumber(itemId, amount);
  const PROOFS = [FIRE_FEATHER, COOKED_LAVA_EEL, ARMBAND];
  const hasAllProofs = (player) => PROOFS.every((id) => has(player, id));

  // Bind each payment to the exact items present when this conversation opened.
  const offers = new WeakMap();
  function playWithOffer(player, npcId, variant, npc) {
    const due = new Map();
    const ids = variant === "handing-in-the-items-speaking-to-achietties" ? PROOFS
      : variant === "master-thieves-armband-black-arm-gang-reporting-in" ? [ID_PAPERS]
      : typeof variant === "string" && variant.endsWith("-handing-in-pete-s-candlestick") ? [CANDLESTICK] : [];
    const inventory = player.getInventory();
    for (const id of ids) {
      const slot = inventory.getSlotForItemId(id);
      if (id === ID_PAPERS && slot < 0) continue;
      due.set(id, { slot, item: inventory.getItems()[slot] });
    }
    offers.set(player, due);
    const valid = () => ids.every((id) => !due.has(id) || offeredSlot(player, id) >= 0);
    return talks.play(player, npcId, variant, { npc, valid });
  }

  function offeredSlot(player, id) {
    const offer = offers.get(player)?.get(id);
    return offer?.item?.getId() === id && player.getInventory().getItems()[offer.slot] === offer.item ? offer.slot : -1;
  }

  /** Shield of Arrav's gang attribute (ShieldOfArrav.Quest.js): 1 Phoenix, 2 Black Arm. Heroes' Quest needs Shield of Arrav done, so it is always set. */
  const GANG_ATTRIBUTE = "shield-of-arrav.gang";
  const GANG_PHOENIX = 1;
  const GANG_BLACK_ARM = 2;
  const gangOf = (player) => Number(player.getAttribute(GANG_ATTRIBUTE)) || 0;
  const isPhoenix = (player) => gangOf(player) === GANG_PHOENIX;
  const isBlackArm = (player) => gangOf(player) === GANG_BLACK_ARM;

  const BLACK_ARMOUR = [ItemIdentifiers.BLACK_FULL_HELM, ItemIdentifiers.BLACK_PLATEBODY, ItemIdentifiers.BLACK_PLATELEGS];
  const wearingBlackArmour = (player) => BLACK_ARMOUR.every((id) => player.getEquipment().contains(id));
  /** Grip's "You hand the ID papers over to Grip." message step. */
  const PAPERS_HANDED_OVER_ID = "7k6mux";

  /** Scarface Pete's mansion front door (2774,3187); Garv patrols the tile south of it. */
  const MANSION_FRONT_DOOR_ID = 2627;
  const MANSION_FRONT_DOOR_X = 2774;
  const MANSION_FRONT_DOOR_Y = 3187;
  /** The outside tile a refused click stops on (the door's wall is between 3187 and 3188). */
  const MANSION_APPROACH = { x: MANSION_FRONT_DOOR_X, y: MANSION_FRONT_DOOR_Y - 1 };
  const GARV_FRONT_REFUSAL_VARIANT = "master-thieves-armband-phoenix-gang-attempting-to-enter-scarface-pete-s-mansion-from-the-front";
  const GARV_INFILTRATION_VARIANT = "master-thieves-armband-black-arm-gang-infiltration";
  const GRIP_ATTACK_REFUSAL_VARIANT = "master-thieves-armband-black-arm-gang-when-trying-to-attack-grip";
  /** The door a mansion conversation was had through, so its "You'd better come in then" line walks the player in. */
  const pendingDoors = new WeakMap();
  /** The mansion's bounds: both wings, the front door and the arrowslit room Grip is shot from. */
  const MANSION_MIN_X = 2758;
  const MANSION_MAX_X = 2801;
  const MANSION_MIN_Y = 3181;
  const MANSION_MAX_Y = 3204;
  const MANSION_BOUNDS = [new Boundary(MANSION_MIN_X, MANSION_MAX_X, MANSION_MIN_Y, MANSION_MAX_Y, 0)];
  /** The door's walked-through view: the open leaf's quarter turn, sound, ticks and walk animation. */
  const MANSION_DOOR_OPEN_FACE = 2;
  const MANSION_DOOR_SOUND = 62;
  const MANSION_DOOR_OPEN_TICKS = 2;
  const MANSION_DOOR_CLOSE_TICKS = 2;
  const MANSION_DOOR_WALK_ANIMATION = 819;
  /** Black Arm members Garv has admitted (reported to Trobert, on the mansion stage, or done and back to help). */
  const admittedThroughFront = (player) => isBlackArm(player) && quest.getStage(player) >= STAGE_BLACK_MANSION;

  /**
   * The gang steps are written on the answer that earns them (the choices and lines of the transcript), not when a
   * conversation opens, so a wrong password or a declined mission moves nothing. Straven's variant has no menu: its
   * stage is written once the player continues past his last line (handleLine; Pt1 tick 778). Alfonse's lands with
   * the "Alfonse winks at you." box after his gherkin answer (handleBoxes; Pt1 tick 1153) and Charlie's with the third
   * line of his candlestick speech (handleLine; Pt2 tick 108).
   */
  function handleChoice({ player, npcId, option }) {
    const stage = quest.getStage(player);
    if (npcId === KATRINE_NPC_ID && stage === STAGE_STARTED && gangOf(player) === GANG_BLACK_ARM && option === "Is there any way I can get the rank of master thief?") {
      quest.setStage(player, STAGE_BLACK_KATRINE);
    } else if (npcId === GRUBOR_NPC_ID && stage === STAGE_BLACK_KATRINE && option === "Four leaved clover.") {
      quest.setStage(player, STAGE_BLACK_HQ);
    } else if (npcId === TROBERT_NPC_ID && option === "I volunteer to undertake that mission!") {
      // Trobert hands over the Id papers here (no item step in the transcript); a lost set comes from him again.
      // Up to the hand-over to Grip, so a player who loses them on the way to Grip is not stuck.
      if (stage !== STAGE_BLACK_HQ && stage !== STAGE_BLACK_PAPERS && stage !== STAGE_BLACK_MANSION) return;
      if (!has(player, ID_PAPERS)) {
        player.getInventory().forceAdd(player, new Item(ID_PAPERS, 1));
        // A full bag takes nothing: stay on the same stage, so asking again with room hands them over. The
        // recorded generic line (no source covers Trobert with a full inventory); his "Here's the I.D. papers"
        // line is skipped in handleLine.
        if (!has(player, ID_PAPERS)) {
          player.sendMessage("You don't have enough inventory space.");
          return;
        }
      }
      if (stage === STAGE_BLACK_HQ) quest.setStage(player, STAGE_BLACK_PAPERS);
    }
  }

  /**
   * Garv lets a Hartigen in black armour with the papers through on his "You'd better come in then" line.
   * Trobert's "Here's the I.D. papers" is dropped when a full inventory took none (handleChoice).
   * A mansion door click at stage 9 runs the same conversation, so its line also opens the door.
   */
  function handleLine(request) {
    if (typeof request?.text !== "string") return;
    if (request.text === DRINKS_CABINET_SHOUT && request.playing?.page === PAGE && request.playing.variant === DRINKS_CABINET_VARIANT) {
      request.before = () => lureGrip(request);
      return;
    }
    if (ACHIETTIES_IDS.has(request.npcId) && request.text.startsWith("The three items required for entrance are")) {
      // Pt1 tick 58: the quest starts as the player continues past this line, before the hints menu.
      const { player } = request;
      if (quest.getStage(player) === 0 && meetsRequirements(player)) {
        request.after = () => {
          if (quest.getStage(player) === 0) quest.setStage(player, STAGE_STARTED);
        };
      }
      return;
    }
    if (request.npcId === STRAVEN_NPC_ID) {
      const { player } = request;
      // Pt1 tick 778: stage 2 lands as the player continues past Straven's last line, closing the chat.
      if (request.text.startsWith("Use the secret word 'gherkin'") && isPhoenix(player) && quest.getStage(player) === STAGE_STARTED) {
        request.after = () => {
          if (quest.getStage(player) === STAGE_STARTED) quest.setStage(player, STAGE_PHOENIX_STRAVEN);
        };
      }
      // The spare armband (Transcript: "Lucky for you I have a spare"): handed over as he says it.
      if (request.text.startsWith("Lucky for you I have a spare")) {
        request.after = () => {
          if (!api.core.Bank.owns(player, ARMBAND)) player.getInventory().forceAdd(player, new Item(ARMBAND, 1));
        };
      }
      return;
    }
    if (request.npcId === CHARLIE_NPC_ID && request.text.startsWith("Now, at the other side of Mr Olbors' garden")) {
      const { player } = request;
      if (isPhoenix(player) && quest.getStage(player) === STAGE_PHOENIX_ALFONSE) {
        request.before = () => {
          if (quest.getStage(player) === STAGE_PHOENIX_ALFONSE) quest.setStage(player, STAGE_PHOENIX_CHARLIE);
        };
      }
      return;
    }
    if (request.npcId === TROBERT_NPC_ID && request.text.startsWith("Good good. Here's the I.D. papers.")) {
      if (!has(request.player, ID_PAPERS)) request.skip = true;
      return;
    }
    if (request.npcId !== GARV_NPC_ID) return;
    if (!request.text.startsWith("You'd better come in then")) return;
    const { player } = request;
    if (quest.getStage(player) !== STAGE_BLACK_PAPERS) return;
    request.after = () => {
      if (quest.getStage(player) !== STAGE_BLACK_PAPERS) return;
      quest.setStage(player, STAGE_BLACK_MANSION);
      openPendingDoor(player);
    };
  }

  /** The captured journal (Journal.HeroesQuest.js): the proofs carried, then the gang's progress. */
  function buildJournal(player, questHandle) {
    const held = {
      feather: has(player, FIRE_FEATHER),
      cookedEel: has(player, COOKED_LAVA_EEL),
      rawEel: has(player, RAW_LAVA_EEL),
      oilyRod: has(player, OILY_ROD),
      slime: has(player, BLAMISH_SLIME) || has(player, BLAMISH_OIL),
      armband: has(player, ARMBAND),
    };
    return journalLines(questHandle.getStage(player), held, isBlackArm(player));
  }

  /** Wiki (Heroes' Quest, Rewards): 29,232 experience over twelve skills. */
  function grantReward(player, _quest, options = {}) {
    if (options.experience === false) return;
    const skills = player.getSkillManager();
    skills.addExperiences(Skill.ATTACK, 3075);
    skills.addExperiences(Skill.DEFENCE, 3075);
    skills.addExperiences(Skill.STRENGTH, 3075);
    skills.addExperiences(Skill.HITPOINTS, 3075);
    skills.addExperiences(Skill.RANGED, 2075);
    skills.addExperiences(Skill.FISHING, 2725);
    skills.addExperiences(Skill.COOKING, 2825);
    skills.addExperiences(Skill.WOODCUTTING, 1575);
    skills.addExperiences(Skill.FIREMAKING, 1575);
    skills.addExperiences(Skill.SMITHING, 2275);
    skills.addExperiences(Skill.MINING, 2575);
    skills.addExperiences(Skill.HERBLORE, 1325);
  }

  function achiettiesVariant(player) {
    if (hasAllProofs(player)) return "handing-in-the-items-speaking-to-achietties";
    if (has(player, RAW_LAVA_EEL) && !has(player, COOKED_LAVA_EEL)) {
      return "handing-in-the-items-trying-to-hand-in-an-uncooked-lava-eel";
    }
    return "the-greatest-heroes-of-the-land-talking-to-achietties-or-trying-to-enter-the-guild-again-without-the-three-items";
  }

  /**
   * Straven (Phoenix Gang). Pt1: at stage 1 his directions, which write stage 2 as the chat closes (handleLine); from
   * stage 2 his "again" lines. Pt2: the candlestick hand-in at stage 5 takes it on "You hand Straven the candlestick."
   * and gives the armband in an item box, writing stage 6 (handleBoxes); a lost armband is replaced by his spare.
   * Selecting writes nothing.
   */
  function stravenVariant(player) {
    const stage = quest.getStage(player);
    // Straven also fronts Shield of Arrav's Phoenix Gang; defer until Heroes' Quest begins.
    if (stage < STAGE_STARTED || !isPhoenix(player)) return null;
    if (stage === STAGE_STARTED) return "master-thieves-armband-phoenix-gang-talking-to-straven";
    if (stage >= STAGE_PHOENIX_ARMBAND) {
      if (!api.core.Bank.owns(player, ARMBAND)) {
        return "master-thieves-armband-phoenix-gang-talking-to-straven-after-the-quest-without-having-a-master-thief-armband";
      }
      return null;
    }
    if (has(player, CANDLESTICK)) {
      return stage === STAGE_PHOENIX_GRIP
        ? "master-thieves-armband-phoenix-gang-handing-in-pete-s-candlestick"
        : "master-thieves-armband-phoenix-gang-attempting-to-hand-in-pete-s-candlestick-if-you-ve-obtained-it-too-early";
    }
    return "master-thieves-armband-phoenix-gang-talking-to-straven-again";
  }

  /**
   * Katrine (Black Arm Gang), the Wiki's walkthrough: her request until Grubor's password, the candlestick hand-in at
   * stage 12 (the armband box writes stage 13, handleBoxes), the "too early" lines for a candlestick before then.
   * A lost armband is replaced before she speaks (replaceArmband).
   */
  function katrineVariant(player) {
    const stage = quest.getStage(player);
    // Katrine also fronts Shield of Arrav's Black Arm Gang; defer until Heroes' Quest begins.
    if (stage < STAGE_STARTED || !isBlackArm(player)) return null;
    if (stage >= STAGE_BLACK_ARMBAND) return null;
    if (has(player, CANDLESTICK)) {
      return stage === STAGE_BLACK_CANDLESTICK
        ? "master-thieves-armband-black-arm-gang-handing-in-pete-s-candlestick"
        : "master-thieves-armband-black-arm-gang-attempting-to-hand-in-pete-s-candlestick-if-you-ve-obtained-it-too-early";
    }
    return "master-thieves-armband-black-arm-gang-katrine-s-request";
  }

  /**
   * A Black Arm member without the armband Katrine gave them (Wiki, Thieves' armband: "If you speak to your gang
   * leader after the quest, they'll provide you with another armband"). Neither the Wiki's transcripts nor a recording
   * has her words for it, so she hands it over in the quest's own box and says nothing.
   */
  function replaceArmband(event) {
    const { player, npcId } = event;
    if (npcId !== KATRINE_NPC_ID || !isBlackArm(player) || quest.getStage(player) < STAGE_BLACK_ARMBAND) return false;
    if (api.core.Bank.owns(player, ARMBAND)) return false;
    event.handled = true;
    player.getInventory().forceAdd(player, new Item(ARMBAND, 1));
    talks.showBox(player, new ItemStatementDialogue(0, ARMBAND, "Katrine gives you a master thief armband."));
    return true;
  }

  function selectVariant({ npcId, player }) {
    const stage = quest.getStage(player);
    if (ACHIETTIES_IDS.has(npcId)) {
      if (stage >= STAGE_COMPLETE) return null; // Talk-to after the quest is talkToAchietties's greeting (Pt2)
      if (stage >= STAGE_STARTED) return achiettiesVariant(player);
      return "the-greatest-heroes-of-the-land-talking-to-achietties-or-trying-to-enter-the-guild";
    }
    if (npcId === STRAVEN_NPC_ID) return stravenVariant(player);
    if (npcId === KATRINE_NPC_ID) return katrineVariant(player);
    if (npcId === ALFONSE_NPC_ID) {
      return stage === STAGE_PHOENIX_STRAVEN
        ? "master-thieves-armband-phoenix-gang-talking-to-alfonse"
        : { page: ALFONSE_PAGE, variant: "standard-dialogue" };
    }
    if (npcId === CHARLIE_NPC_ID) {
      // Pt2 ticks 81-100 and 114: the same greeting and menus at stage 3 and, after the candlestick answer, at stage 4.
      return isPhoenix(player) && (stage === STAGE_PHOENIX_ALFONSE || stage === STAGE_PHOENIX_CHARLIE)
        ? "master-thieves-armband-phoenix-gang-talking-to-charlie"
        : null;
    }
    if (npcId === GARV_NPC_ID) {
      return stage === STAGE_BLACK_PAPERS
        ? "master-thieves-armband-black-arm-gang-infiltration"
        : "master-thieves-armband-phoenix-gang-talking-to-garv";
    }
    if (npcId === GRUBOR_NPC_ID) {
      if (stage === STAGE_BLACK_KATRINE) return "master-thieves-armband-black-arm-gang-talking-to-grubor";
      if (stage >= STAGE_BLACK_HQ && stage < STAGE_COMPLETE) {
        return "master-thieves-armband-black-arm-gang-talking-to-grubor-again";
      }
      return "master-thieves-armband-phoenix-gang-trying-to-enter-grubor-s-house";
    }
    if (npcId === TROBERT_NPC_ID) {
      if (stage === STAGE_BLACK_HQ || ((stage === STAGE_BLACK_PAPERS || stage === STAGE_BLACK_MANSION) && !has(player, ID_PAPERS))) {
        return "master-thieves-armband-black-arm-gang-trobert-s-plan";
      }
      if (stage === STAGE_BLACK_PAPERS) {
        return "master-thieves-armband-black-arm-gang-talking-to-trobert-again";
      }
      return null;
    }
    if (npcId === GRIP_NPC_ID) {
      if (stage === STAGE_BLACK_MANSION) return "master-thieves-armband-black-arm-gang-reporting-in";
      if (stage >= STAGE_BLACK_GRIP && stage < STAGE_COMPLETE) {
        // Papers were already accepted. Talk-to returns to his duties; cabinet reactions
        // belong to an explicit cabinet interaction, not every later conversation.
        return { page: "Grip", variant: "standard-dialogue" };
      }
      return null;
    }
    return null;
  }

  function answerCondition({ player, npcId, text }) {
    if (!DIALOGUE_NPC_IDS.has(npcId)) return null;
    const value = String(text).toLowerCase();
    if (value.includes("not wearing black armour")) return !wearingBlackArmour(player);
    if (value.includes("wearing black armour")) return wearingBlackArmour(player);
    // A copy obtained during the refusal belongs to a fresh conversation.
    if (npcId === GRIP_NPC_ID && value.includes("id papers")) {
      const offered = offeredSlot(player, ID_PAPERS) >= 0;
      return value.includes("has the id papers") ? offered : !offered;
    }
    if (value.includes("do not have the id papers") || value.includes("lost the id papers")) return !has(player, ID_PAPERS);
    if (value.includes("has the id papers")) return has(player, ID_PAPERS);
    if (value.includes("does not have a miscellaneous key")) return !has(player, ItemIdentifiers.MISCELLANEOUS_KEY);
    if (value.includes("has a miscellaneous key")) return has(player, ItemIdentifiers.MISCELLANEOUS_KEY);
    if (value.includes("skill levels are lower than the quest requirements")) return false;
    if (value.includes("full inventory")) return false;
    if (value.includes("quest requirements to start")) return !meetsRequirements(player);
    return null;
  }

  function questComplete(player, key) {
    const request = { player, key, complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  /** Start gate: 55 Quest points and the four prerequisite quests (skills are only needed later). */
  /** Wiki: 53 Cooking, 53 Fishing, 50 Mining and 25 Herblore. */
  const REQUIRED_SKILLS = [
    { skill: Skill.COOKING, level: 53, label: "Cooking" },
    { skill: Skill.FISHING, level: 53, label: "Fishing" },
    { skill: Skill.MINING, level: 50, label: "Mining" },
    { skill: Skill.HERBLORE, level: 25, label: "Herblore" },
  ];

  function missingSkillRequirements(player) {
    const skills = player.getSkillManager();
    return REQUIRED_SKILLS.filter((requirement) => skills.getMaxLevel(requirement.skill) < requirement.level);
  }

  function notifyRequirements(player) {
    for (const requirement of missingSkillRequirements(player)) {
      player.sendMessage(
        `You need a ${requirement.label} level of at least ${requirement.level} to start this quest.`
      );
    }
  }

  function meetsRequirements(player) {
    return (
      (Number(player.getAttribute(QUEST_POINTS_ATTRIBUTE)) || 0) >= REQUIRED_QUEST_POINTS &&
      REQUIRED_QUESTS.every(([key]) => questComplete(player, key)) &&
      missingSkillRequirements(player).length === 0
    );
  }

  function handleStartHook({ player, npcId, hook }) {
    if (!ACHIETTIES_IDS.has(npcId) || hook !== START_HOOK) return;
    if (!meetsRequirements(player) && quest.getStage(player) === 0) notifyRequirements(player);
  }

  function handleAction({ player, npcId, stepId, kind }) {
    if (kind === "message") return;
    if (stepId === SLIME_ACTION_ID && npcId === GERRANT_NPC_ID) {
      // Pt1: the slime arrives with Gerrant's "Aha!" line, with no chat line of its own.
      if (!has(player, BLAMISH_SLIME)) give(player, BLAMISH_SLIME);
      return;
    }
    if (!ACHIETTIES_IDS.has(npcId) || stepId !== COMPLETE_ACTION_ID) return;
    if (quest.isComplete(player)) return;
    const slots = PROOFS.map((id) => offeredSlot(player, id));
    if (slots.includes(-1)) return talks.cancel(player);
    // 41b t1928 has one partial inventory update. Our inventory sends a single full snapshot.
    offers.get(player).clear();
    const inventory = player.getInventory();
    for (const slot of slots) inventory.deleteAtSlot(slot, 1, false);
    inventory.refreshItems();
    quest.complete(player);
  }

  /** The transcript's message steps live shows in the chatbox's own boxes (Pt1, Pt2), and what each one hands over. */
  const STATEMENT_STEPS = new Set([
    "YffKS2", // Achietties: skill levels below the quest's
    "4R_C6g", // Achietties: requirements not met
    "PO-qdJ", // "Alfonse winks at you." (Pt1 tick 1153)
    "7EvQZ8", // "This door is locked." (Pt2, the side door)
    "AYm3A9", // "You hand Straven the candlestick." (Pt2)
    "uhHLUr", // "Gerrant searches around a bit." (Pt1)
    "34d0oa", // "You hear the door being unbarred from inside." (Grubor)
    "7k6mux", // "You hand the ID papers over to Grip."
    "i9QIkR", // "Grip laughs to himself at the thought."
    "g5J0pQ", // "Perhaps you need another player's help...?"
    "Fny0Oa", // the whiskey in Grip's cupboard
    "5Tvb1E", // the two candlesticks in the chest
  ]);

  /** The boxes that say something has been handed over, and what. */
  const HANDED_IN = new Map([["AYm3A9", CANDLESTICK], [PAPERS_HANDED_OVER_ID, ID_PAPERS]]);

  /**
   * The armband takes the candlestick's slot, with the stage (Pt2 tick 469: one inventory update, slot 24, and varp 5
   * to 6; none on "You hand Straven the candlestick." at 464). A chat closed before this box has changed nothing.
   * Without the candlestick (dropped while the chat was open) nothing is paid.
   */
  function swapForArmband(player, nextStage) {
    const inventory = player.getInventory();
    const slot = offeredSlot(player, CANDLESTICK);
    if (slot < 0) return false;
    offers.get(player).delete(CANDLESTICK);
    inventory.setItem(slot, new Item(ARMBAND, 1)).refreshItems();
    quest.setStage(player, nextStage);
    return true;
  }

  function handleBoxes(event) {
    const { player, stepId, kind, playing } = event;
    if (kind !== "message" || playing?.page !== PAGE) return;
    const stage = quest.getStage(player);
    if (stepId === "g_LN0-") {
      // Pt2: "Straven hands you a Master Thief armband." in an item box, with stage 6.
      event.handled = true;
      if (stage === STAGE_PHOENIX_GRIP && swapForArmband(player, STAGE_PHOENIX_ARMBAND)) event.box = { items: [ARMBAND] };
      else talks.cancel(player);
      return;
    }
    if (stepId === "8uo92y") {
      // Ours, as Straven's (no Black Arm capture): "Katrine gives you a master thief armband." with stage 13.
      event.handled = true;
      if (stage === STAGE_BLACK_CANDLESTICK && swapForArmband(player, STAGE_BLACK_ARMBAND)) event.box = { items: [ARMBAND] };
      else talks.cancel(player);
      return;
    }
    if (stepId === "d64tN5") {
      event.handled = true;
      if (giveGripKey(event)) {
        delivered.add(playing);
        event.box = { items: [MISC_KEY] };
      }
      return;
    }
    if (!STATEMENT_STEPS.has(stepId)) return;
    event.handled = true;
    // What is handed over here has gone from its slot: the talk ends, and nothing says it was.
    const handed = HANDED_IN.get(stepId);
    if (handed !== undefined && offeredSlot(player, handed) < 0) {
      talks.cancel(player);
      return;
    }
    event.box = { statement: true };
    if (stepId === "PO-qdJ" && stage === STAGE_PHOENIX_STRAVEN) quest.setStage(player, STAGE_PHOENIX_ALFONSE);
    if (stepId === PAPERS_HANDED_OVER_ID && stage === STAGE_BLACK_MANSION) {
      player.getInventory().deleteAtSlot(offeredSlot(player, ID_PAPERS), 1);
      offers.get(player).delete(ID_PAPERS);
      quest.setStage(player, STAGE_BLACK_GRIP);
    }
  }

  /** Gerrant is not indexed for this page; replay the lava-eel conversation. */
  function handleGerrant(event) {
    const { player, npcId } = event;
    if (npcId !== GERRANT_NPC_ID) return false;
    if (quest.getStage(player) < STAGE_STARTED) return false;
    event.handled = true;
    const variant =
      has(player, BLAMISH_SLIME) || has(player, BLAMISH_OIL) || has(player, OILY_ROD)
        ? "cooked-lava-eel-talking-to-gerrant-again-with-blamish-snail-slime-blamish-oil-or-an-oily-fishing-rod"
        : "cooked-lava-eel-talking-to-gerrant";
    talks.play(player, npcId, variant, { npc: event.npc ?? null });
  }

  const BLAMISH_OIL_LEVEL = 25;
  const BLAMISH_OIL_XP = 80;

  /** Blamish slime + unfinished harralander potion -> blamish oil. */
  function handleSlimeOnPotion(event) {
    const ids = [event.usedItemId, event.usedWithItemId];
    if (!ids.includes(BLAMISH_SLIME) || !ids.includes(HARRALANDER_UNF)) return;
    const { player } = event;
    event.handled = true;
    // Wiki (Blamish oil): "requires level 25 Herblore to be made and gives 80 Herblore experience". The refusal is
    // the Herblore plugin's own combine line (no recording shows it for this oil), a messagebox with its mesbox
    // chat line as the skill's (rsprox_transcripts/227/910269.txt tick 22640).
    if (player.getSkillManager().getCurrentLevel(Skill.HERBLORE) < BLAMISH_OIL_LEVEL) {
      Herblore.mesbox(player, `You need a Herblore level of ${BLAMISH_OIL_LEVEL} to combine those.`);
      return;
    }
    // Pt1 ticks 276-277: the slime's jar comes back as a sample bottle, the potion becomes the
    // oil, and a filtered "You mix the slime into your potion." with the mixing animation (363).
    take(player, BLAMISH_SLIME);
    take(player, HARRALANDER_UNF);
    give(player, BLAMISH_OIL);
    player.getInventory().forceAdd(player, new Item(SAMPLE_BOTTLE, 1));
    player.getSkillManager().addExperiences(Skill.HERBLORE, BLAMISH_OIL_XP);
    Herblore.spam(player, "You mix the slime into your potion.");
    player.performAnimation(new api.core.Animation(363));
  }

  /** Blamish oil + fishing rod -> oily fishing rod. */
  function handleOilOnRod(event) {
    const ids = [event.usedItemId, event.usedWithItemId];
    if (!ids.includes(BLAMISH_OIL) || !ids.includes(FISHING_ROD)) return;
    const { player } = event;
    // Pt1 tick 284: the rod becomes the oily rod, the oil's vial is kept, and an item box shows the oily rod.
    take(player, BLAMISH_OIL);
    take(player, FISHING_ROD);
    give(player, OILY_ROD);
    player.getInventory().forceAdd(player, new Item(VIAL, 1));
    talks.showBox(player, new ItemStatementDialogue(0, OILY_ROD, "You rub the oil into the fishing rod."));
    event.handled = true;
  }

  /**
   * The Black Arm member's own kill, for the keyring (the solo deviation): from his job at the mansion until Katrine
   * has the candlestick, so one who loses both the keyring and the candlesticks can fetch them again.
   */
  const mayKillGrip = (player) => isBlackArm(player)
    && (quest.getStage(player) === STAGE_BLACK_GRIP || quest.getStage(player) === STAGE_BLACK_CANDLESTICK);

  /**
   * Grip's death. Pt2 tick 189: the Phoenix member's kill (stage 4, through the side room's arrowslit) writes stage 5
   * and Grip's keyring falls on his tile for the killer, where live's Black Arm partner picks it up. The Black Arm
   * member's own kill (stages 11 and 12, the solo deviation) drops it the same way, in reach. The Phoenix member who owns no
   * candlestick is handed one (the solo stand-in for the partner's candlestick, see the header).
   */
  function handleNpcDeath(event) {
    const player = event.killer ?? event.player;
    const { npcId } = event;
    if (!player || npcId !== GRIP_NPC_ID) return;
    const stage = quest.getStage(player);
    const phoenix = isPhoenix(player) && (stage === STAGE_PHOENIX_CHARLIE || stage === STAGE_PHOENIX_GRIP);
    const blackArm = mayKillGrip(player);
    if (!phoenix && !blackArm) return;
    const at = event.location
      ? new Location(event.location.x, event.location.y, event.location.z)
      : event.npc?.getLocation?.()?.clone?.();
    if (at && !api.core.Bank.owns(player, KEYRING)) {
      api.getItemOnGroundManager().registerLocation(player, new Item(KEYRING, 1), at, event.npc?.getPrivateArea?.());
    }
    if (!phoenix) return;
    if (stage === STAGE_PHOENIX_CHARLIE) quest.setStage(player, STAGE_PHOENIX_GRIP);
    if (!api.core.Bank.owns(player, CANDLESTICK)) {
      player.getInventory().forceAdd(player, new Item(CANDLESTICK, 1));
      // Ours (no capture: live's candlestick comes from the partner by trade), in the words of live's journal.
      player.sendMessage("A rival gang member collects a candlestick from the Treasure Room for you.");
    }
  }

  // Reporting in has a success box before the receive action. Pay once, when the box opens,
  // even if the player interrupts it or drops the key before continuing. Repeat duty has no box.
  const delivered = new WeakSet();
  /** Both canonical key handovers: the first reporting-in menu and Grip's repeat duty menu. */
  function receiveGripKey(event) {
    const { npcId, playing, stepId } = event;
    if (npcId !== GRIP_NPC_ID || !(
      (playing?.page === PAGE && playing.variant === "master-thieves-armband-black-arm-gang-reporting-in" && stepId === INITIAL_MISC_KEY_ACTION_ID) ||
      (playing?.page === "Grip" && playing.variant === "standard-dialogue" && stepId === REPEAT_MISC_KEY_ACTION_ID)
    )) return;
    event.handled = true;
    if (!delivered.has(playing)) giveGripKey(event);
  }

  function giveGripKey({ player, npc }) {
    if (!player?.isRegistered() || player.isDyingReturn() || player.getHitpoints() <= 0 || !npc?.isRegistered()
        || npc.isDyingFunction() || npc.getHitpoints() <= 0
        || npc.getPrivateArea() !== player.getPrivateArea() || npc.getLocation().getZ() !== player.getLocation().getZ()
        || npc.getLocation().getDistance(player.getLocation()) > 2
        || gangOf(player) !== GANG_BLACK_ARM || quest.getStage(player) < STAGE_BLACK_GRIP
        || quest.getStage(player) >= STAGE_COMPLETE || has(player, MISC_KEY)) {
      talks.cancel(player);
      return;
    }
    // The source condition asks whether the key is carried, not whether one was ever issued or banked.
    if (player.getInventory().getAddableAmount(new Item(MISC_KEY, 1)) !== 1) {
      player.sendMessage("You don't have enough inventory space.");
      talks.cancel(player);
      return;
    }
    give(player, MISC_KEY);
    return has(player, MISC_KEY);
  }

  // The Entrana firebird and the Ice Queen drop the feather and the gloves to the ground through their drop tables.

  /** Worn ice gloves, or smiths gloves (i) (Wiki: Heroes' Quest; Quest Helper). */
  function wearingIceGloves(player) {
    const id = player.getEquipment().get(Equipment.HANDS_SLOT)?.getId?.();
    return id === ICE_GLOVES || id === SMITHS_GLOVES_I;
  }

  /**
   * After the quest the fire feather "cannot be re-obtained" (Wiki: Fire feather): the Entrana firebird's drop table
   * keeps it off the floor for a killer who has completed the quest, as Lost City's 2004 content does.
   */
  function withholdFireFeather({ player, npcId, context }) {
    if (npcId !== FIREBIRD_NPC_ID || !context || !player) return;
    if (quest.getStage(player) >= STAGE_COMPLETE) context.handledItemIds.add(FIRE_FEATHER);
  }

  /**
   * Before the quest, after it, or with a feather already owned: the Wiki's pre-quest line, and the feather stays.
   * Only the first is the Wiki's case; the other two are ours (the Wiki: after the quest it "cannot be re-obtained",
   * which also covers a feather left on the ground from an earlier kill, and a duplicate comes via Death's Office).
   */
  function noReasonToTake(player) {
    const stage = quest.getStage(player);
    return stage < STAGE_STARTED || stage >= STAGE_COMPLETE || api.core.Bank.owns(player, FIRE_FEATHER);
  }

  /** Take on the fire feather (Wiki: Fire feather; Transcript:Heroes' Quest). */
  function handleFeatherPickup(event) {
    const { player } = event;
    if (event.groundItemId !== FIRE_FEATHER) return;
    if (noReasonToTake(player)) {
      event.handled = true;
      // Pt2: with a feather already owned during the quest, live says this instead of the Wiki's pre-quest line.
      const during = quest.getStage(player) >= STAGE_STARTED && quest.getStage(player) < STAGE_COMPLETE;
      player.sendMessage(during ? "You already have one. You don't need another."
        : "It looks dangerously hot, and you have no reason to take it.");
      return;
    }
    if (wearingIceGloves(player)) return;
    event.handled = true;
    player.forceChat("Ouch!");
    // "About 1/8 of their current HP" (Wiki); ours: after pending damage, rounded down, at least 1, never the last
    // Hitpoint.
    const hitpoints = player.getHitpointsAfterPendingDamage();
    const damage = Math.min(Math.max(1, Math.floor(hitpoints / 8)), hitpoints - 1);
    if (damage > 0) player.getCombat().getHitQueue().addPendingDamage([new HitDamage(damage, HitMask.RED)]);
    player.sendMessage("It is too hot to take. You need something cold to pick it up with.");
  }

  /**
   * A second guard on Telekinetic Grab's landing, which asks magic:can-telekinetic-grab first: the only transfer
   * that does not pass handleFeatherPickup.
   */
  function handleFeatherTransfer(event) {
    if (event.itemId === FIRE_FEATHER && event.source === "telegrab") event.allow = false;
  }

  /** "It is impossible to telegrab this item, even if the player is wearing the ice gloves." (Wiki: Fire feather) */
  function handleFeatherTelegrab(event) {
    if (event.groundItem?.getItem?.()?.getId() !== FIRE_FEATHER) return;
    event.allow = false;
    event.player.sendMessage("I can't use Telekinetic Grab on this object.");
  }

  /**
   * Search on the treasure room's open chest (Wiki: "Search the chest to obtain two candlesticks", and the chest is
   * empty if a candlestick is already in the inventory or bank; Transcript: "You find two candlesticks in the
   * chest."). A Black Arm member who reported to Grip, or a Phoenix member past Grip, finds them; Black Arm moves to
   * stage 12. Anyone else, or with a candlestick owned, finds nothing (Chests.plugin.js's line).
   */
  function searchCandlestickChest(event) {
    if (event.objectId !== CANDLESTICK_CHEST_OPEN) return false;
    const { player } = event;
    const stage = quest.getStage(player);
    const eligible = (isBlackArm(player) && (stage === STAGE_BLACK_GRIP || stage === STAGE_BLACK_CANDLESTICK))
      || (isPhoenix(player) && stage === STAGE_PHOENIX_GRIP);
    if (!eligible || api.core.Bank.owns(player, CANDLESTICK)) {
      player.sendMessage("You search the chest but find nothing.");
      return true;
    }
    if (player.getInventory().getFreeSlots() < 2) {
      player.getInventory().full();
      return true;
    }
    give(player, CANDLESTICK, 2);
    if (stage === STAGE_BLACK_GRIP) quest.setStage(player, STAGE_BLACK_CANDLESTICK);
    talks.play(player, GRIP_NPC_ID, "master-thieves-armband-black-arm-gang-searching-the-chest-with-the-candlesticks");
    return true;
  }

  /** A living Grip or pirate guard in the mansion, nearest the player (none: null). */
  function livingMansionNpc(player, npcId) {
    let best = null;
    for (const npc of api.getWorld()?.getNpcs?.() ?? []) {
      if (npc?.getId?.() !== npcId || !npc.isRegistered?.() || npc.isDyingFunction?.() || npc.getHitpoints?.() <= 0) continue;
      const at = npc.getLocation();
      if (at.getZ() !== 0 || at.getX() < MANSION_MIN_X || at.getX() > MANSION_MAX_X || at.getY() < MANSION_MIN_Y || at.getY() > MANSION_MAX_Y) continue;
      if (npc.getPrivateArea?.() !== player.getPrivateArea?.()) continue;
      if (!best || at.getDistance(player.getLocation()) < best.getLocation().getDistance(player.getLocation())) best = npc;
    }
    return best;
  }

  /**
   * Search on Grip's open drinks cabinet (gripcbopen at 2775,3196; Open and Shut are loc-swaps.json rows). The
   * transcript's scene: with Grip alive and a pirate guard there, the guard's warning and the choice; else the whiskey.
   * The variant's guarded half is not nested under its condition, so the half to play is picked here.
   */
  function searchGripCupboard(event) {
    if (event.objectId !== GRIP_CUPBOARD_OPEN) return false;
    event.handled = true;
    const { player } = event;
    const grip = livingMansionNpc(player, GRIP_NPC_ID);
    const guarded = !!grip && !!livingMansionNpc(player, NpcIdentifiers.PIRATE_GUARD);
    const select = (steps) => (guarded
      ? steps.filter((step) => step.type !== "condition")
      : steps.find((step) => step.type === "condition" && step.id === DRINKS_CABINET_UNGUARDED)?.steps ?? []);
    talks.play(player, GRIP_NPC_ID, DRINKS_CABINET_VARIANT, { select, npc: grip });
    return true;
  }

  /**
   * Grip's "Stay out of my drinks cabinet!" draws him to the searcher (Wiki, Heroes' Quest: "Grip will then come into
   * the room"). rsprox 930071 ticks 276-282: he shouts on his first step and walks from 2773,3191 to the tile beside the
   * Black Arm player at the cabinet, then heads back; here his wander radius walks him home.
   */
  function lureGrip(request) {
    const { player, npc } = request;
    if (!npc?.isRegistered?.() || npc.getId?.() !== GRIP_NPC_ID || npc.isDyingFunction?.()) return;
    if (api.core.CombatFactory.inCombat(npc)) return;
    api.core.PathFinder.calculateEntityRoute(npc, player, 1);
  }

  /** The unguarded cabinet's "receive whisky" (Transcript: "You find a bottle of whiskey in the cupboard."). */
  function receiveCabinetWhisky(event) {
    const { player, playing, stepId } = event;
    if (playing?.page !== PAGE || playing.variant !== DRINKS_CABINET_VARIANT || stepId !== DRINKS_CABINET_WHISKY_ACTION_ID) return;
    event.handled = true;
    player.getInventory().forceAdd(player, new Item(ItemIdentifiers.WHISKY, 1));
  }

  /** The player is on the far side of a wall door: north of `y`, or east of `x`. */
  const northOf = (player, y) => player.getLocation().getY() >= y;
  const eastOf = (player, x) => player.getLocation().getX() >= x;

  /** Asks Doors.plugin.js to open (pass through) a door for a request this plugin has approved. */
  function openDoor(player, object) {
    const request = { player, object, handled: false };
    api.emitCustomEvent("door:open", request);
    return request.handled;
  }

  /** A locked door's message box (Pt2 shows "This door is locked." as one at the side door). */
  function lockedBox(player) {
    talks.showBox(player, new api.core.StatementDialogue(0, "This door is locked."));
  }

  /** The nearest live NPC with this id, for a chathead and facing when a door starts its conversation. */
  function nearestNpc(npcId, player) {
    let best = null;
    for (const npc of api.getWorld()?.getNpcs?.() ?? []) {
      if (npc?.getId?.() !== npcId) continue;
      if (!best || npc.getLocation().getDistance(player.getLocation()) < best.getLocation().getDistance(player.getLocation())) best = npc;
    }
    return best;
  }

  /**
   * door:toggle for the quest's doors (the generic Doors plugin asks before it opens any). Doors.plugin.js holds
   * their captured pass-throughs; this decides who may pass.
   */
  function guardQuestDoors(event) {
    if (event.handled) return;
    const { player, objectId } = event;
    const stage = quest.getStage(player);
    if (objectId === KITCHEN_DOOR) {
      // Pt2 ticks 77-81: a Phoenix member Alfonse has sent round the back walks through; the kitchen side may always
      // leave. Anyone else gets Alfonse's "Hey! You can't go through there!" (Transcript).
      if (northOf(player, KITCHEN_Y) || (isPhoenix(player) && stage >= STAGE_PHOENIX_ALFONSE)) return;
      event.handled = true;
      talks.play(player, ALFONSE_NPC_ID, "master-thieves-armband-phoenix-gang-trying-to-go-into-the-kitchen-early",
        { npc: nearestNpc(ALFONSE_NPC_ID, player) });
      return;
    }
    if (objectId === SIDE_DOOR) {
      // Pt2 tick 261: from the side room it opens. From the garden live wants the misc. key used on it (Pt2 ticks
      // 160-162); without one, the Transcript's "This door is locked." The solo Phoenix member at stage 4 or 5 has
      // no Black Arm partner to get the key from, so it opens for them (header).
      if (northOf(player, SIDE_ROOM_Y)) return;
      if (isPhoenix(player) && (stage === STAGE_PHOENIX_CHARLIE || stage === STAGE_PHOENIX_GRIP)) return;
      event.handled = true;
      talks.play(player, CHARLIE_NPC_ID,
        "master-thieves-armband-phoenix-gang-attempting-to-enter-scarface-pete-s-mansion-without-using-the-key");
      return;
    }
    if (objectId === TREASURE_DOOR) {
      // Wiki: the treasure room's door opens with Grip's keyring. Leaving is free. The locked box is ours.
      if (eastOf(player, TREASURE_ROOM_X) || has(player, KEYRING)) return;
      event.handled = true;
      lockedBox(player);
      return;
    }
    if (objectId === HIDEOUT_DOOR) {
      // Wiki: Grubor answers the Black Arm hideout's door; once he has had the password ("Four leaved clover",
      // stage 8) a Black Arm member walks in. Leaving is free; anyone else talks to Grubor through the door.
      if (eastOf(player, HIDEOUT_DOOR_X) || (isBlackArm(player) && stage >= STAGE_BLACK_HQ)) return;
      event.handled = true;
      talks.play(player, GRUBOR_NPC_ID, selectVariant({ npcId: GRUBOR_NPC_ID, player }), { npc: nearestNpc(GRUBOR_NPC_ID, player) });
    }
  }

  /** The misc. key or Grip's keyring used on their doors (Pt2 ticks 160-162: the key on the side door). */
  function handleKeyOnDoor(event) {
    const { player, objectId, itemId, object } = event;
    if (objectId === SIDE_DOOR && itemId === MISC_KEY && !northOf(player, SIDE_ROOM_Y)) {
      openDoor(player, object);
      event.handled = true;
      return;
    }
    if (objectId === TREASURE_DOOR && itemId === KEYRING && !eastOf(player, TREASURE_ROOM_X)) {
      openDoor(player, object);
      event.handled = true;
    }
  }

  /**
   * Push on the kitchen's secret panel (Pt2 ticks 145-148: a pass-through west into Mr Olbors' garden). Charlie shows
   * a Phoenix member the way at stage 4; from the garden side it always lets the player back. Anyone else finds
   * nothing (ours: the generic line).
   */
  function pushKitchenPanel(event) {
    if (event.objectId !== KITCHEN_PANEL) return false;
    const { player, object } = event;
    if (player.getLocation().getX() < KITCHEN_PANEL_X || (isPhoenix(player) && quest.getStage(player) >= STAGE_PHOENIX_CHARLIE)) {
      openDoor(player, object);
      return true;
    }
    player.sendMessage("Nothing interesting happens.");
    return true;
  }

  /** Cook a raw lava eel (the eel itself is obtained elsewhere). */
  function handleItemAction(event) {
    if (event.itemId !== RAW_LAVA_EEL) return;
    if (!/cook/i.test(String(event.option ?? ""))) return;
    const { player } = event;
    if (player.getSkillManager().getCurrentLevel(Skill.COOKING) < 53) return;
    take(player, RAW_LAVA_EEL);
    give(player, COOKED_LAVA_EEL);
    player.getSkillManager().addExperiences(Skill.COOKING, 140);
    player.sendMessage("You cook the lava eel.");
    event.handled = true;
  }

  function handleLogin({ player }) {
    refreshQuestList(player);
  }

  /** Garv's live NPC, for the chathead and facing while he speaks from the doorway (he wanders one tile). */
  function garvNpc() {
    return [...(api.getWorld()?.getNpcs?.() ?? [])].find((npc) => npc?.getId?.() === GARV_NPC_ID) ?? null;
  }

  /**
   * Stops an unauthorised click on the mansion door on the approach tile before the walk can carry the
   * player through it. The doorway tile is walkable, and an open leaf stands on the first inside tile, so
   * without this the action would resolve from inside and the guard would take the player for an insider.
   * Leaving (source north of the wall) and admitted players keep the ordinary route.
   */
  function routeMansionDoor(event) {
    if (event.objectId !== MANSION_FRONT_DOOR_ID) return;
    const { player, sourceLocation } = event;
    if (!player || !sourceLocation) return;
    if (sourceLocation.y > MANSION_FRONT_DOOR_Y) return;
    if (admittedThroughFront(player)) return;
    event.destination = { x: MANSION_APPROACH.x, y: MANSION_APPROACH.y, z: sourceLocation.z };
  }

  /** A delayed step that belongs to the player, as Cooks' Guild's door plays it. */
  function later(player, ticks, action) {
    TaskManager.submit(new (class extends Task {
      constructor() { super(ticks, player, false); }
      execute() { this.stop(); action(); }
    })());
  }

  /**
   * Walks one player through the front door as Cooks' Guild's door does: the doorway gets an inviswall
   * and the open leaf on that client only, the player steps one tile across, and the closed door returns.
   * The shared leaf never opens, so nobody else can follow through it.
   */
  function walkThroughMansionDoor(player, door) {
    if (!player || !door) return;
    const doorTile = door.getLocation();
    const inside = new Location(doorTile.getX(), doorTile.getY() + 1, doorTile.getZ());
    const goingIn = player.getLocation().getY() <= MANSION_FRONT_DOOR_Y;
    const from = goingIn ? doorTile : inside;
    const sender = player.getPacketSender();
    const wall = new GameObject(CacheDefinitions.getLocId("inviswall"), doorTile.clone(), door.getType(), door.getFace(), null);
    const leaf = new GameObject(MANSION_FRONT_DOOR_ID, inside.clone(), door.getType(), MANSION_DOOR_OPEN_FACE, null);
    sender.sendSound(MANSION_DOOR_SOUND, 1, 0);
    player.getMovementQueue().setBlockMovement(true).reset();
    later(player, MANSION_DOOR_OPEN_TICKS, () => {
      // A stale click (walked or teleported away) does not pull the player back to the door.
      if (player.isRegistered?.() === false || died(player) || !player.getLocation().isWithinDistance(from, 1)) {
        player.getMovementQueue().setBlockMovement(false);
        return;
      }
      if (!player.getLocation().equals(from)) player.moveTo(from.clone());
      sender.sendObject(wall);
      sender.sendObject(leaf);
      TaskManager.submit(landing(new ForceMovementTask(player, 1,
        new ForceMovement(from.clone(), new Location(0, goingIn ? 1 : -1), 0, 30, goingIn ? 0 : 2,
          MANSION_DOOR_WALK_ANIMATION)), player));
      later(player, MANSION_DOOR_CLOSE_TICKS, () => {
        player.getMovementQueue().setBlockMovement(false);
        sender.sendObjectRemoval(leaf);
        sender.sendObject(door);
      });
    });
  }

  /**
   * Scarface Pete's mansion front door. The Wiki: Garv admits a Black Arm member who has reported to Trobert
   * (stage 10 onward); anyone else, including a Phoenix member trying the front, gets "Oi! Where do you think
   * you're going pal?" (Transcript:Heroes' Quest, "Attempting to enter Scarface Pete's mansion from the front").
   * Leaving is free. At stage 9 the click is the Wiki's "Trying to enter the mansion rather than talking to Garv":
   * the same infiltration conversation, whose "You'd better come in then" line moves to stage 10 and opens the door.
   */
  function guardMansionDoor(event) {
    if (event.handled || event.objectId !== MANSION_FRONT_DOOR_ID) return;
    const { player } = event;
    const stage = quest.getStage(player);
    // Admitted Black Arm members, and anyone inside leaving, walk through on their own client: the
    // shared leaf never opens, so an outsider cannot follow.
    if (admittedThroughFront(player) || player.getLocation().getY() > MANSION_FRONT_DOOR_Y) {
      event.handled = true;
      walkThroughMansionDoor(player, event.object);
      return;
    }
    event.handled = true;
    if (isBlackArm(player) && stage === STAGE_BLACK_PAPERS) {
      if (talks.play(player, GARV_NPC_ID, GARV_INFILTRATION_VARIANT, { npc: garvNpc() })) {
        pendingDoors.set(player, event.object);
        return;
      }
    }
    talks.play(player, GARV_NPC_ID, GARV_FRONT_REFUSAL_VARIANT, { npc: garvNpc() });
  }

  /** Walks a conversation's player through the door it was had at, without opening the shared leaf. */
  function openPendingDoor(player) {
    const object = pendingDoors.get(player);
    pendingDoors.delete(player);
    if (!object || player.isRegistered?.() === false) return;
    // A stale conversation (the player walked or teleported away) must not pull them to a door elsewhere.
    const at = object.getLocation?.();
    if (!at || !player.getLocation().isWithinDistance(at, 4)) return;
    walkThroughMansionDoor(player, object);
  }

  /**
   * A later Talk-to is a new conversation: the door a cancelled click held is not its to open. The
   * before-hook runs ahead of the dialogue, so its "You'd better come in then" line cannot use it.
   */
  function clearPendingDoor({ player, npcId }) {
    if (npcId === GARV_NPC_ID) pendingDoors.delete(player);
  }

  /**
   * Grip is the Phoenix Gang's quest kill: the Wiki's Grip transcript ("When trying to attack Grip") has the player
   * refuse because of the witnesses. That recorded refusal is used for every attacker who may not fight him.
   * The documented solo-route deviation keeps the Black Arm player's own kill for the keyring (mayKillGrip).
   */
  function refuseGripAttack(player, grip) {
    if (!talks.play(player, GRIP_NPC_ID, GRIP_ATTACK_REFUSAL_VARIANT, { npc: grip })) {
      player.sendMessage("You can't attack the head guard here.");
    }
  }

  /** The mansion, where Grip stands: one area, so the rule costs nothing for players elsewhere (docs/agents/areas.md). */
  class ScarfacePeteMansion extends Area {
    canAttack(attacker, target) {
      if (!attacker?.isPlayer?.() || target?.getId?.() !== GRIP_NPC_ID) return null;
      // Phoenix members fight him on their route (from Charlie's side entrance) and when helping after the quest.
      if (isPhoenix(attacker) && quest.getStage(attacker) >= STAGE_PHOENIX_CHARLIE) return null;
      if (mayKillGrip(attacker)) return null;
      // canAttack is also a permission probe (target scans, the dwarf cannon, the agent MCP): speak only
      // for an attack the player chose, not one the engine is considering for them.
      const combat = attacker.getCombat?.();
      if (combat?.getTarget?.() === target && !combat.isAutoRetaliating?.()) refuseGripAttack(attacker, target);
      return false;
    }
  }

  quest = registerQuest(api, {
    key: "heroes_quest",
    name: "Heroes' Quest",
    varpId: VARP_HEROES_QUEST,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 1,
    scrollTitle: "You have completed the Heroes' Quest!",
    completionJingleId: 153,
    completionJingleLengthMs: 9955,
    xpRewards: [
      { skillId: Skill.ATTACK.getIndex(), amount: 3075, label: "Attack" },
      { skillId: Skill.DEFENCE.getIndex(), amount: 3075, label: "Defence" },
      { skillId: Skill.STRENGTH.getIndex(), amount: 3075, label: "Strength" },
      { skillId: Skill.HITPOINTS.getIndex(), amount: 3075, label: "Hitpoints" },
      { skillId: Skill.RANGED.getIndex(), amount: 2075, label: "Ranged" },
      { skillId: Skill.FISHING.getIndex(), amount: 2725, label: "Fishing" },
      { skillId: Skill.COOKING.getIndex(), amount: 2825, label: "Cooking" },
      { skillId: Skill.WOODCUTTING.getIndex(), amount: 1575, label: "Woodcutting" },
      { skillId: Skill.FIREMAKING.getIndex(), amount: 1575, label: "Firemaking" },
      { skillId: Skill.SMITHING.getIndex(), amount: 2275, label: "Smithing" },
      { skillId: Skill.MINING.getIndex(), amount: 2575, label: "Mining" },
      { skillId: Skill.HERBLORE.getIndex(), amount: 1325, label: "Herblore" },
    ],
    // Pt2 tick 1513: no item reward; the scroll shows a dragon battleaxe (zoom 400 at 78,128) and these lines.
    rewardText: ["1 Quest Point", "Access to the Heroes' Guild", " A total of 29,232 XP spread", "over twelve skills"],
    scrollItemId: DRAGON_BATTLEAXE,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    buildJournal,
    // The captured journal lines are sent as written (their colour macros already resolved).
    journalAsSent: true,
    onReward: grantReward,
  });

  talks.register();
  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:action", handleBoxes);
  api.onCustomEvent("npc-dialogue:action", receiveGripKey);
  api.onCustomEvent("npc-dialogue:choice", handleChoice);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onNpcInteraction("Gerrant", { "Talk-to": handleGerrant });
  api.onNpcInteraction("Katrine", { "Talk-to": replaceArmband });
  api.onItemOnItem(handleSlimeOnPotion);
  api.onItemOnItem(handleOilOnRod);
  api.onNpcDeath(handleNpcDeath);
  api.onGroundItemPickup(handleFeatherPickup);
  api.onCustomEvent("ground-items:take", handleFeatherTransfer);
  api.onCustomEvent("magic:can-telekinetic-grab", handleFeatherTelegrab);
  api.onCustomEvent("npc-drops:context", withholdFireFeather);
  api.onItemOnObject(handleKeyOnDoor, { noted: false });
  api.onCustomEvent("npc-dialogue:action", receiveCabinetWhisky);
  api.onObjectInteraction("Chest", { Search: searchCandlestickChest });
  api.onObjectInteraction("Cupboard", { Search: searchGripCupboard });
  api.onObjectInteraction("Wall", { Push: pushKitchenPanel });
  api.onNpcInteraction("Achietties", { "Talk-to": talkToAchietties });
  for (const name of TALKERS) api.onNpcInteraction(name, { "Talk-to": talkTo });
  api.onItemAction(handleItemAction);
  api.onPlayerLogin(handleLogin);
  // The generic Doors plugin asks door:toggle before opening any door, as the Champions' Guild's does.
  api.onCustomEvent("door:toggle", guardGuildDoor);
  api.onCustomEvent("door:toggle", guardMansionDoor);
  api.onCustomEvent("door:toggle", guardQuestDoors);
  api.onObjectRoute(routeMansionDoor);
  api.onBeforeNpcInteraction(clearPendingDoor);
  api.registerArea(new ScarfacePeteMansion(MANSION_BOUNDS));

  /** The Achietties standing outside the guild, nearest the player. */
  function achiettiesNpc(player) {
    let best = null;
    for (const npc of api.getWorld()?.getNpcs?.() ?? []) {
      if (!ACHIETTIES_IDS.has(npc?.getId?.())) continue;
      if (!best || npc.getLocation().getDistance(player.getLocation()) < best.getLocation().getDistance(player.getLocation())) best = npc;
    }
    return best;
  }

  /**
   * The Heroes' Guild's double door (2624/2625 at 2902,3510-3511; Wiki, Heroes' Guild: "only accessible to members
   * who have completed the Heroes' Quest"). Pt1 ticks 97-109: before the quest is complete, Open walks the player to
   * the door and Achietties speaks, her conversation as for Talk-to. After it, the pass-through in Doors.plugin.js
   * (Pt2 ticks 1738-1749). Anyone inside may always leave.
   */
  function guardGuildDoor(event) {
    if (!GUILD_DOORS.has(event.objectId) || event.handled) return;
    const { player } = event;
    if (quest.isComplete(player) || player.getLocation().getX() < GUILD_DOOR_X) return;
    event.handled = true;
    const npc = achiettiesNpc(player);
    const npcId = npc?.getId?.() ?? NpcIdentifiers.ACHIETTIES;
    playWithOffer(player, npcId, selectVariant({ npcId, player }), npc);
  }

  /** Pt2: after the quest, Achietties' Talk-to is her greeting alone, then the chat closes. */
  function talkToAchietties(event) {
    const { player, npcId } = event;
    if (!ACHIETTIES_IDS.has(npcId) || !quest.isComplete(player)) return false;
    event.handled = true;
    talks.play(player, npcId, "the-greatest-heroes-of-the-land-talking-to-achietties-or-trying-to-enter-the-guild",
      { select: (steps) => steps.slice(0, 1), npc: event.npc ?? null });
    return true;
  }

  /**
   * Talk-to with one of the quest's people where `selectVariant` has something for them: played by the quest, so that the
   * talk ends with its player (Talk.HeroesQuest.js). Another quest's talk that comes before this one's is left to it.
   */
  function talkTo(event) {
    const { player, npc, npcId, definition } = event;
    if (!DIALOGUE_NPC_IDS.has(npcId)) return false;
    const picked = selectVariant({ npcId, player });
    if (!picked || picked.page === ALFONSE_PAGE) return false;
    const first = api.core.PluginManager.emitNpcDialogueVariant({ player, npc, npcId, definition });
    if ((first?.variant ?? first) !== (picked.variant ?? picked)) return false;
    return playWithOffer(player, npcId, picked, npc);
  }
};
