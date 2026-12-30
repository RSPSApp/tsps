// Run after `yarn build`: node --test tests/g17-after-talks-iz.test.cjs
//
// I-Z after-talk slice through real dispatch (full plugin set, real packets):
// Jessamine's one-time talk after The Final Dawn (once only), Worm Tongue's
// introduction then short menu at the Colossal Wyrm course, and Jethick greeting
// the player as a friend once he is back in Lletya after Song of the Elves drives
// the mourners out (his Lletya form is hidden during chapters 4-6). Evidence: OSRS Wiki transcripts (Jessamine, Worm Tongue, Jethick).
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "nature_spirit";
before(async () => { await h.setup([[1440, 9639], [1639, 2922], [2540, 3305]]); });
after(() => h.teardown());

const talkLines = async (f, npc, picks = []) => h.converse(f, () => h.talk(f, npc), picks);
const has = (lines, fragment) => lines.some((line) => line.includes(fragment));
const atStage = (t, key, stage, at) => {
  const saved = h.key; h.key = key;
  const f = h.actor(t, { at, done: [], stage });
  h.key = saved;
  return f;
};

test("Jessamine's strange-pair talk plays once after The Final Dawn", async (t) => {
  const fresh = h.actor(t, { at: [1440, 9640, 1], done: [] });
  const freshLines = await talkLines(fresh, h.spawn(fresh, 12862, [1440, 9639, 1]));
  assert.ok(!has(freshLines, "pair of strange people"), JSON.stringify(freshLines));

  const done = h.actor(t, { at: [1440, 9640, 1], done: ["the_final_dawn"] });
  const npc = h.spawn(done, 12862, [1440, 9639, 1]);
  const firstLines = await talkLines(done, npc);
  assert.ok(has(firstLines, "pair of strange people"), JSON.stringify(firstLines));

  const secondLines = await talkLines(done, npc);
  assert.ok(!has(secondLines, "pair of strange people"), JSON.stringify(secondLines));
  assert.ok(has(secondLines, "Made any more discoveries"), JSON.stringify(secondLines));
});

test("Worm Tongue introduces himself once, then offers the short menu", async (t) => {
  const f = h.actor(t, { at: [1639, 2923, 0], done: [] });
  const npc = h.spawn(f, 13982, [1639, 2922, 0]);
  const firstLines = await talkLines(f, npc);
  assert.ok(has(firstLines, "mission of preservation"), JSON.stringify(firstLines));

  const secondLines = await talkLines(f, npc, ["I'd better get going."]);
  assert.ok(!has(secondLines, "mission of preservation"), JSON.stringify(secondLines));
  assert.ok(has(secondLines, "short-tongued friend"), JSON.stringify(secondLines));
});

test("Jethick greets the player as a friend from the insurrection chapter on", async (t) => {
  const early = atStage(t, "song_of_the_elves", 30, [2540, 3306, 0]); // chapter 2
  const earlyLines = await talkLines(early, h.spawn(early, 5312, [2540, 3305, 0]));
  assert.ok(!has(earlyLines, "Good to see you friend"), JSON.stringify(earlyLines));

  // Chapters 4-6 have him away in West Ardougne (his Lletya form is hidden then);
  // from chapter 8 (stage 90) he is back in Lletya and greets the player as a friend.
  const mid = atStage(t, "song_of_the_elves", 90, [2540, 3306, 0]); // chapter 8
  const midLines = await talkLines(mid, h.spawn(mid, 5312, [2540, 3305, 0]));
  assert.ok(has(midLines, "Good to see you friend"), JSON.stringify(midLines));
  assert.ok(has(midLines, "now the mourners have gone"), JSON.stringify(midLines));

  const done = h.actor(t, { at: [2540, 3306, 0], done: ["song_of_the_elves"] });
  const doneLines = await talkLines(done, h.spawn(done, 5312, [2540, 3305, 0]));
  assert.ok(has(doneLines, "Good to see you friend"), JSON.stringify(doneLines));
});
