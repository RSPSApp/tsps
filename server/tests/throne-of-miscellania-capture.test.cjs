// Run after `yarn build`: node --test tests/throne-of-miscellania-capture.test.cjs
// Throne of Miscellania's steps on Princess Astrid's route, as rsprox.com recordings f239706f and d98bfe20 (rev 243) show them: what
// changes, and with which line. Real packets, a real player, the real map and every plugin.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const {
  h, each, send, widget, actor, begin, answer, step, play, varbit, slots, items, progress, TALKS, BIT, UP_TO, AFFECTION,
  AFFECTION_VARBIT, AUDIENCE, TRUSTED, ASTRID, COURT, FLOWERS, SHORTBOW, GOLD_RING, EMERALD_RING,
} = require("./helpers/throne-of-miscellania.cjs");
const { STAYS, chat, setupElse, replyWatched } = require("./helpers/throne-of-miscellania-exits.cjs");

before(setupElse);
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

const has = (f, itemId) => f.player.getInventory().getAmount(itemId);
const said = (f, words) => f.messages.filter(({ text }) => text === words).length;

/** f239706f 810-826, 937-954 and 1048-1077. Two of each in the pack: the clicked slot is the one emptied. */
for (const [gift, itemId, bits, id, gain, line, picks] of [
  ["flowers", FLOWERS, UP_TO.first, 94, 1, "Thank you! They're lovely!", ["Yes"]],
  ["bow", SHORTBOW, UP_TO.second, 95, 1, "Thank you! It's lovely!", ["Yes"]],
  ["ring", EMERALD_RING, UP_TO.kiss, TRUSTED, 6, "Oh, my dear, I thought you'd never ask!", ["Yes", "Yes"]],
]) {
  const talk = { ...ASTRID, stage: 10, bits, items: [GOLD_RING, itemId, itemId], use: 2, picks };
  test(`the ${gift} leaves the clicked slot as she says thank you`, async (t) => {
    const f = await begin(t, talk), affection = varbit(f, AFFECTION_VARBIT);
    const shown = await play(f, (f) => [slots(f).slice(0, 3), varbit(f, id), varbit(f, AFFECTION_VARBIT) - affection, said(f, `You give Princess Astrid the ${gift}.`)]);
    const index = shown.findIndex(({ text }) => text.startsWith(line));
    assert.ok(index > 0);
    shown.forEach(({ text, saw }, i) => assert.deepEqual(saw, i < index
      ? [[GOLD_RING, itemId, itemId], 0, 0, 0] : [[GOLD_RING, itemId, -1], 1, gain, 1], text));
  });

  test(`the ${gift} stays with a player who says No`, async (t) => {
    const f = await begin(t, { ...talk, picks: ["No"] }), affection = varbit(f, AFFECTION_VARBIT);
    await play(f);
    assert.deepEqual([slots(f).slice(0, 3), varbit(f, id), affection], [[GOLD_RING, itemId, itemId], 0, varbit(f, AFFECTION_VARBIT)]);
  });

  test(`the ${gift} gone from its slot before she says thank you counts for nothing, and the other one stays`, async (t) => {
    const f = await begin(t, talk), was = progress(f);
    while (f.picks.length || h.shown(f).who === "menu") await step(f);
    f.player.getInventory().deleteAtSlot(2, 1);
    await play(f);
    assert.deepEqual([progress(f), slots(f).slice(0, 3), said(f, `You give Princess Astrid the ${gift}.`)], [was, [GOLD_RING, itemId, -1], 0]);
    assert.equal(varbit(f, id), 0);
    assert.equal(h.shown(f), null);
  });
}

test("a ring given without a proposal is the clicked one too", async (t) => {
  const f = await begin(t, { ...ASTRID, stage: 10, bits: UP_TO.kiss, items: [GOLD_RING, EMERALD_RING], use: 1, picks: ["Yes", "No"] });
  await play(f);
  assert.deepEqual([slots(f).slice(0, 2), varbit(f, TRUSTED), f.player.getAttribute("throne-of-miscellania:married") ?? 0], [[GOLD_RING, -1], 1, 0]);
});

/** What is given in each talk, gone before each of its boxes is left: the talk ends by closing its own box alone. */
for (const [name, given] of [
  ["Astrid, the flowers", FLOWERS], ["Astrid, the bow", SHORTBOW], ["Astrid, the ring", GOLD_RING],
]) {
  test(`${name}: ended for want of the item, it leaves what opens as it closes`, async () => {
    const talk = TALKS[name], count = await each(async (t) => (await play(await begin(t, talk))).length);
    for (let i = 0; i < count; i++) await each(async (t) => {
      const f = await begin(t, talk), label = `box ${i + 1} of ${count}`;
      for (let n = 0; n < i; n++) if (!await step(f)) return;
      if (!has(f, given)) return; // given by now
      f.player.getInventory().deleteNumber(given, 1);
      const had = items(f), { opened, swept } = await replyWatched(f);
      h.ticks(f, 3);
      assert.deepEqual(swept, [], label);
      if (!opened) return;
      assert.deepEqual([chat(f), items(f)], [STAYS["another chatbox"], had], label);
    });
  });
}

/** f239706f 830 and 1038: the emote, its varbit and her answer on one tick. */
for (const [emote, slot, bits, id, answers] of [
  ["a dance", 12, UP_TO.flowers, 96, ["Impressive. I like someone who knows how to dance."]],
  ["a blown kiss", 17, UP_TO.third, 97, ["*giggle* My, aren't you the charmer?", "That's very sweet, darling."]],
]) {
  test(`she answers ${emote}`, async (t) => {
    const f = actor(t, { ...ASTRID, stage: 10, bits }), affection = varbit(f, AFFECTION_VARBIT);
    h.spawn(f, ASTRID.npc, ASTRID.by);
    await send(f, widget(216, 2, { slot }));
    const line = h.shown(f);
    assert.equal(line?.who, "Princess Astrid");
    assert.ok(answers.includes(line.text), line.text);
    assert.deepEqual([varbit(f, id), varbit(f, AFFECTION_VARBIT) - affection], [1, 1]);
    assert.equal((await play(f)).length, 1);
    const elsewhere = actor(t, { at: COURT, stage: 10, bits });
    await send(elsewhere, widget(216, 2, { slot }));
    assert.deepEqual([h.shown(elsewhere), varbit(elsewhere, id)], [null, 0]);
  });
}
