/**
 * The Forsaken Tower (members).
 *
 * Aligned with two whole live runs (the user's rsprox captures, local 1002135 and 1002193, revision
 * 242); the facts each step relies on, with capture ticks, are in docs/quests/the-forsaken-tower/README.md.
 * Words come from the "The Forsaken Tower" and "Ignisia" transcript pages (npc-dialogues.json); the
 * tower's boxes and menus are live's, in the units below.
 *
 * Live's state is varps 2066-2069 (`lovaquest` and its siblings): the stage, the four machines, the
 * power grid's tiles and the pylons' disks. See ../forsakentower/State.ForsakenTower.js.
 *
 * Units (../forsakentower/):
 * - Npcs: Lady Lovakengj and Councillor Unkar (the start, the reward), Undor (the briefing, the
 *   hammer), Ignisia's first talk.
 * - Tower: the way in, the display case and the hammer.
 * - Basement: the crank, the steam generator, the power grid and its interface.
 * - Furnace: the cupboards, the coolant jugs, the dispenser, the coolant container, the furnace.
 * - Refinery: the old notes and their riddle, the fluid table, the refinery.
 * - Pylons: the energy pylons.
 */
module.exports = function registerForsakenTowerQuest(api) {
  const { Skill } = api.core;
  const { registerQuest, refreshQuestList, questStartMessage, giveReward } = require("../QuestRuntime");
  const createState = require("../forsakentower/State.ForsakenTower");
  const createCommon = require("../forsakentower/Common.ForsakenTower");

  const KEY = "the_forsaken_tower";
  const NAME = "The Forsaken Tower";
  const REWARD_XP = 500;
  const REWARD_COINS = 6000;

  let quest;
  const state = createState(api, () => quest);
  const { STAGE, VARBIT, VARP } = state;
  const common = createCommon(api, state);
  const { ITEM } = common;

  const RED = "<col=800000>";
  const BLUE = "<col=000080>";
  const struck = (lines) => lines.map((line) => `<str>${line}`);

  /** Ours: no capture opens the journal; the lines follow the Wiki's walkthrough. */
  function buildJournal(player) {
    const stage = quest.getStage(player);
    if (stage <= STAGE.NOT_STARTED) {
      // The overview's start sentence: the Wiki has no journal transcript for it (QuestRuntime startSentence).
      return [
        `I can start this quest by talking to ${RED}Lady Vulcana Lovakengj${BLUE} in the`,
        `${RED}Lovakengj Assembly${BLUE}.`,
        "",
        `I must have completed ${RED}Client of Kourend${BLUE}.`,
      ];
    }
    const started = ["Lady Lovakengj asked me to help Undor, who has been", "investigating the Doors of Dinh."];
    if (stage < STAGE.FIND_HAMMER) {
      return [`${BLUE}${started[0]}`, `${BLUE}${started[1]}`, "",
        `${BLUE}I should speak to ${RED}Undor${BLUE} outside the ${RED}Doors of Dinh${BLUE},`, `${BLUE}north of Arceuus.`];
    }
    const lines = [...struck(started), ""];
    const hammer = [`${BLUE}Undor needs ${RED}Dinh's Hammer${BLUE}, which might still be in the`, `${RED}Forsaken Tower${BLUE}, west of Lovakengj.`];
    if (stage < STAGE.HAS_HAMMER) {
      lines.push(...hammer);
      if (stage >= STAGE.IN_TOWER) {
        const machine = (done, line) => (done ? `<str>${line}` : `${BLUE}${line}`);
        lines.push("",
          machine(state.get(player, VARBIT.ELECTRICITY) >= 4, "The power grid needs aligning."),
          machine(state.get(player, VARBIT.FURNACE) >= 4, "The furnace needs lighting."),
          machine(state.get(player, VARBIT.REFINERY) >= 4, "The refinery needs activating."),
          machine(state.get(player, VARBIT.ALTAR) >= 2, "The runic altar needs rebalancing."));
      }
      if (stage === STAGE.ALL_PUZZLES) lines.push("", `${BLUE}The display case can now be opened.`);
      return lines;
    }
    lines.push(...struck(["Undor needs Dinh's Hammer, which might still be in the", "Forsaken Tower, west of Lovakengj."]), "");
    if (stage === STAGE.HAS_HAMMER) return [...lines, `${BLUE}I should take ${RED}Dinh's Hammer${BLUE} to ${RED}Undor${BLUE}.`];
    const report = [`${BLUE}I should tell ${RED}Lady Lovakengj${BLUE} that Undor is repairing the Doors.`];
    if (stage === STAGE.HAMMER_GIVEN) return [...lines, `<str>I gave Dinh's Hammer to Undor.`, ...report];
    return [...lines, "<str>I gave Dinh's Hammer to Undor.", "", "<col=ff0000>QUEST COMPLETE!"];
  }

  /** XP, coins and the memoir page, as live hands them out on the completion tick (t29906). */
  function grantReward(player, _quest, options = {}) {
    giveReward(player, ITEM.MEMOIR_PAGE, 1);
    giveReward(player, ITEM.COINS, REWARD_COINS);
    if (options.experience !== false) {
      player.getSkillManager().addExperiences(Skill.SMITHING, REWARD_XP);
      player.getSkillManager().addExperiences(Skill.MINING, REWARD_XP);
    }
    state.set(player, VARBIT.REWARD, 1);
  }

  /** The start (t26742): the disks on the west pylon and the table's fluids dealt out. */
  function setUpTower(player) {
    pylons.setUp(player);
    refinery.order(player);
  }

  /**
   * A tower machine done: the stage counts them, from 4 (in the tower) to 8 with the last (live went
   * grid, furnace, refinery, pylons in both runs; Quest Helper takes them in another order, so the
   * stage is a count, not a sequence).
   */
  function puzzleSolved(player) {
    const stage = quest.getStage(player);
    if (stage < STAGE.IN_TOWER || stage >= STAGE.ALL_PUZZLES) return;
    const solved = [
      state.get(player, VARBIT.ELECTRICITY) >= 4,
      state.get(player, VARBIT.FURNACE) >= 4,
      state.get(player, VARBIT.REFINERY) >= 4,
      state.get(player, VARBIT.ALTAR) >= 2,
    ].filter(Boolean).length;
    const next = Math.min(STAGE.ALL_PUZZLES, STAGE.IN_TOWER + solved);
    if (next > stage) quest.setStage(player, next);
  }

  /** Quest Helper keys on the lovaquest varbits: give a headless guide the four varps. */
  function projectHelperState(request) {
    request.varps[VARP.MAIN] = state.mainWord(request.player);
    for (const varp of [VARP.GRID_A, VARP.GRID_B, VARP.GRID_PYLONS]) {
      request.varps[varp] = Number(request.player.getAttribute(`forsaken-tower:varp-${varp}`)) | 0;
    }
  }

  /**
   * Past the puzzles (8 on), every machine shows done: a save from the earlier plugin, or a completion
   * not played (a quest pack), keeps the lit furnace's Smelt and the solved pylons (16).
   */
  function restoreSolved(player) {
    const solved = [[VARBIT.ELECTRICITY, 4], [VARBIT.FURNACE, 4], [VARBIT.REFINERY, 4], [VARBIT.ALTAR, 2],
      [VARBIT.PYLON_1, 16], [VARBIT.PYLON_2, 16], [VARBIT.PYLON_3, 16], [VARBIT.PYLON_SETUP, 1]];
    for (const [varbit, value] of solved) if (state.get(player, varbit) !== value) state.set(player, varbit, value);
  }

  function login({ player }) {
    state.migrate(player);
    const stage = quest.getStage(player);
    if (stage >= STAGE.ALL_PUZZLES) restoreSolved(player);
    else if (state.get(player, VARBIT.ALTAR) >= 2) {
      for (const varbit of [VARBIT.PYLON_1, VARBIT.PYLON_2, VARBIT.PYLON_3]) state.set(player, varbit, 16);
    } else if (stage >= STAGE.STARTED && state.get(player, VARBIT.PYLON_SETUP) === 0) setUpTower(player);
    if (stage >= STAGE.COMPLETE && state.get(player, VARBIT.REWARD) === 0) state.set(player, VARBIT.REWARD, 1);
    state.publish(player);
    refreshQuestList(player);
  }

  quest = registerQuest(api, {
    key: KEY,
    name: NAME,
    varbitId: VARBIT.STAGE,
    startedValue: STAGE.STARTED,
    completionValue: STAGE.COMPLETE,
    questPoints: 1,
    // The scroll as live words it (t29906), the hammer beside it.
    rewardText: ["1 Quest Point", "Free use of the Lovakengj", "Minecarts", "6,000 Coins", "500 Mining XP", "500 Smithing XP", "A Memoir Page"],
    scrollItemId: ITEM.HAMMER,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    completionJingleId: 154,
    completionJingleLengthMs: 5869,
    buildJournal,
    onReward: grantReward,
  });

  const ft = {
    api, state, common,
    quest: () => quest,
    questStartMessage: (player) => questStartMessage(player, NAME),
    setUpTower: (player) => setUpTower(player),
    puzzleSolved: (player) => puzzleSolved(player),
  };
  require("../forsakentower/Npcs.ForsakenTower")(api, ft);
  require("../forsakentower/Tower.ForsakenTower")(api, ft);
  require("../forsakentower/Basement.ForsakenTower")(api, ft);
  require("../forsakentower/Furnace.ForsakenTower")(api, ft);
  const refinery = require("../forsakentower/Refinery.ForsakenTower")(api, ft);
  const pylons = require("../forsakentower/Pylons.ForsakenTower")(api, ft);

  api.onPlayerLogin(login);
  api.onCustomEvent("quest-helper:project-state", projectHelperState);
};
