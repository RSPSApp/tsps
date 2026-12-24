// Run after `yarn build`: node --test tests/nature-spirit-chat-heads.test.cjs
//
// The chat heads of Nature Spirit as public recordings on normal worlds show them
// (docs/quests/nature-spirit/README.md lists them). Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const CHATHEADS = require("../plugins/quests/data/nature-spirit-chatheads.json");

const NPC_HEAD = (231 << 16) | 2;
const PLAYER_HEAD = (217 << 16) | 2;
const DREZEL = 9805, FILLIMAN = 943, NATURE_SPIRIT = 944;
const MIRROR = 2966, JOURNAL = 2967, FUNGUS = 2970, SILVER_SICKLE = 2961, WOLFBANE = 2952;
const INVENTORY = 149 << 16, GROTTO_ENTRANCE = 3516;
const MAUSOLEUM = [3440, 9895, 0], CAMP = [3440, 3336, 0], GROTTO = [3443, 9738, 0];
const SHOWN = new Set();

before(async () => {
  h.key = "nature_spirit";
  await h.setup([[3440, 3337], [3442, 9739], [3439, 9894]], { definitions: true });
});
after(h.teardown);

const talkTo = (npcId, tile) => (f) => h.talk(f, h.spawn(f, npcId, tile));
const show = (itemId) => async (f) => {
  const npc = h.spawn(f, FILLIMAN, CAMP);
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === itemId);
  await h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId, slot, widgetId: INVENTORY });
};
/** Lays an item on a stone with Filliman there. */
const offer = (itemId, objectId, [x, y]) => async (f) => {
  await h.clickObject(f, GROTTO_ENTRANCE, [3440, 3337]);
  f.player.getPacketSender().sendInterfaceRemoval();
  h.tick(f);
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === itemId);
  await h.dispatch(f, { type: "item_on_object", objectId, x, y, itemId, slot, widgetId: INVENTORY });
};
const beside = ([x, y, z]) => [x, y - 1, z];
const OFFERED = { "nature-spirit:fungus-offering": true, "nature-spirit:spell-offering": true };

/** [talk, stage, where its NPC stands, how it starts, picks, [head, first words] of its recorded lines in order, items, attributes] */
const TALKS = [
  // b63de824bdba4e69aa92d65753388aa8 ticks 2959-2970, bf485a952c0e4e8f80e94685235f2e6e ticks 1403-1450
  ["Drezel's request", 0, MAUSOLEUM, talkTo(DREZEL, MAUSOLEUM), ["Well, what is it, I may be able to help?", "Yes."], [
    [555, "Hello again, Drezel."], [589, "Well... there is something"], [588, "Well, what is it"], [557, "There's a man called Filliman"],
    [589, "I must warn you"], [588, "Yes, I'll go"], [588, "That's great! Many thanks!"], [591, "Now, please be aware"],
    [590, "Please take this food"], [589, "Don't worry, if he's there"]], [WOLFBANE]],
  // b63de824 ticks 2986-2989
  ["Drezel, while Filliman isn't found", 5, MAUSOLEUM, talkTo(DREZEL, MAUSOLEUM), [], [
    [588, "Hello again!"], [588, "Have you managed"], [588, "No not yet."], [588, "Please go and look for him"]], [WOLFBANE]],
  // b63de824 ticks 3137-3144, bf485a95 ticks 1604-1625, its goodbye e4757109 tick 840, 59a6ff70 tick 896, 7be30aa0 tick 7305, f2d78b67 tick 10446
  ["meeting Filliman", 10, CAMP, talkTo(FILLIMAN, CAMP), ["How long have you been a ghost?", "Ok, thanks."], [
    [554, "Hello?"], [572, "Oh, I understand you!"], [588, "How long have you been"], [611, "What?! Don't be preposterous!"],
    [589, "But it's true, you're a ghost"], [613, "Don't be silly, I can see you"], [554, "Ok thanks."]]],
  // b63de824 ticks 3166-3173, bf485a95 ticks 1654-1680
  ["the mirror", 15, CAMP, show(MIRROR), [], [
    [589, "Here take a look at this"], [557, "Well, that is the most peculiar"], [554, "visage apparent."], [590, "That's because you're dead!"],
    [612, "I think you might be right"], [611, "It must be a sign"]], [MIRROR]],
  // bf485a95 ticks 1702-1714
  ["the lost journal", 25, CAMP, talkTo(FILLIMAN, CAMP), [], [
    [588, "Hello again.."], [612, "Oh, hello... Sorry"], [588, "Where did you put it?"], [612, "Well, if I knew that"]]],
  // b63de824 ticks 3208-3211, bf485a95 ticks 1735-1747
  ["the journal", 25, CAMP, show(JOURNAL), [], [
    [588, "Here, I found this"], [567, "My journal!"], [612, "It's all coming back to me now."]], [JOURNAL]],
  // b63de824 ticks 3219-3231, bf485a95 ticks 1756-1796
  ["his plan", 30, CAMP, talkTo(FILLIMAN, CAMP), ["How can I help?"], [
    [613, "Thanks for the journal"], [588, "How can I help?"], [613, "Will you help me"], [588, "I might be interested"],
    [613, "Well, the book says"], [588, "Well, that does seem a bit vague."], [613, "Hmm, it does"], [613, "This spell needs to be cast"],
    [588, "Blessed, what does that do?"], [613, "It is required"]]],
  // b63de824 ticks 3307-3315, bf485a95 ticks 1847-1873
  ["the blessing", 35, MAUSOLEUM, talkTo(DREZEL, MAUSOLEUM), [], [
    [590, "Hello again! I'm helping Filliman"], [605, "But you haven't sneezed!"], [605, "You're so funny!"], [614, "But can you bless me?"],
    [589, "Very well my friend"], [591, "There you go my friend"], [567, "Many thanks!"]], [WOLFBANE]],
  // b63de824 ticks 3323-3329
  ["Drezel after the blessing", 40, MAUSOLEUM, talkTo(DREZEL, MAUSOLEUM), [], [
    [567, "How's life been treating you"], [588, "Not so bad!"], [569, "It's funny, because"], [588, "I serve Saradomin"], [567, "Fair enough!"]], [WOLFBANE]],
  // b63de824 ticks 3506-3509, bf485a95 ticks 2043-2051
  ["the fungus on its stone", 50, CAMP, talkTo(FILLIMAN, CAMP), [], [
    [588, "Did you manage to get"], [589, "I picked a fungus"], [590, "Wonderful, the mushroom"]]],
  // e4757109 ticks 1437-1456, 7be30aa0 ticks 7905-7929, f2d78b67 ticks 11014-11033
  ["the fungus in the pack", 50, CAMP, talkTo(FILLIMAN, CAMP), ["Ok, thanks."], [
    [588, "Did you manage to get"], [588, "Yes, I have a fungus here"], [590, "Wonderful, the mushroom"], [588, "Ok, thanks."]], [FUNGUS]],
  // e4757109 ticks 1468, 1480, 7be30aa0 ticks 7942, 7957
  ["a right offering", 55, CAMP, offer(FUNGUS, 3527, [3439, 3336]), [], [[588, "Aha, yes, that seems right"]], [FUNGUS]],
  // b63de824 ticks 3521-3530, bf485a95 ticks 2058-2075
  ["the ritual", 55, CAMP, talkTo(FILLIMAN, CAMP), ["I think I've solved the puzzle!"], [
    [589, "Hello again! I don't suppose"], [588, "I think I've solved the puzzle!"], [590, "Oh really.."], [569, "Aha, everything seems to be in place!"]], [], OFFERED],
  // b63de824 ticks 3548-3580, bf485a95 ticks 2091-2114
  ["the transformation", 65, GROTTO, talkTo(FILLIMAN, GROTTO), [], [
    [590, "Well, hello there again"], [589, "I must complete the transformation"], [591, "Hmmm, good, the transformation is complete."],
    [588, "A silver sickle? What's that?"], [591, "The sickle is the symbol"]]],
  // b63de824 ticks 3587-3589, bf485a95 ticks 2123-2158
  ["the sickle", 70, GROTTO, talkTo(NATURE_SPIRIT, GROTTO), [], [
    [588, "Have you brought me the silver sickle?"], [588, "Yes, here it is."], [591, "My friend, I will bless it"], [591, "Now you can go forth"],
    [591, "Before I can make this grotto"], [590, "You'll need this in order"]], [SILVER_SICKLE]],
  // b63de824 ticks 3836-3856, d30354628ae147f1862ab1a8685d2e2a ticks 473-532
  ["the end", 105, GROTTO, talkTo(NATURE_SPIRIT, GROTTO), [], [
    [589, "Hello again my friend, have you defeated"], [589, "Yes, I've killed all three"], [591, "Many thanks my friend"], [589, "Welcome to my Altar"]]],
];

const SCROLL_CLOSE = { type: "widget_action", groupId: 153, widgetId: (153 << 16) | 16, slot: -1, itemId: -1, opId: 1, childIndex: -1 };

/** Plays a talk; each spoken line with the head sent for it. */
async function play(t, [, stage, tile, start, picks, , items = [], attributes = {}]) {
  const f = h.actor(t, { stage, at: beside(tile), amulet: true, items, attributes, done: ["priest_in_peril", "the_restless_ghost"] });
  const sender = f.player.getPacketSender();
  const animate = sender.sendInterfaceAnimation.bind(sender);
  const heads = {};
  sender.sendInterfaceAnimation = (uid, animation) => { heads[uid] = animation; return animate(uid, animation); };
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  await start(f);
  const seen = [], left = [...picks];
  for (let i = 0, idle = 0; i < 90 && idle < 14; i++) {
    const line = h.shown(f);
    if (!line) {
      if (++idle === 13 && stage === 105 && h.stage(f) === 110 && seen.length === 3) {
        await h.dispatch(f, SCROLL_CLOSE);
        idle = 0;
      } else h.tick(f);
      continue;
    }
    idle = 0;
    if (line.who === "menu") {
      if (!left.length) break;
      await h.choose(f, left.shift());
      continue;
    }
    if (line.npcId !== undefined || line.who === "PLAYER") seen.push([heads[line.who === "PLAYER" ? PLAYER_HEAD : NPC_HEAD], line.text, line.who]);
    await h.continueLine(f);
  }
  return seen;
}

for (const talk of TALKS) {
  test(`${talk[0]}: every recorded line has its head`, async (t) => {
    const seen = await play(t, talk), expected = talk[5];
    const cut = seen.slice(0, expected.length).map(([head, text], i) => [head, text.slice(0, expected[i][1].length)]);
    assert.deepEqual(cut, expected, JSON.stringify(seen));
    for (const [, words] of expected) SHOWN.add(`${talk[2] === MAUSOLEUM ? "drezel" : "spirit"}|${words}`);
  });
}

test("every line in the data is one of those above", () => {
  const missing = [];
  for (const section of ["drezel", "spirit"]) {
    for (const words of [...Object.keys(CHATHEADS[section].player), ...Object.keys(CHATHEADS[section].npc)]) {
      if (![...SHOWN].some((entry) => words.startsWith(entry.slice(section.length + 1)) && entry.startsWith(`${section}|`))) missing.push(words);
    }
  }
  for (const words of Object.values(CHATHEADS.variants).flatMap((lines) => Object.keys(lines))) if (!SHOWN.has(`spirit|${words}`)) missing.push(words);
  assert.deepEqual(missing, []);
});

test("a line no recording shows keeps the default head", async (t) => {
  const seen = await play(t, ["", 10, CAMP, talkTo(FILLIMAN, CAMP), ["What's it like being a ghost?"]]);
  assert.deepEqual(seen.find(([, text]) => text.startsWith("Oh, it's quite....")).slice(0, 1), [589], JSON.stringify(seen));
});
