// Run after `yarn build`: node --test tests/lost-city-chat.test.cjs
// Lost City: the chat animation sent with each line, against nine rsprox.com recordings (normal worlds) that agree on
// every line, a tenth that has the Monk's talk, and rsprox.net recordings 3174 and 3175 for the talks once Shamus has been
// found. The 55 lines below are written out from them, not read from the plugin's data. Real packets, real plugins, cache
// and map.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const HEADS = new Set([(231 << 16) | 2, (217 << 16) | 2]);
let core;

before(async () => {
  h.key = "lost_city";
  await h.setup([[3149, 3207], [2820, 3374]], { definitions: true });
  core = h.core;
});
after(() => h.teardown());

function actor(t, stage, npcId, tile = [3149, 3207, 0]) {
  const f = h.actor(t, { stage, at: [tile[0] + 1, tile[1], 0], done: [] });
  f.heads = listen(f);
  f.npc = h.spawn(f, npcId, tile);
  h.ticks(f, 4); // a fresh login is busy for its first ticks
  return f;
}

/** The animations sent to the talking heads from now on. */
function listen(f) {
  const heads = [];
  const sender = f.player.getPacketSender();
  const original = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (uid, animation, ...rest) => {
    if (HEADS.has(uid)) heads.push(animation?.getId?.() ?? animation);
    return original(uid, animation, ...rest);
  };
  return heads;
}

/** The talk as [animation, start of the line], menus left out. */
async function play(f, picks) {
  const lines = await h.converse(f, () => h.talk(f, f.npc), picks);
  const spoken = lines.filter((line) => !/^(MENU|StatementDialogue)/.test(line)).map((line) => line.replace(/^[^:]*: /, ""));
  assert.equal(f.heads.length, spoken.length, JSON.stringify(lines));
  return spoken.map((line, i) => [f.heads[i], line]);
}

function same(actual, expected) {
  assert.deepEqual(actual.map(([animation, line], i) => [animation, line.slice(0, expected[i]?.[1].length)]), expected);
}

const LAST_WARRIOR_LINES = [
  [554, "If it's hidden how are you planning to find it?"],
  [590, "Well, we don't want to tell anyone else about that,"],
  [576, "Well, it looks to me like YOU don't know EITHER"],
  [615, "Of course we know!"],
  [554, "Leprechaun?"],
  [615, "GAH! I didn't mean to tell you that!"],
  [554, "So a leprechaun knows where Zanaris is eh?"],
  [577, "Ye.. uh, no. No, not at all."],
  [567, "Thanks for the help!"],
  [576, "Help? What help? I didn't help!"],
];
const FIRST_WARRIOR_LINES = [
  [588, "Hello there traveller."],
  [554, "What are you camped here for?"],
  [589, "We're looking for Zanaris...GAH!"],
];
const STAFF_LINES = [
  [590, "Oh, was I fergetting to say?"],
  [554, "So where would I get a staff?"],
  [590, "Dramenwood staffs are crafted from branches"],
  [589, "or some such."],
  [589, "The monks are running a ship"],
];
const FIRST_SHAMUS_LINES = [
  [616, "Ay yer big elephant!"],
  [588, "I want to find Zanaris."],
  [590, "Zanaris is it now?"],
  [575, "...but... I thought... Zanaris was a city...?"],
  [588, "Aye that it is!"],
];

test("the Warrior's talk (f5656a49 t182-266, 577cff7c t1940-2012)", async (t) => {
  const end = ["If it's hidden how are you planning to find it?", "Looks like you don't know either.", "Yes."];
  same(await play(actor(t, 0, 1158), ["What are you camped out here for?", "Who's Zanaris?", ...end]), [
    ...FIRST_WARRIOR_LINES,
    [554, "Who's Zanaris?"],
    [590, "Ahahahaha! Zanaris isn't a person!"],
    ...LAST_WARRIOR_LINES,
  ]);
  same(await play(actor(t, 0, 1158), ["What are you camped out here for?", "What makes you think it's out here?", ...end]), [
    ...FIRST_WARRIOR_LINES,
    [554, "What makes you think it's out here?"],
    [590, "Don't you know of the legends"],
    ...LAST_WARRIOR_LINES,
  ]);
});

test("Shamus's directions (4f8a1d72 t3591-3667, f6804888 t459-495)", async (t) => {
  same(await play(actor(t, 1, 1162), ["How does it fit in a shed then?"]), [
    ...FIRST_SHAMUS_LINES,
    [575, "...How does it fit in a shed then?"],
    [616, "Ah yer stupid elephant!"],
    [576, "So I just walk into the shed and end up in Zanaris then?"],
    ...STAFF_LINES,
  ]);
  same(await play(actor(t, 1, 1162), ["I've been in that shed, I didn't see a city."]), [
    ...FIRST_SHAMUS_LINES,
    [614, "I've been in that shed. I didn't see a city."],
    ...STAFF_LINES,
  ]);
});

const CAVE_MONK_LINES = [
  [577, "Be careful going in there!"],
  [577, "so our prayers seem to have less effect down there."],
  [576, "The only exit from the caves below is a portal"],
  [588, "Well that is a risk I will have to take."],
];

test("the Cave monk, at the ladder (72bd2739 t959-986), and talked to (inference)", async (t) => {
  const pick = "Well that is a risk I will have to take.";
  const f = actor(t, 2, 1164, [2822, 3374, 0]);
  same(await play(f, [pick]), CAVE_MONK_LINES);
  f.heads.length = 0;
  const lines = await h.converse(f, () => h.clickObject(f, 2408, [2820, 3374]), [pick]);
  assert.equal(lines.length, 5);
  assert.deepEqual(f.heads, CAVE_MONK_LINES.map(([animation]) => animation));
});

const QUESTION = [554, "Why are all of you standing around here?"];

test("the question to the Wizard (f4478f73 t92) and to the Monk, with the Monk's answer (2accb152 t34612-34652)", async (t) => {
  assert.deepEqual((await play(actor(t, 0, 1160), []))[0], QUESTION);
  assert.deepEqual(await play(actor(t, 0, 1159), []), [QUESTION, [614, "None of your business. Get lost."]]);
});

test("the Archer and the Monk once Shamus has been found, and the Wizard (rsprox.net 3174 t1853-1957, t2275)", async (t) => {
  for (const stage of [2, 6]) {
    assert.deepEqual(await play(actor(t, stage, 1157), []), [
      [554, "So you didn't find the entrance to Zanaris yet, huh?"],
      [614, "Don't tell me a novice like YOU has found it!"],
      [588, "Yep. Found it REALLY easily too."],
      [577, "...I cannot believe that someone like YOU could find the portal where experienced adventurers such as ourselves could not."],
      [567, "Believe what you want. Enjoy your little camp fire."],
    ], `stage ${stage}`);
    assert.deepEqual(await play(actor(t, stage, 1159), []), [[588, "I already told you. I'm not talking to you anymore."]], `stage ${stage}`);
  }
  // Live splits his line over two boxes, both with 567.
  assert.deepEqual(await play(actor(t, 2, 1160), []), [[567, "Hahaha you're such an amateur! Go away and play with some cabbage amateur!"], [588, "...right."]]);
  // In our dialogue the player also says this to the Wizard before Shamus is found.
  for (const stage of [1, 2]) assert.deepEqual((await play(actor(t, stage, 1160), [])).at(-1), [588, "...right."], `stage ${stage}`);
});

test("Shamus's talks after his directions, and his house (rsprox.net 3175 t401, t593-594, t686-688)", async (t) => {
  same(await play(actor(t, 2, 1162), ["I'm not sure."]), [
    FIRST_SHAMUS_LINES[0],
    [575, "I'm not sure."],
    [616, "Ha! Look at yer!"],
  ]);
  same(await play(actor(t, 2, 1162), ["How do I get to Zanaris again?"]), [
    FIRST_SHAMUS_LINES[0],
    [554, "How do I get to Zanaris again?"],
    [617, "Yer stupid elephant! I'll tell yer again!"],
    [615, "from a dramen tree branch,"],
  ]);
  const f = h.actor(t, { stage: 2, at: [3139, 3211, 0], done: [], items: [1351] });
  h.ticks(f, 4);
  const tree = [3138, 3212];
  await h.clickObject(f, 2409, tree);
  h.ticks(f, 8);
  const heads = listen(f);
  const lines = await h.converse(f, () => h.clickObject(f, 2409, tree), []);
  assert.deepEqual(lines, ["Shamus: Hey! Yer big elephant! Don't go choppin' down me house, now!"]);
  assert.deepEqual(heads, [615]);
});

test("the Warrior after the quest (rsprox.net 3174 t2087-2091)", async (t) => {
  same(await play(actor(t, 6, 1158), []), [
    [568, "Hey, thanks for all the information. It REALLY helped me out"],
    [612, "Oh please don't say that anymore!"],
    [555, "So anyway, what have you found out?"],
    [567, "You know.... I think I'll keep that to myself."],
  ]);
});

test("a line in no recording found keeps the default", async (t) => {
  assert.deepEqual((await play(actor(t, 0, 1157), []))[1], [589, "(ahem)...'Guys'?"]);
});
