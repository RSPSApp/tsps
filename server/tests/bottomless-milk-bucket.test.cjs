// From server/: node --test tests/bottomless-milk-bucket.test.cjs (after yarn build).
//
// The bottomless milk bucket against the Wiki (Bottomless milk bucket, its Transcript) and the
// rsprox.com recordings c5a8b14a8630465fb7eff1c279d8d404 (C) and 87d9e9d39b924716ac9dd6639105c82f
// (D): Check, Fill (count, warning, texts, sounds), Empty, milk (noted too) and chocolate dust on
// it, dairy cows filling it two ticks after the op and then every 7 (6 with the cowbell amulet), and quests taking one use (Gertrude's Cat, Cook's
// Assistant, Skippy). A real Player, Inventory and DialogueManager, driven by the plugins' hooks.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { OptionDialogue } = require('../dist/game/model/dialogues/entries/impl/OptionDialogue');
const core = PluginManager.getCoreApi();
const I = core.ItemIdentifiers;

const FILLED = I.BOTTOMLESS_MILK_BUCKET;
const EMPTY = I.BOTTOMLESS_MILK_BUCKET_EMPTY_;
const hooks = { actions: {}, onItem: [], onObject: [], events: {}, tasks: [] };

function fakeApi() {
  return new Proxy({
    core: { ...core, TaskManager: { submit: (task) => hooks.tasks.push(task) } },
    getTaskManager: () => ({ submit: (task) => hooks.tasks.push(task) }),
    onServerStartup: (fn) => fn(),
    onItemAction: (name, actions) => { hooks.actions[name] = { ...hooks.actions[name], ...actions }; },
    onItemOnItem: (a, b, handler) => hooks.onItem.push({ a, b, handler }),
    onItemOnObject: (item, object, handler) => hooks.onObject.push({ item, object, handler }),
    onCustomEvent: (name, fn) => (hooks.events[name] ??= []).push(fn),
    emitCustomEvent: (name, event) => { for (const fn of hooks.events[name] ?? []) fn(event); },
  }, { get: (target, key) => target[key] ?? (() => {}) });
}

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  const api = fakeApi();
  require('../plugins/items/BottomlessMilkBucket.plugin').register(api);
  require('../plugins/objects/DairyCow.plugin').register(api);
});

let index = 2900;
function player() {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(index++);
  p.setUsername(`milk${index}`);
  p.setLocation(new core.Location(3254, 3270, 0));
  p.messages = [];
  p.sendMessage = (text) => p.messages.push(text);
  p.sounds = [];
  p.prompts = [];
  p.spam = [];
  const sender = p.getPacketSender();
  sender.sendSoundEffect = (id) => { p.sounds.push(id); return sender; };
  sender.sendEnterAmountPrompt = (title) => { p.prompts.push(title); return sender; };
  sender.sendTypedMessage = (_type, text) => { p.spam.push(text); return sender; };
  p.setRegistered(true);
  return p;
}

const slotOf = (p, id) => p.getInventory().getItems().findIndex((item) => item?.getId() === id);
const bucketIn = (p) => p.getInventory().getItems().find((item) => item && (item.getId() === FILLED || item.getId() === EMPTY));
const uses = (p) => bucketIn(p)?.getMetaValue('bottomless-milk')?.uses ?? 0;
const box = (p) => p.getDialogueManager().getCurrent()?.getText?.();
const boxItem = (p) => p.getDialogueManager().getCurrent().getItemId();
const NOTED_MILK = I.BUCKET_OF_MILK + 1;
const NOTED_BUCKET = I.BUCKET + 1;

function give(p, id, amount = 1) {
  for (let i = 0; i < amount; i++) p.getInventory().add(new core.Item(id, 1), false);
}

function action(p, option) {
  const item = bucketIn(p);
  hooks.actions[item.getDefinition().getName()][option]({ player: p, item, itemId: item.getId(), slot: slotOf(p, item.getId()) });
}

function use(p, usedId, withId) {
  const usedSlot = slotOf(p, usedId);
  const withSlot = slotOf(p, withId);
  const event = {
    player: p, handled: false,
    usedItem: p.getInventory().forSlot(usedSlot), usedItemId: usedId, usedItemSlot: usedSlot,
    usedWithItem: p.getInventory().forSlot(withSlot), usedWithItemId: withId, usedWithItemSlot: withSlot,
  };
  const names = [event.usedItem.getDefinition().getName(), event.usedWithItem.getDefinition().getName()];
  for (const hook of hooks.onItem) {
    if (event.handled) break;
    if ((names[0] === hook.a && names[1] === hook.b) || (names[0] === hook.b && names[1] === hook.a)) hook.handler(event);
  }
  return event;
}

/** The client's option resume: one-based child index on the options widget. */
function choose(p, option) {
  assert.ok(p.getDialogueManager().getCurrent() instanceof OptionDialogue, 'an option dialogue is open');
  assert.equal(p.getDialogueManager().handleResume(OptionDialogue.OPTIONS_WIDGET_ID, option), true);
}

const advance = (p) => p.getDialogueManager().advance();

test('Check on the empty bucket, then Fill: the warning, Yes, one bucket poured, a bucket back', () => {
  const p = player();
  give(p, EMPTY);
  action(p, 'Check');
  assert.equal(box(p), 'Your milk bucket is currently empty.');
  action(p, 'Fill');
  assert.equal(p.messages.at(-1), "You don't have any milk to fill your bottomless milk bucket with.");
  give(p, I.BUCKET_OF_MILK);
  action(p, 'Fill');
  assert.deepEqual(p.prompts, [], 'a single bucket asks no amount');
  assert.match(box(p), /ALL<\/col> remaining milk inside it will be <col=7f0000>LOST/);
  assert.equal(boxItem(p), EMPTY, 'C t188: the warning shows the empty bucket');
  advance(p);
  assert.equal(p.getDialogueManager().getCurrent().getTitle(), 'Do you wish to proceed?');
  choose(p, 1);
  assert.equal(bucketIn(p).getId(), FILLED);
  assert.equal(uses(p), 1);
  assert.equal(p.getInventory().getAmount(I.BUCKET_OF_MILK), 0);
  assert.equal(p.getInventory().getAmount(I.BUCKET), 1);
  assert.equal(box(p), 'You fill your bottomless milk bucket with a single bucket of regular milk. Your bottomless milk bucket now contains a total of 1 uses.');
  action(p, 'Check');
  assert.equal(box(p), 'Your bottomless milk bucket is currently holding one use of regular milk.');
  assert.deepEqual(p.sounds, [2401], 'C t193');
});

test('several buckets into an empty one: how much first, then the warning (C t911-919)', () => {
  const p = player();
  give(p, EMPTY);
  give(p, I.HAMMER);
  give(p, I.CHOCOLATEY_MILK, 2);
  p.getInventory().deleteNumber(I.HAMMER, 1); // a free slot before the milk
  use(p, I.CHOCOLATEY_MILK, EMPTY);
  assert.deepEqual(p.prompts, ['How much milk would you like to fill the bucket with? (1 - 2)']);
  assert.equal(p.getDialogueManager().getCurrent(), undefined, 'no warning yet');
  p.getEnteredAmountAction().execute(2);
  assert.match(box(p), /^If this bucket is emptied later/);
  assert.equal(uses(p), 0, 'nothing poured before Yes');
  advance(p);
  choose(p, 1);
  assert.equal(uses(p), 2);
  assert.equal(box(p), 'You fill your bottomless milk bucket with 2 buckets of chocolatey milk. Your bottomless milk bucket now contains a total of 2 uses.');
  assert.equal(boxItem(p), FILLED);
  assert.deepEqual([2, 3].map((slot) => p.getInventory().forSlot(slot).getId()), [I.BUCKET, I.BUCKET], "the empties are in the milk's slots");
  assert.deepEqual(p.sounds, [2401]);
});

test('No on the warning pours nothing; a filled bucket asks how much without the warning', () => {
  const p = player();
  give(p, EMPTY);
  give(p, I.BUCKET_OF_MILK, 3);
  use(p, I.BUCKET_OF_MILK, EMPTY);
  p.getEnteredAmountAction().execute(3);
  advance(p);
  choose(p, 2);
  assert.equal(bucketIn(p).getId(), EMPTY);
  assert.equal(p.getInventory().getAmount(I.BUCKET_OF_MILK), 3);
  assert.deepEqual(p.sounds, []);
  bucketIn(p).setId(FILLED).setMetaValue('bottomless-milk', { uses: 5, type: I.BUCKET_OF_MILK });
  assert.equal(use(p, I.BUCKET_OF_MILK, FILLED).handled, true);
  p.getEnteredAmountAction().execute(0);
  assert.equal(uses(p), 5, 'none pours nothing');
  use(p, I.BUCKET_OF_MILK, FILLED);
  p.getEnteredAmountAction().execute(2);
  assert.equal(uses(p), 7);
  assert.equal(p.getInventory().getAmount(I.BUCKET_OF_MILK), 1);
  assert.equal(p.getInventory().getAmount(I.BUCKET), 2);
  assert.equal(box(p), 'You fill your bottomless milk bucket with 2 buckets of regular milk. Your bottomless milk bucket now contains a total of 7 uses.');
});

test('noted milk used on it pours, and gives noted empty buckets back in its slot (D t1581-1603)', () => {
  const p = player();
  give(p, EMPTY);
  give(p, I.HAMMER);
  p.getInventory().addItem(new core.Item(NOTED_MILK, 10));
  p.getInventory().deleteNumber(I.HAMMER, 1);
  use(p, NOTED_MILK, EMPTY);
  assert.deepEqual(p.prompts, ['How much milk would you like to fill the bucket with? (1 - 10)']);
  p.getEnteredAmountAction().execute(10);
  advance(p);
  choose(p, 1);
  assert.equal(p.messages.at(-1), 'As you deposit noted buckets of milk into your bottomless milk bucket, you mysteriously receive noted empty buckets back.');
  assert.equal(box(p), 'You fill your bottomless milk bucket with 10 buckets of regular milk. Your bottomless milk bucket now contains a total of 10 uses.');
  assert.equal(p.getInventory().getAmount(NOTED_MILK), 0);
  assert.equal(p.getInventory().forSlot(2).getId(), NOTED_BUCKET);
  assert.equal(p.getInventory().forSlot(2).getAmount(), 10);
  assert.deepEqual(p.sounds, [2401]);
});

test('part of a noted stack needs a slot for the noted empty buckets', () => {
  const p = player();
  give(p, FILLED);
  bucketIn(p).setMetaValue('bottomless-milk', { uses: 5, type: I.BUCKET_OF_MILK });
  p.getInventory().addItem(new core.Item(NOTED_MILK, 10));
  give(p, I.HAMMER, 26);
  use(p, NOTED_MILK, FILLED);
  p.getEnteredAmountAction().execute(4);
  assert.equal(uses(p), 5);
  assert.equal(p.getInventory().getAmount(NOTED_MILK), 10, 'nothing is lost');
  p.getInventory().deleteNumber(I.HAMMER, 1);
  use(p, NOTED_MILK, FILLED);
  p.getEnteredAmountAction().execute(4);
  assert.equal(uses(p), 9);
  assert.equal(p.getInventory().getAmount(NOTED_MILK), 6);
  assert.equal(p.getInventory().getAmount(NOTED_BUCKET), 4);
});

test('one kind at a time, 10,000 at most', () => {
  const p = player();
  give(p, FILLED);
  bucketIn(p).setMetaValue('bottomless-milk', { uses: 4, type: I.BUCKET_OF_MILK });
  for (const [id, name] of [[I.CHOCOLATEY_MILK, 'chocolatey milk'], [I.MILKY_MIXTURE, 'milky mixture'], [I.HANGOVER_CURE, 'hangover cure']]) {
    give(p, id);
    use(p, id, FILLED);
    assert.equal(p.messages.at(-1), `Your bottomless milk bucket already contains a different type of milk. You cannot fill it with ${name}.`, 'C t429, t712, t900');
  }
  action(p, 'Fill');
  assert.equal(p.messages.at(-1), "You don't have any more of this type of milk to fill it with.", 'C t559-560');
  assert.equal(uses(p), 4);
  bucketIn(p).setMetaValue('bottomless-milk', { uses: 9998, type: I.BUCKET_OF_MILK });
  give(p, I.BUCKET_OF_MILK, 4);
  action(p, 'Fill');
  p.getEnteredAmountAction().execute(4);
  assert.equal(uses(p), 10000);
  assert.equal(p.getInventory().getAmount(I.BUCKET_OF_MILK), 2);
  action(p, 'Fill');
  assert.equal(p.messages.at(-1), 'Your bottomless milk bucket is... full.');
  assert.equal(uses(p), 10000);
});

test('Empty: the discard warning, the acknowledgement, and the bucket is empty again', () => {
  const p = player();
  give(p, FILLED);
  bucketIn(p).setMetaValue('bottomless-milk', { uses: 12, type: I.MILKY_MIXTURE });
  action(p, 'Check');
  assert.equal(box(p), 'Your bottomless milk bucket is currently holding 12 uses of creamy milk.');
  action(p, 'Empty');
  assert.equal(boxItem(p), FILLED);
  advance(p);
  assert.equal(p.getDialogueManager().getCurrent().getTitle(), 'Proceed to discard the contents?');
  assert.deepEqual(p.getDialogueManager().getCurrent().getOptions(), ["Yes - I acknowledge I'll lose all milk within the bucket.", "No - don't proceed."]);
  choose(p, 1);
  assert.equal(bucketIn(p).getId(), EMPTY);
  assert.equal(bucketIn(p).getMetaValue('bottomless-milk'), undefined);
  assert.equal(box(p), 'You discard the contents of your bottomless milk bucket.');
  assert.equal(boxItem(p), EMPTY);
  assert.deepEqual(p.sounds, [4951], 'C t907');
});

test('unnoted chocolate dust on regular milk makes one chocolatey milk for one use', () => {
  const p = player();
  give(p, FILLED);
  bucketIn(p).setMetaValue('bottomless-milk', { uses: 1, type: I.BUCKET_OF_MILK });
  give(p, I.CHOCOLATE_DUST);
  assert.equal(use(p, I.CHOCOLATE_DUST, FILLED).handled, true);
  assert.equal(p.getInventory().getAmount(I.CHOCOLATEY_MILK), 1);
  assert.equal(p.getInventory().getAmount(I.CHOCOLATE_DUST), 0);
  assert.equal(bucketIn(p).getId(), EMPTY, 'the last use empties it');
});

/** Starts milking; the returned function runs `ticks` ticks of whatever task is under way. */
function milkCow(p) {
  hooks.tasks.length = 0;
  hooks.onObject.find((h) => h.item === 'Bottomless milk bucket (empty)' && h.object === 'Dairy cow').handler({ player: p });
  for (const task of hooks.tasks) task.setRunning(true); // as TaskManager.submit does
  return (ticks) => {
    for (let tick = 0; tick < ticks; tick++) {
      const task = hooks.tasks.at(-1);
      if (!task?.isRunning()) return;
      task.tick();
      if (hooks.tasks.at(-1) !== task) hooks.tasks.at(-1).setRunning(true);
    }
  };
}

test('a dairy cow fills it two ticks after the op, then every 7 (D t1769, 1771, 1778), 6 with the cowbell amulet, until full', () => {
  const p = player();
  const anims = [];
  p.performAnimation = (animation) => anims.push(animation.getId());
  give(p, EMPTY);
  const run = milkCow(p);
  run(1);
  assert.equal(uses(p), 0);
  assert.deepEqual(anims, [], 'nothing on the click itself');
  run(1);
  assert.equal(uses(p), 1);
  run(6);
  assert.equal(uses(p), 1);
  run(1);
  assert.equal(uses(p), 2);
  assert.deepEqual(anims, [2305, 2305]);
  assert.deepEqual(p.sounds, [372, 372]);
  assert.deepEqual(p.spam, ['You milk the cow.', 'You milk the cow.']);
  assert.equal(bucketIn(p).getMetaValue('bottomless-milk').type, I.BUCKET_OF_MILK);

  const fast = player();
  give(fast, EMPTY);
  fast.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(I.COWBELL_AMULET, 1));
  const quick = milkCow(fast);
  quick(8);
  assert.equal(uses(fast), 2, 'two ticks, then six with the cowbell');

  bucketIn(p).setMetaValue('bottomless-milk', { uses: 9999, type: I.BUCKET_OF_MILK });
  milkCow(p)(20);
  assert.equal(uses(p), 10000);
  assert.deepEqual(p.messages, ['Your bottomless milk bucket, surprisingly, is full.']);
  assert.equal(hooks.tasks.length, 1, 'no further fill is queued');
  milkCow(p);
  assert.equal(p.messages.length, 2);
  assert.equal(hooks.tasks.length, 0);
});

test('moving away stops the milking', () => {
  const p = player();
  give(p, EMPTY);
  const run = milkCow(p);
  run(2);
  p.setLocation(new core.Location(3255, 3270, 0));
  run(14);
  assert.equal(uses(p), 1);
});

test('an inventory item action stops the milking, as it stops a chop or mining (player:interaction-cleared)', () => {
  const p = player();
  give(p, EMPTY);
  const run = milkCow(p);
  run(2);
  assert.equal(uses(p), 1);
  for (const fn of hooks.events['player:interaction-cleared'] ?? []) fn({ player: p });
  run(14);
  assert.equal(uses(p), 1, 'no more milk once interrupted');
});

test('quests take one use: holds/spend events, Gertrude\'s Cat on Fluffs', () => {
  const p = player();
  give(p, FILLED);
  bucketIn(p).setMetaValue('bottomless-milk', { uses: 2, type: I.BUCKET_OF_MILK });
  const holds = { player: p, type: I.BUCKET_OF_MILK, holds: false };
  hooks.events['bottomless-milk:holds'][0](holds);
  assert.equal(holds.holds, true);
  assert.equal(holds.uses, 2, 'and how many uses');
  const named = (item) => { const event = { player: p, type: I.BUCKET_OF_MILK, item, holds: false }; hooks.events['bottomless-milk:holds'][0](event); return [event.holds, event.uses]; };
  assert.deepEqual([named(bucketIn(p)), named({})], [[true, 2], [false, undefined]], 'a named bucket is counted alone');
  const cure = { player: p, type: I.HANGOVER_CURE, holds: false };
  hooks.events['bottomless-milk:holds'][0](cure);
  assert.equal(cure.holds, false, 'regular milk is not a hangover cure');

  // Gertrude's Cat, with the quest's real item-on-NPC handler.
  const quests = {};
  const stages = new Map([[p, 2]]); // STAGE_PAID_BOY
  const api = fakeApi();
  api.onItemOnNpc = (fn) => { quests.onNpc = fn; };
  const register = require('../plugins/quests/QuestRuntime');
  const original = register.registerQuest;
  register.registerQuest = (_api, def) => ({ ...def, getStage: (pl) => stages.get(pl) ?? 0, setStage: (pl, s) => stages.set(pl, s) });
  try {
    require('../plugins/quests/quests/GertrudesCat.Quest')(api);
  } finally {
    register.registerQuest = original;
  }
  const fluffs = core.NpcIdentifiers.GERTRUDES_CAT_2;
  const event = { player: p, npcId: fluffs, target: { getId: () => fluffs }, item: bucketIn(p), itemId: FILLED, slot: slotOf(p, FILLED), handled: false };
  const queued = hooks.tasks.length;
  quests.onNpc(event);
  assert.equal(event.handled, true);
  assert.equal(uses(p), 1, 'one use, not the whole bucket');
  // Live sends no message and moves the stage a tick later (Gertrude's Cat capture, ticks 449-450).
  for (const task of hooks.tasks.splice(queued)) task.execute();
  assert.equal(p.messages.length, 0);
  assert.equal(stages.get(p), 3);
  assert.equal(p.getInventory().getAmount(I.BUCKET), 0, 'no empty bucket comes back');
});

test('the uses and the kind survive a real save into a fresh player (PlayerSave.fromPlayer -> applyToPlayer)', () => {
  const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
  const p = player();
  give(p, FILLED);
  bucketIn(p).setMetaValue('bottomless-milk', { uses: 321, type: I.HANGOVER_CURE });
  const saved = PlayerSave.fromPlayer(p);
  const fresh = player();
  saved.applyToPlayer(fresh);
  assert.equal(bucketIn(fresh).getId(), FILLED);
  assert.deepEqual(bucketIn(fresh).getMetaValue('bottomless-milk'), { uses: 321, type: I.HANGOVER_CURE });
  action(fresh, 'Check');
  assert.equal(box(fresh), 'Your bottomless milk bucket is currently holding 321 uses of hangover cure.');
});

test("Cook's Assistant: a bucket of regular milk counts as the milk, and the hand-in takes one use", () => {
  const p = player();
  give(p, FILLED);
  bucketIn(p).setMetaValue('bottomless-milk', { uses: 3, type: I.BUCKET_OF_MILK });
  const api = fakeApi();
  let condition;
  api.onNpcDialogueCondition = (fn) => { condition = fn; };
  const register = require('../plugins/quests/QuestRuntime');
  const original = register.registerQuest;
  register.registerQuest = (_api, def) => ({ ...def, getStage: () => 1, setStage: () => {} });
  try {
    require('../plugins/quests/quests/CooksAssistant.Quest')(api);
  } finally {
    register.registerQuest = original;
  }
  const cook = core.NpcIdentifiers.COOK_7;
  assert.equal(condition({ npcId: cook, player: p, text: 'If the player has the ingredients:' }), true);
  const line = { npcId: cook, player: p, text: "Here's a bucket of milk." };
  const handlers = hooks.events['npc-dialogue:line'];
  handlers[handlers.length - 1](line);
  assert.equal(line.skip, undefined, 'the milk line is said');
  // Live takes it on the tick the line opens (rsprox 105335 tick 2452).
  line.before();
  assert.equal(uses(p), 2);
  assert.equal(p.getAttribute('cooks-assistant:delivered-ingredients') & 1, 1, 'the milk is delivered');
});
