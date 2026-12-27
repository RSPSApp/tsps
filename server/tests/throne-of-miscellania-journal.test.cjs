// Run after `yarn build`: node --test tests/throne-of-miscellania-journal.test.cjs
//
// Throne of Miscellania's journal as live sends it (Leagues V world recordings), read off the real openJournal's
// strings: at stage 90 after courting Princess Astrid as rsprox 227/91 sends it (the journal opened at ticks 19162 and
// 19825, the same page both times), and at stage 50 as rsprox 227/910365 tick 5838 and 227/910508 tick 1120 send it
// (lines as quoted by the review of PR #10879; those two recordings are not in our local copy). The between-a-rock
// harness boots the real plugins, cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const H = require("./between-a-rock-harness.cjs");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const DONE = [
  "<str>I offered to become the new ruler of Miscellania.",
  "<str>I talked to Queen Sigrid.",
  "<str>She wants King Vargas to recognise Etceteria as a sovereign",
  "<str>nation. I talked to King Vargas.",
  "<str>King Vargas will recognise Etceteria if it changes its national",
  "<str>anthem. I talked to Queen Sigrid.",
  "<str>Prince Brand composed an anthem, but it's not very good.",
  "<str>Advisor Ghrim made a better version.",
  "<str>Queen Sigrid gave me the treaty for the King to sign.",
  "",
  "<str>I gave the King the treaty.",
  "<str>I gave the King the giant pen, and he signed the treaty.",
];
const SUPPORT = ["", "<col=000080>I need to get the <col=800000>support <col=000080>of the population."];
const PRINCESS = ["", "<str>The Princess agreed to me becoming steward of the realm."];

const quest = () => QuestRuntime.questNamed("Throne of Miscellania");

before(async () => { await H.boot(); });
after(H.shutdown);

function journal(f) {
  const strings = [];
  const sender = f.player.getPacketSender();
  const original = sender.sendString.bind(sender);
  sender.sendString = (text, uid) => { if (uid >>> 16 === 119) strings.push(text); return original(text, uid); };
  QuestRuntime.openJournal(f.player, quest());
  sender.sendString = original;
  assert.equal(strings[0], "<col=7f0000>Throne of Miscellania</col>");
  return strings.slice(1);
}

test("stage 90 with Princess Astrid courted sends the recorded page", (t) => {
  const f = H.actor(t, { at: [2504, 3860, 1] });
  f.player.setAttribute("throne-of-miscellania:partner", 0);
  quest().setStage(f.player, 90);
  assert.deepEqual(journal(f), [...DONE, ...SUPPORT, ...PRINCESS]);
});

test("the completed page strikes the recorded parts and adds no support line", (t) => {
  const f = H.actor(t, { at: [2504, 3860, 1] });
  f.player.setAttribute("throne-of-miscellania:partner", 0);
  quest().setStage(f.player, 100);
  assert.deepEqual(journal(f), [...DONE, ...PRINCESS, "", "<col=ff0000>QUEST COMPLETE!"]);
});

test("stage 50 with Princess Astrid courted sends the recorded awful-anthem page", (t) => {
  const f = H.actor(t, { at: [2504, 3860, 1] });
  f.player.setAttribute("throne-of-miscellania:partner", 0);
  quest().setStage(f.player, 50);
  assert.deepEqual(journal(f), [...DONE.slice(0, 7), "", "<col=000080>Maybe I should find someone to correct it.", ...PRINCESS]);
});

test("stage 50 with Prince Brand courted leaves out the Princess's line", (t) => {
  const f = H.actor(t, { at: [2504, 3860, 1] });
  f.player.setAttribute("throne-of-miscellania:partner", 1);
  quest().setStage(f.player, 50);
  assert.deepEqual(journal(f), [...DONE.slice(0, 7), "", "<col=000080>Maybe I should find someone to correct it."]);
});
