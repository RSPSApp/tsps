// Run after `yarn build`: node --test tests/throne-of-miscellania-capture.test.cjs
// Throne of Miscellania's steps on Princess Astrid's route, as rsprox.com recordings f239706f and d98bfe20 (rev 243) show them: what
// changes, and with which line. Real packets, a real player, the real map and every plugin.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const {
  h, setup, begin, answer, step, play, varbit, progress, TALKS, BIT, UP_TO, AFFECTION, AFFECTION_VARBIT, AUDIENCE, ASTRID,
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

/** f239706f: her topics, each with its answer, the reply that counts and the varbit it sets there. The saved bit is ours. */
const TOPICS = [
  [UP_TO.met, 0, "Archery is a noble art!", "I'm so glad you agree!", 85],
  [UP_TO.met, 1, "Hahahaha!", "How do you know I wouldn't hit you as well?", 86],
  [UP_TO.met, 2, "He's been very helpful.", "Yes, my father made a wise decision when he chose him to be his advisor.", 87],
  [UP_TO.formal, 5, "That sounds like a good idea.", "Thank you.", 89],
  [UP_TO.formal, 6, "What happened next?", "He realised that neither of us have an army.", 90],
  [UP_TO.formal, 7, "I'm quite fond of it myself.", "It's good to know someone who shares my interests.", 88],
  [UP_TO.afterBow, 10, "It's a lovely little country.", "I'm glad you like it.", 93],
  [UP_TO.afterBow, 11, "And what a great bard he makes!", "Haha! Oh yes, quite the bard, he is.", 91],
  [UP_TO.afterBow, 12, "I suppose you don't have much opportunity to.", "Exactly! Perhaps you could take me with you sometime, dear.", 92],
];
const SET = (bit) => (bit < 3 ? BIT.S1 : bit < 8 ? BIT.S2 : BIT.S3);
/** Her talk with only the topic of `bit` left of its set. */
const topic = (had, bit, picks) => ({ ...ASTRID, stage: 10, bits: had | (SET(bit) & ~(1 << bit)), picks });

for (const [had, bit, answer, reply, id] of TOPICS) {
  test(`"${answer}" counts with her reply, as varbit ${id}`, async (t) => {
    const f = await begin(t, topic(had, bit, [answer])), affection = varbit(f, AFFECTION_VARBIT);
    const shown = await play(f, (f) => [varbit(f, id), varbit(f, AFFECTION_VARBIT) - affection]);
    const index = shown.findIndex(({ text }) => text === reply);
    assert.ok(index > 0);
    shown.forEach(({ text, saw }, i) => assert.deepEqual(saw, i < index ? [0, 0] : [1, 1], text));
  });

  test(`"${answer}" is one of four options, the last a joke`, async (t) => {
    const f = await begin(t, topic(had, bit, [])), menu = (await play(f)).at(-1), options = menu.text.split("|");
    assert.equal(menu.title, "Select an option");
    assert.equal(options.length, 4);
    assert.ok(options.slice(0, 3).includes(answer));
    assert.ok(!menu.text.includes("[Random option]"));
    const was = progress(f);
    f.picks = [options[3]];
    const said = await play(f);
    assert.deepEqual(said.slice(1).map(({ who, text }) => [who, text]), [["PLAYER", options[3]], ["Princess Astrid", "...What?"]]);
    assert.deepEqual(progress(f), was, "a joke counts for nothing");
  });
}

test("the answers and the jokes come in any order", async (t) => {
  const random = Math.random, firsts = new Set(), jokes = new Set();
  t.after(() => { Math.random = random; });
  for (const roll of [0, 0.4, 0.99]) {
    const f = await begin(t, topic(UP_TO.met, 0, []));
    await step(f);
    Math.random = () => roll;
    await step(f);
    Math.random = random;
    const options = h.shown(f).text.split("|");
    firsts.add(options[0]);
    jokes.add(options[3]);
  }
  assert.ok(firsts.size > 1);
  assert.equal(jokes.size, 3);
});

test("a wrong answer counts for nothing", async (t) => {
  const f = await begin(t, topic(UP_TO.met, 0, ["Archers are all cowards!"])), was = progress(f);
  await play(f);
  assert.deepEqual(progress(f), was);
});

test("her introduction, the formal one and her fondness count with their recorded lines", async (t) => {
  for (const [bits, line, before, after] of [
    [0, "That is true. However,", 0, 10], [UP_TO.dance, "Very well, Princess.", 15, 20], [UP_TO.bow, "Not yet, my dear;", 24, 30],
  ]) {
    const f = await begin(t, { ...ASTRID, stage: 10, bits, attributes: { [AFFECTION]: before }, picks: [] });
    const shown = await play(f, (f) => f.player.getAttribute(AFFECTION)), index = shown.findIndex(({ text }) => text.startsWith(line));
    assert.ok(index > 0);
    shown.forEach(({ text, saw }, i) => assert.equal(saw, i < index ? before : after, text));
    assert.equal(varbit(f, AFFECTION_VARBIT), after);
  }
});
