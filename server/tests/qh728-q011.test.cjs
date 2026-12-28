// From server/: node --test tests/qh728-q011.test.cjs (after yarn build).
// Focused Clock Tower contracts: black-cog water branch, one-slot receive,
// ground-item removal, and the four cog/spindle mappings. The route itself, the levers, the
// trough's rats and the gate are played through real packets in clock-tower-capture.test.cjs.
const assert = require('node:assert/strict');
const { test, before } = require('node:test');
require('./helpers/clean-hook-log.cjs');
const path = require('node:path');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
const { RegionManager } = require('../dist/game/collision/RegionManager');
const runtime = require('../plugins/quests/QuestRuntime');
const dialogues = require('../data/definitions/npc-dialogues.json');
const dialogueIndex = require('../data/definitions/npc-dialogue-index.json');
const core = PluginManager.getCoreApi();
const noop = () => {};

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  new NpcDefinitionLoader().load();
  RegionManager.init();
});

function makePlayer() {
  const attrs = new Map();
  const items = new Map();
  const messages = [];
  const moves = [];
  const log = [];
  const drops = [];
  const equipment = new Map();
  let location = new core.Location(0, 0, 0);
  const isFull = () => inventory.getFreeSlots() <= 0;
  const inventory = {
    getAmount: id => items.get(id) ?? 0,
    contains: id => (items.get(id) ?? 0) > 0,
    adds: (id, amount = 1) => {
      if (!items.has(id) && inventory.getFreeSlots() <= 0) {
        inventory.full();
        return false;
      }
      items.set(id, (items.get(id) ?? 0) + amount);
      return true;
    },
    forceAdd: (_player, item) => {
      const id = item.getId();
      const amount = item.getAmount();
      if (isFull() && !(id === core.ItemIdentifiers.COINS && items.has(id))) {
        drops.push([id, amount]);
        return;
      }
      items.set(id, (items.get(id) ?? 0) + amount);
    },
    deleteNumber: (id, amount = 1) => {
      items.set(id, Math.max(0, (items.get(id) ?? 0) - amount));
      return true;
    },
    deleteAtSlot: (slot, amount) => inventory.deleteNumber([...items.keys()][slot], amount),
    getSlotForItemId: id => (items.get(id) ?? 0) > 0 ? [...items.keys()].indexOf(id) : -1,
    setItem: (slot, item) => {
      items.set([...items.keys()][slot], 0);
      items.set(item.getId(), (items.get(item.getId()) ?? 0) + item.getAmount());
      return { refreshItems: noop };
    },
    getFreeSlots: () => 28 - [...items.values()].filter(amount => amount > 0).length,
    isFull: () => inventory.getFreeSlots() <= 0,
    full: () => messages.push('Not enough space in your inventory.'),
    getItems: () => [],
  };
  const sender = new Proxy({}, { get: (_target, prop) => (...args) => { log.push([String(prop), ...args]); return sender; } });
  return {
    attrs, items, messages, moves, log, drops,
    setFull(value) {
      const fillers = [...Array(28).keys()].map(index => 900000 + index);
      if (value) {
        for (const id of fillers) {
          if (inventory.getFreeSlots() <= 0) break;
          if (!items.has(id)) items.set(id, 1);
        }
      } else {
        for (const id of fillers) items.delete(id);
      }
    },
    setEquipment(slot, itemId) { equipment.set(slot, itemId ? { getId: () => itemId } : null); },
    setLocation(x, y, z = 0) { location = new core.Location(x, y, z); },
    getAttribute: key => attrs.get(key),
    setAttribute: (key, value) => attrs.set(key, value),
    getInventory: () => inventory,
    getEquipment: () => ({ get: slot => equipment.get(slot) ?? null }),
    getSkillManager: () => ({ addExperiences() {} }),
    getUsername: () => 'clock-test',
    getPrivateArea: () => null,
    getPacketSender: () => sender,
    getDialogueManager: () => ({ isActive: () => false, getCurrent: () => null, startDialogues: noop, handleResume: noop, reset: noop }),
    getLocation: () => location,
    moveTo: next => { location = next; moves.push([next.getX(), next.getY(), next.getZ()]); },
    performAnimation: noop,
    sendMessage: text => messages.push(text),
    isRegistered: () => true,
    getHitpoints: () => 10,
  };
}

/** A dialogue action as NpcDialogues sends it: the transcript's own step, the page and variant playing, and the tile the talk began on. */
function dialogueAction(player, page, variant, stepId) {
  const find = steps => {
    for (const step of steps ?? []) {
      const found = step.id === stepId ? step : find([...(step.steps ?? []), ...(step.options ?? [])]);
      if (found) return found;
    }
    return null;
  };
  const step = find(dialogues[page].variants[variant]);
  assert.ok(step, `${page} has the step ${stepId} in ${variant}`);
  return {
    player, npc: null, startedOn: player.getLocation().clone(), npcId: core.NpcIdentifiers.BROTHER_KOJO, step, playing: { page, variant },
    text: step.text, stepId, handled: false, ...(step.type === 'message' ? { kind: 'message' } : {}),
  };
}

function harness(options = {}) {
  const events = {}, emitted = [], variants = [], conditions = [], itemOnObject = [], itemOnGroundItem = [], groundPickup = [], objectInteraction = [];
  const deregistered = [];
  const submittedTasks = [];
  const spawned = [];
  const removedNpcs = [];
  const logins = [];
  const npcs = options.npcs ?? [];
  const objectState = { objects: new Map(), registered: [], deregistered: [] };
  const objectKey = (id, location) => `${id}:${location.x ?? location.getX()},${location.y ?? location.getY()},${location.z ?? location.getZ()}`;
  const testCore = {
    ...core,
    TaskManager: { submit: task => submittedTasks.push(task) },
    Bank: { owns: (player, id) => player.getInventory().contains(id) },
    MapObjects: {
      get: (id, location) => objectState.objects.get(objectKey(id, location)) ?? null,
    },
    ObjectManager: {
      register: object => {
        objectState.registered.push(object);
        objectState.objects.set(objectKey(object.getId(), object.getLocation()), object);
      },
      deregister: object => {
        objectState.deregistered.push(object);
        objectState.objects.delete(objectKey(object.getId(), object.getLocation()));
      },
    },
  };
  const manager = {
    getGroundItem: () => null,
    ownedBy: () => [],
    deregister: item => { deregistered.push(item); item.removed = true; },
  };
  const api = new Proxy({
    core: testCore,
    persistAttribute: noop,
    onNpcDialogueVariant: handler => variants.push(handler),
    onNpcDialogueCondition: handler => conditions.push(handler),
    onItemOnObject: handler => itemOnObject.push(handler),
    onItemOnGroundItem: handler => itemOnGroundItem.push(handler),
    onGroundItemPickup: handler => groundPickup.push(handler),
    onObjectInteraction: handler => objectInteraction.push(handler),
    onPlayerLogin: handler => logins.push(handler),
    onInterfaceActionButton: noop,
    getItemOnGroundManager: () => manager,
    getWorld: () => ({ getNpcs: () => npcs }),
    spawnNpc: definition => { spawned.push(definition); return definition; },
    removeNpc: npc => {
      removedNpcs.push(npc);
      const index = npcs.indexOf(npc);
      if (index >= 0) npcs.splice(index, 1);
    },
    onCustomEvent: (key, handler) => (events[key] ??= []).push(handler),
    emitCustomEvent: (key, event) => {
      emitted.push({ name: key, event });
      (events[key] ?? []).forEach(handler => handler(event));
    },
  }, { get: (target, key) => target[key] ?? noop });
  require('../plugins/quests/quests/ClockTower.Quest')(api);
  return { events, emitted, variants, conditions, itemOnObject, itemOnGroundItem, groundPickup, objectInteraction, deregistered,
    submittedTasks, spawned, removedNpcs, npcs, objectState, logins, quest: runtime.getRegisteredQuests().at(-1) };
}

test('black cog with a bucket of water selects the water branch, grants the cog once, and removes the ground item', () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 1);
  p.items.set(core.ItemIdentifiers.BUCKET_OF_WATER, 1);
  const groundItem = { id: core.ItemIdentifiers.BLACK_COG, removed: false };
  const pickup = { player: p, groundItem, groundItemId: core.ItemIdentifiers.BLACK_COG, handled: false };
  h.groundPickup.forEach(handler => handler(pickup));
  assert.equal(pickup.handled, true, 'the plugin owns the black-cog pickup');

  const condition = h.conditions.at(-1);
  const text = 'If the player does not have a bucket of water or ice gloves equipped:';
  const hasWaterText = 'If the player has a bucket of water or ice gloves equipped:';
  assert.equal(condition({ player: p, npcId: core.NpcIdentifiers.BROTHER_KOJO, text }), false);
  assert.equal(condition({ player: p, npcId: core.NpcIdentifiers.BROTHER_KOJO, text: hasWaterText }), true);

  const action = dialogueAction(p, 'Clock Tower', 'black-cog', 'PVgrzA');
  h.events['npc-dialogue:action'].forEach(handler => handler(action));
  assert.equal(action.handled, true);
  assert.equal(p.items.get(core.ItemIdentifiers.BUCKET_OF_WATER) ?? 0, 0, 'the water is poured out');
  assert.equal(p.items.get(core.ItemIdentifiers.BUCKET) ?? 0, 1, 'the empty bucket remains');
  assert.equal(p.items.get(core.ItemIdentifiers.BLACK_COG) ?? 0, 1, 'exactly one black cog is granted');
  assert.equal(groundItem.removed, true, 'the taken black cog is removed from the ground');
  assert.equal(h.deregistered.length, 1);
});

test('black cog with a full bag is refused without consuming the water or the ground item', () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 1);
  p.items.set(core.ItemIdentifiers.BUCKET_OF_WATER, 1);
  p.setFull(true);
  const groundItem = { id: core.ItemIdentifiers.BLACK_COG, removed: false };
  const pickup = { player: p, groundItem, groundItemId: core.ItemIdentifiers.BLACK_COG, handled: false };
  h.groundPickup.forEach(handler => handler(pickup));
  assert.equal(pickup.handled, true);
  assert.ok(p.messages.includes('Not enough space in your inventory.'));
  assert.equal(p.items.get(core.ItemIdentifiers.BUCKET_OF_WATER) ?? 0, 1);
  assert.equal(p.items.get(core.ItemIdentifiers.BLACK_COG) ?? 0, 0);
  assert.equal(groundItem.removed, false);
  assert.equal(h.deregistered.length, 0);
});

test('each cog is consumed only by its matching cache spindle and advances one stage', () => {
  const h = harness();
  const p = makePlayer();
  h.quest.setStage(p, 1);
  const expected = [
    [core.ItemIdentifiers.RED_COG, core.ObjectIdentifiers.CLOCK_SPINDLE_5],
    [core.ItemIdentifiers.BLACK_COG, core.ObjectIdentifiers.CLOCK_SPINDLE_6],
    [core.ItemIdentifiers.WHITE_COG, core.ObjectIdentifiers.CLOCK_SPINDLE_7],
    [core.ItemIdentifiers.BLUE_COG, core.ObjectIdentifiers.CLOCK_SPINDLE_8],
  ];
  for (const [itemId, objectId] of expected) {
    const before = h.quest.getStage(p);
    p.items.set(itemId, 1);
    const use = { player: p, itemId, objectId, handled: false };
    h.itemOnObject.forEach(handler => handler(use));
    assert.equal(use.handled, true);
    assert.equal(p.items.get(itemId) ?? 0, 0, `cog ${itemId} is consumed`);
    assert.equal(h.quest.getStage(p), before + 1, `placing cog ${itemId} advances the stage`);
    assert.ok(p.messages.includes('The cog fits perfectly.'));
  }

  p.items.set(core.ItemIdentifiers.RED_COG, 1);
  const wrong = { player: p, itemId: core.ItemIdentifiers.RED_COG, objectId: core.ObjectIdentifiers.CLOCK_SPINDLE_6, handled: false };
  h.itemOnObject.forEach(handler => handler(wrong));
  assert.equal(p.items.get(core.ItemIdentifiers.RED_COG), 1, 'a wrong spindle does not consume the cog');
  assert.ok(p.messages.includes("The cog doesn't seem to fit."));
  assert.equal(h.quest.getStage(p), 5);
});

test('Brother Kojo watch route uses the canonical chart/sextant variant and grants the watch', () => {
  const h = harness();
  const p = makePlayer();
  const K = core.NpcIdentifiers.BROTHER_KOJO;
  const selector = h.variants.at(-1);
  // Fixture: the chart and sextant are prerequisites for the watch dialogue.
  p.items.set(core.ItemIdentifiers.SEXTANT, 1);
  p.items.set(core.ItemIdentifiers.CHART, 1);

  assert.deepEqual(
    selector({ player: p, npcId: K }),
    { page: 'Brother Kojo', variant: 'with-a-chart-and-sextant-in-the-inventory' },
    'the watch route wins before the quest starts'
  );

  const page = dialogues['Brother Kojo'];
  assert.ok(page.variants['with-a-chart-and-sextant-in-the-inventory'].some(step => step.text === 'Brother Kojo has given you a watch.'));
  assert.ok(dialogueIndex['3606'].some(entry => entry.page === 'Transcript:Brother Kojo' &&
    entry.variants.includes('with-a-chart-and-sextant-in-the-inventory')), 'the generated index exposes the natural page/variant');

  // Capture 2597: the watch is in the pack as its item box opens; the receive step after it adds nothing.
  const box = dialogueAction(p, 'Brother Kojo', 'with-a-chart-and-sextant-in-the-inventory', 'TTCGJG');
  h.events['npc-dialogue:action'].forEach(handler => handler(box));
  assert.deepEqual(box.box, { items: [core.ItemIdentifiers.WATCH] }, 'an item box showing the watch');
  assert.equal(p.items.get(core.ItemIdentifiers.WATCH), 1, 'the watch is given as the box opens');
  const receive = dialogueAction(p, 'Brother Kojo', 'with-a-chart-and-sextant-in-the-inventory', '-2P78v');
  h.events['npc-dialogue:action'].forEach(handler => handler(receive));
  assert.equal(receive.handled, true);
  assert.equal(p.items.get(core.ItemIdentifiers.WATCH), 1, 'the watch is granted once');

  h.quest.setStage(p, 6);
  assert.deepEqual(
    selector({ player: p, npcId: K }),
    { page: 'Brother Kojo', variant: 'after-clock-tower' },
    'an owned watch falls back to the post-quest dialogue'
  );
});

test('black cog water path accepts the cache jug of water and returns the empty jug', () => {
  const h = harness();
  const p = makePlayer();
  const K = core.NpcIdentifiers.BROTHER_KOJO;
  h.quest.setStage(p, 1);
  p.items.set(core.ItemIdentifiers.JUG_OF_WATER, 1);
  const groundItem = { id: core.ItemIdentifiers.BLACK_COG, removed: false };
  const pickup = { player: p, groundItem, groundItemId: core.ItemIdentifiers.BLACK_COG, handled: false };
  h.groundPickup.forEach(handler => handler(pickup));
  assert.equal(pickup.handled, true);
  const condition = h.conditions.at(-1);
  assert.equal(condition({ player: p, npcId: K, text: 'If the player does not have a bucket of water or ice gloves equipped:' }), false);
  assert.equal(condition({ player: p, npcId: K, text: 'If the player has a bucket of water or ice gloves equipped:' }), true);
  const receive = dialogueAction(p, 'Clock Tower', 'black-cog', 'PVgrzA');
  h.events['npc-dialogue:action'].forEach(handler => handler(receive));
  assert.equal(p.items.get(core.ItemIdentifiers.JUG_OF_WATER) ?? 0, 0);
  assert.equal(p.items.get(core.ItemIdentifiers.JUG) ?? 0, 1, 'the empty jug is returned');
  assert.equal(p.items.get(core.ItemIdentifiers.BLACK_COG), 1);
  assert.equal(groundItem.removed, true);
});

test('500-coin reward is delivered exactly once, including a full bag', () => {
  const K = core.NpcIdentifiers.BROTHER_KOJO;
  const completeAction = (h, p) => {
    const complete = dialogueAction(p, 'Clock Tower', 'finishing-up', 'ihG17v');
    h.events['npc-dialogue:action'].forEach(handler => handler(complete));
    return complete;
  };

  const dropped = harness();
  const fullPlayer = makePlayer();
  dropped.quest.setStage(fullPlayer, 5);
  fullPlayer.setFull(true);
  completeAction(dropped, fullPlayer);
  assert.deepEqual(fullPlayer.drops, [[core.ItemIdentifiers.COINS, 500]], 'one 500-coin stack drops');
  assert.equal(fullPlayer.items.get(core.ItemIdentifiers.COINS) ?? 0, 0, 'nothing is added to the full bag');
  completeAction(dropped, fullPlayer);
  assert.deepEqual(fullPlayer.drops, [[core.ItemIdentifiers.COINS, 500]], 'repeating the completion action adds no second reward');

  const merged = harness();
  const stackedPlayer = makePlayer();
  merged.quest.setStage(stackedPlayer, 5);
  stackedPlayer.items.set(core.ItemIdentifiers.COINS, 100);
  stackedPlayer.setFull(true);
  completeAction(merged, stackedPlayer);
  assert.equal(stackedPlayer.items.get(core.ItemIdentifiers.COINS), 600, 'an existing coin stack receives the whole reward');
  assert.deepEqual(stackedPlayer.drops, [], 'no ground drop when a coin stack can absorb the reward');
});

test('an already-transformed shared lever lets a second player poison the canonical trough', () => {
  const h = harness();
  const a = makePlayer();
  h.quest.setStage(a, 1);
  h.objectState.objects.set('33:2591,9661,0', {
    getId: () => 33, getType: () => 4, getFace: () => 3,
    getLocation: () => new core.Location(2591, 9661, 0),
  });
  const lever = { player: a, objectId: 33, location: { x: 2591, y: 9661, z: 0 }, handled: false };
  h.objectInteraction.forEach(handler => handler(lever));
  assert.equal(h.objectState.objects.get('35:2591,9661,0')?.getId(), 35, 'player A raised the shared lever');

  const b = makePlayer();
  h.quest.setStage(b, 1);
  b.items.set(core.ItemIdentifiers.RAT_POISON, 1);
  assert.equal(Number(b.getAttribute('quest.clock_tower.bits')) || 0, 0, 'player B has no personal lever bit');
  const trough = { player: b, itemSlot: 0, itemId: core.ItemIdentifiers.RAT_POISON, objectId: core.ObjectIdentifiers.FOOD_TROUGH, location: { x: 2586, y: 9654, z: 0 }, handled: false };
  h.itemOnObject.forEach(handler => handler(trough));
  assert.equal(trough.handled, true);
  assert.equal(b.items.get(core.ItemIdentifiers.RAT_POISON) ?? 0, 0, 'player B poisons the canonical trough');
  assert.equal((Number(b.getAttribute('quest.clock_tower.bits')) & 0x20), 0x20, 'player B gets only the rat-poison bit');
  assert.equal((Number(b.getAttribute('quest.clock_tower.bits')) & 0x40), 0, 'player B still has no lever bit');
});

test('Clock Tower helper stage keys map to durable stages and varp 10 edges and login replay', () => {
  const h = harness();
  const p = makePlayer();
  const wire = () => p.log.filter(row => row[0] === 'sendConfig' && row[1] === 10).at(-1)?.[2];
  // Helper loadSteps keys: 0 start, 1-4 in progress, 5/6/7 finish. The plugin
  // owns durable 0-6, with 5 = all cogs and 6 = complete. Cache DB row 14
  // column 19 requires native varp 10 >= 8 for completion.
  for (let stage = 0; stage <= 5; stage++) {
    h.quest.setStage(p, stage);
    assert.equal(h.quest.varpValue(stage, p), stage);
    assert.equal(wire(), stage, `stage ${stage} is mirrored to varp 10`);
  }
  h.quest.setStage(p, 6);
  assert.equal(h.quest.varpValue(6, p), 8);
  assert.equal(wire(), 8, 'durable completion stage 6 is sent as native varp 10 = 8');
  assert.equal(h.quest.varbitId, undefined, 'Clock Tower is a varp stage, not a varbit');
  assert.equal(h.quest.isComplete(p), true);

  // A save that already holds helper key 7 must remain complete and replay at 8.
  h.quest.setStage(p, 7);
  assert.equal(wire(), 8);
  assert.equal(h.quest.isComplete(p), true);

  h.quest.setStage(p, 6);
  p.log.length = 0;
  runtime.sendQuestVarps({ player: p });
  assert.equal(wire(), 8, 'login replay maps old durable completion stage 6 to native 8');
});
