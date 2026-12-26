/**
 * Rag and Bone Man II (members, after Rag and Bone Man I): 27 more polished bones for the Odd Old Man. Built from a
 * local recording of the whole quest (rev 243); docs/quests/rag-and-bone-man-ii/README.md says what comes from where.
 *
 * It shares its conversations, bones, polishing and Wish-list with the first quest: RagAndBoneManI.Quest.js registers
 * those units (ragandboneman/) for both. This file is the quest itself: varbit 16875, the journal and the rewards.
 *
 * Rewards (tick 5697): 1 Quest Point, 5,000 Prayer XP, a ram skull helm and a bonesack, both without a choice (the
 * Wiki's transcript still has the choice from before the update of 18 November 2026). A save that chose one then can ask
 * the Odd Old Man for the other, which he takes for lost.
 */
const { common: createCommon, STAGE_COMPLETE, STAGE_STARTED, VARBIT_II, VARP_II } = require("../ragandboneman/Common.RagAndBoneMan");
const { createJournal } = require("../ragandboneman/Journal.RagAndBoneMan");

const PRAYER_XP = 5000;

module.exports = function registerRagAndBoneManIIQuest(api) {
  const { ItemIdentifiers, Skill } = api.core;
  const { giveReward, registerQuest } = require("../QuestRuntime");
  const common = createCommon(api);
  const journal = createJournal(common);

  function grantRewards(player, _quest, options = {}) {
    common.sendVarbits(player);
    giveReward(player, ItemIdentifiers.RAM_SKULL_HELM);
    giveReward(player, ItemIdentifiers.BONESACK);
    if (options.experience !== false) player.getSkillManager().addExperiences(Skill.PRAYER, PRAYER_XP);
  }

  api.persistAttribute(common.second.attribute);

  common.second.quest = registerQuest(api, {
    key: "rag_and_bone_man_ii",
    name: "Rag and Bone Man II",
    varpId: VARP_II,
    varbitId: VARBIT_II,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 1,
    completionJingleId: 152, // quest complete 1 (tick 5697)
    completionJingleLengthMs: 6325,
    xpRewards: [{ skillId: Skill.PRAYER.getIndex(), amount: PRAYER_XP, label: "Prayer" }],
    otherRewards: ["A Ram Skull Helm", "A Bonesack"],
    scrollItemId: ItemIdentifiers.RAM_SKULL_HELM,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    journalAsSent: true,
    buildJournal: journal.buildSecond,
    onReward: grantRewards,
  });
};
