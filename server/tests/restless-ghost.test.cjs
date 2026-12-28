// Run after `yarn build`: node --test tests/restless-ghost.test.cjs
const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
// Quest stage updates render cache-backed quest-list metadata. Keep one live store
// for the whole file so cached definitions and RegionManager share its lifetime.
before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(require('node:path').resolve(__dirname, '..'));
});

const { PluginManager } = require('../dist/plugins/PluginManager');
const { getRegisteredQuests } = require('../plugins/quests/QuestRuntime');

const RESTLESS_GHOST = 922;
const FATHER_URHNEY = 923;
const COFFIN_CLOSED = 2145;
const COFFIN_OPEN = 15052;
const GHOSTS_SKULL = 553;
const TASK_LINE = 'Ooh, thank you. That would be such a great relief!';

const noop = () => {};

function registerRestlessGhost() {
  const customEvents = {};
  const spawned = [];
  const removed = [];
  const objectClicks = new Map();
  const objectSecondClicks = new Map();
  let itemOnObject;
  let logoutHandler;
  const tasks = [];
  const api = {
    core: { ...PluginManager.getCoreApi(), TaskManager: {
      submit: task => { task.setRunning(true); tasks.push(task); },
      cancelTasks: key => tasks.filter(task => task.key === key).forEach(task => task.stop()),
    }, ObjectManager: { register: noop, deregister: noop } },
    onNpcDialogueVariant: noop,
    onNpcDialogueCondition: noop,
    onCustomEvent: (name, handler) => { (customEvents[name] ??= []).push(handler); },
    emitCustomEvent: noop,
    onObjectFirstClick: (ids, handler) => { for (const id of [].concat(ids)) objectClicks.set(id, handler); },
    onObjectSecondClick: (ids, handler) => { for (const id of [].concat(ids)) objectSecondClicks.set(id, handler); },
    onItemOnObject: (handler) => { itemOnObject = handler; },
    onItemOnNpc: noop,
    onItemAction: noop,
    onItemDropPolicy: noop,
    onInterfaceActionButton: noop,
    onPlayerLogin: noop,
    onPlayerLogout: (handler) => { logoutHandler = handler; },
    persistAttribute: noop,
    spawnNpc: (definition) => { const npc = { definition, performAnimation: noop }; spawned.push(npc); return npc; },
    removeNpc: (npc) => removed.push(npc),
  };
  require('../plugins/quests/quests/RestlessGhost.Quest')(api);
  const quest = getRegisteredQuests().find((q) => q.key === 'the_restless_ghost');
  return { quest, customEvents, spawned, removed, objectClicks, objectSecondClicks, itemOnObject, logoutHandler,
    tick(count) { while (count-- > 0) [...tasks].forEach(task => task.tick()); } };
}

function player() {
  const attributes = new Map();
  const inventory = new Map();
  const sounds = [], messages = [], boxes = [], blocks = [];
  const packet = new Proxy({}, { get: (_, name) => (...args) => { if (name === 'sendSoundEffect') sounds.push(args[0]); return packet; } });
  return {
    inventory, sounds, messages, boxes, blocks,
    isRegistered: () => true,
    getMovementQueue: () => ({ setBlockMovement(on) { blocks.push(on); return this; } }),
    performAnimation: noop,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getInventory: () => ({
      getAmount: (id) => inventory.get(id) ?? 0,
      adds: (id, amount) => inventory.set(id, (inventory.get(id) ?? 0) + amount),
      deleteNumber: (id, amount) => inventory.set(id, Math.max(0, (inventory.get(id) ?? 0) - amount)),
      isFull: () => false,
    }),
    getEquipment: () => ({ get: () => undefined, getAmount: () => 0 }),
    getBanks: () => [],
    getPacketSender: () => packet,
    getDialogueManager: () => ({ startDialogues: builder => boxes.push(builder) }),
    getSkillManager: () => ({ addExperiences: noop }),
    sendMessage: text => messages.push(text),
  };
}

function coffinObject(id) {
  const { GameObject, Location } = PluginManager.getCoreApi();
  return new GameObject(id, new Location(3249, 3192, 0), 10, 0, null);
}

test('opening or searching the coffin raises one owner-only ghost', () => {
  const { quest, objectClicks, spawned, removed, logoutHandler, tick } = registerRestlessGhost();

  const p = player();
  objectClicks.get(COFFIN_CLOSED)({ player: p, object: coffinObject(COFFIN_CLOSED) });
  assert.equal(spawned.length, 0, 'the ghost waits for the coffin opening animation');
  tick(4);
  assert.equal(spawned.length, 1, 'opening the coffin raises the ghost after four ticks');
  assert.equal(spawned[0].definition.id, RESTLESS_GHOST);
  assert.equal(spawned[0].definition.owner, p);
  assert.equal(spawned[0].definition.ownerOnly, true);
  assert.equal(spawned[0].definition.wanderRadius, 0, 'the ghost stays on its tile (105338, 105419, 105336)');

  objectClicks.get(COFFIN_OPEN)({ player: p, object: coffinObject(COFFIN_OPEN) });
  assert.equal(spawned.length, 1, 'searching the open coffin must not spawn a second ghost');

  logoutHandler({ player: p, object: coffinObject(COFFIN_OPEN) });
  assert.deepEqual(removed, [spawned[0]], 'the private ghost is dropped on logout');
  objectClicks.get(COFFIN_OPEN)({ player: p, object: coffinObject(COFFIN_OPEN) });
  assert.equal(spawned.length, 2, 'the ghost rises again when the player comes back');

  const done = player();
  quest.setStage(done, 5);
  objectClicks.get(COFFIN_OPEN)({ player: done, object: coffinObject(COFFIN_OPEN) });
  assert.equal(spawned.length, 2, 'completed players get no ghost');
});

test('Urhney moves the quest on when the player already owns an amulet (held or banked), so his intro does not loop', () => {
  const { quest, customEvents } = registerRestlessGhost();
  const handler = customEvents['npc-dialogue:action'][0];
  const fresh = player(); quest.setStage(fresh, 1);
  const given = { npcId: FATHER_URHNEY, player: fresh, stepId: '-lD7kh' };
  handler(given);
  assert.equal(quest.getStage(fresh), 2); assert.equal(fresh.inventory.get(552), 1); assert.deepEqual(given.box, { items: [552] });
  const held = player(); quest.setStage(held, 1); held.inventory.set(552, 1);
  const heldEvent = { npcId: FATHER_URHNEY, player: held, stepId: '-lD7kh' };
  handler(heldEvent);
  assert.equal(quest.getStage(held), 2, 'an amulet already carried still counts as given'); assert.equal(held.inventory.get(552), 1, 'no second amulet');
  assert.equal(heldEvent.box, undefined);
  const banked = player(); quest.setStage(banked, 1); banked.getBanks = () => [{ getAmount: id => (id === 552 ? 1 : 0) }];
  handler({ npcId: FATHER_URHNEY, player: banked, stepId: '-lD7kh' });
  assert.equal(quest.getStage(banked), 2, 'a banked amulet still counts as given'); assert.equal(banked.inventory.get(552) ?? 0, 0);
  const full = player(); quest.setStage(full, 1); full.getInventory = () => ({ getAmount: () => 0, adds: noop, isFull: () => true });
  handler({ npcId: FATHER_URHNEY, player: full, stepId: '-lD7kh' });
  assert.equal(quest.getStage(full), 1, 'a full inventory gets no amulet and stays at the start');
});

test('the skull explanation advances only after the final ghost response is continued', () => {
  const { quest, customEvents } = registerRestlessGhost();
  const handler = customEvents['npc-dialogue:line'][0];
  const p = player(); quest.setStage(p, 2);
  const event = { npcId: RESTLESS_GHOST, player: p, text: TASK_LINE };
  handler(event); assert.equal(quest.getStage(p), 2); event.after(); assert.equal(quest.getStage(p), 3);
  event.after(); assert.equal(quest.getStage(p), 3, 'a replay must not move the stage again');
  const early = player(); quest.setStage(early, 1);
  const earlyEvent = { npcId: RESTLESS_GHOST, player: early, text: TASK_LINE };
  handler(earlyEvent); earlyEvent.after(); assert.equal(quest.getStage(early), 1);
  const other = { npcId: FATHER_URHNEY, player: early, text: TASK_LINE };
  handler(other); assert.equal(other.after, undefined);
});

test('returning the skull removes the ghost and saves the pending river scene', () => {
  const { quest, objectClicks, itemOnObject, spawned, removed } = registerRestlessGhost();

  const p = player();
  quest.setStage(p, 3);
  objectClicks.get(COFFIN_OPEN)({ player: p, object: coffinObject(COFFIN_OPEN) });
  assert.equal(spawned.length, 1);
  quest.setStage(p, 4);
  p.inventory.set(GHOSTS_SKULL, 1);

  itemOnObject({
    player: p,
    itemId: GHOSTS_SKULL,
    objectId: COFFIN_OPEN,
    object: coffinObject(COFFIN_OPEN),
    handled: false,
  });

  assert.equal(quest.getStage(p), 4, 'rewards wait for the river scene');
  assert.equal(p.getAttribute('restless-ghost:release-pending'), 1);
  assert.equal(p.inventory.get(GHOSTS_SKULL), 0);
  assert.deepEqual(removed, [spawned[0]], 'the field ghost is removed before the private scene');
});

test('searching the open coffin with the skull places it (105338 tick 1570, 105419 tick 2632)', () => {
  const { quest, objectClicks, spawned } = registerRestlessGhost();
  const p = player();
  quest.setStage(p, 4);
  p.inventory.set(GHOSTS_SKULL, 1);
  objectClicks.get(COFFIN_OPEN)({ player: p, object: coffinObject(COFFIN_OPEN) });
  assert.deepEqual(p.messages, ['You put the skull in the coffin.']);
  assert.deepEqual(p.sounds, [1744]);
  assert.equal(p.inventory.get(GHOSTS_SKULL), 0);
  assert.equal(p.getAttribute('restless-ghost:release-pending'), 1);
  assert.equal(quest.getStage(p), 4, 'rewards wait for the river scene');
  assert.equal(spawned.length, 0, 'no field ghost rises for the release');
  objectClicks.get(COFFIN_OPEN)({ player: p, object: coffinObject(COFFIN_OPEN) });
  assert.equal(p.messages.length, 1, 'a second search during the release does nothing more');
});

test('searching the open coffin answers by stage, and closing it plays its sound', () => {
  const { quest, objectClicks } = registerRestlessGhost();
  const search = p => objectClicks.get(COFFIN_OPEN)({ player: p, object: coffinObject(COFFIN_OPEN) });
  for (const stage of [0, 1, 2]) {
    const p = player(); quest.setStage(p, stage); search(p);
    assert.deepEqual(p.messages, ['You search the coffin and find some human remains.'], 'stage ' + stage);
    assert.equal(p.boxes.length, 0);
  }
  for (const stage of [3, 4, 5]) {
    const p = player(); quest.setStage(p, stage); search(p);
    assert.deepEqual(p.messages, [], 'stage ' + stage);
    assert.equal(p.boxes.length, 1, 'a message box at stage ' + stage);
  }
});

test('coffin sounds: closing plays 53, and a finished quest opens without the rising ghost (3171 tick 389)', () => {
  const { quest, objectClicks, objectSecondClicks, tick } = registerRestlessGhost();
  const p = player();
  objectSecondClicks.get(COFFIN_OPEN)({ player: p, object: coffinObject(COFFIN_OPEN) });
  assert.deepEqual(p.messages, ['You close the coffin.']);
  assert.deepEqual(p.sounds, [53]);

  const fresh = player();
  objectClicks.get(COFFIN_CLOSED)({ player: fresh, object: coffinObject(COFFIN_CLOSED) });
  tick(4);
  assert.deepEqual(fresh.sounds.slice(0, 2), [54, 1743], 'the ghost is about to rise');

  const done = player(); quest.setStage(done, 5);
  objectClicks.get(COFFIN_CLOSED)({ player: done, object: coffinObject(COFFIN_CLOSED) });
  tick(4);
  assert.deepEqual(done.sounds, [54]);
});

test('coffin clicks do nothing while it is opening (105419 tick 2477)', () => {
  const { quest, objectClicks, objectSecondClicks, itemOnObject, spawned, tick } = registerRestlessGhost();
  const p = player(); quest.setStage(p, 4); p.inventory.set(GHOSTS_SKULL, 1);
  objectClicks.get(COFFIN_CLOSED)({ player: p, object: coffinObject(COFFIN_CLOSED) });
  tick(2);
  objectClicks.get(COFFIN_OPEN)({ player: p, object: coffinObject(COFFIN_OPEN) });
  objectSecondClicks.get(COFFIN_OPEN)({ player: p, object: coffinObject(COFFIN_OPEN) });
  const use = { player: p, itemId: GHOSTS_SKULL, objectId: COFFIN_OPEN, object: coffinObject(COFFIN_OPEN), handled: false };
  itemOnObject(use);
  assert.equal(use.handled, true);
  assert.deepEqual(p.messages, ['You open the coffin.']);
  assert.equal(p.inventory.get(GHOSTS_SKULL), 1, 'the skull is not placed');
  assert.equal(p.getAttribute('restless-ghost:release-pending'), undefined);
  assert.deepEqual(p.blocks, [true], 'movement stays blocked until the opening ends');
  assert.equal(spawned.length, 0);
  tick(2);
  assert.deepEqual(p.blocks, [true, false]);
  assert.equal(spawned.length, 1, 'the ghost rises from the open alone');
  objectClicks.get(COFFIN_OPEN)({ player: p, object: coffinObject(COFFIN_OPEN) });
  assert.equal(p.getAttribute('restless-ghost:release-pending'), 1, 'Search works once the coffin is open');
});

test('the journal is the captured text at every stage', () => {
  const { quest } = registerRestlessGhost();
  const lines = stage => { const p = player(); quest.setStage(p, stage); return quest.buildJournal(p, quest); };
  assert.equal(quest.journalAsSent, true);
  assert.deepEqual(lines(0), ['I can start this quest by talking to <col=800000>Father Aereck</col> in the chapel in <col=800000>Lumbridge</col>.']);
  assert.deepEqual(lines(1), [
    '<str>Father Aereck asked me to help him deal with the Ghost <str>in the',
    '<str>graveyard next to the church.',
    '<col=000080>I should find <col=800000>Father Urhney<col=000080> who is an expert on <col=800000>ghosts<col=000080>.',
    '<col=000080>He lives in a <col=800000>shack<col=000080> in the far west of <col=800000>Lumbridge Swamp<col=000080>.',
  ]);
  assert.equal(lines(2).length, 8);
  assert.equal(lines(2)[7], '<col=800000>crypt.');
  assert.equal(lines(3)[1], '<str>graveyard next to the church in Lumbridge.');
  assert.equal(lines(3)[8], "<col=800000>Lumbridge<col=000080> for the <col=800000>Ghost's Skull.");
  assert.equal(lines(4)[9], '<col=000080>I should take the <col=800000>Skull<col=000080> back to the <col=800000>Ghost<col=000080> coffin so it can rest.');
  assert.deepEqual(lines(5).slice(-4), [
    "<str>I placed the Skull in the Ghost's coffin, and allowed it <str>to rest",
    '<str>in peace once more, with gratitude for my help.',
    '',
    '<col=ff0000>QUEST COMPLETE!',
  ]);
  assert.equal(lines(5).length, 12);
  assert.deepEqual(quest.otherRewards, ['A Ghostspeak Amulet']);
});
