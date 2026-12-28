// Run after `yarn build`: node --test tests/plague-city-chat-heads.test.cjs
//
// The chat heads of Plague City, as six public rsprox.com recordings on normal worlds show them
// (docs/quests/plague-city/README.md, "Chat heads"). Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const NPC_HEAD = (231 << 16) | 2, PLAYER_HEAD = (217 << 16) | 2, NPC_TEXT = (231 << 16) | 6, PLAYER_TEXT = (217 << 16) | 6;
const STILL = -1; // no animation: "My daughter Milli was playing..."
const PLAGUE_HOUSE_DOOR = 37321, REHNISONS_DOOR = 2537, EDMOND_BELOW = 6205;
const [EDMOND, ALRENA, JETHICK, TED, MARTHA, MILLI, CLERK, BRAVEK, ELENA] = [6204, 4249, 5312, 4263, 4264, 4266, 4255, 4252, 6206];

const talkTo = (npcId, at, npcAt) => ({ at, start: (f) => h.talk(f, h.spawn(f, npcId, npcAt)) });
const open = (id, at) => ({ at, start: (f) => h.clickObject(f, id, at) });
const mourner = { at: [2540, 3273, 0], start: (f) => h.clickObject(f, PLAGUE_HOUSE_DOOR, [2540, 3273]) };
const REHNISONS = [[2532, 3330, 0], [2532, 3331, 0]];

/** [talk, how it starts, stage, picks, the heads of its spoken lines in order, items]. Ticks: 4d03aefa18874e2e89b6fca6b576a56e. */
const TALKS = [
  // t480-547
  ["Edmond, the start", talkTo(EDMOND, [2566, 3334, 0], [2566, 3335, 0]), 0, ["What's happened to her?", "Yes."],
    [567, 610, 554, 611, 554, 612, 554, 613, 612, 554, 578, 554, 590, 589, 554, 590, 588, 589]],
  // t572-595
  ["Alrena", talkTo(ALRENA, [2574, 3336, 0], [2575, 3336, 0]), 1, [], [589, 589, 567, 590, 590], ["DWELLBERRIES"]],
  // t640-646
  ["Edmond, the digging", talkTo(EDMOND, [2566, 3334, 0], [2566, 3335, 0]), 2, [], [567, 590, 591]],
  // t870-938
  ["Jethick", talkTo(JETHICK, [2539, 3304, 0], [2540, 3304, 0]), 10, ["Yes, I'll return it for you."],
    [589, 554, 590, 589, 554, 589, 554, 615, 617, 617, 555, 568, 578, 589, 590, 590, 567], ["PICTURE"]],
  // t979-986
  ["Martha", talkTo(MARTHA, ...REHNISONS), 21, [], [567, 612, STILL]],
  // 9fc75a7e293e46fba628daa8d19911e8 t5965-5973
  ["Ted", talkTo(TED, ...REHNISONS), 21, [], [567, 612, STILL]],
  // t1005-1016
  ["Milli", talkTo(MILLI, [2532, 3331, 1], [2532, 3330, 1]), 22, [], [589, 613, 554, 611]],
  // t1080-1100
  ["the mourner", mourner, 23, ["I fear not a mere plague."], [589, 588, 589, 554, 589, 588]],
  // t1134-1165
  ["the clerk, and Bravek's answer", talkTo(CLERK, [2527, 3316, 0], [2527, 3315, 0]), 24,
    ["I need permission to enter a plague house.", "This is urgent though! Someone's been kidnapped!"], [589, 588, 590, 614, 588, 589, 575]],
  // t1229-1265
  ["Bravek and the cure", talkTo(BRAVEK, [2536, 3314, 0], [2537, 3314, 0]), 26, ["They won't listen to me!"],
    [576, 588, 569, 590, 588, 614, 615, 577, 589], ["HANGOVER_CURE"]],
  // t941-962: at the door, then inside
  ["Ted, at his door", open(REHNISONS_DOOR, [2531, 3328, 0]), 20, [], [614, 589, 588, 567], ["BOOK_2"]],
  // t1176-1213
  ["Bravek, his headache", talkTo(BRAVEK, [2536, 3314, 0], [2537, 3314, 0]), 25, ["This is really important though!", "Do you know what's in the cure?"],
    [575, 614, 578, 554, 576]],
  // t1309-1322
  ["the mourner and the warrant", mourner, 27, [], [589, 588, 575], ["WARRANT"]],
  // t1467-1476
  ["Edmond's reward", talkTo(EDMOND, [2566, 3334, 0], [2566, 3335, 0]), 28, [], [570, 569]],
  // t1374-1387
  ["Elena, freed", talkTo(ELENA, [2541, 9671, 0], [2542, 9671, 0]), 27, [], [568, 590, 589, 589], ["A_SMALL_KEY"]],
];

before(async () => {
  h.key = "plague_city";
  await h.setup([[2566, 3332], [2574, 3336], [2531, 3328], [2529, 3303], [2540, 3273], [2539, 9672], [2528, 3316]], { definitions: true });
});
after(h.teardown);

function actor(t, stage, at, items = []) {
  const f = h.actor(t, { stage, at, items: items.map((name) => h.core.ItemIdentifiers[name]), done: [] });
  const sender = f.player.getPacketSender();
  const animate = sender.sendInterfaceAnimation.bind(sender);
  f.heads = {};
  sender.sendInterfaceAnimation = (uid, animation) => { f.heads[uid] = animation; return animate(uid, animation); };
  return f;
}

const headOf = (f, line) => f.heads[line.who === "PLAYER" ? PLAYER_HEAD : NPC_HEAD];

/** Plays the open talk to its end: the head sent with each spoken line, and its words. */
async function heads(f, picks) {
  const seen = [];
  for (let i = 0; i < 40; i++) {
    for (let wait = 0; wait < 10 && !h.shown(f); wait++) {
      if (f.player.getInterfaceId() > 0) await f.connection.dispatch([{ type: "interface_close" }]); // the quest scroll
      h.tick(f); // main has Bravek drink with the chat closed
    }
    const line = h.shown(f);
    if (!line) break;
    if (line.who === "menu") {
      if (!picks.length) break;
      await h.choose(f, picks.shift());
      continue;
    }
    if (line.npcId !== undefined || line.who === "PLAYER") seen.push([headOf(f, line), line.text]);
    await h.continueLine(f);
  }
  return seen;
}

for (const [name, { at, start }, stage, picks, expected, items] of TALKS) {
  test(`${name}: every line has its recorded head`, async (t) => {
    const f = actor(t, stage, at, items);
    await start(f);
    const seen = await heads(f, [...picks]);
    assert.deepEqual(seen.map(([head]) => head), expected, JSON.stringify(seen));
  });
}

// t778-831: the talk by the grill, and the two lines the scene plays itself.
test("Edmond and the grill: every line has its recorded head, the scene's own two too", async (t) => {
  const f = actor(t, 9, [2517, 9754, 0]);
  const said = [];
  const sender = f.player.getPacketSender(), write = sender.sendString.bind(sender);
  sender.sendString = (text, uid, ...rest) => {
    if ([NPC_TEXT, PLAYER_TEXT].includes(uid) && text) said.push([String(text).replace(/<br>/g, " "), uid]);
    return write(text, uid, ...rest);
  };
  const lines = [];
  await h.talk(f, h.spawn(f, EDMOND_BELOW, [2517, 9755, 0]));
  for (let i = 0; i < 60; i++) {
    for (const [text, uid] of said.splice(0)) lines.push([f.heads[uid === NPC_TEXT ? NPC_HEAD : PLAYER_HEAD], text]);
    if (h.shown(f)) await h.continueLine(f); else h.tick(f);
  }
  assert.deepEqual(lines.map(([head]) => head), [589, 588, 590, 588], JSON.stringify(lines));
  assert.match(lines[2][1], /^Once you're in the city look for/);
  assert.match(lines[3][1], /^Alright, thanks I will\./);
});

test("the heads stay on the quest's page", (t) => {
  const f = actor(t, 0, [2566, 3334, 0]);
  const npc = h.spawn(f, EDMOND, [2566, 3335, 0]);
  const text = "Sorry, I can't stop to talk...";
  const head = (page) => {
    const line = { player: f.player, npc, npcId: EDMOND, step: { type: "line", speaker: "Edmond", text }, text, playing: { page } };
    h.PM.emitCustomEvent("npc-dialogue:line", line);
    return line.expression;
  };
  assert.deepEqual([head("Plague City"), head("Edmond")], [610, undefined]);
});
