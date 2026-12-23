// Run after `yarn build`: node --test tests/hazeel-cult-chat-heads.test.cjs
//
// Hazeel Cult's chat heads, as seven public rsprox.com recordings on normal worlds show them; they agree on every line.
// The Carnillean side's ticks are 27244c3571ca431f87a34e7dd54baf61's, the Hazeel side's d4cf049a51874054b417a1a712bddfcc's.
// The guard after the quest is from rsprox.net 1694 (revision 226, a normal world).
// Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { encodeWidgetSetAnimation } = require("../dist/net/protocol/ClientProtocol");
const { h, CARNILLEAN, HAZEEL, CAVE, HIDEOUT, MANSION, setup, enter, own, sentAt, play } = require("./hazeel-cult-harness.cjs");

const DEFAULT_HEAD = 589;
const CUPBOARD_SHUT = 2850, CUPBOARD_OPEN = 2851, CUPBOARD = [2573, 3267], UPSTAIRS = [2572, 3267, 1];
const HALL = [2569, 3271, 0]; // where main keeps Jones
const DECIDED = "Alright, I've made my decision.";

/** [talk, side, stage, NPC, where, items, picks, the heads of its spoken lines in order]. */
const TALKS = [
  ["the start, d4cf ticks 1446-1520", CARNILLEAN, 0, "CERIL_CARNILLEAN", MANSION, [], ["What's wrong?", "Yes."],
    [588, 615, 554, 615, 554, 616, 554, 617, 555, 591, 588, 569, 576, 590, 554, 589, 571, 569, 588]],
  ["Clivet refused, ticks 5651-5773", CARNILLEAN, 2, "CLIVET", CAVE, [], [DECIDED, "I won't help you."],
    [588, 592, 554, 592, 614, 593, 615, 606, 554, 616, 617, 617, 554, 616, 591, 555, 594, 591, 554, 588, 554, 588, 616, 554, 614]],
  ["Clivet joined, d4cf ticks 1583-1697", CARNILLEAN, 2, "CLIVET", CAVE, [], [DECIDED, "I'll help you.", "Alright, how do I do it?"],
    [588, 592, 554, 592, 614, 593, 615, 606, 554, 616, 617, 617, 554, 616, 591, 555, 594, 591, 554, 588, 554, 588, 591, 554, 590, 588, 590, 590]],
  ["Alomone's threat, ticks 6054-6074", CARNILLEAN, 4, "ALOMONE", HIDEOUT, [], [], [614, 615, 616, 576, 614]],
  ["Jones confronted, ticks 6200-6225", CARNILLEAN, 4, "BUTLER_JONES", HALL, [], [], [588, 588, 615, 576, 614, 615, 614]],
  ["the armour handed in, ticks 6231-6291", CARNILLEAN, 6, "CERIL_CARNILLEAN", MANSION, ["CARNILLEAN_ARMOUR"], [],
    [554, 567, 568, 569, 576, 615, 616, 593, 616, 591, 615, 567]],
  ["Ceril on his dog, d4cf ticks 1803-1827", HAZEEL, 5, "CERIL_CARNILLEAN", MANSION, [], [], [588, 611, 613, 554, 612, 610, 615, 575]],
  // The last line is 590 in the recording, on three rows; our transcript's words for it take four.
  ["Clivet's amulet, d4cf ticks 2052-2079", HAZEEL, 5, "CLIVET", CAVE, [], [], [576, 590, 554, 590, 591, 554, 588, 591]],
  ["Alomone's welcome, d4cf ticks 2116-2151", HAZEEL, 5, "ALOMONE", HIDEOUT, [], [], [588, 590, 588, 591, 590, 554, 590, 554, 590, 568]],
  ["Hazeel's return, d4cf ticks 2442-2494", HAZEEL, 7, "ALOMONE", HIDEOUT, ["HAZEEL_SCROLL"], [],
    [588, 554, 588, 568, 568, 590, 590, 590, 590, 590, 590, 590]],
];

before(setup);
after(h.teardown);

const spoken = (lines) => lines.filter(({ who, npcId }) => who === "PLAYER" || npcId !== undefined);
const headsOf = (lines) => spoken(lines).map(({ head }) => head);

for (const [name, side, stage, npc, at, items, picks, expected] of TALKS) {
  test(`${name}: every line has its recorded head`, async (t) => {
    const f = enter(t, { side, stage, items, at });
    await h.talk(f, own(f, h.core.NpcIdentifiers[npc]));
    const lines = await play(f, picks);
    assert.deepEqual(headsOf(lines), expected, JSON.stringify(lines));
  });
}

test("Jones's arrest, ticks 6341-6445: every line has its recorded head", async (t) => {
  const f = enter(t, { stage: 7, at: UPSTAIRS });
  await h.clickObject(f, CUPBOARD_SHUT, CUPBOARD);
  h.ticks(f, 3);
  await h.clickObject(f, CUPBOARD_OPEN, CUPBOARD);
  const lines = await play(f);
  assert.deepEqual(headsOf(lines), [588, 614, 614, 588, 575, 575, 592, 576, 614, 615, 614, 614, 615, 610, 588, 615, 590, 567, 568], JSON.stringify(lines));
});

test("Jones asked about the scroll, d4cf ticks 2246-2260", async (t) => {
  // Main plays this talk only once the player has the next stage and no scroll.
  const f = enter(t, { side: HAZEEL, stage: 7, at: HALL });
  await h.talk(f, own(f, h.core.NpcIdentifiers.BUTLER_JONES));
  assert.deepEqual(headsOf(await play(f)), [588, 588, 555, 591, 555]);
});

test("the guard after the quest, rsprox.net 1694 ticks 4587-4590: the client is sent each line's recorded head", async (t) => {
  const PLAYER_HEAD = (217 << 16) | 2, NPC_HEAD = (231 << 16) | 2;
  const f = enter(t, { side: CARNILLEAN, stage: 9 });
  const [x, y, z] = MANSION;
  await h.talk(f, h.spawn(f, h.core.NpcIdentifiers.GUARD_181, [x - 1, y, z]));
  const lines = await play(f);
  const recorded = [
    [PLAYER_HEAD, 588, "Hello there."],
    [NPC_HEAD, 568, "Well look who it is! Good to see you managed to clear your name. I always had faith in you!"],
    [PLAYER_HEAD, 567, "Thanks! So is everything all quiet around here now?"],
    [NPC_HEAD, 567, "Indeed! For now at least, everything is back to normal."],
  ];
  assert.deepEqual(lines.slice(0, recorded.length).map(({ text }) => text), recorded.map(([, , text]) => text));
  recorded.forEach(([widget, head, text], i) => {
    assert.ok(sentAt(f, encodeWidgetSetAnimation(widget, head)).includes(lines[i].tick), `${text}: ${head}`);
    assert.ok(!sentAt(f, encodeWidgetSetAnimation(widget, DEFAULT_HEAD)).includes(lines[i].tick), `${text}: not ${DEFAULT_HEAD}`);
  });
});

for (const [name, head] of [["ab", 554], ["wwwwwwwwwwww", 555]]) {
  test(`the line that names a player with a ${name.length} letter name has head ${head}`, async (t) => {
    const f = enter(t, { name });
    await h.talk(f, own(f, h.core.NpcIdentifiers.CERIL_CARNILLEAN));
    const lines = await play(f, ["What's wrong?", "No."]);
    assert.equal(lines.find(({ text }) => text.startsWith("Well I'm "))?.head, head, JSON.stringify(lines));
  });
}

test("a line no public recording shows keeps the default head", async (t) => {
  const f = enter(t, { stage: 2 });
  await h.talk(f, own(f, h.core.NpcIdentifiers.CERIL_CARNILLEAN));
  assert.deepEqual(headsOf(await play(f)), [DEFAULT_HEAD, DEFAULT_HEAD, DEFAULT_HEAD, DEFAULT_HEAD]);
});
