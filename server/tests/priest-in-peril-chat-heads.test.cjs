// Run after `yarn build`: node --test tests/priest-in-peril-chat-heads.test.cjs
//
// The chat heads of Priest in Peril, as public recordings on normal worlds show them: ten of the quest on
// rsprox.com, and rsprox.net 3220 and 365 after it
// (docs/quests/priest-in-peril/README.md). Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const NPC_HEAD = (231 << 16) | 2;
const PLAYER_HEAD = (217 << 16) | 2;
const DEFAULT_HEAD = 589;
const KING = 5215, DREZEL_CELL = 9804, DREZEL_BELOW = 9805;
const PALACE = [3222, 3472, 0], CELL = [3417, 3489, 2], MAUSOLEUM = [3440, 9895, 0];
const DOOR = { type: "object_option", id: 3490, x: 3408, y: 3488, clickType: 1 };
const CELL_GATE = { type: "object_option", id: 3463, x: 3415, y: 3489, clickType: 1 };
const PURE_ESSENCE = 7936, IRON_KEY = 2945, MURKY_WATER = 2953, WOLFBANE = 2952, BUCKET = 1925;
// Two lines live words differently since November 2026, whatever this server says there.
const REWORDED = /it was a bit suspicious, but you told me|^Ah, fairy\d+\. Glad you made it/;
const IN_AID_LIBRARY = 360;
const HANDED_IN = "priest-in-peril:essence-handed-in", AWAITING_BLESSING = "priest-in-peril:awaiting-blessing";

before(async () => {
  h.key = "priest_in_peril";
  await h.setup([[3408, 3488], [3440, 9894], [3222, 3472]], { definitions: true });
});
after(h.teardown);

/** [talk, stage, where the player stands, how it starts, picks, the heads of its lines in order, items, attributes] */
const talkTo = (npcId, tile) => (f) => h.talk(f, h.spawn(f, npcId, tile));
const click = (packet) => async (f) => {
  await f.connection.dispatch([packet]);
  for (let i = 0; i < 6 && !h.shown(f); i++) h.tick(f);
};
const beside = ([x, y, z]) => [x, y - 1, z];
const TALKS = [
  // cd06b7e1b28f4a0b89f455018a1cbbd6 ticks 291-333, b63de824bdba4e69aa92d65753388aa8 ticks 243-265
  ["the start", 0, beside(PALACE), talkTo(KING, PALACE), ["I'm looking for a quest!", "Yes, I think I've heard of it.", "Yes.", "I'll get going."],
    [567, 554, 588, 590, 557, 588, 591, 588, 568, 588]],
  // cd06b7e1 ticks 479-557, fe1eb0e6708f4afc83d109e92ec258de ticks 474-558
  ["the voices behind the door", 10, [3408, 3488, 0], click(DOOR), ["King Roald sent me to check on Drezel."],
    [554, 554, 567, 554, 588, 567, 614, 567, 575, 567, 589, 576, 575, 588, 588, 568, 575, 569, 577, 13951, 575, 567, 575]],
  // b63de824 ticks 592-598
  ["the voices after the dog", 20, [3408, 3488, 0], click(DOOR), [], [554, 575, 568, 567, 575, 568, 575]],
  // b63de824 ticks 944-978, the only one that asks about the Seven Priestly Warriors
  ["Drezel's cell", 30, [3415, 3488, 2], click(CELL_GATE), ["Seven Priestly Warriors?"],
    [588, 573, 590, 569, 554, 591, 588, 590, 591, 591, 590, 589, 591, 590, 591, 554, 590, 590, 555, 610, 554]],
  // cd06b7e1 ticks 1217-1240, ff298b272aa3422bacb43862f3a02bec ticks 18727-18750
  ["the unlocked cell", 40, [3415, 3488, 2], click(CELL_GATE), [], [567, 568, 554, 567, 13951, 588], [IRON_KEY, MURKY_WATER]],
  // cd06b7e1 ticks 1270-1274
  ["the sealed coffin", 46, [3416, 3489, 2], talkTo(DREZEL_CELL, CELL), [], [568, 590]],
  // b63de824 ticks 1402-1413
  ["the mausoleum", 50, beside(MAUSOLEUM), talkTo(DREZEL_BELOW, MAUSOLEUM), [], [554, 612, 612, 555, 612, 591, 591, 554, 590, 556, 590]],
  // cd06b7e1 ticks 1795-1802
  ["the essence", 55, beside(MAUSOLEUM), talkTo(DREZEL_BELOW, MAUSOLEUM), [], { "I brought you some rune essence.": 567, "Thank you. I need 49 more.": 588 },
    [PURE_ESSENCE]],
  // b63de824 ticks 1429-1431
  ["how much is left", 55, beside(MAUSOLEUM), talkTo(DREZEL_BELOW, MAUSOLEUM), [], [554, 588], [], { [HANDED_IN]: 24 }],
  // cd06b7e1 ticks 2206-2265, f1af1a4548214cc99975ccd2dddb7d5f ticks 1894-1985
  ["the last talk", 60, beside(MAUSOLEUM), talkTo(DREZEL_BELOW, MAUSOLEUM), [], [554, 590, 590, 591, 554, 590, 589, 588, 589, 554, 591, 590, 588, 589, 588], [],
    { [HANDED_IN]: 50, [AWAITING_BLESSING]: true }],
];

/** Plays a talk; the head sent with each spoken line, and its words. */
async function play(t, [, stage, at, start, picks, , items = [], attributes = {}]) {
  const f = h.actor(t, { stage, at, items, attributes, done: [] });
  for (const [key, value] of Object.entries(attributes)) f.player.setAttribute(key, value);
  const sender = f.player.getPacketSender();
  const animate = sender.sendInterfaceAnimation.bind(sender);
  const heads = {};
  sender.sendInterfaceAnimation = (uid, animation) => { heads[uid] = animation; return animate(uid, animation); };
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  await start(f);
  const seen = [], left = [...picks];
  for (let i = 0; i < 60; i++) {
    const line = h.shown(f);
    if (!line) break;
    if (line.who === "menu") {
      if (!left.length) break;
      await h.choose(f, left.shift());
      continue;
    }
    if (line.npcId !== undefined || line.who === "PLAYER") seen.push([heads[line.who === "PLAYER" ? PLAYER_HEAD : NPC_HEAD], line.text]);
    await h.continueLine(f);
  }
  return seen;
}

for (const talk of TALKS) {
  test(`${talk[0]}: every line has its recorded head`, async (t) => {
    const seen = (await play(t, talk)).filter(([, text]) => !REWORDED.test(text));
    const expected = talk[5];
    if (Array.isArray(expected)) assert.deepEqual(seen.slice(0, expected.length).map(([head]) => head), expected, JSON.stringify(seen));
    else for (const [text, head] of Object.entries(expected)) assert.deepEqual(seen.find(([, words]) => words === text), [head, text]);
  });
}

// cd06b7e1 ticks 653-706; ff298b27, fe1eb0e6, e17eda3c, fa1a85db and 6128eda8 have the same. The two oldest, b63de824 (tick 643)
// and 3fcb0403010546d3b54fd899e04a13cc (tick 10582), have 588 and 589 for the fifth and sixth lines.
test("the King's anger: every line has its recorded head", async (t) => {
  const seen = await play(t, ["", 20, beside(PALACE), talkTo(KING, PALACE), ["About that job I'm doing..."]]);
  const known = seen.filter(([, text]) => !REWORDED.test(text));
  assert.deepEqual(known.map(([head]) => head), [567, 554, 554, 554, 576, 571, 575, 614, 617, 617, 610, 617, 617, 610], JSON.stringify(seen));
});

// rsprox.net 3220 (revision 232, after the quest) ticks 9195-9198
for (const [when, stage] of [["before", 0], ["after", 60]]) {
  test(`${when} the quest, "Not really." to the King has its recorded head`, async (t) => {
    const seen = await play(t, ["", stage, beside(PALACE), talkTo(KING, PALACE), ["Not really."]]);
    assert.deepEqual(seen.slice(-3), [[554, "Yes, citizen. Do you need something?"], [588, "Not really."],
      [589, "You will have to excuse me then. I am very busy as I have a kingdom to run!"]]);
  });
}

// rsprox.net 365 (revision 231) ticks 4930-4933; the player's first line has no animation there (-1).
test("the lost dagger: live's boxes and heads, and one dagger", async (t) => {
  let player;
  const seen = await play(t, ["", 60, beside(MAUSOLEUM), (f) => { player = f.player; return talkTo(DREZEL_BELOW, MAUSOLEUM)(f); }, []]);
  assert.deepEqual(seen, [
    [-1, "I've lost my wolfbane dagger."],
    [590, "Yes, I know! Luckily for you it washed up on the banks of the Salve earlier! Here, take it again, but please try and be more careful this time."],
    [588, "It's a family heirloom after all!"],
    [588, "Thanks for that!"],
  ]);
  assert.equal(player.getInventory().getAmount(WOLFBANE), 1);
});

// rsprox.net 365 ticks 4810-4812
test("the lost dagger with a full inventory", async (t) => {
  const seen = await play(t, ["", 60, beside(MAUSOLEUM), talkTo(DREZEL_BELOW, MAUSOLEUM), [], [], Array(28).fill(BUCKET)]);
  assert.deepEqual(seen.map(([head]) => head), [-1, 589], JSON.stringify(seen));
});

// The same page's next talk is In Aid of the Myreque's while the quest is under way, which that quest's plugin plays: no public recording found shows it.
test("In Aid of the Myreque's lost library key keeps the heads it has on main", async (t) => {
  const seen = await play(t, ["", 60, beside(MAUSOLEUM), talkTo(DREZEL_BELOW, MAUSOLEUM), [], [], [WOLFBANE],
    { "quest.in_aid_of_the_myreque.stage": IN_AID_LIBRARY }]);
  assert.deepEqual(seen, [
    [DEFAULT_HEAD, "I've lost my library key."],
    [DEFAULT_HEAD, "Ok, here's another one for you."],
    [DEFAULT_HEAD, "Thanks for that!"],
  ]);
});

test("a line no public recording shows keeps the default head", async (t) => {
  const seen = await play(t, ["", 40, [3416, 3489, 2], talkTo(DREZEL_CELL, CELL), []]);
  assert.equal(seen.find(([, text]) => /^How goes it, adventurer\?/.test(text))[0], DEFAULT_HEAD);
});

// "Right..." is 575 to the voice behind the door.
test("the heads stay on the quest's page: the King's own page after it keeps the heads it has on main", async (t) => {
  const seen = await play(t, ["", 60, beside(PALACE), talkTo(KING, PALACE), ["About that job you gave me..."]]);
  assert.equal(seen.find(([, text]) => text === "Right...")?.[0], DEFAULT_HEAD, JSON.stringify(seen));
});
