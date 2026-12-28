// Run after `yarn build`: node --test tests/hazeel-cult-stages.test.cjs
//
// The line each stage of Hazeel Cult moves with, as public rsprox.com recordings on normal worlds show it: the stage
// (varp 223) reaches the client on the tick its line does. Six recordings have the first two (27244c3571ca431f87a34e7dd54baf61
// ticks 5572 and 5735), d4cf049a51874054b417a1a712bddfcc has Hazeel's side (ticks 1514, 1649, 1697, 2151).
// Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { encodeVarp } = require("../dist/net/protocol/ClientProtocol");
const { h, CARNILLEAN, HAZEEL, SIDE, CAVE, HIDEOUT, MANSION, setup, enter, own, sentAt, play, walk } = require("./hazeel-cult-harness.cjs");

const QUEST_VARP = 223;
const DECIDED = "Alright, I've made my decision.";
/** [what, stage before and after, the side it settles, NPC, where, picks, the line before, the line]. */
const TALKS = [
  ["the quest starts as Ceril speaks of Jones", 0, 2, CARNILLEAN, "CERIL_CARNILLEAN", MANSION, ["What's wrong?", "Yes."],
    "That's awful!", "No, it's okay. Jones, a replacement"],
  ["stage 3 comes with Clivet's offer", 2, 3, CARNILLEAN, "CLIVET", CAVE, [], "I could kill you right now", "Help us bring about the return"],
  ["stage 4 comes with the poison", 3, 4, HAZEEL, "CLIVET", CAVE, [DECIDED, "I'll help you.", "Alright, how do I do it?"],
    "I can already tell I was right", "Here, take this poison"],
  ["stage 6 comes with Alomone's last line", 5, 6, HAZEEL, "ALOMONE", HIDEOUT, [], "Indeed. Their Butler Jones", "Now, go with haste."],
];
const sideAt = (stage) => stage === 5 ? HAZEEL : CARNILLEAN;

before(setup);
after(h.teardown);

for (const [name, from, to, side, npc, at, picks, previous, words] of TALKS) {
  test(name, async (t) => {
    const f = enter(t, { stage: from, side: sideAt(from), at });
    await h.talk(f, own(f, h.core.NpcIdentifiers[npc]));
    const shown = (await play(f, picks, (line) => line.text.startsWith(words))).at(-1);
    assert.ok(shown?.text.startsWith(words), JSON.stringify(shown));
    assert.deepEqual(sentAt(f, encodeVarp(QUEST_VARP, to)), [shown.tick], "the varp goes out with the line, once");
    assert.deepEqual([h.stage(f), f.player.getAttribute(SIDE)], [to, side]);
  });

  test(`${name}, and not if the player walks off a line sooner`, async (t) => {
    const f = enter(t, { stage: from, side: sideAt(from), at });
    await h.talk(f, own(f, h.core.NpcIdentifiers[npc]));
    const shown = (await play(f, picks, (line) => line.text.startsWith(previous))).at(-1);
    assert.ok(shown?.text.startsWith(previous), JSON.stringify(shown));
    await walk(f, [at[0], at[1] - 1]);
    h.ticks(f, 5);
    assert.equal(h.shown(f), null, "the chat has closed");
    assert.deepEqual([h.stage(f), f.player.getAttribute(SIDE)], [from, sideAt(from)]);
  });
}

test("agreeing to help Clivet and then asking for time commits the player to nothing", async (t) => {
  const f = enter(t, { stage: 3, at: CAVE });
  await h.talk(f, own(f, h.core.NpcIdentifiers.CLIVET));
  await play(f, [DECIDED, "I'll help you.", "I need some time to think on this."]);
  assert.deepEqual([h.stage(f), f.player.getAttribute(SIDE)], [3, CARNILLEAN]);
  assert.equal(f.player.getInventory().getAmount(h.core.ItemIdentifiers.POISON), 0);
});
