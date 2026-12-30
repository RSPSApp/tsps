// Run after `yarn build`: node --test tests/g17-after-talks-iz.test.cjs
//
// I-Z after-talk slice through real dispatch (full plugin set, real packets):
// Jessamine's one-time talk after The Final Dawn (once only, ahead of her
// Perilous Moons post-quest talk when both quests are complete), Worm Tongue's
// introduction then short menu at the Colossal Wyrm course (including his
// lap-report answers from the agility lap counts), and Jethick's mourners-gone
// greeting in West Ardougne once he is back in town after Song of the Elves
// (his Rehnison basement form keeps the resistance talks). Evidence: OSRS Wiki
// transcripts (Jessamine, Worm Tongue, Jethick); lap counts via the
// `agility:lap-count` event.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "nature_spirit";
before(async () => { await h.setup([[1440, 9639], [1639, 2922], [2540, 3305], [2542, 9744]]); });
after(() => h.teardown());

const talkLines = async (f, npc, picks = []) => h.converse(f, () => h.talk(f, npc), picks);
const has = (lines, fragment) => lines.some((line) => line.includes(fragment));
const atStage = (t, key, stage, at, done = []) => {
  const saved = h.key; h.key = key;
  const f = h.actor(t, { at, done, stage });
  h.key = saved;
  return f;
};

test("Jessamine's strange-pair talk plays once ahead of her Perilous Moons post-quest talk", async (t) => {
  const fresh = h.actor(t, { at: [1440, 9640, 1], done: [] });
  const freshLines = await talkLines(fresh, h.spawn(fresh, 12862, [1440, 9639, 1]));
  assert.ok(!has(freshLines, "pair of strange people"), JSON.stringify(freshLines));

  // Both quests complete (Perilous Moons is required for The Final Dawn): the
  // one-time greeting comes first, then the ordinary post-quest talk.
  const both = h.actor(t, { at: [1440, 9640, 1], done: ["perilous_moons", "the_final_dawn"] });
  const npc = h.spawn(both, 12862, [1440, 9639, 1]);
  const firstLines = await talkLines(both, npc);
  assert.ok(has(firstLines, "pair of strange people"), JSON.stringify(firstLines));
  const secondLines = await talkLines(both, npc);
  assert.ok(!has(secondLines, "pair of strange people"), JSON.stringify(secondLines));
  assert.ok(has(secondLines, "Made any more discoveries"), JSON.stringify(secondLines));

  // Returning after the greeting (the met flag saved): straight to the ordinary talk.
  const returning = h.actor(t, {
    at: [1440, 9640, 1],
    done: ["perilous_moons", "the_final_dawn"],
    attributes: { "quest.the_final_dawn.jessamine-met": true },
  });
  const returnLines = await talkLines(returning, h.spawn(returning, 12862, [1440, 9639, 1]));
  assert.ok(!has(returnLines, "pair of strange people"), JSON.stringify(returnLines));
  assert.ok(has(returnLines, "Made any more discoveries"), JSON.stringify(returnLines));
});

test("Worm Tongue introduces himself once, then offers the short menu with true lap counts", async (t) => {
  const f = h.actor(t, { at: [1639, 2923, 0], done: [] });
  const npc = h.spawn(f, 13982, [1639, 2922, 0]);
  const firstLines = await talkLines(f, npc);
  assert.ok(has(firstLines, "mission of preservation"), JSON.stringify(firstLines));

  const zeroBasic = await talkLines(f, npc, ["How am I doing so far?", "Colossal Wyrm Basic Course."]);
  assert.ok(has(zeroBasic, "You haven't completed any laps of the basic agility course yet."), JSON.stringify(zeroBasic));
  assert.ok(!zeroBasic.some((line) => line.includes("global")), JSON.stringify(zeroBasic));

  const zeroAdv = await talkLines(f, npc, ["How am I doing so far?", "Colossal Wyrm Advanced Course."]);
  assert.ok(has(zeroAdv, "You haven't completed any laps of the advanced agility course yet."), JSON.stringify(zeroAdv));
  assert.ok(!zeroAdv.some((line) => line.includes("global")), JSON.stringify(zeroAdv));

  const veteran = h.actor(t, {
    at: [1639, 2923, 0],
    done: [],
    attributes: { "agility.laps": { "wyrm-basic": 3, "wyrm-advanced": 2 }, "colossal-wyrm-agility:worm-tongue-met": true },
  });
  const vnpc = h.spawn(veteran, 13982, [1639, 2922, 0]);
  const basicLines = await talkLines(veteran, vnpc, ["How am I doing so far?", "Colossal Wyrm Basic Course."]);
  assert.ok(has(basicLines, "completed 3 laps of the basic agility course"), JSON.stringify(basicLines));
  const advLines = await talkLines(veteran, vnpc, ["How am I doing so far?", "Colossal Wyrm Advanced Course."]);
  assert.ok(has(advLines, "completed 2 laps of the advanced agility course"), JSON.stringify(advLines));
  assert.ok(!advLines.some((line) => line.includes("global")), JSON.stringify(advLines));
});

test("Jethick greets the player as a friend in town after the mourners, never in the basement", async (t) => {
  const early = atStage(t, "song_of_the_elves", 30, [2540, 3306, 0]); // chapter 2
  const earlyLines = await talkLines(early, h.spawn(early, 5312, [2540, 3305, 0]));
  assert.ok(!has(earlyLines, "Good to see you friend"), JSON.stringify(earlyLines));

  // Town form (5312 -> 8974) at chapter 8, Plague City complete too.
  const mid = atStage(t, "song_of_the_elves", 90, [2540, 3306, 0], ["plague_city"]);
  const midLines = await talkLines(mid, h.spawn(mid, 5312, [2540, 3305, 0]));
  assert.ok(has(midLines, "Good to see you friend"), JSON.stringify(midLines));
  assert.ok(has(midLines, "now the mourners have gone"), JSON.stringify(midLines));

  const done = h.actor(t, { at: [2540, 3306, 0], done: ["plague_city", "song_of_the_elves"] });
  const doneLines = await talkLines(done, h.spawn(done, 5312, [2540, 3305, 0]));
  assert.ok(has(doneLines, "Good to see you friend"), JSON.stringify(doneLines));

  // The Rehnison basement form (3983 -> 8806) keeps the resistance talks at every stage.
  for (const stage of [50, 60, 70]) {
    const base = atStage(t, "song_of_the_elves", stage, [2542, 9745, 0], ["plague_city"]);
    const lines = await talkLines(base, h.spawn(base, 3983, [2542, 9744, 0]));
    assert.ok(!has(lines, "Good to see you friend"), `stage ${stage}: ${JSON.stringify(lines)}`);
    assert.ok(!has(lines, "now the mourners have gone"), `stage ${stage}: ${JSON.stringify(lines)}`);
  }
});
