// Run after `yarn build`: node --test tests/throne-of-miscellania-capture.test.cjs
// Throne of Miscellania's steps on Princess Astrid's route, as rsprox.com recordings f239706f and d98bfe20 (rev 243) show them: what
// changes, and with which line. Real packets, a real player, the real map and every plugin.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const {
  h, setup, begin, play, varbit, TALKS, AUDIENCE,
} = require("./helpers/throne-of-miscellania.cjs");

before(setup);
after(() => h.teardown());

test("the quest starts as the heir is chosen, not with Yes", async (t) => {
  const f = await begin(t, TALKS["Vargas, the start"]), shown = await play(f, (f) => h.stage(f));
  const at = (words) => shown.find(({ text }) => text.startsWith(words)).saw;
  assert.deepEqual([at("If I may be so bold"), at("So tell me!"), at("I would like to choose Princess Astrid.")], [0, 0, 10]);
  assert.equal(f.player.getAttribute("throne-of-miscellania:partner"), 0);
});

test("the prince chosen starts it too, and a player short of a quest starts nothing", async (t) => {
  const prince = "I want to earn Prince Brand's approval.";
  const f = await begin(t, { ...TALKS["Vargas, the start"], picks: ["Yes.", prince] });
  await play(f);
  assert.deepEqual([h.stage(f), f.player.getAttribute("throne-of-miscellania:partner")], [10, 1]);
  for (const done of [["heroes_quest"], ["fremennik_trials"]]) {
    const short = await begin(t, { ...TALKS["Vargas, the start"], done });
    await play(short);
    assert.equal(h.stage(short), 0, `with only ${done}`);
  }
});

test("the guard's audience comes as the player names the Heroes' Guild", async (t) => {
  const f = await begin(t, TALKS["the guard"]), shown = await play(f, (f) => varbit(f, AUDIENCE));
  assert.deepEqual(shown.map(({ saw }) => saw), [0, 0, 0, 1, 1]);
  const stranger = await begin(t, { ...TALKS["the guard"], done: ["fremennik_trials"] });
  await play(stranger);
  assert.equal(varbit(stranger, AUDIENCE), 0);
});
