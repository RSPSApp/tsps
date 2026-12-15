/**
 * Beneath Cursed Sands (members), as the user's capture "BeneathCursedSands" (rev 243, one whole run, t120-t9600)
 * plays it; what the capture has not got comes from the OSRS Wiki (the quest, its transcript and the pages of its
 * items, NPCs and fights). docs/quests/beneath-cursed-sands/README.md lists which is which.
 *
 * State is live's: varp 3421 (bcs_primary: the stage in varbit 13841, bits 0-8, and the flags 13842-13854), varp 3423
 * (the urns, 13859-13862) and varp 3424 (the burners, 13863-13865); see beneathcursedsands/Common.BeneathCursedSands.js.
 *
 * Rewards (capture t9447): 2 Quest Points, Tombs of Amascut access, 50,000 Agility XP, a keris partisan and a circlet
 * of water (both handed over in the ending scene, t9358 and t9376).
 *
 * The units, in beneathcursedsands/:
 * - Talk: the conversations and what their lines do (Jamila, Maisa, the necropolis, Mehhar, the priests, Zahur, Osman).
 * - Scenes: the necropolis, the head guard, the finale, the Akh and the ending in Sophanem.
 * - Ruins: the message, the necropolis entry, the furnace, the well, the tablet, the chest and the pillar.
 * - Tomb: the tomb under the ruins (mages, darts, levers, doors, plaques, urns, the key and the champion).
 * - Nardah: the river, Roger, the lily and Zahur's burner.
 * - Combat: the mages, the head guard, the champion's specials and the Akh's.
 * - Journal: the journal, from the capture's snapshots.
 */
const { createCommon, VARP, STAGE, ITEM, NPC, STATE_ATTRIBUTE, URNS_ATTRIBUTE, BURNERS_ATTRIBUTE, RIDDLE_ATTRIBUTE } =
  require("../beneathcursedsands/Common.BeneathCursedSands");
const Talk = require("../beneathcursedsands/Talk.BeneathCursedSands");
const { createScenes } = require("../beneathcursedsands/Scenes.BeneathCursedSands");
const Ruins = require("../beneathcursedsands/Ruins.BeneathCursedSands");
const Tomb = require("../beneathcursedsands/Tomb.BeneathCursedSands");
const Nardah = require("../beneathcursedsands/Nardah.BeneathCursedSands");
const Combat = require("../beneathcursedsands/Combat.BeneathCursedSands");
const { createJournal } = require("../beneathcursedsands/Journal.BeneathCursedSands");

/** The earlier implementation's attributes, read once at login and folded into live's flags. */
const LEGACY = Object.freeze({
  ENTRY_INSPECTED: "beneath-cursed-sands:entry-inspected",
  TALKED_CITIZEN: "beneath-cursed-sands:talked-citizen",
  TABLET_FOUND: "beneath-cursed-sands:tablet-found",
  TABLET_READ: "beneath-cursed-sands:tablet-read",
  MOULD_FOUND: "beneath-cursed-sands:mould-found",
  OWED_PARTISAN: "beneath-cursed-sands:owed-partisan",
  OWED_CIRCLET: "beneath-cursed-sands:owed-circlet",
  PARTISAN_GIVEN: "beneath-cursed-sands:partisan-given",
  CIRCLET_GIVEN: "beneath-cursed-sands:circlet-given",
  INTRO: "beneath-cursed-sands:maisa-intro",
  URNS: "beneath-cursed-sands:urns",
  LEVERS: "beneath-cursed-sands:levers",
  EMBLEMS_TAKEN: "beneath-cursed-sands:emblems-taken",
});
const REWARDED_ATTRIBUTE = "quest.beneath_cursed_sands.rewarded";

module.exports = function registerBeneathCursedSandsQuest(api) {
  const { registerQuest, refreshQuestList } = require("../QuestRuntime");
  const { Skill } = api.core;

  api.persistAttribute(STATE_ATTRIBUTE, 0);
  api.persistAttribute(URNS_ATTRIBUTE, null);
  api.persistAttribute(BURNERS_ATTRIBUTE, null);
  api.persistAttribute(RIDDLE_ATTRIBUTE, null);
  for (const name of Object.values(LEGACY)) api.persistAttribute(name);

  const common = createCommon(api);
  const journal = createJournal(common, api);

  const quest = registerQuest(api, {
    key: "beneath_cursed_sands", // a literal: scripts/quest-docs.mjs reads it from this file
    name: "Beneath Cursed Sands",
    combatNpcIds: () => [NPC.HEADGUARD, NPC.SCARAB_MAGE, NPC.CHAMPION, NPC.AKH],
    varpId: VARP,
    varbitId: 13841, // bcs, bits 0-8 of bcs_primary
    startedValue: STAGE.STARTED,
    completionValue: STAGE.COMPLETE,
    questPoints: 2,
    xpRewards: [{ skillId: Skill.AGILITY.getIndex(), amount: 50000, label: "Agility" }],
    // t9447: the scroll's model (bcs_riddle_emblem_scarab at 79,126) and its lines in this order.
    scrollItemId: ITEM.RIDDLE_SCARAB,
    scrollItemPosition: [79, 126],
    rewardText: ["2 Quest Points", "Tombs of Amascut Access", "50,000 Agility XP", "A Keris Partisan", "A Circlet of Water"],
    buildJournal: (player) => journal.build(player),
    onReward: (player, _quest, options = {}) => {
      if (options.experience !== false) player.getSkillManager().addExperiences(Skill.AGILITY, 50000);
    },
  });
  common.setQuest(quest);

  const talk = Talk.register(api, common);
  createScenes(api, common, talk);
  Ruins.register(api, common, talk);
  Tomb.register(api, common, talk);
  Nardah.register(api, common, talk);
  Combat.register(api, common);

  // t9447: the completion's own varbits, then the scroll.
  api.onCustomEvent("bcs:complete", ({ player }) => {
    if (common.stage(player) >= STAGE.COMPLETE) return;
    common.setField(player, "EXCAVATION", 0);
    common.setField(player, "QUESTCOMPLETE_TYPE", 2);
    player.getPacketSender().sendVarbit(common.VARBIT.TOA_ENTRANCE_OPEN, 1);
    talk.giveRewards(player);
    quest.complete(player);
  });

  /** The earlier implementation's flags, once (they stand for live's bits). */
  function migrate(player) {
    const get = (name) => player.getAttribute(name);
    if (!Object.values(LEGACY).some((name) => get(name) != null)) return;
    if (get(LEGACY.ENTRY_INSPECTED)) common.setFlag(player, "INVESTIGATED_ENTRY");
    if (get(LEGACY.TALKED_CITIZEN)) common.setFlag(player, "INVESTIGATED_CITIZENS");
    const mould = get(LEGACY.MOULD_FOUND) ? 4 : get(LEGACY.TABLET_READ) ? 2 : get(LEGACY.TABLET_FOUND) ? 1 : 0;
    if (mould > common.field(player, "FOUND_MOULD")) common.setField(player, "FOUND_MOULD", mould);
    if (get(LEGACY.OWED_PARTISAN)) common.setFlag(player, "OWED_PARTISAN");
    if (get(LEGACY.OWED_CIRCLET)) common.setFlag(player, "OWED_CIRCLET");
    const given = [get(LEGACY.PARTISAN_GIVEN) && "partisan", get(LEGACY.CIRCLET_GIVEN) && "circlet"].filter(Boolean);
    if (given.length) player.setAttribute(REWARDED_ATTRIBUTE, [...new Set([...(player.getAttribute(REWARDED_ATTRIBUTE) ?? []), ...given])]);
    // The old urns and levers kept their own shapes; the emblems are back in the plaque (it gives those not held).
    for (const name of Object.values(LEGACY)) player.setAttribute(name, null);
  }

  api.onPlayerLogin(({ player }) => {
    migrate(player);
    common.login(player);
    refreshQuestList(player);
  });
};

module.exports.LEGACY = LEGACY;
