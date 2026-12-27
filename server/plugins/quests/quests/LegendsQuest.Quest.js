/**
 * Legends' Quest (members), as the user's capture "Legends' Quest" (rev 243, one whole run, local
 * recording 1003238) plays it; what the capture has not got comes from the OSRS Wiki (the quest page, its
 * quick guide and transcript, and the pages of its items, NPCs and obstacles).
 * docs/quests/legends-quest/README.md lists which is which.
 *
 * State is live's: varp 139 (`legendsquest`, 0-75); see legendsquest/Common.LegendsQuest.js.
 *
 * Rewards (capture t8401): 4 Quest Points, the Legends' Guild, and four lots of 30,000 XP, which
 * Radimus pays one claim at a time before the quest completes.
 *
 * The units, in legendsquest/:
 * - Talk: whose every chatbox is, and when a talk is over.
 * - Guild: the guild's gate, doors and totem pole, and the requirements.
 * - TalkGuild: the gate guards, Radimus Erkle and the jungle foresters.
 * - TalkCaves (with TalkGujuo): Gujuo, Ungadulu, Viyeldi and Echned Zekin.
 * - Jungle: the notes and the map, cutting through, the bullroarer, the cave's rocks, the sacred pool.
 * - Yommi: the Yommi tree and the jungle's totem pole.
 * - Caves (with Trials): the shaman's caves, down to the winch.
 * - Lower: the Viyeldi caves.
 * - Demon: Nezikchened's three fights.
 * - Journal: the quest journal.
 */
const { createCommon, VARP, STAGE, ITEM, ATTR } = require("../legendsquest/Common.LegendsQuest");
const Guild = require("../legendsquest/Guild.LegendsQuest");
const TalkGuild = require("../legendsquest/TalkGuild.LegendsQuest");
const TalkCaves = require("../legendsquest/TalkCaves.LegendsQuest");
const Jungle = require("../legendsquest/Jungle.LegendsQuest");
const Yommi = require("../legendsquest/Yommi.LegendsQuest");
const Caves = require("../legendsquest/Caves.LegendsQuest");
const Lower = require("../legendsquest/Lower.LegendsQuest");
const Demon = require("../legendsquest/Demon.LegendsQuest");
const { createJournal } = require("../legendsquest/Journal.LegendsQuest");

module.exports = function registerLegendsQuest(api) {
  const { registerQuest, refreshQuestList } = require("../QuestRuntime");

  for (const key of Object.values(ATTR)) api.persistAttribute(key, 0);

  const common = createCommon(api);
  const { buildJournal } = createJournal(common);

  common.setQuest(registerQuest(api, {
    key: "legends_quest", // a literal: scripts/quest-docs.mjs reads it from this file
    name: "Legends' Quest",
    varpId: VARP,
    startedValue: STAGE.STARTED,
    completionValue: STAGE.COMPLETE,
    questPoints: 4,
    // The scroll as recorded (t8401).
    completionJingleId: 153,
    completionJingleLengthMs: 9955,
    scrollTitle: "You have completed the Legends' Quest!",
    scrollItemId: ITEM.GILDED_TOTEM,
    scrollItemZoom: 400,
    scrollItemPosition: [74, 128],
    otherRewards: ["Access to the Legends' Guild", "Four lots of 30,000 XP in any", "skill"],
    journalAsSent: true,
    buildJournal,
  }));

  // Before the units' own login hooks, which read the stage.
  api.onPlayerLogin(({ player }) => {
    TalkGuild.migrate(player);
    refreshQuestList(player);
  });

  common.talks.register();
  Guild.register(api, common);
  TalkGuild.register(api, common);
  TalkCaves.register(api, common);
  Jungle.register(api, common);
  Yommi.register(api, common);
  Caves.register(api, common);
  Lower.register(api, common);
  Demon.register(api, common);

  // After the units' own logout hooks: whatever quest NPC is still up goes with its player.
  api.onPlayerLogout(({ player }) => common.despawn(player));
};
