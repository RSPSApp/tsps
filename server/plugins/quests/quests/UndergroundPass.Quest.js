/**
 * Underground Pass (members), as the user's capture "Underground Pass" (rev 243.1, one whole run) plays
 * it; what the capture has not got comes from the OSRS Wiki (Underground Pass, its quick guide and
 * transcript, and the pages of its items, NPCs and obstacles). docs/quests/underground-pass/README.md
 * lists which is which.
 *
 * State is live's: varp 161 (`upass`, stages 0-11) and varp 162 (`ibanmulti`, varbits 9114-9143); see
 * undergroundpass/Common.UndergroundPass.js. Saves from the older plugin move onto it once at login.
 *
 * Rewards (Wiki; capture t5958): 5 Quest Points, 3,000 Agility and 3,000 Attack XP, Iban's staff and
 * the Iban Blast spell; Klank's gauntlets are handed out during the quest.
 *
 * The units, in undergroundpass/:
 * - Talk: the conversations and what they do (King Lathas, Koftik, the paladins, the dwarves, ...).
 * - Upper: the pass down to the well (stages 1-3): rockslides, the bridge, the grid, the traps, the orbs.
 * - Maze: below the well (stages 4-5): the cells, the ledges and bridges, the unicorn, the paladins' well.
 * - Lair: Iban's lair (stages 6-10): the dwarves' tunnel, the witch, the doll's four elements, the temple.
 * - Chats: what ends a talk, a box or a menu; Common has the scenes, the holds and the obstacles' runs.
 * - Journal: the quest journal.
 */
const {
  createCommon, VARP, STAGE, ITEM, BITS_ATTRIBUTE, SCHEMA_ATTRIBUTE, LEGACY_BITS_ATTRIBUTE,
} = require("../undergroundpass/Common.UndergroundPass");
const Talk = require("../undergroundpass/Talk.UndergroundPass");
const Upper = require("../undergroundpass/Upper.UndergroundPass");
const Maze = require("../undergroundpass/Maze.UndergroundPass");
const Lair = require("../undergroundpass/Lair.UndergroundPass");
const { createJournal } = require("../undergroundpass/Journal.UndergroundPass");

module.exports = function registerUndergroundPassQuest(api) {
  const { registerQuest, refreshQuestList } = require("../QuestRuntime");
  const { Skill } = api.core;

  api.persistAttribute(BITS_ATTRIBUTE, 0);
  api.persistAttribute(SCHEMA_ATTRIBUTE, 0);
  api.persistAttribute(LEGACY_BITS_ATTRIBUTE);

  const common = createCommon(api);
  const journal = createJournal(common);

  function grantReward(player, _quest, options = {}) {
    if (options.experience !== false) {
      const skills = player.getSkillManager();
      skills.addExperiences(Skill.AGILITY, 3000);
      skills.addExperiences(Skill.ATTACK, 3000);
    }
  }

  const quest = registerQuest(api, {
    key: "underground_pass", // a literal: scripts/quest-docs.mjs reads it from this file
    name: "Underground Pass",
    varpId: VARP,
    startedValue: STAGE.STARTED,
    completionValue: STAGE.COMPLETE,
    completionJingleId: 152,
    completionJingleLengthMs: 6325,
    scrollItemZoom: 400,
    questPoints: 5,
    xpRewards: [
      { skillId: Skill.AGILITY.getIndex(), amount: 3000, label: "Agility" },
      { skillId: Skill.ATTACK.getIndex(), amount: 3000, label: "Attack" },
    ],
    // The recording (t5958) and the Wiki's reward scroll: the doll, placed at 78,128, and these two lines.
    scrollItemId: ITEM.DOLL,
    scrollItemPosition: [78, 128],
    otherRewards: ["Use of the Iban Blast spell", "Iban's Staff"],
    buildJournal: (player) => journal.build(player),
    onReward: grantReward,
  });
  common.setQuest(quest);

  Talk.register(api, common);
  Upper.register(api, common);
  Maze.register(api, common);
  Lair.register(api, common);

  api.onServerStartup(() => common.inheritCombat());
  api.onCustomEvent("npc:added", ({ npc }) => {
    if (common.SHOWN_FORM.has(npc.getId())) common.inheritCombat();
  });

  api.onPlayerLogin(({ player }) => {
    common.login(player);
    refreshQuestList(player);
  });
};
