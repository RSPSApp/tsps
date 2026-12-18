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

test("the diary journal's lines, sent before it opens, are readable and show the done task struck through", async (t) => {
  const s = await scenario(t, { at: [3222, 3218, 0] });
  const lumbridge = BY_KEY.get ? BY_KEY.get("lumbridge") : BY_KEY.lumbridge;
  const task = lumbridge.tiers.easy.tasks[0];
  Progress.completeTask(s.player, lumbridge, task.key, { silent: true });

  s.sdk.write.clickComponentWithOption(DIARY_TAB, 1, lumbridge.index, -1);
  await s.ticks(2);

  assert.equal(s.sdk.read.isInterfaceOpen(JOURNAL), true, "the journal opened");
  assert.match(s.sdk.read.getWidgetText((JOURNAL << 16) | 2) ?? "", /Achievement Diary - Lumbridge/);
  const lines = [];
  for (let i = 0; s.sdk.read.getWidgetText(line(i)) != null; i++) lines.push(s.sdk.read.getWidgetText(line(i)));
  assert.ok(lines.length > 40, `every line of the journal is readable (got ${lines.length})`);
  const struck = lines.filter((l) => l.startsWith("<str>")).map((l) => l.slice(5)).filter(Boolean);
  assert.deepEqual(struck, task.lines, "only the done task is struck through");

  // Another diary clicked while the journal is open: the server writes its lines and opens 741 again in place, with no close. The client
  // keeps the group loaded, so the new title and lines are read.
  const varrock = BY_KEY.get ? BY_KEY.get("varrock") : BY_KEY.varrock;
  s.sdk.write.clickComponentWithOption(DIARY_TAB, 1, varrock.index, -1);
  await s.ticks(2);
  assert.equal(s.sdk.read.isInterfaceOpen(JOURNAL), true);
  assert.match(s.sdk.read.getWidgetText((JOURNAL << 16) | 2) ?? "", /Achievement Diary - Varrock/, "reopened in place, the new title is read");
  assert.ok(s.sdk.read.getWidgetText(line(0)), "and its lines");

  // Closing unloads it, as the client does.
  s.sdk.write.clickComponent((JOURNAL << 16) | 205, 1);
  await s.ticks(2);
  assert.equal(s.sdk.read.getWidgetText(line(0)), null, "closed, its text is gone");
});
