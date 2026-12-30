/**
 * Fight Arena (members).
 *
 * The words come from the "Fight Arena" transcript page; this plugin supplies the
 * variant selector for Lady Servil, Hengrad, Sammy/Jeremy, Justin, the Khazard
 * guards (Head Guard and Door Guards included), Joe/Kelvin, the slaves, the
 * Spectator and General Khazard, the start hook, the prose-condition answers,
 * the armour chest and cell-key/lock object interactions, the arena-fight
 * deaths (Khazard Ogre -> Khazard Scorpion -> Bouncer -> General Khazard), the
 * jail teleports and the Lady Servil completion action.
 *
 * Stages (varp 17, RuneLite VarPlayerID.ARENAQUEST; LostCity
 * quest_arena/configs/quest_arena.constant): 1 started, 2 armour obtained,
 * 3 told of the Khali brew, 5 Head Guard drunk + cell keys, 6 Sammy freed /
 * first arena fight, 8 ogre defeated, 9 jailed, 10 scorpion defeated,
 * 11 Bouncer defeated, 12 Servils freed / Khazard attacks, 13 Khazard
 * defeated, 14 complete, 15 complete (Khazard defeated).
 * Source: https://github.com/LostCityRS/Content/tree/65b754f768b79b941b21b2a1eb3b0d1ecae3cdfe/scripts/quests/quest_arena
 * The cutscenes (Sammy's cell, Khazard after the ogre, the scorpion's and
 * Bouncer's pens, Khazard after Bouncer) and the fights are
 * fightarena/Scenes.FightArena.js, from the rev 241/242 recordings: each fight
 * plays in its own copy of the arena, left through its escape door and
 * re-entered through the arena door ("Return to the arena?").
 * Gaps: the Khazard barman (1214) is indexed
 * to the "Khazard Barman" page, whose flat transcript has no Khali-brew
 * option, so this plugin plays the Fight Arena barman branch directly
 * through startTranscript once the brew is known. Its other three options are
 * his ordinary ones, written without lines there, so they borrow his own page's.
 */
module.exports = function registerFightArenaQuest(api) {
  const {
    Skill,
    Equipment,
    ItemIdentifiers,
    NpcIdentifiers,
    ObjectIdentifiers,
    CountdownTask,
    TaskManager,
  } = api.core;
  const { loadTranscripts, registerQuest, startTranscript, refreshQuestList } = require("../QuestRuntime");
  const createFightArenaScenes = require("../fightarena/Scenes.FightArena");

  const VARP_FIGHT_ARENA = 17;

  const STAGE_STARTED = 1;
  const STAGE_OBTAINED_ARMOUR = 2;
  const STAGE_TOLD_OF_BREW = 3;
  const STAGE_GIVEN_KHALI_BREW = 5;
  const STAGE_ENTERED_OGRE_FIGHT = 6;
  const STAGE_DEFEATED_OGRE = 8;
  const STAGE_SENT_JAIL = 9;
  const STAGE_DEFEATED_SCORPION = 10;
  const STAGE_DEFEATED_BOUNCER = 11;
  const STAGE_FREED_SERVILS = 12;
  const STAGE_DEFEATED_KHAZARD = 13;
  const STAGE_COMPLETE = 14;
  const STAGE_COMPLETE_DEFEATED_KHAZARD = 15;

  const KHAZARD_HELMET = ItemIdentifiers.KHAZARD_HELMET;
  const KHAZARD_ARMOUR = ItemIdentifiers.KHAZARD_ARMOUR;
  const KHAZARD_CELL_KEYS = ItemIdentifiers.KHAZARD_CELL_KEYS;
  const KHALI_BREW = ItemIdentifiers.KHALI_BREW;
  const COINS = ItemIdentifiers.COINS;

  // Fight Arena objects (cache ids 75-82; the generated names are generic).
  const ARMOUR_CHEST = ObjectIdentifiers.CHEST; // 75, shut, "Search"
  const ARMOUR_CHEST_OPEN = ObjectIdentifiers.CHEST_2; // 76, the same chest open
  // The search as live plays it (rev 241 capture ticks 7009-7013, rev 242 ticks 11338-11344): on arrival
  // human_openchest and the open sound, both delay 10, and varbit busy 1; the next tick the chest opens with
  // the pieces and their box (close and take sounds); it shuts two ticks later, and busy goes back to 0 when
  // the box closes.
  const CHEST_OPEN_SEQ = "human_openchest";
  const CHEST_OPEN_DELAY = 10;
  const BUSY_VARBIT = "busy";
  const CHEST_OPEN_SOUND = 52;
  const CHEST_CLOSE_SOUND = 51;
  const CHEST_CLOSE_SOUND_DELAY = 45;
  const TAKE_SOUND = 2582;
  const CHEST_OPEN_TICKS = 2;
  const PRISON_DOOR = ObjectIdentifiers.PRISON_GATE_3; // 79, arena_prisondoor
  const SAMMY_CELL_DOOR = ObjectIdentifiers.PRISON_GATE_4; // 80, arena_jeremydoor
  const ARENA_DOOR = ObjectIdentifiers.DOOR_9; // 82, fightarena_door2

  const KHAZARD_GUARD_IDS = new Set([
    NpcIdentifiers.KHAZARD_GUARD,
    NpcIdentifiers.KHAZARD_GUARD_3,
    NpcIdentifiers.KHAZARD_GUARD_4,
    NpcIdentifiers.KHAZARD_GUARD_2,
    NpcIdentifiers.KHAZARD_GUARD_5,
    NpcIdentifiers.KHAZARD_GUARD_6,
    NpcIdentifiers.KHAZARD_GUARD_7,
    NpcIdentifiers.KHAZARD_GUARD_8,
    NpcIdentifiers.KHAZARD_GUARD_9,
  ]);
  const HEAD_GUARD_NPC_ID = NpcIdentifiers.HEAD_GUARD;
  const DOOR_GUARD_NPC_IDS = new Set([NpcIdentifiers.DOOR_GUARD, NpcIdentifiers.DOOR_GUARD_2]);
  const JOE_KELVIN_NPC_IDS = new Set([NpcIdentifiers.JOE, NpcIdentifiers.KELVIN]);
  const SLAVE_NPC_IDS = new Set([NpcIdentifiers.SLAVE, NpcIdentifiers.SLAVE_20]);
  const SAMMY_NPC_IDS = new Set([
    NpcIdentifiers.SAMMY_SERVIL,
    NpcIdentifiers.SAMMY_SERVIL_2,
    NpcIdentifiers.SAMMY_SERVIL_3,
    1220, // ponytail: historical Jeremy/Sammy id, no generated identifier
    1221, // ponytail: historical Jeremy/Sammy id, no generated identifier
  ]);
  const LADY_SERVIL_NPC_IDS = new Set([
    NpcIdentifiers.LADY_SERVIL,
    1219, // ponytail: historical Lady Servil id, no generated identifier
  ]);
  const HENGRAD_NPC_IDS = new Set([NpcIdentifiers.HENGRAD]);
  const JUSTIN_NPC_IDS = new Set([
    NpcIdentifiers.JUSTIN_SERVIL,
    NpcIdentifiers.JUSTIN_SERVIL_2,
  ]);
  const SPECTATOR_NPC_IDS = new Set([NpcIdentifiers.SPECTATOR]);
  // Arena Khazard only (fight form 12025-12027 and the static host 12054).
  // 3510 and 12055-12059 are Secrets of the North's Khazard forms; claiming
  // them here hijacked that quest's dialogue and death state.
  const GENERAL_KHAZARD_NPC_IDS = new Set([
    NpcIdentifiers.GENERAL_KHAZARD,
    NpcIdentifiers.GENERAL_KHAZARD_3,
    NpcIdentifiers.GENERAL_KHAZARD_4,
    NpcIdentifiers.GENERAL_KHAZARD_5,
  ]);
  const KHAZARD_OGRE_IDS = new Set([
    NpcIdentifiers.KHAZARD_OGRE,
    NpcIdentifiers.KHAZARD_OGRE_2,
    NpcIdentifiers.KHAZARD_OGRE_3,
  ]);
  const KHAZARD_SCORPION_IDS = new Set([
    NpcIdentifiers.KHAZARD_SCORPION,
    NpcIdentifiers.KHAZARD_SCORPION_2,
    NpcIdentifiers.KHAZARD_SCORPION_3,
  ]);
  const BOUNCER_IDS = new Set([
    NpcIdentifiers.BOUNCER,
    NpcIdentifiers.BOUNCER_2,
    NpcIdentifiers.BOUNCER_3,
    NpcIdentifiers.BOUNCER_4,
    NpcIdentifiers.BOUNCER_5,
    NpcIdentifiers.BOUNCER_6,
  ]);

  const KHAZARD_BARMAN_NPC_ID = NpcIdentifiers.KHAZARD_BARMAN;
  const DIALOGUE_NPC_IDS = new Set([
    ...KHAZARD_GUARD_IDS, HEAD_GUARD_NPC_ID, ...DOOR_GUARD_NPC_IDS,
    ...JOE_KELVIN_NPC_IDS, ...SLAVE_NPC_IDS, ...SAMMY_NPC_IDS,
    ...LADY_SERVIL_NPC_IDS, ...HENGRAD_NPC_IDS, ...JUSTIN_NPC_IDS,
    ...SPECTATOR_NPC_IDS, ...GENERAL_KHAZARD_NPC_IDS, KHAZARD_BARMAN_NPC_ID,
  ]);

  const PAGE = "Fight Arena";
  const BARMAN_PAGE = "Khazard Barman";
  const START_HOOK = "quest:fight-arena:start";
  // "Talking to Sammy Servil after getting the keys": live plays all of it from the keys on
  // his door (rsprox recording local 1001680 tick 7444), its cutscene from "A cutscene begins.".
  const SAMMY_FREED_VARIANT = "getting-the-keys-talking-to-sammy-servil-after-getting-the-keys";
  const KHAZARD_SCENE_DELAY_TICKS = 3;

  // The jail teleport lands in Hengrad's cell where live puts the player (7627); 2605,3141 is a
  // wall outside the cell. The fights' own tiles are in Scenes.FightArena.js.
  const JAIL_TILE = { x: 2598, y: 3143, z: 0 };
  // The arena's only door (loc 82) sits on this tile; it is the arena's
  // entrance/exit and the only placement of that loc in the cache.
  const ARENA_DOOR_TILE = { x: 2606, y: 3152, z: 0 };
  // The re-entry's fade and move, the escape door's in reverse. Ours: no recording re-enters a fight.
  const REENTER_MOVE_TICKS = 2;
  const REENTER_FADE_IN_TICKS = 2;

  // npc-dialogue:action step ids from the transcript.
  const CUTSCENE_BEGINS_ID = "xgLOXp";
  const UNLOCK_CELL_ID = "-GpvYE";
  const SAMMY_WALKS_OFF_ID = "YGE5n0";
  const BARMAN_BREW_MESSAGE_ID = "Dg8YuY";
  const HAND_BREW_MESSAGE_ID = "tRXEfT";
  const KEYS_GIVEN_MESSAGE_ID = "rUfSrN";
  const SPARE_KEYS_MESSAGE_ID = "Ck1lJV";
  const FOLLOW_INTO_ARENA_ID = "0Xedz5";
  const JAIL_TELEPORT_ID = "ND1rhG";
  const OGRE_DEFEAT_JAIL_TELEPORT_ID = "l2eYgD";
  const JAIL_RETURN_TELEPORT_ID = "CDVO1E";
  const ARENA_TELEPORT_ID = "XDkdB3";
  const KHAZARD_ATTACKS_ID = "ZGx6Rg";
  const OGRE_ATTACKS_ID = "jXf_Wp";
  const COMPLETE_ACTION_IDS = new Set([
    "VZ72SC", // after escaping Khazard
    "aAxtbU", // after defeating Khazard
  ]);

  let quest;

  const held = (player, itemId) => player.getInventory().getAmount(itemId) > 0;

  function freeSlots(player) {
    const inventory = player.getInventory();
    return typeof inventory.getFreeSlots === "function"
      ? inventory.getFreeSlots()
      : inventory.isFull()
        ? 0
        : 28;
  }

  function worn(player, slot) {
    return player.getEquipment().get(slot)?.getId?.();
  }

  function wearingArmour(player) {
    return (
      worn(player, Equipment.HEAD_SLOT) === KHAZARD_HELMET &&
      worn(player, Equipment.BODY_SLOT) === KHAZARD_ARMOUR
    );
  }

  function hasHelmet(player) {
    return held(player, KHAZARD_HELMET) || worn(player, Equipment.HEAD_SLOT) === KHAZARD_HELMET;
  }

  function hasArmour(player) {
    return held(player, KHAZARD_ARMOUR) || worn(player, Equipment.BODY_SLOT) === KHAZARD_ARMOUR;
  }

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>General Khazard's men kidnapped the Servil family</str>",
        "<str>for his Fight Arena. I rescued Sammy, fought the</str>",
        "<str>ogre, scorpion and Bouncer, and Lady Servil paid me.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage >= STAGE_DEFEATED_KHAZARD) {
      return [
        "I defeated General Khazard in battle.",
        "I should return to <col=800000>Lady Servil</col> for my reward.",
      ];
    }
    if (stage >= STAGE_FREED_SERVILS) {
      return [
        "The Servils are free, but General Khazard is attacking me.",
        "I should defeat him or escape and speak to <col=800000>Lady Servil</col>.",
      ];
    }
    if (stage >= STAGE_DEFEATED_BOUNCER) {
      return [
        "I killed Bouncer. General Khazard is furious and attacks me.",
        "I must survive and speak to <col=800000>Lady Servil</col>.",
      ];
    }
    if (stage >= STAGE_DEFEATED_SCORPION) {
      return [
        "I defeated the Khazard Scorpion.",
        "General Khazard has set his pet <col=800000>Bouncer</col> on me.",
      ];
    }
    if (stage >= STAGE_SENT_JAIL) {
      return [
        "General Khazard locked me in his jail.",
        "I should talk to <col=800000>Hengrad</col> and fight my way out.",
      ];
    }
    if (stage >= STAGE_DEFEATED_OGRE) {
      return [
        "I defeated the Khazard Ogre and saved Justin Servil.",
        "I should talk to <col=800000>Sammy Servil</col>.",
      ];
    }
    if (stage >= STAGE_ENTERED_OGRE_FIGHT) {
      return [
        "Sammy ran into the arena to help his father.",
        "I must defeat the <col=800000>Khazard Ogre</col>.",
      ];
    }
    if (stage >= STAGE_GIVEN_KHALI_BREW) {
      return [
        "The Head Guard gave me the Khazard cell keys.",
        "I should use them on <col=800000>Sammy's cell</col> and free him.",
      ];
    }
    if (stage >= STAGE_TOLD_OF_BREW) {
      return [
        "The Head Guard wants a <col=800000>Khali brew</col>.",
        "I should buy one from the Khazard barman and give it to him.",
      ];
    }
    if (stage >= STAGE_OBTAINED_ARMOUR) {
      return [
        "I stole a set of Khazard armour from the guards' chest.",
        "I should infiltrate the Fight Arena to the south.",
      ];
    }
    if (stage >= STAGE_STARTED) {
      return [
        "General Khazard's men kidnapped Sir Servil and his son",
        "Jeremy/Sammy for the Fight Arena. I need to find them.",
        "A guard's chest in the building may hold a disguise.",
      ];
    }
    return [
      "I can start this quest by speaking to <col=800000>Lady Servil</col>",
      "north-east of the <col=800000>Fight Arena</col>.",
      "",
      "There are no requirements, but combat level 50 is recommended.",
    ];
  }

  function grantReward(player) {
    player.getSkillManager().addExperiences(Skill.ATTACK, 12175);
    player.getSkillManager().addExperiences(Skill.THIEVING, 2175);
    // All 1,000 at once: a full bag drops the whole stack rather than losing
    // 999 to a silent failed add and keeping only the old single-coin top-up.
    player.getInventory().forceAdd(player, new api.core.Item(COINS, 1000));
  }

  // ==========================================================================
  // Dialogue variant selection
  // ==========================================================================

  function ladyServilVariant(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return { page: "Lady Servil", variant: "standard-dialogue-after-fight-arena" };
    }
    if (stage >= STAGE_DEFEATED_KHAZARD) return "the-battles-talking-to-lady-servil-after-defeating-khazard";
    // Quest Helper lets the player leave the arena as soon as Bouncer dies
    // (stage 11) without talking to, or killing, General Khazard.
    if (stage >= STAGE_DEFEATED_BOUNCER) return "the-battles-talking-to-lady-servil-after-khazard-attacks";
    if (stage >= STAGE_ENTERED_OGRE_FIGHT) return "the-battles-talking-to-lady-servil-after-freeing-sammy-from-the-jail";
    if (stage >= STAGE_TOLD_OF_BREW) return "getting-the-keys-talking-to-lady-servil-after-entering-the-arena";
    if (stage >= STAGE_OBTAINED_ARMOUR) return "entering-the-arena-talking-to-lady-servil-after-getting-armour";
    if (stage >= STAGE_STARTED) return "getting-started-talking-to-lady-servil-after-starting-the-quest";
    return "getting-started-talking-to-lady-servil";
  }

  function hengradVariant(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_DEFEATED_SCORPION) {
      return "the-battles-talking-to-hengrad-in-the-jail-cell-talking-to-hengrad-after-teleporting-out-of-a-fight";
    }
    if (stage >= STAGE_SENT_JAIL) return "the-battles-talking-to-hengrad-in-the-jail-cell";
    if (stage >= STAGE_TOLD_OF_BREW) return "getting-the-keys-talking-to-hengrad";
    return "entering-the-arena-talking-to-hengrad";
  }

  function sammyVariant(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_DEFEATED_BOUNCER) return "the-battles-upon-killing-bouncer";
    if (stage >= STAGE_DEFEATED_OGRE) return "the-battles-upon-killing-the-khazard-ogre";
    if (stage >= STAGE_GIVEN_KHALI_BREW) {
      return held(player, KHAZARD_CELL_KEYS)
        ? "getting-the-keys-talking-to-sammy-servil-after-getting-the-keys"
        : "getting-the-keys-talking-to-sammy-again";
    }
    if (stage >= STAGE_STARTED) return "getting-the-keys-talking-to-sammy-servil";
    return null;
  }

  function justinVariant(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_SENT_JAIL) return "the-battles-talking-to-hengrad-in-the-jail-cell";
    return null;
  }

  function headGuardVariant(player) {
    const stage = quest.getStage(player);
    const wearing = wearingArmour(player);
    if (stage >= STAGE_ENTERED_OGRE_FIGHT) return "getting-the-keys-talking-to-the-head-guard-after-getting-the-keys";
    if (stage >= STAGE_GIVEN_KHALI_BREW) {
      if (!wearing) return "getting-the-keys-talking-to-the-head-guard-after-getting-him-drunk-without-khazard-armour-equipped";
      return held(player, KHAZARD_CELL_KEYS)
        ? "getting-the-keys-talking-to-the-head-guard-after-getting-the-keys"
        : "getting-the-keys-talking-to-the-head-guard-after-losing-the-keys";
    }
    if (stage >= STAGE_TOLD_OF_BREW) {
      if (!wearing) return "entering-the-arena-talking-to-the-head-guard-without-khazard-armour-equipped";
      return held(player, KHALI_BREW)
        ? "getting-the-keys-talking-to-the-head-guard-while-holding-khali-brew"
        : "entering-the-arena-talking-to-the-head-guard-again";
    }
    if (stage >= STAGE_OBTAINED_ARMOUR) {
      if (!wearing) return "entering-the-arena-talking-to-the-head-guard-without-khazard-armour-equipped";
      if (stage < STAGE_TOLD_OF_BREW) quest.setStage(player, STAGE_TOLD_OF_BREW);
      return "entering-the-arena-talking-to-the-head-guard-with-khazard-armour-equipped";
    }
    return "entering-the-arena-talking-to-the-head-guard-without-khazard-armour-equipped";
  }

  /** The off-duty guard by the armour chest: after the quest he just orders the killer out. */
  const OFF_DUTY_GUARD_NPC_ID = 1210;

  function guardVariant(player, npcId) {
    const stage = quest.getStage(player);
    // Only the off-duty guard's talk changes at completion; the arena guards keep theirs.
    if (npcId === OFF_DUTY_GUARD_NPC_ID && quest.isComplete(player)) {
      return { page: "Khazard Guard (Off duty)", variant: "standard-dialogue-after-fight-arena" };
    }
    if (stage >= STAGE_FREED_SERVILS) {
      return "the-battles-upon-killing-bouncer-opening-the-door-to-the-arena-after-khazard-attacks";
    }
    if (stage >= STAGE_ENTERED_OGRE_FIGHT) {
      return wearingArmour(player)
        ? "entering-the-arena-talking-to-khazard-guards-with-khazard-armour-equipped"
        : "entering-the-arena-talking-to-a-khazard-guard-inside-the-building-with-the-armour-unequipped";
    }
    if (stage >= STAGE_OBTAINED_ARMOUR) {
      return "entering-the-arena-talking-to-khazard-guard-by-the-armour-chest-after-stealing-the-armour";
    }
    return "entering-the-arena-talking-to-off-duty-khazard-guard-by-the-armour-chest";
  }

  function doorGuardVariant(player) {
    const stage = quest.getStage(player);
    // After the quest he recognises the player as the General's pet's killer and orders them out
    // (Transcript:Door Guard, "standard-dialogue-after-completion-of-fight-arena").
    if (quest.isComplete(player)) return { page: "Door Guard", variant: "standard-dialogue-after-completion-of-fight-arena" };
    // The jail return is the stage-8 leg only. After the scorpion (stage 10)
    // and Bouncer (stage 11) it would teleport into a sealed cell, so those
    // stages fall back to the Door Guard's own generated page.
    if (stage >= STAGE_DEFEATED_OGRE && stage < STAGE_DEFEATED_SCORPION) {
      return "the-battles-talking-to-a-spectator-after-defeating-the-ogre-talking-to-a-door-guard";
    }
    if (stage >= STAGE_STARTED && stage < STAGE_DEFEATED_SCORPION) {
      return "entering-the-arena-talking-to-the-door-guard-with-khazard-armour-equipped";
    }
    return null;
  }

  function prisonerVariant(player) {
    return quest.getStage(player) >= STAGE_OBTAINED_ARMOUR
      ? "getting-the-keys-talking-to-joe-or-kelvin"
      : "entering-the-arena-talking-to-joe-or-kelvin";
  }

  function slaveVariant(player) {
    return quest.getStage(player) >= STAGE_OBTAINED_ARMOUR
      ? "getting-the-keys-talking-to-a-slave"
      : "entering-the-arena-talking-to-slave";
  }

  function spectatorVariant(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_DEFEATED_BOUNCER) {
      return "the-battles-upon-killing-bouncer-talking-to-the-spectator-after-defeating-khazard";
    }
    if (stage >= STAGE_DEFEATED_OGRE) return "the-battles-talking-to-a-spectator-after-defeating-the-ogre";
    if (stage >= STAGE_ENTERED_OGRE_FIGHT) return "the-battles-talking-to-a-spectator";
    if (stage >= STAGE_OBTAINED_ARMOUR) return "entering-the-arena-talking-to-spectator-after-getting-the-armour";
    if (stage >= STAGE_STARTED) return "getting-started-talking-to-spectator-after-starting-the-quest";
    return null;
  }

  function generalKhazardVariant(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_DEFEATED_KHAZARD) return "the-battles-upon-defeating-general-khazard";
    // The Khazard attack (ZGx6Rg) is the only step that sets stage 12, and it
    // lives in the post-Bouncer conversation, so that conversation has to be
    // offered at stage 11 (Bouncer dead) or stages 12/13 are unreachable.
    if (stage >= STAGE_DEFEATED_BOUNCER) return "the-battles-upon-killing-bouncer";
    if (stage >= STAGE_DEFEATED_SCORPION) return "the-battles-upon-killing-the-scorpion";
    if (stage >= STAGE_DEFEATED_OGRE) return "the-battles-upon-killing-the-khazard-ogre";
    return null;
  }

  function selectVariant({ npcId, player }) {
    if (KHAZARD_GUARD_IDS.has(npcId)) return guardVariant(player, npcId);
    if (npcId === HEAD_GUARD_NPC_ID) return headGuardVariant(player);
    if (DOOR_GUARD_NPC_IDS.has(npcId)) return doorGuardVariant(player);
    if (JOE_KELVIN_NPC_IDS.has(npcId)) return prisonerVariant(player);
    if (SLAVE_NPC_IDS.has(npcId)) return slaveVariant(player);
    if (SAMMY_NPC_IDS.has(npcId)) return sammyVariant(player);
    if (LADY_SERVIL_NPC_IDS.has(npcId)) return ladyServilVariant(player);
    if (HENGRAD_NPC_IDS.has(npcId)) return hengradVariant(player);
    if (JUSTIN_NPC_IDS.has(npcId)) return justinVariant(player);
    if (SPECTATOR_NPC_IDS.has(npcId)) return spectatorVariant(player);
    if (GENERAL_KHAZARD_NPC_IDS.has(npcId)) return generalKhazardVariant(player);
    return null;
  }

  /** Answers the Fight Arena page's prose conditions. */
  function answerCondition({ player, npcId, text }) {
    if (!DIALOGUE_NPC_IDS.has(npcId)) return null;
    const value = String(text).toLowerCase();
    if (value.includes("full inventory")) return player.getInventory().isFull?.() === true;
    if (
      value.includes("does not have the khazard armour equipped") ||
      value.includes("doesn't have the khazard armour equipped") ||
      value.includes("without the khazard armour equipped")
    ) {
      return !wearingArmour(player);
    }
    if (value.includes("with the khazard armour equipped") || value.includes("has the khazard armour equipped")) {
      return wearingArmour(player);
    }
    if (value.includes("5 coins")) return player.getInventory().getAmount(COINS) < 5;
    return null;
  }

  // ==========================================================================
  // Start hook / dialogue actions
  // ==========================================================================

  function handleStartHook({ player, npcId, hook }) {
    if (!LADY_SERVIL_NPC_IDS.has(npcId) || hook !== START_HOOK) return;
    if (quest.getStage(player) < STAGE_STARTED) quest.setStage(player, STAGE_STARTED);
  }

  function teleport(player, tile) {
    player.moveTo(new api.core.Location(tile.x, tile.y, tile.z));
  }

  /**
   * Sammy runs into the arena and the ogre attacks: bring the player in and start the fight.
   * Runs from the follow step (10) and again from the ogre step (12), so closing the chatbox
   * between them still leaves the player in the arena with the ogre; the second call keeps
   * the fight already open.
   */
  function startOgreFight(player) {
    enterOgreFight(player);
    if (scenes.inFight(player)) return;
    scenes.fight(player, "ogre");
  }

  /** Stage 6, as the ogre hits Justin: the cell keys go with it (rev 241 tick 7509). */
  function enterOgreFight(player) {
    if (quest.getStage(player) >= STAGE_ENTERED_OGRE_FIGHT) return;
    quest.setStage(player, STAGE_ENTERED_OGRE_FIGHT);
    if (held(player, KHAZARD_CELL_KEYS)) player.getInventory().deleteNumber(KHAZARD_CELL_KEYS, 1);
  }

  /** The stage each fight is fought at. */
  const FIGHT_STAGES = { scorpion: STAGE_SENT_JAIL, bouncer: STAGE_DEFEATED_SCORPION, khazard: STAGE_FREED_SERVILS };

  /** A scene's end: the fight's copy, with the player and the beast where live's fight starts them. */
  function startFight(player, kind) {
    if (kind === "ogre") return startOgreFight(player);
    if (kind === "jail") return teleport(player, JAIL_TILE);
    // A stale step (the fight already won) has no fight to open: the player waits outside the arena door.
    if (quest.getStage(player) !== FIGHT_STAGES[kind]) {
      const [x, y, z] = scenes.ESCAPE_TILE;
      return teleport(player, { x, y, z });
    }
    scenes.fight(player, kind);
  }

  function sentToJail(player) {
    if (quest.getStage(player) < STAGE_SENT_JAIL) quest.setStage(player, STAGE_SENT_JAIL);
  }

  function khazardAttacks(player) {
    if (quest.getStage(player) < STAGE_FREED_SERVILS) quest.setStage(player, STAGE_FREED_SERVILS);
  }

  /** Item hand-outs and teleports hidden in transcript message/action steps. */
  function handleAction(event) {
    const { player, stepId } = event;
    if (!player || !stepId) return;

    // `message` steps fire twice: once as an action, once with kind "message".
    if (event.kind === "message") {
      if (stepId === BARMAN_BREW_MESSAGE_ID) {
        if (player.getInventory().getAmount(COINS) >= 5) {
          player.getInventory().deleteNumber(COINS, 5);
          player.getInventory().adds(KHALI_BREW, 1);
        }
        return;
      }
      if (stepId === HAND_BREW_MESSAGE_ID) {
        if (held(player, KHALI_BREW)) player.getInventory().deleteNumber(KHALI_BREW, 1);
        if (!held(player, KHAZARD_CELL_KEYS)) player.getInventory().adds(KHAZARD_CELL_KEYS, 1);
        if (quest.getStage(player) < STAGE_GIVEN_KHALI_BREW) {
          quest.setStage(player, STAGE_GIVEN_KHALI_BREW);
        }
        return;
      }
      if (stepId === KEYS_GIVEN_MESSAGE_ID || stepId === SPARE_KEYS_MESSAGE_ID) {
        if (!held(player, KHAZARD_CELL_KEYS)) player.getInventory().adds(KHAZARD_CELL_KEYS, 1);
        if (quest.getStage(player) < STAGE_GIVEN_KHALI_BREW) {
          quest.setStage(player, STAGE_GIVEN_KHALI_BREW);
        }
        return;
      }
      return;
    }

    if (COMPLETE_ACTION_IDS.has(stepId)) {
      if (quest.isComplete(player)) {
        event.handled = true;
        event.end = true;
        return;
      }
      const defeatedKhazard = quest.getStage(player) >= STAGE_DEFEATED_KHAZARD;
      quest.complete(player);
      if (defeatedKhazard) quest.setStage(player, STAGE_COMPLETE_DEFEATED_KHAZARD);
      event.handled = true;
      event.end = true;
      return;
    }
    // The cell cutscene's steps play its moments when it is up; without it (a fixture, or the
    // conversation replayed outside the scene) they fall back to the plain moves below.
    if (stepId === CUTSCENE_BEGINS_ID) {
      event.handled = true;
      if (quest.getStage(player) === STAGE_GIVEN_KHALI_BREW && held(player, KHAZARD_CELL_KEYS)) scenes.cellScene(player);
      return;
    }
    if (stepId === UNLOCK_CELL_ID) {
      event.handled = true;
      scenes.unlockCell(player);
      return;
    }
    if (stepId === SAMMY_WALKS_OFF_ID) {
      event.handled = true;
      scenes.sammyRuns(player);
      return;
    }
    if (stepId === FOLLOW_INTO_ARENA_ID) {
      event.handled = true;
      if (scenes.followSammy(player)) return;
      if (quest.getStage(player) < STAGE_DEFEATED_OGRE) startOgreFight(player);
      return;
    }
    if (stepId === OGRE_ATTACKS_ID) {
      event.handled = true;
      if (scenes.ogreAttacks(player)) return;
      startOgreFight(player);
      return;
    }
    if (stepId === OGRE_DEFEAT_JAIL_TELEPORT_ID) {
      const stage = quest.getStage(player);
      if (stage < STAGE_DEFEATED_OGRE || stage >= STAGE_DEFEATED_SCORPION) {
        event.handled = true;
        return;
      }
      teleport(player, JAIL_TILE);
      if (stage < STAGE_SENT_JAIL) quest.setStage(player, STAGE_SENT_JAIL);
      event.handled = true;
      return;
    }
    if (stepId === JAIL_TELEPORT_ID) {
      event.handled = true;
      if (scenes.takenToJail(player)) return;
      sentToJail(player);
      teleport(player, JAIL_TILE);
      return;
    }
    if (stepId === ARENA_TELEPORT_ID) {
      event.handled = true;
      if (quest.getStage(player) !== STAGE_SENT_JAIL) return;
      if (scenes.scorpionScene(player)) return;
      startFight(player, "scorpion");
      return;
    }
    if (stepId === JAIL_RETURN_TELEPORT_ID) {
      // The door guard's "back to the jail" branch is another way into the
      // Hengrad/scorpion leg; without stage 9 his jail dialogue is not offered.
      // Outside the stage-8/9 window the variant is not offered, and a stale
      // action must not move or advance the player.
      const stage = quest.getStage(player);
      if (stage < STAGE_DEFEATED_OGRE || stage >= STAGE_DEFEATED_SCORPION) {
        event.handled = true;
        return;
      }
      // The jail leg is persisted only once the return actually happened: the
      // player must land in Hengrad's cell before stage 9 (jailed) is durable.
      teleport(player, JAIL_TILE);
      if (quest.getStage(player) < STAGE_SENT_JAIL) quest.setStage(player, STAGE_SENT_JAIL);
      event.handled = true;
      return;
    }
    if (stepId === KHAZARD_ATTACKS_ID) {
      event.handled = true;
      if (scenes.khazardAttacks(player)) return;
      khazardAttacks(player);
      if (quest.getStage(player) === STAGE_FREED_SERVILS && !scenes.inFight(player)) startFight(player, "khazard");
    }
  }

  /** Secrets of the North owns the barman's 100-coin branch while its Evelot trail runs (varbit sotn 14-24). */
  function secretsOfTheNorthOwnsBarman(player) {
    const stage = Number(player.getAttribute("quest.secrets_of_the_north.stage")) || 0;
    return stage >= 14 && stage <= 24;
  }

  /** The Khazard barman's Fight Arena branch is unreachable through the index. */
  function handleNpcInteraction(event) {
    if (event.npcId !== KHAZARD_BARMAN_NPC_ID || event.handled) return;
    const actions = event.definition?.getActions?.() ?? [];
    if (String(actions[event.clickType - 1] ?? "").toLowerCase() !== "talk-to") return;
    const { player } = event;
    if (!player || quest.getStage(player) < STAGE_TOLD_OF_BREW) return;
    if (secretsOfTheNorthOwnsBarman(player)) return;
    event.handled = true;
    startTranscript(
      api,
      player,
      KHAZARD_BARMAN_NPC_ID,
      PAGE,
      "getting-the-keys-talking-to-khazard-barman-after-learning-about-the-khali-brew"
    );
  }

  /** The beer, the news and the goodbye beside the Khali brew: the Wiki marks them as his ordinary lines. */
  function playBarmansOwnOption(choice) {
    if (choice.npcId !== KHAZARD_BARMAN_NPC_ID || choice.playing?.page !== PAGE) return;
    const menu = loadTranscripts(api)?.[BARMAN_PAGE]?.steps?.find((step) => step.type === "choice");
    const steps = menu?.options?.find(({ text }) => text === choice.option)?.steps;
    if (!steps) return;
    if (!steps.some((step) => step.type === "condition")) {
      choice.steps = steps;
      return;
    }
    // The beer: Trail.SecretsOfTheNorth.js counts the coins and sells it, for his own page only.
    choice.end = true;
    api.emitCustomEvent("npc-dialogue:start", { player: choice.player, npc: choice.npc, npcId: choice.npcId, select: () => steps });
  }

  // ==========================================================================
  // Object interactions
  // ==========================================================================

  /** One box and its close: a message box, or an item box with one or two items. */
  function box(player, text, items = []) {
    const { DialogueChainBuilder, StatementDialogue, ItemStatementDialogue, DoubleItemStatementDialogue, EndDialogue } = api.core;
    const dialogue = items.length === 2 ? new DoubleItemStatementDialogue(0, items[0], items[1], text)
      : items.length === 1 ? new ItemStatementDialogue(0, items[0], text)
        : new StatementDialogue(0, text);
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(dialogue).add(new EndDialogue(1)));
  }

  /** The player's own line, as the Wiki's "Using keys on a cell that does not contain Sammy Servil". */
  function playerSays(player, text) {
    const { DialogueChainBuilder, PlayerDialogue, EndDialogue } = api.core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new PlayerDialogue(0, text)).add(new EndDialogue(1)));
  }

  /** The chest open for its two ticks, then shut again (a ground loc everyone sees, as live). */
  let openChest = null;
  function openArmourChest(shut) {
    if (openChest || !shut?.getLocation) return;
    const { GameObject, ObjectManager } = api.core;
    const open = new GameObject(ARMOUR_CHEST_OPEN, shut.getLocation().clone(), shut.getType(), shut.getFace(), null);
    ObjectManager.replaceInPlace(shut, open);
    openChest = { shut, open };
    TaskManager.submit(new CountdownTask(open, CHEST_OPEN_TICKS, () => {
      ObjectManager.replaceInPlace(open, shut);
      openChest = null;
    }));
  }

  /** Players searching the chest or reading its box: busy until the box closes, by any route. */
  const searching = new WeakSet();

  function setBusy(player, value) {
    player.getPacketSender().sendVarbit(api.core.CacheDefinitions.getVarbitId(BUSY_VARBIT), value);
  }

  function chestBoxClosed({ player }) {
    if (!player || !searching.has(player)) return;
    searching.delete(player);
    setBusy(player, 0);
  }

  /**
   * The search live plays on a click: the opening animation and sound, busy until the box closes, and `reveal` a tick
   * later. `reveal` returns false when there is nothing to show after all. A hand-over is busy from the click (912123
   * tick 11338); an empty search only from the box a tick later (`busyOnClick` false: 923214 tick 380, 923418 tick 587),
   * and its `reveal` sets busy itself with `beginBusy`.
   */
  function beginBusy(player) {
    searching.add(player);
    setBusy(player, 1);
  }

  /**
   * Each player's opening search task: one click plays it (912123 tick 11338: one oploc, one opening). The guard is the
   * task's own running state, so a `TaskManager.cancelTasks(player)` (cutscenes, bot movement resets) that stops it
   * before it fires frees the chest again instead of leaving every later click ignored.
   */
  const pendingSearch = new WeakMap();

  function searchChest(player, reveal, busyOnClick = true) {
    if (pendingSearch.get(player)?.isRunning?.()) return;
    const { Animation, CacheDefinitions } = api.core;
    const sender = player.getPacketSender();
    player.performAnimation(new Animation(CacheDefinitions.getSeqId(CHEST_OPEN_SEQ), CHEST_OPEN_DELAY));
    sender.sendSound(CHEST_OPEN_SOUND, 1, CHEST_OPEN_DELAY);
    if (busyOnClick) beginBusy(player);
    player.getMovementQueue?.()?.reset?.();
    const task = new CountdownTask(player, 1, () => {
      pendingSearch.delete(player);
      if (player.isRegistered?.() === false) return;
      if (reveal(sender) === false && !player.getDialogueManager().isActive?.()) chestBoxClosed({ player });
    });
    pendingSearch.set(player, task);
    TaskManager.submit(task);
  }

  /** The pieces handed over a tick after the opening, with the box and sounds live sends with them. */
  function takeArmour(player, chest, missing, text) {
    searchChest(player, (sender) => {
      // A piece taken or the bag filled meanwhile: nothing more is handed out.
      const still = missing.filter((itemId) => itemId === KHAZARD_HELMET ? !hasHelmet(player) : !hasArmour(player));
      if (still.length === 0 || freeSlots(player) < still.length) return false;
      for (const itemId of still) player.getInventory().adds(itemId, 1);
      if (quest.getStage(player) === STAGE_STARTED) quest.setStage(player, STAGE_OBTAINED_ARMOUR);
      openArmourChest(chest);
      sender.sendSound(CHEST_CLOSE_SOUND, 1, CHEST_CLOSE_SOUND_DELAY);
      sender.sendSound(TAKE_SOUND, 1, 0);
      box(player, text, still);
      return true;
    });
  }

  /**
   * Both pieces already held or worn: the same opening, then the chest opens and shuts with a message box (rsprox
   * 923214 ticks 379-380 and 923418 ticks 586-587, rev 243).
   */
  function findNothing(player, chest) {
    searchChest(player, (sender) => {
      if (quest.getStage(player) === STAGE_STARTED) quest.setStage(player, STAGE_OBTAINED_ARMOUR);
      openArmourChest(chest);
      sender.sendSound(CHEST_CLOSE_SOUND, 1, CHEST_CLOSE_SOUND_DELAY);
      beginBusy(player);
      box(player, "You search the chest, but find nothing of interest.");
      return true;
    }, false);
  }

  /**
   * The armour chest. Live (local 1001680 and 1002138, tick 11339 in the latter) gives both pieces
   * in a two-item box, "You search the chest and find a helmet and platebody."; the locked chest and the full
   * bag are the Wiki transcript's boxes. One missing piece is ours: no source shows it.
   */
  function searchArmourChest(player, chest) {
    const stage = quest.getStage(player);
    if (stage < STAGE_STARTED) {
      box(player, "The chest is securely locked.");
      return;
    }
    const helmet = hasHelmet(player);
    const armour = hasArmour(player);
    if (helmet && armour) {
      findNothing(player, chest);
      return;
    }
    const missing = [];
    if (!helmet) missing.push(KHAZARD_HELMET);
    if (!armour) missing.push(KHAZARD_ARMOUR);
    if (freeSlots(player) < missing.length) {
      box(player, "You search the chest and find a helmet and platebody. However, you don't have enough room to take them.",
        [KHAZARD_HELMET, KHAZARD_ARMOUR]);
      return;
    }
    const text = missing.length === 2 ? "You search the chest and find a helmet and platebody."
      : missing[0] === KHAZARD_HELMET ? "You search the chest and find a helmet."
        : "You search the chest and find a platebody.";
    takeArmour(player, chest, missing, text);
  }

  function handleObjectInteraction(event) {
    const { objectId, player } = event;
    if (!player) return;
    if (objectId === ARMOUR_CHEST) {
      event.handled = true;
      searchArmourChest(player, event.object);
      return;
    }
    if (objectId === SAMMY_CELL_DOOR || objectId === PRISON_DOOR) {
      event.handled = true;
      box(player, "The gate is securely locked.");
      return;
    }
    if (objectId === escapeDoorId()) {
      // Only a fight's copy has this door; anywhere else it does nothing.
      event.handled = true;
      const option = event.option ?? event.definition?.getInteractions?.()[event.clickType - 1];
      scenes.escape(player, String(option).toLowerCase() === "quick-escape");
    }
  }

  let escapeDoor = null;
  function escapeDoorId() {
    return escapeDoor ??= api.core.CacheDefinitions.getLocId(scenes.ESCAPE_DOOR_NAME);
  }

  /**
   * "Return to the arena?" (the Wiki's "Re-entering the arena"): the fight the player left, or the scene that
   * leads to it when that scene was never played through.
   */
  function reenterArena(player) {
    // A death already under way keeps the player: its respawn decides where they go.
    if (dying(player)) return false;
    const stage = quest.getStage(player);
    if (stage === STAGE_DEFEATED_OGRE) return scenes.ogreDied(player);
    if (stage === STAGE_SENT_JAIL && scenes.scorpionScene(player)) return true;
    if (stage === STAGE_DEFEATED_SCORPION && scenes.scorpionDied(player)) return true;
    if (stage === STAGE_DEFEATED_BOUNCER) return scenes.bouncerDied(player);
    const kind = stage === STAGE_ENTERED_OGRE_FIGHT ? "ogre"
      : stage === STAGE_SENT_JAIL ? "scorpion"
        : stage === STAGE_DEFEATED_SCORPION ? "bouncer" : null;
    if (!kind) return false;
    // Ours: the escape door's fade and timing in reverse.
    player.getMovementQueue().reset().setBlockMovement(true);
    scenes.Scenes.fade(player, true);
    scenes.Scenes.later(player, REENTER_MOVE_TICKS, () => {
      if (player.isRegistered?.() === false) return;
      // Died in the dark (a poison tick, a hit already queued): no copy opens, the screen comes back for the
      // death animation, and the death keeps the player's controls until its respawn.
      if (dying(player)) return scenes.Scenes.fade(player, false);
      if (quest.getStage(player) !== stage) {
        scenes.Scenes.fade(player, false);
        player.getMovementQueue().setBlockMovement(false);
        return;
      }
      startFight(player, kind);
      scenes.Scenes.later(player, REENTER_FADE_IN_TICKS, () => {
        if (player.isRegistered?.() === false) return;
        scenes.Scenes.fade(player, false);
        if (!dying(player)) player.getMovementQueue().setBlockMovement(false);
      });
    });
    return true;
  }

  const dying = (player) => player.isDyingReturn?.() === true;

  function askToReenter(player) {
    const { DialogueChainBuilder, OptionDialogue } = api.core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new OptionDialogue(0, {
      executeOption(option) {
        scenes.closeMenu(player);
        if (Number(option) === 1) reenterArena(player);
      },
    }, "Yes.", "No.").setTitle("Return to the arena?")));
  }

  /** The door's outer side: east of it, or south of it, where the escape door leaves the player. */
  function outsideArena(player) {
    const at = player.getLocation();
    return at.getX() > ARENA_DOOR_TILE.x || at.getY() < ARENA_DOOR_TILE.y;
  }

  /** Doors.plugin owns the Door/Open hook; answer its door:toggle event first. */
  function handleDoorToggle(event) {
    if (!event || event.handled) return;
    const objectId = event.objectId ?? event.object?.getId?.();
    if (objectId !== ARENA_DOOR) return;
    const option = event.option ?? event.definition?.getInteractions?.()[event.clickType - 1];
    if (option !== "Open") return;
    // Scoped to the arena door's own tile: only loc 82's placement may be
    // locked, never another "Door" that happens to share the id or the name.
    const location = event.location ?? event.object?.getLocation?.();
    const x = location?.x ?? location?.getX?.();
    const y = location?.y ?? location?.getY?.();
    if (x !== ARENA_DOOR_TILE.x || y !== ARENA_DOOR_TILE.y) return;
    const { player } = event;
    if (!player) return;
    const stage = quest.getStage(player);
    if (stage >= STAGE_COMPLETE) return;
    // On the real arena floor (a save from before the fights had copies) the door only lets the player out.
    if (stage >= STAGE_ENTERED_OGRE_FIGHT && !outsideArena(player)) return;
    event.handled = true;
    if (stage < STAGE_ENTERED_OGRE_FIGHT) {
      box(player, "The door is securely locked.");
      return;
    }
    // Once Khazard attacks there is no way back in (Wiki quick guide): a guard by the door turns on the player.
    if (stage >= STAGE_FREED_SERVILS) {
      startTranscript(api, player, NpcIdentifiers.KHAZARD_GUARD, PAGE,
        "the-battles-upon-killing-bouncer-opening-the-door-to-the-arena-after-khazard-attacks");
      return;
    }
    askToReenter(player);
  }

  function handleItemOnObject(event) {
    if (event.itemId !== KHAZARD_CELL_KEYS) return;
    const { objectId, player } = event;
    if (objectId === SAMMY_CELL_DOOR) {
      event.handled = true;
      const stage = quest.getStage(player);
      if (stage < STAGE_GIVEN_KHALI_BREW) {
        box(player, "The gate is securely locked.");
        return;
      }
      if (stage === STAGE_GIVEN_KHALI_BREW) {
        // The whole keys conversation, its cutscene from "A cutscene begins."; the ogre
        // fight starts from the transcript's own action steps.
        startTranscript(api, player, NpcIdentifiers.SAMMY_SERVIL, PAGE, SAMMY_FREED_VARIANT);
        return;
      }
      if (stage < STAGE_DEFEATED_BOUNCER) {
        player.sendMessage("Sammy is in the arena with his father now.");
        return;
      }
      player.sendMessage("You've already rescued Sammy from the fight arena.");
      return;
    }
    if (objectId === PRISON_DOOR) {
      event.handled = true;
      playerSays(player, "The gate is locked, but Sammy's not in there anyway.");
    }
  }

  // ==========================================================================
  // Arena fights
  // ==========================================================================

  /** After the kill animation, plays General Khazard's wiki scene as chatbox dialogue. */
  function playKhazardScene(player, variant, onStart) {
    TaskManager.submit(new CountdownTask(player, KHAZARD_SCENE_DELAY_TICKS, () => {
      if (onStart) onStart();
      startTranscript(api, player, NpcIdentifiers.GENERAL_KHAZARD, PAGE, variant);
    }));
  }

  function handleNpcDeath(event) {
    const player = event.killer ?? event.player;
    if (!player) return;
    const { npcId } = event;
    // A hit landing after the player chose to escape: the fight is over, its copy about to go.
    if (scenes.leaving(player)) return;
    const stage = quest.getStage(player);
    // Each kill plays its scene the tick the beast goes (rev 241 ticks 7568, 7723, 7892); the
    // plain Khazard conversation is what is left without one.
    if (KHAZARD_OGRE_IDS.has(npcId) && stage >= STAGE_ENTERED_OGRE_FIGHT && stage < STAGE_DEFEATED_OGRE) {
      quest.setStage(player, STAGE_DEFEATED_OGRE);
      if (!scenes.ogreDied(player)) playKhazardScene(player, "the-battles-upon-killing-the-khazard-ogre");
      return;
    }
    if (KHAZARD_SCORPION_IDS.has(npcId) && stage >= STAGE_SENT_JAIL && stage < STAGE_DEFEATED_SCORPION) {
      quest.setStage(player, STAGE_DEFEATED_SCORPION);
      if (scenes.scorpionDied(player)) return;
      // Bouncer's pen already seen: Khazard calls for him and he comes into the same fight.
      playKhazardScene(player, "the-battles-upon-killing-the-scorpion", () => scenes.nextBeast(player, "bouncer"));
      return;
    }
    if (BOUNCER_IDS.has(npcId) && stage >= STAGE_DEFEATED_SCORPION && stage < STAGE_DEFEATED_BOUNCER) {
      quest.setStage(player, STAGE_DEFEATED_BOUNCER);
      if (!scenes.bouncerDied(player)) playKhazardScene(player, "the-battles-upon-killing-bouncer");
      return;
    }
    if (GENERAL_KHAZARD_NPC_IDS.has(npcId) && stage >= STAGE_FREED_SERVILS && stage < STAGE_DEFEATED_KHAZARD) {
      quest.setStage(player, STAGE_DEFEATED_KHAZARD);
      playKhazardScene(player, "the-battles-upon-defeating-general-khazard");
    }
  }

  /**
   * A logout in a fight saves the player at the arena door outside (the copy goes with it); the door's "Return
   * to the arena?" takes them back in, so nothing is spawned at login.
   */
  function handleLogin({ player }) {
    scenes.login(player);
    refreshQuestList(player);
  }

  function handleLogout({ player }) {
    if (player) {
      scenes.logout(player);
    }
  }

  /** A line of a cutscene's conversation: its chathead, and a pen's release on its continue. */
  function handleLine(event) {
    if (event?.player) scenes.line(event);
  }

  const scenes = createFightArenaScenes(api, {
    startFight,
    ogreFight: enterOgreFight,
    jailed: sentToJail,
    khazardAttacks,
    stage: (player) => quest.getStage(player),
    STAGE_SENT_JAIL,
    HENGRAD_NPC_ID: NpcIdentifiers.HENGRAD,
  });

  quest = registerQuest(api, {
    key: "fight_arena",
    name: "Fight Arena",
    varpId: VARP_FIGHT_ARENA,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    completionJingleId: 152,
    completionJingleLengthMs: 6325,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    questPoints: 2,
    xpRewards: [
      { skillId: Skill.ATTACK.getIndex(), amount: 12175, label: "Attack" },
      { skillId: Skill.THIEVING.getIndex(), amount: 2175, label: "Thieving" },
    ],
    scrollItemId: KHAZARD_ARMOUR,
    rewardItemLabel: "1,000 Coins",
    buildJournal,
    onReward: grantReward,
  });

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("npc-dialogue:choice", playBarmansOwnOption);
  api.onCustomEvent("door:toggle", handleDoorToggle);
  api.onCustomEvent("interface:closed", chestBoxClosed);
  api.onNpcInteraction(handleNpcInteraction);
  api.onObjectInteraction(handleObjectInteraction);
  api.onItemOnObject(handleItemOnObject, { noted: false });
  api.onNpcDeath(handleNpcDeath);
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
};
