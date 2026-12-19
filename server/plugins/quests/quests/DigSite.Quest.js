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
 *
 * Not built: the training, level 1 and level 2 digs. Showing a certificate to the curator
 * takes it, and a level 3 certificate is a chocolate cake or a fruit blast.
 */
const S = require("../digsite/State.DigSite");
const Exams = require("../digsite/Exams.DigSite");
const Finds = require("../digsite/Finds.DigSite");
const Shafts = require("../digsite/Shafts.DigSite");
const Chemicals = require("../digsite/Chemicals.DigSite");

const { STAGE } = S;

const VARP_DIG_SITE = 131;
const GOLD_BARS = 2;
const MINING_XP = 15300;
const HERBLORE_XP = 2000;
const ARCENIA_RESPAWN_TICKS = 100; // Wiki: Arcenia root
/** Arcenia root in the walled-off temple and the opened one 64 tiles south (RSProx 232/03231, tick 363). */
const ARCENIA_TILES = [[3368, 9770], [3364, 9764], [3347, 9754], [3350, 9759]];
const TEMPLE_COPY_OFFSET = 64;

const done = (line) => `<str>${line}</str>`;

function examJournal(player, stage) {
  if (stage === STAGE.STARTED) {
    return player.getAttribute(S.STAMPED_ATTRIBUTE) === true
      ? ["The curator stamped my letter of recommendation.", "I should take it back to the <col=800000>Examiner</col>."]
      : ["The examiner gave me a letter of recommendation.",
        "I should get it stamped by the <col=800000>Curator</col> of Varrock's museum."];
  }
  const level = stage - STAGE.EXAM_1 + 1;
  return [
    ...(level > 1 ? [done(`I passed the level ${level - 1} Earth Sciences exam.`)] : []),
    `I should learn the answers from the <col=800000>students</col> at the Digsite and take the level ${level} exam.`,
  ];
}

function discoveryJournal(player, stage) {
  const passed = done("I passed all three Earth Sciences exams.");
  if (stage === STAGE.TALISMAN) {
    return player.getAttribute(S.EXPERT_LETTER_ATTRIBUTE) === true
      ? [passed, "Terry Balando gave me an invitation. I should give it to a <col=800000>Digsite workman</col>."]
      : [passed, "I should find something at a <col=800000>level 3 dig</col> to show <col=800000>Terry Balando</col>."];
  }
  const allowed = done("I have been allowed to use the private dig shafts.");
  if (stage === STAGE.SHAFTS) {
    return [passed, allowed, "There is something behind the <col=800000>bricks</col> underground. I need a way to move them."];
  }
  if (stage === STAGE.FUSE) {
    return [passed, allowed, "The compound is on the <col=800000>bricks</col>. I need to light it."];
  }
  return [passed, allowed, done("I blew the bricks apart."),
    "I should take the <col=800000>stone tablet</col> to <col=800000>Terry Balando</col>."];
}

function buildJournal(player, questHandle) {
  const stage = questHandle.getStage(player);
  if (stage >= STAGE.COMPLETE) {
    return [done("I passed the Dig Site examinations."), done("I uncovered an ancient altar beneath the Dig Site."),
      "", "<col=ff0000>QUEST COMPLETE!</col>"];
  }
  if (stage >= STAGE.TALISMAN) return discoveryJournal(player, stage);
  if (stage >= STAGE.STARTED) return examJournal(player, stage);
  return ["I can start this quest by talking to an <col=800000>Examiner</col> in the <col=800000>Exam Centre</col> south of the <col=800000>Digsite</col>."];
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
  return Exams.answerCondition(event) ?? Shafts.answerCondition(event);
}

module.exports = function registerDigSiteQuest(api) {
  const { registerQuest } = require("../QuestRuntime");
  const { ItemIdentifiers, Skill } = api.core;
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
    scrollItemId: ItemIdentifiers.ANCIENT_TALISMAN,
    buildJournal,
    onReward: grantReward,
  }));
  Exams.attach(api);
  Finds.attach(api);
  Shafts.attach(api);
  Chemicals.attach(api);
  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.registerDefinitionSource("ground_items", { name: "dig-site", load: arceniaSpawns });
  api.onPlayerLogin(handleLogin);
};
