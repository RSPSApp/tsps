/**
 * The Dig Site (members).
 *
 * The words come from the "The Dig Site" and "Digsite workman" transcript pages; the stages are
 * varp 131 (see ../digsite/State.DigSite.js). The units in ../digsite:
 *
 * - Exams: the stamped letter, the three exams, the students who teach the answers.
 * - Finds: the lost items, panning, cupboards, sacks, specimen trays and the talisman dig.
 * - Shafts: Terry, the invitation, the winches, Doug, the blast and the stone tablet.
 * - Chemicals: the chest, the barrel, the compound and its mishaps.
 * - ChatHeads: the head animation of each recorded line.
 *
 * Showing a certificate to the curator
 * takes it, and a level 3 certificate is a chocolate cake or a fruit blast.
 */
const S = require("../digsite/State.DigSite");
const Exams = require("../digsite/Exams.DigSite");
const Finds = require("../digsite/Finds.DigSite");
const Shafts = require("../digsite/Shafts.DigSite");
const Chemicals = require("../digsite/Chemicals.DigSite");
const ChatHeads = require("../digsite/ChatHeads.DigSite");
const { journalLines } = require("../digsite/Journal.DigSite");

const { STAGE } = S;

const VARP_DIG_SITE = 131;
const GOLD_BARS = 2;
const MINING_XP = 15300;
const HERBLORE_XP = 2000;
const SCROLL_ITEM_ID = 9628; // the cache's own model for this scroll
const SCROLL_ITEM_ZOOM = 400;
const SCROLL_ITEM_POSITION = [78, 128];
const COMPLETION_JINGLE = 152;
const ARCENIA_RESPAWN_TICKS = 100; // Wiki: Arcenia root
/** Arcenia root in the walled-off temple and the opened one 64 tiles south (RSProx 232/03231, tick 363). */
const ARCENIA_TILES = [[3368, 9770], [3364, 9764], [3347, 9754], [3350, 9759]];
const TEMPLE_COPY_OFFSET = 64;

function buildJournal(player, questHandle) {
  const students = [...Exams.STUDENTS.values()];
  const each = (value) => Object.fromEntries(students.map((student) => [student.key, value(student)]));
  const flag = (attribute) => player.getAttribute(attribute) === true;
  return journalLines({
    stage: questHandle.getStage(player),
    stamped: flag(S.STAMPED_ATTRIBUTE),
    asked: each((student) => Number(player.getAttribute(student.attribute)) > 0),
    learnt: each((student) => Exams.learnt(player, student.key)),
    opal: flag(S.OPAL_ASKED_ATTRIBUTE),
    invited: flag(S.EXPERT_LETTER_ATTRIBUTE),
    searched: flag(S.BRICKS_SEARCHED_ATTRIBUTE),
  });
}

function grantReward(player) {
  const { ItemIdentifiers, Skill } = S.shared.core;
  player.getSkillManager().addExperiences(Skill.MINING, MINING_XP);
  player.getSkillManager().addExperiences(Skill.HERBLORE, HERBLORE_XP);
  S.give(player, ItemIdentifiers.GOLD_BAR, GOLD_BARS);
  // Here and not in Terry's hand-in, so a completion from ::quest or a quest pack sends them too.
  S.syncVarbits(player);
}

function arceniaSpawns() {
  const id = S.shared.core.ItemIdentifiers.ARCENIA_ROOT;
  return ARCENIA_TILES.flatMap(([x, y]) => [y, y + TEMPLE_COPY_OFFSET].map((tileY) =>
    ({ id, location: { x, y: tileY, z: 0 }, amt: 1, respawn: ARCENIA_RESPAWN_TICKS })));
}

function handleLogin({ player }) {
  S.migrate(player);
  S.syncVarbits(player);
  require("../QuestRuntime").refreshQuestList(player);
}

/** One selector and one condition answer for the whole quest: its speakers are split across two units. */
function selectVariant(event) {
  return Exams.selectVariant(event) ?? Shafts.selectVariant(event);
}

function answerCondition(event) {
  // Historian Minas (1902, Varrock Museum), under "other sections ... Dig Site
  // find cleaning area", replies by the player's Dig Site exams (Transcript:
  // Historian Minas): not in the quest yet -> go and take them; in the quest
  // with level 3 not passed -> already working towards them; level 3 passed
  // -> help downstairs. The three conditions are exclusive in this order.
  if (event.npcId === 1902) {
    const stage = S.stageOf(event.player);
    if (event.text === "If the player has not passed the exams:") return stage < STAGE.STARTED;
    if (event.text === "If the player has not yet taken the exams during The Dig Site quest:") return stage >= STAGE.STARTED && stage < STAGE.EXAM_3;
    if (event.text === "If the player has passed the exams:") return stage >= STAGE.EXAM_3;
    return null;
  }
  return Exams.answerCondition(event) ?? Shafts.answerCondition(event);
}

module.exports = function registerDigSiteQuest(api) {
  const { registerQuest } = require("../QuestRuntime");
  const { Skill } = api.core;
  api.persistAttribute(S.VERSION_ATTRIBUTE, 0);
  api.persistAttribute(S.DELIVERED_ATTRIBUTE, false);
  S.init(api, registerQuest(api, {
    key: "the_dig_site",
    name: "The Dig Site",
    varpId: VARP_DIG_SITE,
    startedValue: STAGE.STARTED,
    completionValue: STAGE.COMPLETE,
    questPoints: 2,
    xpRewards: [
      { skillId: Skill.MINING.getIndex(), amount: MINING_XP, label: "Mining" },
      { skillId: Skill.HERBLORE.getIndex(), amount: HERBLORE_XP, label: "Herblore" },
    ],
    rewardItemLabel: "2 Gold Bars",
    // The scroll and its jingle: rsprox.com f363cd11 tick 4311 and 97746f92 tick 1222.
    scrollItemId: SCROLL_ITEM_ID,
    scrollItemZoom: SCROLL_ITEM_ZOOM,
    scrollItemPosition: SCROLL_ITEM_POSITION,
    completionJingleId: COMPLETION_JINGLE,
    completionJingleLengthMs: 6325,
    buildJournal,
    journalAsSent: true,
    onReward: grantReward,
  }));
  // A talk left behind: before the units' handlers, and after them for the lines they fill.
  for (const step of ["choice", "action"]) api.onCustomEvent(`npc-dialogue:${step}`, S.refuseStaleStep);
  api.onCustomEvent("npc-dialogue:menu", S.refuseStaleMenu);
  Exams.attach(api);
  Finds.attach(api);
  Shafts.attach(api);
  Chemicals.attach(api);
  ChatHeads.attach(api);
  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.registerDefinitionSource("ground_items", { name: "dig-site", load: arceniaSpawns });
  api.onPlayerLogin(handleLogin);
  api.onCustomEvent("npc-dialogue:line", S.holdLine);
  api.onCustomEvent("player:death-began", S.endTalkOnDeath);
};
