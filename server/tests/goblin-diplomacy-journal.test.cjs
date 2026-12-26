// Run after `yarn build`: node --test tests/goblin-diplomacy-journal.test.cjs
//
// Goblin Diplomacy's journal: the pages other-submissions/20261016T082141 sends with each mail colour carried
// (ticks 1677, 1721, 1765 and 1804), and the Wiki's (Transcript:Goblin_Diplomacy/Journal) for the same stages
// without that mail, read off the real openJournal's strings. The between-a-rock harness boots the real plugins.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const H = require("./between-a-rock-harness.cjs");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const ASKED = [
  "<col=000080>I spoke to <col=800000>General Wartface<col=000080> and <col=800000>General Bentnoze<col=000080> in <col=800000>Goblin",
  "<col=800000>Village<col=000080>. They've been trying to pick a new colour of armour for",
  "<col=000080>the goblins in the village, but have been unable to agree on a",
  "<col=000080>colour. I offered to help, so they asked me to bring them",
];
const ASKED_DONE = [
  "<str>I spoke to General Wartface and General Bentnoze in Goblin",
  "<str>Village. They were trying to pick a new colour of armour for the",
  "<str>goblins in the village, but were unable to agree on a colour. I",
  "<str>offered to help, so they asked me to bring them some Orange",
  "<str>Goblin Mail to try out.",
];
const ORANGE = [
  "<col=000080>I gave some <col=800000>Orange Goblin Mail<col=000080> to <col=800000>General Wartface<col=000080> and",
  "<col=000080><col=800000>General Bentnoze<col=000080>, but they didn't like it. They asked me to",
];
const ORANGE_DONE = [
  "<str>I gave some Orange Goblin Mail to General Wartface and",
  "<str>General Bentnoze, but they didn't like it. They asked me to",
  "<str>bring them some Blue Goblin Mail to try out instead.",
];
const BLUE = [
  "<col=000080>I gave some <col=800000>Blue Goblin Mail<col=000080> to <col=800000>General Wartface<col=000080> and <col=800000>General",
  "<col=800000>Bentnoze<col=000080>, but they didn't like it. They asked me to bring them",
  "<col=000080>some of their original <col=800000>Brown Goblin Mail<col=000080> to try out instead. I",
];
const BLUE_DONE = [
  "<str>I gave some Blue Goblin Mail to General Wartface and General",
  "<str>Bentnoze, but they didn't like it. They asked me to bring them",
  "<str>some of their original Brown Goblin Mail to try out instead.",
];
const COMPLETE = [
  ...ASKED_DONE, ...ORANGE_DONE, ...BLUE_DONE,
  "<str>I gave General Wartface and General Bentnoze some of their",
  "<str>original Brown Goblin Mail, and it turned out to be their",
  "<str>favourite. They're clearly not the smartest, but that's goblins",
  "<str>for you.",
  "",
  "<col=ff0000>QUEST COMPLETE!",
];
const quest = () => QuestRuntime.questNamed("Goblin Diplomacy");

before(async () => { await H.boot(); });
after(H.shutdown);

function journal(f) {
  const strings = [];
  const sender = f.player.getPacketSender();
  const original = sender.sendString.bind(sender);
  sender.sendString = (text, uid) => { if (uid >>> 16 === 119) strings.push(text); return original(text, uid); };
  QuestRuntime.openJournal(f.player, quest());
  sender.sendString = original;
  assert.equal(strings[0], "<col=7f0000>Goblin Diplomacy</col>");
  return strings.slice(1);
}

const take = (f, itemId) => f.player.getInventory().adds(itemId, 1);
const drop = (f, itemId) => f.player.getInventory().deleteNumber(itemId, 1);

test("with each colour carried, and completed, the journal is the recorded page", (t) => {
  const f = H.actor(t, { at: [2961, 3513, 0] });
  const ids = H.core.ItemIdentifiers;
  quest().setStage(f.player, 1);
  take(f, ids.ORANGE_GOBLIN_MAIL);
  assert.deepEqual(journal(f), [...ASKED,
    "<col=000080>some <col=800000>Orange Goblin Mail<col=000080> to try out. I should give them the",
    "<col=000080><col=800000>Orange Goblin Mail<col=000080> that I have."], "holding orange mail");
  quest().setStage(f.player, 3);
  take(f, ids.BLUE_GOBLIN_MAIL);
  assert.deepEqual(journal(f), [...ASKED_DONE, ...ORANGE,
    "<col=000080>bring them some <col=800000>Blue Goblin Mail<col=000080> to try out instead. I should",
    "<col=000080>give them the <col=800000>Blue Goblin Mail<col=000080> that I have."], "holding blue mail");
  quest().setStage(f.player, 4);
  take(f, ids.GOBLIN_MAIL);
  assert.deepEqual(journal(f), [...ASKED_DONE, ...ORANGE_DONE, ...BLUE,
    "<col=000080>should give them the <col=800000>Brown Goblin Mail<col=000080> that I have."], "holding brown mail");
  quest().setStage(f.player, 6);
  assert.deepEqual(journal(f), COMPLETE, "complete");
});

test("without the mail, the journal is the Wiki's page for that stage", (t) => {
  const f = H.actor(t, { at: [2961, 3513, 0] });
  const ids = H.core.ItemIdentifiers;
  quest().setStage(f.player, 1);
  assert.deepEqual(journal(f), [...ASKED,
    "<col=000080>some <col=800000>Orange Goblin Mail<col=000080> to try out. Perhaps they'll have an",
    "<col=000080>idea on how I can get some."], "started, nothing carried");
  quest().setStage(f.player, 3);
  assert.deepEqual(journal(f), [...ASKED_DONE, ...ORANGE,
    "<col=000080>bring them some <col=800000>Blue Goblin Mail<col=000080> to try out instead. <col=800000>Aggie<col=000080> in",
    "<col=000080><col=800000>Draynor Village<col=000080> can make some <col=800000>Dye<col=000080> for me to recolour <col=800000>Goblin",
    "<col=800000>Mail<col=000080> with. I should be able to find some <col=800000>Goblin Mail<col=000080> in crates",
    "<col=000080>around <col=800000>Goblin Village<col=000080>."], "orange rejected, no mail");
  take(f, ids.GOBLIN_MAIL);
  assert.deepEqual(journal(f), [...ASKED_DONE, ...ORANGE,
    "<col=000080>bring them some <col=800000>Blue Goblin Mail<col=000080> to try out instead. <col=800000>Aggie<col=000080> in",
    "<col=000080><col=800000>Draynor Village<col=000080> can make some <col=800000>Dye<col=000080> for me to recolour <col=800000>Goblin",
    "<col=800000>Mail<col=000080> with."], "orange rejected, plain mail carried");
  take(f, ids.BLUE_DYE);
  drop(f, ids.BLUE_GOBLIN_MAIL);
  assert.deepEqual(journal(f), [...ASKED_DONE, ...ORANGE,
    "<col=000080>bring them some <col=800000>Blue Goblin Mail<col=000080> to try out instead. I should",
    "<col=000080>use my <col=800000>Blue Dye<col=000080> to recolour some <col=800000>Goblin Mail<col=000080> and then give it",
    "<col=000080>to them."], "orange rejected, mail and blue dye carried");
  quest().setStage(f.player, 4);
  drop(f, ids.GOBLIN_MAIL);
  assert.deepEqual(journal(f), [...ASKED_DONE, ...ORANGE_DONE, ...BLUE,
    "<col=000080>should be able to find some <col=800000>Brown Goblin Mail<col=000080> in crates",
    "<col=000080>around <col=800000>Goblin Village<col=000080>."], "blue rejected, no brown mail");
});
