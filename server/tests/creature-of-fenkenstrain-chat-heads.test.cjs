// Run after `yarn build`: node --test tests/creature-of-fenkenstrain-chat-heads.test.cjs
//
// Creature of Fenkenstrain's chat heads as public recordings on normal worlds show them: rsprox.com
// f7b90a4870f943268c4ce094d791a998 (f7b9) and 90c11a149529499885bd2ed3740537b8 (90c1), revision 243, play every talk of the
// quest and agree on every line; rsprox.net 369, revision 231, has the two after it. Real packets, every plugin, the real
// transcripts; what is checked is the head the client is sent.
const { before, after, test } = require("node:test");
const { encodeWidgetSetAnimation } = require("../dist/net/protocol/ClientProtocol");
const { h, assert, STAGE, setup, enter, beside, play, send, clickLoc, itemId, locId } = require("./creature-of-fenkenstrain-harness.cjs");

const PLAYER_HEAD = (217 << 16) | 2, NPC_HEAD = (231 << 16) | 2, DEFAULT_HEAD = 589;
const ALL_PARTS = ["DECAPITATED_HEAD_2", "TORSO", "ARMS", "LEGS"];
const FENKENSTRAIN = "fenk_fenkenstrain", GARDENER = "fenk_gardener_multi_2", CREATURE = "fenk_creature", ROLOGARTH = "fenk_creature_released";
const SPOKEN = 1 << 9; // the ghostspeak box has been shown
const BAR = [3492, 3474, 0];

/** Every head as the recordings send it, read from their packets and not from the plugin's file: speaker, words, animation. */
const RECORDED = {
  player: {
    "What exactly is in the jar?": 588,
    "Err...pickled brain from what animal?": 588,
    "I'll buy one, please.": 588,
    "Yes, if it pays well.": 588,
    "Okay...": 592,
    "Is there anything you'd like me to do for you, sir?": 554,
    "Err...yes, that's what I said.": 592,
    "Stuff?": 554,
    "What kind of stuff?": 554,
    "Go on...": 596,
    "Right...okay...if you insist.": 596,
    "What happened to your head?": 554,
    "Oh yes, dreadful bad luck.": 588,
    "Would you show me where the place was?": 588,
    "I have some body parts for you.": 588,
    "Really?": 562,
    "And what power is this?": 588,
    "Sorry, can't make lightning, you've got the wrong man-": 562,
    "Repair the lightning conductor, right. Can I have a break, soon? By law I'm entitled to 15 minutes every-": 563,
    "Do you know where the key to the shed is?": 554,
    "Who are - were - you?": 588,
    "So the castle wasn't really abandoned when he found it?": 588,
    "I found your brain in a jar in Canifis, so he must have sold you too.": 589,
    "That's it - I'm leaving this dreadful place, whether I get paid or not. Is there anything I can do for you before I leave?": 590,
    "So did it work, then?": 588,
    "I can't see it anywhere.": 562,
    "So the creature wasn't all you'd hoped, then?": 562,
    "Oh, I see, we're developing a sense of right and wrong now are we?": 563,
    "Bit late for that, I'd say.": 562,
    "What do you want me to do about it?": 562,
    "I am commanded to destroy you, creature!": 588,
    "Are you feeling okay?": 554,
    "You don't look very dangerous.": 588,
    "You really don't know, do you? Have a look for yourself.": 589,
    "I'm sorry. I suppose I'm partly to blame for this.": 588,
    "I stole the Ring of Charos from Fenkenstrain.": 567,
    "Do you want the ring back? It is yours after all.": 588,
    "How are you?": 588
  },
  Roavar: {
    "You're interested in our speciality, I see. Would you like to buy some?": 589,
    "Pickled brain, my friend. Only 50 gold to you.": 588,
    "Animal? Don't be disgusting, man! No, this is a human brain - only the best for my customers.": 589,
    "A very wise choice, [sir/miss]. Don't eat it all at once, savour every morsel - that's my advice to you.": 589
  },
  "Dr Fenkenstrain": {
    "Have you come to apply for the job?": 588,
    "I'll have to ask you some questions first.": 588,
    "How would you describe yourself in one word?": 588,
    "Mmmm, I see.": 588,
    "Just one more question. What would you say is your greatest skill?": 589,
    "Looks like you're just the [man/woman] for the job! Welcome aboard!": 589,
    "Yes, there is. You're highly skilled at grave-digging, yes?": 588,
    "Excellent. Now listen carefully.": 588,
    "I need you to find some...stuff...for me.": 588,
    "That's what I said...stuff.": 588,
    "Well...dead stuff.": 588,
    "I need you to get me enough dead body parts for me to stitch together a complete body, which I plan to bring to life.": 590,
    "Great, you've brought me some arms.": 588,
    "Excellent, you've brought me some legs.": 588,
    "Splendid, you've brought me a torso.": 588,
    "Fantastic, you've brought me a head.": 588,
    "Superb!! Those are all the parts I need. Now to sew them together ...": 589,
    "Oh bother! I haven't got a needle or thread!": 588,
    "Go and get me a needle, and I'll need 5 lots of thread.": 588,
    "Where are my needle and thread, [player name]?": 588,
    "Ah, a needle. Wonderful.": 588,
    "Some thread, excellent.": 588,
    "Perfect. But I need one more thing from you - flesh and bones by themselves do not make life.": 589,
    "I have honed to perfection an ancient ritual that will give life to this creature, but for this I must harness the very power of Nature.": 590,
    "The power of lightning.": 588,
    "Silence your insolent tongue! The storm that brews overhead will create the lightning. What I need you to do is to repair the lightning conductor on the balcony above.": 591,
    "Repair the conductor and BEGONE!!!": 588,
    "Yes, I'm afraid it did, [player name] - all too well.": 588,
    "I tricked it into going up to the Tower, and there it remains, imprisoned.": 589,
    "...oh, what have I done...": 588,
    "I have no control over it! It's coming to get me!": 588,
    "Destroy it!!! Take the key to the Tower and take back the life I never should have granted!!!": 589
  },
  "Gardener Ghost": {
    "Oi was in the old 'aunted Forest to the south, diggin' a pit for moi old maaster, old Fenkenstrain, when would you believe it, someone chops me head off. Awful bad luck, weren't it?": 591,
    "So oi thinks to meself, I don't needs any 'ead to be gettin on with me gardenin', long as I got me hands and me spade.": 590,
    "Well, oi s'pose oi've got 10 minutes to spare.": 588,
    "Got it right 'ere in my pocket. Here you go.": 588
  },
  "Fenkenstrain's Monster": {
    "No - it was him I wager - Fenkenstrain - wasn't it? He's brought me back to life!": 589,
    "I was Rologarth, Lord of the North Coast - this castle was once mine. Fenkenstrain was the castle doctor.": 589,
    "Is that what he told you? No, no, this castle was once full of people and life. Fenkenstrain advised me to sell them to the vampyres, which - I am sad to say - I did.": 590,
    "Of that I will not speak. There lie memories that should rest with the dead, the living unable to bear them.": 589,
    "Only one - please stop Fenkenstrain from carrying on his experiments, once and for all, so that no other poor soul has to endure suffering such as that of my people and I.": 591,
    "Oh that's *hic* not very *hic* nice ...": 588,
    "Abso *hic* lutely. Never *buuurrp* better.": 588,
    "How *hic* do I look?": 588,
    "AAAAARRGGGGHHHH!": 588
  },
  Rologarth: {
    "How goes it, friend?": 588,
    "I saw him climb up into the Tower to hide. It doesn't matter - soon the werewolves will come for him, and his experiments will be forever ceased.": 590,
    "No, you keep it, my friend. Werewolves hunger for the scent of live flesh - I have no need for the ring. I have my castle back, if not my soul.": 590
  }
};
const LINES = Object.values(RECORDED).reduce((sum, lines) => sum + Object.keys(lines).length, 0);

/** [talk, recordings and ticks, NPC, options, menu picks, its number of spoken lines]. */
const TALKS = [
  ["the interview", "f7b9 709-787, 90c1 608-675", FENKENSTRAIN, {}, ["Yes.", "Braindead", "Grave-digging"], 21],
  ["the gardener's head", "f7b9 921-946, 90c1 806-826", GARDENER, { place: "garden", stage: STAGE.PARTS, amulet: true, bits: SPOKEN }, ["What happened to your head?"], 6],
  ["the parts handed in", "f7b9 1424-1450, 90c1 1477-1500", FENKENSTRAIN, { stage: STAGE.PARTS, items: ALL_PARTS }, ["I have some body parts for you."], 8],
  ["the needle and thread", "f7b9 1464-1510, 90c1 1514-1559", FENKENSTRAIN, { stage: STAGE.SEWING, items: ["NEEDLE", ...Array(5).fill("THREAD")] }, [], 12],
  ["the shed's key", "f7b9 1537-1541, 90c1 1589-1593", GARDENER, { place: "garden", stage: STAGE.CONDUCTOR, amulet: true, bits: SPOKEN }, ["Do you know where the key to the shed is?"], 2],
  ["after the lightning", "f7b9 1871-1907, 90c1 2129-2160", FENKENSTRAIN, { stage: STAGE.REPAIRED }, [], 11],
  ["the creature", "f7b9 1963-2035, 90c1 2218-2279", CREATURE, { place: "tower", stage: STAGE.LOOSE }, [], 18],
  ["Lord Rologarth after the quest", "rsprox.net 369 2153-2158", ROLOGARTH, { stage: STAGE.COMPLETE }, [], 5],
  ["the gardener after the quest, without the amulet", "rsprox.net 369 2448", GARDENER, { place: "garden", stage: STAGE.COMPLETE }, [], 1],
];

before(setup);
after(h.teardown);

const spoken = (lines) => lines.filter(({ who, npcId }) => who === "PLAYER" || npcId !== undefined);
const HEADS = Array.from({ length: 80 }, (_, i) => 550 + i);
/** The head each line reached the client with, on the tick the line did. */
const sentHead = (f, { who, tick }) => f.packets.filter((entry) => entry.tick === tick)
  .flatMap(({ packet }) => HEADS.filter((head) => packet.equals(Buffer.from(encodeWidgetSetAnimation(who === "PLAYER" ? PLAYER_HEAD : NPC_HEAD, head))))).at(-1);

const seen = new Set();
/** Checks every line of a talk against RECORDED, each by its own speaker and words. */
function checkHeads(f, lines, count) {
  const shownAs = (text) => text.replace("[player name]", f.player.getUsername()).replace("[sir/miss]", "sir").replace("[man/woman]", "man");
  for (const line of lines) {
    const speaker = line.who === "PLAYER" ? "player" : line.who === "Lord Rologarth" ? "Rologarth" : line.who;
    const words = Object.keys(RECORDED[speaker] ?? {}).find((text) => shownAs(text) === line.text);
    assert.ok(words, `recorded: ${line.who}: ${line.text}`);
    seen.add(`${speaker}: ${words}`);
    assert.equal(sentHead(f, line), RECORDED[speaker][words], `${line.who}: ${line.text}`);
  }
  assert.equal(lines.length, count);
}

for (const [name, source, npc, options, picks, count] of TALKS) {
  test(`${name} (${source}): every line has its recorded head`, async (t) => {
    const f = enter(t, options);
    await h.talk(f, beside(f, npc));
    checkHeads(f, spoken(await play(f, picks)), count);
  });
}

test("Roavar's sale, from Take on the jar (f7b9 604-632, 90c1 and 062f9a69 6595-6620)", async (t) => {
  const f = enter(t, { place: "pub" });
  f.player.getInventory().add(new h.core.Item(h.core.ItemIdentifiers.COINS, 50), false);
  const jar = h.core.ItemOnGroundManager.registerLocation(f.player, new h.core.Item(itemId("PICKLED_BRAIN"), 1), new h.core.Location(...BAR));
  await send(f, { type: "ground_item_action", itemId: itemId("PICKLED_BRAIN"), x: BAR[0], y: BAR[1], option: "Take" });
  const lines = spoken(await play(f, ["I'll buy one."]));
  h.core.ItemOnGroundManager.deregister(jar);
  checkHeads(f, lines, 7);
});

test("the talks above say every recorded line, and the plugin's file holds those and no others", () => {
  assert.equal(seen.size, LINES);
  assert.deepEqual(require("../plugins/quests/data/creature-of-fenkenstrain-chatheads.json"), RECORDED);
});

test("a line no public recording shows keeps the default head", async (t) => {
  const f = enter(t, { stage: STAGE.CONDUCTOR });
  await h.talk(f, beside(f, FENKENSTRAIN));
  assert.deepEqual(spoken(await play(f)).map((line) => sentHead(f, line)), [DEFAULT_HEAD, DEFAULT_HEAD, DEFAULT_HEAD]);
});

// "Okay..." is in both quests: 592 to Dr Fenkenstrain, 588 to the Strange Old Man (His Faithful Servants).
const OLD_MANS_OKAY = 588;
const WEST = [3542, 3558], CLOCK = [3540, 3545];
for (const [name, search] of [
  ["alone", null],
  ["after a book from the bookcase", async (f) => { await clickLoc(f, locId("fenk_bookcase"), WEST); await play(f, ["The Joy of Gravedigging"]); }],
  ["after a bookcase's menu closed with Escape", async (f) => { await clickLoc(f, locId("fenk_bookcase"), WEST); h.ticks(f, 3); await send(f, { type: "interface_close" }); }],
  ["after winding the clock", async (f) => { await clickLoc(f, locId("fenk_clock"), CLOCK); await play(f); }],
  ["straight from the clock's box", async (f) => { await clickLoc(f, locId("fenk_clock"), CLOCK); h.ticks(f, 3); assert.ok(h.shown(f)); }],
]) {
  test(`another quest's "Okay..." keeps its own head: ${name}`, async (t) => {
    const f = enter(t, { stage: STAGE.PARTS, done: ["priest_in_peril"] });
    if (search) {
      f.player.moveTo(new h.core.Location(name.includes("clock") ? 3540 : 3542, name.includes("clock") ? 3544 : 3557, 1));
      h.ticks(f, 2);
      await search(f);
    }
    const from = f.tick;
    await h.talk(f, beside(f, h.core.NpcIdentifiers.STRANGE_OLD_MAN));
    const okay = (await play(f, ["I'll be back soon."])).find(({ who, text, tick }) => who === "PLAYER" && text === "Okay..." && tick >= from);
    assert.ok(okay, "said");
    assert.equal(sentHead(f, okay), OLD_MANS_OKAY);
  });
}
