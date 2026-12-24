// Run after `yarn build`: node --test tests/tears-of-guthix-recorded.test.cjs
//
// What the client is sent in Tears of Guthix where the public recordings pin it (docs/quests/tears-of-guthix/README.md).
// Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, LUMBRIDGE, CHASM, BESIDE_JUNA, JUNA, at, send } = require("./helpers/tears-of-guthix-interrupts.cjs");

const INTRO = "tears-of-guthix:heard-intro", STORIES = "tears-of-guthix:stories", STORIES_VARBIT = 452;
const HER_STORY = "You tell me a story.", NEW_STORY = "Tell me a new story.";
let I;

before(async () => {
  h.key = "tears_of_guthix";
  await h.setup([[3225, 9517], [3252, 9516], LUMBRIDGE], { definitions: true });
  I = h.core.ItemIdentifiers;
});
after(h.teardown);

function actor(t, { stage = 1, tile = BESIDE_JUNA, items = [], told = 0 } = {}) {
  const f = h.actor(t, { stage, at: tile, done: [], items, attributes: { [INTRO]: true, [STORIES]: told, "account:onboarded": true } });
  f.player.setAttribute(h.QuestRuntime.QUEST_POINTS_ATTRIBUTE, 50);
  h.ticks(f, 2);
  f.calls.length = 0;
  return f;
}
const talk = (f, picks) => h.converse(f, () => h.clickObject(f, JUNA, [3252, 9516]), picks);
const stories = (f) => f.calls.filter(({ name, args }) => name === "sendVarbit" && args[0] === STORIES_VARBIT).map(({ args }) => args[1]);

// effb000732a746e581cd5cf6c8002369 tick 20358
test("her story of the light creatures sends varbit 452 as 3 as its first line is continued, and counts after the quest", async (t) => {
  const f = actor(t);
  await h.clickObject(f, JUNA, [3252, 9516]);
  await h.continueLine(f);
  await h.choose(f, "But I don't know how to reach the cave!");
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "I will tell you the story of the light-creatures.");
  assert.deepEqual(stories(f), [], "not before the player continues");
  await h.continueLine(f);
  assert.match(h.shown(f).text, /^Myriad and beautiful/);
  assert.deepEqual(stories(f), [3]);
  while (h.shown(f)) await h.continueLine(f);
  h.quest().setStage(f.player, 2);
  const lines = await talk(f, [HER_STORY]);
  assert.match(lines.at(-1), /Tell me about the Tears of Guthix\|Tell me about the light-creatures\|Tell me a new story\./);
});

test("ours: her stories after the quest send 2, 3 and 4, and a story asked for again sends nothing", async (t) => {
  const f = actor(t, { stage: 2 });
  await talk(f, [HER_STORY]);
  await talk(f, [HER_STORY, NEW_STORY]);
  await talk(f, [HER_STORY, NEW_STORY]);
  await talk(f, [HER_STORY, "Tell me about the light-creatures"]);
  assert.deepEqual(stories(f), [2, 3, 4]);
});

test("before the quest \"Tell me a new story.\" is refused and counts as none", async (t) => {
  const f = actor(t, { stage: 0 });
  const lines = await talk(f, [HER_STORY, NEW_STORY]);
  assert.ok(lines.some((line) => /I have already told you my story/.test(line)), lines.join("\n"));
  assert.deepEqual(stories(f), []);
  assert.equal(f.player.getAttribute(STORIES), 0);
});
