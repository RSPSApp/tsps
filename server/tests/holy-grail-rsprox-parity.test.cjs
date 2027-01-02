// Run after `yarn build`: node --test tests/holy-grail-rsprox-parity.test.cjs
//
// Holy Grail against its public normal-world recordings of revision 243 on rsprox.com:
//   A da9e4dcf8a2040388b5ddd5f90ba1af8 (world 452), B 0fbd6c2925f642fab47e62900ccd9fae (world 313),
//   C 2868d44e310244c49f1501c15a083ea2 (world 408), D c051e554137447bc9633ee0510425c1c (world 305, Galahad before the quest),
//   E 69e77f2e35164ea5bc05ee030bded49a (world 452, the Titan beaten without Excalibur).
// Real Player, PlayerSession and ClientConnection, plugins, cache and map: clicks are packets.
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const BELL_TILE = [2762, 4694, 0], SACKS = [2962, 3506], SACKS_ID = 23, OPEN = 2;
const WHISTLE_TABLE = [3107, 3359, 2], WHISTLE_ROOM_STEP = [3106, 3361, 2];
const DIARY = "kandarin", TEA_TASK = "have-galahad-make-you-a-cup-of-tea";
let core, I, N;
before(async () => {
  h.key = "holy_grail";
  await h.setup([[2763, 3513], [2851, 3350], [2612, 3474], [2806, 4702], [2762, 4694], [2961, 3505], [3106, 3361], [3222, 3218]], { definitions: true });
  core = h.core;
  I = core.ItemIdentifiers;
  N = core.NpcIdentifiers;
});
after(() => h.teardown());

/** Each recorded talk: NPC, its tile, stage, pack, answers; then every chatbox: [head, speaker, words], ["box", words] or ["menu", options]. */
const TALKS = {
  "King Arthur's start (C t5966-6024, A t185-224)": ["KING_ARTHUR_3", [2763, 3514, 0], 0, [], ["Tell me of this quest.", "Yes."], [
    [589, "player", "Now I am a knight of the round table, do you have any more quests for me?"],
    [590, "King Arthur", "Aha! I'm glad you are here! I am sending out various knights on an important quest. I was wondering if you too would like to take up this quest?"],
    ["menu", "Tell me of this quest.|I am weary of questing for the time being..."],
    [554, "player", "Tell me of this quest."],
    [589, "King Arthur", "Well, we recently found out that the Holy Grail has passed into Gielinor."],
    [588, "King Arthur", "This is most fortuitous!"],
    [590, "King Arthur", "None of my knights ever did return with it last time. Now we have the opportunity to give it another go, maybe this time we will have more luck!"],
    ["menu", "Yes.|No."],
    [588, "player", "I'd enjoy trying that."],
    [590, "King Arthur", "Go speak to Merlin. He may be able to give a better clue as to where it is now you have freed him from that crystal."],
    [589, "King Arthur", "He has set up his workshop in the room next to the library."],
  ]],
  "Merlin (C t6074-6137, A t270-305)": ["MERLIN_2", [2767, 3499, 1], 2, [], ["Thank you for the advice."], [
    [589, "player", "Hello. King Arthur has sent me on a quest for the Holy Grail. He thought you could offer some assistance."],
    [567, "Merlin", "Ah yes... the Holy Grail..."],
    [568, "Merlin", "That is a powerful artefact indeed. Returning it here would help Camelot a lot."],
    [568, "Merlin", "Due to its nature the Holy Grail is likely to reside in a holy place."],
    [554, "player", "Any suggestions?"],
    [557, "Merlin", "I believe there is a holy island somewhere not far away... I'm not entirely sure... I spent too long inside that crystal! Anyway, go and talk to someone over there."],
    [567, "Merlin", "I suppose you could also try speaking to Sir Galahad?"],
    [570, "Merlin", "He returned from the quest many years after everyone else. He seems to know something about it, but he can only speak about those experiences cryptically."],
    ["menu", "Thank you for the advice.|Where can I find Sir Galahad?"],
    [588, "player", "Thank you for the advice."],
  ]],
  "the High Priest and the crone (C t6308-6356, A t435-463)": ["HIGH_PRIEST", [2850, 3350, 0], 3, [], ["Ask about the Holy Grail Quest.", "Ok, I will go searching."], [
    [567, "High Priest", "Many greetings. Welcome to our fair island."],
    ["menu", "Ask about the Holy Grail Quest.|Make polite conversation."],
    [588, "player", "Hello, I am in search of the Holy Grail."],
    [568, "High Priest", "The object of which you speak did once pass through holy Entrana. I know not where it is now however."],
    [588, "High Priest", "Nor do I really care."],
    [555, "Crone", "Did you say the Grail? You are a Grail knight, yes? Well you'd better hurry. A Fisher King is in pain."],
    [614, "player", "Well I would, but I don't know where I am going!"],
    [589, "Crone", "Go to where the six heads face, blow the whistle and away you go!"],
    ["menu", "What are the six heads?|What's a Fisher King?|Ok, I will go searching.|What do you mean by the whistle?"],
    [588, "player", "Ok, I will go searching."],
    [588, "Crone", "Good luck with that."],
  ]],
  "Galahad (C t6436-6470, A t575-597)": ["GALAHAD", [2612, 3474, 0], 4, [], ["I seek an item from the realm of the Fisher King."], [
    [589, "Galahad", "Welcome to my home. It's rare for me to have guests! Would you like a cup of tea? I'll just put the kettle on."],
    ["box", "Brother Galahad hangs a kettle over the fire."],
    ["menu", "Are you any relation to Sir Galahad?|I'm on a quest to find the Holy Grail!|Do you get lonely here on your own?|I seek an item from the realm of the Fisher King."],
    [588, "player", "I seek an item from the realm of the Fisher King."],
    [589, "Galahad", "Funny you should mention that, but when I left there I took this small cloth from the table as a keepsake."],
    [555, "player", "I don't suppose I could borrow that? It could come in useful on my quest."],
    ["box", "Galahad reluctantly passes you a small cloth."],
  ]],
  "Galahad before the quest (D t1296-1317)": ["GALAHAD", [2612, 3474, 0], 0, [], ["Do you get lonely here on your own?"], [
    [589, "Galahad", "Welcome to my home. It's rare for me to have guests! Would you like a cup of tea? I'll just put the kettle on."],
    ["box", "Brother Galahad hangs a kettle over the fire."],
    ["menu", "Are you any relation to Sir Galahad?|Do you get lonely here on your own?"],
    [588, "player", "Do you get lonely out here on your own?"],
    [591, "Galahad", "Sometimes I do, yes. Still not many people to share my solidarity with, as most of the religious men around here are worshippers of Saradomin. Half a moment, your cup of tea is ready."],
    ["box", "Sir Galahad gives you a cup of tea."],
  ]],
  "the fisherman (C t7278-7303, B t612-634)": ["FISHERMAN_2", [2806, 4701, 0], 4, [], ["Any idea how to get into the castle?"], [
    [567, "Fisherman", "Hi! I don't get many visitors here!"],
    ["menu", "How's the fishing?|Any idea how to get into the castle?|Yes, well, this place is a dump."],
    [554, "player", "Any idea how to get into the castle?"],
    [571, "Fisherman", "Why, that's easy!"],
    [588, "Fisherman", "Just ring one of the bells outside."],
    [575, "player", "...I didn't see any bells."],
    [589, "Fisherman", "You must be blind then. There's ALWAYS bells there when I go to the castle."],
  ]],
  "the Fisher King (C t7399-7485, B t732-766)": ["THE_FISHER_KING", [2763, 4684, 1], 4, [], ["I seek the Holy Grail.", "You don't look too well."], [
    [569, "The Fisher King", "Ah! You got inside at last! You spent all that time fumbling around outside, I thought you'd never make it here."],
    ["menu", "How did you know what I have been doing?|I seek the Holy Grail.|You don't look too well."],
    [588, "player", "I seek the Holy Grail."],
    [568, "The Fisher King", "Ah excellent. A knight come to seek the Holy Grail. Maybe our land can be restored to its former glory."],
    [570, "The Fisher King", "At the moment the Grail cannot be removed from the castle. Legend has it a questing knight will one day work out how to restore our land; then he will claim the Grail as his prize."],
    [588, "player", "Any ideas how I can restore the land?"],
    [610, "The Fisher King", "None at all."],
    ["menu", "You don't look too well.|Do you mind if I have a look around?"],
    [588, "player", "You don't look too well."],
    [610, "The Fisher King", "Nope, I don't feel so good either."],
    [590, "The Fisher King", "I fear my life is running short... Alas, my son and heir is not here. I am waiting for my son to return to this castle."],
    [589, "The Fisher King", "If you could find my son, that would be a great weight off my shoulders."],
    [554, "player", "Who is your son?"],
    [588, "The Fisher King", "He is known as Percival."],
    [588, "The Fisher King", "I believe he is a knight of the round table."],
    [588, "player", "I shall go and see if I can find him."],
  ]],
  "King Arthur's feather (C t7556-7604, B t815-844)": ["KING_ARTHUR_3", [2763, 3514, 0], 8, [], [], [
    [588, "player", "Hello, do you have a knight named Sir Percival?"],
    [590, "King Arthur", "Ah yes. I remember young Percival. He rode off on a quest a couple of months ago. We are getting a bit worried, he's not back yet..."],
    [589, "King Arthur", "He was going to try and recover the golden boots of Arkaneeses."],
    [554, "player", "Any idea which way that would be?"],
    [589, "King Arthur", "Not exactly. We discovered some magic golden feathers that are said to point the way to the boots..."],
    [588, "King Arthur", "They certainly point somewhere."],
    [589, "King Arthur", "Just blowing gently on them will supposedly show the way to go."],
    ["box", "King Arthur gives you a feather."],
  ]],
  "King Arthur and the Grail (C t8251-8259, B t1323-1330)": ["KING_ARTHUR_3", [2763, 3514, 0], 9, ["HOLY_GRAIL"], [], [
    [554, "King Arthur", "How goes thy quest?"],
    [567, "player", "I have retrieved the Grail!"],
    [567, "King Arthur", "Wow! Incredible! You truly are a splendid knight!"],
  ]],
};
const BELL = [
  ["box", "Ting-a-ling-a-ling!"],
  [576, "Grail Maiden", "Welcome to the Grail castle. You should come inside, it's cold out here."],
  ["box", "Somehow you are now inside the castle."],
];
const SACK = [
  ["box", "You hear muffled noises from the sack. You open the sack."],
  [567, "Sir Percival", "Wow, thank you! I could hardly breathe in there!"],
  ["menu", "How did you end up in a sack?|Come with me, I shall make you a king.|Your father wishes to speak to you."],
  [588, "player", "Come with me, I shall make you a king."],
  [554, "Sir Percival", "What are you talking about?"],
  [554, "Sir Percival", "The king of where?"],
  [611, "player", "Your father is apparently someone called the Fisher King. He is dying and wishes you to be his heir."],
  [610, "Sir Percival", "I have been told that before."],
  [610, "Sir Percival", "I have not been able to find that castle again though..."],
  [589, "player", "Well, I do have the means to get us there - a magic whistle!"],
  ["box", "You give a whistle to Sir Percival. You tell sir Percival what to do with the whistle."],
  [588, "Sir Percival", "Ok, I will see you there then!"],
];
/** What the Titan says, coloured red, when he is beaten without Excalibur (E t12-18). */
const INVINCIBLE = [
  [614, "Black Knight Titan", "<col=ff0000>Puny mortal... <col=ff0000>You cannot defeat me..."],
  [614, "Black Knight Titan", "<col=ff0000>I... <col=ff0000>Am... <col=ff0000>INVINCIBLE!!!"],
];

const count = (f, id) => f.player.getInventory().getAmount(id);
const give = (f, id, amount = 1) => f.player.getInventory().add(new core.Item(id, amount), false);
const fill = (f) => { while (!f.player.getInventory().isFull()) give(f, I.LOBSTER); };
const lying = (f, id) => core.ItemOnGroundManager.ownedBy(f.player.getUsername()).filter((item) => item.getItem().getId() === id);
const tileOf = (place) => [place.getX(), place.getY(), place.getZ()];
const sounds = (f) => f.calls.filter((call) => call.name === "sendSoundEffect").map((call) => call.args[0]);
const beside = ([x, y, z]) => [x, y - 1, z];
const percivals = (f) => [...core.World.getNpcs()].filter((npc) => npc?.getId?.() === N.SIR_PERCIVAL && npc.getOwner?.() === f.player);

function actor(t, { at, stage, items = [] }) {
  const f = h.actor(t, { at, stage, done: ["merlins_crystal"] }), skills = f.player.getSkillManager();
  for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.DEFENCE, core.Skill.HITPOINTS]) {
    skills.setMaxLevels(skill, 70);
    skills.setCurrentLevel(skill, 70, false);
  }
  for (const id of items) give(f, id);
  f.heads = [];
  const sender = f.player.getPacketSender(), animate = sender.sendInterfaceAnimation;
  sender.sendInterfaceAnimation = function (widget, id) {
    if ([217, 231].includes(widget >>> 16)) f.heads.push(id);
    return animate.call(this, widget, id);
  };
  f.calls.length = 0;
  return f;
}

/** Plays a talk; every chatbox of it in order, in the form of TALKS. */
async function boxes(f, start, picks = []) {
  f.said.length = f.heads.length = 0;
  await h.converse(f, start, picks);
  const heads = [...f.heads];
  const rows = f.said.map(({ who, text }) => who === "menu" ? ["menu", text]
    : /Statement/.test(who) ? ["box", text] : [heads.shift(), who === "PLAYER" ? "player" : who, text]);
  assert.equal(heads.length, 0, "a head for each line");
  return rows;
}
/** Continues, and answers menus from `picks`, until a chatbox holds `words`. */
async function until(f, words, picks = []) {
  const queue = [...picks];
  for (let i = 0; i < 60; i++) {
    const line = h.shown(f);
    assert.ok(line, `the talk ended before "${words}"`);
    if (line.text.includes(words)) return;
    if (line.who === "menu") await h.choose(f, queue.shift());
    else await h.continueLine(f);
  }
  assert.fail(`no "${words}"`);
}
/** The player breaks the talk off: a step away. */
async function walkOff(f) {
  const at = f.player.getLocation();
  await f.connection.dispatch([{ type: "move", worldX: at.getX() - 1, worldY: at.getY(), modifierFlags: 0, run: false }]);
  h.ticks(f, 3);
  assert.equal(h.shown(f), null);
}
const talker = (f, [npc, at]) => h.spawn(f, N[npc], at);
const ring = (f) => h.dispatch(f, { type: "inventory_action", widgetId: 149 << 16, slot: f.player.getInventory().getSlotForItemId(I.GRAIL_BELL), itemId: I.GRAIL_BELL, option: "Ring" });
const openSacks = (f) => h.clickObject(f, SACKS_ID, SACKS, OPEN);

for (const [name, [npc, at, stage, items, picks, rows]] of Object.entries(TALKS)) {
  test(name, async (t) => {
    const f = actor(t, { at: beside(at), stage, items: items.map((item) => I[item]) });
    assert.deepEqual(await boxes(f, () => h.talk(f, talker(f, [npc, at])), picks), rows);
  });
}

test("the table of heads holds every recorded line, by its speaker, and no other", () => {
  const { heads, outsideTheQuest } = require("../plugins/quests/data/holy-grail-chatheads.json");
  const recorded = { quest: {}, outside: {} };
  const note = (rows, to) => { for (const [head, who, words] of rows) if (words !== undefined) (to[who] ??= {})[words] = head; };
  for (const [name, [, , , , , rows]] of Object.entries(TALKS)) note(rows, name.startsWith("Galahad before") ? recorded.outside : recorded.quest);
  note(BELL, recorded.quest);
  note(SACK, recorded.quest);
  note(INVINCIBLE, recorded.quest);
  assert.deepEqual(heads, recorded.quest);
  assert.deepEqual(outsideTheQuest, recorded.outside);
});

test("once the quest is done its page has no recorded heads", async (t) => {
  const [npc, at, , , picks] = TALKS["the fisherman (C t7278-7303, B t612-634)"];
  const f = actor(t, { at: beside(at), stage: 10 });
  const rows = await boxes(f, () => h.talk(f, talker(f, [npc, at])), picks);
  assert.ok(rows.length > 4);
  assert.ok(rows.every(([head]) => typeof head === "string" || head === 589), JSON.stringify(rows));
});

test("King Arthur's feather is in the pack as its box shows (B t844, C t7604), and only once", async (t) => {
  const [npc, at] = TALKS["King Arthur's feather (C t7556-7604, B t815-844)"];
  const f = actor(t, { at: beside(at), stage: 8 }), arthur = talker(f, [npc, at]);
  await h.talk(f, arthur);
  await until(f, "Just blowing gently");
  assert.equal(count(f, I.MAGIC_GOLD_FEATHER), 0);
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "King Arthur gives you a feather.");
  assert.equal(count(f, I.MAGIC_GOLD_FEATHER), 1);
  await walkOff(f);
  assert.equal(count(f, I.MAGIC_GOLD_FEATHER), 1);
  assert.equal((await boxes(f, () => h.talk(f, arthur))).at(-1)[2], "You've got one of the feathers somewhere - off you go.");
  assert.equal(count(f, I.MAGIC_GOLD_FEATHER), 1);
});

test("no feather with a full pack: Arthur asks for room", async (t) => {
  const [npc, at] = TALKS["King Arthur's feather (C t7556-7604, B t815-844)"];
  const f = actor(t, { at: beside(at), stage: 8 });
  fill(f);
  assert.equal((await boxes(f, () => h.talk(f, talker(f, [npc, at])))).at(-1)[2], "Free up some space and I'll give you a feather.");
  assert.equal(count(f, I.MAGIC_GOLD_FEATHER), 0);
});

test("the tea and its diary task come as the box is continued (D t1317-1321)", async (t) => {
  const [npc, at, , , picks] = TALKS["Galahad before the quest (D t1296-1317)"];
  const f = actor(t, { at: beside(at), stage: 0 }), galahad = talker(f, [npc, at]), tasks = [];
  const emit = h.PM.emitCustomEvent;
  h.PM.emitCustomEvent = function (name, payload, ...rest) {
    if (name === "diary:task" && payload?.diary === DIARY) tasks.push(payload.task);
    return emit.call(this, name, payload, ...rest);
  };
  t.after(() => { h.PM.emitCustomEvent = emit; });
  await h.talk(f, galahad);
  await until(f, "gives you a cup of tea", picks);
  assert.deepEqual([count(f, I.CUP_OF_TEA_2), tasks], [0, []]);
  await h.continueLine(f);
  assert.deepEqual([count(f, I.CUP_OF_TEA_2), tasks], [1, [TEA_TASK]]);
});

test("the tea is not poured for who leaves before its box is continued, nor into a full pack", async (t) => {
  const [npc, at, , , picks] = TALKS["Galahad before the quest (D t1296-1317)"];
  const f = actor(t, { at: beside(at), stage: 0 }), galahad = talker(f, [npc, at]);
  await h.talk(f, galahad);
  await until(f, "gives you a cup of tea", picks);
  await walkOff(f);
  assert.equal(count(f, I.CUP_OF_TEA_2), 0);
  fill(f);
  await h.talk(f, galahad);
  await until(f, "gives you a cup of tea", picks);
  await h.continueLine(f);
  assert.equal(count(f, I.CUP_OF_TEA_2), 0);
  assert.equal(lying(f, I.CUP_OF_TEA_2).length, 0);
});

test("the bell lies there as the fisherman's last line is continued, for 500 ticks (B t637, C t7309)", async (t) => {
  const [npc, at, , , picks] = TALKS["the fisherman (C t7278-7303, B t612-634)"];
  const f = actor(t, { at: beside(at), stage: 4 }), fisherman = talker(f, [npc, at]);
  await h.talk(f, fisherman);
  await until(f, "You must be blind then.", picks);
  assert.equal(lying(f, I.GRAIL_BELL).length, 0);
  await h.continueLine(f);
  assert.deepEqual(lying(f, I.GRAIL_BELL).map((bell) => [tileOf(bell.getPosition()), bell.getDespawnDelay(), bell.getgoesGlobal()]), [[BELL_TILE, 500, false]]);
  // As on main: each ask leaves another.
  await h.talk(f, fisherman);
  await until(f, "You must be blind then.", picks);
  await h.continueLine(f);
  assert.equal(lying(f, I.GRAIL_BELL).reduce((sum, bell) => sum + bell.getItem().getAmount(), 0), 2);
});

test("the bell is heard as it is rung, and the player turns to the nearest Grail Maiden (C t7367-7377, B t691)", async (t) => {
  const f = actor(t, { at: BELL_TILE, stage: 4, items: [I.GRAIL_BELL] }), turned = [];
  h.spawn(f, N.GRAIL_MAIDEN, [2760, 4691, 0]);
  h.spawn(f, N.GRAIL_MAIDEN, [2764, 4692, 0]);
  f.player.getLocalNpcs().push(...f.npcs);
  const face = f.player.setPositionToFace.bind(f.player);
  f.player.setPositionToFace = (at) => { if (at) turned.push(tileOf(at)); return face(at); };
  await ring(f);
  assert.deepEqual([h.shown(f).text, sounds(f)], ["Ting-a-ling-a-ling!", [3018]]);
  assert.deepEqual(turned, []);
  assert.deepEqual(await boxes(f, () => {}), BELL.slice(1));
  assert.deepEqual(turned, [[2764, 4692, 0]]);
  assert.deepEqual(tileOf(f.player.getLocation()), [2761, 4692, 0]);
});

test("the two whistles lie on the table for 35 ticks, for their owner alone (A t725, C t6609)", async (t) => {
  const f = actor(t, { at: [3106, 3362, 2], stage: 4, items: [I.HOLY_TABLE_NAPKIN] });
  h.tick(f);
  f.player.moveTo(new core.Location(...WHISTLE_ROOM_STEP));
  h.tick(f);
  const whistles = lying(f, I.MAGIC_WHISTLE);
  assert.equal(whistles.reduce((sum, item) => sum + item.getItem().getAmount(), 0), 2);
  for (const item of whistles) assert.deepEqual([tileOf(item.getPosition()), item.getDespawnDelay(), item.getgoesGlobal()], [WHISTLE_TABLE, 35, false]);
  for (let i = 0; i < 34; i++) core.ItemOnGroundManager.process();
  assert.equal(lying(f, I.MAGIC_WHISTLE).filter((item) => !item.isPendingRemoval()).length, whistles.length);
  for (let i = 0; i < 2; i++) core.ItemOnGroundManager.process();
  assert.equal(lying(f, I.MAGIC_WHISTLE).filter((item) => !item.isPendingRemoval()).length, 0);
  // Out and in again brings them back.
  f.player.moveTo(new core.Location(3106, 3364, 2));
  h.tick(f);
  f.player.moveTo(new core.Location(...WHISTLE_ROOM_STEP));
  h.tick(f);
  assert.equal(lying(f, I.MAGIC_WHISTLE).filter((item) => !item.isPendingRemoval()).reduce((sum, item) => sum + item.getItem().getAmount(), 0), 2);
});

test("Percival is out as the sack's box is continued, not before (C t7785-7844, B t1004-1050)", async (t) => {
  const f = actor(t, { at: [2961, 3506, 0], stage: 8, items: [I.MAGIC_GOLD_FEATHER, I.MAGIC_WHISTLE, I.MAGIC_WHISTLE] });
  await openSacks(f);
  assert.equal(h.shown(f).text, SACK[0][1]);
  assert.equal(percivals(f).length, 0);
  // Broken off at the box: he is still in there, and the sack opens again.
  await walkOff(f);
  assert.equal(percivals(f).length, 0);
  const rows = await boxes(f, () => openSacks(f), ["Come with me, I shall make you a king."]);
  assert.deepEqual(rows, SACK);
  assert.deepEqual(percivals(f).map((npc) => tileOf(npc.getLocation())), [[2961, 3505, 0]]);
  assert.deepEqual([h.stage(f), count(f, I.MAGIC_WHISTLE)], [9, 1]);
});

test("the sack opened twice in a tick lets one Percival out", async (t) => {
  const f = actor(t, { at: [2961, 3506, 0], stage: 8, items: [I.MAGIC_GOLD_FEATHER, I.MAGIC_WHISTLE] });
  const click = { type: "object_option", id: SACKS_ID, x: SACKS[0], y: SACKS[1], clickType: OPEN };
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  await f.connection.dispatch([click, click]);
  for (let i = 0; i < 10 && !h.shown(f); i++) h.tick(f);
  assert.equal(h.shown(f)?.text, SACK[0][1]);
  await f.connection.dispatch([1, 2].map(() => ({ type: "dialogue_continue", widgetId: (229 << 16) | 4, childIndex: -1 })));
  h.ticks(f, 3);
  assert.equal(percivals(f).length, 1);
});

for (const [stage, then] of [[4, 7], [7, 7], [8, 8]]) {
  test(`the Titan beaten without Excalibur at stage ${stage} speaks twice and leaves ${then} (E t11-18)`, async (t) => {
    const f = actor(t, { at: [2792, 4722, 0], stage }), titan = h.spawn(f, N.BLACK_KNIGHT_TITAN, [2791, 4722, 0]);
    titan.setHitpoints(1);
    f.messages.length = 0;
    for (let i = 0; i < 12 && !h.shown(f); i++) h.swing(f, titan, I.RUNE_SWORD, 5);
    f.player.getCombat().reset();
    assert.ok(f.messages.some(({ text }) => text === "Maybe you need something more to beat the titan?"));
    assert.ok(titan.getHitpoints() > 70, "back to full, less a blow that was on its way");
    assert.deepEqual([h.stage(f), tileOf(f.player.getLocation())[0]], [then, 2792]);
    const shown = h.shown(f), head = f.heads.at(-1);
    assert.deepEqual([head, shown.who, shown.text], INVINCIBLE[0]);
    await h.continueLine(f);
    assert.deepEqual([f.heads.at(-1), h.shown(f).who, h.shown(f).text], INVINCIBLE[1]);
    await h.continueLine(f);
    assert.equal(h.shown(f), null);
  });
}

for (const [stage, ticks] of [[4, "C t7248-7249"], [7, "B t592-593"]]) test(`the Titan killed with Excalibur leaves stage ${stage} as it was (${ticks})`, (t) => {
  const f = actor(t, { at: [2792, 4722, 0], stage }), titan = h.spawn(f, N.BLACK_KNIGHT_TITAN, [2791, 4722, 0]);
  titan.setHitpoints(1);
  f.messages.length = 0;
  const done = () => f.messages.some(({ text }) => text === "Well done! You have defeated the Black Knight Titan!");
  for (let i = 0; i < 12 && !done(); i++) h.swing(f, titan, I.EXCALIBUR, 5);
  assert.ok(done());
  assert.deepEqual([h.stage(f), tileOf(f.player.getLocation())], [stage, [2790, 4722, 0]]);
});

test("the Black Knight Titan is heard as it is hit, strikes and dies (C t7163, t7166, t7249; B t9, t593)", (t) => {
  const f = actor(t, { at: [2792, 4722, 0], stage: 4 }), titan = h.spawn(f, N.BLACK_KNIGHT_TITAN, [2791, 4722, 0]);
  const { NpcCombatSounds } = core;
  for (const [play, sound] of [[() => NpcCombatSounds.hit(titan, f.player), 1972], [() => NpcCombatSounds.attack(titan, f.player), 2566], [() => NpcCombatSounds.death(titan, [f.player]), 512]]) {
    f.calls.length = 0;
    play();
    assert.deepEqual(sounds(f), [sound]);
  }
});
