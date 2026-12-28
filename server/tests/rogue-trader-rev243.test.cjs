// Run after `yarn build`: node --test tests/rogue-trader-rev243.test.cjs
//
// Rogue Trader against 1003246 (revision 243, a local recording of the whole errand by the defensive route): what the older
// recordings did not show. Ticks are that recording's unless another id is given. Real packets, real dispatch, real ticks.
const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const H = require('./helpers/rogue-trader-replay.cjs');
const { pack, solved, turned, PUZZLES } = require('../plugins/npcs/rogue-trader/Runedoku.RogueTrader');

let core;
before(async () => { core = await H.setup(); });
after(() => H.teardown());

const SELLER = 6135, URCHIN = 3539, SIAMUN = 4205, ELLIS = 3231;
const state = (f) => f.p.getAttribute('rogue-trader:state');
const COINS = () => core.ItemIdentifiers.COINS;
const count = (f, id) => f.p.getInventory().getAmount(id);
const give = (f, id, amount) => f.p.getInventory().add(new core.Item(id, amount), true);
const coins = (f, amount) => { f.p.getInventory().deleteNumber(COINS(), count(f, COINS())); give(f, COINS(), amount); };
function spawn(t, id, x, y) {
  core.RegionManager.loadMapFiles(x, y);
  const npc = core.NPC.create(id, new core.Location(x, y, 0));
  core.World.getNpcs().add(npc); npc.setRegistered(true);
  t.after(() => core.World.getNpcs().remove(npc));
  return npc;
}
const stand = (f, x, y) => { f.p.setLocation(new core.Location(x, y, 0)); f.p.setNeedsPlacement(false); };
/** Records calls to `method` of the player's packet sender, still sending them. */
function sent(t, f, method, log, name = method) {
  const sender = f.p.getPacketSender(), send = sender[method];
  t.mock.method(sender, method, function (...args) { log.push([name, ...args]); return send.apply(this, args); });
}
const text = (f) => H.clean(H.openLine(f)?.getText?.() ?? '');
/** The player's displayed name in the recorded words. */
const name = (f) => f.p.getDisplayName?.() ?? f.p.getUsername();

test('t1780-1785: the nearest urchin calls overhead, the camera turns to them for five ticks, the chat line has no continue', async (t) => {
  const f = H.actor(t); const seller = spawn(t, SELLER, 3351, 2971); stand(f, 3352, 2971);
  const near = spawn(t, URCHIN, 3360, 2975), far = spawn(t, URCHIN, 3364, 2979);
  const said = [];
  for (const npc of [near, far]) t.mock.method(npc, 'forceChat', (line) => { said.push([npc, line]); return npc; });
  const camera = [];
  sent(t, f, 'sendCameraLookAt', camera, 'look'); sent(t, f, 'sendCameraReset', camera, 'reset');
  H.setState(f, { clothes: 1, blackjacks: 2 });
  await H.talkTo(f, seller);
  const hello = await H.read(f);
  assert.deepEqual(hello.lines, ['Hello. Could I interest you in a Blackjack?', 'Look will you create a larger variety of blackjacks or not?',
    "I don't know.", 'What do I have to do to convince you that you should make a larger variety?',
    "Well I suppose if you could demonstrate to me that they weren't up to the job."], 't1755-1766');
  await H.choose(f, 1);
  for (let i = 0; i < 3; i++) { assert.ok(!H.isHeld(f)); await H.nextLine(f); }
  assert.ok(H.isHeld(f), 'no continue');
  assert.equal(text(f), `Psst... ${name(f)} Come here.`);
  assert.equal(said.length, 1); assert.ok(said[0][0] === near, 'the nearest one'); assert.equal(said[0][1], text(f));
  assert.deepEqual(camera[0], ['look', 3360, 2975, 100, { rate: 100, rate2: 100 }]);
  for (let i = 0; i < 6; i++) H.tick(f);
  assert.deepEqual(camera.map(([kind]) => kind), ['look', 'reset'], 'the camera comes back');
  assert.ok(H.isHeld(f), 'the line stays until the player does something');
  assert.ok(f.p.getMovementQueue().getMobility().canMove(), 'who may walk away at any time');
});

test('t1837-1863: paying the urchin leads to the theft by itself, on the recorded clock', async (t) => {
  const f = H.actor(t); const seller = spawn(t, SELLER, 3351, 2971); const urchin = spawn(t, URCHIN, 3352, 2969); stand(f, 3352, 2970);
  H.setState(f, { clothes: 1, blackjacks: 2 }); f.p.setAttribute('the-feud:urchin', 1); give(f, COINS(), 500);
  await H.talkTo(f, urchin); await H.read(f); await H.choose(f, 2);
  await H.nextLine(f);
  assert.match(text(f), /^Now walk up to the merchant/);
  const log = []; let tick = 0, last = null;
  const anims = []; t.mock.method(seller, 'performAnimation', (a) => { anims.push([tick, a.getId()]); return seller; });
  f.c.dispatch([{ type: 'dialogue_continue', widgetId: (231 << 16) | 5, childIndex: -1 }]); f.c.processTurnPackets();
  for (; tick < 40 && state(f).weapons !== 2; tick++) {
    H.tick(f);
    const now = text(f);
    if (now && now !== last && !now.startsWith('Now walk')) { log.push([tick, now]); last = now; }
  }
  assert.deepEqual([f.p.getLocation().getX(), f.p.getLocation().getY()], [3352, 2971], 'stepped up beside the seller');
  const start = log[0][0];
  assert.equal(start, 3, 'three ticks after the line is continued');
  assert.deepEqual(log.map(([at, line]) => [at - start, line]), [[0, "Hi, I'm back."], [6, 'What is it now?'], [11, 'Yoink!'], [17, 'Hey come back you thief!'],
    [22, "The blackjack seller takes a swing at the urchin, but the blow only glances off the urchin's head."]]);
  assert.deepEqual(anims.map(([at, id]) => [at - start, id]), [[16, 401]]);
  assert.deepEqual([urchin.getLocation().getX(), urchin.getLocation().getY()], [3353, 2972]);
  assert.equal(state(f).urchinGlove, 1); assert.equal(state(f).urchinPaid, 0);
  assert.ok(f.p.getMovementQueue().getMobility().canMove(), 'free to go again');
});

test('leaving in the middle of the theft drops it, frees everyone, and the seller starts it again', async (t) => {
  const f = H.actor(t); const seller = spawn(t, SELLER, 3351, 2971); const urchin = spawn(t, URCHIN, 3353, 2969); stand(f, 3352, 2971);
  H.setState(f, { clothes: 1, blackjacks: 2, urchinPaid: 1 });
  await H.talkTo(f, seller);
  for (let i = 0; i < 5; i++) H.tick(f);
  assert.ok(!f.p.getMovementQueue().getMobility().canMove(), 'held still while it plays');
  f.p.moveTo(new core.Location(3304, 3212, 0));
  for (let i = 0; i < 25; i++) H.tick(f);
  assert.deepEqual([f.p, seller, urchin].map((who) => who.getMovementQueue().isMovementBlocked()), [false, false, false]);
  assert.equal(state(f).weapons ?? 0, 0); assert.equal(state(f).urchinPaid, 1, 'the payment is not lost');
  stand(f, 3352, 2971);
  await H.talkTo(f, seller); await H.read(f);
  assert.equal(state(f).weapons, 2);
});

test('t1569-1582: Trade sells one willow blackjack for 600 coins', async (t) => {
  const f = H.actor(t); const seller = spawn(t, SELLER, 3351, 2971); stand(f, 3352, 2971);
  coins(f, 1000);
  await H.talkTo(f, seller, 'Trade');
  const { lines, pending } = await H.read(f);
  assert.deepEqual(lines, ["I've only got one model in stock at the moment. It's a Willow Blackjack which I'd be willing to let go for 600 gold coins."]);
  assert.deepEqual(pending.options, ["I'll take it.", 'No thanks.']);
  await H.choose(f, 1); await H.read(f);
  assert.equal(count(f, COINS()), 400); assert.equal(count(f, 4600), 1);
  await H.talkTo(f, seller, 'Trade'); await H.read(f); await H.choose(f, 1); await H.read(f);
  assert.equal(count(f, COINS()), 400, 'not without the money'); assert.equal(count(f, 4600), 1);
});

test('t197-201: Trade with nothing unlocked sells a piece of junk and opens the general stock', async (t) => {
  const f = H.actor(t); coins(f, 100);
  const free = f.p.getInventory().getFreeSlots();
  await H.talk(f, 'Trade');
  assert.equal(count(f, COINS()), 90); assert.equal(f.p.getInventory().getFreeSlots(), free - 1);
  assert.deepEqual(f.shops, [1008]);
});

test('t1281-1299, t2023-2030: the reminder names only the errands still open', async (t) => {
  const siamun = ['Who did you want me to talk to again?', 'Go see Siamun in Sophanem about some clothes.', "Right, so I'll go see Siamun of Sophanem.", 'Good, good.'];
  const blackjacks = ['In Pollnivneach go and talk to the blackjack seller. Convince him to supply me with his produce.', 'Any ideas how I should go about that?',
    "You're a bright chap. I'm sure you'll work something out."];
  for (const [saved, want] of [[{ clothes: 1, blackjacks: 1, runes: 5, stallvar: 1 }, [...siamun, ...blackjacks]],
    [{ clothes: 1, blackjacks: 4, runes: 5, stallvar: 1, toldAli: 1 }, siamun]]) {
    const f = H.actor(t); H.setState(f, saved);
    await H.talk(f); const menu = await H.read(f); await H.choose(f, menu.pending.options.length);
    const { lines, pending } = await H.read(f);
    assert.deepEqual(lines, [...want, "I'll get to it right away."]);
    assert.deepEqual(pending.options, menu.pending.options, 'and back to the menu');
  }
});

test("t2549, t4055-4192: the expansion question waits for a merchant's story; Ellis sets the smith's and the tailor's", async (t) => {
  const f = H.actor(t); H.Quests().questNamed('Prince Ali Rescue').complete(f.p, { experience: false, scroll: false, announce: false });
  H.setState(f, { clothes: 3, blackjacks: 4, runes: 5, stallvar: 1, toldAli: 1, garments: 1, cheapflights: 1 });
  await H.talk(f);
  assert.ok(!(await H.read(f)).pending.options.some((o) => o.includes('expand your business')));
  const ellis = spawn(t, ELLIS, 3274, 3192); stand(f, 3275, 3192);
  await H.talkTo(f, ellis); const ask = await H.read(f);
  await H.choose(f, ask.pending.options.indexOf('What can you tell me about Ali Morrisane?') + 1); await H.read(f);
  assert.deepEqual([1345, 1347, 1348, 1349, 1350].map((id) => H.varbit(f, id)), [1, 1, 0, 1, 0]);
  stand(f, 3303, 3211);
  await H.talk(f); const menu = await H.read(f);
  assert.equal(menu.pending.options.at(-1), "I hear you're planning to expand your business here...");
  await H.choose(f, menu.pending.options.length);
  assert.ok((await H.read(f)).lines.includes('That is regrettable.'));
});

test('t2513: the Alis appear on the first talk with all three errands done, not before', async (t) => {
  const f = H.actor(t); H.setState(f, { clothes: 3, blackjacks: 4, runes: 5, stallvar: 1, cheapflights: 1 });
  assert.equal(H.varbit(f, 1353), 0);
  await H.talk(f); await H.read(f);
  assert.equal(H.varbit(f, 1353), 1); assert.equal(state(f).alisSeen, 1);
});

test('the Alis stay for a save from before they were kept, whatever Ali has still to hear; a newer one waits for the talk', (t) => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const login = (saved) => {
    const f = H.actor(t); H.setState(f, saved);
    PluginManager.emitPlayerLogin({ player: f.p, username: f.p.getUsername(), isNewAccount: false });
    return f;
  };
  const done = { clothes: 4, blackjacks: 4, runes: 5 };
  for (const [garments, toldAli] of [[1, 1], [0, 1], [1, 0], [0, 0]]) {
    const f = login({ ...done, garments, toldAli });
    assert.equal(H.varbit(f, 1353), 1, `915 = ${garments}, 920 = ${toldAli}`); assert.equal(state(f).alisSeen, 1);
  }
  assert.equal(H.varbit(login({ ...done, runes: 1 }), 1353), 0, 'an errand is still open');
  assert.equal(H.varbit(login({ ...done, alisSeen: 0 }), 1353), 0, 'done since, but not talked to Ali yet');
});

test('an errand begun now marks the save, so a login before the talk with Ali does not bring the Alis', async (t) => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const f = H.actor(t, { icthlarin: false });
  await H.talk(f); await H.read(f);
  assert.equal(state(f).blackjacks, 1); assert.equal(state(f).alisSeen, 0);
  H.setState(f, { ...state(f), clothes: 3, blackjacks: 4, runes: 5 });
  PluginManager.emitPlayerLogin({ player: f.p, username: f.p.getUsername(), isNewAccount: false });
  assert.equal(H.varbit(f, 1353), 0);
});

test('t448, t509-516: the proposal stands before the refusal; back again before Ali has heard, Aubury asks', async (t) => {
  const f = H.actor(t); const npc = H.aubury(f); H.setState(f, { clothes: 1, blackjacks: 1, runes: 1 });
  await H.talkTo(f, npc); const { options } = (await H.read(f)).pending;
  const at = options.findIndex((o) => o.includes('business proposal'));
  assert.match(options[at + 1], /No thank you/);
  H.setState(f, { clothes: 1, blackjacks: 1, runes: 2, obtRunes: 1 });
  await H.talkTo(f, npc); const again = await H.read(f);
  assert.deepEqual(again.lines, [`Oh, sorry ${name(f)}, I didn't recognise you for a second, you're back again so soon. Have you spoken to Ali Morrisane yet about the runes?`,
    "Umm... not yet, I'll try to get around to doing that soon.", 'Great! Now, do want to buy some runes?']);
  assert.ok(again.pending.options.includes('Yes please!'));
});

test('from offensive back to defensive (ours): the stock stays with Ali until the new one is agreed, then he is told again', async (t) => {
  const f = H.actor(t); const seller = spawn(t, SELLER, 3351, 2971); const urchin = spawn(t, URCHIN, 3353, 2969); stand(f, 3352, 2971);
  H.setState(f, { clothes: 1, blackjacks: 3, runes: 5, stallvar: 2, toldAli: 1 }); f.p.setAttribute('the-feud:urchin', 1); coins(f, 500);
  await H.talkTo(f, seller);
  assert.deepEqual((await H.read(f)).pending.options, ["Hmm... I'll have to think of a cunning plan.", "Hmmm... I'll get back to you on this."]);
  await H.choose(f, 1);
  assert.equal(text(f), "Hmm... I'll have to think of a cunning plan.", 'the line picked is the line said');
  for (let i = 0; i < 3; i++) await H.nextLine(f);
  assert.match(text(f), /^Psst/);
  assert.equal(state(f).blackjacks, 3); assert.notEqual(H.varbit(f, 911), 2, 'the client keeps it too');
  await H.talkTo(f, seller); await H.waitHeld?.(f);
  assert.equal(state(f).blackjacks, 3, 'asked again before the urchin is paid');
  f.p.getPacketSender().sendInterfaceRemoval();
  await H.talkTo(f, urchin); await H.read(f); await H.choose(f, 2); await H.read(f);
  assert.equal(state(f).weapons, 2); assert.equal(state(f).blackjacks, 3);
  await H.talkTo(f, seller); await H.read(f);
  assert.deepEqual([state(f).blackjacks, state(f).weapons, state(f).toldAli, state(f).redo], [4, 0, 0, 0]);
});

test('a conversation that ends in an action closes its last line (t845, t1582)', async (t) => {
  const f = H.actor(t); const seller = spawn(t, SELLER, 3351, 2971); stand(f, 3352, 2971);
  for (const money of [0, 1000]) {
    coins(f, money);
    await H.talkTo(f, seller, 'Trade'); await H.read(f); await H.choose(f, 1);
    assert.equal(text(f), "I'll take it.");
    const closed = []; sent(t, f, 'sendInterfaceRemoval', closed);
    f.c.dispatch([{ type: 'dialogue_continue', widgetId: (217 << 16) | 5, childIndex: -1 }]); f.c.processTurnPackets();
    assert.ok(closed.length > 0, `with ${money} coins`);
    assert.equal(f.p.getDialogueManager().getCurrent() ?? null, null);
  }
});

test('the second defensive round survives a chat closed on any line, and is reported again', async (t) => {
  const f = H.actor(t); const seller = spawn(t, SELLER, 3351, 2971); stand(f, 3352, 2971);
  H.setState(f, { clothes: 1, blackjacks: 3, runes: 5, stallvar: 2, toldAli: 1, redo: 1, weapons: 2 });
  for (let lines = 0; state(f).blackjacks !== 4; lines++) {
    assert.ok(lines < 20);
    await H.talkTo(f, seller);
    for (let i = 0; i < lines && H.openLine(f); i++) await H.nextLine(f);
    f.p.getPacketSender().sendInterfaceRemoval();
    if (state(f).blackjacks === 3) assert.deepEqual([state(f).toldAli, state(f).redo], [1, 1], `after ${lines} lines`);
  }
  assert.deepEqual([state(f).toldAli, state(f).redo], [0, 0]);
});

test("t1837: the urchin's coins go as the player's line is continued", async (t) => {
  const f = H.actor(t); const urchin = spawn(t, URCHIN, 3353, 2969); stand(f, 3352, 2970);
  H.setState(f, { clothes: 1, blackjacks: 2 }); f.p.setAttribute('the-feud:urchin', 1); coins(f, 100);
  await H.talkTo(f, urchin); await H.read(f); await H.choose(f, 2);
  assert.equal(text(f), 'Fair enough, here you go.'); assert.equal(count(f, COINS()), 100);
  await H.nextLine(f);
  assert.equal(count(f, COINS()), 0); assert.equal(state(f).urchinPaid, 1);
});

test('two players at the theft: the first to finish does not free the seller and the urchin', async (t) => {
  const seller = spawn(t, SELLER, 3351, 2971), urchin = spawn(t, URCHIN, 3353, 2969);
  const [a, b] = [H.actor(t), H.actor(t)];
  for (const f of [a, b]) { stand(f, 3352, 2971); H.setState(f, { clothes: 1, blackjacks: 2, urchinPaid: 1 }); }
  const kept = () => [seller, urchin].map((npc) => npc.getMovementQueue().isMovementBlocked());
  await H.talkTo(a, seller); for (let i = 0; i < 6; i++) H.tick(a);
  await H.talkTo(b, seller); for (let i = 0; i < 40 && state(a).weapons !== 2; i++) H.tick(a);
  assert.notEqual(state(b).weapons, 2); assert.deepEqual(kept(), [true, true]);
  for (let i = 0; i < 40 && state(b).weapons !== 2; i++) H.tick(b);
  assert.deepEqual(kept(), [false, false]);
});

test('the knock-out leaves a hitpoint, also when other damage lands with it (ours)', (t) => {
  const f = H.actor(t); const seller = spawn(t, SELLER, 3351, 2971); stand(f, 3352, 2971);
  f.p.setHitpoints(4);
  const Scenes = require('../plugins/npcs/rogue-trader/Scenes.RogueTrader');
  let landing; const splats = [];
  const scenes = Scenes.attach({ core, onCustomEvent: (name, listener) => { landing = listener; } }, { lineOf: null });
  t.mock.method(f.p.getCombat().getHitQueue(), 'addPendingDamage', (hits) => splats.push(...hits));
  scenes.blow(f.p, seller, { holds: false });
  for (let i = 0; i < 7; i++) H.tick(f);
  assert.equal(splats.length, 1); assert.equal(splats[0].getDamage(), 3);
  f.p.setHitpoints(2); // the other hit
  landing({ target: f.p, hit: splats[0] });
  assert.equal(splats[0].getDamage(), 1);
});

/** Opens the small casket's solved board and clicks Open, without the ticks that follow. */
async function giveLock(t, f) {
  H.setState(f, { clothes: 1, blackjacks: 1, runes: 2, stallvar: 1 });
  await H.talk(f); await H.read(f); await H.choose(f, 1); await H.read(f); await H.choose(f, 1); await H.read(f);
  const random = t.mock.method(Math, 'random', () => 0); await H.choose(f, 3); random.mock.restore();
  for (const [cell, rune] of [...'4231132424133142'].map((r, i) => [i, Number(r)])) { await H.click(f, 292, 9, rune); await H.click(f, 292, 14, cell); }
  f.c.dispatch([{ type: 'widget_action', widgetId: (292 << 16) | 10, groupId: 292, childId: 10, slot: -1, buttonNum: 1, opId: 1 }]); f.c.processTurnPackets();
}

test('the opened lock is kept at once, and the offer does not follow a player who has left or died', async (t) => {
  for (const leave of [(f) => f.p.moveTo(new core.Location(3213, 3424, 0)), (f) => f.p.setHitpoints(0)]) {
    const f = H.actor(t); await giveLock(t, f);
    assert.equal(state(f).runes, 3, 'a logout now loses nothing');
    leave(f);
    for (let i = 0; i < 5; i++) H.tick(f);
    assert.equal(H.MultiChatboxPrompt.getPending(f.p) ?? null, null);
    assert.equal(H.varbit(f, 913), 3);
  }
});

test('talking to Ali again while a lock is being picked drops the attempt', async (t) => {
  const f = H.actor(t); H.setState(f, { clothes: 1, blackjacks: 1, runes: 3, stallvar: 1 });
  await H.talk(f); await H.read(f); await H.choose(f, 1); await H.read(f); await H.choose(f, 1); await H.read(f);
  f.c.dispatch([{ type: 'dialogue_continue', widgetId: H.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 2 }]); f.c.processTurnPackets();
  t.mock.method(Math, 'random', () => 0.99); // a failure that drains: the box would replace the greeting
  H.tick(f);
  await H.talk(f); // some ticks pass in here too
  for (let i = 0; i < 6; i++) H.tick(f);
  assert.ok(text(f)); assert.doesNotMatch(text(f), /fail to pick/);
});

// ---- the runedoku

test('the recorded boards are turns of one base each, and each has an answer', () => {
  const large = Object.fromEntries(PUZZLES.large.boards.map((b) => [b.id, b.base]));
  assert.equal(turned(large[6], 8, 9).join(''), '530402090901030070000080050000805100000000000008601000070040000090050804040109035', '3170 t344');
  assert.equal(turned(large[6], 2, 9).join(''), '860705030304060010000020080000208400000000000002904000010070000030080207070403068', '1003246 t1149');
  assert.equal(turned(large[8], 2, 9).join(''), '007400980084000050590061000600009500002000800008500004000720098010000640029004700', '3170 t411');
  assert.deepEqual(pack(turned(PUZZLES.small.boards[0].base, 0, 4)).slice(0, 3), [4100, 537067520, 0], '1003246 t866');
  assert.ok(solved([...'4231132424133142'].map(Number), 4), 'the recorded answer');
  assert.ok(!solved([...'4231132424133124'].map(Number), 4));
  assert.ok(!solved([...'4231132424130000'].map(Number), 4));
});

test('t866-1087: the small casket is a 4x4 board, its placements come back in the varps, and it opens three ticks after Open', async (t) => {
  const f = H.actor(t); H.setState(f, { clothes: 1, blackjacks: 1, runes: 2, stallvar: 1 });
  await H.talk(f); await H.read(f); await H.choose(f, 1); await H.read(f); await H.choose(f, 1); await H.read(f);
  let random = t.mock.method(Math, 'random', () => 0); // transpose 0
  await H.choose(f, 3);
  random.mock.restore();
  assert.deepEqual([12161, 934, 12163, 12162].map((id) => H.varbit(f, id)), [5, 0, 0, 1]);
  const varp = (id) => f.p.getPacketSender().getVarp(id);
  assert.deepEqual([varp(2980), varp(2981)], [4100, 537067520]);
  const sounds = [], jingles = []; sent(t, f, 'sendSound', sounds); sent(t, f, 'sendJingle', jingles);
  await H.click(f, 292, 10);
  assert.deepEqual(sounds.map((s) => s[1]), [2402], 't905: a locked sound'); assert.equal(state(f).runes, 2);
  await H.click(f, 292, 14, 4);
  assert.equal(varp(2980), 69636, 't871: the placed rune comes back');
  await H.click(f, 292, 14, 0);
  assert.equal(varp(2980), 69636, 'a given rune stays');
  await H.click(f, 292, 9, 0); await H.click(f, 292, 14, 4);
  assert.equal(varp(2980), 4100, 'rune 0 rubs it out');
  await H.click(f, 292, 14, 16); await H.click(f, 292, 14, 80); // off this board
  for (const [cell, rune] of [...'4231132424133142'].map((r, i) => [i, Number(r)])) { await H.click(f, 292, 9, rune); await H.click(f, 292, 14, cell); }
  sounds.length = 0;
  f.c.dispatch([{ type: 'widget_action', widgetId: (292 << 16) | 10, groupId: 292, childId: 10, slot: -1, buttonNum: 1, opId: 1 }]); f.c.processTurnPackets();
  assert.ok(f.messages.includes('You hear the locking mechanism click open!'));
  assert.deepEqual([sounds.map((s) => s[1]), jingles.map((j) => j[1])], [[1227], [25]]);
  for (let i = 0; i < 2; i++) { H.tick(f); assert.equal(f.p.getInterfaceId(), 292); }
  assert.notEqual(H.varbit(f, 913), 3, '913 follows as the puzzle closes');
  H.tick(f);
  assert.notEqual(f.p.getInterfaceId(), 292); assert.equal(state(f).runes, 3);
  assert.match(H.MultiChatboxPrompt.getPending(f.p).options[0], /^Buy all the runes for \d+$/);
  give(f, COINS(), 100000);
  await H.choose(f, 1);
  assert.deepEqual((await H.read(f)).lines, ["As always it's a pleasure doing business with you.", 'Likewise.'], 't696-698');
});

test('t838-845, t1117-1122: a lock is picked for four ticks; the sore fingers only with a drained level', async (t) => {
  for (const [kind, random, want] of [[1, 0.99, ['You fail to pick the lock - your fingers get numb from fumbling with the lock.']],
    [2, 0.1, ['Hmmm... This lock looks like it may be impossible to pick open.']]]) {
    const f = H.actor(t); H.setState(f, { clothes: 1, blackjacks: 1, runes: 3, stallvar: 1 });
    f.p.getSkillManager().setMaxLevel(core.Skill.THIEVING, 55, true); f.p.getSkillManager().setCurrentLevel(core.Skill.THIEVING, 55, true);
    await H.talk(f); await H.read(f); await H.choose(f, 1); await H.read(f); await H.choose(f, kind); await H.read(f);
    const sounds = [], anims = []; sent(t, f, 'sendSound', sounds);
    t.mock.method(f.p, 'performAnimation', (a) => { anims.push(a.getId()); return f.p; });
    const mock = t.mock.method(Math, 'random', () => random);
    f.c.dispatch([{ type: 'dialogue_continue', widgetId: H.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 2 }]); f.c.processTurnPackets();
    for (let i = 0; i < 3; i++) { H.tick(f); assert.equal(text(f), '', 'nothing yet'); }
    assert.deepEqual([anims, sounds.map((s) => s[1])], [[2094], [1228]]);
    H.tick(f); mock.mock.restore();
    assert.equal(f.p.getSkillManager().getCurrentLevel(core.Skill.THIEVING), random > 0.5 ? 52 : 55);
    assert.deepEqual((await H.read(f)).lines, want);
    assert.deepEqual(sounds.map((s) => s[1]), [1228, 2402]);
  }
});

// ---- Siamun

test('t2426, t2741, t3444-3456: his other answers, with the recorded head', async (t) => {
  const f = H.actor(t); const npc = spawn(t, SIAMUN, 3314, 2785); stand(f, 3313, 2785);
  const heads = []; sent(t, f, 'sendNpcHeadOnInterface', heads);
  H.setState(f, { clothes: 3, blackjacks: 1 });
  await H.talkTo(f, npc);
  assert.equal((await H.read(f)).lines[0], 'Hello Siamun.');
  assert.ok(heads.length && heads.every((h) => h[1] === 11601), 'ics_little_linen2_nospots');
  H.setState(f, { clothes: 3, blackjacks: 1, garments: 1 });
  await H.talkTo(f, npc); await H.read(f); await H.choose(f, 2);
  const away = await H.read(f);
  assert.deepEqual(away.lines.slice(-2), ['Ummm.. No.', 'Keh! Come back when you have what I need.']);
  await H.choose(f, 1);
  assert.equal((await H.read(f)).lines.at(-1), "Just get me 3 cowhides, 3 wolf or snake skins or the shearings of 3 sheep and whatever you do, don't bring me banknotes!");
  H.setState(f, { clothes: 4, blackjacks: 1, garments: 1 });
  await H.talkTo(f, npc);
  assert.deepEqual((await H.read(f)).lines.slice(-4), ["Ok, I'll get you the materials.", "Unless you've got the materials on you?", 'Ummm.. No.', 'Keh! Come back when you have what I need.'], 'no pelt question');
});

test('each line shows its recorded head animation, and an unrecorded one goes by its length', async (t) => {
  const f = H.actor(t); const seller = spawn(t, SELLER, 3351, 2971); stand(f, 3352, 2971);
  const anims = []; sent(t, f, 'sendInterfaceAnimation', anims);
  await H.talkTo(f, seller, 'Trade');
  assert.equal(anims.at(-1)[2], 590, 't1569: chatneu3');
  H.setState(f, { clothes: 1, blackjacks: 4 });
  await H.talkTo(f, seller); await H.read(f);
  assert.ok(anims.every((a) => a[2] >= 554 && a[2] <= 617));
});
