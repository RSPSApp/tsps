/**
 * Lair of Tarn Razorlor (members miniquest, cache quest-table row 125, no quest points).
 *
 * Sources: the OSRS Wiki (Lair of Tarn Razorlor, Tarn Razorlor, Tarn's Lair, Odovacar, Tarn's diary), the revision 239
 * cache, and the RSProx capture LairOfTarnRazorlor.bin (a full run: the Haunted Mine's entrance, the traps, the
 * pillars, Odovacar, the Passageway, the cutscene and fight, the diary, the terror dog cave and the salve amulet's
 * enchant), with earlier local captures for the lair's traps and passages (see the PR).
 *
 * Cache facts: the stage is varbit `lotr_instance_entered` (3290, in varp 967). Captured values: 1 as the fight starts
 * (the cutscene's cam_reset), 2 as Tarn's ghost dies, 3 (complete) as the diary is taken. Live sends no jingle, scroll
 * or chat line on completion; the miniquest count (varbit 14162) goes up, which the quest list does for us.
 *
 * Only the completed journal was captured; the started and killed journals strike the lines done so far (inferred).
 */
module.exports = function registerLairOfTarnRazorlor(api) {
  const { CacheDefinitions } = api.core;
  const { registerQuest } = require("../QuestRuntime");
  const { createQuestScenes } = require("../QuestScenes");
  const createLair = require("../lairoftarnrazorlor/Lair.LairOfTarnRazorlor");
  const createDiary = require("../lairoftarnrazorlor/Diary.LairOfTarnRazorlor");
  const createRuins = require("../lairoftarnrazorlor/Ruins.LairOfTarnRazorlor");

  const QUEST_VARBIT = CacheDefinitions.getVarbitId("lotr_instance_entered");
  if (!Number.isInteger(QUEST_VARBIT)) throw new Error("Lair of Tarn Razorlor: cache has no varbit lotr_instance_entered");

  const STAGE = { STARTED: 1, KILLED: 2, COMPLETE: 3 };

  const FOUND = [
    "I found the entrance to Tarn's Lair in a vast dungeon filled",
    "with undead creatures in the Haunted Mine. When I entered his",
    "lair, Tarn attacked me.",
  ];
  const DEFEATED = [
    "I defeated Tarn Razorlor, and gained 5,000 Slayer XP from",
    "the fight.",
  ];
  const DIARY = [
    "In Tarn's bedroom I found his diary. It described how he'd",
    "developed a spell to enhance the powers of Salve crystals,",
    "and how he'd enchanted his diary with the required spell.",
  ];
  const DOGS = ["Tarn's Lair now appears to be filled with terror dogs."];
  const struck = (lines) => lines.map((line) => `<str>${line}`);

  function buildJournal(player, handle) {
    const stage = handle.getStage(player);
    if (stage >= STAGE.COMPLETE) {
      return [...struck(FOUND), ...struck(DEFEATED), ...struck(DIARY), ...struck(DOGS), "", "@qj_done@MINIQUEST COMPLETE!"];
    }
    if (stage >= STAGE.KILLED) {
      return [...struck(FOUND), ...struck(DEFEATED), "", "I should search <col=800000>Tarn's bedroom</col>, beyond the cage door."];
    }
    if (stage >= STAGE.STARTED) return [...struck(FOUND), "", "I need to defeat <col=800000>Tarn Razorlor</col>."];
    return [
      "I can start this miniquest by entering the <col=800000>Lair of Tarn Razorlor</col> in the",
      "<col=800000>Abandoned Mine</col> south west of <col=800000>Mort'ton</col>.",
    ];
  }

  const quest = registerQuest(api, {
    key: "lair_of_tarn_razorlor",
    name: "Lair of Tarn Razorlor",
    varbitId: QUEST_VARBIT,
    startedValue: STAGE.STARTED,
    completionValue: STAGE.COMPLETE,
    questPoints: 0,
    otherRewards: ["5,000 Slayer experience", "Tarn's diary"],
    buildJournal,
  });

  let lair = null;
  const Scenes = createQuestScenes(api, {
    onEnd: (player) => lair?.onEnd(player),
    recoveryAttribute: "lotr:scene-exit",
  });
  lair = createLair(api, { quest, Scenes, STAGE });
  lair.attach();
  createDiary(api, { quest, STAGE }).attach();
  createRuins(api, { quest, STAGE }).attach();
};
