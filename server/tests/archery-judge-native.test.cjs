// Run after `yarn build`: node --test tests/archery-judge-native.test.cjs
//
// Issue #4371: the Competition Judge's menu answers the option the player picks. Every plugin
// loaded, a real Player, the Ranging Guild's judge spawn (6070) and native npc_option /
// dialogue_continue packets.
const assert = require('node:assert/strict');
const path = require('node:path');
const { test, before, after } = require('node:test');
process.env.DISABLE_PLAYER_BOTS = '1';
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ClientConnection } = require('../dist/net/NetworkBuilder');
const { decodeClientPackets } = require('../dist/net/protocol/ClientProtocol');
const { MultiChatboxPrompt } = require('../dist/game/model/menu/MultiChatboxPrompt');
const Session = require('../plugins/minigames/archerycompetition/Session.ArcheryCompetition');

const JUDGE = 6070;
const AT = [2669, 3418, 0];
let core, judge, spawned, next = 9860;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(AT[0], AT[1]);
  PM.emitServerStartup({});
  judge = [...core.World.getNpcs()].find((npc) => npc && npc.getId() === JUDGE);
  if (!judge) judge = spawned = PM.spawnNpc({ id: JUDGE, x: AT[0], y: AT[1], z: 0, wanderRadius: 0 });
});
after(() => {
  if (spawned?.isRegistered()) PM.removeNpc(spawned);
  PM.emitServerShutdown({});
});

function harness(t) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++); player.setUsername('archery' + next); player.setRegistered(true);
  player.setAttribute('bot-skip-persistence', true);
  player.getSkillManager().setMaxLevel(core.Skill.RANGED, 40).setCurrentLevel(core.Skill.RANGED, 40);
  player.getInventory().add(new core.Item(core.ItemIdentifiers.COINS, 1000), false);
  const at = judge.getLocation();
  player.setLocation(new core.Location(at.getX() + 1, at.getY(), 0)); player.needsPlacement = false;
  const c = new ClientConnection(channel); c.player = player;
  t.after(() => { PM.emitPlayerLogout({ player, username: player.getUsername() }); player.setRegistered(false); core.TaskManager.cancelTasks(player); core.TaskManager.cancelTasks(player.getIndex()); });
  const tick = () => { core.TaskManager.processWalkTo(player.getIndex()); player.getMovementQueue().process(); core.TaskManager.process(); c.processTurnPackets(); };
  const send = async (packet) => { await c.dispatch([packet]); for (let i = 0; i < 3; i++) tick(); };
  const group = () => player.getPacketSender().getChatboxGroupId();
  const text = () => player.getDialogueManager().getCurrent()?.getText?.();
  /** Continues lines until a menu shows; returns its options. */
  async function menu() {
    for (let i = 0; i < 20; i++) {
      const current = player.getDialogueManager().getCurrent();
      if (typeof current?.getOptions === 'function') return current.getOptions();
      const pending = MultiChatboxPrompt.getPending(player);
      if (pending) return pending.options;
      if (!player.getDialogueManager().isActive()) return null;
      await send({ type: 'dialogue_continue', widgetId: (group() << 16) | (group() === 229 ? 4 : 5), childIndex: -1 });
    }
    return null;
  }
  async function choose(option) {
    const options = await menu();
    assert.ok(options, 'a menu opened');
    const at = options.indexOf(option);
    assert.ok(at >= 0, `${option} in ${JSON.stringify(options)}`);
    await send({ type: 'dialogue_continue', widgetId: (219 << 16) | 1, childIndex: at + 1 });
  }
  /** Continues lines until the dialogue ends. */
  async function finish() {
    for (let i = 0; i < 20 && player.getDialogueManager().isActive(); i++) {
      await send({ type: 'dialogue_continue', widgetId: (group() << 16) | (group() === 229 ? 4 : 5), childIndex: -1 });
    }
  }
  return { player, send, choose, text, finish, c, tick };
}

async function talk(f) {
  const op = judge.getCurrentDefinition(f.player).getActions().findIndex((action) => action === 'Talk-to') + 1;
  assert.ok(op > 0);
  await f.send({ type: 'npc_option', index: judge.getIndex(), clickType: op });
  assert.equal(f.player.getDialogueManager().isActive(), true);
}

test('"Sure, I\'ll give it a go." accepts: 200 coins for 10 bronze arrows', async (t) => {
  const f = harness(t);
  const spam = [];
  const sender = f.player.getPacketSender();
  t.mock.method(sender, 'sendTypedMessage', (type, text) => { if (type === core.ChatType.SPAM) spam.push(text); return sender; });
  await talk(f);
  await f.choose("Sure, I'll give it a go.");
  assert.equal(f.text(), "Sure, I'll give it a go.");
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.COINS), 1000, 'nothing paid before the judge names the fee');
  await f.finish();
  // 1003245 tick 130: on "Great! That will be 200 coins then please." continuing, the fee, the arrows and the spam line.
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.COINS), 800);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.BRONZE_ARROW), 10);
  assert.deepEqual(spam, ['You pay the judge and he gives you 10 bronze arrows.']);
});

test('"What are the rules?" and "No thanks." answer as chosen', async (t) => {
  const f = harness(t);
  await talk(f);
  await f.choose('What are the rules?');
  assert.equal(f.text(), 'What are the rules?');
  await f.choose('No thanks.');
  assert.equal(f.text(), 'No thanks.');
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.COINS), 1000, 'nothing paid');
});

test('a full pack whose only bronze arrows are a preset stack is refused before the fee', async (t) => {
  const f = harness(t);
  const inventory = f.player.getInventory();
  const preset = new core.Item(core.ItemIdentifiers.BRONZE_ARROW, 50);
  preset.setMetaValue(core.Item.PRESET_META, true);
  inventory.add(preset, false);
  while (inventory.getFreeSlots() > 0) inventory.add(new core.Item(core.ItemIdentifiers.LOGS, 1), false);
  await talk(f);
  await f.choose("Sure, I'll give it a go.");
  assert.equal(inventory.getAmount(core.ItemIdentifiers.COINS), 1000, 'no fee taken');
  assert.equal(inventory.getAmount(core.ItemIdentifiers.BRONZE_ARROW), 50, 'only the preset stack');
  assert.equal(Session.sessionOf(f.player), null, 'no round started');
});

test('mid-round, lost arrows can be bought back from the judge for a flat 100 coins', async (t) => {
  const f = harness(t);
  const inventory = f.player.getInventory();
  await talk(f);
  await f.choose("Sure, I'll give it a go.");
  await f.finish();
  assert.equal(inventory.getAmount(core.ItemIdentifiers.COINS), 800);
  assert.equal(inventory.getAmount(core.ItemIdentifiers.BRONZE_ARROW), 10);

  // Lose three of the judge's arrows: the buy option appears mid-round.
  inventory.deleteNumber(core.ItemIdentifiers.BRONZE_ARROW, 3);
  await talk(f);
  await f.choose('Can I buy more arrows?');
  assert.equal(inventory.getAmount(core.ItemIdentifiers.COINS), 800, 'nothing paid before the judge names the fee');
  await f.finish();
  assert.equal(inventory.getAmount(core.ItemIdentifiers.COINS), 700, 'flat 100 coins regardless of the three missing');
  assert.equal(inventory.getAmount(core.ItemIdentifiers.BRONZE_ARROW), 10, 'topped back up to a full round');

  // Short of the fee, the judge refuses and nothing changes hands.
  inventory.deleteNumber(core.ItemIdentifiers.BRONZE_ARROW, 4);
  inventory.deleteNumber(core.ItemIdentifiers.COINS, 650);
  await talk(f);
  await f.choose('Can I buy more arrows?');
  await f.finish();
  assert.equal(inventory.getAmount(core.ItemIdentifiers.COINS), 50, 'no fee taken without 100 coins');
  assert.equal(inventory.getAmount(core.ItemIdentifiers.BRONZE_ARROW), 6, 'no arrows handed over');
});

test('replacement purchase then a paid-out round: logout cleanup never collects a preset stack', async (t) => {
  const f = harness(t);
  const inventory = f.player.getInventory();
  await talk(f);
  await f.choose("Sure, I'll give it a go.");
  await f.finish();
  assert.equal(inventory.getAmount(core.ItemIdentifiers.BRONZE_ARROW), 10);

  // Lose every judge arrow, buy the replacements, then add the player's own preset stack.
  const plainSlot = inventory.getItems().findIndex((item) => item?.getId?.() === core.ItemIdentifiers.BRONZE_ARROW);
  inventory.deleteAtSlot(plainSlot, 10);
  assert.equal(Session.buyArrows(f.player), 10);
  const boughtSlot = inventory.getItems().findIndex((item) => item?.getId?.() === core.ItemIdentifiers.BRONZE_ARROW);
  const preset = new core.Item(core.ItemIdentifiers.BRONZE_ARROW, 50);
  preset.setMetaValue(core.Item.PRESET_META, true);
  inventory.add(preset, false);

  // Wear the plain replacements and shoot the round out.
  const equipment = f.player.getEquipment();
  equipment.getItems()[core.Equipment.AMMUNITION_SLOT] = new core.Item(core.ItemIdentifiers.BRONZE_ARROW, 10);
  equipment.refreshItems();
  inventory.deleteAtSlot(boughtSlot, 10);
  Session._test.setAttackRoll(() => 1234);
  for (let i = 0; i < 10; i++) {
    assert.equal(Session.useArrow(f.player), true, `shot ${i + 1}`);
    assert.ok(Session.scoreShotFor(f.player), `shot ${i + 1} lands`);
  }
  Session.claimTickets(f.player);

  PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  const presetTotal = inventory.getItems()
    .filter((item) => item?.getId?.() === core.ItemIdentifiers.BRONZE_ARROW && item.isPresetItem?.())
    .reduce((sum, item) => sum + item.getAmount(), 0);
  assert.equal(presetTotal, 50, 'cleanup after payout preserves the preset stack whole');
});

test('a full pack with a plain bronze arrow stack still starts a round', async (t) => {
  const f = harness(t);
  const inventory = f.player.getInventory();
  inventory.add(new core.Item(core.ItemIdentifiers.BRONZE_ARROW, 5), false);
  while (inventory.getFreeSlots() > 0) inventory.add(new core.Item(core.ItemIdentifiers.LOGS, 1), false);
  await talk(f);
  await f.choose("Sure, I'll give it a go.");
  await f.finish();
  assert.equal(inventory.getAmount(core.ItemIdentifiers.COINS), 800);
  assert.equal(inventory.getAmount(core.ItemIdentifiers.BRONZE_ARROW), 15);
});

function completed(f) {
  const p = f.player, bag = p.getInventory();
  assert.ok(Session.startRound(p));
  bag.deleteNumber(core.ItemIdentifiers.BRONZE_ARROW, 10);
  p.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(core.ItemIdentifiers.BRONZE_ARROW, 10));
  for (let i = 0; i < 10; i++) {
    assert.ok(Session.useArrow(p));
    assert.ok(Session.scoreShotFor(p, () => 0));
  }
}

test('an unaffordable replay ends on the player line and keeps the payout', async t => {
  const f = harness(t), bag = f.player.getInventory();
  completed(f);
  bag.deleteNumber(core.ItemIdentifiers.COINS, 601);
  await talk(f);
  await f.choose("Sure, I'll give it a go.");
  await f.send({ type: 'dialogue_continue', widgetId: (217 << 16) | 5, childIndex: -1 });
  await f.send({ type: 'dialogue_continue', widgetId: (231 << 16) | 5, childIndex: -1 });
  assert.equal(f.text(), "I haven't got the money.");
  await f.send({ type: 'dialogue_continue', widgetId: (217 << 16) | 5, childIndex: -1 });
  assert.equal(f.player.getDialogueManager().isActive(), false);
  assert.equal(bag.getAmount(core.ItemIdentifiers.COINS), 199);
  assert.equal(bag.getAmount(core.ItemIdentifiers.ARCHERY_TICKET), 100);
});

test('a full pack delivers tickets once on the ground before teardown', async t => {
  const f = harness(t), bag = f.player.getInventory();
  completed(f);
  for (let i = 0; i < 28 && bag.getFreeSlots(); i++) bag.add(new core.Item(core.ItemIdentifiers.LOGS), false);
  const round = Session.sessionOf(f.player);
  const drops = () => core.ItemOnGroundManager.ownedBy(f.player.getUsername());
  t.after(() => {
    for (const item of drops()) {
      core.ItemOnGroundManager.deregister(item);
    }
    core.ItemOnGroundManager.process();
  });
  await talk(f);
  assert.equal(round.ticketsAwarded, true);
  assert.equal(Session.claimTickets(f.player), 0);
  Session.endRound(f.player);
  assert.equal(Session.claimTickets(f.player), 0);
  assert.deepEqual(drops().map(i => [i.getItem().getId(), i.getItem().getAmount()]),
    [[core.ItemIdentifiers.ARCHERY_TICKET, 100]]);
});

for (const what of ['entry', 'replacement']) {
  test(what + ' cannot debit a swapped coin stack', async t => {
    const f = harness(t), bag = f.player.getInventory();
    if (what === 'replacement') {
      assert.ok(Session.startRound(f.player));
      bag.deleteNumber(core.ItemIdentifiers.BRONZE_ARROW, 3);
    }
    await talk(f);
    await f.choose(what === 'entry' ? "Sure, I'll give it a go." : 'Can I buy more arrows?');
    const slot = bag.getSlotForItemId(core.ItemIdentifiers.COINS);
    const coins = bag.getItems()[slot].clone();
    bag.getItems()[slot] = coins;
    await f.finish();
    assert.equal(bag.getAmount(core.ItemIdentifiers.COINS), what === 'entry' ? 1000 : 800);
    assert.equal(bag.getAmount(core.ItemIdentifiers.BRONZE_ARROW), what === 'entry' ? 0 : 7);
  });
}

test('a payment line redrawn by Play after another window closed is paid once', async t => {
  const f = harness(t), p = f.player, sender = p.getPacketSender();
  await talk(f);
  await f.choose("Sure, I'll give it a go.");
  const modal = sender.mountSubInterface((161 << 16) | 16, 12, 0);
  sender.closeSubInterfaceMount(modal);
  sender.forgetClosedSubInterfaces();
  p.getDialogueManager().refreshCurrent();
  PM.emitCustomEvent('gameframe:ready', { player: p });
  await f.finish();
  assert.ok(Session.sessionOf(p));
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.COINS), 800);
});

function play(player) {
  player.getPacketSender().forgetClosedSubInterfaces();
  player.getDialogueManager().refreshCurrent();
  PM.emitCustomEvent('gameframe:ready', { player });
}

for (const redraw of [false, true]) {
  test('a movement hold cancels payment' + (redraw ? ' across Play' : ''), async t => {
    const f = harness(t), { player } = f;
    await talk(f);
    await f.choose("Sure, I'll give it a go.");
    require('../plugins/skills/agility/ObstacleRunner.Agility').run({ player }, [{ wait: 2 }]);
    if (redraw) play(player);
    f.tick();
    assert.equal(player.getMovementQueue().isMovementBlocked(), true);
    await f.finish();
    assert.equal(Session.sessionOf(player), null);
    assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.COINS), 1000);
  });
}

const lineReply = { type: 'dialogue_continue', widgetId: (231 << 16) | 5, childIndex: -1 };
for (const [name, packet] of [
  ['text component', { ...lineReply, widgetId: (231 << 16) | 6 }],
  ['indexed Continue', { ...lineReply, childIndex: 4 }],
  ['occupied slot', { type: 'widget_action', groupId: 231, childId: 5, buttonNum: 1, slot: 2 }],
]) {
  test('Judge ignores ' + name + ' and accepts a fresh Continue', async t => {
    const f = harness(t), { player } = f;
    await talk(f);
    await f.choose("Sure, I'll give it a go.");
    await f.send({ type: 'dialogue_continue', widgetId: (217 << 16) | 5, childIndex: -1 });
    play(player);
    const line = player.getDialogueManager().getCurrent();
    await f.send(packet);
    assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.COINS), 1000);
    assert.ok(player.getDialogueManager().getCurrent() === line);
    await f.send({ ...lineReply, childIndex: 65535 });
    assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.COINS), 800);
  });
}

for (const type of ['dialogue_continue', 'widget_action']) {
  test(type + ' from a redrawn Judge line cannot answer a replacement', async t => {
    const f = harness(t), p = f.player, sender = p.getPacketSender();
    await talk(f);
    sender.forgetClosedSubInterfaces();
    p.getDialogueManager().refreshCurrent();
    PM.emitCustomEvent('gameframe:ready', { player: p });
    await f.c.dispatch([type === 'dialogue_continue' ? lineReply : {
      type, groupId: 231, childId: 5, buttonNum: 1, slot: -1,
    }]);
    const replacement = new core.NpcDialogue(0, JUDGE, 'Another question.');
    p.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(replacement));
    f.tick();
    assert.ok(p.getDialogueManager().getCurrent() === replacement);
    await f.send(lineReply);
    assert.equal(p.getDialogueManager().isActive(), false);
  });
}

test('contradictory line fields cannot answer a fee offer, and the Inventory tab stays usable', async t => {
  const f = harness(t);
  await talk(f);
  const line = f.text();
  await f.send({ type: 'widget_action', groupId: 161, childId: 62, buttonNum: 1, slot: 0 });
  assert.equal(f.text(), line);
  for (const widgetId of [(217 << 16) | 5, (231 << 16) | 6]) {
    await f.send({ type: 'widget_action', groupId: 231, childId: 5, buttonNum: 1, slot: -1, widgetId });
    assert.equal(f.text(), line);
  }
  await f.choose("Sure, I'll give it a go.");
  await f.finish();
  assert.ok(Session.sessionOf(f.player));
});

for (const type of ['dialogue_continue', 'widget_action']) {
  test(type + ' leaves a replacement native option to core', async t => {
    const f = harness(t), p = f.player;
    await talk(f);
    await f.send(lineReply);
    assert.equal(p.getPacketSender().getChatboxGroupId(), 219);
    const widgetId = (219 << 16) | 1;
    const reply = type === 'dialogue_continue' ? { type, widgetId, childIndex: 1 }
      : { type, widgetId, groupId: 219, childId: 1, buttonNum: 1, slot: 1 };
    await f.c.dispatch([reply]);
    let calls = 0;
    const menu = new core.OptionDialogue(0, { executeOption() { calls++; } }, 'First', 'Second');
    p.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(menu));
    f.tick();
    assert.equal(calls, 0);
    assert.ok(p.getDialogueManager().getCurrent() === menu);
    await f.send({ ...reply });
    assert.equal(calls, 1);
  });
}

// The client's own frames: the windows a player can open beside a talk, IF_CLOSE, and RESUME_PAUSEBUTTON.
const WINDOWS = [
  ['All Settings', '1700740020ffffffff', 134],
  ['equipment stats', '5b01830001ffffffff01', 84],
  ['items kept on death', '5b01830005ffffffff01', 4],
  ['XP drops setup', '1900a00006ffffffff', 137],
];
const CLOSE = '37';
const LINE = { 217: '3eff7f00d90005', 231: '3eff7f00e70005', 219: '3e008100db0001' }; // Continue, or the first option
const frames = async (f, ...hex) => {
  await f.c.dispatch(hex.flatMap((frame) => decodeClientPackets(Buffer.from(frame, 'hex'))));
  for (let i = 0; i < 3; i++) f.tick();
};
const held = ({ player }) => {
  const bag = player.getInventory(), ids = core.ItemIdentifiers;
  return [bag.getAmount(ids.COINS), bag.getAmount(ids.BRONZE_ARROW), bag.getAmount(ids.ARCHERY_TICKET)];
};
/** The Judge's four boxes: his greeting, the menu, the player's line and the fee. */
const STEPS = [231, 219, 217, 231];
const TALKS = [
  ['the entry fee', () => {}, [1000, 0, 0], [800, 10, 0]],
  ['a replay and its tickets', completed, [800, 0, 100], [600, 10, 100]],
  ['replacement arrows', (f) => {
    assert.ok(Session.startRound(f.player));
    f.player.getInventory().deleteNumber(core.ItemIdentifiers.BRONZE_ARROW, 3);
  }, [800, 7, 0], [700, 10, 0]],
];

for (const [window, hex, id] of WINDOWS) {
  for (const [what, prepare, unpaid, paid] of TALKS) {
    test(`${what}: once, with ${window} opened before the talk or at any step`, async t => {
      for (let at = -1; at < STEPS.length; at++) {
        const f = harness(t);
        prepare(f);
        if (at < 0) await frames(f, hex);
        await talk(f);
        for (const [step, group] of STEPS.entries()) {
          if (step === at) {
            await frames(f, hex);
            assert.equal(f.player.getInterfaceId(), id);
          }
          assert.equal(f.player.getPacketSender().getChatboxGroupId(), group, `opened at ${at}, step ${step}`);
          assert.deepEqual(held(f), unpaid);
          await frames(f, LINE[group], ...(step === 3 ? [LINE[group]] : [])); // The last Continue twice in one tick.
        }
        assert.deepEqual(held(f), paid, `opened at ${at}`);
        assert.equal(f.player.getDialogueManager().isActive(), false);
        assert.equal(f.player.getInterfaceId(), -1, 'the answer closes the window too');
        await frames(f, LINE[231]);
        assert.deepEqual(held(f), paid, 'a stale Continue');
      }
    });
  }

  test(`the Judge answers with ${window} already open, and closing it ends the talk unpaid`, async t => {
    const f = harness(t);
    await frames(f, hex);
    assert.equal(f.player.getInterfaceId(), id);
    await talk(f);
    await frames(f, LINE[231]);
    await frames(f, LINE[219]);
    await frames(f, LINE[217]);
    await frames(f, hex, CLOSE, LINE[231]);
    assert.equal(f.player.getDialogueManager().isActive(), false);
    await frames(f, LINE[231]);
    assert.deepEqual(held(f), [1000, 0, 0]);
  });

  test(`a Continue for the fee cannot pay from another chatbox opened with ${window}`, async t => {
    const f = harness(t), p = f.player;
    await talk(f);
    for (const group of [231, 219, 217]) await frames(f, LINE[group]);
    await frames(f, hex);
    assert.equal(p.getInterfaceId(), id);
    assert.equal(f.text(), 'Great! That will be 200 coins then please.');
    const other = new core.NpcDialogue(0, JUDGE, 'Another question.');
    p.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(other));
    await frames(f, LINE[231]);
    assert.deepEqual(held(f), [1000, 0, 0]);
    assert.equal(Session.sessionOf(p), null);
  });
}

for (const [what, interrupt] of [
  ['a teleport', (p) => p.moveTo(p.getLocation().clone())],
  ['a forced move', (p) => { p.setForceMovement({}); p.setForceMovement(null); }],
  ['death', (p) => p.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 0)],
  ['an amount prompt', (p) => p.setEnteredAmountAction({ execute() {} })],
]) {
  test(what + ' still ends the fee offer with a window open', async t => {
    const f = harness(t);
    await talk(f);
    for (const group of [231, 219, 217]) await frames(f, LINE[group]);
    await frames(f, WINDOWS[1][1]);
    assert.equal(f.text(), 'Great! That will be 200 coins then please.');
    interrupt(f.player);
    await frames(f, LINE[231]);
    assert.deepEqual(held(f), [1000, 0, 0]);
    assert.equal(Session.sessionOf(f.player), null);
  });
}

for (const what of ['entry', 'replacement']) for (const line of [1, 2]) for (const [name, other] of Object.entries({
  'dragged to a free slot': null, 'dragged onto another item': 'target', 'under another item dragged onto them': 'source',
})) {
  test(`coins ${name} on line ${line} still pay the ${what} fee, once`, async t => {
    const f = harness(t), bag = f.player.getInventory(), { COINS, BRONZE_ARROW, TINDERBOX } = core.ItemIdentifiers;
    if (what === 'replacement') {
      assert.ok(Session.startRound(f.player));
      bag.deleteNumber(BRONZE_ARROW, 3);
    }
    bag.setItem(9, new core.Item(TINDERBOX, 1));
    await talk(f);
    await f.choose(what === 'entry' ? "Sure, I'll give it a go." : 'Can I buy more arrows?');
    if (line === 2) await f.send({ type: 'dialogue_continue', widgetId: (f.player.getPacketSender().getChatboxGroupId() << 16) | 5, childIndex: -1 });
    const coins = bag.getSlotForItemId(COINS);
    const [from, to] = other === 'source' ? [9, coins] : [coins, other ? 9 : 20];
    const item = bag.getItems()[from];
    // INVENTORY_MOVE, as the client sends it.
    await f.send(decodeClientPackets(Buffer.from([242, 0, from, 0, to]))[0]);
    assert.ok(bag.getItems()[to] === item, 'the item moved');
    assert.equal(f.player.getDialogueManager().isActive(), true);
    await f.finish();
    assert.equal(bag.getAmount(COINS), what === 'entry' ? 800 : 700);
    assert.equal(bag.getAmount(BRONZE_ARROW), 10);
    assert.equal(bag.getAmount(TINDERBOX), 1);
  });
}

// Several Continues in one tick were all clicked on the line then shown. Each goes on by one line while the box stays of
// that kind: 1003245 has two on 231:5 at tick 57, and both following lines come on that tick.
const round = (then = () => {}) => (f) => { assert.ok(Session.startRound(f.player)); then(f.player.getInventory(), core.ItemIdentifiers); };
const poor = (f) => f.player.getInventory().deleteNumber(core.ItemIdentifiers.COINS, 950);
const GO = "Sure, I'll give it a go.", RULES = 'What are the rules?', MORE = 'Can I buy more arrows?';
const EVERY_TALK = [
  ['too low a level', (f) => f.player.getSkillManager().setCurrentLevel(core.Skill.RANGED, 39), []],
  ['the first greeting', () => {}, []],
  ['a later greeting', (f) => Session.markPlayed(f.player), []],
  ['the entry fee', () => {}, [GO]],
  ['too few coins to enter', poor, [GO]],
  ['a refusal', () => {}, ['No thanks.']],
  ['the rules', () => {}, [RULES]],
  ['the entry fee after the rules', () => {}, [RULES, GO]],
  ['a refusal after the rules', () => {}, [RULES, 'No thanks.']],
  ['the greeting in a round', round(), []],
  ['the rules in a round', round(), ['Yes please.']],
  ['no rules in a round', round(), ["No thanks, I've got it."]],
  ['the score', round(), ['How am I doing so far?']],
  ['replacement arrows', round((bag, ids) => bag.deleteNumber(ids.BRONZE_ARROW, 3)), [MORE]],
  ['too few coins for arrows', round((bag, ids) => { bag.deleteNumber(ids.BRONZE_ARROW, 3); bag.deleteNumber(ids.COINS, 750); }), [MORE]],
  ['the finished round', completed, []],
  ['a replay', completed, [GO]],
  ['too few coins for a replay', (f) => { completed(f); f.player.getInventory().deleteNumber(core.ItemIdentifiers.COINS, 750); }, [GO]],
  ['no replay', completed, ['No thanks.']],
];
const shown = (f) => ({ group: f.player.getDialogueManager().isActive() ? f.player.getPacketSender().getChatboxGroupId() : -1, text: f.text(), held: held(f) });

for (const [what, prepare, picks] of EVERY_TALK) {
  test(`two or three Continues in one tick, at every line: ${what}`, async t => {
    const open = async () => {
      const f = harness(t);
      prepare(f);
      await talk(f);
      for (const pick of picks) await f.choose(pick);
      return f;
    };
    const f = await open(), boxes = [shown(f)];
    while (LINE[boxes.at(-1).group] && boxes.at(-1).group !== 219) {
      await frames(f, LINE[boxes.at(-1).group]);
      boxes.push(shown(f));
    }
    for (let at = 0; at < boxes.length - 1; at++) for (const clicks of [2, 3]) {
      const g = await open(), { group } = boxes[at];
      for (let i = 0; i < at; i++) await frames(g, LINE[boxes[i].group]);
      assert.deepEqual(shown(g), boxes[at]);
      let to = at;
      while (to < at + clicks && boxes[to].group === group) to++;
      await frames(g, ...Array(clicks).fill(LINE[group]));
      assert.deepEqual(shown(g), boxes[to], `${clicks} at line ${at + 1}`);
    }
  });
}

test('two Continues on "The rules are very simple:" end on the line about the tickets', async t => {
  const f = harness(t);
  await talk(f);
  await f.choose(RULES);
  await frames(f, LINE[217]);
  assert.equal(f.text(), 'The rules are very simple:');
  await frames(f, LINE[231], LINE[231]);
  assert.match(f.text(), /^The tickets can be exchanged for goods from our stores\./);
});

test('Continues from one talk do not go on with the next one or with another box', async t => {
  const queue = (f, ...hex) => f.c.dispatch(hex.flatMap((frame) => decodeClientPackets(Buffer.from(frame, 'hex'))));
  const Judge = require('../plugins/minigames/archerycompetition/Judge.ArcheryCompetition');
  for (const replace of ['talk', 'box']) {
    const f = harness(t), manager = f.player.getDialogueManager();
    await talk(f);
    await f.choose(RULES);
    await frames(f, LINE[217], LINE[231]);
    await frames(f, LINE[231]); // Two boxes of this talk have been up in 231.
    await queue(f, LINE[231], LINE[231]);
    if (replace === 'talk') Judge._test.accept(f.player), manager.advance();
    else manager.startDialogues(new core.DialogueChainBuilder().add(new core.NpcDialogue(0, JUDGE, 'Another question.')));
    const text = f.text();
    for (let i = 0; i < 3; i++) f.tick();
    assert.equal(f.text(), text);
    assert.deepEqual(held(f), [1000, 0, 0]);
  }
});

for (const what of ['entry', 'replacement']) {
  const prepare = (f, plain) => {
    const bag = f.player.getInventory(), { COINS, BRONZE_ARROW } = core.ItemIdentifiers;
    if (what === 'replacement') {
      assert.ok(Session.startRound(f.player));
      bag.deleteNumber(BRONZE_ARROW, 3);
    }
    const preset = new core.Item(COINS, 1000);
    preset.setMetaValue(core.Item.PRESET_META, true);
    bag.setItem(bag.getSlotForItemId(COINS), preset);
    if (plain) bag.setItem(9, new core.Item(COINS, plain));
    return () => [preset.getAmount(), bag.getItems()[9].getId() === COINS ? bag.getItems()[9].getAmount() : 0, bag.getAmount(BRONZE_ARROW)];
  };
  const fee = what === 'entry' ? 200 : 100, before = what === 'entry' ? 0 : 7;

  test(`the ${what} fee comes from the plain coins behind a preset stack`, async t => {
    const f = harness(t), now = prepare(f, 500);
    await talk(f);
    await f.choose(what === 'entry' ? GO : MORE);
    await f.finish();
    assert.deepEqual(now(), [1000, 500 - fee, 10]);
  });

  test(`a player short of plain coins for the ${what} fee is told so`, async t => {
    for (const plain of [0, fee - 1]) {
      const f = harness(t), now = prepare(f, plain);
      await talk(f);
      await f.choose(what === 'entry' ? GO : MORE);
      await frames(f, LINE[217]);
      await frames(f, LINE[231]);
      assert.equal(f.text(), "Oops, I don't have enough coins on me...");
      await f.finish();
      assert.deepEqual(now(), [1000, plain, before]);
    }
  });
}
