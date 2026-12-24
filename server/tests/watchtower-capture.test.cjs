// Run after `yarn build`: node --test tests/watchtower-capture.test.cjs
//
// Watchtower against a whole run of the quest on live: the user's RSProx capture Watchtower.bin
// (revision 242.1; docs/quests/watchtower/README.md). Real Player, PlayerSession and ClientConnection,
// the real plugins, cache and map: talks and clicks are packets and each tick runs as World.process
// does. Ticks in the test names are the capture's.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const KEY = "watchtower";
const S = { STARTED: 1, NAILS: 2, RELIC: 3, GUTANOTH: 4, RIDDLE: 5, MAP: 6, SKAVID: 7, NIGHTSHADE: 8, RECIPE: 9, MAGIC: 10, ALL: 11, COMPLETE: 13, READ: 14 };
const V = {
  GUARD: 3117, EAST: 3118, NORTH_WEST: 3119, BATTLEMENT: 3120, PUZZLE: 3121, ROCK: 3124, NIGHTSHADE: 3125, SCENE: 3137,
  TOOTH: 3138, PILLAR_CYAN: 3127, PILLAR_YELLOW: 3128, PILLAR_MAGENTA: 3129, PILLAR_GREY: 3130, SHAMANS: [3131, 3132, 3133, 3134, 3135, 3136],
};
const N = {
  WIZARD: 4397, TOWER_GUARD: 4405, OG: 4364, GREW: 4365, TOBAN: 4366, EAST_GUARD: 4369, NW_GUARD: 4370, BATTLEMENT_GUARD: 4371,
  CITY_GUARD: 4373, SCARED: 4374, MAD: 4375, SKAVID_IG: 4376, SKAVID_AR: 4377, SKAVID_CUR: 4378, ENCLAVE_GUARD: 4381,
};
const BITS = "quest.watchtower.bits";
const DONE = [];

let I;
let Sk;
before(async () => {
  h.key = KEY;
  await h.setup([[2549, 3112], [2930, 4713], [2507, 3114], [2512, 3085], [2576, 3029], [2520, 3040], [2550, 3030],
    [2505, 3062], [2500, 9430], [2590, 9440], [2527, 3011]]);
  I = h.core.ItemIdentifiers;
  Sk = h.core.Skill;
});
after(() => h.teardown());

const stage = (f) => h.quest().getStage(f.player);
const varbit = (f, id) => (f.player.getAttribute("watchtower:varbits") ?? {})[id] ?? 0;
const sentVarbit = (f, id) => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === id).map((c) => c.args[1]);
const count = (f, id) => f.player.getInventory().getAmount(id);
const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
/** Game messages (not the chatbox lines' own chat copies, "Speaker|text"). */
const messages = (f) => f.messages.filter((m) => !String(m.text).includes("|"))
  .map((m) => String(m.text)).filter((text) => !text.startsWith("You have unlocked a new music track"));
const bits = (f) => Number(f.player.getAttribute(BITS)) || 0;
const setBit = (f, bit) => f.player.setAttribute(BITS, bits(f) | (1 << bit));

function actor(t, { at: tile, stage: value = 0, items = [], attributes = {}, levels = 60 } = {}) {
  const f = h.actor(t, { at: tile, stage: value, done: DONE, attributes });
  for (const skill of ["MAGIC", "HERBLORE", "THIEVING", "MINING", "AGILITY"]) {
    f.player.getSkillManager().setMaxLevels(Sk[skill], levels);
    f.player.getSkillManager().setCurrentLevel(Sk[skill], levels, false);
  }
  for (const [id, amount] of items) f.player.getInventory().add(new h.core.Item(id, amount ?? 1), false);
  f.calls.length = 0;
  f.messages.length = 0;
  return f;
}

/** Plays out the conversation, answering menus with `picks`. */
async function play(f, start, picks = []) {
  const from = f.said.length;
  const queue = [...picks];
  await start?.();
  for (let idle = 0, i = 0; i < 600 && idle < 12; i++) {
    const line = h.shown(f);
    if (!line || line.who === "ActionDialogue") { idle++; h.tick(f); continue; }
    idle = 0;
    if (line.who === "menu") {
      if (!queue.length) break;
      await h.choose(f, queue.shift());
      continue;
    }
    await h.continueLine(f);
  }
  return f.said.slice(from).map((s) => (s.who === "menu" ? `MENU[${s.title ?? ""}]: ${s.text}` : `${s.who}: ${s.text}`));
}

async function useOnNpc(f, npc, itemId) {
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === itemId);
  await f.connection.dispatch([{ type: "item_on_npc", targetIndex: npc.getIndex(), itemId, slot, widgetId: 149 << 16 }]);
  for (let i = 0; i < 20 && !h.shown(f); i++) h.tick(f);
}

async function useOnObject(f, objectId, [x, y], itemId) {
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === itemId);
  await f.connection.dispatch([{ type: "item_on_object", itemId, slot, widgetId: 149 << 16, objectId, x, y }]);
  h.ticks(f, 4);
}

async function click(f, id, [x, y], clickType = 1) {
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  await f.connection.dispatch([{ type: "object_option", id, x, y, clickType }]);
  h.tick(f);
}

async function useItems(f, a, b) {
  const items = f.player.getInventory().getItems();
  const slotA = items.findIndex((item) => item?.getId() === a);
  const slotB = items.findIndex((item) => item?.getId() === b);
  await f.connection.dispatch([{ type: "inventory_use_on", slot: slotA, itemId: a, target: { kind: "inventory", slot: slotB, id: b } }]);
  f.connection.processTurnPackets();
  h.tick(f);
}

const talk = (f, npc, picks) => play(f, () => h.talk(f, npc), picks);

test("the start: 'Start the Watchtower quest?' Yes. sets stage 1 as the wizard sends the player searching (t182-216)", async (t) => {
  const f = actor(t, { at: [2548, 3113, 2] });
  const wizard = h.spawn(f, N.WIZARD, [2549, 3116, 2]);
  const said = await talk(f, wizard, ["What's the matter?", "So how come the spell doesn't work?", "Yes."]);
  assert.ok(said.includes("MENU[Start the Watchtower quest?]: Yes.|No."), said.join("\n"));
  assert.ok(said.includes("PLAYER: Can I be of help?"));
  assert.equal(stage(f), S.STARTED);
  const at215 = said.findIndex((line) => line.startsWith("Watchtower Wizard: Try searching the surrounding area."));
  assert.ok(at215 > said.indexOf("PLAYER: I would be happy to."), "the stage moves after the player agrees");
  assert.ok(messages(f).some((text) => text.startsWith("You've started a new quest")), JSON.stringify(messages(f)));
});

test("'Yes.' starts the quest without the skills (Wiki: not required to start)", async (t) => {
  const f = actor(t, { at: [2548, 3113, 2], levels: 10 });
  const wizard = h.spawn(f, N.WIZARD, [2549, 3116, 2]);
  const said = await talk(f, wizard, ["What's the matter?", "So how come the spell doesn't work?", "Yes."]);
  assert.ok(said.includes("PLAYER: Can I be of help?"), said.join("\n"));
  assert.equal(stage(f), S.STARTED);
});

test("'No.' leaves the quest unstarted (t182-185)", async (t) => {
  const f = actor(t, { at: [2548, 3113, 2] });
  const wizard = h.spawn(f, N.WIZARD, [2549, 3116, 2]);
  const said = await talk(f, wizard, ["What's the matter?", "So how come the spell doesn't work?", "No."]);
  assert.ok(said.includes("PLAYER: I'm not interested."));
  assert.equal(stage(f), 0);
});

test("the tower ladder: refused before the quest, the guard waves the player up once after it (t255-259, t2012-2018)", async (t) => {
  const before = actor(t, { at: [2545, 3111, 0] });
  const said = await play(before, () => click(before, 2833, [2544, 3111]));
  assert.ok(said.includes("Tower guard: You can't go up there. That's private, that is."), said.join("\n"));
  assert.equal(at(before)[2], 0);

  const f = actor(t, { at: [2545, 3111, 0], stage: S.STARTED });
  const first = await play(f, () => click(f, 2833, [2544, 3111]));
  assert.ok(first.includes("Tower guard: It is the wizards' helping hand - let 'em up."), first.join("\n"));
  assert.equal(varbit(f, V.GUARD), 1);
  h.ticks(f, 4);
  assert.deepEqual(at(f), [2545, 3111, 1]);
  f.player.moveTo(new h.core.Location(2545, 3111, 0));
  h.ticks(f, 2);
  const again = await play(f, () => click(f, 2833, [2544, 3111]));
  assert.ok(!again.some((line) => line.includes("helping hand")), again.join("\n"));
  h.ticks(f, 4);
  assert.equal(at(f)[2], 1);
});

test("after the quest: the first floor's ladder up to the completed tower's copy, and its ladder back down with the reach (rsprox 2991 t17-19)", async (t) => {
  const f = actor(t, { at: [2549, 3112, 1], stage: S.COMPLETE });
  await click(f, 2796, [2549, 3111]);
  for (let i = 0; i < 6 && at(f)[2] === 1; i++) h.tick(f);
  assert.deepEqual(at(f), [2933, 4712, 2]);
  assert.deepEqual(f.animations.map((a) => a.id), [828]);
  f.animations.length = 0;
  h.ticks(f, 2);
  // Climb-down on the copy's ladder (2797): seq 828 the tick after the click, the real first floor a tick later.
  await click(f, 2797, [2933, 4711]);
  assert.deepEqual(at(f), [2933, 4712, 2], "still on the copy the tick after the click");
  assert.deepEqual(f.animations.map((a) => a.id), [828]);
  h.tick(f);
  assert.deepEqual(at(f), [2549, 3112, 1]);
  h.ticks(f, 2);
  assert.deepEqual(f.animations.map((a) => a.id), [828], "no second animation");
  assert.deepEqual(messages(f), []);
});

test("the first floor's ladder down: the reach (828), the ground floor a tick later, no line (rsprox 2991 t24-27, 295 t74-77, 1150 t10841-10844)", async (t) => {
  const f = actor(t, { at: [2545, 3111, 1], stage: S.COMPLETE });
  await click(f, 17122, [2544, 3111]);
  assert.deepEqual(at(f), [2545, 3111, 1], "still upstairs the tick after the click");
  assert.deepEqual(f.animations.map((a) => a.id), [828]);
  h.tick(f);
  assert.deepEqual(at(f), [2544, 3112, 0]);
  h.ticks(f, 2);
  assert.deepEqual(f.animations.map((a) => a.id), [828]);
  assert.deepEqual(messages(f), []);
});

test("a bush: the search animation, the Wiki's line and the item at once (t309, t393, t285)", async (t) => {
  const f = actor(t, { at: [2544, 3133, 0], stage: S.STARTED });
  const said = await play(f, () => click(f, 2799, [2544, 3134]));
  assert.ok(f.animations.some((a) => a.id === 5216));
  assert.equal(count(f, I.FINGERNAILS), 1);
  assert.ok(said.includes("PLAYER: What's this? Disgusting! Some fingernails. They may be a clue though... I'd better take them."), said.join("\n"));
  const empty = await play(f, () => click(f, 2798, [2546, 3135]));
  assert.ok(empty.includes("PLAYER: Hmmm, nothing here."), empty.join("\n"));
});

test("the trellis: the two messages and the climb, the first floor two ticks later (t325-332)", async (t) => {
  const f = actor(t, { at: [2548, 3120, 0], stage: S.STARTED });
  await click(f, 20056, [2548, 3119]);
  for (let i = 0; i < 6 && at(f)[2] === 0; i++) h.tick(f);
  assert.deepEqual(messages(f).slice(0, 2), ["You climb up the wall...", "...and squeeze in through the window."]);
  assert.ok(f.animations.some((a) => a.id === 828));
  assert.deepEqual(at(f), [2548, 3117, 1]);
});

test("the decoys: 'I have this robe...' and the wizard's answer, also when used on him (t634-666)", async (t) => {
  const f = actor(t, { at: [2548, 3116, 2], stage: S.STARTED, items: [[I.OLD_ROBE], [I.TATTERED_EYE_PATCH]] });
  const wizard = h.spawn(f, N.WIZARD, [2549, 3116, 2]);
  const said = await talk(f, wizard);
  assert.ok(said.includes("PLAYER: I have this robe..."), said.join("\n"));
  assert.ok(said.includes("Watchtower Wizard: No, sorry, this is not evidence. You need to keep searching, I'm afraid."));
  const used = await play(f, () => useOnNpc(f, wizard, I.TATTERED_EYE_PATCH));
  assert.deepEqual(used.slice(0, 2), ["Watchtower Wizard: Let me see...", "Watchtower Wizard: No, sorry, this is not evidence. You need to keep searching, I'm afraid."]);
});

test("the fingernails: stage 2 and the nails go only with 'So what do I do?' (t736-791)", async (t) => {
  const f = actor(t, { at: [2548, 3116, 2], stage: S.STARTED, items: [[I.FINGERNAILS]] });
  const wizard = h.spawn(f, N.WIZARD, [2549, 3116, 2]);
  await talk(f, wizard, ["Shall I search the caves?", "I won't bother then."]);
  assert.equal(stage(f), S.STARTED);
  assert.equal(count(f, I.FINGERNAILS), 1);
  const said = await talk(f, wizard, ["What do you suggest I do?", "So what do I do?"]);
  assert.ok(said.at(-1).startsWith("Watchtower Wizard: You could start by checking out the ogre settlements"), said.join("\n"));
  assert.equal(stage(f), S.NAILS);
  assert.equal(count(f, I.FINGERNAILS), 0);
});

test("Og: the key with his line; the gold for relic part 1 with his line and its box (t1161-1162, t1800-1803)", async (t) => {
  const f = actor(t, { at: [2506, 3113, 0], stage: S.NAILS });
  const og = h.spawn(f, N.OG, [2507, 3114, 0]);
  await talk(f, og, ["I seek entrance to the city of ogres."]);
  assert.equal(count(f, I.TOBANS_KEY), 1);
  assert.ok(!messages(f).some((text) => text.includes("key")), JSON.stringify(messages(f)));
  f.player.getInventory().add(new h.core.Item(I.TOBANS_GOLD, 1), false);
  const said = await talk(f, og, ["I have your gold."]);
  assert.ok(said.includes("ItemStatementDialogue: The ogre gives you part of a horrible statue."), said.join("\n"));
  assert.equal(count(f, I.RELIC_PART_1), 1);
  assert.equal(count(f, I.TOBANS_GOLD), 0);
});

test("the relic: each part with the wizard's line, the assembly and the relic three ticks on (t2026-2040)", async (t) => {
  const f = actor(t, { at: [2548, 3116, 2], stage: S.NAILS, items: [[I.RELIC_PART_1], [I.RELIC_PART_2], [I.RELIC_PART_3]] });
  const wizard = h.spawn(f, N.WIZARD, [2549, 3116, 2]);
  const animations = [];
  const perform = wizard.performAnimation.bind(wizard);
  wizard.performAnimation = (a) => { animations.push(a.getId()); return perform(a); };
  const said = await talk(f, wizard);
  assert.deepEqual(said.slice(0, 8), [
    "PLAYER: An ogre called Og gave me this...",
    "Watchtower Wizard: Ah, it's part of an old ogre statue. I'll take that off you - it might come in handy if I can fix it up.",
    "PLAYER: An ogre called Grew gave me this...",
    "Watchtower Wizard: Ah, it's more of that old ogre statue. I'll take this bit too.",
    "PLAYER: An ogre called Toban gave me this...",
    "Watchtower Wizard: Ah, it's more of that old ogre statue. I'll take this bit too.",
    "Watchtower Wizard: It looks like you've brought me all the pieces of the relic. It is as I thought - a statue symbolising an ogre warrior of old.",
    "Watchtower Wizard: Well, if you ever want to make friends with an ogre, this is the item to have! Now I'll try to assemble it...",
  ]);
  assert.ok(said.includes("ItemStatementDialogue: The wizard gives you a complete statue."), said.join("\n"));
  assert.ok(animations.includes(5352));
  assert.equal(stage(f), S.RELIC);
  assert.equal(count(f, I.OGRE_RELIC), 1);
  for (const part of [I.RELIC_PART_1, I.RELIC_PART_2, I.RELIC_PART_3]) assert.equal(count(f, part), 0);
});

test("the north-west guard with the relic: the Wiki's 'carrying the relic' branch only (live also stopped first, t2308-2314), stage 4", async (t) => {
  const f = actor(t, { at: [2510, 3060, 0], stage: S.RELIC, items: [[I.OGRE_RELIC]] });
  f.player.getPacketSender().sendVarbit(V.NORTH_WEST, 0);
  f.player.setAttribute("watchtower:varbits", { [V.TOOTH]: 1, [V.GUARD]: 1 });
  const guard = h.spawn(f, N.NW_GUARD, [2509, 3061, 0]);
  const said = await talk(f, guard);
  assert.deepEqual(said.slice(0, 4).map((line) => line.replace(/^[^:]+: /, "")), [
    "I've got a proof of friendship right here!",
    "Well, what proof of friendship did you bring?",
    "I have a relic!",
    "It's got the statue of Dalgroth. Welcome to Gu'Tanoth, friend of the ogres.",
  ], said.join("\n"));
  assert.equal(stage(f), S.GUTANOTH);
  assert.equal(count(f, I.OGRE_RELIC), 0);
  assert.equal(varbit(f, V.NORTH_WEST), 1);
});

test("the east guards: the gold asked for once, taken next time; the gate opens for the player (t2214-2230, t3271)", async (t) => {
  const f = actor(t, { at: [2551, 3033, 0], stage: S.RELIC, items: [[I.GOLD_BAR]] });
  const guard = h.spawn(f, N.EAST_GUARD, [2551, 3032, 0]);
  const first = await talk(f, guard);
  assert.deepEqual(first.map((line) => line.replace(/^[^:]+: /, "")), [
    "Halt! You cannot pass here.", "I am a friend to ogres.",
    "You will be my friend only with gold. Bring me a bar of pure gold and I will let you pass.",
  ], first.join("\n"));
  assert.equal(varbit(f, V.EAST), 1);
  const second = await talk(f, guard);
  assert.ok(second.includes("PLAYER: Here it is!") && second.some((line) => line.endsWith("It's brought it! On your way.")), second.join("\n"));
  assert.equal(count(f, I.GOLD_BAR), 0);
  h.ticks(f, 8);
  const third = await talk(f, guard);
  assert.ok(third.some((line) => line.endsWith("I know you, creature; you may pass.")), third.join("\n"));
});

test("the battlement guards: the gift asked for (3120), the rock cake taken with the next line (t2444-2458)", async (t) => {
  const f = actor(t, { at: [2500, 3013, 0], stage: S.GUTANOTH, items: [[I.ROCK_CAKE]] });
  const guard = h.spawn(f, N.BATTLEMENT_GUARD, [2502, 3014, 0]);
  await talk(f, guard, ["But I am a friend to ogres..."]);
  assert.equal(varbit(f, V.BATTLEMENT), 1);
  const said = await talk(f, guard);
  assert.ok(said.includes("ItemStatementDialogue: You offer the guard a rock cake."), said.join("\n"));
  assert.equal(count(f, I.ROCK_CAKE), 0);
  assert.ok(bits(f) & (1 << 11), "the guards have their cake");
});

test("the city guard: stage 5 with the riddle, the death rune for the map on Talk-to (t2636-2665)", async (t) => {
  const f = actor(t, { at: [2541, 3033, 0], stage: S.GUTANOTH, items: [[I.DEATH_RUNE, 20]] });
  const guard = h.spawn(f, N.CITY_GUARD, [2541, 3034, 0]);
  await talk(f, guard, ["I seek passage into the skavid caves"]);
  assert.equal(stage(f), S.RIDDLE);
  assert.equal(varbit(f, V.PUZZLE), 1);
  const said = await talk(f, guard);
  assert.equal(said[0], "PLAYER: I worked it out!", said.join("\n"));
  assert.ok(said.includes("ItemStatementDialogue: The guard takes your death rune and gives you a map."));
  assert.equal(stage(f), S.MAP);
  assert.equal(count(f, I.SKAVID_MAP), 1);
  assert.equal(count(f, I.DEATH_RUNE), 19);
});

test("the skavids: no words yet, then the right word, a wrong one and 'already talked' (t2912-3096)", async (t) => {
  const f = actor(t, { at: [2499, 9451, 0], stage: S.MAP });
  const cur = h.spawn(f, N.SKAVID_CUR, [2500, 9450, 0]);
  const unknown = await talk(f, cur);
  assert.deepEqual(unknown, ["Skavid: Bidith tanath...", "PLAYER: ???"], unknown.join("\n"));
  assert.deepEqual(messages(f).slice(-2), ["The skavid is trying to communicate...", "You don't know any skavid words yet!"]);
  setBit(f, 12);
  f.messages.length = 0;
  const right = await talk(f, cur, ["Cur."]);
  assert.deepEqual(right, ["Skavid: Bidith tanath...", "MENU[Select an option]: Cur.|Ar.|Ig.|Nod.|Gor.", "PLAYER: Cur.", "Skavid: Cur, cur tanath!"], right.join("\n"));
  assert.deepEqual(messages(f), ["The skavid is trying to communicate...", "It seems the skavid understood you."]);
  assert.ok(bits(f) & (1 << 15));
  f.messages.length = 0;
  const again = await talk(f, cur);
  assert.deepEqual(again, ["Skavid: Cur tanath!"], again.join("\n"));
  assert.ok(messages(f).includes("You have already talked to this skavid."));

  const ar = h.spawn(f, N.SKAVID_AR, [2500, 9452, 0]);
  f.messages.length = 0;
  const wrong = await talk(f, ar, ["Ig.", "Ar."]);
  assert.ok(wrong.includes("Skavid: ???") && wrong.includes("Skavid: Ar, ar cur!"), wrong.join("\n"));
  assert.ok(messages(f).includes("It seems that was the wrong reply."));
  assert.ok(bits(f) & (1 << 13));
});

test("the mad skavid: the crystal and stage 7 with his line, then its box (t3310-3320)", async (t) => {
  const f = actor(t, { at: [2522, 9412, 0], stage: S.MAP });
  for (const bit of [12, 13, 14, 15, 16]) setBit(f, bit);
  const mad = h.spawn(f, N.MAD, [2523, 9411, 0]);
  t.mock.method(Math, "random", () => 0.99); // "Gor nod..." / Tanath, the transcript's own
  const said = await talk(f, mad, ["Tanath."]);
  assert.ok(said.includes("ItemStatementDialogue: The skavid gives you a large crystal."), said.join("\n"));
  assert.equal(stage(f), S.SKAVID);
  assert.equal(count(f, I.CRYSTAL_2), 1);
});

test("nightshade on an enclave guard: stage 8, the warning screen, in, and the scene once (t3451, t3632-3670)", async (t) => {
  const f = actor(t, { at: [2507, 3041, 0], stage: S.SKAVID, items: [[I.CAVE_NIGHTSHADE]] });
  const guard = h.spawn(f, N.ENCLAVE_GUARD, [2507, 3040, 0]);
  await useOnNpc(f, guard, I.CAVE_NIGHTSHADE);
  assert.equal(stage(f), S.NIGHTSHADE);
  assert.equal(count(f, I.CAVE_NIGHTSHADE), 0);
  await h.continueLine(f);
  h.ticks(f, 2);
  assert.deepEqual(sentVarbit(f, 3862), [1], "the cws_warning_12 screen, counted");
  assert.equal(f.player.getPacketSender().getMainInterfaceId?.() ?? 573, 573);
  const yes = (573 << 16) | 17;
  h.PM.emitInterfaceActionClick({ player: f.player, buttonId: yes, action: 0, opId: 1, groupId: 573, childId: 17, handled: false });
  h.tick(f);
  assert.ok(messages(f).includes("You run past the guard while he's busy."), JSON.stringify(messages(f)));
  assert.equal(varbit(f, V.NIGHTSHADE), 1);
  for (let i = 0; i < 45 && varbit(f, V.SCENE) === 0; i++) {
    if (h.shown(f)) await h.continueLine(f); else h.tick(f);
  }
  assert.equal(varbit(f, V.SCENE), 1);
  h.ticks(f, 3);
  assert.deepEqual(at(f), [2588, 9410, 0]);
});

test("the potion: the recipe at stage 9, mixed right with 10 XP a step, the wrong order explodes (t5065, t5084-5087, t5272-5280)", async (t) => {
  const f = actor(t, { at: [2548, 3116, 2], stage: S.NIGHTSHADE });
  const wizard = h.spawn(f, N.WIZARD, [2549, 3116, 2]);
  await talk(f, wizard);
  assert.equal(stage(f), S.RECIPE);
  for (const id of [I.GUAM_POTION_UNF_, I.JANGERBERRIES, I.BAT_BONES, I.PESTLE_AND_MORTAR]) f.player.getInventory().add(new h.core.Item(id, 1), false);
  await useItems(f, I.PESTLE_AND_MORTAR, I.BAT_BONES);
  assert.equal(count(f, I.GROUND_BAT_BONES), 1);
  assert.ok(messages(f).includes("You grind the bones to a powder."));
  const xp = f.player.getSkillManager().getExperience(Sk.HERBLORE);
  await useItems(f, I.JANGERBERRIES, I.GUAM_POTION_UNF_);
  await useItems(f, I.GROUND_BAT_BONES, I.VIAL_4);
  assert.equal(count(f, I.POTION_3), 1);
  assert.equal(f.player.getSkillManager().getExperience(Sk.HERBLORE) - xp, 20);
  assert.ok(messages(f).includes("You produce a strong potion."));

  const g = actor(t, { at: [2548, 3116, 2], stage: S.RECIPE, items: [[I.GUAM_POTION_UNF_], [I.GROUND_BAT_BONES]] });
  await useItems(g, I.GROUND_BAT_BONES, I.GUAM_POTION_UNF_);
  assert.ok(messages(g).includes("You mixed the ingredients incorrectly and the mixture exploded."), JSON.stringify(messages(g)));
  assert.equal(count(g, I.VIAL), 1);
});

test("the infusion: the wizard mutters as the chat closes, the magic potion and stage 10 four ticks on (t5443-5450)", async (t) => {
  const f = actor(t, { at: [2548, 3116, 2], stage: S.RECIPE, items: [[I.POTION_3]] });
  const wizard = h.spawn(f, N.WIZARD, [2549, 3116, 2]);
  await h.talk(f, wizard);
  let mutter;
  for (let i = 0; i < 40 && stage(f) < S.MAGIC; i++) {
    if (!mutter && messages(f).includes("The wizard mutters strange words over the liquid...")) mutter = f.tick;
    if (h.shown(f)) await h.continueLine(f); else h.tick(f);
  }
  assert.ok(mutter, JSON.stringify(messages(f)));
  assert.equal(stage(f), S.MAGIC);
  assert.ok(f.tick - mutter >= 3, `the potion ${f.tick - mutter} ticks after the mutter`);
  assert.equal(count(f, I.MAGIC_OGRE_POTION), 1);
});

test("the shamans: the potion poured, the shaman gone eight ticks later; the sixth leaves the crystal (t5709-5852)", async (t) => {
  const f = actor(t, { at: [2596, 9433, 0], stage: S.MAGIC, items: [[I.MAGIC_OGRE_POTION]] });
  const vars = {};
  for (const id of V.SHAMANS.slice(0, 5)) vars[id] = 1;
  f.player.setAttribute("watchtower:varbits", vars);
  const shaman = h.spawn(f, 6213, [2597, 9433, 0]);
  await useOnNpc(f, shaman, I.MAGIC_OGRE_POTION);
  assert.ok(f.animations.some((a) => a.id === 5361));
  for (let i = 0; i < 12 && varbit(f, V.SHAMANS[5]) === 0; i++) h.tick(f);
  assert.equal(varbit(f, V.SHAMANS[5]), 1);
  assert.ok(messages(f).includes("There is a bright flash!") && messages(f).includes("You hear a scream...<br>The shaman dissolves before your eyes."));
  for (let i = 0; i < 5 && count(f, I.CRYSTAL_3) === 0; i++) h.tick(f);
  assert.equal(count(f, I.CRYSTAL_3), 1);
  assert.equal(count(f, I.MAGIC_OGRE_POTION), 0);
  assert.equal(count(f, I.VIAL), 1);
  assert.ok(shaman.isRegistered(), "the shaman is gone for this player only (its multinpc)");
});

test("the pillars and the lever: wrong crystal refused, stage 13, the completed tower and the rewards (t6004-6062)", async (t) => {
  const f = actor(t, { at: [2546, 3114, 2], stage: S.MAGIC, items: [[I.CRYSTAL], [I.CRYSTAL_2], [I.CRYSTAL_3], [I.CRYSTAL_4]] });
  for (const id of V.SHAMANS) f.player.setAttribute("watchtower:varbits", { ...(f.player.getAttribute("watchtower:varbits") ?? {}), [id]: 1 });
  const wizard = h.spawn(f, N.WIZARD, [2549, 3116, 2]);
  await talk(f, wizard);
  assert.equal(stage(f), S.ALL);
  await useOnObject(f, 20033, [2548, 3116], I.CRYSTAL_3);
  assert.ok(messages(f).includes("That is not the right crystal for this pillar; try another."), JSON.stringify(messages(f)));
  for (const [loc, x, y, crystal, id] of [[20029, 2545, 3113, I.CRYSTAL, V.PILLAR_YELLOW], [20033, 2548, 3116, I.CRYSTAL_2, V.PILLAR_MAGENTA],
    [20025, 2545, 3116, I.CRYSTAL_3, V.PILLAR_CYAN], [20037, 2548, 3113, I.CRYSTAL_4, V.PILLAR_GREY]]) {
    await useOnObject(f, loc, [x, y], crystal);
    for (let i = 0; i < 6 && varbit(f, id) === 0; i++) h.tick(f);
    assert.equal(varbit(f, id), 1, `pillar ${loc}`);
  }
  const coins = count(f, I.COINS);
  await click(f, 2794, [2543, 3115]);
  for (let i = 0; i < 10 && stage(f) < S.COMPLETE; i++) h.tick(f);
  assert.equal(stage(f), S.COMPLETE);
  assert.ok(messages(f).includes("The magic force field activates."));
  assert.equal(varbit(f, V.PILLAR_CYAN), 2);
  assert.deepEqual(at(f), [2928, 4715, 2]);
  const said = await play(f, () => h.ticks(f, 5));
  assert.ok(said.some((line) => line.startsWith("Watchtower Wizard: Marvellous! It works!")), said.join("\n"));
  assert.equal(count(f, I.COINS) - coins, 5000);
  assert.equal(count(f, I.SPELL_SCROLL), 1);
  h.ticks(f, 4);
  assert.ok(messages(f).some((text) => text.startsWith("Congratulations, you've completed a quest")), JSON.stringify(messages(f)));
});

test("the scroll: stage 14, the two boxes and the dust (t6093-6096)", async (t) => {
  const f = actor(t, { at: [2933, 4713, 2], stage: S.COMPLETE, items: [[I.SPELL_SCROLL]] });
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === I.SPELL_SCROLL);
  await f.connection.dispatch([{ type: "inventory_action", slot, itemId: I.SPELL_SCROLL, widgetId: 3214, option: "Read" }]);
  h.ticks(f, 4);
  assert.equal(stage(f), S.READ);
  assert.ok(f.animations.some((a) => a.id === 5354));
  assert.equal(count(f, I.SPELL_SCROLL), 0);
  assert.deepEqual(messages(f), ["You memorise what is written on the scroll.",
    "You can now cast the Watchtower teleport spell... ...Provided you have the required runes and magic level.", "The scroll crumbles to dust."]);
});

test("an old save: completion 12 becomes 13 with live's varbits, once (login migration)", async (t) => {
  const f = actor(t, { at: [2549, 3112, 0] });
  f.player.setAttribute("quest.watchtower.stage", 12);
  f.player.setAttribute("watchtower:save-version", 0);
  f.player.setAttribute(BITS, (1 << 17) | (6 << 18));
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.equal(stage(f), S.COMPLETE);
  assert.equal(varbit(f, V.TOOTH), 1);
  assert.equal(varbit(f, V.PILLAR_YELLOW), 2);
  for (const id of V.SHAMANS) assert.equal(varbit(f, id), 1);
});

test("the completed tower: its top floor is the copy, by ladder and by the spell (t6113, t6337)", async (t) => {
  const f = actor(t, { at: [2549, 3112, 1], stage: S.READ });
  await click(f, 2796, [2549, 3111]);
  h.ticks(f, 4);
  assert.deepEqual(at(f), [2933, 4712, 2]);
});

test("the enclave scene: a logout inside its copy is saved at the enclave entrance and the scene plays again (t3638-3670)", async (t) => {
  const f = actor(t, { at: [2507, 3041, 0], stage: S.NIGHTSHADE, items: [[I.CAVE_NIGHTSHADE]] });
  const guard = h.spawn(f, N.ENCLAVE_GUARD, [2507, 3040, 0]);
  await useOnNpc(f, guard, I.CAVE_NIGHTSHADE);
  await h.continueLine(f);
  h.ticks(f, 2);
  h.PM.emitInterfaceActionClick({ player: f.player, buttonId: (573 << 16) | 17, action: 0, opId: 1, groupId: 573, childId: 17, handled: false });
  for (let i = 0; i < 10 && !(f.player.getArea() instanceof h.core.TemplatedInstanceArea); i++) h.tick(f);
  assert.ok(f.player.getArea() instanceof h.core.TemplatedInstanceArea, "the scene plays in a copy of the enclave");
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.deepEqual(at(f), [2588, 9410, 0]);
  assert.equal(varbit(f, V.SCENE), 0, "an unfinished scene is not marked seen");
});

test("the lever: a logout in the ticks after it still has the rewards with the completion", async (t) => {
  const f = actor(t, { at: [2543, 3116, 2], stage: S.ALL });
  const vars = {};
  for (const id of [V.PILLAR_CYAN, V.PILLAR_YELLOW, V.PILLAR_MAGENTA, V.PILLAR_GREY]) vars[id] = 1;
  f.player.setAttribute("watchtower:varbits", vars);
  const xp = f.player.getSkillManager().getExperience(Sk.MAGIC);
  await click(f, 2794, [2543, 3115]);
  for (let i = 0; i < 6 && stage(f) < S.COMPLETE; i++) h.tick(f);
  assert.equal(stage(f), S.COMPLETE);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 8);
  assert.equal(f.player.getSkillManager().getExperience(Sk.MAGIC) - xp, 15250);
  assert.equal(count(f, I.COINS), 5000);
  assert.equal(count(f, I.SPELL_SCROLL), 1);
});

test("the scared skavid's ogre: in and out in a puff of smoke, and gone on a logout mid-scene (t2995-3001)", async (t) => {
  const f = actor(t, { at: [2502, 9431, 0], stage: S.MAP });
  const skavid = h.spawn(f, N.SCARED, [2502, 9430, 0]);
  await play(f, () => h.talk(f, skavid), ["Okay, okay, I'm not going to hurt you."]);
  assert.ok(f.calls.some((c) => c.name === "sendGraphic"), "the smoke");
  const g = actor(t, { at: [2502, 9431, 0], stage: S.MAP });
  const skavid2 = h.spawn(g, N.SCARED, [2502, 9430, 0]);
  await h.talk(g, skavid2);
  for (let i = 0; i < 30; i++) {
    const line = h.shown(g);
    if (line?.who === "menu") { await h.choose(g, "Okay, okay, I'm not going to hurt you."); continue; }
    if (line?.text?.startsWith("You will have to learn skavid")) { await h.continueLine(g); break; }
    if (line) await h.continueLine(g); else h.tick(g);
  }
  h.ticks(g, 1);
  const before = [...h.core.World.getNpcs()].filter((npc) => npc?.getId?.() === 4384 && npc.isRegistered?.()).length;
  assert.ok(before >= 1, "the ogre is out");
  h.PM.emitPlayerLogout({ player: g.player, username: g.player.getUsername() });
  h.ticks(g, 2);
  assert.equal([...h.core.World.getNpcs()].filter((npc) => npc?.getId?.() === 4384 && npc.isRegistered?.()).length, before - 1);
});

test("the tower ladder: walking off during the guard's line does not climb", async (t) => {
  const f = actor(t, { at: [2545, 3111, 0], stage: S.STARTED });
  await click(f, 2833, [2544, 3111]);
  for (let i = 0; i < 5 && !h.shown(f); i++) h.tick(f);
  assert.ok(h.shown(f)?.text?.includes("helping hand"));
  await f.connection.dispatch([{ type: "move", worldX: 2548, worldY: 3108, modifierFlags: 0, run: false }]);
  h.ticks(f, 8);
  assert.equal(at(f)[2], 0, JSON.stringify(at(f)));
});

test("the relic: a talk cut short after the third part is finished on the next talk", async (t) => {
  const f = actor(t, { at: [2548, 3116, 2], stage: S.NAILS, attributes: { [BITS]: (1 << 6) | (1 << 7) | (1 << 8) } });
  const wizard = h.spawn(f, N.WIZARD, [2549, 3116, 2]);
  const said = await talk(f, wizard);
  assert.ok(said.includes("ItemStatementDialogue: The wizard gives you a complete statue."), said.join("\n"));
  assert.equal(stage(f), S.RELIC);
  assert.equal(count(f, I.OGRE_RELIC), 1);
});

test("the lever with a full pack: the coins and scroll land in the completed tower, not on the floor left behind", async (t) => {
  const f = actor(t, { at: [2543, 3116, 2], stage: S.ALL });
  const vars = {};
  for (const id of [V.PILLAR_CYAN, V.PILLAR_YELLOW, V.PILLAR_MAGENTA, V.PILLAR_GREY]) vars[id] = 1;
  f.player.setAttribute("watchtower:varbits", vars);
  while (!f.player.getInventory().isFull()) f.player.getInventory().add(new h.core.Item(I.BONES, 1), false);
  await click(f, 2794, [2543, 3115]);
  for (let i = 0; i < 6 && stage(f) < S.COMPLETE; i++) h.tick(f);
  const ground = h.core.World.getItems().filter((g) => g.getPosition().getX() === 2928 && g.getPosition().getY() === 4715);
  assert.ok(ground.some((g) => g.getItem().getId() === I.COINS && g.getItem().getAmount() === 5000), "the coins at (2928,4715)");
  assert.ok(ground.some((g) => g.getItem().getId() === I.SPELL_SCROLL));
});

test("::quest and quest packs: a completion from elsewhere still pays the coins and scroll; experience: false holds the XP", async (t) => {
  const f = actor(t, { at: [2549, 3112, 0] });
  const xp = f.player.getSkillManager().getExperience(Sk.MAGIC);
  h.quest().complete(f.player, { experience: false, scroll: false });
  assert.equal(stage(f), S.COMPLETE);
  assert.equal(count(f, I.COINS), 5000);
  assert.equal(count(f, I.SPELL_SCROLL), 1);
  assert.equal(f.player.getSkillManager().getExperience(Sk.MAGIC), xp);
});

test("the gap needs Agility 25 (Wiki: Gap (Gu'Tanoth))", async (t) => {
  const f = actor(t, { at: [2530, 3025, 0], stage: S.GUTANOTH, items: [[I.COINS, 20]], levels: 20 });
  await click(f, 2830, [2530, 3026]);
  h.ticks(f, 3);
  assert.ok(messages(f).includes("You need an Agility level of 25 to jump this gap."), JSON.stringify(messages(f)));
  assert.equal(count(f, I.COINS), 20);
  assert.equal(at(f)[1] <= 3026, true);
});

test("the run past: a player gone from the entrance in its three ticks is not pulled in", async (t) => {
  const f = actor(t, { at: [2505, 3039, 0], stage: S.COMPLETE });
  await click(f, 2804, [2504, 3037]);
  h.PM.emitInterfaceActionClick({ player: f.player, buttonId: (573 << 16) | 17, action: 0, opId: 1, groupId: 573, childId: 17, handled: false });
  h.tick(f);
  f.player.moveTo(new h.core.Location(3222, 3218, 0));
  h.ticks(f, 5);
  assert.deepEqual(at(f), [3222, 3218, 0]);
});

test("lost items: Og's spare key and the mad skavid's spare crystal come with their lines", async (t) => {
  const f = actor(t, { at: [2506, 3113, 0], stage: S.NAILS, attributes: { [BITS]: 1 << 4 } });
  const og = h.spawn(f, N.OG, [2507, 3114, 0]);
  const said = await talk(f, og, ["I have lost the key!"]);
  assert.ok(said.some((line) => line.includes("Stoopid! Take another")), said.join("\n"));
  assert.equal(count(f, I.TOBANS_KEY), 1);

  const g = actor(t, { at: [2522, 9412, 0], stage: S.SKAVID });
  const mad = h.spawn(g, N.MAD, [2523, 9411, 0]);
  const again = await talk(g, mad, ["But I've lost it!"]);
  assert.ok(again.some((line) => line.includes("Alright, take this one then")), again.join("\n"));
  assert.equal(count(g, I.CRYSTAL_2), 1);
});

test("the gap after the quest: the toll talk and 5 Agility XP every time (Wiki: Gap (Gu'Tanoth))", async (t) => {
  const f = actor(t, { at: [2530, 3025, 0], stage: S.READ, items: [[I.COINS, 20]] });
  const guard = h.spawn(f, 4372, [2529, 3023, 0]);
  void guard;
  const xp = f.player.getSkillManager().getExperience(Sk.AGILITY);
  const said = await play(f, () => click(f, 2830, [2530, 3026]), ["Okay, I'll pay it."]);
  assert.ok(said.some((line) => line.includes("If you want to cross here, you must pay me 20 gold pieces first!")), said.join("\n"));
  h.ticks(f, 3);
  assert.deepEqual(at(f), [2530, 3029, 0]);
  assert.equal(count(f, I.COINS), 0);
  assert.equal(f.player.getSkillManager().getExperience(Sk.AGILITY) - xp, 5);
});

test("lost later: Grew's yellow crystal at stage 10, and a new potion infused when the magic one is lost", async (t) => {
  const f = actor(t, { at: [2512, 3083, 0], stage: S.MAGIC, attributes: { [BITS]: (1 << 2) | (1 << 3) } });
  const grew = h.spawn(f, N.GREW, [2513, 3084, 0]);
  const said = await talk(f, grew, ["I've lost the crystal you gave me."]);
  assert.ok(said.some((line) => line.includes("I suppose you want another?")), said.join("\n"));
  assert.equal(count(f, I.CRYSTAL), 1);

  const g = actor(t, { at: [2548, 3116, 2], stage: S.MAGIC, items: [[I.POTION_3]], attributes: { "watchtower:varbits": { [V.SHAMANS[0]]: 1 } } });
  const wizard = h.spawn(g, N.WIZARD, [2549, 3116, 2]);
  await talk(g, wizard);
  assert.equal(count(g, I.MAGIC_OGRE_POTION), 1);
  assert.equal(count(g, I.POTION_3), 0);
});

test("a skavid talk closed before its '???' still lets the player learn the word later", async (t) => {
  const f = actor(t, { at: [2499, 9451, 0], stage: S.MAP });
  const cur = h.spawn(f, N.SKAVID_CUR, [2500, 9450, 0]);
  await h.talk(f, cur);
  f.player.getDialogueManager().reset();
  f.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(f, 2);
  setBit(f, 12);
  f.messages.length = 0;
  await talk(f, cur, ["Cur."]);
  assert.ok(bits(f) & (1 << 15), "Cur learned");
  assert.ok(messages(f).includes("It seems the skavid understood you."));
});

test("Toban: a lost relic part comes back without the 'you lie to me' line", async (t) => {
  const f = actor(t, { at: [2576, 3030, 0], stage: S.NAILS, attributes: { [BITS]: (1 << 0) | (1 << 1) } });
  const toban = h.spawn(f, N.TOBAN, [2576, 3031, 0]);
  const said = await talk(f, toban, ["I can't find the relic part you gave me."]);
  assert.ok(!said.some((line) => line.includes("you lie to me")), said.join("\n"));
  h.ticks(f, 2);
  assert.equal(count(f, I.RELIC_PART_3), 1);
});

test("Og after his part is done and before the quest: no other NPC's lines", async (t) => {
  const f = actor(t, { at: [2506, 3113, 0], stage: 0 });
  const og = h.spawn(f, N.OG, [2507, 3114, 0]);
  const said = await talk(f, og);
  assert.ok(!said.some((line) => line.includes("Tower guard") || line.includes("tower guards")), said.join("\n"));
});

test("the enclave scene: played through, the player stands at the entrance with controls, cutscene state and the exit save restored", async (t) => {
  const f = actor(t, { at: [2507, 3041, 0], stage: S.NIGHTSHADE, items: [[I.CAVE_NIGHTSHADE]] });
  const guard = h.spawn(f, N.ENCLAVE_GUARD, [2507, 3040, 0]);
  await useOnNpc(f, guard, I.CAVE_NIGHTSHADE);
  await h.continueLine(f);
  h.ticks(f, 2);
  h.PM.emitInterfaceActionClick({ player: f.player, buttonId: (573 << 16) | 17, action: 0, opId: 1, groupId: 573, childId: 17, handled: false });
  for (let i = 0; i < 60 && varbit(f, V.SCENE) === 0; i++) {
    if (h.shown(f)) await h.continueLine(f); else h.tick(f);
  }
  h.ticks(f, 4);
  assert.equal(varbit(f, V.SCENE), 1);
  assert.deepEqual(at(f), [2588, 9410, 0]);
  assert.equal(f.player.getArea() instanceof h.core.TemplatedInstanceArea, false);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(f.player.isUntargetable(), false);
  assert.equal(f.player.getPacketSender().getVarbit(542), 0);
  assert.equal(f.player.getPacketSender().getVarbit(6719), 0);
  assert.equal(f.player.getAttribute("watchtower:scene-exit") ?? null, null);
});

test("the east guards want the gold bar even after the relic got the player in (Wiki); the gate says a guard calls you over", async (t) => {
  const f = actor(t, { at: [2551, 3033, 0], stage: S.GUTANOTH });
  f.player.setAttribute("watchtower:varbits", { ...(f.player.getAttribute("watchtower:varbits") ?? {}), [V.EAST]: 1 });
  const guard = h.spawn(f, N.EAST_GUARD, [2551, 3032, 0]);
  const said = await talk(f, guard);
  assert.ok(said.some((line) => line.endsWith("Creature, did you bring me the gold?")), said.join("\n"));
  assert.ok(!said.some((line) => line.includes("I know you")));
  f.player.moveTo(new h.core.Location(2550, 3029, 0));
  h.ticks(f, 2);
  f.messages.length = 0;
  await play(f, () => click(f, 2786, [2550, 3028]));
  for (let i = 0; i < 6 && !messages(f).length; i++) h.tick(f);
  assert.ok(messages(f).includes("A nearby guard calls you over."), JSON.stringify({ m: messages(f), at: at(f) }));
  assert.equal(at(f)[1] >= 3028, true, "still inside the city");
});

test("the gap's toll: paid once until the player jumps back south (Wiki: Gap (Gu'Tanoth))", async (t) => {
  const f = actor(t, { at: [2530, 3025, 0], stage: S.GUTANOTH, items: [[I.COINS, 40]] });
  h.spawn(f, 4372, [2529, 3023, 0]);
  await play(f, () => click(f, 2830, [2530, 3026]), ["Okay, I'll pay it."]);
  h.ticks(f, 3);
  assert.deepEqual(at(f), [2530, 3029, 0]);
  f.player.moveTo(new h.core.Location(2530, 3025, 0)); // teleported out and back: still paid
  h.ticks(f, 2);
  const free = await play(f, () => click(f, 2830, [2530, 3026]));
  h.ticks(f, 3);
  assert.ok(!free.some((line) => line.includes("20 gold pieces")), free.join("\n"));
  assert.deepEqual(at(f), [2530, 3029, 0]);
  assert.equal(count(f, I.COINS), 20);
  await click(f, 2831, [2531, 3029]);
  h.ticks(f, 4);
  for (let i = 0; i < 5 && h.shown(f); i++) await h.continueLine(f);
  f.player.moveTo(new h.core.Location(2530, 3025, 0));
  h.ticks(f, 2);
  const again = await play(f, () => click(f, 2830, [2530, 3026]));
  assert.ok(again.some((line) => line.includes("20 gold pieces")), again.join("\n"));
});

test("the enclave scene: a teleport during its fade calls it off and gives the controls back", async (t) => {
  const f = actor(t, { at: [2507, 3041, 0], stage: S.NIGHTSHADE, items: [[I.CAVE_NIGHTSHADE]] });
  const guard = h.spawn(f, N.ENCLAVE_GUARD, [2507, 3040, 0]);
  await useOnNpc(f, guard, I.CAVE_NIGHTSHADE);
  await h.continueLine(f);
  h.ticks(f, 2);
  h.PM.emitInterfaceActionClick({ player: f.player, buttonId: (573 << 16) | 17, action: 0, opId: 1, groupId: 573, childId: 17, handled: false });
  for (let i = 0; i < 8 && at(f)[1] < 9000; i++) h.tick(f);
  assert.ok(at(f)[1] > 9000, "in the fade at the entrance");
  f.player.moveTo(new h.core.Location(3222, 3218, 0));
  h.ticks(f, 8);
  assert.deepEqual(at(f), [3222, 3218, 0]);
  assert.equal(f.player.getArea() instanceof h.core.TemplatedInstanceArea, false);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(varbit(f, V.SCENE), 0);
});

test("the shamans: the potion works for a player who has died since logging in", async (t) => {
  const f = actor(t, { at: [2596, 9433, 0], stage: S.MAGIC });
  f.player.appendDeath();
  for (let i = 0; i < 30 && (f.player.isDyingReturn() !== false || f.player.busy()); i++) h.tick(f);
  assert.equal(f.player.isDyingReturn(), false, "back on their feet");
  f.player.moveTo(new h.core.Location(2596, 9433, 0));
  f.player.getInventory().add(new h.core.Item(I.MAGIC_OGRE_POTION, 1), false);
  h.ticks(f, 3);
  const shaman = h.spawn(f, 6208, [2597, 9433, 0]);
  await useOnNpc(f, shaman, I.MAGIC_OGRE_POTION);
  for (let i = 0; i < 12 && varbit(f, V.SHAMANS[0]) === 0; i++) h.tick(f);
  assert.equal(varbit(f, V.SHAMANS[0]), 1);
  assert.ok(messages(f).includes("The ogre dissolves into spirit form."));
});

test("the shamans: a potion dropped during the pour destroys nothing", async (t) => {
  const f = actor(t, { at: [2596, 9433, 0], stage: S.MAGIC, items: [[I.MAGIC_OGRE_POTION]] });
  const shaman = h.spawn(f, 6208, [2597, 9433, 0]);
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === I.MAGIC_OGRE_POTION);
  await f.connection.dispatch([{ type: "item_on_npc", targetIndex: shaman.getIndex(), itemId: I.MAGIC_OGRE_POTION, slot, widgetId: 149 << 16 }]);
  for (let i = 0; i < 15 && !f.animations.some((a) => a.id === 5361); i++) h.tick(f);
  assert.ok(f.animations.some((a) => a.id === 5361), "the pour started");
  f.player.getInventory().deleteNumber(I.MAGIC_OGRE_POTION, 1);
  h.ticks(f, 10);
  assert.equal(varbit(f, V.SHAMANS[0]), 0);
});

test("a paid east gate opens on a click from inside the city and lets the player through (t3257-3270)", async (t) => {
  const f = actor(t, { at: [2550, 3029, 0], stage: S.GUTANOTH, attributes: { [BITS]: 1 << 25 } });
  await click(f, 2786, [2550, 3028]);
  h.ticks(f, 4);
  assert.equal(at(f)[1], 3027, JSON.stringify(at(f)));
});

test("the mad skavid's phrases (Wiki): the capture's 'Bidith ig...' takes Cur; a wrong word is 'The response was wrong.' and ???", async (t) => {
  const f = actor(t, { at: [2522, 9412, 0], stage: S.MAP });
  for (const bit of [12, 13, 14, 15, 16]) setBit(f, bit);
  const mad = h.spawn(f, N.MAD, [2523, 9411, 0]);
  t.mock.method(Math, "random", () => 0.3); // "Bidith ig..."
  const wrong = await talk(f, mad, ["Gor."]);
  assert.equal(wrong[0], "Mad skavid: Bidith ig...", wrong.join("\n"));
  assert.ok(wrong.includes("Mad skavid: ???"));
  assert.ok(messages(f).includes("The response was wrong."));
  assert.equal(stage(f), S.MAP);
  await talk(f, mad, ["Cur."]);
  assert.equal(stage(f), S.SKAVID);
  assert.equal(count(f, I.CRYSTAL_2), 1);
});

test("the Wiki's newer lines: a dark cave without a light or tinderbox asks first; the rock and robe before the shamans", async (t) => {
  const f = actor(t, { at: [2552, 3053, 0], stage: S.MAP, items: [[I.SKAVID_MAP]] });
  const said = await play(f, () => click(f, 2808, [2552, 3052]), ["I'm not scared of the dark!"]);
  assert.ok(messages(f).includes("The cave is very dark and you don't have a light source or a tinderbox. Are you sure you want to go down?")
    || said.some((line) => line.includes("The cave is very dark")), JSON.stringify({ said, m: messages(f) }));
  h.ticks(f, 2);
  assert.deepEqual(at(f), [2498, 9451, 0]);

  const g = actor(t, { at: [2589, 9448, 0], stage: S.MAGIC, items: [[I.SHAMAN_ROBE]] });
  const mine = await play(g, () => click(g, 2816, [2590, 9449], 2));
  assert.ok(mine.includes("PLAYER: I can't touch it... Perhaps it is linked with the shamans in some strange way?"), mine.join("\n"));
  const slot = g.player.getInventory().getItems().findIndex((item) => item?.getId() === I.SHAMAN_ROBE);
  await g.connection.dispatch([{ type: "inventory_action", slot, itemId: I.SHAMAN_ROBE, widgetId: 3214, option: "Search" }]);
  h.ticks(g, 3);
  assert.ok(messages(g).some((m) => m.includes("Maybe you need to defeat the shamans first.")), JSON.stringify(messages(g)));
});

test("the Wiki's newer lines: the battlement guards after the cake, Gorad after his tooth, a shaman's blast", async (t) => {
  const f = actor(t, { at: [2500, 3013, 0], stage: S.RIDDLE });
  setBit(f, 11);
  const guard = h.spawn(f, N.BATTLEMENT_GUARD, [2502, 3014, 0]);
  const said = await talk(f, guard);
  assert.ok(said.some((line) => line.endsWith("It's that creature again. This time we will let it go.")), said.join("\n"));

  const g = actor(t, { at: [2577, 3022, 0], stage: S.RELIC });
  const gorad = h.spawn(g, 4367, [2577, 3021, 0]);
  const hits = (p) => { const q = p.getCombat().getHitQueue(); const out = []; const add = q.addPendingDamage.bind(q);
    q.addPendingDamage = (list) => { out.push(...list.map((hit) => hit.getDamage?.() ?? hit.damage)); return add(list); }; return out; };
  const goradHits = hits(g.player);
  const answer = await talk(g, gorad, ["A big, ugly creature."]);
  assert.ok(answer.includes("Gorad: I hit you!"), answer.join("\n"));
  h.ticks(g, 2);
  assert.ok(messages(g).includes("You don't need to fight him now."));
  assert.ok(goradHits.includes(12), JSON.stringify(goradHits));

  const k = actor(t, { at: [2596, 9433, 0], stage: S.NIGHTSHADE });
  const shaman = h.spawn(k, 6208, [2597, 9433, 0]);
  const blast = hits(k.player);
  await talk(k, shaman);
  h.ticks(k, 2);
  assert.ok(messages(k).includes("A magic blast comes from the shaman. You are badly injured by the blast."), JSON.stringify(messages(k)));
  assert.ok(blast.includes(20), JSON.stringify(blast));
});

test("review round 8: trellis XP, swing-back XP, no crystals after the quest, Attack refusals through the attack option", async (t) => {
  const f = actor(t, { at: [2548, 3120, 0], stage: S.STARTED });
  const xp = () => f.player.getSkillManager().getExperience(Sk.AGILITY);
  const before = xp();
  await click(f, 20056, [2548, 3119]);
  for (let i = 0; i < 6 && at(f)[2] === 0; i++) h.tick(f);
  assert.equal(xp() - before, 31);

  const g = actor(t, { at: [2589, 9448, 0], stage: S.COMPLETE });
  const mined = await play(g, () => click(g, 2816, [2590, 9449], 2));
  assert.ok(mined.some((line) => line.includes("I already have this crystal")), mined.join("\n"));
  assert.equal(count(g, I.CRYSTAL_4), 0);
  await play(g, () => click(g, 2816, [2590, 9449], 1));
  h.ticks(g, 6);
  assert.ok(messages(g).includes("The rock has a gap in which a crystal used to sit."), JSON.stringify(messages(g)));

  const k = actor(t, { at: [2577, 3022, 0], stage: S.RELIC });
  const gorad = h.spawn(k, 4367, [2577, 3021, 0]);
  const event = { player: k.player, npc: gorad, npcId: 4367, clickType: 2, handled: false };
  assert.equal(h.PM.emitNpcAttackOption(event), true);
  h.ticks(k, 2);
  assert.ok(messages(k).includes("You don't need to fight him now."), JSON.stringify(messages(k)));
});

test("review round 9: the counter's cakes only from the quest's part on, empty for 12 ticks; the battlement after the quest; guam leaf into jangerberries explodes", async (t) => {
  const f = actor(t, { at: [2513, 3035, 0], stage: 0 });
  await click(f, 2793, [2513, 3036]);
  assert.equal(count(f, I.ROCK_CAKE), 0);

  const g = actor(t, { at: [2513, 3035, 0], stage: S.GUTANOTH });
  await click(g, 2793, [2513, 3036]);
  assert.equal(count(g, I.ROCK_CAKE), 1);
  h.ticks(g, 2);
  await click(g, 2793, [2513, 3036]);
  assert.equal(count(g, I.ROCK_CAKE), 1);
  assert.ok(messages(g).includes("Nothing interesting happens."));
  h.ticks(g, 12);
  await click(g, 2793, [2513, 3036]);
  assert.equal(count(g, I.ROCK_CAKE), 2);

  const k = actor(t, { at: [2505, 3011, 0], stage: S.COMPLETE });
  await click(k, 2832, [2507, 3011]);
  for (let i = 0; i < 8 && at(k)[0] < 2508; i++) h.tick(k);
  assert.equal(at(k)[0], 2508, JSON.stringify(at(k)));

  const m = actor(t, { at: [2548, 3116, 2], stage: S.RECIPE, items: [[I.VIAL_3], [I.GUAM_LEAF]] });
  await useItems(m, I.VIAL_3, I.GUAM_LEAF);
  h.tick(m);
  assert.equal(count(m, I.VIAL_3), 0);
  assert.equal(count(m, I.GUAM_LEAF), 0);
  assert.equal(count(m, I.VIAL_4), 0);
  assert.ok(messages(m).includes("You mixed the ingredients incorrectly and the mixture exploded."));
});

const { NpcAggression } = require("../dist/game/entity/impl/npc/NpcAggression");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const OGRE = 2095;
const CHIEFS_OGRE = 2096;
/** An ogre spawned beside the player, its aggression run as the player's tick does. */
function hunts(f, id, tile) {
  const ogre = h.spawn(f, id, tile);
  f.player.getLocalNpcs = () => [ogre];
  h.tick(f);
  NpcAggression.process(f.player);
  return ogre.getCombat().getTarget() === f.player;
}

test("#6536: the chiefs' ogres (2096) don't hunt at Og's, Grew's, Toban's or in Gu'Tanoth; the plain ogres (2095) do (t1053-1266, t2487)", async (t) => {
  // The monster dump's "aggressive" (both ids true, from the Wiki's shared infobox); the harness doesn't load it.
  new NpcDefinitionLoader().load();
  assert.equal(h.core.NpcDefinition.forId(CHIEFS_OGRE).isAggressive(), true);
  for (const [player, ogre] of [[[2506, 3112], [2505, 3111]], [[2512, 3085], [2513, 3087]], [[2573, 3029], [2572, 3031]], [[2525, 3041], [2526, 3039]],
    // Grew's ogres at the island's edge, in their wander range, with the player just past it.
    [[2512, 3073], [2512, 3076]], [[2503, 3087], [2505, 3087]]]) {
    const f = actor(t, { at: [...player, 0], stage: S.NAILS });
    assert.equal(hunts(f, CHIEFS_OGRE, [...ogre, 0]), false, `ogre2 at ${ogre}`);
    assert.equal(f.player.getArea()?.getName?.(), "Watchtower ogre camps", JSON.stringify(player));
  }
  for (const [player, ogre] of [[[2502, 3094], [2503, 3095]], [[2514, 3024], [2513, 3026]]]) {
    const f = actor(t, { at: [...player, 0], stage: S.NAILS });
    assert.equal(hunts(f, OGRE, [...ogre, 0]), true, `ogre at ${ogre}`);
  }
});

test("#6536: Og's \"Guards!\" still sends one of his ogres (t1053)", async (t) => {
  const f = actor(t, { at: [2506, 3113, 0], stage: S.NAILS });
  const og = h.spawn(f, N.OG, [2507, 3114, 0]);
  const ogre = h.spawn(f, CHIEFS_OGRE, [2504, 3114, 0]);
  const said = await talk(f, og, ["I have come to kill you."]);
  assert.ok(said.some((line) => line.endsWith("Guards!")), said.join("\n"));
  h.tick(f);
  assert.equal(ogre.getCombat().getTarget(), f.player);
});

const wall = { WALL: 40355, ROCKS: 40356, WEST: [2545, 3031, 0], EAST: [2549, 3031, 0] };
const REFUSAL = "You will need to complete the Watchtower quest before you can use this shortcut.";

test("#6536: before the quest the Gu'Tanoth shortcut's guard speaks first, the message on its continue (t2713-2718, t3280-3283)", async (t) => {
  for (const [from, id, tile, speaker, npc] of [[wall.WEST, wall.WALL, [2546, 3031], "City guard", N.CITY_GUARD], [wall.EAST, wall.ROCKS, [2548, 3031], "Ogre guard", N.EAST_GUARD]]) {
    const f = actor(t, { at: from, stage: S.MAP, levels: 75 });
    await h.clickObject(f, id, tile);
    const line = h.shown(f);
    assert.deepEqual([line?.who, line?.text, line?.npcId], [speaker, "Hey, you can't go climbing all over the city! Use the path!", npc]);
    const head = f.calls.find((c) => c.name === "sendNpcHeadOnInterface");
    assert.equal(head?.args[0], npc);
    assert.ok(!messages(f).includes(REFUSAL), "the message waits for the continue");
    await h.continueLine(f);
    assert.ok(messages(f).includes(REFUSAL), JSON.stringify(messages(f)));
    assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1, "the chat closes with the message");
    assert.deepEqual(at(f), from);
  }
});

test("#6536: after the quest the rocks: a climbing walk west with climbing_loop, then the crumbled wall's exact move (t6209-6217)", async (t) => {
  const f = actor(t, { at: wall.EAST, stage: S.COMPLETE, levels: 75 });
  await click(f, wall.ROCKS, [2548, 3031]);
  const path = [];
  for (let i = 0; i < 12; i++) { path.push(at(f)[0]); h.tick(f); }
  const sounds = f.calls.filter((c) => c.name === "sendSoundEffect").map((c) => [c.args[0], c.args[1], c.args[2]]);
  assert.deepEqual(sounds.filter(([id]) => id === 2454 || id === 2453), [[2454, 4, 0], [2453, 1, 40]]);
  assert.ok(f.animations.some((a) => a.id === 840), JSON.stringify(f.animations));
  assert.deepEqual(at(f), wall.WEST);
  assert.ok(path.includes(2548) && path.includes(2547) && path.includes(2546), JSON.stringify(path));
  assert.equal(f.player.getSkillAnimation(), -1, "the climbing render is restored");

  const g = actor(t, { at: wall.WEST, stage: S.COMPLETE, levels: 75 });
  await click(g, wall.WALL, [2546, 3031]);
  h.ticks(g, 12);
  assert.deepEqual(at(g), wall.EAST);
});

test("#6536: a logout mid-crossing saves the player on an end tile, not on the rocks, whatever cancels the crossing first", async (t) => {
  const f = actor(t, { at: wall.EAST, stage: S.COMPLETE, levels: 75 });
  await click(f, wall.ROCKS, [2548, 3031]);
  h.ticks(f, 4);
  assert.ok([2546, 2547, 2548].includes(at(f)[0]), `on the rocks before logout: ${at(f)}`);
  f.player.onLogout();
  assert.deepEqual(at(f), wall.WEST);
  assert.equal(f.player.getMovementQueue().isMovementBlocked?.() ?? false, false);
});
