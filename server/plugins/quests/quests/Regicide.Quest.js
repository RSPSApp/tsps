/**
 * Regicide (members), as the user's capture "Regicide" (rev 243.1, one whole run) plays it; what the capture
 * has not got comes from the OSRS Wiki (Regicide, its quick guide and transcript, and the pages of its items,
 * NPCs and obstacles). docs/quests/regicide/README.md lists which is which.
 *
 * State is live's: varp 328 (`regicide_quest`, stages 0-15) and varp 329 (varbits 8444-8459); see
 * regicide/Common.Regicide.js.
 *
 * Rewards (Wiki; capture t4835): 3 Quest Points, 13,750 Agility XP, 15,000 coins and access to Tirannwn.
 *
 * The units, in regicide/:
 * - Talk: the conversations and what they do (King Lathas, Koftik, the elves, Iorwerth, the tracker, ...).
 * - Isafdar: the Well of Voyage, the scouts, the footprints, the dense forest, the traps and the logs.
 * - Bomb: coal tar, sulphur, quicklime, grinding, mixing and the Big Book of Bangs.
 * - Still: the fractionalising still.
 * - Catapult: the lazy guard, the catapult and the tent.
 * - Ending: the King's Messenger, Arianwyn and the two letters.
 * - Journal: the quest journal.
 */
const { createCommon, VARP, STAGE, ITEM, BITS_ATTRIBUTE, LEGACY_BRIBED_ATTRIBUTE } = require("../regicide/Common.Regicide");
const Talk = require("../regicide/Talk.Regicide");
const Isafdar = require("../regicide/Isafdar.Regicide");
const Bomb = require("../regicide/Bomb.Regicide");
const Still = require("../regicide/Still.Regicide");
const Catapult = require("../regicide/Catapult.Regicide");
const Ending = require("../regicide/Ending.Regicide");
const { createJournal } = require("../regicide/Journal.Regicide");

module.exports = function registerRegicideQuest(api) {
  const { registerQuest, refreshQuestList } = require("../QuestRuntime");
  const { Skill } = api.core;

  api.persistAttribute(BITS_ATTRIBUTE, 0);
  api.persistAttribute(LEGACY_BRIBED_ATTRIBUTE);

  const common = createCommon(api);
  const journal = createJournal(common, api);

  function grantReward(player, _quest, options = {}) {
    if (options.experience !== false) player.getSkillManager().addExperiences(Skill.AGILITY, 13750);
    // registerQuest adds the one coin that makes the reward 15,000.
    common.give(player, ITEM.COINS, 14999);
  }

  const quest = registerQuest(api, {
    key: "regicide", // a literal: scripts/quest-docs.mjs reads it from this file
    name: "Regicide",
    varpId: VARP,
    startedValue: STAGE.MESSAGE,
    completionValue: STAGE.COMPLETE,
    completionJingleId: 154,
    completionJingleLengthMs: 5869,
    scrollItemZoom: 400,
    questPoints: 3,
    xpRewards: [{ skillId: Skill.AGILITY.getIndex(), amount: 13750, label: "Agility" }],
    rewardItemId: ITEM.COINS,
    rewardItemLabel: "15,000 Coins",
    // t4835: the questscroll's model (regicide_alchemy_symbol4 at 79,127) and its lines in this order.
    scrollItemId: 3237,
    scrollItemPosition: [79, 127],
    otherRewards: ["Access to Tirannwn"],
    rewardOrder: ["other", "xp", "item"],
    buildJournal: (player) => journal.build(player),
    onReward: grantReward,
  });
  common.setQuest(quest);

  const talk = Talk.register(api, common);
  Isafdar.register(api, common, talk);
  Bomb.register(api, common);
  Still.register(api, common);
  Catapult.register(api, common, talk);
  Ending.register(api, common, talk);

  api.onPlayerLogin(({ player }) => {
    common.login(player);
    refreshQuestList(player);
  });
};
