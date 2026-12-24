// Run after `yarn build`: node --test tests/temple-of-ikov-chat-heads.test.cjs
//
// The chat heads of Temple of Ikov, as six public rsprox.com recordings on normal worlds show them
// (docs/quests/temple-of-ikov/README.md, "Chat heads"). Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");

/**
 * What the recordings show, by speaker and words (if_setanim and if_settext of interfaces 231 and 217), read from them and
 * not from the game's own table: the table must say the same, and so must every line the client is sent.
 */
const RECORDED = {
  "player": {
    "I am a mighty hero!": 614,
    "Why can't you get it yourself?": 575,
    "That sounds like a laugh!": 567,
    "I'm up for it!": 567,
    "I've got you the limpwurt roots!": 567,
    "I seek the Staff of Armadyl.": 588,
    "Lucien will give me a grand reward for it!": 588,
    "You're right, it's time for my yearly bath.": 575,
    "Ok! I'll help!": 567,
    "Yes!": 567,
    "What's the reward?": 567,
    "It's a living.": 588,
    "Yes! Here it is.": 567,
  },
  "Lucien": {
    "I seek a hero to go on an important mission!": 588,
    "I require the Staff of Armadyl. It is in the deserted Temple of Ikov, near Hemenster, north east of here.": 589,
    "Take care hero! There is a dangerous monster somewhere in the temple!": 615,
    "The guardians of the Staff of Armadyl fear me!": 614,
    "They have set up a magical barrier which even my power cannot overcome!": 611,
    "It's not as easy as it sounds. The monster can only be killed with a weapon of ice. There are many other dangers.": 612,
    "I shall give you a pendant. Without it you will not be able to enter the Chamber of Fear.": 589,
    "Here is my pendant. Now, I cannot stay here much longer. Meet me in my house, across the river south-east from Edgeville. It is next to the so-called Grand Exchange.": 613,
    "I see you are the mercenary type.": 588,
    "I will reward you well if you bring me the staff.": 567,
    "Have you got the Staff of Armadyl yet?": 588,
    "Muhahahhahahaha!": 614,
    "I can feel the power of the staff running through me! I will be more powerful and they shall bow down to me!": 615,
    "I suppose you want your reward? I shall grant you much power!": 568,
    "You have defeated me for now! I shall reappear in the North!": 615,
  },
  "Winelda": {
    "Good! Good! My potion is nearly ready! Bubble, bubble, toil and trouble!": 568,
    "Now we shows them ours magic! Hold on tight!": 567,
  },
  "Guardian of Armadyl": {
    "Thou hast ventured deep into the tunnels, you have reached the temple of our master. It is many ages since a pilgrim has come here.": 590,
    "We are the guardians of the staff, our fathers were guardians and our fathers' fathers before that. Why dost thou seek it?": 590,
    "Thou art working for that spawn of evil?! Fool! You must be cleansed to save your soul!": 615,
    "You have been cleansed!": 567,
    "Lucien must not get hold of the staff! He would become too powerful!": 615,
    "Hast thou come across the undead necromancer? It was he that raised an army of the undead against Varrock a generation ago. If you know where he is you can help us defeat him.": 591,
    "So he is close by?": 567,
    "He must be gaining in power again. If you can defeat him he will be banished from this plane for a while. You will need this pendant to attack him.": 612,
  },
  "Fire Warrior of Lesarkus": {
    "Your puny weapons do nothing against me human! Come back when you can give me a real fight!": 615,
  },
};
const NPC_HEAD = (231 << 16) | 2, PLAYER_HEAD = (217 << 16) | 2;
const [INN_LUCIEN, HOUSE_LUCIEN, WINELDA, GUARDIAN, FIRE_WARRIOR] = [13645, 13644, 3447, 3445, 3448];

const talkTo = (npcId, at) => ({ npcId, at, start: (f) => h.talk(f, h.spawn(f, npcId, at)) });
const plays = (npcId, at, variant) => ({ npcId, at, start: (f) => {
  h.QuestRuntime.startTranscript(f.api, f.player, npcId, "Temple of Ikov", variant, undefined, h.spawn(f, npcId, at));
  h.ticks(f, 1);
} });
const AT_THE_INN = [2574, 3322, 0], AT_THE_HOUSE = [3122, 3484, 0], BY_THE_LAVA = [2655, 9876, 0], BY_THE_STAFF = [2638, 9899, 0];

/** [talk, how it starts, stage, picks, the number of its spoken lines, { items, attributes }]. */
const TALKS = [
  // a147ceb3 t179-253
  ["Lucien at the inn, through his reason", talkTo(INN_LUCIEN, AT_THE_INN), 0, ["Why can't you get it yourself?", "Yes."],
    12],
  // 20d69018 t303-343
  ["Lucien at the inn, through the reward", talkTo(INN_LUCIEN, AT_THE_INN), 0, ["What's the reward?!", "Yes."],
    13],
  // 7746f46d t2175
  ["the Fire Warrior's boast", plays(FIRE_WARRIOR, [2646, 9866, 0], "inside-the-dungeon-attacking-the-fire-warrior-of-lesarkus-without-ice-arrows"), 30, [],
    1],
  // fd848627 t2904-2914
  ["Winelda and the roots", talkTo(WINELDA, BY_THE_LAVA), 40, [],
    3, { items: [["LIMPWURT_ROOT", 20]] }],
  // fd848627 t2968-3048
  ["a Guardian and the pendant", talkTo(GUARDIAN, BY_THE_STAFF), 60,
    ["I seek the Staff of Armadyl.", "Lucien will give me a grand reward for it!", "You're right, it's time for my yearly bath.", "Ok! I'll help!"],
    13],
  // 7746f46d t3014-3033
  ["Lucien and the staff", talkTo(HOUSE_LUCIEN, AT_THE_HOUSE), 60, ["Yes! Here it is."],
    5, { items: [["STAFF_OF_ARMADYL", 1], ["PENDANT_OF_LUCIEN", 1]], attributes: { "quest.temple_of_ikov.side": 2 } }],
  // fd848627 t3132
  ["Lucien's defeat", plays(HOUSE_LUCIEN, AT_THE_HOUSE, "finishing-up-defeating-lucien"), 70, [],
    1],
];

before(async () => {
  h.key = "temple_of_ikov";
  await h.setup([[2574, 3322], [3122, 3484], [2655, 9876], [2638, 9899]], { definitions: true });
});
after(h.teardown);

function actor(t, stage, [x, y, z], { items = [], attributes = {} } = {}) {
  const { ItemIdentifiers: I, Item } = h.core;
  const f = h.actor(t, { stage, at: [x, y + 1, z], done: [], attributes });
  f.api = { core: h.core, emitCustomEvent: (...args) => h.PM.emitCustomEvent(...args) };
  for (const [name, count] of items) f.player.getInventory().add(new Item(I[name], count), false);
  const sender = f.player.getPacketSender(), animate = sender.sendInterfaceAnimation.bind(sender);
  f.heads = {};
  sender.sendInterfaceAnimation = (uid, animation) => { f.heads[uid] = animation; return animate(uid, animation); };
  return f;
}

/** Plays the open talk to its end: the head sent with each spoken line, its speaker and its words. */
async function heads(f, picks) {
  const seen = [];
  for (let i = 0; i < 40; i++) {
    for (let wait = 0; wait < 4 && !h.shown(f); wait++) h.tick(f);
    const line = h.shown(f);
    if (!line) break;
    if (line.who === "menu") {
      if (!picks.length) break;
      await h.choose(f, picks.shift());
      continue;
    }
    const player = line.who === "PLAYER";
    if (player || line.npcId !== undefined) seen.push([f.heads[player ? PLAYER_HEAD : NPC_HEAD], player ? "player" : line.who, line.text, line.npcId]);
    await h.continueLine(f);
  }
  return seen;
}

/** Plays one of TALKS and holds each spoken line's head against the recordings; returns the lines as "speaker: words". */
async function checkTalk(t, [name, { npcId, at, start }, stage, picks, count, how]) {
  const f = actor(t, stage, at, how);
  await start(f);
  const seen = await heads(f, [...picks]);
  assert.equal(seen.length, count, `${name}: ${JSON.stringify(seen)}`);
  for (const [head, who, text, id] of seen) {
    assert.ok(RECORDED[who]?.[text] !== undefined, `${who}: "${text}" is a recorded line`);
    assert.equal(head, RECORDED[who][text], `${who}: "${text}"`);
    assert.ok(who === "player" || id === npcId, "whose head");
  }
  return seen.map(([, who, text]) => `${who}: ${text}`);
}

for (const talk of TALKS) test(`${talk[0]}: every line has its recorded head`, (t) => checkTalk(t, talk));

test("the game's table is the recorded one, entry for entry", () => {
  assert.deepEqual(require("../plugins/quests/data/temple-of-ikov-chatheads.json"), RECORDED);
});

test("the talks play every recorded line", async (t) => {
  const played = new Set();
  for (const talk of TALKS) for (const line of await checkTalk(t, talk)) played.add(line);
  const recorded = Object.entries(RECORDED).flatMap(([who, lines]) => Object.keys(lines).map((text) => `${who}: ${text}`));
  assert.deepEqual([...played].sort(), recorded.sort());
});

test("the heads stay on the quest's page", (t) => {
  const f = actor(t, 0, AT_THE_INN);
  const npc = h.spawn(f, WINELDA, AT_THE_INN);
  const [text, recorded] = Object.entries(RECORDED.Winelda)[0];
  const head = (page) => {
    const line = { player: f.player, npc, npcId: WINELDA, step: { type: "line", speaker: "Winelda", text }, text, playing: { page },
      startedOn: f.player.getLocation().clone() };
    h.PM.emitCustomEvent("npc-dialogue:line", line);
    return line.expression;
  };
  assert.deepEqual([head("Temple of Ikov"), head("Winelda")], [recorded, undefined]);
});
