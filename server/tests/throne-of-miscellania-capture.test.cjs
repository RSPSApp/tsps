// Run after `yarn build`: node --test tests/throne-of-miscellania-capture.test.cjs
// Throne of Miscellania's steps on Princess Astrid's route, as rsprox.com recordings f239706f and d98bfe20 (rev 243) show them: what
// changes, and with which line. Real packets, a real player, the real map and every plugin.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const {
  h, AWAY, CLICKS, queuedLogout, each, send, widget, actor, start, begin, answer, step, play, shownStage, varbit, slots, items, progress, TALKS, MORE_TALKS, BIT, UP_TO, AFFECTION, NATIVE_APPROVAL,
  APPROVAL, AFFECTION_VARBIT, AUDIENCE, TRUSTED, ASTRID, COURT, FLOWERS, SHORTBOW, GOLD_RING, EMERALD_RING, IRON_BAR,
  LOBSTER, AWFUL_ANTHEM, GOOD_ANTHEM, TREATY, NIB, PEN,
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
  ["Ghrim, the anthem", AWFUL_ANTHEM], ["Sigrid, the good anthem", GOOD_ANTHEM], ["Vargas, the treaty", TREATY], ["Derrik, the nib", IRON_BAR], ["Vargas, the pen", PEN],
]) {
  test(`${name}: ended for want of the item, it leaves what opens as it closes`, async () => {
    const talk = TALKS[name], count = await each(async (t) => (await play(await begin(t, talk))).length);
    for (let i = 0; i < count; i++) await each(async (t) => {
      const f = await begin(t, talk), label = `box ${i + 1} of ${count}`;
      for (let n = 0; n < i; n++) if (!await step(f)) return;
      const { stage } = progress(f);
      if (!has(f, given)) return; // given by now
      f.player.getInventory().deleteNumber(given, 1);
      const had = items(f), { opened, swept } = await replyWatched(f);
      h.ticks(f, 3);
      assert.deepEqual(swept, [], label);
      if (!opened) return;
      assert.deepEqual([chat(f), items(f), h.stage(f), shownStage(f)], [STAYS["another chatbox"], had, stage, stage], label);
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

/** f239706f 1068 to 1722: the heir won leaves the stage at 10, and each of these talks moves it on by one step. */
test("from the heir won to the awful anthem: Sigrid 20, the king 30, Sigrid 40, Brand 50", async (t) => {
  const f = await begin(t, MORE_TALKS["Sigrid, for peace"]), stages = [];
  assert.equal(varbit(f, TRUSTED), 1);
  for (const [name, words] of [
    ["Sigrid, for peace", "peace"], ["Vargas, her terms", "recogni"], ["Sigrid, the old anthem", "anthem"], ["Brand, a new anthem", "anthem"],
  ]) {
    if (stages.length) {
      f.player.moveTo(new h.core.Location(...MORE_TALKS[name].at));
      h.ticks(f, 3);
      await start(f, MORE_TALKS[name]);
    }
    const shown = await play(f);
    assert.ok(shown.some(({ text }) => text.includes(words)), `${name}: ${shown.map(({ text }) => text).join(" / ")}`);
    f.player.getPacketSender().sendInterfaceRemoval();
    h.tick(f);
    stages.push(h.stage(f));
  }
  assert.deepEqual(stages, [20, 30, 40, 50]);
  assert.equal(has(f, AWFUL_ANTHEM), 1);
});

const COPY = "Here's a copy, you can keep it";
/** f239706f 1722: the awful anthem and stage 50 come with Prince Brand's line, not as his talk opens. */
test("Brand, a new anthem: the anthem and the stage come with his line, and leaving before it gives neither", async (t) => {
  const talk = MORE_TALKS["Brand, a new anthem"], look = (f) => [h.stage(f), has(f, AWFUL_ANTHEM)];
  const f = await begin(t, talk), shown = await play(f, look), index = shown.findIndex(({ text }) => text.includes(COPY));
  assert.ok(index > 0);
  shown.forEach(({ text, saw }, i) => assert.deepEqual(saw, i < index ? [40, 0] : [50, 1], text));
  for (let i = 0; i < index; i++) await each(async (t) => {
    const f = await begin(t, talk);
    for (let n = 0; n < i; n++) await step(f);
    f.player.getPacketSender().sendInterfaceRemoval();
    h.ticks(f, 5);
    assert.deepEqual(look(f), [40, 0], `left at box ${i + 1}`);
  });
});

test("Brand writes a lost copy again at stage 50", async (t) => {
  const f = await begin(t, { ...MORE_TALKS["Brand, a new anthem"], stage: 50 });
  await play(f);
  assert.deepEqual([h.stage(f), has(f, AWFUL_ANTHEM)], [50, 1]);
});

/** f239706f 2160 and 2257: the change comes with its line. */
for (const [name, line, given, received, stages] of [
  ["Derrik, the nib", "Here you go! One giant pen nib!", IRON_BAR, NIB, [80, 80]],
  ["Vargas, the pen", "Excellent! And now, with a flourish", PEN, null, [80, 90]],
]) {
  test(`${name}: it changes hands with "${line}"`, async (t) => {
    const f = await begin(t, TALKS[name]);
    const shown = await play(f, (f) => [h.stage(f), has(f, given), received ? has(f, received) : 0]);
    const index = shown.findIndex(({ text }) => text.startsWith(line));
    assert.ok(index > 0);
    shown.forEach(({ text, saw }, i) => assert.deepEqual(saw, i < index ? [stages[0], 1, 0] : [stages[1], 0, received ? 1 : 0], text));
  });

  test(`${name}: without the item any more, nothing changes hands`, async (t) => {
    const f = await begin(t, TALKS[name]);
    while (!h.shown(f).text.startsWith(line)) {
      f.player.getInventory().deleteNumber(given, 1);
      if (!await step(f)) break;
    }
    assert.deepEqual([h.shown(f), h.stage(f), received ? has(f, received) : 0], [null, stages[0], 0]);
  });
}

/**
 * The corrected anthem and the treaty come on the tick the last box is continued (f239706f 1775 and 1934), in the slot of what was given.
 * The client has stage 60 with Ghrim's line (1759), 70 with the treaty.
 */
const GHRIM_ASKED = "Is there anything else you can tell me?";
const AT_CLOSE = [
  ["Ghrim, the anthem", "There you go", AWFUL_ANTHEM, GOOD_ANTHEM, [50, 60], 60, [
    ["How do I make peace with Etceteria?"], ["What am I meant to be doing again?"], [GHRIM_ASKED, "What can you tell me about the King?"],
    [GHRIM_ASKED, "What can you tell me about the Prince?"], [GHRIM_ASKED, "What can you tell me about the Princess?"],
  ]],
  ["Sigrid, the good anthem", "Here is a treaty", GOOD_ANTHEM, TREATY, [60, 70], 60, [[]]],
];
for (const [name, line, given, received, [stage, next], shownWithLine, answers] of AT_CLOSE) {
  const talk = TALKS[name], look = (f) => [h.stage(f), shownStage(f), has(f, given), has(f, received)];
  const before = [stage, stage, 1, 0];
  /** Plays on to the first box with `line`, and `more` boxes after it. */
  async function toLine(f, more = 0) {
    while (!h.shown(f).text.startsWith(line)) assert.ok(await step(f));
    for (let i = 0; i < more; i++) assert.ok(await step(f));
  }

  test(`${name}: it changes hands as the last box is continued, not before`, async (t) => {
    for (const picks of answers) {
      const f = await begin(t, { ...talk, picks }), slot = slots(f).indexOf(given), shown = await play(f, look);
      const index = shown.findIndex(({ text }) => text.startsWith(line));
      assert.ok(index > 0);
      shown.forEach(({ text, saw }, i) => assert.deepEqual(saw, i < index ? before : [stage, shownWithLine, 1, 0], text));
      assert.deepEqual([look(f), slots(f)[slot]], [[next, next, 0, 1], received], String(picks));
    }
  });

  test(`${name}: left before that, it changes nothing, and the talk can be had again`, async () => {
    const LEAVING = {
      ...AWAY, ...CLICKS, "a logout": queuedLogout, "a bank": (f) => f.player.getBank(0).open(),
      "another talk": (f) => f.player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(new h.core.StatementDialogue(0, "Something else."))),
    };
    const more = name.startsWith("Ghrim") ? 3 : 0; // on to his answer's last box
    for (const [way, leave] of Object.entries(LEAVING)) for (let i = 0; i <= more; i++) await each(async (t) => {
      const f = await begin(t, talk), label = `${way}, ${i} boxes on`;
      await toLine(f, i);
      const packet = answer(f);
      await leave(f);
      await f.connection.dispatch([packet]);
      f.connection.processTurnPackets();
      h.ticks(f, 15);
      const now = look(f);
      if (way === "a death") now[2] = 1; // what a death takes is the death's
      assert.deepEqual(now, before, label);
      if (way === "a death" || way === "a logout") return;
      f.player.getPacketSender().sendInterfaceRemoval();
      f.player.moveTo(new h.core.Location(...talk.at));
      h.ticks(f, 3);
      await start(f, talk);
      await play(f);
      assert.deepEqual(look(f), [next, next, 0, 1], `${label}, then again`);
    });
  });

  test(`${name}: without the item any more, nothing changes hands`, async () => {
    const count = await each(async (t) => (await play(await begin(t, talk))).length);
    for (let i = 0; i < count; i++) await each(async (t) => {
      const f = await begin(t, talk);
      for (let n = 0; n < i; n++) await step(f);
      f.player.getInventory().deleteNumber(given, 1);
      await play(f);
      assert.deepEqual([look(f), h.shown(f)], [[stage, stage, 0, 0], null], `gone at box ${i + 1}`);
    });
  });
}

/** f239706f 2061: the treaty is taken, with stage 80, as the king's last line is left. */
test("the king takes a treaty the player still has, and moves on for no other", async () => {
  const talk = TALKS["Vargas, the treaty"], look = (f) => [h.stage(f), has(f, TREATY)];
  const shown = await each(async (t) => play(await begin(t, talk), look)), taken = shown.findIndex(({ saw }) => saw[0] === 80);
  assert.equal(shown[taken].who, "menu");
  shown.forEach(({ text, saw }, i) => assert.deepEqual(saw, i < taken ? [70, 1] : [80, 0], text));
  for (let i = 0; i < taken; i++) await each(async (t) => {
    const f = await begin(t, talk);
    for (let n = 0; n < i; n++) await step(f);
    f.player.getInventory().deleteNumber(TREATY, 1);
    const rest = await play(f);
    assert.deepEqual([h.stage(f), h.shown(f)], [70, null], `gone at box ${i + 1}`);
    const claim = rest.findIndex(({ text }) => text === "I have here a treaty awaiting your signature.");
    assert.ok(claim <= 0, "nothing is shown that is not there");
  });
});

test("the king's pen writes", async (t) => {
  const f = await begin(t, TALKS["Vargas, the pen"]), sounds = [], sender = f.player.getPacketSender(), sendSound = sender.sendSound;
  sender.sendSound = function (id) { sounds.push([id, h.stage(f)]); return sendSound.apply(this, arguments); };
  await play(f);
  assert.deepEqual(sounds, [[1856, 90]]);
});

/** f239706f and d98bfe20: 65 of 121 lobsters raised approval, each with Frodi's "Thanks!", and nothing was said at 75% (96 of 127). */
test("lobsters, tuna and swordfish go to Frodi as they are caught, and raise approval half the time with his thanks", async (t) => {
  const FRODI = 3655, CAGE_SPOT = 3657, LOBSTER_POT = 301, HARPOON = 311, { World, NpcDefinition, Skill, ChatType } = h.core;
  const random = Math.random;
  let roll;
  t.after(() => { Math.random = random; });
  // Every cast lands, so the roll under test is Frodi's alone.
  h.PM.createApi("ThroneOfMiscellaniaCatches").onCustomEvent("fishing:catch-chance", (event) => { if (roll !== undefined) event.chance = 1; });
  t.after(() => { roll = undefined; });
  // The harpoon's roll picks its fish; both recorded lines are checked (rsprox 227/910508 ticks 1961 and 1967).
  const FISH = { 377: "a lobster", 359: "a raw tuna", 371: "a raw swordfish" }, seen = new Set();
  for (const [value, gain, option, full] of [[0.49, 1, "Cage"], [0.5, 0, "Cage", true], [0.49, 1, "Harpoon", true], [0.99, 0, "Harpoon"]]) {
    const tool = option === "Cage" ? LOBSTER_POT : HARPOON;
    const f = actor(t, { at: [2577, 3853, 0], stage: 90, items: full ? [tool, ...Array(27).fill(1511)] : [tool], attributes: { [NATIVE_APPROVAL]: 95 } });
    f.player.getSkillManager().setMaxLevels(Skill.FISHING, 99, false).setCurrentLevel(Skill.FISHING, 99, false);
    const frodi = h.spawn(f, FRODI, [2576, 3852, 0]), spot = h.spawn(f, CAGE_SPOT, [2577, 3854, 0]);
    const tick = () => { h.tick(f); World.updateLocalNpcs(f.player, f.npcs); };
    tick();
    assert.ok(f.player.getLocalNpcs().includes(frodi), "the player sees him");
    f.messages.length = 0;
    const xp = f.player.getSkillManager().getExperience(Skill.FISHING);
    roll = value;
    Math.random = () => value;
    await f.connection.dispatch([{ type: "npc_option", index: spot.getIndex(), clickType: NpcDefinition.forId(CAGE_SPOT).getActions().indexOf(option) + 1 }]);
    const caught = () => f.messages.filter(({ text }) => text.startsWith("You catch"));
    for (let i = 0; i < 20 && !caught().length; i++) tick();
    Math.random = random;
    roll = undefined;
    const lines = caught(), fish = Object.values(FISH).find((name) => lines[0]?.text === `You catch ${name} and give it to Fisherman Frodi.`);
    assert.ok(fish && lines.length === 1 && lines[0].type === ChatType.SPAM, JSON.stringify(lines));
    seen.add(fish);
    assert.deepEqual([f.player.getAttribute(NATIVE_APPROVAL) - 95, Object.keys(FISH).filter((id) => has(f, Number(id))), frodi.getForcedChat() || null], [gain, [], gain ? "Thanks!" : null]);
    assert.ok(f.player.getSkillManager().getExperience(Skill.FISHING) > xp, "the experience is the player's");
    assert.ok(!f.messages.some(({ text }) => text === ENOUGH), "nothing is said at 96");
  }
  assert.ok(seen.has("a lobster") && seen.size > 1, [...seen].join());
});

/** No public recording of the other work: it is as it was, with our notice at 96. */
const ENOUGH = "You have gained enough support to become regent. Speak to King Vargas.";
test("other work raises approval every time, and says so at 75%", async (t) => {
  for (const [event, itemId] of [["mining:success", 453], ["woodcutting:success", 1517], ["miscellania:tended", undefined], ["fishing:success", 383]]) {
    const f = actor(t, { at: [2577, 3853, 0], stage: 90, attributes: { [NATIVE_APPROVAL]: 94 } }), told = () => f.messages.filter(({ text }) => text === ENOUGH).length;
    const seen = [];
    for (let i = 0; i < 3; i++) {
      h.PM.emitCustomEvent(event, { player: f.player, itemId, amount: 1 });
      seen.push([varbit(f, APPROVAL), told()]);
    }
    assert.deepEqual(seen, [[95, 0], [96, 1], [97, 1]], event);
  }
});
