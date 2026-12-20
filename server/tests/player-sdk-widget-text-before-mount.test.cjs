// Run after `yarn build`: node --test tests/player-sdk-widget-text-before-mount.test.cjs
// Text the server sends to an interface just before it mounts it stays readable once it is open, as in
// the client: if_settext loads the group, opening it does not reload it, only closing it unloads it
// (client/widgets/WidgetManager.ts closeSubInterface). The diary journal is written that way (rsprox
// capture, Journal.AchievementDiaries.js), so a player reads which tasks are done there.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const { BY_KEY } = require("../plugins/achievements/diaries/Data.AchievementDiaries");
const Progress = require("../plugins/achievements/diaries/Progress.AchievementDiaries");

const DIARY_TAB = (259 << 16) | 2;
const JOURNAL = 741;
const line = (i) => (JOURNAL << 16) | (4 + i);
const JOURNAL_LINES_VARP = 334; // pagepos: how many lines the client is told the journal has
const Journal = require("../plugins/achievements/diaries/Journal.AchievementDiaries");
// The journal as a player reads it: as many lines as the client is told it has.
const readJournal = (sdk) => Array.from({ length: sdk.client.read.getVarp(JOURNAL_LINES_VARP) ?? 0 }, (_, i) => sdk.client.read.getWidgetText(line(i)));

test("the diary journal's lines, sent before it opens, are readable and show the done task struck through", async (t) => {
  const s = await scenario(t, { at: [3222, 3218, 0] });
  const lumbridge = BY_KEY.get ? BY_KEY.get("lumbridge") : BY_KEY.lumbridge;
  const task = lumbridge.tiers.easy.tasks[0];
  Progress.completeTask(s.player, lumbridge, task.key, { silent: true });

  s.sdk.client.write.clickComponentWithOption(DIARY_TAB, 1, lumbridge.index, -1);
  await s.ticks(2);

  assert.equal(s.sdk.client.read.isInterfaceOpen(JOURNAL), true, "the journal opened");
  assert.match(s.sdk.client.read.getWidgetText((JOURNAL << 16) | 2) ?? "", /Achievement Diary - Lumbridge/);
  const lines = readJournal(s.sdk);
  assert.deepEqual(lines, Journal.journalLines(s.player, lumbridge), "every line the server wrote, read up to the count the client is given");
  const struck = lines.filter((l) => l.startsWith("<str>")).map((l) => l.slice(5)).filter(Boolean);
  assert.deepEqual(struck, task.lines, "only the done task is struck through");

  // Another diary clicked while the journal is open: the server writes its lines and opens 741 again in place, with no close. The client
  // keeps the group loaded, so the new title and lines are read.
  const varrock = BY_KEY.get ? BY_KEY.get("varrock") : BY_KEY.varrock;
  s.sdk.client.write.clickComponentWithOption(DIARY_TAB, 1, varrock.index, -1);
  await s.ticks(2);
  assert.equal(s.sdk.client.read.isInterfaceOpen(JOURNAL), true);
  assert.match(s.sdk.client.read.getWidgetText((JOURNAL << 16) | 2) ?? "", /Achievement Diary - Varrock/, "reopened in place, the new title is read");
  assert.deepEqual(readJournal(s.sdk), Journal.journalLines(s.player, varrock), "and its lines");

  // Longer to shorter in place (Ardougne, then Fremennik): the lines past Fremennik's count still hold Ardougne's text, as sent, but the
  // count the client is given ends before them, so none of Ardougne's is read.
  const ardougne = BY_KEY.get ? BY_KEY.get("ardougne") : BY_KEY.ardougne;
  const fremennik = BY_KEY.get ? BY_KEY.get("fremennik") : BY_KEY.fremennik;
  s.sdk.client.write.clickComponentWithOption(DIARY_TAB, 1, ardougne.index, -1);
  await s.ticks(2);
  const ardougneLines = Journal.journalLines(s.player, ardougne);
  s.sdk.client.write.clickComponentWithOption(DIARY_TAB, 1, fremennik.index, -1);
  await s.ticks(2);
  const fremennikLines = Journal.journalLines(s.player, fremennik);
  assert.ok(ardougneLines.length > fremennikLines.length, "the test needs a longer diary before a shorter one");
  assert.match(s.sdk.client.read.getWidgetText((JOURNAL << 16) | 2) ?? "", /Achievement Diary - Fremennik/);
  assert.equal(s.sdk.client.read.getVarp(JOURNAL_LINES_VARP), fremennikLines.length);
  assert.deepEqual(readJournal(s.sdk), fremennikLines, "exactly Fremennik's lines, none of Ardougne's");

  // Closing unloads it, as the client does.
  s.sdk.client.write.clickComponent((JOURNAL << 16) | 205, 1);
  await s.ticks(2);
  assert.equal(s.sdk.client.read.getWidgetText(line(0)), null, "closed, its text is gone");
});
