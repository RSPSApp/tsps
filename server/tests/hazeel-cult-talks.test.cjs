// Run after `yarn build`: node --test tests/hazeel-cult-talks.test.cjs
//
// Who says what when in Hazeel Cult. Recorded on rsprox.com, normal worlds: Jones accused while the armour is still the
// player's (27244c3571ca431f87a34e7dd54baf61 ticks 6199-6225), Jones asked about the scroll before it is found and the two
// marks a talk leaves (d4cf049a51874054b417a1a712bddfcc ticks 2246-2260, 1821 and 2073). The rest of the household follows
// the sections of the Wiki's Transcript:Hazeel Cult. Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { encodeVarbit } = require("../dist/net/protocol/ClientProtocol");
const { h, CARNILLEAN, HAZEEL, CAVE, MANSION, setup, enter, own, sentAt, play } = require("./hazeel-cult-harness.cjs");

const TOLD = 14775, SEWER_CHAT = 14777;
const HALL = [2569, 3271, 0];

before(setup);
after(h.teardown);

const answers = (lines) => lines.filter(({ who }) => who !== "PLAYER").map(({ text }) => text);

/** The first answer of a talk with one of the quest's own actors. */
async function asked(t, npc, options) {
  const f = enter(t, options);
  await h.talk(f, own(f, h.core.NpcIdentifiers[npc]));
  return { f, said: answers(await play(f)) };
}

test("Butler Jones", async (t) => {
  for (const [side, stage, attributes, expected] of [
    [CARNILLEAN, 2, {}, "Hello. How are you today?"],
    [CARNILLEAN, 4, {}, "Hello. How are you today?"], // nobody has given him away yet
    [CARNILLEAN, 4, { "hazeel-cult:alomone-hostile": true }, "Hello, adventurer. How are you doing with your quest?"],
    [CARNILLEAN, 6, {}, "Hello, adventurer. How are you doing with your quest?"],
    [CARNILLEAN, 7, {}, "I believe you've been asked to leave, adventurer."],
    [HAZEEL, 4, {}, "Hello, adventurer. I hear your quest is going well."],
    [HAZEEL, 5, {}, "Hello, adventurer. Such a terrible shame about Scruffy. I wonder if the family will ever fully recover."],
    [HAZEEL, 6, {}, "Hello, adventurer. I hear your quest is going well."],
    [HAZEEL, 7, {}, "Hello, adventurer. How is your quest going?"],
  ]) {
    const { said } = await asked(t, "BUTLER_JONES", { side, stage, attributes, at: HALL });
    assert.equal(said[0], expected, `${side} ${stage}`);
  }
});

test("Ceril tells of his dog once, and owes nobody before the armour is his", async (t) => {
  const { f, said } = await asked(t, "CERIL_CARNILLEAN", { side: HAZEEL, stage: 5 });
  assert.match(said[0], /^Oh the inhumanity/);
  const told = sentAt(f, encodeVarbit(TOLD, 1));
  assert.ok(told.length >= 1);
  const line = f.said.find(({ text }) => text === "Your dog got poisoned? That's not right.");
  assert.equal(told[0], line.tick, "the varbit goes out with the player's line");
  await h.talk(f, own(f, h.core.NpcIdentifiers.CERIL_CARNILLEAN));
  assert.match(answers(await play(f))[0], /^Oh the misery\.\.\. How could someone/);

  const empty = await asked(t, "CERIL_CARNILLEAN", { stage: 6 });
  assert.match(empty.said[0], /^That's Sir Ceril to you/);
  const paid = await asked(t, "CERIL_CARNILLEAN", { stage: 7 });
  assert.match(paid.said[0], /^I owe you nothing/);
});

const mark = (f) => f.player.getInventory().getAmount(h.core.ItemIdentifiers.HAZEELS_MARK);

test("Clivet offers his amulet again to a player who had no room, and replaces a lost one", async (t) => {
  const f = enter(t, { side: HAZEEL, stage: 5, at: CAVE, items: Array(28).fill("BUCKET") });
  const talk = async () => {
    await h.talk(f, own(f, h.core.NpcIdentifiers.CLIVET));
    return answers(await play(f));
  };
  assert.match((await talk())[0], /^Yes, we heard all about it/);
  const line = f.said.find(({ text }) => text === "For that, you'll need this.");
  assert.equal(sentAt(f, encodeVarbit(SEWER_CHAT, 1))[0], line.tick);
  assert.equal(mark(f), 0);
  assert.equal((await talk())[0], "Here, you'll need this.");
  assert.equal(mark(f), 0, "still no room");
  assert.match(f.messages.at(-1).text, /^Clivet tries to give you an amulet/);
  f.player.getInventory().deleteNumber(h.core.ItemIdentifiers.BUCKET, 5);
  assert.equal((await talk())[0], "Here, you'll need this.");
  assert.equal(mark(f), 1);
  assert.match((await talk())[0], /^Use the raft here to enter our hideout/);
  f.player.getInventory().deleteNumber(h.core.ItemIdentifiers.HAZEELS_MARK, 1);
  assert.match((await talk())[0], /^Careless!/);
  assert.equal(mark(f), 1);
  h.quest().setStage(f.player, 6);
  assert.match((await talk())[0], /Glory to Hazeel!$/);
});

/** [stage, side, first answer] per NPC, spawned as the world has them. Once it is over, Secrets of the North has the family. */
const HOUSEHOLD = {
  PHILIPE_CARNILLEAN: [
    [0, CARNILLEAN, /^What have you brought me/], [2, CARNILLEAN, /^Mommy said you're here/], [6, CARNILLEAN, /^Mommy said/], [7, CARNILLEAN, /^Daddy says/],
    [4, HAZEEL, /^Mommy said/], [5, HAZEEL, /^Someone killed Scruffy/], [7, HAZEEL, /^Someone killed/],
  ],
  CLAUS_THE_CHEF: [
    [0, CARNILLEAN, /^Sorry, can't stop/], [2, CARNILLEAN, /^Sorry, can't stop/], [7, CARNILLEAN, /^Hello\. How are you today/],
    [4, HAZEEL, /^You're that adventurer/], [5, HAZEEL, /^Hello there\. Caught any/], [7, HAZEEL, /^I just don't understand it/],
  ],
  HENRYETA_CARNILLEAN: [
    [2, CARNILLEAN, /^Oh, hello\. I'm afraid/], [6, CARNILLEAN, /^Oh, hello\. I'm afraid/], [7, CARNILLEAN, /^You! Don't think/],
    [4, HAZEEL, /^Oh, hello\. I hope/], [5, HAZEEL, /^Those hooligans/], [7, HAZEEL, /^I'm sorry\. I am far too upset/],
  ],
  GUARD_181: [
    [2, CARNILLEAN, /^Hello there\. I hear you're after/], [7, CARNILLEAN, /^Hello, adventurer\. I hear you accused/], [9, CARNILLEAN, /^Well look who it is/],
    [4, HAZEEL, /^Hello there\. I hear you're after/], [5, HAZEEL, /^Today is a dark day/], [7, HAZEEL, /^Hello, adventurer\. I hope you find/],
  ],
};
for (const [npc, talks] of Object.entries(HOUSEHOLD)) {
  test(`${npc}, by the Wiki's sections`, async (t) => {
    for (const [stage, side, expected] of talks) {
      const f = enter(t, { side, stage });
      const [x, y, z] = MANSION;
      await h.talk(f, h.spawn(f, h.core.NpcIdentifiers[npc], [x - 1, y, z]));
      const lines = await play(f);
      assert.match(answers(lines)[0] ?? "", expected, `${side} ${stage} ${JSON.stringify(lines)}`);
      assert.ok(!f.messages.some(({ text }) => /not (yet )?available|isn't available/i.test(text)), JSON.stringify(f.messages));
      if (npc === "PHILIPE_CARNILLEAN") assert.equal(lines.filter((_, i) => i < 2 && lines[i].who === "PLAYER").length, 1, "one greeting");
    }
  });
}
