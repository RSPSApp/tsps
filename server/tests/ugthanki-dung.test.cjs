// Run after `yarn build`: node --test tests/ugthanki-dung.test.cjs
// Issue #7934: Ugthanki dung at any quest state. The kebab seller's free sauce (Wiki: Red hot sauce),
// the trough's pile (capture 328: loc 6257 stays 100 ticks after the last drop), the bucket and the
// Pick-up refusals (Wiki: Ugthanki dung), and the Camulet camels (Wiki: Al the Camel, 100-tick
// rest, 25-tick pile; My Arm's Big Adventure halfway, never during The Feud). Real plugins and a
// real Player; quest stages are answered through the quest events the plugin asks.
process.env.DISABLE_PLAYER_BOTS = '1';
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');

let core, next = 2900;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  require('../dist/game/definition/ObjectDefinition').ObjectDefinition.init(); // as the server does, for loc names
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins')); core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const TROUGH_DUNG = [3343, 2964, 0];

function actor(t, quests = {}) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel)); p.setIndex(next++); p.setUsername('dung' + p.getIndex());
  p.setRegistered(true); p.setLocation(new core.Location(3340, 2960, 0)); p.needsPlacement = false;
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p.getIndex()); });
  const messages = [];
  const send = p.sendMessage.bind(p);
  t.mock.method(p, 'sendMessage', (text) => { messages.push(text); return send(text); });
  const emit = PM.emitCustomEvent.bind(PM);
  t.mock.method(PM, 'emitCustomEvent', (name, event) => {
    const state = event?.player === p ? quests[event.key] : undefined;
    if (state && name === 'quest:get-stage') { event.stage = state.stage; return; }
    if (state && name === 'quest:is-started') { event.started = state.stage > 0; return; }
    if (state && name === 'quest:is-complete') { event.complete = !!state.complete; return; }
    return emit(name, event);
  });
  return { p, messages };
}

const pileAt = ([x, y, z]) => core.ObjectManager.exists(core.ObjectIdentifiers.DUNG, new core.Location(x, y, z));
const ticks = (n) => { for (let i = 0; i < n; i++) core.TaskManager.process(); };

function useOn(p, itemId, objectId, [x, y, z]) {
  const event = { player: p, itemId, objectId, x, y, z, handled: false,
    // A real loc, so the plugin's hooks by name ("Trough", "Dung") see its cache definition.
    item: new core.Item(itemId, 1), object: new core.GameObject(objectId, new core.Location(x, y, z), 10, 0, null) };
  PM.emitItemOnObject(event);
  return event;
}

function sauceAction(p) {
  const action = { player: p, stepId: 'ekGbm6', handled: false, npcId: core.NpcIdentifiers.ALI_THE_KEBAB_SELLER };
  PM.emitCustomEvent('npc-dialogue:action', action);
  return action;
}

test('the kebab seller gives the sauce whatever the quest state, but never a second bottle', (t) => {
  const { p } = actor(t, { the_feud: { stage: 0 } });
  const I = core.ItemIdentifiers;
  assert.equal(sauceAction(p).handled, true);
  assert.equal(p.getInventory().getAmount(I.RED_HOT_SAUCE), 1);
  sauceAction(p);
  assert.equal(p.getInventory().getAmount(I.RED_HOT_SAUCE), 1, 'not while one is carried');
  p.getInventory().deleteNumber(I.RED_HOT_SAUCE, 1);
  p.getBank(0).add(new core.Item(I.RED_HOT_SAUCE, 1));
  sauceAction(p);
  assert.equal(p.getInventory().getAmount(I.RED_HOT_SAUCE), 0, 'not while one is banked');

  const condition = (stepId) => PM.emitNpcDialogueCondition({ player: p, stepId, text: '', npcId: core.NpcIdentifiers.ALI_THE_KEBAB_SELLER });
  assert.equal(condition('tNA2KV'), true, 'room: he gives it');
  assert.equal(condition('Y8ytAH'), false);
});

test('sauce on the trough after The Feud drops a pile for 100 ticks; a bucket takes it, Pick-up refuses', (t) => {
  const { p, messages } = actor(t, { the_feud: { stage: 28, complete: true } });
  const I = core.ItemIdentifiers;
  p.getInventory().adds(I.RED_HOT_SAUCE, 1);
  p.getInventory().adds(I.BUCKET, 2);
  assert.equal(useOn(p, I.RED_HOT_SAUCE, core.ObjectIdentifiers.TROUGH_7, [3341, 2962, 0]).handled, true);
  assert.equal(p.getInventory().getAmount(I.RED_HOT_SAUCE), 1, 'the sauce can be re-used indefinitely (Wiki)');
  assert.equal(pileAt(TROUGH_DUNG), false, 'a moment later');
  ticks(6);
  assert.equal(messages.at(-1), 'You pour some hot kebab sauce in the trough.'); // recording 243/930113 t4319
  ticks(19);
  assert.equal(pileAt(TROUGH_DUNG), false);
  ticks(1);
  assert.equal(pileAt(TROUGH_DUNG), true, '26 ticks after the pouring (t4313, t4339)');

  const pickUp = { player: p, objectId: core.ObjectIdentifiers.DUNG, clickType: 1, option: 'Pick-up', handled: false,
    object: { getId: () => core.ObjectIdentifiers.DUNG, getDefinition: () => core.CacheDefinitions.getLoc?.(core.ObjectIdentifiers.DUNG) ?? null },
    definition: { getName: () => 'Dung', getInteractions: () => ['Pick-up'], getActions: () => ['Pick-up'] } };
  PM.emitObjectInteraction(pickUp);
  assert.equal(p.getInventory().getAmount(I.UGTHANKI_DUNG), 0, 'no dung without a bucket');
  assert.ok(require('../plugins/items/UgthankiDung.plugin.js')._test.REFUSALS.includes(messages.at(-1)));

  useOn(p, I.BUCKET, core.ObjectIdentifiers.DUNG, TROUGH_DUNG);
  useOn(p, I.BUCKET, core.ObjectIdentifiers.DUNG, TROUGH_DUNG);
  assert.equal(p.getInventory().getAmount(I.UGTHANKI_DUNG), 2, 'one bucket each, as many as are carried');
  assert.equal(p.getInventory().getAmount(I.BUCKET), 0);

  ticks(60);
  useOn(p, I.RED_HOT_SAUCE, core.ObjectIdentifiers.TROUGH_7, [3341, 2962, 0]);
  ticks(26 + 60);
  assert.equal(pileAt(TROUGH_DUNG), true, 'another drop restarts the 100 ticks');
  ticks(40);
  assert.equal(pileAt(TROUGH_DUNG), false, 'gone 100 ticks after the last drop');
});

function camel(name, x = 3274, y = 3166) {
  const N = core.NpcIdentifiers;
  const id = { 'Al the Camel': N.AL_THE_CAMEL, 'Alice the Camel': N.ALICE_THE_CAMEL, 'Elly the Camel': N.ELLY_THE_CAMEL,
    'Neferti the Camel': N.NEFERTI_THE_CAMEL }[name];
  const definition = { getName: () => name };
  return { npc: { getLocation: () => new core.Location(x, y, 0), getDefinition: () => definition, getIndex: () => 9000 + id }, npcId: id, definition };
}

function talk(p, c) {
  const variant = PM.emitNpcDialogueVariant({ player: p, ...c, pages: [] });
  const busy = PM.emitNpcDialogueCondition({ player: p, ...c, text: `If ${c.definition.getName().split(' ')[0]} has recently provided his dung:` });
  const otherwise = PM.emitNpcDialogueCondition({ player: p, ...c, text: 'Otherwise:' });
  return { variant, busy, otherwise };
}

function closeEyes(p, c) {
  const request = { player: p, ...c, text: "Well, just you close your eyes first. I'm not doing it while you're watching me!", skip: false };
  PM.emitCustomEvent('npc-dialogue:line', request);
  request.after?.();
}

test('a camel gives dung to a Camulet wearer halfway through My Arm, then rests 100 ticks', (t) => {
  const { p } = actor(t, { the_feud: { stage: 28, complete: true }, my_arms_big_adventure: { stage: 110 } });
  const al = camel('Al the Camel');
  assert.equal(talk(p, al).variant, null, 'without the Camulet the standard dialogue plays');
  p.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(core.ItemIdentifiers.CAMULET, 1));
  const first = talk(p, al);
  assert.equal(first.variant, 'dialogue-whilst-wearing-a-camulet-first-time-speaking-to-al');
  assert.equal(first.busy, false);
  assert.equal(first.otherwise, true);
  closeEyes(p, al);
  assert.equal(pileAt([3274, 3166, 0]), true, 'the dung lands under the camel');

  const again = talk(p, al);
  assert.equal(again.variant, 'dialogue-whilst-wearing-a-camulet-subsequent-conversations-with-al');
  assert.equal(again.busy, true, 'Al has recently provided his dung');
  ticks(25);
  assert.equal(pileAt([3274, 3166, 0]), false, 'the pile stays 25 ticks');
  ticks(75);
  assert.equal(talk(p, al).busy, false, 'ready again after 100 ticks');
  assert.equal(talk(p, camel('Alice the Camel', 3300, 3170)).variant, 'dialogue-whilst-wearing-a-camulet');
});

test('no camel dung before My Arm is halfway, or during The Feud', (t) => {
  const early = actor(t, { the_feud: { stage: 28, complete: true }, my_arms_big_adventure: { stage: 100 } }).p;
  early.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(core.ItemIdentifiers.CAMULET, 1));
  assert.equal(talk(early, camel('Alice the Camel', 3301, 3171)).busy, true);

  const feud = actor(t, { the_feud: { stage: 19 }, my_arms_big_adventure: { stage: 320, complete: true } }).p;
  feud.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(core.ItemIdentifiers.CAMULET, 1));
  assert.equal(talk(feud, camel('Alice the Camel', 3302, 3172)).busy, true);
});

test("Al's later Camulet chat asks for dung as his first one does, not as the no-Camulet copy", (t) => {
  const { p } = actor(t, {});
  const al = camel('Al the Camel');
  const starts = [];
  const emit = PM.emitCustomEvent;
  t.mock.method(PM, 'emitCustomEvent', (name, event) => {
    if (name === 'npc-dialogue:start') { starts.push(event); event.handled = true; return; }
    return emit.call(PM, name, event);
  });
  const choice = { player: p, ...al, option: 'Ask the camel about its dung.',
    playing: { page: 'Transcript:Al the Camel', variant: 'dialogue-whilst-wearing-a-camulet-subsequent-conversations-with-al' } };
  PM.emitCustomEvent('npc-dialogue:choice', choice);
  assert.equal(starts.length, 1);
  assert.equal(starts[0].variant, 'dialogue-whilst-wearing-a-camulet-first-time-speaking-to-al');
  const transcript = require('../data/definitions/npc-dialogues.json')['Al the Camel'].variants[starts[0].variant];
  assert.equal(starts[0].select(transcript)[1].npc, 'Are you serious?');
  assert.equal(choice.end, true);

  const first = { ...choice, playing: { variant: 'dialogue-whilst-wearing-a-camulet-first-time-speaking-to-al' } };
  PM.emitCustomEvent('npc-dialogue:choice', first);
  assert.equal(starts.length, 1, 'the first chat plays its own option');
});

test('Elly and Neferti give dung to a Camulet wearer too; Neferti answers Beneath Cursed Sands', (t) => {
  const quests = { the_feud: { stage: 28, complete: true }, my_arms_big_adventure: { stage: 320, complete: true } };
  const { p } = actor(t, quests);
  p.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(core.ItemIdentifiers.CAMULET, 1));
  const elly = camel('Elly the Camel', 3311, 3208);
  const ellyTalk = talk(p, elly);
  assert.equal(ellyTalk.variant, 'dialogue-whilst-wearing-a-camulet');
  assert.equal(PM.emitNpcDialogueCondition({ player: p, ...elly, text: 'If Elly has recently provided her dung:' }), false);
  assert.equal(ellyTalk.otherwise, true);
  closeEyes(p, elly);
  assert.equal(pileAt([3311, 3208, 0]), true);
  assert.equal(PM.emitNpcDialogueCondition({ player: p, ...elly, text: 'If Elly has recently provided her dung:' }), true);

  const neferti = camel('Neferti the Camel', 3289, 2754);
  assert.equal(talk(p, neferti).variant, 'standard-dialogue-with-a-camulet');
  const sands = (text) => PM.emitNpcDialogueCondition({ player: p, ...neferti, text });
  assert.equal(sands('If the player has not completed Beneath Cursed Sands:'), true);
  assert.equal(sands('If the player has completed Beneath Cursed Sands:'), false);
  quests.beneath_cursed_sands = { stage: 99, complete: true };
  assert.equal(sands('If the player has not completed Beneath Cursed Sands:'), false);
  assert.equal(sands('If the player has completed Beneath Cursed Sands:'), true);
});

test("Al's after-poem scene plays only the first time back", (t) => {
  const { p } = actor(t, {});
  p.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(core.ItemIdentifiers.CAMULET, 1));
  const al = camel('Al the Camel');
  talk(p, al); // first Camulet chat
  const later = { variant: 'dialogue-whilst-wearing-a-camulet-subsequent-conversations-with-al' };
  const ask = (text) => PM.emitNpcDialogueCondition({ player: p, ...al, text });
  assert.equal(talk(p, al).variant, later.variant);
  assert.equal(ask('If this is the first time speaking to Al again:'), true);
  assert.equal(ask('On subsequent visits:'), false);
  const line = { player: p, ...al, text: 'What does Elly think of your poems?', playing: later, skip: false };
  PM.emitCustomEvent('npc-dialogue:line', line);
  assert.equal(ask('If this is the first time speaking to Al again:'), true, 'not until the player continues');
  line.after?.();
  assert.equal(ask('If this is the first time speaking to Al again:'), false);
  assert.equal(ask('On subsequent visits:'), true);
  assert.equal(talk(p, al).variant, later.variant, 'still his later chat');
});
