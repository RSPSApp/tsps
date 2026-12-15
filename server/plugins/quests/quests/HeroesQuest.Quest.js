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
 * Black Arm player kills Grip for the keyring at stage 11, because this server does not require a second player
 * (docs/quests/heroes-quest/README.md).
 *
 * Deviation (decision approved 2026-11-15, docs/quests/heroes-quest/README.md): live needs a second player from the
 * other gang (the candlestick and misc. key hand-over). Here either gang's route is finished solo, because on a
 * low-population server a partner from the other gang is often not online and would block the quest.
 */
module.exports = function registerHeroesQuest(api) {
  const { Area, Boundary, Equipment, HitDamage, HitMask, Skill, Item, ItemIdentifiers, NpcIdentifiers, ObjectIdentifiers, Location, GameObject, ForceMovement, ForceMovementTask, CacheDefinitions, Task, TaskManager } = api.core;
  const { registerQuest, startTranscript, refreshQuestList, QUEST_POINTS_ATTRIBUTE } = require("../QuestRuntime");
  const Herblore = require("../../skills/herblore/Common.Herblore");

  const PAGE = "Heroes' Quest";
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

  const CANDLESTICK_CHEST_IDS = [ObjectIdentifiers.CHEST_18, ObjectIdentifiers.CHEST_19];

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
  const hasAllProofs = (player) =>
    has(player, FIRE_FEATHER) && has(player, COOKED_LAVA_EEL) && has(player, ARMBAND);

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
   * conversation opens, so a wrong password or a declined mission moves nothing. Straven's variant has no menu and
   * writes when it is picked.
   */
  function handleChoice({ player, npcId, option }) {
    const stage = quest.getStage(player);
    if (npcId === ALFONSE_NPC_ID && stage === STAGE_PHOENIX_STRAVEN && option === "Do you sell Gherkins?") {
      quest.setStage(player, STAGE_PHOENIX_ALFONSE);
    } else if (npcId === CHARLIE_NPC_ID && stage === STAGE_PHOENIX_ALFONSE && option === "I want to steal Scarface Pete's candlesticks.") {
      quest.setStage(player, STAGE_PHOENIX_CHARLIE);
    } else if (npcId === KATRINE_NPC_ID && stage === STAGE_STARTED && gangOf(player) === GANG_BLACK_ARM && option === "Is there any way I can get the rank of master thief?") {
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

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>I proved myself worthy of the Heroes' Guild.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage === 0) {
      return ["I can start this quest by talking to <col=800000>Achietties</col> by the entrance to the <col=800000>Heroes' Guild</col>, between <col=800000>Taverley</col> and <col=800000>Burthorpe</col>."];
    }
    return [
      "Achietties requires three proofs:",
      `${has(player, FIRE_FEATHER) ? "<str>" : ""}An Entranan firebird feather${has(player, FIRE_FEATHER) ? "</str>" : ""}`,
      `${has(player, COOKED_LAVA_EEL) ? "<str>" : ""}A cooked lava eel${has(player, COOKED_LAVA_EEL) ? "</str>" : ""}`,
      `${stage === STAGE_PHOENIX_ARMBAND || stage >= STAGE_BLACK_ARMBAND || has(player, ARMBAND) ? "<str>" : ""}A master thief's armband${stage === STAGE_PHOENIX_ARMBAND || stage >= STAGE_BLACK_ARMBAND || has(player, ARMBAND) ? "</str>" : ""}`,
      "Work with your Shield of Arrav gang contacts in Brimhaven.",
    ];
  }

  function grantReward(player) {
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

  function stravenVariant(player) {
    const stage = quest.getStage(player);
    // Straven also fronts Shield of Arrav's Phoenix Gang; defer until Heroes' Quest begins.
    if (stage < STAGE_STARTED) return null;
    if (stage === STAGE_STARTED) {
      if (gangOf(player) !== GANG_PHOENIX) return null;
      quest.setStage(player, STAGE_PHOENIX_STRAVEN);
      return "master-thieves-armband-phoenix-gang-talking-to-straven";
    }
    if (stage === STAGE_PHOENIX_GRIP && has(player, CANDLESTICK)) {
      take(player, CANDLESTICK);
      if (!has(player, ARMBAND)) give(player, ARMBAND);
      quest.setStage(player, STAGE_PHOENIX_ARMBAND);
      return "master-thieves-armband-phoenix-gang-handing-in-pete-s-candlestick";
    }
    if (stage === STAGE_PHOENIX_GRIP) {
      return "master-thieves-armband-phoenix-gang-attempting-to-hand-in-pete-s-candlestick-if-you-ve-obtained-it-too-early";
    }
    if (stage >= STAGE_PHOENIX_ARMBAND && !has(player, ARMBAND)) {
      return "master-thieves-armband-phoenix-gang-talking-to-straven-after-the-quest-without-having-a-master-thief-armband";
    }
    return "master-thieves-armband-phoenix-gang-talking-to-straven-again";
  }

  function katrineVariant(player) {
    const stage = quest.getStage(player);
    // Katrine also fronts Shield of Arrav's Black Arm Gang; defer until Heroes' Quest begins.
    if (stage < STAGE_STARTED) return null;
    if (stage === STAGE_BLACK_CANDLESTICK && has(player, CANDLESTICK)) {
      take(player, CANDLESTICK);
      if (!has(player, ARMBAND)) give(player, ARMBAND);
      quest.setStage(player, STAGE_BLACK_ARMBAND);
      return "master-thieves-armband-black-arm-gang-handing-in-pete-s-candlestick";
    }
    if (stage === STAGE_BLACK_CANDLESTICK) {
      return "master-thieves-armband-black-arm-gang-attempting-to-hand-in-pete-s-candlestick-if-you-ve-obtained-it-too-early";
    }
    if (gangOf(player) !== GANG_BLACK_ARM) return null;
    return "master-thieves-armband-black-arm-gang-katrine-s-request";
  }

  function selectVariant({ npcId, player }) {
    const stage = quest.getStage(player);
    if (ACHIETTIES_IDS.has(npcId)) {
      if (stage >= STAGE_COMPLETE) return null; // no post-quest transcript (GAP)
      if (stage >= STAGE_STARTED) return achiettiesVariant(player);
      return "the-greatest-heroes-of-the-land-talking-to-achietties-or-trying-to-enter-the-guild";
    }
    if (npcId === STRAVEN_NPC_ID) return stravenVariant(player);
    if (npcId === KATRINE_NPC_ID) return katrineVariant(player);
    if (npcId === ALFONSE_NPC_ID) {
      return stage === STAGE_PHOENIX_STRAVEN
        ? "master-thieves-armband-phoenix-gang-talking-to-alfonse"
        : { page: "Alfonse the waiter", variant: "standard-dialogue" };
    }
    if (npcId === CHARLIE_NPC_ID) {
      return stage === STAGE_PHOENIX_ALFONSE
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
    if (!meetsRequirements(player)) {
      if (quest.getStage(player) === 0) notifyRequirements(player);
      return;
    }
    if (quest.getStage(player) < STAGE_STARTED) quest.setStage(player, STAGE_STARTED);
  }

  function handleAction({ player, npcId, stepId }) {
    if (stepId === SLIME_ACTION_ID && npcId === GERRANT_NPC_ID) {
      if (!has(player, BLAMISH_SLIME)) {
        give(player, BLAMISH_SLIME);
        player.sendMessage("Gerrant gives you a jar of blamish snail slime.");
      }
      return;
    }
    if (stepId === PAPERS_HANDED_OVER_ID && npcId === GRIP_NPC_ID) {
      if (quest.getStage(player) === STAGE_BLACK_MANSION && has(player, ID_PAPERS)) {
        take(player, ID_PAPERS);
        quest.setStage(player, STAGE_BLACK_GRIP);
      }
      return;
    }
    if (!ACHIETTIES_IDS.has(npcId) || stepId !== COMPLETE_ACTION_ID) return;
    if (quest.isComplete(player)) return;
    if (!hasAllProofs(player)) return;
    take(player, FIRE_FEATHER);
    take(player, COOKED_LAVA_EEL);
    take(player, ARMBAND);
    quest.complete(player);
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
    startTranscript(api, player, npcId, PAGE, variant);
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
    take(player, BLAMISH_SLIME);
    take(player, HARRALANDER_UNF);
    give(player, BLAMISH_OIL);
    player.getSkillManager().addExperiences(Skill.HERBLORE, BLAMISH_OIL_XP);
    player.sendMessage("You mix the slime into your potion.");
  }

  /** Blamish oil + fishing rod -> oily fishing rod. */
  function handleOilOnRod(event) {
    const ids = [event.usedItemId, event.usedWithItemId];
    if (!ids.includes(BLAMISH_OIL) || !ids.includes(FISHING_ROD)) return;
    const { player } = event;
    take(player, BLAMISH_OIL);
    take(player, FISHING_ROD);
    give(player, OILY_ROD);
    player.sendMessage("You rub the oil into the fishing rod.");
    event.handled = true;
  }

  function handleNpcDeath(event) {
    const player = event.killer ?? event.player;
    const { npcId } = event;
    if (!player) return;
    if (npcId === GRIP_NPC_ID) {
      const stage = quest.getStage(player);
      // Only this kill gives a keyring, and stage 4 moves on, so a lost one comes from him again.
      const lost = stage === STAGE_PHOENIX_GRIP && !has(player, KEYRING) && !has(player, CANDLESTICK);
      if (stage !== STAGE_PHOENIX_CHARLIE && stage !== STAGE_BLACK_GRIP && !lost) return;
      // Wiki: "Once he dies, pick up Grip's keyring", so a full bag leaves it on the ground.
      if (!has(player, KEYRING)) player.getInventory().forceAdd(player, new Item(KEYRING, 1));
      if (stage === STAGE_PHOENIX_CHARLIE) quest.setStage(player, STAGE_PHOENIX_GRIP);
    }
  }

  /** Both canonical key handovers: the first reporting-in menu and Grip's repeat duty menu. */
  function receiveGripKey(event) {
    const { player, npc, npcId, playing, stepId } = event;
    if (npcId !== GRIP_NPC_ID || !(
      (playing?.page === PAGE && playing.variant === "master-thieves-armband-black-arm-gang-reporting-in" && stepId === INITIAL_MISC_KEY_ACTION_ID) ||
      (playing?.page === "Grip" && playing.variant === "standard-dialogue" && stepId === REPEAT_MISC_KEY_ACTION_ID)
    )) return;
    event.handled = true;
    if (!player?.isRegistered() || player.isDyingReturn() || player.getHitpoints() <= 0 || !npc?.isRegistered()
        || npc.isDyingFunction() || npc.getHitpoints() <= 0
        || npc.getPrivateArea() !== player.getPrivateArea() || npc.getLocation().getZ() !== player.getLocation().getZ()
        || npc.getLocation().getDistance(player.getLocation()) > 2
        || gangOf(player) !== GANG_BLACK_ARM || quest.getStage(player) < STAGE_BLACK_GRIP
        || quest.getStage(player) >= STAGE_COMPLETE || has(player, MISC_KEY)) {
      event.end = true;
      return;
    }
    // The source condition asks whether the key is carried, not whether one was ever issued or banked.
    if (player.getInventory().getAddableAmount(new Item(MISC_KEY, 1)) !== 1) {
      player.sendMessage("You don't have enough inventory space.");
      event.end = true;
      return;
    }
    give(player, MISC_KEY);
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
      player.sendMessage("It looks dangerously hot, and you have no reason to take it.");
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

  /** The candlestick chest opens with Grip's keyring. */
  function handleChestItem(event) {
    if (!CANDLESTICK_CHEST_IDS.includes(event.objectId) || event.itemId !== KEYRING) return;
    const { player } = event;
    const stage = quest.getStage(player);
    // Only this chest gives a candlestick, and stage 11 moves on, so a lost one comes from it again.
    const lost = stage === STAGE_BLACK_CANDLESTICK && !has(player, CANDLESTICK);
    if (stage !== STAGE_PHOENIX_GRIP && stage !== STAGE_BLACK_GRIP && !lost) return;
    if (!has(player, CANDLESTICK) && player.getInventory().getFreeSlots() < 1) {
      // No capture of this: the wording is ours, as InAidOfTheMyreque's buy-back has it.
      player.sendMessage("You don't have enough inventory space.");
      event.handled = true;
      return;
    }
    if (!has(player, CANDLESTICK)) give(player, CANDLESTICK);
    player.sendMessage("You unlock the chest and take Scarface Pete's candlestick.");
    if (stage === STAGE_BLACK_GRIP) quest.setStage(player, STAGE_BLACK_CANDLESTICK);
    event.handled = true;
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
    if (!player || !door || player.isPlayerBot?.() === true) return;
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
      if (player.isRegistered?.() === false || !player.getLocation().isWithinDistance(from, 1)) {
        player.getMovementQueue().setBlockMovement(false);
        return;
      }
      if (!player.getLocation().equals(from)) player.moveTo(from.clone());
      sender.sendObject(wall);
      sender.sendObject(leaf);
      TaskManager.submit(new ForceMovementTask(player, 1,
        new ForceMovement(from.clone(), new Location(0, goingIn ? 1 : -1), 0, 30, goingIn ? 0 : 2,
          MANSION_DOOR_WALK_ANIMATION)));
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
    // A bot has no chatbox or client to show the door view to.
    if (player.isPlayerBot?.() === true) {
      event.handled = true;
      return;
    }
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
      if (startTranscript(api, player, GARV_NPC_ID, PAGE, GARV_INFILTRATION_VARIANT, null, garvNpc())) {
        pendingDoors.set(player, event.object);
        return;
      }
    }
    startTranscript(api, player, GARV_NPC_ID, PAGE, GARV_FRONT_REFUSAL_VARIANT, null, garvNpc());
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
   * The documented solo-route deviation keeps the Black Arm player's own kill for the keyring at stage 11.
   */
  function refuseGripAttack(player, grip) {
    if (!startTranscript(api, player, GRIP_NPC_ID, PAGE, GRIP_ATTACK_REFUSAL_VARIANT, null, grip)) {
      player.sendMessage("You can't attack the head guard here.");
    }
  }

  /** The mansion, where Grip stands: one area, so the rule costs nothing for players elsewhere (docs/agents/areas.md). */
  class ScarfacePeteMansion extends Area {
    canAttack(attacker, target) {
      if (!attacker?.isPlayer?.() || target?.getId?.() !== GRIP_NPC_ID) return null;
      // Phoenix members fight him on their route (from Charlie's side entrance) and when helping after the quest.
      if (isPhoenix(attacker) && quest.getStage(attacker) >= STAGE_PHOENIX_CHARLIE) return null;
      if (isBlackArm(attacker) && quest.getStage(attacker) === STAGE_BLACK_GRIP) return null;
      if (attacker.isPlayerBot?.() === true) return false;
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
    rewardItemId: ARMBAND,
    rewardItemLabel: "A master thief's armband",
    otherRewards: ["Access to the Heroes' Guild", "Access to the Fountain of Heroes"],
    buildJournal,
    onReward: grantReward,
  });

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:action", receiveGripKey);
  api.onCustomEvent("npc-dialogue:choice", handleChoice);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onNpcInteraction("Gerrant", { "Talk-to": handleGerrant });
  api.onItemOnItem(handleSlimeOnPotion);
  api.onItemOnItem(handleOilOnRod);
  api.onNpcDeath(handleNpcDeath);
  api.onGroundItemPickup(handleFeatherPickup);
  api.onCustomEvent("ground-items:take", handleFeatherTransfer);
  api.onCustomEvent("magic:can-telekinetic-grab", handleFeatherTelegrab);
  api.onCustomEvent("npc-drops:context", withholdFireFeather);
  api.onItemOnObject(handleChestItem, { noted: false });
  api.onItemAction(handleItemAction);
  api.onPlayerLogin(handleLogin);
  // The generic Doors plugin asks door:toggle before opening any door, as the Champions' Guild's does.
  api.onCustomEvent("door:toggle", guardGuildDoor);
  api.onCustomEvent("door:toggle", guardMansionDoor);
  api.onObjectRoute(routeMansionDoor);
  api.onBeforeNpcInteraction(clearPendingDoor);
  api.registerArea(new ScarfacePeteMansion(MANSION_BOUNDS));

  /**
   * Wiki (Heroes' Guild): "The guild is only accessible to members who have completed the Heroes' Quest." Its door
   * (2624/2625 at 2902,3510-3511) opened for anyone. Refused going in; anyone inside may always leave. TSPS wording
   * for the line, as the Legends' Guild door's.
   */
  function guardGuildDoor(event) {
    if (!GUILD_DOORS.has(event.objectId) || event.handled) return;
    const { player } = event;
    if (quest.isComplete(player) || player.getLocation().getX() < GUILD_DOOR_X) return;
    event.handled = true;
    player.sendMessage("You need to complete the Heroes' Quest before you can enter the Heroes' Guild.");
  }
};
