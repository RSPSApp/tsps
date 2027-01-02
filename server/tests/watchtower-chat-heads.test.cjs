// Run after `yarn build`: node --test tests/watchtower-chat-heads.test.cjs
//
// The chat heads of Watchtower, as the public rsprox.com recordings on normal worlds and one private capture show them
// (docs/quests/watchtower/README.md, "Chat heads"). Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const HEADS = require("../plugins/quests/data/watchtower-chatheads.json");
const NPC_HEAD = (231 << 16) | 2, PLAYER_HEAD = (217 << 16) | 2;
const BITS = "quest.watchtower.bits", VARBITS = "watchtower:varbits";
const SHAMANS = [3131, 3132, 3133, 3134, 3135, 3136];
const WIZARD = 4397, TOP_FLOOR = [2548, 3116, 2];

const bits = (...set) => ({ [BITS]: set.reduce((all, bit) => all | (1 << bit), 0) });
const varbits = (...ids) => ({ [VARBITS]: Object.fromEntries(ids.map((id) => [id, 1])) });
const talkTo = (npcId, at) => ({ at, start: (f) => h.talk(f, h.spawn(f, npcId, [at[0] + 1, at[1], at[2]])) });
const open = (id, at, object, op) => ({ at, start: (f) => h.clickObject(f, id, object, op) });
const wizard = talkTo(WIZARD, TOP_FLOOR);
const use = (npcId, at, item) => ({ at, start: async (f) => {
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  const npc = h.spawn(f, npcId, [at[0] + 1, at[1], at[2]]), itemId = h.core.ItemIdentifiers[item];
  const slot = f.player.getInventory().getItems().findIndex((held) => held?.getId() === itemId);
  await f.connection.dispatch([{ type: "item_on_npc", targetIndex: npc.getIndex(), itemId, slot, widgetId: 149 << 16 }]);
  for (let i = 0; i < 20 && !h.shown(f); i++) h.tick(f);
} });
/** The mad skavid greets with one of four phrases, picked by `roll`. */
const madSkavid = (roll) => ({ at: [2522, 9412, 0], start: (f) => { f.t.mock.method(Math, "random", () => roll); return talkTo(4375, [2522, 9412, 0]).start(f); } });
const shaman = (killed, line) => [`a shaman destroyed: ${line}`, use(6213, [2596, 9433, 0], "MAGIC_OGRE_POTION"), 10, [], [567],
  { items: ["MAGIC_OGRE_POTION"], attributes: varbits(...SHAMANS.slice(0, killed)) }];

/**
 * [talk, how it starts, stage, picks, the recorded heads of its spoken lines in order, { items, attributes }].
 * Ticks: rsprox.com c526cb2390354bd5854b3d1e4a3718ce / 950ecc9a156649e2a304a68641c635e9 unless named.
 */
const TALKS = [
  // t5115-5242 / t15980-16071
  ["the start", wizard, 0, ["What's the matter?", "So how come the spell doesn't work?", "Yes."],
    [575, 588, 575, 588, 611, 588, 610, 610, 611, 588, 590, 613, 588, 610, 575, 614, 575, 614, 588, 567, 567, 588, 590, 567, 591, 589]],
  // t5281 / t16115
  ["the fingernails", open(2799, [2544, 3133, 0], [2544, 3134]), 1, [], [555]],
  // t5309 / t16139
  ["the tower guard", open(2833, [2545, 3111, 0], [2544, 3111]), 1, [], [588]],
  // t5333-5437 / t16159-16232
  ["the fingernails shown", wizard, 1, ["What do you suggest I do?", "So what do I do?"],
    [567, 567, 588, 575, 567, 575, 589, 588, 576, 588, 588, 575, 589, 588, 575, 567, 575, 590, 588, 589, 588, 588, 570], { items: ["FINGERNAILS"] }],
  // t5555-5586 / t16350-16373
  ["Og", talkTo(4364, [2506, 3113, 0]), 2, ["I seek entrance to the city of ogres."], [575, 588, 614, 589, 554, 590, 589]],
  // t5647-5681 / t16437-16462
  ["Grew", talkTo(4365, [2512, 3083, 0]), 2, ["Don't eat me; I can help you."], [615, 588, 567, 571, 562, 568, 588, 568]],
  // t5868-5907 / t16633-16661
  ["Toban", talkTo(4366, [2576, 3029, 0]), 2, ["I seek entrance to the city of ogres.", "I could do something for you..."],
    [575, 588, 567, 588, 588, 588, 568, 589]],
  // t5916-5925 / t16667-16674
  ["Toban and the dragon bones", talkTo(4366, [2576, 3029, 0]), 2, ["When I say I will get something, I get it!"], [568, 567, 568],
    { items: ["DRAGON_BONES"], attributes: bits(0) }],
  // t6056-6064 / t16781-16786
  ["Grew and the tooth", talkTo(4365, [2512, 3083, 0]), 2, ["I have it."], [588, 567, 569], { items: ["OGRE_TOOTH"], attributes: bits(2) }],
  // t6101-6108 / t16823-16830
  ["Og and his gold", talkTo(4364, [2506, 3113, 0]), 2, ["I have your gold."], [588, 567, 568], { items: ["TOBANS_GOLD"], attributes: bits(4) }],
  // t6245-6284 / t16948-16973
  ["the relic's parts", wizard, 2, [], [588, 589, 588, 588, 588, 588, 569, 568], { items: ["RELIC_PART_1", "RELIC_PART_2", "RELIC_PART_3"] }],
  // 34f6e1d09bac451abee0e0fa56a32c06 t1494-1504
  ["the way into the city asked about", wizard, 3, [], [568, 610, 591, 568]],
  // t5776 / t16555
  ["out of Toban's tunnel", open(2811, [2500, 2988, 0], [2499, 2989]), 2, [], [571]],
  // t6451-6459 / t17128-17133
  ["the north-west guard's refusal (recorded with the relic carried)", talkTo(4370, [2504, 3062, 0]), 3, [], [616, 567]],
  // t6463-6485 / t17136-17145
  ["the north-west guard and the relic", talkTo(4370, [2504, 3062, 0]), 3, [], [567, 554, 567, 568], { items: ["OGRE_RELIC"] }],
  // t6581-6600 / t17237-17254
  ["the battlement guard", talkTo(4371, [2501, 3014, 0]), 4, ["But I am a friend to ogres..."], [615, 554, 589, 554, 567]],
  // t6610-6624 / t17261-17272
  ["the battlement guard and the rock cake", talkTo(4371, [2501, 3014, 0]), 4, [], [589, 588, 568], { items: ["ROCK_CAKE"], attributes: varbits(3120) }],
  // t6659-6685 / t17302-17322
  ["the gap", { at: [2530, 3025, 0], start: (f) => { h.spawn(f, 4372, [2529, 3023, 0]); return h.clickObject(f, 2830, [2530, 3026]); } }, 4, ["Okay, I'll pay it."],
    [589, 555, 567, 588, 567, 567], { items: [["COINS", 20]] }],
  // t6700-6754 / t17337-17374
  ["the city guard's riddle", talkTo(4373, [2541, 3033, 0]), 4, ["I seek passage into the skavid caves"], [614, 588, 575, 588, 555, 589, 590, 590, 589, 590]],
  // t6766-6769 / t17385-17387
  ["the city guard and the death rune", talkTo(4373, [2541, 3033, 0]), 5, [], [567, 568], { items: ["DEATH_RUNE"] }],
  // t6792 / t17407
  ["back over the gap", open(2831, [2531, 3030, 0], [2531, 3029]), 6, [], [567]],
  // t6904-6971 / t17515-17569
  ["the scared skavid", talkTo(4374, [2502, 9431, 0]), 6, ["Okay, okay, I'm not going to hurt you."],
    [571, 588, 610, 589, 571, 614, 571, 562, 592, 567, 567, 589, 590, 595]],
  // local 1002306 (revision 242, normal world 337) t2912-2914, skavid 4378; the other three are inferred from it
  ...[4378, 4376, 4377, 4379].map((id) => [`skavid ${id} before the words`, talkTo(id, [2500, 9451, 0]), 6, [], [562, 588]]),
  // t7021-7029 / t17609-17616
  ["a skavid: Cur", talkTo(4378, [2500, 9451, 0]), 6, ["Cur."], [567, 588, 567], { attributes: bits(12) }],
  // t7075-7084 / t17661-17669
  ["a skavid: Nod", talkTo(4379, [2500, 9451, 0]), 6, ["Nod."], [567, 588, 567], { attributes: bits(12) }],
  // t7150-7158 / t17724-17732
  ["a skavid: Ar", talkTo(4377, [2500, 9451, 0]), 6, ["Ar."], [567, 588, 567], { attributes: bits(12) }],
  // t7186-7194 / t17758-17766
  ["a skavid: Ig", talkTo(4376, [2500, 9451, 0]), 6, ["Ig."], [567, 588, 567], { attributes: bits(12) }],
  // t7268-7276 / t17838-17844
  ["the east guard", talkTo(4369, [2551, 3033, 0]), 4, [], [614, 567, 615]],
  // t7287-7294 / t17853-17859
  ["the east guard and the gold bar", talkTo(4369, [2551, 3033, 0]), 4, [], [554, 567, 567], { items: ["GOLD_BAR"], attributes: varbits(3118) }],
  // t7329-7343 / t17913-17923
  ["the mad skavid: Ar cur", madSkavid(0), 6, ["Gor."], [562, 588, 568, 569], { attributes: bits(12, 13, 14, 15, 16) }],
  // 4949afde480443119f8ff0991f42f31e t1101-1110
  ["the mad skavid: Gor nod", madSkavid(0.99), 6, ["Tanath."], [575, 588, 568, 569], { attributes: bits(12, 13, 14, 15, 16) }],
  // t7481 / t18047
  ["an enclave guard and the nightshade", use(4381, [2507, 3041, 0], "CAVE_NIGHTSHADE"), 7, [], [572], { items: ["CAVE_NIGHTSHADE"] }],
  // t7697-7728 / t18259-18276
  ["the recipe", wizard, 8, [], [611, 590, 590, 590, 590]],
  // t7773-7799 / t18305-18326
  ["the potion infused", wizard, 9, [], [588, 567, 567, 590, 554, 589], { items: ["POTION_3"] }],
  // t8038, 8076, 8210, 8252, 8299 / t18552, 18577, 18604, 18641, 18668
  shaman(0, "That's one destroyed..."), shaman(1, "That's the second one gone..."), shaman(2, "That's the third one dealt with..."),
  shaman(3, "There goes the fourth..."), shaman(4, "That's five! Only one more left now..."),
  // 6b87f4f9a07440109b34a2a519bc0eb6 t556
  ["the Rock of Dalgroth mined again", open(2816, [2590, 9448, 0], [2590, 9449], 2), 10, [], [576], { items: ["CRYSTAL_4", "RUNE_PICKAXE"], attributes: varbits(...SHAMANS, 3124) }],
  // t8527-8546 / t18870-18883
  ["all the crystals", wizard, 10, [], [567, 567, 567, 568, 568],
    { items: ["CRYSTAL", "CRYSTAL_2", "CRYSTAL_3", "CRYSTAL_4"], attributes: varbits(...SHAMANS) }],
  // t8614-8625 / t18951-18956
  ["the lever", open(2794, [2543, 3116, 2], [2543, 3115]), 11, [], [569, 569], { attributes: varbits(3127, 3128, 3129, 3130) }],
];

/**
 * The same for the lines whose heads the reviewer read from a private capture, local 1002306 (revision 242, normal world 337).
 * `null`: "You'll have to speak with the Watchtower Wizard about that." is 611 at its t111 and 589 at t235, and is not built.
 */
const PRIVATE_TALKS = [
  ["another wizard before the quest", talkTo(4398, TOP_FLOOR), 0, [], [554, null]],
  ["another wizard asked about the evidence", talkTo(4398, TOP_FLOOR), 1, [], [588, null]],
  ["the wizard accused of complaining", wizard, 0, ["You wizards are always complaining."],
    [575, 588, 575, 588, 611, 567, 614, 591]],
  ["the wizard's rantings", wizard, 0, ["What's the matter?", "I'm not interested in your rantings."],
    [575, 588, 575, 588, 611, 588, 610, 610, 611, 588, 590, 613, 588, 614]],
  ["the quest turned down", wizard, 0, ["What's the matter?", "So how come the spell doesn't work?", "No."],
    [575, 588, 575, 588, 611, 588, 610, 610, 611, 588, 590, 613, 588, 610, 575, 614, 575, 614, 588, 615]],
  ["the tower's ladder before the quest", open(2833, [2545, 3111, 0], [2544, 3111]), 0, [], [615]],
  ["an empty bush", open(2798, [2546, 3134, 0], [2546, 3135]), 1, [], [567]],
  ["the dagger's bush", open(2800, [2549, 3134, 0], [2549, 3135]), 1, [], [567]],
  ["the eye patch's bush", open(2801, [2546, 3129, 0], [2546, 3130]), 1, [], [568]],
  ["the robe's bush", open(2802, [2559, 3122, 0], [2559, 3123]), 1, [], [567]],
  ["the armour's bush", open(2803, [2558, 3131, 0], [2558, 3132]), 1, [], [567]],
  ["no evidence to show", wizard, 1, [], [567, 610, 611]],
  ["the robe shown", wizard, 1, [], [567, 567, 575, 589], { items: ["OLD_ROBE"] }],
  ["the caves asked about", wizard, 1, ["Shall I search the caves?", "I won't bother then."],
    [567, 567, 588, 575, 567, 575, 589, 588, 576, 588, 588, 575, 589, 588, 575, 567, 588, 614, 575], { items: ["FINGERNAILS"] }],
  ["Og threatened", talkTo(4364, [2506, 3113, 0]), 2, ["I have come to kill you."], [575, 614, 614]],
  ["Og asked for another part", talkTo(4364, [2506, 3113, 0]), 2, ["I have lost the relic part you gave me."],
    [562, 610, 615], { attributes: bits(4, 5) }],
  ["Og asked for more tasks", talkTo(4364, [2506, 3113, 0]), 2, ["Do you have any other tasks for me?"],
    [562, 588, 562], { attributes: bits(4, 5) }],
  ["Grew threatened", talkTo(4365, [2512, 3083, 0]), 2, ["You will have to kill me first."], [615, 588, 567, 614, 614]],
  ["Gorad", talkTo(4367, [2577, 3022, 0]), 2, [], [567, 615]],
  ["Grew asked for another crystal", talkTo(4365, [2512, 3083, 0]), 2, ["I've lost the crystal you gave me."],
    [614, 610, 589], { attributes: bits(2, 3) }],
  ["Grew lied to about the crystal", talkTo(4365, [2512, 3083, 0]), 2, ["I've lost the crystal you gave me."],
    [614, 610, 615], { items: ["CRYSTAL"], attributes: bits(2, 3) }],
  ["Grew asked for another part", talkTo(4365, [2512, 3083, 0]), 2, ["I've lost the relic part you gave me."],
    [614, 610, 615], { attributes: bits(2, 3) }],
  ["Grew lied to about the part", talkTo(4365, [2512, 3083, 0]), 2, ["I've lost the relic part you gave me."],
    [614, 610, 614], { items: ["RELIC_PART_2"], attributes: bits(2, 3) }],
  ["Grew asked for more", talkTo(4365, [2512, 3083, 0]), 2, ["Can I do anything else for you?"],
    [614, 588, 614], { attributes: bits(2, 3) }],
  ["Toban asked for another task", talkTo(4366, [2576, 3029, 0]), 2, ["I seek another task."],
    [562, 588, 593], { attributes: bits(0, 1) }],
  ["Toban lied to", talkTo(4366, [2576, 3029, 0]), 2, ["I can't find the relic part you gave me."],
    [562, 610, 615], { items: ["RELIC_PART_3"], attributes: bits(0, 1) }],
  ["the relic lost", wizard, 3, ["I have lost the relic you gave me."], [568, 610, 591, 568, 610, 590]],
  ["the relic lost and carried", wizard, 3, ["I have lost the relic you gave me."],
    [568, 610, 591, 568, 610, 614], { items: ["OGRE_RELIC"] }],
  ["the way found alone", wizard, 3, ["I will find my way in, no problem."], [568, 610, 591, 568, 567, 567]],
  ["the north-west guard again", talkTo(4370, [2504, 3062, 0]), 4, [], [588]],
  ["the east guard again", talkTo(4369, [2551, 3033, 0]), 4, [], [588], { attributes: { ...bits(25), ...varbits(3118) } }],
  ["the southern guard", talkTo(4372, [2530, 3025, 0]), 4, [], [614]],
  ["the gap refused", { at: [2530, 3025, 0], start: (f) => { h.spawn(f, 4372, [2529, 3023, 0]); return h.clickObject(f, 2830, [2530, 3026]); } }, 4, ["Forget it, I'm not paying."],
    [589, 555, 567, 614, 614], { items: [["COINS", 20]] }],
  ["the city guard and the pizza", talkTo(4373, [2541, 3033, 0]), 6, ["Do you have any other riddles for me?", "A nice pizza?"],
    [562, 588, 567, 567, 614]],
  ["the city guard's second riddle given up", talkTo(4373, [2541, 3033, 0]), 6, ["Do you have any other riddles for me?", "I don't know..."],
    [562, 588, 567, 575, 614]],
  ["the map lost", talkTo(4373, [2541, 3033, 0]), 6, ["I have lost the map you gave me."], [562, 610, 562]],
  ["the scared skavid threatened", talkTo(4374, [2502, 9431, 0]), 6, ["I don't believe you, hand it over!"],
    [571, 588, 610, 589, 571, 614, 571, 562, 592, 614, 571, 610]],
  ["a wrong word", talkTo(4378, [2500, 9451, 0]), 6, ["Ar."], [567, 588, 588, 567], { attributes: bits(12) }],
  ["a skavid again", talkTo(4378, [2500, 9451, 0]), 6, [], [562], { attributes: bits(12, 15) }],
  ["the mad skavid: Bidith ig", madSkavid(0.25), 6, ["Cur."], [588, 588, 568, 569], { attributes: bits(12, 13, 14, 15, 16) }],
  ["an enclave guard: in there", talkTo(4381, [2507, 3041, 0]), 7, ["I want to go in there."], [554, 588, 614]],
  ["an enclave guard: rid of ogres", talkTo(4381, [2507, 3041, 0]), 7, ["I want to rid the world of ogres!"], [554, 614, 614]],
  ["the enclave's entrance", { at: [2505, 3039, 0], start: (f) => { h.spawn(f, 4381, [2507, 3039, 0]); return h.clickObject(f, 2804, [2504, 3037]); } }, 7, [],
    [614]],
  ["the shamans still there", wizard, 10, [], [567, 588, 567], { items: ["MAGIC_OGRE_POTION"] }],
  ["the lever not thrown", wizard, 11, [], [589]],
  ["the scroll lost", wizard, 13, ["I lost the scroll you gave me."], [568, 610, 567]],
  ["the scroll lost and carried", wizard, 13, ["I lost the scroll you gave me."], [568, 610, 568], { items: ["SPELL_SCROLL"] }],
  ["nothing more after the quest", wizard, 13, ["That's okay."], [568, 567, 568]],
  ["more quests", wizard, 14, ["Do you have any more quests for me?"], [568, 567, 568]],
];

before(async () => {
  h.key = "watchtower";
  await h.setup([[2549, 3112], [2930, 4713], [2507, 3114], [2512, 3085], [2576, 3029], [2520, 3040], [2550, 3030],
    [2505, 3062], [2500, 9430], [2590, 9440], [2527, 3011], [2500, 2988]]);
});
after(h.teardown);

function actor(t, stage, at, { items = [], attributes = {} } = {}) {
  const { ItemIdentifiers: I, Item, Skill } = h.core;
  const f = h.actor(t, { stage, at, done: [] });
  for (const [key, value] of Object.entries(attributes)) f.player.setAttribute(key, structuredClone(value));
  for (const skill of ["MAGIC", "HERBLORE", "THIEVING", "MINING", "AGILITY"]) {
    f.player.getSkillManager().setMaxLevels(Skill[skill], 60).setCurrentLevel(Skill[skill], 60, false);
  }
  for (const [name, amount] of items.map((item) => [item, 1].flat())) f.player.getInventory().add(new Item(I[name], amount), false);
  const sender = f.player.getPacketSender(), animate = sender.sendInterfaceAnimation.bind(sender);
  f.heads = {};
  sender.sendInterfaceAnimation = (uid, animation) => { f.heads[uid] = animation; return animate(uid, animation); };
  return f;
}

/** Plays the open talk to its end: the head sent with each spoken line, its speaker and its words. */
async function heads(f, picks) {
  const seen = [];
  for (let i = 0; i < 80; i++) {
    for (let wait = 0; wait < 12 && (!h.shown(f) || h.shown(f).who === "ActionDialogue"); wait++) h.tick(f);
    const line = h.shown(f);
    if (!line || line.who === "ActionDialogue") break;
    if (line.who === "menu") {
      if (!picks.length) break;
      await h.choose(f, picks.shift());
      continue;
    }
    const player = line.who === "PLAYER";
    if (player || line.npcId !== undefined) seen.push([f.heads[player ? PLAYER_HEAD : NPC_HEAD], player ? "player" : line.who, line.text]);
    f.heads = {};
    await h.continueLine(f);
  }
  return seen;
}

const played = new Set();
for (const [name, { at, start }, stage, picks, expected, how] of [...TALKS, ...PRIVATE_TALKS]) {
  test(`${name}: every line has its recorded head`, async (t) => {
    const f = actor(t, stage, at, how);
    await start(f);
    const seen = await heads(f, [...picks]);
    for (const [head, who, text] of seen) played.add(`${who}: ${text}: ${head}`);
    assert.deepEqual(seen.map(([head], i) => expected[i] === null ? null : head), expected, JSON.stringify(seen));
  });
}

test("the talks above play every recorded line", () => {
  const recorded = Object.entries(HEADS).flatMap(([who, lines]) => Object.entries(lines).map(([text, head]) => `${who}: ${text}: ${head}`));
  assert.deepEqual(recorded.filter((line) => !played.has(line)), []);
});

test("the heads stay on the quest's page, and a line no recording has keeps the default", async (t) => {
  const at = [2548, 3113, 2], f = actor(t, 0, at), npc = h.spawn(f, WIZARD, [2549, 3113, 2]);
  const [text, recorded] = Object.entries(HEADS["Watchtower Wizard"])[0];
  const head = (page) => {
    const line = { player: f.player, npc, npcId: WIZARD, step: { type: "line", speaker: "Watchtower Wizard", text }, text, playing: { page } };
    h.PM.emitCustomEvent("npc-dialogue:line", line);
    return line.expression;
  };
  assert.deepEqual([head("Watchtower"), head("Wizard")], [recorded, undefined]);
  await h.talk(f, h.spawn(f, 4405, [2547, 3113, 2]));
  assert.deepEqual((await heads(f, [])).at(-1), [589, "Tower guard", "We are the tower guards - our business is our own!"]);
});
