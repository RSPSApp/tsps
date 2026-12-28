// From server/ after `yarn build`: node --test tests/sheep-herder-capture.test.cjs
// Sheep Herder against local rsprox recording 1003243 (revision 243; "t" is a tick of it) and the Wiki.
// Real plugins, cache and map; talks, prods, item uses and equips are packets (quest-capture-harness.cjs).
// Sheep are the production spawns, processed after the player each tick.
const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const h = require('./quest-capture-harness.cjs');

const DISPOSAL = 'quest.sheep_herder.disposal';
const [LOOSE, PENNED, DEAD, BURNT] = [0, 1, 2, 6];
// [loose NPC, penned NPC, varbit, pen tile, bones]
const COLOURS = [
  [6179, 3990, 2231, [2597, 3362], 280],
  [6180, 3991, 2232, [2598, 3361], 281],
  [6181, 3992, 2233, [2597, 3360], 282],
  [6182, 3993, 2234, [2596, 3359], 283],
];
const FEED = 279, PROD = 278, JACKET = 284, TROUSERS = 285, COINS = 995, POISON = 273;
/** The chathead animations of 1003243 t184-t201, t204-t206, t241-t247 and t1298-t1301, in order. */
const HEADS = {
  start: [588, 610, 554, 578, 578, 611, 577, 590, 590, 588, 570, 590, 554, 590, 591, 588, 612],
  again: [613, 610, 588],
  suit: [589, 590, 590, 588, 588],
  reward: [555, 588, 590, 590],
};
const OPEN_GRASS = [2590, 3369]; // open for 6 tiles each way
const HALGRIVE = 8765, ORBON = 3984, BRUMTY = 3985;
let core;

before(async () => {
  await h.setup([[2594, 3361], [2614, 3300], [2560, 3390], [2618, 3268]]);
  core = h.core;
  h.key = 'sheep_herder';
});
after(() => h.teardown());

const loc = (x, y) => new core.Location(x, y, 0);
const at = (mobile) => [mobile.getLocation().getX(), mobile.getLocation().getY()];
const inventory = (f) => f.player.getInventory();
const count = (f, id) => inventory(f).getAmount(id);
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const texts = (f) => f.messages.map((m) => String(m.text));
const disposal = (...values) => values.reduce((mask, value, i) => mask | (value << (i * 3)), 0);
const wear = (f, slot, id) => f.player.getEquipment().setItem(core.Equipment[slot], new core.Item(id, 1));

/** `sheep`: progress of red, green, blue and yellow. */
function actor(t, { stage = 2, sheep = [], suit = true, prod = true, items = [], spot = [2590, 3361], done = [] } = {}) {
  const f = h.actor(t, { stage, at: [...spot, 0], items, done });
  f.player.setAttribute(DISPOSAL, disposal(...sheep));
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  if (suit) { wear(f, 'BODY_SLOT', JACKET); wear(f, 'LEG_SLOT', TROUSERS); }
  if (prod) wear(f, 'WEAPON_SLOT', PROD);
  f.sheep = [];
  f.sounds = [];
  const sender = f.player.getPacketSender();
  const area = sender.sendAreaSound.bind(sender);
  sender.sendAreaSound = (...args) => { f.sounds.push(args.slice(0, 3)); return area(...args); };
  return f;
}

/** A loose or penned sheep on its own tile, forgetting its spawn's neighbours. */
function sheepAt(f, id, tile, home = tile) {
  const npc = h.spawn(f, id, [...home, 0]);
  npc.setLocation(loc(...tile));
  npc.said = [];
  npc.anims = [];
  const say = npc.forceChat.bind(npc);
  npc.forceChat = (text) => { npc.said.push([f.tick, text]); return say(text); };
  const animate = npc.performAnimation.bind(npc);
  npc.performAnimation = (animation) => { npc.anims.push([f.tick, animation.getId()]); return animate(animation); };
  f.sheep.push(npc);
  return npc;
}

function turn(f, cycles = 1) {
  for (let i = 0; i < cycles; i++) {
    h.tick(f);
    for (const npc of f.sheep) if (npc.isRegistered()) npc.process();
  }
}

const stand = (f, x, y) => { f.player.getMovementQueue().reset(); f.player.setLocation(loc(x, y)); f.player.needsPlacement = false; };

async function prod(f, npc) {
  const before = f.tick;
  await f.connection.dispatch([{ type: 'npc_option', index: npc.getIndex(), clickType: 1 }]);
  for (let i = 0; i < 4 && !npc.said.some(([tick]) => tick > before) && !h.shown(f); i++) turn(f);
}

async function useOnNpc(f, itemId, npc) {
  await f.connection.dispatch([{ type: 'item_on_npc', targetIndex: npc.getIndex(), itemId, slot: inventory(f).getSlotForItemId(itemId), widgetId: 149 << 16 }]);
  for (let i = 0; i < 4 && !h.shown(f); i++) turn(f);
}

async function burn(f, itemId) {
  await f.connection.dispatch([{ type: 'item_on_object', itemId, slot: inventory(f).getSlotForItemId(itemId), widgetId: 149 << 16, objectId: 165, x: 2606, y: 3360 }]);
  const before = count(f, itemId);
  for (let i = 0; i < 6 && count(f, itemId) === before && !h.shown(f); i++) turn(f);
}

/** Continues whatever chat is open to its end; the lines it showed. */
async function readChat(f) {
  const lines = [];
  for (let i = 0; i < 12 && h.shown(f); i++) {
    lines.push(h.shown(f).text);
    await h.continueLine(f);
    for (const npc of f.sheep) npc.process();
  }
  return lines;
}
const journal = (f) => h.quest().buildJournal(f.player);
const ground = (f, id) => core.World.getItems().filter((item) => item.getItem().getId() === id
  && item.getOwner?.() === f.player.getUsername() && !item.isPendingRemoval?.());
function sweepGround(t, f) {
  t.after(() => { for (const [, , , , id] of COLOURS) for (const item of ground(f, id)) core.ItemOnGroundManager.deregister(item); });
}

// ---------------------------------------------------------------- Conversations

const talkTo = (f, id, picks) => {
  const npc = h.spawn(f, id, [2616, 3297, 0]);
  stand(f, 2615, 3297);
  return h.converse(f, () => h.talk(f, npc), picks);
};
const bare = { stage: 0, suit: false, prod: false, spot: [2615, 3297] };

test('Halgrive: declining either way leaves the quest unstarted', async (t) => {
  const f = actor(t, bare);
  assert.ok((await talkTo(f, HALGRIVE, ["That's life for you."])).at(-1).includes('might not be much life around here soon'));
  const said = await talkTo(f, HALGRIVE, ["What's wrong?", 'No.']);
  assert.ok(said.includes("PLAYER: That's not a job for me."));
  assert.equal(h.stage(f), 0);
  assert.equal(count(f, FEED), 0);
});

test('Halgrive: the quest starts with the feed, on the continue of the line that offers it', async (t) => {
  const f = actor(t, bare);
  let startedOn = null;
  const set = h.quest().setStage;
  t.mock.method(h.quest(), 'setStage', (player, value) => { startedOn ??= f.said.at(-1)?.text; return set(player, value); });
  const said = await talkTo(f, HALGRIVE, ["What's wrong?", 'Yes.']);
  assert.equal(startedOn, 'Please also take this poisoned sheep feed; we believe poisoning the sheep will minimise the risk of airborne contamination, and is of course also more humane to the sheep.');
  assert.equal(h.stage(f), 1);
  assert.equal(count(f, FEED), 1);
  assert.ok(texts(f).some((m) => /^You've started a new quest: .*Sheep Herder/.test(m)));
  assert.ok(said.some((s) => s === 'ItemStatementDialogue: The councillor gives you some poisoned sheep feed.'), said.join('\n'));
  assert.ok(said.at(-1).includes('There should be four in total.'));
  assert.ok(!said.some((s) => s.includes("Are you sure it's the plague?")), 'not asked before Biohazard (1003243, 1001677)');
});

/** Halgrive's start up to the line that offers the feed. */
async function talkToFeedLine(f) {
  const halgrive = h.spawn(f, HALGRIVE, [2616, 3297, 0]);
  stand(f, 2615, 3297);
  await h.talk(f, halgrive);
  const picks = ["What's wrong?", 'Yes.'];
  for (let i = 0; i < 40 && !h.shown(f)?.text.startsWith('Please also take this'); i++) {
    if (h.shown(f)?.who === 'menu') await h.choose(f, picks.shift());
    else await h.continueLine(f);
  }
  assert.ok(h.shown(f).text.startsWith('Please also take this'));
}

test('Halgrive: leaving at the feed line starts nothing, and the start can be taken again', async (t) => {
  const f = actor(t, bare);
  await talkToFeedLine(f);
  turn(f, 5);
  assert.deepEqual([h.stage(f), count(f, FEED)], [0, 0], 'the line is still open');
  await f.connection.dispatch([{ type: 'move', worldX: 2613, worldY: 3297, modifierFlags: 0, run: false }]);
  turn(f, 6);
  assert.deepEqual([h.shown(f), h.stage(f), count(f, FEED)], [null, 0, 0]);
  await talkToFeedLine(f);
  await h.continueLine(f);
  assert.deepEqual([h.stage(f), count(f, FEED), h.shown(f).text], [1, 1, 'The councillor gives you some poisoned sheep feed.']);
  assert.deepEqual(f.messages.filter((m) => /started a new quest|gives you some poisoned/.test(m.text)).map((m) => m.tick), [f.tick, f.tick]);
});

test('Halgrive: starting with a full pack leaves one feed on the floor', async (t) => {
  const f = actor(t, bare);
  inventory(f).adds(1925, 28);
  await talkToFeedLine(f);
  await h.continueLine(f);
  const floor = ground(f, FEED);
  t.after(() => floor.forEach((item) => core.ItemOnGroundManager.deregister(item)));
  assert.deepEqual([h.stage(f), floor.length, count(f, FEED)], [1, 1, 0]);
});

test('Halgrive: only a player who has finished Biohazard doubts the plague (1002073, 1003173)', async (t) => {
  const f = actor(t, { ...bare, done: ['plague_city', 'biohazard'] });
  const said = await talkTo(f, HALGRIVE, ["What's wrong?", 'No.']);
  const doubt = said.indexOf("PLAYER: Are you sure it's the plague?");
  assert.ok(doubt > 0);
  assert.ok(said[doubt + 1].includes("Well the mourners seemed convinced and they're the experts."));
});

test('Every head in the start, suit and reward conversations plays its recorded animation', async (t) => {
  const f = actor(t, { ...bare, items: [], suit: false });
  const heads = [];
  const sender = f.player.getPacketSender();
  const animate = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (component, animation, ...rest) => {
    heads.push(animation?.getId?.() ?? animation);
    return animate(component, animation, ...rest);
  };
  const talk = async (npcId, picks) => { heads.length = 0; await talkTo(f, npcId, picks); return [...heads]; };
  assert.deepEqual(await talk(HALGRIVE, ["What's wrong?", 'Yes.']), HEADS.start);
  assert.deepEqual(await talk(HALGRIVE), HEADS.again);
  inventory(f).adds(COINS, 100);
  assert.deepEqual(await talk(ORBON, ["Okay, I'll take it."]), HEADS.suit);
  f.player.setAttribute(DISPOSAL, disposal(BURNT, BURNT, BURNT, BURNT));
  assert.deepEqual(await talk(HALGRIVE), HEADS.reward);
});

test('Halgrive: lost feed is replaced, held feed is not', async (t) => {
  const f = actor(t, { ...bare, stage: 1 });
  assert.ok((await talkTo(f, HALGRIVE)).some((s) => s === 'PLAYER: Some more sheep poison would be appreciated...'));
  assert.equal(count(f, FEED), 1);
  assert.ok((await talkTo(f, HALGRIVE)).at(-1).includes("I'll do my best sir."));
  assert.equal(count(f, FEED), 1);
});

test('Halgrive: with a full pack the replacement feed lands on the floor', async (t) => {
  const f = actor(t, { ...bare, stage: 2 });
  inventory(f).adds(1925, 28);
  await talkTo(f, HALGRIVE);
  const floor = ground(f, FEED);
  t.after(() => floor.forEach((item) => core.ItemOnGroundManager.deregister(item)));
  assert.deepEqual([floor.length, count(f, FEED)], [1, 0]);
});

test('Orbon: 100 coins and two free slots buy the suit, and the disposal stage with it (t246)', async (t) => {
  const f = actor(t, { ...bare, stage: 1 });
  assert.ok((await talkTo(f, ORBON, ["Sorry doc, that's too much."])).at(-1).includes('I cannot possibly sell it for less.'));
  assert.ok((await talkTo(f, ORBON, ["Okay, I'll take it."])).some((s) => s.includes("I don't have enough money")));
  assert.equal(h.stage(f), 1);
  inventory(f).adds(COINS, 150);
  for (let i = 0; i < 26; i++) inventory(f).adds(1925, 1);
  assert.ok((await talkTo(f, ORBON, ["Okay, I'll take it."])).at(-1).includes("You don't seem to have enough room"));
  assert.equal(count(f, COINS), 150);
  inventory(f).deleteNumber(1925, 26);
  const said = await talkTo(f, ORBON, ["Okay, I'll take it."]);
  assert.ok(said.some((s) => s === 'DoubleItemStatementDialogue: You give Doctor Orbon 100 coins. He hands over a protective suit.'), said.join('\n'));
  assert.ok(said.at(-1).includes('These should protect you from infection.'));
  assert.deepEqual([h.stage(f), count(f, COINS), count(f, JACKET), count(f, TROUSERS)], [2, 50, 1, 1]);
});

test('Orbon: offers another suit only to a player without theirs, worn or carried (t275, t1289)', async (t) => {
  const f = actor(t, { ...bare, stage: 2, suit: true });
  assert.ok((await talkTo(f, ORBON)).at(-1).includes('You should hurry'), 'worn');
  f.player.getEquipment().setItem(core.Equipment.BODY_SLOT, new core.Item(-1, 0));
  assert.ok((await talkTo(f, ORBON, ["No, I don't need any more."])).at(-1).includes('go and retrieve your protective suit'));
  inventory(f).adds(COINS, 100);
  f.messages.length = 0;
  await talkTo(f, ORBON, ["Okay, I'll take it."]);
  // The chat history, since h.converse merges a line said twice in a row.
  assert.equal(texts(f).filter((m) => m.endsWith("|Okay, I'll take it.")).length, 1, 't289');
  assert.deepEqual([count(f, COINS), count(f, JACKET), count(f, TROUSERS), h.stage(f)], [0, 1, 1, 2]);
});

test('After the quest, and in a mourner outfit, Halgrive, Orbon and Brumty have their own words', async (t) => {
  const f = actor(t, { ...bare, stage: 3 });
  assert.deepEqual(await talkTo(f, ORBON), ['Doctor Orbon: Well hello again. I hear you managed to dispose of those sheep. Good work.'], 't1318');
  assert.equal((await talkTo(f, HALGRIVE))[0], 'PLAYER: Hello again sir.');
  assert.ok((await talkTo(f, BRUMTY)).at(-1).includes("That's okay, it had to be done"));
  const I = core.ItemIdentifiers;
  for (const [slot, id] of [['HEAD_SLOT', I.GAS_MASK], ['BODY_SLOT', I.MOURNER_TOP], ['LEG_SLOT', I.MOURNER_TROUSERS],
    ['HANDS_SLOT', I.MOURNER_GLOVES], ['FEET_SLOT', I.MOURNER_BOOTS], ['CAPE_SLOT', I.MOURNER_CLOAK]]) wear(f, slot, id);
  assert.ok((await talkTo(f, HALGRIVE))[1].includes('any news about how our sheep keep getting infected'));
  assert.ok((await talkTo(f, ORBON))[1].includes('you have my next payment?'));
});

test('Brumty: his words follow the stage', async (t) => {
  for (const [stage, words] of [[0, 'I have all the bad luck'], [1, 'I always knew someone would have to'], [2, 'I suggest you use the cattleprod']]) {
    const f = actor(t, { ...bare, stage });
    assert.ok((await talkTo(f, BRUMTY)).some((s) => s.includes(words)), `stage ${stage}`);
  }
});

// ---------------------------------------------------------------- Herding

test('A prod: the gesture, sound and cry, then four tiles straight away, one a tick from the next', async (t) => {
  const f = actor(t);
  t.mock.method(Math, 'random', () => 0.99);
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const npc = sheepAt(f, 6179, OPEN_GRASS);
    stand(f, OPEN_GRASS[0] - dx, OPEN_GRASS[1] - dy);
    f.animations.length = f.sounds.length = 0;
    await prod(f, npc);
    assert.deepEqual(npc.said, [[f.tick, 'BAAAAA!']]);
    assert.deepEqual(f.animations.map((a) => a.id), [799]);
    assert.ok(f.sounds.some((s) => s.join() === [756, ...OPEN_GRASS].join()), JSON.stringify(f.sounds));
    assert.deepEqual(at(npc), OPEN_GRASS, 'not yet on the tick of the prod');
    const path = [];
    for (let i = 0; i < 6; i++) { turn(f); path.push(at(npc)); }
    assert.deepEqual(path, [1, 2, 3, 4, 4, 4].map((n) => [OPEN_GRASS[0] + n * dx, OPEN_GRASS[1] + n * dy]), `${dx},${dy}`);
    npc.setVisible(false);
    core.World.getNpcs().remove(npc);
    f.sheep.length = 0;
  }
});

test('A second prod turns the sheep at once, whoever makes it', async (t) => {
  const f = actor(t), other = actor(t);
  t.mock.method(Math, 'random', () => 0.99);
  const npc = sheepAt(f, 6179, OPEN_GRASS);
  other.sheep.push(npc);
  stand(f, OPEN_GRASS[0] - 1, OPEN_GRASS[1]);
  await prod(f, npc);
  turn(f, 2);
  const [x, y] = at(npc);
  stand(other, x, y - 1);
  await other.connection.dispatch([{ type: 'npc_option', index: npc.getIndex(), clickType: 1 }]);
  turn(other, 6);
  assert.deepEqual(at(npc), [x + 1, y + 4], 'the step it was taking, then four tiles north');
});

test('Prodding on every tick keeps the sheep walking a tile a tick (1001597 t1166 to t1170)', async (t) => {
  const f = actor(t);
  t.mock.method(Math, 'random', () => 0.99);
  const npc = sheepAt(f, 6179, OPEN_GRASS);
  const path = [];
  for (let i = 0; i < 6; i++) {
    stand(f, at(npc)[0], at(npc)[1] - 1);
    await f.connection.dispatch([{ type: 'npc_option', index: npc.getIndex(), clickType: 1 }]);
    turn(f);
    path.push(at(npc)[1] - OPEN_GRASS[1]);
  }
  assert.ok(npc.said.length >= 5, `control: ${npc.said.length} prods landed`);
  const start = path.lastIndexOf(0);
  assert.ok(start <= 1, `${path}`);
  assert.deepEqual(path.slice(start), path.slice(start).map((_, i) => i), 'no tick lost to a prod');
});

test('A prod counts from the tile the sheep is stepping onto: running in from 3 tiles, it jumps', async (t) => {
  const f = actor(t);
  t.mock.method(Math, 'random', () => 0.99);
  const npc = sheepAt(f, 6179, [2590, 3362], OPEN_GRASS);
  stand(f, 2589, 3362);
  await prod(f, npc);
  turn(f, 1);
  assert.deepEqual(at(npc), [2591, 3362], 'control: 3 tiles from the gate, and walking');
  stand(f, 2590, 3362);
  await prod(f, npc);
  assert.equal(at(npc)[0], 2595, `jumped, at ${at(npc)}`);
  turn(f, 4);
  assert.equal(varbit(f, 2231), PENNED);
});

test('A sheep that cannot go on is nudged one tile, east before south (all 35 recorded cases)', async (t) => {
  const f = actor(t);
  t.mock.method(Math, 'random', () => 0.99);
  const blocked = (tile, step) => !core.RegionManager.canMovestart(loc(...tile), loc(tile[0] + step[0], tile[1] + step[1]), 1, 1, null);
  // West of the enclosure's fence, pushed east into it: x 2594, y 3357-3359 (3360 is by the gate).
  const tile = [2594, 3358];
  assert.ok(blocked(tile, [1, 0]) && !blocked(tile, [0, -1]) && !blocked(tile, [0, 1]), 'control: a fence to the east, open north and south');
  const npc = sheepAt(f, 6179, tile);
  stand(f, 2593, 3358);
  await prod(f, npc);
  turn(f, 5);
  assert.deepEqual(at(npc), [2594, 3357], 'south, one tile');
});

test('Left alone the sheep stands until its "Baa", then walks home by itself (Wiki)', async (t) => {
  const f = actor(t);
  t.mock.method(Math, 'random', () => 0.99);
  const npc = sheepAt(f, 6179, OPEN_GRASS);
  npc.getMovementCoordinator().setRadius(3);
  stand(f, OPEN_GRASS[0] - 1, OPEN_GRASS[1]);
  await prod(f, npc);
  turn(f, 5);
  stand(f, OPEN_GRASS[0] - 5, OPEN_GRASS[1] - 5);
  turn(f, 30);
  assert.deepEqual(at(npc), [OPEN_GRASS[0] + 4, OPEN_GRASS[1]], 'no walk home before it');
  baa(npc, 'BAAAAA!');
  turn(f, 2);
  assert.deepEqual(at(npc), [OPEN_GRASS[0] + 4, OPEN_GRASS[1]], 'nor on another cry');
  baa(npc);
  turn(f);
  assert.deepEqual(at(npc), [OPEN_GRASS[0] + 3, OPEN_GRASS[1]], 'it sets off at once');
  turn(f, 8);
  assert.equal(npc.isScriptedMovement(), false);
  assert.deepEqual(at(npc), OPEN_GRASS);
});

test('A "Baa" on the run turns the sheep after its step; a new prod still wins (7cbe4841879e43c6845039d3b05af119 t57, t58)', async (t) => {
  const f = actor(t);
  t.mock.method(Math, 'random', () => 0.99);
  const [x, y] = OPEN_GRASS;
  const npc = sheepAt(f, 6179, OPEN_GRASS, [x - 6, y]);
  npc.getMovementCoordinator().setRadius(3);
  const walk = (ticks) => Array.from({ length: ticks }, () => { turn(f); return at(npc)[0] - x; });
  stand(f, x - 1, y);
  await prod(f, npc);
  assert.deepEqual(walk(1), [1]);
  baa(npc);
  stand(f, x, y);
  await prod(f, npc);
  assert.deepEqual(walk(6), [2, 3, 4, 5, 5, 5], 'the prod after it holds: four tiles from it');

  stand(f, x + 4, y);
  await prod(f, npc);
  const from = at(npc)[0] - x;
  assert.deepEqual(walk(1), [from + 1]);
  stand(f, x, y - 5);
  baa(npc);
  assert.deepEqual(walk(3), [from, from - 1, from - 2]);
});

test('The ambient chatter itself says the "Baa" that turns a herded sheep', async (t) => {
  const { _test: chatter } = require('../plugins/npcs/NpcChatter.plugin');
  t.mock.method(Math, 'random', () => 0.99);
  const [x, y] = OPEN_GRASS;
  const f = actor(t);
  const npc = sheepAt(f, 6179, OPEN_GRASS, [x - 6, y]);
  npc.getMovementCoordinator().setRadius(3);
  stand(f, x - 1, y);
  await prod(f, npc);
  stand(f, x, y - 5); // out of its way home
  chatter.live.add(npc); // its task has run since the server started
  chatter.schedule.set(npc, { next: core.World.getProcessCycle() + 2, index: 0 });
  const path = [];
  for (let i = 0; i < 5; i++) { turn(f); path.push(at(npc)[0] - x); }
  assert.deepEqual(npc.said.map(([, text]) => text), ['BAAAAA!', 'Baa']);
  assert.deepEqual(path, [1, 2, 1, 0, -1], 'the step of its "Baa", then home');
});

test('A nudged sheep waits for the first open side, though another is free (2ffabf3c62dd482587cd002761c781e9 t28652 to t28655)', async (t) => {
  t.mock.method(Math, 'random', () => 0.99);
  const open = (tile, step) => core.RegionManager.canMovestart(loc(...tile), loc(tile[0] + step[0], tile[1] + step[1]), 1, 1, null);
  const tile = [2609, 3342];
  assert.deepEqual([[0, -1], [1, 0], [-1, 0]].map((step) => open(tile, step)), [false, true, true], 'control: blocked south, open east and west');
  const f = actor(t);
  const npc = sheepAt(f, 6179, tile), other = sheepAt(f, 6179, [2610, 3342]);
  stand(f, 2609, 3343);
  await prod(f, npc);
  turn(f, 4);
  assert.deepEqual(at(npc), tile, 'it waits for the sheep to its east');
  other.setLocation(loc(2611, 3343));
  turn(f);
  assert.deepEqual(at(npc), [2610, 3342], 'and steps there once that one has left');
  turn(f, 4);
  assert.deepEqual(at(npc), [2610, 3342], 'one tile');
});

test('A sheep waits for whoever stands in its way, and finishes its four tiles once they have left (93ca230a5cb74b7a9a70a1184af3e23b t455 to t461)', async (t) => {
  t.mock.method(Math, 'random', () => 0.99);
  const [x, y] = OPEN_GRASS;
  for (const tile of [1, 2, 4]) {
    const f = actor(t), other = actor(t, { spot: [x + tile, y] });
    const npc = sheepAt(f, 6179, OPEN_GRASS);
    stand(f, x - 1, y);
    await prod(f, npc);
    const path = [];
    for (let i = 0; i < 8; i++) {
      turn(f);
      path.push(at(npc)[0] - x);
    }
    assert.deepEqual([...new Set(path)].at(-1), tile - 1, `stops before the player: ${path}`);
    assert.equal(at(npc)[1], y, 'and is not nudged aside');
    stand(other, x, y - 4);
    for (let i = tile; i <= 4; i++) { turn(f); assert.deepEqual(at(npc), [x + i, y]); }
    turn(f, 3);
    assert.deepEqual(at(npc), [x + 4, y], 'four tiles in all');
    for (const sheep of f.sheep) core.World.getNpcs().remove(sheep);
  }
});

test('A sheep held up by another player can be prodded another way, and still turns for home', async (t) => {
  t.mock.method(Math, 'random', () => 0.99);
  const [x, y] = OPEN_GRASS;
  const f = actor(t);
  actor(t, { spot: [x + 2, y] });
  const npc = sheepAt(f, 6179, OPEN_GRASS, [x - 6, y]);
  npc.getMovementCoordinator().setRadius(3);
  stand(f, x - 1, y);
  await prod(f, npc);
  turn(f, 4);
  assert.deepEqual(at(npc), [x + 1, y]);
  stand(f, x + 1, y - 1);
  await prod(f, npc);
  turn(f, 6);
  assert.deepEqual(at(npc), [x + 1, y + 4]);
  stand(f, x, y + 4);
  actor(t, { spot: [x + 2, y + 4] });
  await prod(f, npc);
  turn(f, 3);
  assert.deepEqual(at(npc), [x + 1, y + 4]);
  stand(f, x - 4, y - 4);
  baa(npc);
  turn(f, 3);
  assert.ok(at(npc)[0] < x + 1, `on its way home, at ${at(npc)}`);
});

/** The sheep's ambient line, as NpcChatter announces it. */
const baa = (npc, text = 'Baa') => h.PM.emitCustomEvent('npc:chatter', { npc, text });

/** A loose sheep prodded once where it stands, then let go: `ticks` of its own walk. */
async function letGo(t, f, npc) {
  t.mock.method(Math, 'random', () => 0.99);
  const [x, y] = at(npc);
  const side = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([dx, dy]) => core.RegionManager.canMovestart(loc(x + dx, y + dy), loc(x, y), 1, 1, null));
  stand(f, x + side[0], y + side[1]);
  await prod(f, npc);
  turn(f, 5);
  assert.equal(npc.isScriptedMovement(), true);
  baa(npc);
  turn(f);
  assert.equal(npc.isScriptedMovement(), false);
}

test('A sheep herded 76 tiles off still finds its way home (#6377)', async (t) => {
  const f = actor(t);
  const npc = sheepAt(f, 6179, [2618, 3268], [2609, 3344]);
  npc.getMovementCoordinator().setRadius(3);
  await letGo(t, f, npc);
  stand(f, 2604, 3266);
  turn(f, 240);
  assert.ok(npc.getLocation().getDistance(loc(2609, 3344)) <= 3, `stopped at ${at(npc)}`);
});

test('A closed door keeps the sheep in; once open it goes home, and a prod on the way turns it (#6377)', async (t) => {
  const f = actor(t);
  const npc = sheepAt(f, 6179, [2618, 3345], [2609, 3344]);
  npc.getMovementCoordinator().setRadius(3);
  await letGo(t, f, npc);
  stand(f, 2612, 3342);
  turn(f, 50);
  assert.ok(at(npc)[0] >= 2617, `inside still, at ${at(npc)}`);
  stand(f, 2615, 3345);
  await h.dispatch(f, { type: 'object_option', id: 1535, x: 2616, y: 3345, clickType: 1 });
  turn(f, 3);
  stand(f, 2612, 3342);
  for (let i = 0; i < 80 && at(npc)[0] > 2614; i++) turn(f);
  const [x, y] = at(npc);
  assert.ok(x <= 2614, `through the doorway, at ${x},${y}`);
  stand(f, x, y - 1);
  await prod(f, npc);
  turn(f, 1);
  assert.deepEqual([at(npc)[1], npc.isScriptedMovement()], [y + 1, true], 'the prod wins over the walk home');
});

test('Cancelling a prodded sheep\'s task, or removing the sheep, gives its movement back', async (t) => {
  const f = actor(t);
  const npc = sheepAt(f, 6179, OPEN_GRASS);
  stand(f, OPEN_GRASS[0] - 1, OPEN_GRASS[1]);
  for (const owned of [true, false]) {
    npc.setScriptedMovement(owned);
    await prod(f, npc);
    assert.equal(npc.isScriptedMovement(), true);
    core.TaskManager.cancelTasks(npc);
    assert.equal(npc.isScriptedMovement(), owned, 'as it was before the prod');
    npc.setLocation(loc(...OPEN_GRASS));
  }
});

test('What stops a prod: no suit, no cattleprod, the same colour penned or its bones carried', async (t) => {
  const cases = [
    [{ suit: false }, ["The sheep looks extremely unwell. I don't want to touch it without a full protective suit."]],
    [{ prod: false }, ["I'm not prodding a sickly-looking sheep with my hands!", "I'll need to wield an appropriate tool."]],
    [{ sheep: [PENNED] }, ["There's already a sheep like this in the pen. You don't need to fetch another one now."]],
    [{ sheep: [DEAD], items: [280] }, ["You've already got bones from a sheep like this. You don't need to fetch another one now."]],
  ];
  for (const [options, lines] of cases) {
    const f = actor(t, options);
    const npc = sheepAt(f, 6179, OPEN_GRASS);
    stand(f, OPEN_GRASS[0] - 1, OPEN_GRASS[1]);
    await prod(f, npc);
    assert.deepEqual(await readChat(f), lines);
    assert.deepEqual([at(npc), npc.said, f.animations], [OPEN_GRASS, [], []], 'the sheep is left alone');
    core.World.getNpcs().remove(npc);
  }
});

test('Beside the gate a prod makes the sheep jump in, whatever the direction (t768 to t772)', async (t) => {
  for (const [index, tile, player] of [[0, [2592, 3362], [2591, 3362]], [1, [2593, 3360], [2593, 3361]], [2, [2592, 3364], [2592, 3365]], [3, [2594, 3362], [2593, 3362]]]) {
    const [id, pennedId, bit, pen] = COLOURS[index];
    const f = actor(t), other = actor(t);
    const npc = sheepAt(f, id, tile, OPEN_GRASS);
    const penned = sheepAt(f, pennedId, pen);
    assert.equal(penned.getContentId(f.player), pennedId, 'control: the penned sheep shows as nothing yet');
    stand(f, ...player);
    await prod(f, npc);
    const start = f.tick;
    assert.ok(at(npc)[0] === 2595 && [3361, 3362].includes(at(npc)[1]), `lands inside the gate, at ${at(npc)}`);
    assert.ok(npc.isTeleportingWithoutJump(), 'in view, so clients get the cry with the teleport');
    assert.equal(npc.said.length, 1);
    npc.resetUpdating();
    assert.ok(f.player.getMovementQueue().isMovementBlocked());
    turn(f, 2);
    assert.deepEqual(at(npc), pen);
    assert.ok(npc.isTeleportingWithoutJump());
    turn(f, 1);
    assert.equal(varbit(f, bit), LOOSE);
    turn(f, 1);
    assert.equal(f.tick - start, 4);
    assert.equal(varbit(f, bit), PENNED);
    assert.equal(h.shown(f).text, 'The sheep obligingly jumps over the gate and into the enclosure!');
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    assert.equal(penned.getContentId(f.player), 3986 + index);
    assert.equal(penned.getContentId(other.player), pennedId, 'another player sees no penned sheep');
    assert.equal(npc.isVisible(), false, 'the loose one is away');
    await readChat(f);
    turn(f, 60);
    assert.equal(npc.isVisible(), true, 'and back at its start for the next player');
    assert.ok(Math.max(Math.abs(at(npc)[0] - OPEN_GRASS[0]), Math.abs(at(npc)[1] - OPEN_GRASS[1])) <= 1);
    assert.equal(npc.isScriptedMovement(), false);
    for (const sheep of f.sheep) core.World.getNpcs().remove(sheep);
  }
});

test('Three tiles from the gate is an ordinary prod', async (t) => {
  const f = actor(t);
  t.mock.method(Math, 'random', () => 0.99);
  const npc = sheepAt(f, 6179, [2591, 3362]);
  stand(f, 2590, 3362);
  await prod(f, npc);
  turn(f, 1);
  assert.deepEqual(at(npc), [2592, 3362]);
  assert.equal(varbit(f, 2231), LOOSE);
});

test('Outside the quest, or with that sheep incinerated, a prod never pens it', async (t) => {
  for (const options of [{ stage: 3 }, { sheep: [BURNT] }]) {
    const f = actor(t, options);
    t.mock.method(Math, 'random', () => 0.99);
    const npc = sheepAt(f, 6179, [2592, 3362]);
    stand(f, 2591, 3362);
    await prod(f, npc);
    turn(f, 6);
    assert.equal(varbit(f, 2231), options.stage === 3 ? LOOSE : BURNT);
    assert.equal(npc.isVisible(), true);
    core.World.getNpcs().remove(npc);
  }
});

test('Logging out during the jump keeps the sheep penned, and the loose one still comes back', async (t) => {
  const f = actor(t);
  const npc = sheepAt(f, 6179, [2592, 3362], OPEN_GRASS);
  stand(f, 2591, 3362);
  await prod(f, npc);
  turn(f, 1);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.equal(f.player.getAttribute(DISPOSAL), PENNED);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  turn(f, 60);
  assert.equal(h.shown(f), null, 'no box for a player who has gone');
  assert.equal(npc.isVisible(), true);
});

// ---------------------------------------------------------------- Killing and incinerating

test('Feeding: a box, the collapse on its continue, the bones on the floor 3 ticks on (t1128 to t1134)', async (t) => {
  for (const [index, [, pennedId, bit, pen, bones]] of COLOURS.entries()) {
    const f = actor(t, { sheep: COLOURS.map((_, i) => (i === index ? PENNED : LOOSE)), items: [FEED] });
    sweepGround(t, f);
    f.player.getPacketSender().sendVarbit(5399, 1).sendVarbit(5402, 1);
    const npc = sheepAt(f, pennedId, pen);
    stand(f, pen[0] + 1, pen[1]);
    await useOnNpc(f, FEED, npc);
    assert.equal(h.shown(f).text, 'You feed some poisoned sheep-food to the sheep. It happily eats it.');
    turn(f, 5);
    assert.deepEqual([npc.anims, varbit(f, bit)], [[], PENNED], 'nothing until it is continued');
    await h.continueLine(f);
    assert.deepEqual(npc.anims.map(([, id]) => id), [5336]);
    turn(f, 2);
    assert.equal(ground(f, bones).length, 0);
    turn(f, 1);
    assert.equal(ground(f, bones).length, 1);
    assert.deepEqual(at({ getLocation: () => ground(f, bones)[0].getPosition() }), pen);
    assert.equal(varbit(f, bit), DEAD);
    assert.equal(npc.getContentId(f.player), pennedId, 'the dead sheep is gone for its player');
    assert.equal(h.shown(f).text, 'You watch as the sheep collapses dead onto the floor.');
    assert.equal(count(f, FEED), 1, 'one feed does for all four');
    core.World.getNpcs().remove(npc);
  }
});

test('Feeding: walking out of the box, no suit, poison and a loose sheep all leave the sheep alive', async (t) => {
  const f = actor(t, { sheep: [PENNED], items: [FEED, POISON] });
  const npc = sheepAt(f, 3990, [2597, 3362]);
  stand(f, 2598, 3362);
  await useOnNpc(f, FEED, npc);
  f.player.getPacketSender().sendInterfaceRemoval();
  turn(f, 6);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, 'free again');
  assert.equal(varbit(f, 2231), PENNED);
  await useOnNpc(f, POISON, npc);
  assert.deepEqual(await readChat(f), ["The sheep isn't going to drink the poison from the bottle. Perhaps you should try feeding it something else more appropriate."]);
  await prod(f, npc);
  assert.deepEqual(await readChat(f), ["The sheep is already in the enclosure. You don't need to prod it."]);
  f.player.getEquipment().setItem(core.Equipment.LEG_SLOT, new core.Item(-1, 0));
  await useOnNpc(f, FEED, npc);
  assert.deepEqual(await readChat(f), ["The sheep looks extremely unwell. I don't want to touch it without a full protective suit."]);
  const loose = sheepAt(f, 6180, OPEN_GRASS);
  stand(f, OPEN_GRASS[0] - 1, OPEN_GRASS[1]);
  await useOnNpc(f, FEED, loose);
  assert.deepEqual(await readChat(f), ["I don't think I should kill the sheep outside the enclosure. The councillor was worried that it might spread the disease."]);
  assert.equal(varbit(f, 2231), PENNED);
});

test('Lost bones: the journal asks for the sheep again (t1158), and another can be penned', async (t) => {
  const f = actor(t, { sheep: [DEAD], items: [280] });
  assert.ok(journal(f).includes('@qj_normal@I have killed the first sheep. Now I must incinerate its bones.'));
  inventory(f).deleteNumber(280, 1);
  assert.ok(journal(f).includes('@qj_normal@I must find the first sheep and herd it into the pen.'));
  const npc = sheepAt(f, 6179, [2592, 3362], OPEN_GRASS);
  stand(f, 2591, 3362);
  await prod(f, npc);
  turn(f, 4);
  assert.equal(varbit(f, 2231), PENNED);
});

test('The incinerator: gesture and sound at once, dust and progress 3 ticks on, banked bones gone too (t1203)', async (t) => {
  const f = actor(t, { sheep: [DEAD, PENNED], items: [280, 281], spot: [2606, 3359] });
  f.player.getBank(0).adds(280, 2);
  stand(f, 2606, 3359);
  await burn(f, 281);
  assert.deepEqual(await readChat(f), ['You need to kill this sheep yourself.']);
  assert.equal(count(f, 281), 1);
  await burn(f, 280);
  assert.equal(count(f, 280), 0);
  assert.equal(f.player.getBank(0).getAmount(280), 0);
  assert.equal(f.animations.at(-1).id, 3243);
  assert.ok(f.calls.some((c) => c.name === 'sendSoundEffect' && c.args[0] === 2725));
  assert.ok(texts(f).includes('You put the remains into the furnace.'));
  assert.equal(varbit(f, 2231), DEAD);
  turn(f, 2);
  assert.ok(!texts(f).includes('The remains burn to dust.'));
  turn(f, 1);
  assert.ok(texts(f).includes('The remains burn to dust.'));
  assert.equal(varbit(f, 2231), BURNT);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

test('Logging out at the incinerator still counts the bones it took', async (t) => {
  const f = actor(t, { sheep: [DEAD], items: [280] });
  stand(f, 2606, 3359);
  await burn(f, 280);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.equal(f.player.getAttribute(DISPOSAL), BURNT);
});

// ---------------------------------------------------------------- Journal, completion, suit

test('The journal as recorded at each stage (t210, t253, t260, t1124, t1227)', async (t) => {
  const plain = (f) => journal(f).map((line) => line.replace(/@qj_\w+@|<[^>]+>/g, ''));
  assert.equal(plain(actor(t, { stage: 1 })).join(' '),
    'I spoke to Councillor Halgrive north of Ardougne Zoo. He asked me to help deal with some Diseased Sheep north of the city. He gave me some Poisoned Sheep Feed to do this. He also told me to get some Protective Clothing from Doctor Orbon before I begin. I can find him in the chapel in East Ardougne.');
  const suitless = plain(actor(t, { suit: false }));
  assert.deepEqual(suitless.slice(5, 7), ['I should be able to buy more Protective Clothing from Doctor', 'Orbon if needed.']);
  const penned = plain(actor(t, { sheep: [PENNED, PENNED, PENNED, PENNED] }));
  assert.equal(penned.length, 13);
  assert.equal(penned[6], 'I have herded the first sheep into the pen. Now I must kill it.');
  assert.equal(penned[8], 'I have herded the second sheep to the pen. Now I must kill it.');
  assert.equal(plain(actor(t, { sheep: [BURNT, BURNT, BURNT, BURNT] })).slice(3).join(' '),
    'I managed to herd all of the Diseased Sheep into a pen. I then safely disposed of them. I should return to Councillor Halgrive and let him know.');
});

/** Halgrive's last two lines, as six rsprox.com recordings show them (157fad2b7c7049c39bd04be6af5c4207 t287 to t297). */
const REIMBURSE = 'reimburse you the 100 gold', FURTHER = 'please accept this further 3000 coins as a reward.';
async function talkToLastLine(f) {
  const halgrive = h.spawn(f, HALGRIVE, [2616, 3297, 0]);
  stand(f, 2615, 3297);
  await h.talk(f, halgrive);
  for (let i = 0; i < 4 && !h.shown(f)?.text.includes(REIMBURSE); i++) await h.continueLine(f);
  assert.ok(h.shown(f).text.includes(REIMBURSE), h.shown(f).text);
  await h.continueLine(f);
  return halgrive;
}
const paid = (f) => [h.stage(f), count(f, COINS), f.player.getAttribute('quest.points') ?? 0, f.player.getInterfaceId() === 153];

test('Completion: his 3,000 coins line waits to be read, and its continue pays', async (t) => {
  const f = actor(t, { sheep: [BURNT, BURNT, BURNT, BURNT], items: [FEED], prod: false });
  await talkToLastLine(f);
  assert.ok(h.shown(f).text.includes(FURTHER), h.shown(f)?.text);
  turn(f, 10);
  assert.ok(h.shown(f).text.includes(FURTHER), 'still there ten ticks on');
  assert.deepEqual([...paid(f), count(f, FEED)], [2, 0, 0, false, 1], 'nothing yet');
  assert.equal(texts(f).filter((m) => m.includes(FURTHER)).length, 1);
  await h.continueLine(f);
  assert.equal(h.shown(f), null);
  assert.deepEqual([...paid(f), count(f, FEED)], [3, 3100, 4, true, 0]);
});

test('Completion: leaving at the 3,000 coins line pays nothing, and he can be asked again', async (t) => {
  const leave = {
    'walking off': (f) => f.connection.dispatch([{ type: 'move', worldX: 2613, worldY: 3297, modifierFlags: 0, run: false }]),
    'a teleport': (f) => core.TeleportHandler.teleport(f.player, loc(3222, 3218), core.TeleportType.NORMAL, false),
    'being moved': (f) => f.player.moveTo(loc(3222, 3218)),
    death: (f) => f.player.appendDeath(),
    'a logout': (f) => h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() }),
  };
  for (const [how, act] of Object.entries(leave)) {
    const f = actor(t, { sheep: [BURNT, BURNT, BURNT, BURNT], prod: false });
    await talkToLastLine(f);
    await act(f);
    turn(f, 8);
    assert.deepEqual(paid(f).slice(0, 3), [2, 0, 0], how);
  }
  const f = actor(t, { sheep: [BURNT, BURNT, BURNT, BURNT], prod: false });
  await talkToLastLine(f);
  await leave['walking off'](f);
  turn(f, 6);
  await talkToLastLine(f);
  await h.continueLine(f);
  assert.deepEqual(paid(f), [3, 3100, 4, true]);
});

test('Completion: two continues in one tick on the last line pay once', async (t) => {
  const f = actor(t, { sheep: [BURNT, BURNT, BURNT, BURNT], prod: false });
  await talkToLastLine(f);
  const press = { type: 'dialogue_continue', widgetId: 231 << 16, childIndex: -1 };
  await f.connection.dispatch([press, press]);
  turn(f, 3);
  assert.deepEqual(paid(f), [3, 3100, 4, true]);
});

test('Completion: everything lands on the last continue, once', async (t) => {
  const f = actor(t, { sheep: [BURNT, BURNT, BURNT, DEAD], items: [FEED], prod: false, spot: [2615, 3297] });
  assert.ok((await talkTo(f, HALGRIVE)).at(-1).includes("Okay, I'll get to it."), 'not with one still to burn');
  f.player.setAttribute(DISPOSAL, disposal(BURNT, BURNT, BURNT, BURNT));
  const jingles = [];
  const sender = f.player.getPacketSender();
  t.mock.method(sender, 'sendJingle', (...args) => { jingles.push(args); return sender; });
  const experience = f.player.getSkillManager().getExperience(core.Skill.HUNTER);
  const said = await talkTo(f, HALGRIVE);
  assert.ok(said.at(-2).includes(REIMBURSE) && said.at(-1).includes(FURTHER), said.join('\n'));
  assert.deepEqual([h.stage(f), count(f, COINS), count(f, FEED), f.player.getAttribute('quest.points')], [3, 3100, 0, 4]);
  assert.equal(f.player.getSkillManager().getExperience(core.Skill.HUNTER) - experience, 1000);
  assert.deepEqual(jingles, [[154, 5869]]);
  assert.deepEqual(COLOURS.map(([, , bit]) => varbit(f, bit)), [0, 0, 0, 0]);
  assert.equal(f.player.getInterfaceId(), 153, 'the scroll is open');
  const model = f.calls.find((c) => c.name === 'sendItemOnInterfaces' && (c.args[0] >>> 16) === 153);
  assert.deepEqual(model.args.slice(1, 3), [FEED, 400]);
  const lines = f.calls.filter((c) => c.name === 'sendString').map((c) => c.args[0]);
  for (const line of ['4 Quest Points', '1,000 Hunter XP', '3,100 Coins']) assert.ok(lines.includes(line), line);
  sender.sendInterfaceRemoval();
  assert.equal((await talkTo(f, HALGRIVE))[0], 'PLAYER: Hello again sir.');
  assert.equal(count(f, COINS), 3100);
});

test('Completion with a full pack leaves the 3,100 coins on the floor', async (t) => {
  const f = actor(t, { sheep: [BURNT, BURNT, BURNT, BURNT], prod: false, spot: [2615, 3297] });
  inventory(f).adds(1925, 28);
  await talkTo(f, HALGRIVE);
  assert.equal(h.stage(f), 3);
  const floor = ground(f, COINS);
  t.after(() => floor.forEach((item) => core.ItemOnGroundManager.deregister(item)));
  assert.equal(floor.reduce((sum, item) => sum + item.getItem().getAmount(), 0), 3100);
});

test('Song of the Elves keeps its own Halgrive and Orbon', async (t) => {
  const f = actor(t, { ...bare, stage: 3 });
  const elves = h.quest('song_of_the_elves');
  elves.setStage(f.player, elves.completionValue);
  assert.ok((await talkTo(f, ORBON)).join().length > 0);
  assert.ok(!(await talkTo(f, ORBON)).some((s) => s.includes('managed to dispose of those sheep')));
  assert.ok(!(await talkTo(f, HALGRIVE)).some((s) => s === 'PLAYER: Hello again sir.'));
  assert.ok((await talkTo(f, BRUMTY)).some((s) => s.includes("That's okay, you are not to blame. I'm j")));
});

test('Logging in sends each sheep where it was left', async (t) => {
  const f = actor(t, { sheep: [PENNED, DEAD, BURNT, LOOSE] });
  assert.deepEqual(COLOURS.map(([, , bit]) => varbit(f, bit)), [PENNED, DEAD, BURNT, LOOSE]);
});

test('Charged gloves keep their charges when the jacket takes them off', async (t) => {
  const f = actor(t, { suit: false, prod: false, items: [JACKET] });
  const bracelet = new core.Item(core.ItemIdentifiers.BRACELET_OF_ETHEREUM, 1);
  bracelet.setMeta({ charges: 55 });
  f.player.getEquipment().setItem(core.Equipment.HANDS_SLOT, bracelet);
  await h.dispatch(f, { type: 'inventory_action', itemId: JACKET, slot: inventory(f).getSlotForItemId(JACKET), widgetId: 149 << 16, option: 'Wear' });
  const back = inventory(f).getItems().find((item) => item?.getId() === bracelet.getId());
  assert.deepEqual(back?.getMeta(), { charges: 55 });
});

test('Gloves come off only once the jacket is on: a later refusal, or only asking, leaves them', async (t) => {
  const f = actor(t, { suit: false, prod: false, items: [JACKET] });
  const gloves = core.ItemIdentifiers.BARROWS_GLOVES;
  const worn = (slot) => f.player.getEquipment().get(core.Equipment[slot])?.getId?.() ?? -1;
  const stab = () => f.player.getBonusManager().getAttackBonus()[0];
  const wearJacket = () => h.dispatch(f, { type: 'inventory_action', itemId: JACKET, slot: inventory(f).getSlotForItemId(JACKET), widgetId: 149 << 16, option: 'Wear' });
  core.BonusManager.update(f.player);
  const bare = stab();
  wear(f, 'HANDS_SLOT', gloves);
  core.BonusManager.update(f.player);
  assert.equal(stab(), bare + 12, 'control: the gloves count');

  h.PM.emitCanEquip(f.player, core.Equipment.BODY_SLOT, new core.Item(JACKET, 1));
  assert.deepEqual([worn('HANDS_SLOT'), count(f, gloves)], [gloves, 0], 'asking changes nothing');

  // As the Duel Arena's No Body rule does, after the quest's own hook.
  let asked = 0;
  const refusal = { pluginName: 'test', handler: (event) => { asked++; event.allow = false; } };
  h.PM.canEquipHooks.push(refusal);
  try { await wearJacket(); } finally { h.PM.canEquipHooks.splice(h.PM.canEquipHooks.indexOf(refusal), 1); }
  assert.equal(asked, 1, 'control: the later hook refused');
  assert.deepEqual([worn('BODY_SLOT'), worn('HANDS_SLOT'), count(f, gloves), count(f, JACKET), stab()], [-1, gloves, 0, 1, bare + 12]);

  const sent = [];
  const sender = f.player.getPacketSender();
  const send = sender.sendItemContainer.bind(sender);
  sender.sendItemContainer = (container, ...rest) => {
    if (container === f.player.getEquipment()) sent.push(container.get(core.Equipment.HANDS_SLOT)?.getId?.() ?? -1);
    return send(container, ...rest);
  };
  await wearJacket();
  assert.deepEqual([worn('BODY_SLOT'), worn('HANDS_SLOT'), count(f, gloves), count(f, JACKET)], [JACKET, -1, 1, 0]);
  const now = stab();
  core.BonusManager.update(f.player);
  assert.equal(now, stab(), 'the bonuses are already without the gloves');
  assert.ok(now < bare + 12, `${now}`);
  assert.equal(sent.at(-1), -1, 'the client is last told of empty hands');
});

test('The jacket takes worn gloves off and lets none on (Wiki, Plague jacket)', async (t) => {
  const f = actor(t, { suit: false, prod: false, items: [JACKET] });
  const gloves = core.ItemIdentifiers.LEATHER_GLOVES;
  const worn = (slot) => f.player.getEquipment().get(core.Equipment[slot])?.getId?.() ?? -1;
  const equip = (id) => h.dispatch(f, { type: 'inventory_action', itemId: id, slot: inventory(f).getSlotForItemId(id), widgetId: 149 << 16, option: 'Wear' });
  wear(f, 'HANDS_SLOT', gloves);
  inventory(f).adds(1925, 27);
  await equip(JACKET);
  assert.ok(texts(f).includes('You should empty your hands first.'), texts(f).join('|'));
  assert.equal(worn('HANDS_SLOT'), gloves);
  inventory(f).deleteNumber(1925, 1);
  await equip(JACKET);
  assert.deepEqual([worn('BODY_SLOT'), worn('HANDS_SLOT'), count(f, gloves)], [JACKET, -1, 1]);
  await equip(gloves);
  assert.ok(texts(f).includes("You can't wear those on top of this protective jacket."));
  assert.deepEqual([worn('HANDS_SLOT'), count(f, gloves)], [-1, 1]);
});
