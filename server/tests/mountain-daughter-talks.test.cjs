// Run after `yarn build`: node --test tests/mountain-daughter-talks.test.cjs
// What each of Mountain Daughter's talks sets, and on which line, as public rsprox.com recordings show it (ticks:
// a35486c48f65468fb04055209e28f1aa unless another is named; a9 = a9ef97797f5b42799d7db87cf93980b7,
// 3a = 3ac3fac39b014acebf189be44eec969e). Real players, packets and dialogue data.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "mountain_daughter";

const HAMAL = 1373, RAGNAR = 1374, SVIDI = 1375, JOKUL = 1376, BRUNDT = 9263, POOL = 5897;
const HALF_ROCK = 4487, GUARANTEE = 4484, PEARL = 4485, SEED = 4486, CORPSE = 4488, NECKLACE = 4489;
const CAMP = [2811, 3674, 0], BESIDE = [2812, 3674, 0], ISLAND = [2780, 3690, 0], POOL_TILE = [2781, 3689];
const TOPICS = ["Never mind.", "About the people of Rellekka...", "About your food supplies..."];
const A = (name) => `mountain-daughter:${name}`;
const FREMENNIK = ["fremennik_trials"], BOTH = [...FREMENNIK, "throne_of_miscellania"];

before(() => h.setup([[2811, 3674], [2780, 3690]], { definitions: true }));
after(() => h.teardown());

const visitor = (t, options = {}) => {
  const f = h.actor(t, { at: CAMP, done: [], ...options });
  h.tick(f);
  return f;
};
const bit = (f, id) => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === id).at(-1)?.args[1] ?? 0;
const state = (f) => ({ 260: h.stage(f), 262: bit(f, 262), 263: bit(f, 263), 264: bit(f, 264), 266: bit(f, 266), 270: bit(f, 270) });
const now = (f) => { const line = h.shown(f); return !line ? "closed" : line.who === "menu" ? `menu ${line.text}` : line.text; };
const count = (f, id) => f.player.getInventory().getAmount(id);
const texts = (f) => f.messages.filter((m) => m.type === undefined).map((m) => m.text);

/** Plays a talk; `said` is each line, box and menu, `set` each varbit change with what the client shows on that tick. */
async function play(f, start, picks = [], each = () => {}) {
  const said = [], set = [], queue = [...picks];
  let was = state(f);
  await start();
  for (let i = 0; i < 120; i++) {
    const at = now(f), is = state(f);
    for (const id of Object.keys(is)) if (is[id] !== was[id]) set.push([`${id}=${is[id]}`, at]);
    was = is;
    if (at === "closed") break;
    said.push(at);
    each(at);
    if (h.shown(f)?.who === "menu") {
      if (!queue.length) break;
      await h.choose(f, queue.shift());
    } else if (h.shown(f)) await h.continueLine(f);
  }
  return { said, set };
}
const npcTalk = (f, id, picks, each) => { const npc = h.spawn(f, id, BESIDE); return play(f, () => h.talk(f, npc), picks, each); };
const listen = (f, picks, each) => play(f, () => h.clickObject(f, POOL, POOL_TILE), picks, each);
const pool = (t, options) => visitor(t, { at: ISLAND, ...options });
const menu = (...options) => `menu ${options.join("|")}`;
/** What they are called: a Fremennik by the name Brundt gave. */
function name(f) {
  const request = { player: f.player, name: null };
  h.PM.createApi("MountainDaughterTalksTest").emitCustomEvent("fremennik-trials:name", request);
  return request.name ?? f.player.getUsername();
}

const TO_THE_START = ["Why is everyone so hostile?", "So what are you doing up here?"];

test("the start is asked with its own prompt, and the quest starts as the player says so (t376, t434, t461)", async (t) => {
  const f = visitor(t), titles = [];
  const { said, set } = await npcTalk(f, HAMAL, [...TO_THE_START, "Yes."], () => { const line = h.shown(f); if (line.who === "menu") titles.push(line.title); });
  assert.deepEqual(said.filter((line) => line.startsWith("menu")), [menu("Why is everyone so hostile?", "I'm looking for a quest!"),
    menu("So what are you doing up here?", "Oh, I'll stop talking to you then."), menu("Yes.", "No.")]);
  assert.equal(titles.at(-1), "Start the Mountain Daughter quest?");
  assert.equal(said[said.indexOf(menu("Yes.", "No.")) + 1], "A damsel in distress! I will search for her!");
  assert.deepEqual(set, [["260=10", "Great! I'll be back with her soon. Just wait here."]]);
  assert.equal(texts(f).filter((m) => /^You've started a new quest: .*Mountain Daughter/.test(m)).length, 1);
});

test("a Fremennik can also say so (3a t12419); No leaves the quest unstarted", async (t) => {
  const f = visitor(t, { done: FREMENNIK });
  const { said, set } = await npcTalk(f, HAMAL, [...TO_THE_START, "No."]);
  assert.notEqual(name(f), f.player.getUsername());
  assert.ok(said.includes(`And my name is ${name(f)}, honourable chieftain.`));
  assert.ok(said.includes(menu("Actually, I'm a Fremennik.", ...["Why is everyone so hostile?", "I'm looking for a quest!"])));
  assert.deepEqual(said.slice(-2), ["I'm sorry to hear that.", "We do not need your sympathy, outerlander."]);
  assert.deepEqual(set, []);
});

const ACCEPT = ["Hello! Who are you?", "So what exactly do you want from me?", "That sounds like something I can do.", "I'll get right on it."];

test("the pool: Asleif's tasks begin once her last words are read (t681), with the box the page misses (t638)", async (t) => {
  for (const done of [FREMENNIK, []]) {
    const f = pool(t, { stage: 10, done });
    const { said, set } = await listen(f, ACCEPT);
    assert.deepEqual(set, [["260=20", "closed"]]);
    assert.equal(said.at(-1), `'Thank you, ${name(f)}, and may the gods bless you on your journey.'`);
    const at = said.indexOf("'Listen to me, and judge then if you think yourself capable or not.'");
    assert.equal(said[at + 1], "'My people have, as is their way, isolated themselves from the rest of the world. There is no one for them to turn to in times of need.'");
    assert.match(said[at + 2], /^'Our tribesmen are the children/);
    assert.ok(said.includes(`'I ask you, ${name(f)}, to help bring these two people closer together again.'`));
  }
});

test("leaving before her last words sets nothing, and so does saying no", async (t) => {
  const f = pool(t, { stage: 10 });
  await listen(f, ACCEPT, (line) => { if (/^'Thank you/.test(line)) f.player.getDialogueManager().reset(); });
  assert.equal(h.stage(f), 10);
  assert.deepEqual((await listen(f, [...ACCEPT.slice(0, 3), "I'm not really a farmer."])).set, []);
});

test("Hamal's first menu briefs him (t743); his reasons end the talk and name Svidi (t746-t795)", async (t) => {
  const f = visitor(t, { stage: 20 });
  const { said, set } = await npcTalk(f, HAMAL, [TOPICS[1]]);
  assert.deepEqual(set, [["264=1", menu(...TOPICS)], ["262=10", "closed"]]);
  const at = said.indexOf(menu(...TOPICS));
  assert.deepEqual(said.slice(at + 1, at + 3), [TOPICS[1], "Why do you hate them so much?"], "one question, no menu");
  assert.deepEqual(said.slice(-7), [
    "But I must admit that I have, in fact, sent out a representative to Rellekka to talk about improving relations and perhaps setting up a basic trade route.",
    "My daughter was always asking me to do that, and now that she is not here right now, I thought perhaps it was the right thing to do.",
    "Great! Well, that was easy.",
    "Unfortunately we have not heard from Svidi, our representative, for a few days.",
    "I would not be surprised if those ignorants in Rellekka are holding him captive.",
    "Shall I go looking for him as well then?",
    "Do as you wish, outerlander.",
  ]);
});

test("after Throne of Miscellania the bickering can be asked about too", async (t) => {
  const f = visitor(t, { stage: 20, done: BOTH });
  const { said } = await npcTalk(f, HAMAL, [TOPICS[1]]);
  assert.equal(said.at(-1), menu("Why do you hate them so much?", "You're all such a group of petty bickerers!"));
});

test("his food topic brings the menu back (3a t13930-t13957), and Never mind ends it", async (t) => {
  const f = visitor(t, { stage: 20 });
  const { said, set } = await npcTalk(f, HAMAL, [TOPICS[2], TOPICS[0]]);
  assert.deepEqual(said.slice(-3), ["I would be interested to see how you would manage that, outerlander. But if you insist on trying, go ahead.", menu(...TOPICS), TOPICS[0]]);
  assert.deepEqual(set, [["264=1", menu(...TOPICS)]]);
  assert.equal((await npcTalk(f, HAMAL)).said[0], "What is it, outerlander?", "briefed: every later talk opens so");
});

test("Svidi asks for a guarantee (t1011), and Brundt for the rock (3a t13326)", async (t) => {
  const f = visitor(t, { stage: 20, attributes: { [A("relations")]: 10 } });
  const svidi = await npcTalk(f, SVIDI, ["Can't I persuade you to go in there somehow?"]);
  assert.deepEqual([svidi.set, svidi.said.at(-1)], [[["262=20", "closed"]], "Yes, that will do."]);
  const brundt = await npcTalk(f, BRUNDT, ["Ask about the mountain camp.", "Did it contain vast magical powers?"]);
  assert.deepEqual(brundt.set, [["262=30", "In any case, before the council and I meet with anyone from their camp, they will have to give our rock back."]]);
  for (const line of ["Very unusual, outerlander, but we have not seen him yet.", "I will meet with this man on one condition, outerlander.",
    "No, no, no. Little do you understand our ways, outerlander."]) assert.ok(brundt.said.includes(line), line);
});

test("Brundt to a Fremennik (3a t13262, t13277, t13296)", async (t) => {
  const f = visitor(t, { stage: 20, done: FREMENNIK, attributes: { [A("relations")]: 20 } });
  const { said } = await npcTalk(f, BRUNDT, ["Ask about the mountain camp.", "Did it contain vast magical powers?"]);
  for (const line of [`That is intriguing news, ${name(f)}, but we have not seen him yet.`, `I will meet with this man on one condition, ${name(f)}.`,
    `Amusing, ${name(f)}, but as a Fremennik yourself you know better than that.`]) assert.ok(said.includes(line), `${line} in ${JSON.stringify(said)}`);
});

const ROCK_TALK = ["Ask about the mountain camp."];
for (const done of [[], FREMENNIK]) {
  test(`the half rock goes and the guarantee takes its slot as the talk ends (3a t13676)${done.length ? ", for a Fremennik" : ""}`, async (t) => {
    const f = visitor(t, { stage: 20, done, items: [526, HALF_ROCK, 526], attributes: { [A("relations")]: 40 } });
    const { said, set } = await npcTalk(f, BRUNDT, ROCK_TALK, () => assert.equal(count(f, HALF_ROCK), 1));
    assert.deepEqual([set, said.at(-1)], [[["262=50", "closed"]], "Oh yes, here it is."]);
    assert.deepEqual([count(f, HALF_ROCK), f.player.getInventory().getItems()[1].getId()], [0, GUARANTEE]);
  });
}

test("a half rock dropped while Brundt talks: he hands nothing over and nothing is set", async (t) => {
  for (const at of [/^I split it in two/, /^Oh yes, here it is/]) {
    const f = visitor(t, { stage: 20, items: [HALF_ROCK], attributes: { [A("relations")]: 40 } });
    const { said, set } = await npcTalk(f, BRUNDT, ROCK_TALK, (line) => { if (at.test(line)) f.player.getInventory().deleteNumber(HALF_ROCK, 1); });
    assert.deepEqual([set, count(f, GUARANTEE)], [[], 0]);
    assert.equal(said.includes("Oh yes, here it is."), String(at).includes("Oh yes"));
    assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1);
  }
});

test("Svidi takes the guarantee with his Hmmm... (3a t13759), not one dropped first", async (t) => {
  const f = visitor(t, { stage: 20, items: [GUARANTEE], attributes: { [A("relations")]: 50 } });
  assert.deepEqual((await npcTalk(f, SVIDI)).set, [["262=60", "Hmmm..."]]);
  assert.equal(count(f, GUARANTEE), 0);
  const g = visitor(t, { stage: 20, items: [GUARANTEE], attributes: { [A("relations")]: 50 } });
  const { said, set } = await npcTalk(g, SVIDI, [], (line) => { if (line === "Here you go.") g.player.getInventory().deleteNumber(GUARANTEE, 1); });
  assert.deepEqual([set, said.at(-1)], [[], "Here you go."]);
});

test("Svidi and Brundt between those: the page's own talks", async (t) => {
  const with40 = visitor(t, { stage: 20, items: [HALF_ROCK], attributes: { [A("relations")]: 40 } });
  assert.equal((await npcTalk(with40, SVIDI)).said.at(-1), "Uhm... of course I do.");
  const with60 = visitor(t, { stage: 20, attributes: { [A("relations")]: 60 } });
  assert.equal((await npcTalk(with60, SVIDI)).said[0], "Why aren't you in Rellekka yet?");
  assert.equal((await npcTalk(with60, BRUNDT, ROCK_TALK)).said.at(-1), "Good idea.");
});

test("Jokul's fruit is known once his talk is over (t855), not as it opens", async (t) => {
  const f = visitor(t, { stage: 20 });
  const { said, set } = await npcTalk(f, JOKUL);
  assert.deepEqual([set, said.at(-1)], [[["263=10", "closed"]], "I'll see what I can find."]);
  assert.equal((await npcTalk(f, JOKUL)).said[0], "Where could I find that fruit again?");
});

const AGREED = { [A("relations")]: 60, [A("hamal-briefed")]: true, [A("food")]: 10 };

test("the seed, then the peace: each topic goes once told, and the last closes the talk (a9 t293-t348)", async (t) => {
  const f = visitor(t, { stage: 20, items: [SEED], attributes: AGREED });
  const { said, set } = await npcTalk(f, HAMAL, [TOPICS[2], TOPICS[1]]);
  assert.deepEqual(said.filter((line) => line.startsWith("menu")), [menu(...TOPICS), menu(TOPICS[0], TOPICS[1])]);
  assert.deepEqual(set, [["263=20", menu(TOPICS[0], TOPICS[1])], ["266=1", "closed"]]);
  assert.equal(said.at(-1), "I understand that Svidi's meeting with Brundt went quite well. I must thank you for your assistance, outerlander.");
  assert.equal(count(f, SEED), 0);
  assert.deepEqual((await npcTalk(f, HAMAL)).said, ["What is it, outerlander?", "Never mind."], "the page's talk after both");
});

test("the peace first leaves the food (3a t13928)", async (t) => {
  const f = visitor(t, { stage: 20, attributes: { ...AGREED, [A("food")]: 0 } });
  const { said, set } = await npcTalk(f, HAMAL, [TOPICS[1]]);
  assert.deepEqual(set, [["266=1", menu(TOPICS[0], TOPICS[2])]]);
  assert.equal(said.at(-1), menu(TOPICS[0], TOPICS[2]));
});

test("a seed dropped before Hamal takes it: nothing is set", async (t) => {
  for (const at of ["With luck, you'll be able to grow it here as well.", /^This is a great gift/]) {
    const f = visitor(t, { stage: 20, items: [SEED], attributes: AGREED });
    const { said, set } = await npcTalk(f, HAMAL, [TOPICS[2]], (line) => { if (line.match(at)) f.player.getInventory().deleteNumber(SEED, 1); });
    assert.deepEqual(set, []);
    assert.match(said.at(-1), new RegExp(at));
  }
});

test("Hamal before each task is ready: the rock, the half rock, Svidi still outside, the fruit itself, the bushes", async (t) => {
  const last = async (options, topic) => (await npcTalk(visitor(t, { stage: 20, ...options }), HAMAL, [topic])).said.at(-1);
  const rock = "Did you not hear me the first time, outerlander? It belongs to us, we will not part with it.";
  assert.equal(await last({ attributes: { [A("relations")]: 30 } }, TOPICS[1]), rock);
  assert.equal(await last({ items: [HALF_ROCK], attributes: { [A("relations")]: 40 } }, TOPICS[1]), rock, "Brundt has agreed to nothing yet");
  assert.equal(await last({ attributes: { [A("relations")]: 50 } }, TOPICS[1]), "Oops, I completely forgot about that. I'd better hurry back to him.");
  assert.equal(await last({ items: [PEARL], attributes: AGREED }, TOPICS[2]), "Oops, I hadn't thought of that.");
  assert.equal(await last({ attributes: AGREED }, TOPICS[2]), "Oh yes, good point.");
});

test("the pool again: a reminder while a task is open, the last task once both are done, and its own reminder", async (t) => {
  const f = pool(t, { stage: 20, attributes: { [A("relations")]: 60, [A("food")]: 10 } });
  assert.deepEqual((await listen(f)).said, ["Uh, hey, hello! Asleif spirit thing?", `'Yes, ${name(f)}, what is it?'`, "I forgot what you wanted me to do.",
    "'I wish that my people find a new supply of food.'", "Okay, got it."]);
  const g = pool(t, { stage: 20, attributes: { [A("relations")]: 20, [A("food")]: 20 } });
  assert.deepEqual((await listen(g)).said.slice(-2), ["I forgot what you wanted me to do.", "Okay, got it."], "the page has no words for the peace");
  f.player.setAttribute(A("food"), 20); f.player.setAttribute(A("hamal-told-peace"), true); h.quest().setStage(f.player, 20);
  const last = await listen(f);
  assert.deepEqual([last.set, last.said.at(-1)], [[["260=30", "closed"]], "'Perhaps this will help you, I cannot provide further assistance.'"]);
  assert.equal((await listen(f)).said[0], "What was the task you wanted me to do again?");
});

const BURIAL = { ...AGREED, [A("food")]: 20, [A("kendal-dead")]: true };

test("Hamal is convinced (a9 t844-t953): the line of each varbit, and the lines live cuts in two", async (t) => {
  const f = visitor(t, { stage: 50, items: [CORPSE], attributes: BURIAL });
  const { said, set } = await npcTalk(f, HAMAL, ["But he's not a god!", "I will."]);
  assert.deepEqual(set.map(([what, at]) => [what, at.slice(0, 27)]), [["270=1", "Well... I've only gone and "], ["260=60", "Then please listen closely."]]);
  const from = said.indexOf("Yes, I see it is her.");
  assert.deepEqual(said.slice(from, from + 6), ["Yes, I see it is her.", "So it is also true that you spoke to her spirit at the pool?", "Yes, it's true.",
    "Then she must be buried there, on the island at the center of the pool... to bring peace to her spirit.",
    `This is a most unusual situation, but will you bury her, ${name(f)}?`, menu("I will.", "I won't.")]);
  assert.deepEqual(said.slice(-3, -1), ["So I need to bury her with one of her possessions, and build a cairn on top made out of rocks.",
    "So where do I get another one of her possessions?"]);
});

test("convinced without the corpse: the stage waits, and he is asked again with it", async (t) => {
  const f = visitor(t, { stage: 50, attributes: BURIAL });
  assert.equal((await npcTalk(f, HAMAL, ["But he's not a god!"])).said.at(-1), "I didn't bring it with me, I'll go and look for it.");
  assert.deepEqual([h.stage(f), bit(f, 270)], [50, 1]);
  f.player.getInventory().adds(CORPSE, 1);
  const { said, set } = await npcTalk(f, HAMAL, ["I won't."]);
  assert.equal(said[0], "I killed the bearman! He really was just a man after all, like I said!");
  assert.deepEqual(said.slice(1, 4), ["You have? Then we made an enormous mistake.",
    "As did he. Impersonating a god bears the highest penalty imaginable, but I did not think that kind of justice would be delivered by the hand of an outerlander.",
    "I also found your daughter. The bearman killed her."]);
  assert.deepEqual(set.map(([what]) => what), ["260=60"]);
});

test("Ragnar's necklace comes before his menu (a9 t1105-t1109)", async (t) => {
  const f = visitor(t, { stage: 60, attributes: { ...BURIAL, [A("burial-task")]: true } });
  const { said } = await npcTalk(f, RAGNAR);
  assert.equal(said.at(-1), menu("Thank you. I will make sure she's given a proper burial now.", "You've been waiting to give it to her all that time?"));
  assert.deepEqual([count(f, NECKLACE), bit(f, 271)], [1, 1]);
});

test("old saves, with the stage alone: 264, 266 and 270 follow it, and Hamal opens where they left off", async (t) => {
  const at = (stage, attributes) => { const f = visitor(t, { stage, attributes }), s = state(f); return [s[264], s[266], s[270]]; };
  assert.deepEqual(at(20, {}), [0, 0, 0]);
  assert.deepEqual(at(20, { [A("relations")]: 10 }), [1, 0, 0]);
  assert.deepEqual(at(30, {}), [1, 1, 0]);
  assert.deepEqual(at(60, {}), [1, 1, 1]);
  const f = visitor(t, { stage: 20, attributes: { [A("relations")]: 60, [A("food")]: 20 } });
  assert.equal((await npcTalk(f, HAMAL)).said.at(-1), menu(TOPICS[0], TOPICS[1]));
});
