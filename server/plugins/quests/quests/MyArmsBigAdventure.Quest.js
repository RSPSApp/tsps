/**
 * My Arm's Big Adventure (members).
 *
 * The words come from the "My Arm's Big Adventure" transcript page; this plugin
 * supplies the variant selection for Burntmeat, My Arm and Murcaily, the prose
 * conditions, the goutweedy-lump pot, the fertiliser patch prep, the Karamja
 * tubers, the tool hand-ins, the Baby/Giant Roc fight and the completion.
 *
 * Stages (varbit 2790 "myarm", varp 905 "myarm_quest"): the values are the
 * canonical OSRS ones (RuneLite QuestHelper's step map, which the cache's NPC
 * 743 transform confirms - it renders My Arm at 20/30/40/50/60/70 and hides in
 * between): 40 started, 50 name, 60 fetch lump, 70 lump eaten, 80 roof talk (manual),
 * 90 read manual, 100 talk after reading, 110 treat patch, 120-140 talk after
 * treating, 150/160 Barnaby/boat, 170 My Arm at Tai Bwo Wannai, 180-200
 * Murcaily, 210 back at the roof, 220/230 prepare, 240 plant, 250 Baby Roc,
 * 260 Giant Roc, 270 spade, 280 harvested, 290/300 Burntmeat, 310 final talk,
 * 320 complete. Sibling varbits (same varp) are mirrored from persisted
 * attributes: 2791 dung count, 2792 supercompost count, 2793 ship chat, 2794
 * tubers given, 2795 rake joke, 2796 dwarf joke, 2797 first Giant Roc, 2798
 * plant cure, 2799 fake patch (6 raked, 7 compost, 8 tubers, 9 planted).
 *
 * Requirements (wiki): Eadgar's Ruse, Troll Stronghold (both implied by the
 * former) and Jungle Potion complete, 29 Farming (boostable), 10 Woodcutting,
 * and 60% Tai Bwo Wannai favour. The favour is the cleanup minigame's
 * (TaiBwoWannaiCleanup, asked through "tai-bwo-wannai-cleanup:favour"); Murcaily
 * takes the 60% for the tubers, matching the wiki. Favour this quest granted
 * itself before the minigame existed is handed over to it at login.
 * The Feud is also required by the wiki but has no plugin, so it is not gated.
 *
 * Source: https://oldschool.runescape.wiki/w/My_Arm%27s_Big_Adventure and
 * /Quick_guide; rewards per the wiki: 1 Quest point, 10,000 Herblore XP,
 * 5,000 Farming XP, 495 Farming XP at the harvest (below), 29 burnt meat, the
 * disease-free Troll Stronghold herb patch and the rocks shortcut (the shortcut
 * already gates on quest key "my_arms_big_adventure").
 *
 * Gaps/approximations: the Adventurer in Burntmeat's telling is not spawned -
 * his lines play as typed transcript lines. The two cutscenes' cast (the
 * Drunken Dwarf and Unnamed troll child on the roof; Qutiedoll, the broodoo
 * victim and Jagbakoba at Tai Bwo Wannai) is the Cast unit's: the roof as
 * recorded, the village staged beside the player rather than in live's
 * cutscene copy (see its header for what is Ours). The wiki's separate Captain
 * Barnaby step is folded into My Arm's post-treating variant, which already
 * contains the dock/ship scene, and the player is dropped at Brimhaven when it
 * ends; the Roc fight has no instance (owner-only spawns on the roof); the
 * rake breaks on the first hand-in and never again, as in both rev 243
 * recordings (the one-time joke of varbit 2795); the quest patch is
 * permanently disease-free in the farming model regardless of quest state;
 * the post-quest My Arm repeats his final conversation (no post-quest variant
 * in the dump); "attempting to pick the goutweed" and the banknote hand-in are
 * covered only where the transcript provides a variant.
 */
module.exports = function registerMyArmsBigAdventureQuest(api) {
  const {
    Animation,
    CacheDefinitions,
    ChatType,
    CountdownTask,
    Equipment,
    Graphic,
    Item,
    ItemIdentifiers,
    Location,
    NpcIdentifiers,
    ObjectIdentifiers,
    Skill,
    Task,
    TaskManager,
    TeleportHandler,
    TeleportType,
  } = api.core;
  const { loadTranscripts, openIndexedBook, refreshQuestList, registerQuest, startTranscript } = require("../QuestRuntime");
  const FARMING_MANUAL = require("../myarmsbigadventure/data/farming-manual.json");

  // ==========================================================================
  // Ids
  // ==========================================================================

  /** All My Arm cache variants: the kitchen NPC transforms into 741/742/750/751/752, quest spawns use 8411. */
  const MY_ARM_NPC_IDS = new Set([
    NpcIdentifiers.MY_ARM_2, // 741
    NpcIdentifiers.MY_ARM_3, // 742 (the kitchen transform target)
    NpcIdentifiers.MY_ARM_4, // 750
    NpcIdentifiers.MY_ARM_5, // 751
    NpcIdentifiers.MY_ARM_6, // 752
    NpcIdentifiers.MY_ARM, // 8411
  ]);
  const MY_ARM_SPAWN_ID = NpcIdentifiers.MY_ARM; // 8411, has Talk-to
  const BURNTMEAT_NPC_ID = NpcIdentifiers.BURNTMEAT; // 4157
  const MURCAILY_NPC_IDS = new Set([
    NpcIdentifiers.MURCAILY, // 755
    NpcIdentifiers.MURCAILY_2, // 6430
    NpcIdentifiers.MURCAILY_3, // 6431
  ]);
  const MURCAILY_WORK_OPTION = "Is there anything interesting to do around here?";
  const MURCAILY_SPAWN_ID = NpcIdentifiers.MURCAILY_2; // 6430, has Talk-to
  const BABY_ROC_NPC_ID = NpcIdentifiers.BABY_ROC; // 762
  const GIANT_ROC_NPC_ID = NpcIdentifiers.GIANT_ROC; // 763
  const OWN_NPC_IDS = new Set([
    ...MY_ARM_NPC_IDS,
    BURNTMEAT_NPC_ID,
    ...MURCAILY_NPC_IDS,
  ]);

  const COOKING_POT_OBJECT_ID = ObjectIdentifiers.COOKING_POT; // 3662, Death Plateau
  // My Arm's own soil patch (cache myarm_fakefarmingpatch, varbit 2799), at 2830,3695 beside the
  // ordinary herb patch (18816 at 2826,3694), which stays Farming's: rsprox 243/923067, 242/920247.
  const SOIL_PATCH_OBJECT_ID = 18867;

  const BUCKET_ITEM_ID = ItemIdentifiers.BUCKET; // 1925
  const GOUTWEEDY_LUMP_ITEM_ID = ItemIdentifiers.GOUTWEEDY_LUMP; // 9901
  const FARMING_MANUAL_ITEM_ID = ItemIdentifiers.FARMING_MANUAL; // 9903
  const GOUT_TUBER_ITEM_ID = ItemIdentifiers.GOUT_TUBER; // 6311
  const HARDY_GOUT_TUBER_ITEM_ID = ItemIdentifiers.HARDY_GOUT_TUBER; // 4001
  const HARDY_GOUT_TUBERS_ITEM_ID = ItemIdentifiers.HARDY_GOUT_TUBERS; // 9902
  const UGTHANKI_DUNG_ITEM_ID = ItemIdentifiers.UGTHANKI_DUNG; // 4601
  const SUPERCOMPOST_ITEM_ID = ItemIdentifiers.SUPERCOMPOST; // 6034
  const ULTRACOMPOST_ITEM_ID = ItemIdentifiers.ULTRACOMPOST; // 21483
  const COMPOST_ITEM_ID = ItemIdentifiers.COMPOST; // 6032
  const RAKE_ITEM_ID = ItemIdentifiers.RAKE; // 5341
  const RAKE_HEAD_ITEM_ID = ItemIdentifiers.RAKE_HEAD; // 5348
  const RAKE_HANDLE_ITEM_ID = ItemIdentifiers.RAKE_HANDLE; // 5347
  const SEED_DIBBER_ITEM_ID = ItemIdentifiers.SEED_DIBBER; // 5343
  const SPADE_ITEM_ID = ItemIdentifiers.SPADE; // 952
  const PLANT_CURE_ITEM_ID = ItemIdentifiers.PLANT_CURE; // 6036
  const CAMULET_ITEM_ID = ItemIdentifiers.CAMULET; // 6707
  const BURNT_MEAT_ITEM_ID = ItemIdentifiers.BURNT_MEAT; // 2146
  const CLIMBING_BOOTS_ITEM_ID = ItemIdentifiers.CLIMBING_BOOTS; // 3105

  // Quest varbits in varp 905 (myarm_quest) and the Tai Bwo Wannai favour varbit.
  const VARBIT_DUNG = 2791;
  const VARBIT_SUPERCOMPOST = 2792;
  const VARBIT_SHIPCHAT = 2793;
  const VARBIT_TUBERS = 2794;
  const VARBIT_RAKEJOKE = 2795;
  const VARBIT_DWARFJOKE = 2796;
  const VARBIT_FIRST_GIANT_ROC = 2797;
  const VARBIT_BARNABYSWAP = 2798;
  const VARBIT_FAKEPATCH = 2799;

  // Canonical stage values (see header).
  const STAGE_STARTED = 40;
  const STAGE_NAME = 50;
  const STAGE_FETCH_LUMP = 60;
  const STAGE_LUMP_EATEN = 70;
  const STAGE_LEAVE_KITCHEN = 80;
  const STAGE_MANUAL = 90;
  const STAGE_MANUAL_READ = 100;
  const STAGE_PATCH = 110;
  const STAGE_PATCH_TREATED = 120;
  const STAGE_KARAMJA = 170;
  const STAGE_MY_ARM_TAI = 180;
  const STAGE_TUBERS = 210;
  const STAGE_TOOLS = 240;
  const STAGE_PLANTED = 250;
  const STAGE_GIANT_ROC = 260;
  const STAGE_SPADE = 270;
  const STAGE_HARVESTED = 280;
  const STAGE_REPORT = 290;
  const STAGE_REPORTED = 300;
  const STAGE_REWARDED = 310;
  const STAGE_COMPLETE = 320;

  // Fake-patch values (varbit 2799) as QuestHelper reads them.
  const PATCH_RAKED = 6;
  const PATCH_COMPOST = 7;
  const PATCH_TUBERS = 8;
  const PATCH_PLANTED = 9;
  const PATCH_GROWN = 13;
  const PATCH_RIPE = 15;

  const DUNG_REQUIRED = 3;
  const SUPERCOMPOST_REQUIRED = 7;
  const FAVOUR_REQUIRED = 60;
  const BURNT_MEAT_REWARD = 29;
  // Farming XP with each of My Arm's eleven picks (rsprox 243/974863 ticks 14840-14880, 243/975956 ticks 7449-7489; the Wiki has seven).
  const PICK_XP = 45;
  const PICKS = 11;
  const HERBLORE_REWARD_XP = 10000;
  const FARMING_REWARD_XP = 5000;
  const FARMING_REQUIREMENT = 29;
  const WOODCUTTING_REQUIREMENT = 10;

  const TOOL_RAKE = 1 << 0;
  const TOOL_DIBBER = 1 << 1;
  const TOOL_SPADE = 1 << 2;

  const PAGE = "My Arm's Big Adventure";
  const AFTER_PLANTING_VARIANT = "the-rocs-after-my-arm-plants-the-gout-tubers";
  const START_HOOK = "quest:my-arm-s-big-adventure:start";
  const TRIP_END_LINE = "Oh, he's gone. I hope he knows the way to Tai Bwo Wannai Village.";
  const BABY_ALIVE_LINE = "You're worried about that?";
  const GIANT_ALIVE_LINE = "Dat birdie behind you.";
  const ATTACH_HANDLE_SOUND = 2287;
  const RAKE_REATTACH_MESSAGE = "You reattach the rake head to the handle.";

  // Attribute keys (persisted; mirror the sibling varbits on login).
  // Old saves already used stage 70 for picking up the lump, even if subsequently lost.
  const ATE_LUMP = "my-arms-big-adventure:ate-lump";
  const LUMP_TALK = "starting-off-giving-the-goutweedy-lump-to-my-arm";
  const RESUME_LUMP = "starting-off-interrupting-the-dialogue-after-giving-my-arm-the-goutweedy-lump";
  const DUNG_ATTRIBUTE = "my-arms-big-adventure:dung";
  const COMPOST_ATTRIBUTE = "my-arms-big-adventure:supercompost";
  const MANUAL_READ_ATTRIBUTE = "my-arms-big-adventure:manual-read";
  const TUBERS_ATTRIBUTE = "my-arms-big-adventure:tubers-given";
  const RAKE_JOKE_ATTRIBUTE = "my-arms-big-adventure:rake-joke";
  const DWARF_JOKE_ATTRIBUTE = "my-arms-big-adventure:dwarf-joke";
  const FIRST_GIANT_ROC_ATTRIBUTE = "my-arms-big-adventure:first-giant-roc";
  const PLANT_CURE_ATTRIBUTE = "my-arms-big-adventure:plant-cure";
  const FAKEPATCH_ATTRIBUTE = "my-arms-big-adventure:fake-patch";
  const FAVOUR_ATTRIBUTE = "my-arms-big-adventure:tai-bwo-favour";
  const BABY_ROC_DEAD_ATTRIBUTE = "my-arms-big-adventure:baby-roc-dead";
  const GIANT_ROC_DEAD_ATTRIBUTE = "my-arms-big-adventure:giant-roc-dead";
  const TOOLS_ATTRIBUTE = "my-arms-big-adventure:tools-given";
  const PICKS_OWED_ATTRIBUTE = "my-arms-big-adventure:picks-owed";

  // Player-owned house location ids (native POH_HOUSE_LOCATION enum 252 order), as in
  // In Aid of the Myreque; unset falls back to the OSRS default, Rimmington.
  const POH_HOUSE_ATTRIBUTE = "construction:house";
  const POH_LOCATION_NAMES = new Map([
    [1, "Rimmington"],
    [2, "Taverley"],
    [3, "Pollnivneach"],
    [8, "Hosidius"],
    [4, "Rellekka"],
    [13, "Aldarin"],
    [5, "Brimhaven"],
    [6, "Yanille"],
    [9, "Prifddinas"],
  ]);

  const MY_ARM_ROOF_TILE = { x: 2834, y: 3695, z: 0 };
  const MY_ARM_TAI_TILE = { x: 2781, y: 3123, z: 0 };
  const MURCAILY_TILE = { x: 2815, y: 3083, z: 0 };
  const BABY_ROC_TILE = { x: 2834, y: 3692, z: 0 };
  const GIANT_ROC_TILE = { x: 2828, y: 3690, z: 0 };
  const PLANTING_TILE = { x: 2829, y: 3695, z: 0 };
  const RAKE_HEAD_TILE = new Location(2829, 3696, 0);
  const BRIMHAVEN_DOCK = new Location(2768, 3227, 0);
  // Re-entering either area re-syncs the owner-only NPCs (My Arm, Murcaily, the Rocs).
  const ROOF_ZONE = { minX: 2822, maxX: 2838, minY: 3665, maxY: 3701, levels: [0] };
  const VILLAGE_ZONE = { minX: 2755, maxX: 2825, minY: 3045, maxY: 3145, levels: [0] };

  /** Which transcript variant each stage hands Murcaily (My Arm and Burntmeat are owned by name hooks). */
  function selectVariant({ npcId, player }) {
    if (MURCAILY_NPC_IDS.has(npcId)) return selectMurcailyVariant(player);
    // The Talk-to hooks own these NPCs; answering here too keeps the selector
    // complete for the id-indexed ids (and the shared transcript resolver).
    if (MY_ARM_NPC_IDS.has(npcId)) return selectMyArmVariant(player);
    return null;
  }

  /**
   * Burntmeat is shared with Eadgar's Ruse, whose variant selector has already
   * answered by the time the id-index runs. Talk-to is owned here instead, and
   * only once Eadgar's Ruse is complete (or this quest has started) so the
   * Eadgar's Ruse conversations are never stolen.
   */
  function talkToBurntmeat(event) {
    const { player, npcId } = event;
    if (quest.getStage(player) < STAGE_STARTED && !isQuestComplete(player, "eadgars_ruse")) return false;
    if (!startTranscript(api, player, npcId, PAGE, selectBurntmeatVariant(player), undefined, event.npc)) return false;
    return undefined;
  }

  function selectBurntmeatVariant(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_REWARDED) return "the-rocs-talking-to-burntmeat-again";
    if (stage >= STAGE_HARVESTED) return REWARD_VARIANT;
    if (stage >= STAGE_LEAVE_KITCHEN || ateLump(player)) return "starting-off-talking-to-burntmeat-after-my-arm-eats-the-goutweedy-lump";
    if (stage >= STAGE_FETCH_LUMP && held(player, GOUTWEEDY_LUMP_ITEM_ID)) return "starting-off-talking-to-burntmeat-after-obtaining-the-goutweedy-lump";
    if (stage >= STAGE_FETCH_LUMP) return "starting-off-talking-to-burntmeat-after-talking-to-my-arm";
    if (stage >= STAGE_STARTED) return "starting-off-talking-to-burntmeat-after-agreeing-to-help-my-arm";
    return meetsRequirements(player)
      ? "starting-off-talking-to-burntmeat"
      : "starting-off-talking-to-burntmeat-without-meeting-the-requirements";
  }

  function selectMurcailyVariant(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_MY_ARM_TAI && stage < STAGE_TUBERS) {
      return "karamja-talking-to-murcaily-after-talking-to-my-arm";
    }
    if (stage >= STAGE_KARAMJA && stage < STAGE_MY_ARM_TAI) {
      return "karamja-talking-to-murcaily-before-talking-to-my-arm";
    }
    return null;
  }

  /**
   * My Arm's Talk-to is owned by this plugin (he is not indexed under the kitchen
   * spawn id and is spawned by the quest on the roof), so the choice carries the
   * `select` narrowing the wiki tail replays need.
   */
  function selectMyArmVariant(player) {
    const stage = quest.getStage(player);
    if (stage < STAGE_STARTED) return null;
    if (stage >= STAGE_REWARDED) {
      return { variant: SECRET_VARIANT, select: stage === STAGE_REWARDED ? secretSteps : undefined };
    }
    if (stage >= STAGE_HARVESTED) {
      return { variant: "the-rocs-talking-to-my-arm-again-before-talking-to-burntmeat" };
    }
    if (stage >= STAGE_SPADE) {
      return { variant: "the-rocs-talking-to-my-arm-after-defeating-the-giant-roc" };
    }
    if (stage >= STAGE_GIANT_ROC) {
      if (!giantRocDead(player)) {
        return { variant: "the-rocs-after-killing-the-baby-roc", select: fromLine(GIANT_ALIVE_LINE) };
      }
      advanceTo(player, STAGE_SPADE);
      return { variant: "the-rocs-talking-to-my-arm-after-defeating-the-giant-roc" };
    }
    if (stage >= STAGE_PLANTED) {
      if (!babyRocDead(player)) {
        return { variant: AFTER_PLANTING_VARIANT, select: fromLine(BABY_ALIVE_LINE) };
      }
      return { variant: "the-rocs-after-killing-the-baby-roc" };
    }
    if (stage >= STAGE_TOOLS) {
      // Planted, but the scene after it never ran (the player left during the planting): it plays now.
      if (fakePatch(player) >= PATCH_PLANTED) return { variant: AFTER_PLANTING_VARIANT };
      return {
        variant: fakePatch(player) < PATCH_RAKED
          ? "the-rocs-giving-my-arm-farming-items-talking-to-my-arm-before-weeding"
          : "the-rocs-giving-my-arm-farming-items-talking-to-my-arm-after-weeding",
      };
    }
    if (stage >= STAGE_TUBERS) {
      advanceTo(player, STAGE_TOOLS);
      return { variant: "the-rocs-talking-to-my-arm-at-the-patch" };
    }
    if (stage >= STAGE_MY_ARM_TAI) return { variant: "karamja-talking-to-my-arm-again" };
    if (stage >= STAGE_KARAMJA) {
      advanceTo(player, STAGE_MY_ARM_TAI);
      return { variant: "karamja-talking-to-my-arm-outside-tai-bwo-wannai" };
    }
    if (stage >= STAGE_PATCH_TREATED) return { variant: "fertiliser-talking-to-my-arm-after-treating-the-patch" };
    if (stage >= STAGE_PATCH) {
      maybeFinishPatch(player);
      if (quest.getStage(player) >= STAGE_PATCH_TREATED) {
        return { variant: "fertiliser-talking-to-my-arm-after-treating-the-patch" };
      }
      return { variant: "fertiliser-talking-to-my-arm-after-being-told-to-fetch-camel-dung" };
    }
    if (stage >= STAGE_MANUAL_READ) {
      return { variant: SOIL_TALK };
    }
    if (stage >= STAGE_MANUAL) {
      if (!manualRead(player) && !held(player, FARMING_MANUAL_ITEM_ID)) {
        return { variant: MANUAL_TALK };
      }
      return { variant: "fertiliser-talking-to-my-arm-again-before-reading-the-manual" };
    }
    if (stage >= STAGE_LEAVE_KITCHEN) return { variant: "fertiliser-talking-to-my-arm-on-the-roof" };
    if (ateLump(player)) return { variant: RESUME_LUMP };
    if (stage >= STAGE_FETCH_LUMP) {
      return { variant: held(player, GOUTWEEDY_LUMP_ITEM_ID) ? LUMP_TALK : "starting-off-talking-to-my-arm-again" };
    }
    return { variant: "starting-off-talking-to-my-arm" };
  }

  /** Talk-to on the quest's My Arm spawns (name hook; the kitchen one transforms to an indexed id). */
  function talkToMyArm(event) {
    const { player, npcId } = event;
    // Secrets of the North (varbit sotn 52-60) owns My Arm for its Weiss information scene.
    const sotnStage = Number(player.getAttribute("quest.secrets_of_the_north.stage")) || 0;
    if (sotnStage >= 52 && sotnStage <= 60) return false;
    const choice = selectMyArmVariant(player);
    if (!choice) return false;
    if (!startTranscript(api, player, npcId, PAGE, choice.variant, choice.select, event.npc)) return false;
    return undefined;
  }

  // ==========================================================================
  // Prose conditions (answered by transcript step id)
  // ==========================================================================

  function answerCondition(event) {
    const { player, stepId } = event;
    const answer = CONDITION_ANSWERS[stepId];
    return answer ? answer(player) : null;
  }

  let CONDITION_ANSWERS = null;

  /**
   * True while Murcaily's tuber handout is still in flight. The wiki transcript's
   * closing condition is flattened when the menu option is picked, before the
   * mid-branch handout runs, so it must be answered from the pending state.
   */
  function pendingTuberHandout(player) {
    return (
      quest.getStage(player) >= STAGE_MY_ARM_TAI &&
      quest.getStage(player) < STAGE_TUBERS &&
      hasFavour(player) &&
      !player.getInventory().isFull()
    );
  }

  function buildConditionAnswers() {
    CONDITION_ANSWERS = {
      // Swan Song branches (Swan Song has no plugin here).
      Q37xrs: (player) => isQuestComplete(player, "swan_song"),
      AL_PFX: (player) => !isQuestComplete(player, "swan_song"),
      // The "recently spoke to another player" variant needs a world-wide last
      // speaker; play the shorter line instead.
      FoNSwH: () => false,
      "-PeE7u": () => true,
      JB9zXr: (player) => held(player, GOUT_TUBER_ITEM_ID),
      oekBXW: (player) => !held(player, GOUT_TUBER_ITEM_ID),
      fB3WWn: (player) => hasClimbingBoots(player),
      "1GAdwU": (player) => !hasClimbingBoots(player),
      ANCKhM: (player) => held(player, UGTHANKI_DUNG_ITEM_ID),
      fk8s4V: (player) => !held(player, UGTHANKI_DUNG_ITEM_ID),
      KomZNs: (player) => held(player, UGTHANKI_DUNG_ITEM_ID, DUNG_REQUIRED),
      _VQMNV: (player) => !held(player, UGTHANKI_DUNG_ITEM_ID, DUNG_REQUIRED),
      laSW5e: (player) => wearingCamulet(player),
      RXVLvI: (player) => held(player, CAMULET_ITEM_ID),
      h7L84a: (player) => camuletBanked(player),
      // Enakhra's Lament has no plugin here.
      YRODF9: () => false,
      "9oDldz": () => true,
      EDPQwk: (player) => held(player, GOUT_TUBER_ITEM_ID),
      PKAkr_: () => false,
      LrjXbd: () => true,
      LCzCSs: (player) => hasFavour(player),
      U9iWZr: (player) => player.getInventory().isFull(),
      "2jcnpj": (player) => !player.getInventory().isFull(),
      JwEK4I: (player) => held(player, HARDY_GOUT_TUBERS_ITEM_ID) || pendingTuberHandout(player),
      BFSVSd: (player) => !held(player, HARDY_GOUT_TUBERS_ITEM_ID) && !pendingTuberHandout(player),
      qkzWXp: (player) => !hasFavour(player),
      Y3aAX6: (player) => !hasFavour(player),
      RdAYao: (player) => hasFavour(player),
      H27GWA: (player) => !tubersGiven(player),
      W6tJ1M: (player) => tubersGiven(player),
      NgJQxH: (player) => isQuestComplete(player, "gertrudes_cat"),
      ohqhVv: () => false,
    };
  }

  // ==========================================================================
  // Dialogue hooks and stage directions
  // ==========================================================================

  function handleStartHook(event) {
    const { player, npcId, hook } = event;
    if (npcId !== BURNTMEAT_NPC_ID || hook !== START_HOOK) return;
    if (!meetsRequirements(player)) return;
    if (quest.getStage(player) < STAGE_STARTED) {
      // A fresh start clears a previous run's state (e.g. after ::quest reset).
      resetRunState(player);
      advanceTo(player, STAGE_STARTED);
    }
  }

  // Normal world 464, eb4e408053f84799a9a0ba42c756d1dd t15076–15119.
  const SECRET_VARIANT = "the-rocs-talking-to-my-arm-after-talking-to-burntmeat";
  const Scenes = require("../QuestScenes").createQuestScenes(api);
  const SECRET_LINES = [
    ["Did Burntmeat", 567], ["No, he jolly", 615], ["Aww, dat", 612],
    ["You said you might", 593], ["Yup, an'", 568], ["Now you know", 569],
  ];

  function secretLine(event) {
    if (event.playing?.page !== PAGE || event.playing.variant !== SECRET_VARIANT) return;
    const match = SECRET_LINES.find(([prefix]) => event.text.startsWith(prefix));
    if (!match) return;
    event.expression = match[1];
    event.text = event.text.replace("didn't. He", "didn't.<br>He")
      .replace("It his", "It<br>his").replace("any other", "any<br>other")
      .replace("something better?", "something<br>better?").replace("tell you big", "tell you<br>big")
      .replace("new farming", "new<br>farming").replace("you plant", "you<br>plant");
  }

  // The secret and overhead are one timed action. Only this conversation can announce its completion.
  function secretSteps(steps) {
    const lesson = {};
    return steps.flatMap(step => {
      if (step.id === "SjSq1u") return [{ ...step, type: "action", lesson }];
      if (step.presentation === "overhead") {
        lesson.say = step.player;
        return [];
      }
      return [step.id === "Q3LdZt" ? { ...step, lesson } : step];
    });
  }

  function teachSecret(player, step, resume) {
    const manager = player.getDialogueManager();
    const waiting = manager.getCurrent();
    const tile = player.getLocation().clone();
    const sender = player.getPacketSender();
    sender.withChatboxOwner(step.lesson, () => api.core.StatementDialogue.send(player, step.text, false));
    const fade = Scenes.fade(player, true);
    let tick = 0;
    TaskManager.submit(new (class extends Task {
      execute() {
        tick++;
        if (!player.isRegistered() || manager.getCurrent() !== waiting || player.getHitpoints() <= 0 ||
            player.isTeleportingReturn() || !player.getLocation().equals(tile) || quest.getStage(player) !== STAGE_REWARDED) {
          sender.closeSubInterfaceMount(fade);
          if (manager.getCurrent() === waiting) {
            manager.reset();
            sender.closeChatboxFor(step.lesson);
          }
          return this.stop();
        }
        if (tick === 5) {
          sender.closeChatboxFor(step.lesson);
          Scenes.fade(player, false);
        }
        if (tick === 7) {
          player.performGraphic(new Graphic(712));
          player.forceChat(step.lesson.say);
          player.performAnimation(new Animation(4276));
          sender.sendSoundEffect(98, 2, 0, 1);
        }
        if (tick === 10) {
          this.stop();
          step.lesson.completed = quest.complete(player, { scroll: false, announce: false });
          syncNpcs(player);
          resume();
        }
      }
    })(1, player, false));
  }

  function handleAction(event) {
    const { player, npcId, stepId } = event;
    if (!player || !OWN_NPC_IDS.has(npcId)) return;
    switch (stepId) {
      case "Y2Vnf-":
        event.handled = true;
        if (!needsLump(player) || !held(player, GOUTWEEDY_LUMP_ITEM_ID)) {
          event.end = true;
          return;
        }
        player.getInventory().deleteNumber(GOUTWEEDY_LUMP_ITEM_ID, 1);
        player.setAttribute(ATE_LUMP, true);
        advanceTo(player, STAGE_LUMP_EATEN);
        event.npc?.performAnimation(new Animation(4985));
        player.getPacketSender().sendSoundEffect(2393, 1, 0, 1);
        return;
      case "HWOypN":
        event.box = { statement: true };
        return;
      case "jbA7d4":
        if (ateLump(player)) advanceTo(player, STAGE_LEAVE_KITCHEN);
        return;
      case "jAIKOr": // receive the farming manual
        event.handled = true;
        if (quest.getStage(player) !== STAGE_MANUAL || manualRead(player)) {
          event.end = true;
          return;
        }
        if (!held(player, FARMING_MANUAL_ITEM_ID) && !player.getInventory().getFreeSlots()) {
          player.sendMessage("Not enough space in your inventory.");
          event.end = true;
          return;
        }
        give(player, FARMING_MANUAL_ITEM_ID);
        return;
      case "acPab2": // Murcaily gives one hardy gout tuber (leave the message showing)
        give(player, HARDY_GOUT_TUBER_ITEM_ID);
        return;
      case "zFrk_S": // Murcaily gives lots more (leave the message showing)
        give(player, HARDY_GOUT_TUBERS_ITEM_ID);
        if (hasFavour(player)) api.emitCustomEvent("tai-bwo-wannai-cleanup:spend-favour", { player, percentage: FAVOUR_REQUIRED });
        advanceTo(player, STAGE_TUBERS);
        return;
      case "PU8zhD": // Baby Roc appears
        event.handled = true;
        advanceTo(player, STAGE_PLANTED);
        return;
      case "fPseN2": // Giant Roc appears and attacks
        event.handled = true;
        setFirstGiantRoc(player, true);
        advanceTo(player, STAGE_GIANT_ROC);
        return;
      case "Ame-i9": // the Drunken Dwarf cutscene ends
        setDwarfJoke(player, true);
        return;
      case "9QjWHh": // "receive a full inventory of burnt meat"
        event.handled = true;
        if (quest.getStage(player) !== STAGE_REPORTED) event.end = true;
        else event.wait = resume => handOverMeat(player, event.npc, resume);
        return;
      case "SjSq1u":
        if (event.step.lesson) event.wait = resume => teachSecret(player, event.step, resume);
        return;
      case "Q3LdZt":
        event.handled = true;
        if (event.step.lesson?.completed) quest.announceCompletion(player);
        return;
      default:
        return;
    }
  }

  /**
   * The Wiki leaves "Is there anything interesting to do around here?" without lines in his quest-time menu, so it
   * closed the talk. His usual menu has them, and they are what lets a player start the cleanup for the favour he wants.
   */
  function fillMurcailyWork(choice) {
    if (!MURCAILY_NPC_IDS.has(choice.npcId) || choice.option !== MURCAILY_WORK_OPTION || choice.playing?.page !== PAGE) return;
    const menu = loadTranscripts(api)?.Murcaily?.variants?.["standard-dialogue"]?.find((step) => step.type === "choice");
    const steps = menu?.options?.find((option) => option.text === "Is there anything interesting to do here?")?.steps;
    if (!steps) return;
    // The reward answer changes only the first question (237/01102 tick 15186). Keep the standard transcript intact.
    const work = structuredClone(steps);
    const options = work.find((step) => step.type === "choice")?.options;
    const followUp = options?.[0]?.steps?.find((step) => step.type === "choice")?.options;
    if (followUp?.length === 1 && followUp[0].text === "Who do I get trading sticks from?") {
      followUp.push(...options.slice(1));
    }
    choice.steps = [{ player: MURCAILY_WORK_OPTION }, ...work];
  }

  // Rev 243 eb4e408053f84799a9a0ba42c756d1dd, ticks 14888–14919.
  const SPADE_VARIANT = "the-rocs-giving-my-arm-a-spade";
  const TASTING_LINE = "Yup, dis is goutweed. It lovverley.";
  const HARVEST_EXPRESSIONS = [
    ["T'ank you so much", 568],
    ["I'm just glad", 567],
    ["My Arm just check", 567],
    [TASTING_LINE, 567],
    ["Don't eat it all!", 571],
    ["Aww, too late.", 610],
    ["...", 614],
    ["You gotta go back", 570],
    ["Thanks, I'll remember", 588],
  ];

  // Normal world 464, rev 243 eb4e408053f84799a9a0ba42c756d1dd, t14979–15014.
  const REWARD_VARIANT = "the-rocs-talking-to-burntmeat";
  const REWARD_EXPRESSIONS = [
    ["We've done it!", 568], ["So now we can", 588], ["Yes, he's got", 568],
    ["T'ank you so much!", 568], ["So... you mentioned", 554], ["Oh yup", 567],
    ["LOTS of burnt meat!", 567], ["...", 571], ["See, Burntmeat", 569],
  ];

  function rewardLine(event) {
    if (event.playing?.page !== PAGE || event.playing.variant !== REWARD_VARIANT) return;
    const { player, text } = event;
    const match = REWARD_EXPRESSIONS.find(([prefix]) => text.startsWith(prefix));
    if (!match) return;
    event.expression = match[1];
    event.text = text === "..." ? " ... " : text.replace("some goutweed", "some<br>goutweed")
      .replace("his little", "his<br>little").replace("if you not", "if<br>you not")
      .replace("it been nice", "it<br>been nice").replace("your meal.", "your<br>meal.");
    if (text.startsWith("Yes, he's got")) event.before = () => advanceTo(player, STAGE_REPORTED);
  }

  function handOverMeat(player, cook, resume) {
    const manager = player.getDialogueManager();
    const waiting = manager.getCurrent();
    const tile = player.getLocation().clone();
    player.performAnimation(new Animation(4540));
    cook?.performAnimation(new Animation(4997));
    api.core.StatementDialogue.send(player, "", false);
    TaskManager.submit(new CountdownTask(player, 3, () => {
      if (!player.isRegistered() || manager.getCurrent() !== waiting) return;
      if (player.getHitpoints() <= 0 || !player.getLocation().equals(tile) ||
          quest.getStage(player) !== STAGE_REPORTED) {
        manager.reset();
        player.getPacketSender().closeInterface(229);
        return;
      }
      advanceTo(player, STAGE_REWARDED);
      // t15009: eleven free slots, eighteen separate owner drops.
      const inventory = player.getInventory();
      const carried = Math.min(inventory.getFreeSlots(), BURNT_MEAT_REWARD);
      if (carried) inventory.adds(BURNT_MEAT_ITEM_ID, carried);
      for (let i = carried; i < BURNT_MEAT_REWARD; i++) {
        api.core.ItemOnGroundManager.registerLocation(player, new Item(BURNT_MEAT_ITEM_ID, 1),
          tile.clone(), player.getPrivateArea(), { despawnDelay: 40 });
      }
      resume();
    }));
  }

  function harvestLine(event) {
    if (event.playing?.page !== PAGE || event.playing.variant !== SPADE_VARIANT) return;
    const { player, text } = event;
    const match = HARVEST_EXPRESSIONS.find(([prefix]) => text.startsWith(prefix));
    if (!match) return;
    event.expression = match[1];
    event.text = text.replace("help! Burntmeat", "help!<br>Burntmeat")
      .replace("da good news", "da<br>good news").replace("da hard work", "da<br>hard work")
      .replace("you anyfing", "you<br>anyfing");
    if (text.startsWith("You gotta go back")) event.before = () => advanceTo(player, STAGE_REPORT);
    if (text !== TASTING_LINE) return;
    event.before = () => {
      const arm = trackedNpcs.get(player)?.get("my-arm-planting");
      if (!arm?.isRegistered() || quest.getStage(player) !== STAGE_HARVESTED) return;
      arm.performAnimation(new Animation(4985));
      player.getPacketSender().sendSoundEffect(2393, 1, 0, 1);
    };
  }

  /** The boat trip ends on the last player line; move the player to Brimhaven then. */
  function handleLine(event) {
    const { player, npcId, text } = event;
    if (!player || !MY_ARM_NPC_IDS.has(npcId) || text !== TRIP_END_LINE) return;
    if (quest.getStage(player) >= STAGE_KARAMJA) return;
    advanceTo(player, STAGE_KARAMJA);
    const pending = player;
    TaskManager.submit(new CountdownTask(player, 2, () => {
      if (pending.isRegistered?.() === false) return;
      TeleportHandler.teleport(pending, BRIMHAVEN_DOCK, TeleportType.NORMAL, false);
    }));
  }

  /** Fills the page's "[player name]"/"[location of player-owned house]" blanks (ForsakenTower/Myreque pattern). */
  function fillTranscriptBlanks(request) {
    if (!request?.player || typeof request.text !== "string") return;
    if (!OWN_NPC_IDS.has(request.npcId)) return;
    let text = request.text;
    if (/\[player name\]|<player name>/i.test(text)) {
      const name = String(request.player.getDisplayName());
      text = text.replace(/\[player name\]/gi, name).replace(/<player name>/gi, name);
    }
    if (text.includes("[location of player-owned house]")) {
      text = text.replace(/\[location of player-owned house\]/gi, playerHouseLocation(request.player));
    }
    request.text = text;
  }

  function playerHouseLocation(player) {
    const save = player.getAttribute?.(POH_HOUSE_ATTRIBUTE);
    const id = save && typeof save === "object" ? Number(save.location) : NaN;
    return POH_LOCATION_NAMES.get(id) ?? "Rimmington";
  }

  // ==========================================================================
  // Item interactions
  // ==========================================================================

  // World 464, eb4e408053f84799a9a0ba42c756d1dd t11132, 11267–73 and 11609–86.
  const ateLump = player => quest.getStage(player) === STAGE_LUMP_EATEN && player.getAttribute(ATE_LUMP) === true;
  function needsLump(player) {
    const stage = quest.getStage(player);
    return stage === STAGE_FETCH_LUMP || (stage === STAGE_LUMP_EATEN && !ateLump(player));
  }

  function searchPot(player) {
    const steps = loadTranscripts(api)[PAGE].variants["starting-off-obtaining-the-goutweedy-lump"];
    const origin = player.getLocation().clone();
    const inventory = player.getInventory();
    const canTake = () => needsLump(player) && held(player, BUCKET_ITEM_ID) &&
      !held(player, GOUTWEEDY_LUMP_ITEM_ID) && !api.core.Bank.owns(player, GOUTWEEDY_LUMP_ITEM_ID);
    if (!canTake()) return;
    if (inventory.getFreeSlots() === 0) return player.sendMessage("Not enough space in your inventory.");
    player.sendMessage(steps[0].text);
    player.performGraphic(new Graphic(849));
    player.performAnimation(new Animation(5015));
    player.getPacketSender().sendSoundEffect(2600, 1, 0, 1);
    TaskManager.submit(new CountdownTask(player.getIndex(), 6, () => {
      if (!player.isRegistered() || player.getHitpoints() <= 0 || player.isTeleportingReturn() ||
          !player.getLocation().equals(origin) || !canTake() || inventory.getFreeSlots() === 0) return;
      player.sendMessage(steps[1].text.replace("... And", "... and"));
      inventory.adds(GOUTWEEDY_LUMP_ITEM_ID, 1);
    }));
  }

  const LUMP_LINES = [
    ["You got da", 588], ["Yes, I have", 567], ["Huh. It", 567], ["So are you", 588],
    ["... but it", 567], ["You ate it", 614], ["Yep, it", 567], ["So what are", 562],
    ["Well, now", 568], ["Alright. Where", 562], ["My Arm done", 612], ["What did", 554],
    ["I bin planting", 611], ["And none", 605], ["Nope,", 611], ["So did you", 606],
    ["Yah, My Arm", 589], ["You're not", 592], ["My ol'", 576], ["Oh, nothing", 593], ["Sure t'ing", 567],
  ];

  const REQUEST_LINES = [
    ["Before I start", 589], ["Dat's easy!", 568], ["Okay, so", 554], ["It were", 569],
    ["And no one", 605], ["Well, I seen", 612], ["Okay, okay", 606], ["If you happy", 615],
    ["Alright, My Arm", 605], ["Okieday.", 570], ["My Arm is thinking", 588],
    ["So what do we", 592], ["You go to Death", 568], ["Why do I need", 555],
    ["Never mind tubers", 568], ["Hmph.", 614],
  ];

  function lumpLine(event) {
    if (event.playing?.page !== PAGE) return;
    if (event.playing.variant === "starting-off-talking-to-my-arm") {
      const match = REQUEST_LINES.find(([prefix]) => event.text.startsWith(prefix));
      if (!match) return;
      event.expression = match[1];
      if (event.text.startsWith("Well, I seen")) event.before = () => advanceTo(event.player, STAGE_NAME);
      if (event.text.startsWith("You go to Death")) event.before = () => advanceTo(event.player, STAGE_FETCH_LUMP);
      const words = event.text.replace("thing, could", "thing,<br>could").replace("der first", "der<br>first")
        .replace("big holding", "big<br>holding").replace("done named", "done<br>named")
        .replace("here, dey", "here,<br>dey").replace("wot aren't", "wot<br>aren't")
        .replace("dis farming", "dis<br>farming").replace("before. Da", "before.<br>Da")
        .replace("cooked a man", "cooked<br>a man").replace("like goutweed,", "like<br>goutweed,")
        .replace("pot for", "pot<br>for").replace("a proper", "a<br>proper").replace("lump from", "lump<br>from");
      if (words !== event.text) event.text = words;
      return;
    }
    if (event.playing.variant !== LUMP_TALK) return;
    const match = LUMP_LINES.find(([prefix]) => event.text.startsWith(prefix));
    if (!match) return;
    event.expression = match[1];
    event.text = event.text.replace("things exist", "things<br>exist").replace("kindsa things", "kindsa<br>things")
      .replace("even when", "even<br>when").replace(". Sticks", ".<br>Sticks").replace(". My Arm dug", ".<br>My Arm dug")
      .replace("knows about", "knows<br>about").replace("he not help", "he<br>not help")
      .replace("enough. What", "enough.<br>What").replace("been doing", "been<br>doing");
  }

  /** Bucket on the Death Plateau cooking pot. */
  function handleItemOnObject(event) {
    const { player, itemId, objectId, location } = event;
    if (!player) return;
    if (itemId === BUCKET_ITEM_ID && objectId === COOKING_POT_OBJECT_ID) {
      event.handled = true;
      const stage = quest.getStage(player);
      if (needsLump(player) && !held(player, GOUTWEEDY_LUMP_ITEM_ID)) {
        searchPot(player);
      } else if (stage >= STAGE_STARTED) {
        startTranscript(api, player, MY_ARM_SPAWN_ID, PAGE, "starting-off-attempting-to-scoop-from-the-pot-again");
      }
      return;
    }
    if (objectId !== SOIL_PATCH_OBJECT_ID) return;
    const stage = quest.getStage(player);
    if (stage !== STAGE_PATCH) return;
    event.handled = true;
    if (itemId === UGTHANKI_DUNG_ITEM_ID) {
      addDung(player);
      return;
    }
    if (itemId === SUPERCOMPOST_ITEM_ID) {
      addSupercompost(player);
      return;
    }
    if (itemId === COMPOST_ITEM_ID || itemId === ULTRACOMPOST_ITEM_ID) {
      play(player, "fertiliser-preparing-the-patch-using-normal-compost-or-ultracompost-on-the-patch");
      return;
    }
    play(player, "fertiliser-preparing-the-patch-using-an-irrelevant-item-on-the-patch");
  }

  function addDung(player) {
    if (!held(player, SPADE_ITEM_ID)) {
      play(player, "fertiliser-preparing-the-patch-using-ugthanki-dung-on-the-patch-without-a-spade");
      return;
    }
    maybeFinishPatch(player);
    if (dungCount(player) >= DUNG_REQUIRED) {
      play(player, "fertiliser-preparing-the-patch-adding-more-ugthanki-dung-than-needed");
      return;
    }
    player.getInventory().deleteNumber(UGTHANKI_DUNG_ITEM_ID, 1);
    setDungCount(player, dungCount(player) + 1);
    if (dungCount(player) >= DUNG_REQUIRED) {
      play(player, "fertiliser-preparing-the-patch-adding-the-last-ugthanki-dung-to-the-patch");
    }
    maybeFinishPatch(player);
  }

  function addSupercompost(player) {
    if (!held(player, SPADE_ITEM_ID)) {
      play(player, "fertiliser-preparing-the-patch-using-supercompost-on-the-patch-without-a-spade");
      return;
    }
    maybeFinishPatch(player);
    if (compostCount(player) >= SUPERCOMPOST_REQUIRED) {
      play(player, "fertiliser-preparing-the-patch-adding-more-supercompost-than-needed");
      return;
    }
    player.getInventory().deleteNumber(SUPERCOMPOST_ITEM_ID, 1);
    setCompostCount(player, compostCount(player) + 1);
    if (compostCount(player) >= SUPERCOMPOST_REQUIRED) {
      play(player, "fertiliser-preparing-the-patch-adding-the-last-supercompost-to-the-patch");
    }
    maybeFinishPatch(player);
  }

  /** Repairs the broken rake. */
  function handleItemOnItem(event) {
    const { player, usedItemId, usedWithItemId } = event;
    const pair = new Set([usedItemId, usedWithItemId]);
    if (!pair.has(RAKE_HEAD_ITEM_ID) || !pair.has(RAKE_HANDLE_ITEM_ID)) return;
    event.handled = true;
    player.getInventory().deleteNumber(RAKE_HEAD_ITEM_ID, 1);
    player.getInventory().deleteNumber(RAKE_HANDLE_ITEM_ID, 1);
    // Both parts freed slots. A spare rake must not suppress the repaired one.
    player.getInventory().adds(RAKE_ITEM_ID, 1);
    const sender = player.getPacketSender();
    sender.sendTypedMessage(ChatType.SPAM, RAKE_REATTACH_MESSAGE);
    sender.sendSoundEffect(ATTACH_HANDLE_SOUND, 1, 0, 1);
  }

  /** Items used on My Arm: the planting sequence, the spade hand-in and the jokes. */
  function handleItemOnNpc(event) {
    const { player, npcId, itemId } = event;
    if (!player || !MY_ARM_NPC_IDS.has(npcId)) return;
    const stage = quest.getStage(player);
    if (stage >= STAGE_COMPLETE) return;
    if (itemId === GOUTWEEDY_LUMP_ITEM_ID && needsLump(player)) {
      event.handled = true;
      startTranscript(api, player, npcId, PAGE, LUMP_TALK, undefined, event.target);
      return;
    }
    // Harvest leaves the patch raked again, but planting is over.
    if (stage < STAGE_TOOLS || stage >= STAGE_HARVESTED) return;
    event.handled = true;
    if (itemId === RAKE_ITEM_ID) {
      giveRake(player, event.target, event.slot);
      return;
    }
    if (itemId === SUPERCOMPOST_ITEM_ID || itemId === ULTRACOMPOST_ITEM_ID) {
      giveCompost(player, itemId, event.slot, event.target);
      return;
    }
    if (itemId === HARDY_GOUT_TUBERS_ITEM_ID || itemId === HARDY_GOUT_TUBER_ITEM_ID) {
      giveTubers(player, itemId, event.target);
      return;
    }
    if (itemId === SEED_DIBBER_ITEM_ID) {
      giveDibber(player, event.target);
      return;
    }
    if (itemId === PLANT_CURE_ITEM_ID) {
      givePlantCure(player);
      return;
    }
    if (itemId === SPADE_ITEM_ID) {
      giveSpade(player, event.target, event.slot);
      return;
    }
    if (isNoted(itemId)) {
      play(player, "the-rocs-giving-my-arm-farming-items-giving-banknotes");
      return;
    }
    if (stage >= STAGE_GIANT_ROC) {
      play(player, "the-rocs-giving-my-arm-an-item-other-than-a-spade");
      return;
    }
    play(player, "the-rocs-giving-my-arm-farming-items-giving-an-irrelevant-item");
  }

  // Rev 243 eb4e408053f84799a9a0ba42c756d1dd, ticks 14176–14269.
  // Inventory and patch changes are immediate. The broken head lands after its flight.
  function showWork(player, arm, job) {
    if (arm !== trackedNpcs.get(player)?.get("my-arm-planting") || !arm?.isRegistered()) {
      if (job?.breaks) dropRakeHead(player);
      return;
    }
    const origin = player.getLocation().clone();
    const area = player.getPrivateArea();
    const stage = quest.getStage(player);
    const handOver = new Animation(5006);
    let armMove = new Animation(4999);
    if (job?.breaks) arm.setPositionToFace(origin);
    player.performAnimation(handOver);
    arm.performAnimation(armMove);
    if (!job) return; // The tubers are handed over once and stay with My Arm.
    const { form, equip, unequip, work, sound, offsets, returnTick } = job;
    let tick = 0;
    let wearing = false;
    let headPending = job.breaks;
    function landHead() {
      if (!headPending) return;
      headPending = false;
      dropRakeHead(player);
    }
    function restore() {
      if (wearing && arm.getNpcTransformationId() === form) arm.setNpcTransformationId(-1);
      wearing = false;
    }

    // Route resets call stop() directly. Restore the owned spawn even if the
    // next tick never runs, without clearing another action's transformation.
    TaskManager.submit(new (class extends Task {
      stop() {
        restore();
        landHead();
        super.stop();
      }

      execute() {
        if (!player.isRegistered() || player.getHitpoints() <= 0 || player.isTeleportingReturn() ||
            player.getPrivateArea() !== area || !player.getLocation().equals(origin) ||
            quest.getStage(player) !== stage || !player.isLastAppliedAnimation(handOver) ||
            !arm.isRegistered() || trackedNpcs.get(player)?.get("my-arm-planting") !== arm ||
            !arm.isLastAppliedAnimation(armMove) ||
            arm.getNpcTransformationId() !== (wearing ? form : -1)) return this.stop();
        tick++;
        if (tick === equip) {
          if (job.breaks) arm.setPositionToFace(new Location(2830, 3695, 0));
          arm.setNpcTransformationId(form);
          wearing = true;
        }
        if (tick === unequip) restore();
        if (offsets.includes(tick)) {
          if (job.breaks) arm.performGraphic(Graphic.atHeight(846, 0));
          armMove = new Animation(work);
          arm.performAnimation(armMove);
          if (sound) player.getPacketSender().sendSoundEffect(sound, 1, 0, 1);
        }
        if (job.breaks && tick === 5) {
          const sender = player.getPacketSender();
          sender.sendProjectile(arm.getLocation(), RAKE_HEAD_TILE, 0, 60, 840, 60 / 4, 0, null, 0, 3, 0);
          sender.sendSoundEffect(2311, 1, 0, 1);
        }
        if (job.breaks && tick === 7) landHead();
        if (job.breaks && tick === 9) arm.setPositionToFace(origin);
        if (tick === returnTick) {
          if (job.breaks) arm.performGraphic(Graphic.atHeight(847, 0));
          player.performAnimation(new Animation(5006));
          arm.performAnimation(new Animation(4999));
          this.stop();
        }
      }
    })(1, player.getIndex()));
  }

  function dropRakeHead(player) {
    const ground = api.getItemOnGroundManager();
    if (ground.getGroundItem(player.getUsername(), RAKE_HEAD_ITEM_ID, RAKE_HEAD_TILE, null)) return;
    ground.registerLocation(player, new Item(RAKE_HEAD_ITEM_ID, 1), RAKE_HEAD_TILE,
      null, { goesGlobal: false, despawnDelay: 200 });
  }

  function giveRake(player, arm, slot) {
    if (fakePatch(player) >= PATCH_RAKED) {
      play(player, "the-rocs-giving-my-arm-farming-items-giving-rake-or-spade-after-weeding");
      return;
    }
    if (!rakeJoke(player)) {
      const inventory = player.getInventory();
      if (inventory.getItems()[slot]?.getId() !== RAKE_ITEM_ID) return;
      setRakeJoke(player, true);
      // Reserve the handle in the offered slot even if the player interrupts the scene.
      inventory.setItem(slot, new Item(RAKE_HANDLE_ITEM_ID, 1)).refreshItems();
      showWork(player, arm, { form: 752, equip: 3, unequip: 4, work: 4998, offsets: [4], returnTick: 10, breaks: true });
      return;
    }
    // My Arm hands the rake and dibber back within their respective actions.
    // These hand-ins resolve instantly here, so leave each tool in its slot.
    setFakePatch(player, PATCH_RAKED);
    showWork(player, arm, { form: 752, equip: 3, unequip: 14, work: 5001, sound: 2442, offsets: [4, 6, 8], returnTick: 15 });
  }

  function giveCompost(player, itemId, slot, arm) {
    if (fakePatch(player) >= PATCH_COMPOST) {
      play(player, "the-rocs-giving-my-arm-farming-items-giving-compost-after-the-patch-is-already-treated");
      return;
    }
    if (fakePatch(player) < PATCH_RAKED) {
      play(player, "the-rocs-giving-my-arm-farming-items-giving-an-irrelevant-item");
      return;
    }
    const inventory = player.getInventory();
    if (inventory.getItems()[slot]?.getId() !== itemId) return;
    inventory.setItem(slot, new Item(BUCKET_ITEM_ID, 1)).refreshItems();
    setFakePatch(player, PATCH_COMPOST);
    showWork(player, arm, { form: 751, equip: 2, unequip: 10, work: 4994, sound: 2427, offsets: [3], returnTick: 10 });
  }

  function giveTubers(player, itemId, arm) {
    if (!tubersGiven(player)) {
      if (fakePatch(player) < PATCH_RAKED) {
        play(player, "the-rocs-giving-my-arm-farming-items-giving-an-irrelevant-item");
        return;
      }
      player.getInventory().deleteNumber(itemId, 1);
      setTubersGiven(player, true);
      if (itemId === HARDY_GOUT_TUBERS_ITEM_ID) showWork(player, arm);
      setFakePatch(player, Math.max(fakePatch(player), PATCH_TUBERS));
    }
    play(player, "the-rocs-giving-my-arm-farming-items-giving-hardy-gout-tubers");
  }

  function giveDibber(player, arm) {
    if (!tubersGiven(player)) {
      play(player, "the-rocs-giving-my-arm-farming-items-giving-seed-dibber-before-tubers");
      return;
    }
    if (fakePatch(player) >= PATCH_PLANTED) {
      play(player, "the-rocs-giving-my-arm-farming-items-giving-rake-or-spade-after-weeding");
      return;
    }
    setFakePatch(player, PATCH_PLANTED);
    const job = { form: 8418, equip: 3, unequip: 13, work: 4993, sound: 2432, offsets: [5], returnTick: 13 };
    showWork(player, arm, job);
    // Rev 243 eb4e408053f84799a9a0ba42c756d1dd ticks 14245-14275: the Drunken Dwarf comes on as My Arm hands the dibber back.
    const stage = quest.getStage(player);
    Scenes.later(player, job.returnTick, () => {
      if (player.getHitpoints() <= 0 || quest.getStage(player) !== stage || fakePatch(player) !== PATCH_PLANTED) return;
      // Gone from the roof meanwhile: the scene waits for the next talk with My Arm (selectMyArmVariant, stage 240 planted).
      const at = player.getLocation();
      const onRoof = at.getX() >= ROOF_ZONE.minX && at.getX() <= ROOF_ZONE.maxX && at.getY() >= ROOF_ZONE.minY
        && at.getY() <= ROOF_ZONE.maxY && ROOF_ZONE.levels.includes(at.getZ());
      if (!onRoof) return;
      if (player.getDialogueManager().getCurrent()) return; // talking to My Arm meanwhile already started it
      play(player, AFTER_PLANTING_VARIANT);
    });
  }

  function givePlantCure(player) {
    if (fakePatch(player) < PATCH_RAKED) {
      play(player, "the-rocs-giving-my-arm-farming-items-plant-cure-before-weeding");
      return;
    }
    player.getInventory().deleteNumber(PLANT_CURE_ITEM_ID, 1);
    setPlantCureGiven(player, true);
  }

  /** The XP of the next `picks` picks, or of all that are left (ours: a harvest cut short pays the rest at once). */
  function payPicks(player, picks = PICKS) {
    const owed = Number(player.getAttribute(PICKS_OWED_ATTRIBUTE)) || 0;
    const paid = Math.min(owed, picks);
    if (!paid) return;
    player.setAttribute(PICKS_OWED_ATTRIBUTE, owed - paid);
    player.getSkillManager().addExperiences(Skill.FARMING, PICK_XP * paid);
  }

  const toolsHeld = (player) => Number(player.getAttribute(TOOLS_ATTRIBUTE)) || 0;

  /** The spade My Arm has, if any, back in `slot` when that is free, else anywhere in the pack or at the player's feet. */
  function returnSpade(player, slot = -1) {
    if (!(toolsHeld(player) & TOOL_SPADE)) return;
    player.setAttribute(TOOLS_ATTRIBUTE, toolsHeld(player) & ~TOOL_SPADE);
    const inventory = player.getInventory(), spade = new Item(SPADE_ITEM_ID, 1);
    if (slot >= 0 && !inventory.isSlotOccupied(slot)) inventory.setItem(slot, spade).refreshItems();
    else if (inventory.getFreeSlots() > 0) inventory.adds(SPADE_ITEM_ID, 1);
    else api.core.ItemOnGroundManager.registerLocation(player, spade, player.getLocation().clone(), player.getPrivateArea());
  }

  // Normal world 464, rev 243 eb4e408053f84799a9a0ba42c756d1dd, 14832–14888.
  function giveSpade(player, arm, slot) {
    if (quest.getStage(player) !== STAGE_SPADE) {
      play(player, "the-rocs-giving-my-arm-farming-items-giving-rake-or-spade-after-weeding");
      return;
    }
    const ownsArm = () => arm?.isRegistered() && trackedNpcs.get(player)?.get("my-arm-planting") === arm;
    const hasSpade = () => player.getInventory().getItems()[slot]?.getId() === SPADE_ITEM_ID;
    if (!ownsArm() || !hasSpade()) return;
    const steps = loadTranscripts(api)?.[PAGE]?.variants?.[SPADE_VARIANT];
    const notice = steps?.find(step => step.id === "TyG1h-");
    const shout = steps?.find(step => step.presentation === "overhead");
    const level = steps?.find(step => step.id === "7aX_De");
    if (!notice || !shout || !level) return;

    const origin = player.getLocation().clone();
    const area = player.getPrivateArea();
    const hand = new Animation(5006);
    let move = new Animation(4999);
    player.performAnimation(hand);
    arm.setPositionToFace(origin);
    arm.performAnimation(move);
    let tick = 0;
    let committed = false;
    // My Arm has the spade from the notice to his thanks (14835-14888). A route reset can stop the task on any tick, and
    // the saved flag gives it back then, or at the next login.
    TaskManager.submit(new (class extends Task {
      stop() {
        if (committed && quest.getStage(player) === STAGE_HARVESTED && fakePatch(player) === PATCH_RIPE) {
          setFakePatch(player, PATCH_RAKED);
        }
        payPicks(player);
        returnSpade(player, slot);
        super.stop();
      }

      execute() {
        if (!player.isRegistered() || player.getHitpoints() <= 0 || player.isTeleportingReturn() ||
            player.getPrivateArea() !== area || !player.getLocation().equals(origin) ||
            !ownsArm() || !player.isLastAppliedAnimation(hand) || !arm.isLastAppliedAnimation(move) ||
            quest.getStage(player) !== (committed ? STAGE_HARVESTED : STAGE_SPADE) ||
            (tick < 3 && !hasSpade()) || player.getDialogueManager().getCurrent()) return this.stop();
        tick++;
        if (tick === 3) {
          player.sendMessage(notice.text);
          player.getInventory().deleteAtSlot(slot);
          player.setAttribute(TOOLS_ATTRIBUTE, toolsHeld(player) | TOOL_SPADE);
          arm.setPositionToFace(new Location(2830, 3695, 0));
        }
        if (tick === 4) {
          committed = true;
          advanceTo(player, STAGE_HARVESTED);
          if (fakePatch(player) !== PATCH_RIPE) setFakePatch(player, PATCH_RIPE);
          player.setAttribute(PICKS_OWED_ATTRIBUTE, PICKS);
        }
        if (tick === 40) {
          player.sendMessage(level.text);
          arm.forceChat(shout.text);
          arm.performGraphic(Graphic.atHeight(199, 124));
          player.getPacketSender().sendJingle(11, 6510);
        }
        if (tick <= 44 && tick % 4 === 0) {
          move = new Animation(4992);
          arm.performAnimation(move);
          player.getPacketSender().sendSoundEffect(3204, 1, 0, 1);
        }
        if (tick >= 8 && tick <= 48 && tick % 4 === 0) payPicks(player, 1);
        if (tick === 48) setFakePatch(player, PATCH_RAKED);
        if (tick === 52) arm.setPositionToFace(origin);
        if (tick === 53) {
          player.performAnimation(hand);
          move = new Animation(4999);
          arm.performAnimation(move);
        }
        if (tick === 56) {
          this.stop();
          startTranscript(api, player, MY_ARM_SPAWN_ID, PAGE, SPADE_VARIANT,
            raw => raw.slice(raw.indexOf(level) + 1));
        }
      }
    })(1, player.getIndex()));
  }

  // Normal worlds 464 (11773–11867) and 621 (5279–5357), revision 243.
  const MANUAL_TALK = "fertiliser-talking-to-my-arm-on-the-roof";
  const SOIL_TALK = "fertiliser-talking-to-my-arm-again-after-reading-the-manual";
  const MANUAL_LINES = [
    ["Dis is my quiet", 568], ["It's a bit windy", 554], ["Dat is good", 569],
    ["I wash more", 614], ["Okieday, maybe", 592], ["So you think", 562],
    ["I t'ink so", 568], ["Where in the world", 554], ["Dat farmer I ate", 568],
    ["Farmer Gricoller", 554], ["My Arm not know", 555], ["Alright, I'll", 562],
  ];
  const SOIL_LINES = [
    ["You know how to read", 562], ["Of course;", 588], ["Dat's good.", 567],
    ["There's a useful section", 557], ["Urgh.", 575], ["Fortunately,", 575],
    ["My Arm not like", 568], ["Thanks a lot!", 610],
  ];

  function manualLine(event) {
    if (event.playing?.page !== PAGE) return;
    const { variant } = event.playing;
    if (variant !== MANUAL_TALK && variant !== SOIL_TALK) return;
    const lines = variant === MANUAL_TALK ? MANUAL_LINES : SOIL_LINES;
    const match = lines.find(([prefix]) => event.text.startsWith(prefix));
    if (!match) return;
    event.expression = match[1];
    event.text = event.text.replace("here. It where", "here.<br>It where")
      .replace("It like you", "It like<br>you").replace("Or maybe", "Or<br>maybe")
      .replace("for you to read.", "for you to<br>read.").replace("him. My Arm", "him.<br>My Arm")
      .replace("yuh? Perhaps", "yuh?<br>Perhaps").replace("up on mountain.", "up mountain.")
      .replace("for growing", "for<br>growing").replace("to mix", "to<br>mix")
      .replace("of supercompost", "of<br>supercompost").replace("smellin' like", "smellin'<br>like");
    // The offer sets 90 one Continue before the book arrives. The soil unlocks on the recipe itself.
    if (event.text.startsWith("Dat farmer I ate")) event.before = () => advanceTo(event.player, STAGE_MANUAL);
    if (event.text.startsWith("There's a useful section")) event.before = () => advanceTo(event.player, STAGE_PATCH);
  }

  /**
   * Read opens the manual at any time (a house's bookcase holds one too). In the quest it unlocks the fertiliser step as the
   * book opens (rsprox 243/974863 tick 11828).
   */
  function readManual(event) {
    const { player } = event;
    event.handled = true;
    openIndexedBook(player, {
      title: FARMING_MANUAL.title, spreads: FARMING_MANUAL.spreads, spreadOf: (entry) => FARMING_MANUAL.index[entry], reading: true,
    });
    if (quest.getStage(player) < STAGE_MANUAL) return;
    setManualRead(player, true);
    advanceTo(player, STAGE_MANUAL_READ);
  }

  // ==========================================================================
  // Combat, spawns and login
  // ==========================================================================

  function handleNpcDeath(event) {
    const killer = event.killer?.isPlayer?.() ? event.killer : null;
    if (!killer) return;
    if (event.npcId === BABY_ROC_NPC_ID && quest.getStage(killer) === STAGE_PLANTED) {
      setBabyRocDead(killer, true);
      removeTracked(killer, "baby-roc");
      syncNpcs(killer);
      return;
    }
    if (event.npcId === GIANT_ROC_NPC_ID && quest.getStage(killer) === STAGE_GIANT_ROC) {
      setGiantRocDead(killer, true);
      // The crop is ready as the Giant Roc dies (rsprox 243/974863 tick 14680).
      setFakePatch(killer, PATCH_RIPE);
      removeTracked(killer, "giant-roc");
      syncNpcs(killer);
    }
  }

  const trackedNpcs = new Map();

  function ensureTracked(player, key, definition) {
    const tracked = trackedNpcs.get(player) ?? new Map();
    trackedNpcs.set(player, tracked);
    const existing = tracked.get(key);
    // Dead owner-only spawns stay dead; drop the stale reference so the stage can respawn one.
    if (existing && existing.isRegistered?.() !== false) return existing;
    tracked.delete(key);
    const npc = api.spawnNpc({ ...definition, owner: player, ownerOnly: true });
    if (npc) tracked.set(key, npc);
    return npc;
  }

  function removeTracked(player, key) {
    const tracked = trackedNpcs.get(player);
    const npc = tracked?.get(key);
    if (!npc) return;
    api.removeNpc(npc);
    tracked.delete(key);
  }

  function clearNpcs(player) {
    const tracked = trackedNpcs.get(player);
    if (!tracked) return;
    for (const npc of tracked.values()) api.removeNpc(npc);
    trackedNpcs.delete(player);
  }

  /** Keeps the owner-only quest NPCs (My Arm, Murcaily, the Rocs) in step with the stage. */
  function syncNpcs(player) {
    if (!player) return;
    const stage = quest.getStage(player);
    const onRoof = (stage >= STAGE_LEAVE_KITCHEN && stage < STAGE_KARAMJA) || stage >= STAGE_TUBERS;
    const atVillage = stage >= STAGE_KARAMJA && stage < STAGE_TUBERS;
    const planting = (stage >= STAGE_TUBERS && stage <= STAGE_TOOLS) ||
      (stage === STAGE_GIANT_ROC && giantRocDead(player)) ||
      (stage >= STAGE_SPADE && stage <= STAGE_HARVESTED);
    if (planting) ensureTracked(player, "my-arm-planting", { id: MY_ARM_SPAWN_ID, ...PLANTING_TILE, wanderRadius: 0 });
    else removeTracked(player, "my-arm-planting");
    if (onRoof && !planting) ensureTracked(player, "my-arm-roof", { id: MY_ARM_SPAWN_ID, ...MY_ARM_ROOF_TILE, wanderRadius: 0 });
    else removeTracked(player, "my-arm-roof");
    if (atVillage) ensureTracked(player, "my-arm-tai", { id: MY_ARM_SPAWN_ID, ...MY_ARM_TAI_TILE, wanderRadius: 0 });
    else removeTracked(player, "my-arm-tai");
    if (atVillage) ensureTracked(player, "murcaily", { id: MURCAILY_SPAWN_ID, ...MURCAILY_TILE, wanderRadius: 0 });
    else removeTracked(player, "murcaily");
    if (stage === STAGE_PLANTED && !babyRocDead(player)) {
      ensureTracked(player, "baby-roc", { id: BABY_ROC_NPC_ID, ...BABY_ROC_TILE, wanderRadius: 0 });
    } else removeTracked(player, "baby-roc");
    if (stage === STAGE_GIANT_ROC && !giantRocDead(player)) {
      ensureTracked(player, "giant-roc", { id: GIANT_ROC_NPC_ID, ...GIANT_ROC_TILE, wanderRadius: 0 });
    } else removeTracked(player, "giant-roc");
  }

  function handleZoneEnter({ player }) {
    syncNpcs(player);
  }

  function handleLogin({ player }) {
    handOverFavour(player);
    // A disconnect after the first pick must not leave the harvested patch ripe.
    if (quest.getStage(player) === STAGE_HARVESTED && fakePatch(player) === PATCH_RIPE) setFakePatch(player, PATCH_RAKED);
    payPicks(player);
    returnSpade(player);
    syncNpcs(player);
    syncVarbits(player);
    refreshQuestList(player);
    // A rake head lost to a logout before pickup is re-placed on the roof.
    if (
      quest.getStage(player) === STAGE_TOOLS &&
      rakeJoke(player) &&
      fakePatch(player) < PATCH_RAKED &&
      !held(player, RAKE_ITEM_ID) &&
      !held(player, RAKE_HEAD_ITEM_ID)
    ) {
      dropRakeHead(player);
    }
  }

  function handleLogout({ player }) {
    clearNpcs(player);
  }

  // ==========================================================================
  // State helpers
  // ==========================================================================

  let quest;

  const held = (player, itemId, amount = 1) => player.getInventory().getAmount(itemId) >= amount;
  const give = (player, itemId, amount = 1) => {
    if (!held(player, itemId)) player.getInventory().adds(itemId, amount);
  };

  function advanceTo(player, stage) {
    if (quest.getStage(player) < stage) quest.setStage(player, stage);
    syncNpcs(player);
  }

  function play(player, variant) {
    startTranscript(api, player, MY_ARM_SPAWN_ID, PAGE, variant);
  }

  /** Narrows a variant to the tail that starts at a known line. */
  function fromLine(text) {
    return (steps) => {
      const index = Array.isArray(steps)
        ? steps.findIndex((step) => step.text === text || step.npc === text || step.player === text)
        : -1;
      return index === -1 ? steps : steps.slice(index);
    };
  }

  function isNoted(itemId) {
    return (CacheDefinitions.getItem(itemId)?.noteTemplate ?? -1) >= 0;
  }

  function wearingCamulet(player) {
    return player.getEquipment().get(Equipment.AMULET_SLOT)?.getId?.() === CAMULET_ITEM_ID;
  }

  function hasClimbingBoots(player) {
    return held(player, CLIMBING_BOOTS_ITEM_ID) || player.getEquipment().contains(CLIMBING_BOOTS_ITEM_ID);
  }

  /** In any bank tab, neither carried nor worn. */
  function camuletBanked(player) {
    return !held(player, CAMULET_ITEM_ID) && !wearingCamulet(player) && api.core.Bank.owns(player, CAMULET_ITEM_ID);
  }

  function isQuestComplete(player, key) {
    if (!key) return false;
    const request = { player, key, complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  /** Wiki requirements: Eadgar's Ruse, The Feud, Jungle Potion, 29 Farming and 10 Woodcutting. */
  function meetsRequirements(player) {
    const skills = player.getSkillManager();
    if (skills.getCurrentLevel(Skill.FARMING) < FARMING_REQUIREMENT) return false;
    if (skills.getMaxLevel(Skill.WOODCUTTING) < WOODCUTTING_REQUIREMENT) return false;
    return (
      isQuestComplete(player, "eadgars_ruse") &&
      isQuestComplete(player, "the_feud") &&
      isQuestComplete(player, "jungle_potion")
    );
  }

  // Persisted sub-state, mirrored to the sibling varbits.

  function dungCount(player) {
    return Number(player.getAttribute(DUNG_ATTRIBUTE)) || 0;
  }
  function setDungCount(player, value) {
    player.setAttribute(DUNG_ATTRIBUTE, value);
    player.getPacketSender().sendVarbit(VARBIT_DUNG, value);
  }

  function compostCount(player) {
    return Number(player.getAttribute(COMPOST_ATTRIBUTE)) || 0;
  }
  function setCompostCount(player, value) {
    player.setAttribute(COMPOST_ATTRIBUTE, value);
    player.getPacketSender().sendVarbit(VARBIT_SUPERCOMPOST, value);
  }

  function manualRead(player) {
    return player.getAttribute(MANUAL_READ_ATTRIBUTE) === true;
  }
  function setManualRead(player, value) {
    player.setAttribute(MANUAL_READ_ATTRIBUTE, value);
  }

  function tubersGiven(player) {
    return player.getAttribute(TUBERS_ATTRIBUTE) === true;
  }
  function setTubersGiven(player, value) {
    player.setAttribute(TUBERS_ATTRIBUTE, value);
    player.getPacketSender().sendVarbit(VARBIT_TUBERS, value ? 1 : 0);
  }

  function rakeJoke(player) {
    return player.getAttribute(RAKE_JOKE_ATTRIBUTE) === true;
  }
  function setRakeJoke(player, value) {
    player.setAttribute(RAKE_JOKE_ATTRIBUTE, value);
    player.getPacketSender().sendVarbit(VARBIT_RAKEJOKE, value ? 1 : 0);
  }

  function dwarfJoke(player) {
    return player.getAttribute(DWARF_JOKE_ATTRIBUTE) === true;
  }
  function setDwarfJoke(player, value) {
    player.setAttribute(DWARF_JOKE_ATTRIBUTE, value);
    player.getPacketSender().sendVarbit(VARBIT_DWARFJOKE, value ? 1 : 0);
  }

  function firstGiantRoc(player) {
    return player.getAttribute(FIRST_GIANT_ROC_ATTRIBUTE) === true;
  }
  function setFirstGiantRoc(player, value) {
    player.setAttribute(FIRST_GIANT_ROC_ATTRIBUTE, value);
    player.getPacketSender().sendVarbit(VARBIT_FIRST_GIANT_ROC, value ? 1 : 0);
  }

  function plantCureGiven(player) {
    return player.getAttribute(PLANT_CURE_ATTRIBUTE) === true;
  }
  function setPlantCureGiven(player, value) {
    player.setAttribute(PLANT_CURE_ATTRIBUTE, value);
    player.getPacketSender().sendVarbit(VARBIT_BARNABYSWAP, value ? 1 : 0);
  }

  function fakePatch(player) {
    return Number(player.getAttribute(FAKEPATCH_ATTRIBUTE)) || 0;
  }
  function setFakePatch(player, value) {
    player.setAttribute(FAKEPATCH_ATTRIBUTE, value);
    player.getPacketSender().sendVarbit(VARBIT_FAKEPATCH, value);
  }

  /** The Tai Bwo Wannai Cleanup favour percentage (0 without that plugin). */
  function favour(player) {
    const request = { player, percentage: 0 };
    api.emitCustomEvent("tai-bwo-wannai-cleanup:favour", request);
    return request.percentage;
  }
  /** Favour granted here before the cleanup was implemented goes to the cleanup once. */
  function handOverFavour(player) {
    const granted = Number(player.getAttribute(FAVOUR_ATTRIBUTE)) || 0;
    if (granted <= 0) return;
    const request = { player, percentage: granted, handled: false };
    api.emitCustomEvent("tai-bwo-wannai-cleanup:add-favour", request);
    if (request.handled) player.setAttribute(FAVOUR_ATTRIBUTE, 0);
  }
  function hasFavour(player) {
    return favour(player) >= FAVOUR_REQUIRED;
  }

  function babyRocDead(player) {
    return player.getAttribute(BABY_ROC_DEAD_ATTRIBUTE) === true;
  }
  function setBabyRocDead(player, value) {
    player.setAttribute(BABY_ROC_DEAD_ATTRIBUTE, value);
  }

  function giantRocDead(player) {
    return player.getAttribute(GIANT_ROC_DEAD_ATTRIBUTE) === true;
  }
  function setGiantRocDead(player, value) {
    player.setAttribute(GIANT_ROC_DEAD_ATTRIBUTE, value);
  }

  function maybeFinishPatch(player) {
    if (dungCount(player) >= DUNG_REQUIRED && compostCount(player) >= SUPERCOMPOST_REQUIRED) {
      advanceTo(player, STAGE_PATCH_TREATED);
    }
  }

  /** Clears the quest's sub-state so a reset quest can be run again. */
  function resetRunState(player) {
    player.setAttribute(ATE_LUMP, false);
    setDungCount(player, 0);
    setCompostCount(player, 0);
    setManualRead(player, false);
    setTubersGiven(player, false);
    setRakeJoke(player, false);
    setDwarfJoke(player, false);
    setFirstGiantRoc(player, false);
    setPlantCureGiven(player, false);
    setFakePatch(player, 0);
    setBabyRocDead(player, false);
    setGiantRocDead(player, false);
    player.setAttribute(TOOLS_ATTRIBUTE, 0);
    player.setAttribute(PICKS_OWED_ATTRIBUTE, 0);
  }

  function syncVarbits(player) {
    const sender = player.getPacketSender();
    sender.sendVarbit(VARBIT_DUNG, dungCount(player));
    sender.sendVarbit(VARBIT_SUPERCOMPOST, compostCount(player));
    sender.sendVarbit(VARBIT_TUBERS, tubersGiven(player) ? 1 : 0);
    sender.sendVarbit(VARBIT_RAKEJOKE, rakeJoke(player) ? 1 : 0);
    sender.sendVarbit(VARBIT_DWARFJOKE, dwarfJoke(player) ? 1 : 0);
    sender.sendVarbit(VARBIT_FIRST_GIANT_ROC, firstGiantRoc(player) ? 1 : 0);
    sender.sendVarbit(VARBIT_BARNABYSWAP, plantCureGiven(player) ? 1 : 0);
    sender.sendVarbit(VARBIT_FAKEPATCH, fakePatch(player));
    sender.sendVarbit(VARBIT_SHIPCHAT, 0);
  }

  // ==========================================================================
  // Journal and reward
  // ==========================================================================

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>I helped My Arm grow goutweed on the roof of the Troll</str>",
        "<str>Stronghold, defeating the Baby and Giant Rocs that came for it.</str>",
        "<str>I now have access to the disease-free herb patch there.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage === 0) {
      return [
        "I can start this quest by speaking to <col=800000>Burntmeat</col> in",
        "the <col=800000>Troll Stronghold</col> kitchen.",
        "",
        "I need <col=800000>Eadgar's Ruse</col>, <col=800000>Jungle Potion</col>,",
        "29 <col=800000>Farming</col>, 10 <col=800000>Woodcutting</col> and 60%",
        "Tai Bwo Wannai favour.",
      ];
    }
    if (stage >= STAGE_REWARDED) {
      return [
        "Burntmeat gave me his 'special' reward, a pile of burnt meat.",
        "",
        "I should speak to <col=800000>My Arm</col> on the roof for his",
        "better reward.",
      ];
    }
    if (stage >= STAGE_HARVESTED) {
      return [
        "The goutweed is harvested. My Arm sent me to speak to",
        "<col=800000>Burntmeat</col> in the kitchen for my reward.",
      ];
    }
    if (stage >= STAGE_SPADE) {
      return [
        "The Giant Roc is dead. I should give <col=800000>My Arm</col> a",
        "spade so he can harvest the goutweed.",
      ];
    }
    if (stage >= STAGE_GIANT_ROC) {
      return [
        "A <col=800000>Giant Roc</col> attacked the goutweed.",
        "I should kill it and speak to <col=800000>My Arm</col>.",
      ];
    }
    if (stage >= STAGE_PLANTED) {
      return [
        "A <col=800000>Baby Roc</col> swooped down to eat the goutweed.",
        "I should kill it and speak to <col=800000>My Arm</col>.",
      ];
    }
    if (stage >= STAGE_TOOLS) {
      if (fakePatch(player) >= PATCH_PLANTED) {
        return [
          "My Arm is planting the hardy gout tubers in his patch.",
          "I should wait for the goutweed to grow.",
        ];
      }
      if (!rakeJoke(player) || fakePatch(player) < PATCH_RAKED) {
        return [
          "I should give <col=800000>My Arm</col> a <col=800000>rake</col>",
          "so he can clear his farming patch. His rake may break.",
        ];
      }
      const lines = [
        "The patch is raked. I should give <col=800000>My Arm</col> the",
        "hardy gout tubers and a seed dibber, plus supercompost if I have it.",
      ];
      if (tubersGiven(player)) lines.push("<str>I gave My Arm the hardy gout tubers.</str>");
      return lines;
    }
    if (stage >= STAGE_TUBERS) {
      return [
        "Murcaily gave me the hardy gout tubers.",
        "I should meet <col=800000>My Arm</col> by his patch on the roof of",
        "the <col=800000>Troll Stronghold</col>, ready for a fight.",
      ];
    }
    if (stage >= STAGE_MY_ARM_TAI) {
      return [
        "I should ask <col=800000>Murcaily</col> in <col=800000>Tai Bwo",
        "Wannai</col> for a hardy gout tuber.",
      ];
    }
    if (stage >= STAGE_KARAMJA) {
      return [
        "I arrived on Karamja. I should find <col=800000>My Arm</col>",
        "east of the general store in <col=800000>Tai Bwo Wannai</col>.",
      ];
    }
    if (stage >= STAGE_PATCH_TREATED) {
      return [
        "The soil patch is treated. I should speak to <col=800000>My Arm</col>",
        "about getting goutweed tubers from <col=800000>Tai Bwo Wannai</col>.",
      ];
    }
    if (stage >= STAGE_PATCH) {
      return [
        "I should add <col=800000>3 buckets of ugthanki dung</col> and",
        "<col=800000>7 buckets of supercompost</col> to My Arm's patch with a spade.",
      ];
    }
    if (stage >= STAGE_MANUAL_READ) {
      return [
        "I have read the farming manual.",
        "I should speak to <col=800000>My Arm</col> about preparing the patch.",
      ];
    }
    if (stage >= STAGE_MANUAL) {
      if (!held(player, FARMING_MANUAL_ITEM_ID)) return ["I should get the farming manual from <col=800000>My Arm</col>."];
      return [
        "My Arm gave me a <col=800000>farming manual</col>. I should read it.",
      ];
    }
    if (stage >= STAGE_LEAVE_KITCHEN) {
      return [
        "My Arm ate the goutweedy lump. I should meet him on the roof of",
        "the <col=800000>Troll Stronghold</col>.",
      ];
    }
    if (ateLump(player)) return ["I should finish talking to <col=800000>My Arm</col> in the kitchen."];
    if (stage >= STAGE_FETCH_LUMP && held(player, GOUTWEEDY_LUMP_ITEM_ID)) {
      return [
        "I have the <col=800000>goutweedy lump</col>.",
        "I should give it to <col=800000>My Arm</col> in the Troll Stronghold.",
      ];
    }
    if (stage >= STAGE_FETCH_LUMP) {
      return [
        "My Arm wants the <col=800000>goutweedy lump</col> from the cooking",
        "pot on <col=800000>Death Plateau</col>.",
      ];
    }
    return [
      "I spoke to <col=800000>Burntmeat</col>, who wants me to help his",
      "assistant <col=800000>My Arm</col> learn to farm goutweed.",
    ];
  }

  function grantReward(player) {
    const skills = player.getSkillManager();
    skills.addExperiences(Skill.HERBLORE, HERBLORE_REWARD_XP);
    skills.addExperiences(Skill.FARMING, FARMING_REWARD_XP);
    // Older saves can still be owed a rake or dibber as well as the spade.
    const tools = Number(player.getAttribute(TOOLS_ATTRIBUTE)) || 0;
    if (tools & TOOL_RAKE) give(player, RAKE_ITEM_ID);
    if (tools & TOOL_DIBBER) give(player, SEED_DIBBER_ITEM_ID);
    if (tools & TOOL_SPADE) give(player, SPADE_ITEM_ID);
    player.setAttribute(TOOLS_ATTRIBUTE, 0);
  }

  // ==========================================================================
  // Registration
  // ==========================================================================

  buildConditionAnswers();

  api.persistAttribute(ATE_LUMP);
  api.persistAttribute(DUNG_ATTRIBUTE);
  api.persistAttribute(COMPOST_ATTRIBUTE);
  api.persistAttribute(MANUAL_READ_ATTRIBUTE);
  api.persistAttribute(TUBERS_ATTRIBUTE);
  api.persistAttribute(RAKE_JOKE_ATTRIBUTE);
  api.persistAttribute(DWARF_JOKE_ATTRIBUTE);
  api.persistAttribute(FIRST_GIANT_ROC_ATTRIBUTE);
  api.persistAttribute(PLANT_CURE_ATTRIBUTE);
  api.persistAttribute(FAKEPATCH_ATTRIBUTE);
  api.persistAttribute(FAVOUR_ATTRIBUTE);
  api.persistAttribute(BABY_ROC_DEAD_ATTRIBUTE);
  api.persistAttribute(GIANT_ROC_DEAD_ATTRIBUTE);
  api.persistAttribute(TOOLS_ATTRIBUTE);
  api.persistAttribute(PICKS_OWED_ATTRIBUTE);

  quest = registerQuest(api, {
    combatNpcIds: () => [BABY_ROC_NPC_ID, GIANT_ROC_NPC_ID],
    key: "my_arms_big_adventure",
    name: "My Arm's Big Adventure",
    varpId: 905, // myarm_quest
    varbitId: 2790, // myarm
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 1,
    xpRewards: [
      { skillId: Skill.HERBLORE.getIndex(), amount: HERBLORE_REWARD_XP, label: "Herblore" },
      { skillId: Skill.FARMING.getIndex(), amount: FARMING_REWARD_XP, label: "Farming" },
    ],
    scrollTitle: "You have tolerated My Arm's Big Adventure!",
    scrollItemId: ItemIdentifiers.GOUTWEED,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    completionJingleId: 152,
    rewardText: ["1 Quest Point", "10,000 Herblore XP", "5,000 Farming XP", "A Disease-Free Herb Patch"],
    rewardItemLabel: `${BURNT_MEAT_REWARD} Burnt meat`,
    otherRewards: [
      "Access to a disease-free herb patch on top of the Troll Stronghold",
      "Ability to use the Troll Stronghold rocks shortcut",
    ],
    buildJournal,
    onReward: grantReward,
  });

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onNpcInteraction("My Arm", { "Talk-to": talkToMyArm });
  api.onNpcInteraction("Burntmeat", { "Talk-to": talkToBurntmeat });
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:choice", fillMurcailyWork);
  api.onCustomEvent("npc-dialogue:line", lumpLine);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("npc-dialogue:line", harvestLine);
  api.onCustomEvent("npc-dialogue:line", rewardLine);
  api.onCustomEvent("npc-dialogue:line", secretLine);
  api.onCustomEvent("npc-dialogue:line", manualLine);
  api.onCustomEvent("npc-dialogue:line", fillTranscriptBlanks);
  api.onItemOnObject(handleItemOnObject, { noted: false });
  api.onItemOnItem(handleItemOnItem);
  api.onItemOnNpc(handleItemOnNpc);
  api.onItemAction("Farming manual", { Read: readManual });
  api.onNpcDeath(handleNpcDeath);
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
  api.onZoneEnter(ROOF_ZONE, handleZoneEnter);
  api.onZoneEnter(VILLAGE_ZONE, handleZoneEnter);

  require("../myarmsbigadventure/Cast.MyArmsBigAdventure")(api, {
    PAGE,
    cropGrows: (player) => { if (fakePatch(player) === PATCH_PLANTED) setFakePatch(player, PATCH_GROWN); },
    myArm: (player) => trackedNpcs.get(player)?.get("my-arm-planting") ?? trackedNpcs.get(player)?.get("my-arm-roof") ?? null,
  }).attach();
};
