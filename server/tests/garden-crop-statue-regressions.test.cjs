// From server/: node --test tests/qh728-q047.test.cjs (after yarn build).
// Garden of Tranquillity: dispatches the plugin's registered handlers through
// a fresh stage 0 route, the Quest Helper garden legs and the King Roald
// completion. Starting stages/items are fixture state where the world would
// otherwise have to grow crops or provide prerequisites; the handlers and
// state transitions are the production plugin.
const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const path = require('node:path');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { DialogueManager } = require('../dist/game/model/dialogues/DialogueManager');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { RegionManager } = require('../dist/game/collision/RegionManager');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
const runtime = require('../plugins/quests/QuestRuntime');
// This walk runs on a stub player, which Farming's module can't load against: its tool check is stubbed to "held".
// The real check (dibber, spade, refusal) is in garden-of-tranquillity-capture.
require.cache[require.resolve('../plugins/skills/farming/Patches.Farming.js')] = {
  id: 'farming-patches-stub', loaded: true, exports: { requireTool: () => true },
};
const core = PluginManager.getCoreApi();
const I = core.ItemIdentifiers, N = core.NpcIdentifiers;
let nextIndex = 1;
const noop = () => {};
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  new NpcDefinitionLoader().load();
});

function harness() {
  const hooks = {}, events = {}, tasks = [], npcs = [], removed = [];
  const taskManager = { submit(task) { task.setRunning(true); tasks.push(task); }, cancelTasks(key) { tasks.filter(task => task.key === key).forEach(task => task.stop()); } };
  const api = new Proxy({
    core: { ...core, World: { ...core.World, getNpcsNear: () => npcs }, TaskManager: taskManager,
      MultiChatboxPrompt: { getPending: p => p.prompt },
      ObjectManager: { register: noop, deregister: noop } },
    getTaskManager: () => taskManager,
    registerArea: noop,
    registerCombatMethodResolver: noop,
    getObjectManager: () => ({ register: noop, deregister: noop }),
    getItemOnGroundManager: () => ({ registerLocation: noop, registers: noop }),
    onCustomEvent: (key, fn) => (events[key] ??= []).push(fn),
    emitCustomEvent: (key, event) => (events[key] ?? []).forEach(fn => fn(event)),
    persistAttribute: noop,
    spawnNpc(definition) {
      let location = new core.Location(definition.x, definition.y, definition.z);
      const npc = { ...definition, getId: () => definition.id, index: nextIndex++, getLocation: () => location,
        moveTo: to => { location = to; }, getMovementQueue: () => ({ reset() { return this; }, addSteps(to) { location = to; return this; } }),
        setFlag(value) { (this.flags ??= new Set()).add(value); }, setScriptedMovement(value) { this.scripted = value; }, getArea: () => null, setArea: noop, isRegistered: () => true,
        getOwner: () => definition.owner };
      npcs.push(npc); return npc;
    },
    removeNpc: npc => { npc.removed = true; removed.push(npc); },
  }, { get: (target, key) => target[key] ?? ((...args) => (hooks[key] ??= []).push(args.find(x => typeof x === 'function'))) });
  events['farming:query-patches'] = [event => { event.patches = event.player.farmingPatches ?? []; }];
  require('../plugins/quests/quests/GardenOfTranquillity.Quest')(api);
  const h = {
    api, hooks, events, tasks, npcs, removed,
    quest: runtime.getRegisteredQuests().at(-1),
    variant(p, npcId) {
      for (const fn of hooks.onNpcDialogueVariant ?? []) {
        const result = fn({ player: p, npcId, npc: null, definition: { getName: () => '' } });
        if (result) return result;
      }
      return null;
    },
    answer(p, stepId) {
      for (const fn of hooks.onNpcDialogueCondition ?? []) {
        const answer = fn({ player: p, stepId, npcId: 0, text: '' });
        if (answer !== null && answer !== undefined) return answer;
      }
      return null;
    },
    condition(p, stepId, npcId = 0) {
      const event = { player: p, npcId, stepId, text: '', pages: [{ page: h.quest.name }] };
      (events['npc-dialogue:condition'] ?? []).forEach(fn => fn(event));
      return event;
    },
    action(p, npcId, stepId, extra = {}) {
      const event = { player: p, npcId, stepId, text: '', kind: 'action', pages: [{ page: h.quest.name }], ...extra };
      (events['npc-dialogue:action'] ?? []).forEach(fn => fn(event));
      return event;
    },
    line(p, npcId, text) {
      const event = { player: p, npcId, text, pages: [{ page: h.quest.name }] };
      (events['npc-dialogue:line'] ?? []).forEach(fn => fn(event));
      return event;
    },
    choice(p, npcId, option) {
      const event = { player: p, npcId, option, text: option, pages: [{ page: h.quest.name }] };
      (events['npc-dialogue:choice'] ?? []).forEach(fn => fn(event));
      return event;
    },
    itemOnObject(p, itemId, objectId, x, y) {
      const event = { player: p, itemId, objectId, location: new core.Location(x, y, 0) };
      (hooks.onItemOnObject ?? []).forEach(fn => fn(event));
      return event;
    },
    itemOnItem(p, usedItemId, usedWithItemId) {
      const event = { player: p, usedItemId, usedWithItemId };
      (hooks.onItemOnItem ?? []).forEach(fn => fn(event));
      return event;
    },
    itemOnNpc(p, npcId, itemId) {
      const event = { player: p, npcId, itemId };
      (hooks.onItemOnNpc ?? []).forEach(fn => fn(event));
      return event;
    },
    npc(p, npcId, option = 'Talk-to', npc = null) {
      const event = { player: p, npcId, npc, clickType: 1, definition: { getActions: () => [option] } };
      (hooks.onNpcInteraction ?? []).forEach(fn => fn(event));
      return event;
    },
    object(p, objectId, option = 'Inspect') {
      const event = { player: p, objectId, clickType: 1, definition: { getInteractions: () => [option] } };
      (hooks.onObjectInteraction ?? []).forEach(fn => fn(event));
      return event;
    },
    advance(p, ms) {
      const event = { player: p, ms };
      (events['agent:advance-time'] ?? []).forEach(fn => fn(event));
      return event;
    },
    logout(p) { (hooks.onPlayerLogout ?? []).forEach(fn => fn({ player: p })); },
    login(p) { (hooks.onPlayerLogin ?? []).forEach(fn => fn({ player: p })); },
  };
  return h;
}

function container(size, ground = []) {
  let items = Array.from({ length: size }, () => new core.Item(-1, 0));
  return {
    getItems: () => items,
    setItems: next => { items = next; },
    refreshItems: noop,
    get: index => items[index],
    setItem: (index, item) => { items[index] = item; },
    getAmount: id => items.filter(item => item.getId() === id).reduce((n, item) => n + item.getAmount(), 0),
    contains: id => items.some(item => item.getId() === id),
    getFreeSlots: () => items.filter(item => item.getId() < 0).length,
    isFull() { return this.getFreeSlots() === 0; },
    adds(id, amount) { const i = items.findIndex(item => item.getId() < 0); assert.ok(i >= 0, 'inventory full'); items[i] = new core.Item(id, amount); },
    forceAdd(_player, item) {
      if (this.contains(item.getId()) || this.getFreeSlots() > 0) this.adds(item.getId(), item.getAmount());
      else ground.push(item.clone());
    },
    deleteNumber(id, amount) {
      const i = items.findIndex(item => item.getId() === id);
      assert.ok(i >= 0, `missing item ${id}`);
      const left = items[i].getAmount() - amount;
      items[i] = left > 0 ? new core.Item(id, left) : new core.Item(-1, 0);
    },
    clear() { items = Array.from({ length: size }, () => new core.Item(-1, 0)); },
  };
}

function player() {
  const attrs = new Map(), configs = new Map(), varbits = new Map(), xp = [], messages = [];
  let location = new core.Location(3221, 3473, 0), text = '', prompt = null;
  const ground = [];
  const inventory = container(28, ground), equipment = container(14);
  const banks = Array.from({ length: core.Bank.TOTAL_BANK_TABS }, () => container(100));
  let manager;
  const packet = new Proxy({
    sendConfig(id, value) { configs.set(id, value); return packet; },
    sendVarbit(id, value) { varbits.set(id, value); return packet; },
    getVarbit: id => varbits.get(id) ?? 0,
    getVarp: id => configs.get(id) ?? 0,
    sendString(value) { text = value; return packet; },
    sendInterfaceRemoval() { manager.reset(); prompt = null; return packet; },
  }, { get: (t, key) => t[key] ?? ((...args) => packet) });
  const p = {
    attrs, configs, varbits, xp, messages, inventory, equipment, ground, index: nextIndex++,
    getAttribute: key => attrs.get(key), setAttribute: (key, value) => attrs.set(key, value),
    getInventory: () => inventory, getEquipment: () => equipment, getBank: tab => banks[tab],
    getPacketSender: () => packet, getDialogueManager: () => manager,
    getSkillManager: () => ({ addExperiences: (skill, amount) => xp.push([skill.getIndex(), amount]), getMaxLevel: () => 99 }),
    getMovementQueue: () => ({ reset() { return this; }, addSteps(to) { location = to; return this; }, addCheckpoint(to) { location = to; return this; }, setBlockMovement() { return this; } }),
    getLocation: () => location, moveTo: to => { location = to; }, getArea: () => null, getPrivateArea: () => null, setArea: noop,
    isPlayer: () => true, isNpc: () => false, getAsPlayer: () => p, isRegistered: () => true,
    getUsername: () => 'q047', getDisplayName: () => 'q047', getIndex: () => p.index, setUntargetable: noop, setPositionToFace: noop,
    performAnimation: noop, forceChat: noop, sendMessage: value => messages.push(value), getCombat: () => ({ reset: noop }),
    getHitpoints: () => 99,
  };
  manager = new DialogueManager(p);
  Object.defineProperty(p, 'text', { get: () => text, set: value => { text = value; } });
  Object.defineProperty(p, 'prompt', { get: () => prompt, set: value => { prompt = value; } });
  Object.defineProperty(p, 'manager', { get: () => manager });
  return p;
}

function garden() {
  const h = harness(), p = player();
  (h.events['quest:is-complete'] ??= []).push(event => { if (event.key === 'creature_of_fenkenstrain') event.complete = true; });
  // Farming pours a charge for the shoot; it isn't loaded here.
  (h.events['farming:use-water'] ??= []).push(event => { event.used = true; });
  return { h, p };
}

const START_HOOK = 'quest:garden-of-tranquillity:start';
const STATE_KEY = 'quest.garden_of_tranquillity.state';


const scenarios = [
  { key: 'elstan', npc: () => N.ELSTAN, choice: "Okay, I'll grow you some marigolds.", crop: 'MARIGOLD', x: 3054, y: 3307, bit: 967, condition: 'SMBSOR' },
  { key: 'lyra', npc: () => N.LYRA, choice: "That's a deal - I'll grow a patch of onions for you.", crop: 'ONION', x: 3601, y: 3529, bit: 968, condition: 'gwlRoy' },
  { key: 'kragen', npc: () => N.KRAGEN, choice: "That's a deal - I'll let you know when your cabbages are ready.", crop: 'CABBAGE', x: 2669, y: 3378, bit: 971, condition: 'jGaiJa' },
];
function cropFixture(scenario) {
  const { h, p } = garden(); h.quest.setStage(p, 40);
  h.choice(p, scenario.npc(), scenario.choice);
  if (scenario.crop === 'MARIGOLD') p.inventory.adds(I.MARIGOLDS, 1);
  const patch = { crop: scenario.crop, x: scenario.x, y: scenario.y, z: 0, status: 'grown', plantedAt: Date.now() + 1 };
  p.farmingPatches = [patch];
  return { h, p, patch };
}
for (const s of scenarios) {
  test(`Garden: ${s.crop} uses actual growth immediately, not the vanilla timer`, () => {
    const { h, p } = cropFixture(s);
    assert.equal(h.answer(p, s.condition), true);
  });
  test(`Garden: ${s.crop} harvest stays credited after the patch is cleared and relogged`, () => {
    const { h, p, patch } = cropFixture(s);
    (h.events['farming:harvested'] ?? []).forEach(fn => fn({ player: p, crop: s.crop, patch }));
    p.farmingPatches = [];
    h.logout(p); h.login(p);
    assert.equal(h.answer(p, s.condition), true);
  });
  test(`Garden: ${s.crop} rejects wrong patch, dead crop and crops planted before agreement`, () => {
    const { h, p, patch } = cropFixture(s);
    const original = { ...patch };
    patch.x = 1; assert.equal(h.answer(p, s.condition), false);
    Object.assign(patch, original, { status: 'dead' }); assert.equal(h.answer(p, s.condition), false);
    Object.assign(patch, original, { plantedAt: 1 }); assert.equal(h.answer(p, s.condition), false);
    Object.assign(patch, original); assert.equal(h.answer(p, s.condition), true);
  });
}
test('Garden: legacy onion and cabbage reminders survive cleared patches and relog', () => {
  for (const s of scenarios.slice(1)) {
    const { h, p } = cropFixture(s);
    const g = require('../plugins/quests/quests/GardenOfTranquillity.Quest')._test;
    g.vset(p, s.bit, 2);
    p.farmingPatches = [];
    h.logout(p); h.login(p);
    assert.equal(h.answer(p, s.condition), true, s.key);
  }
});
test('Garden: Elstan has no legacy reminder shortcut', () => {
  const { h, p } = cropFixture(scenarios[0]);
  const g = require('../plugins/quests/quests/GardenOfTranquillity.Quest')._test;
  g.vset(p, 967, 2);
  p.farmingPatches = [];
  assert.equal(h.answer(p, scenarios[0].condition), false);
});
test('Garden: waiting alone does not prove an unplanted crop grew', () => {
  for (const s of scenarios) {
    const { h, p } = cropFixture(s); p.farmingPatches = [];
    h.advance(p, 90 * 60 * 1000);
    assert.equal(h.answer(p, s.condition), false);
  }
});
test('Garden: accelerated onions and cabbages issue their captured reminder once', () => {
  for (const s of scenarios.slice(1)) {
    const { h, p } = cropFixture(s);
    const g = require('../plugins/quests/quests/GardenOfTranquillity.Quest')._test;
    // The reminder's planting marker remains part of the capture contract.
    g.setTimer(p, s.key, Date.now());
    const tick = () => { for (const task of [...h.tasks]) if (task.isRunning()) task.tick(); };
    tick(); tick();
    assert.equal(p.varbits.get(s.bit), 2);
    assert.equal(p.messages.filter(line => line.includes('Perhaps I should check')).length, 1);
    tick(); assert.equal(p.messages.filter(line => line.includes('Perhaps I should check')).length, 1);
  }
});
function statueFixture() {
  const tasks = [], vars = new Map([[965, 2]]), positions = [], teleports = [];
  let loc = new core.Location(3235, 3226, 0), dest;
  const queue = { reset() { return this; }, addSteps(to) { dest = to; positions.push(to); return this; } };
  const npc = { getLocation: () => loc, getMovementQueue: () => queue, getSize: () => 1,
    setSpawnPosition() {}, moveTo(to) { teleports.push(to); loc = to; } };
  const p = { getLocation: () => new core.Location(3234, 3226, 0), performAnimation() {}, setPositionToFace() {},
    isRegistered: () => true, getPacketSender: () => ({ sendSound() {} }), getPrivateArea: () => null };
  const king = {}, saradomin = {};
  const api = { core: { ...core, RegionManager: { canMovestart: () => true }, TaskManager: { submit(t) { t.setRunning(true); tasks.push(t); } } } };
  const statues = require('../plugins/quests/garden/Statues.GardenOfTranquillity')(api, {
    sites: { king, saradomin, byCargo: () => king }, vget: (_p, bit) => vars.get(bit) ?? 0,
    trolleyOf: () => npc,
  });
  const tick = () => {
    if (dest) { loc = new core.Location(loc.getX() + Math.sign(dest.getX()-loc.getX()), loc.getY()+Math.sign(dest.getY()-loc.getY()), 0); }
    for (const t of [...tasks]) if (t.isRunning()) t.tick();
  };
  return { statues, p, npc, positions, teleports, tick, at: () => [loc.getX(), loc.getY()] };
}
for (const [action, distance] of [['push', 1], ['pull', -1], ['big-push', 4]]) {
  test(`Garden: trolley ${action} walks visibly instead of teleporting`, () => {
    const f = statueFixture(); f.statues.move(f.p, f.npc, action);
    assert.equal(f.positions.length, 1); assert.equal(f.teleports.length, 0);
    for (let i = 0; i < Math.abs(distance) + 1; i++) f.tick();
    assert.deepEqual(f.at(), [3235 + distance, 3226]);
    assert.equal(f.teleports.length, 0);
  });
}

function loadingFixture() {
  const { h, p } = garden(); h.quest.setStage(p, 40);
  p.inventory.adds(I.TROLLEY, 1); p.moveTo(new core.Location(3231, 3218, 0));
  const tick = (count) => { for (let i=0; i<count; i++) for (const task of [...h.tasks]) if (task.isRunning()) task.tick(); };
  return { h, p, tick };
}
test('Garden: loading a statue retains a scripted owner-only trolley throughout the captured sequence', () => {
  const { h, p, tick } = loadingFixture();
  h.itemOnObject(p, I.TROLLEY, 9251, 3231, 3217);
  tick(6);
  const trolley = h.npcs.at(-1);
  assert.ok(trolley); assert.equal(trolley.scripted, true);
  assert.ok(trolley.flags.has(core.NPC.WALK_THROUGH_ENTITIES_FLAG));
  assert.equal(trolley.owner, p); assert.equal(trolley.ownerOnly, true); assert.equal(trolley.wanderRadius, 0);
  assert.equal(p.inventory.getAmount(I.TROLLEY), 0);
  tick(8);
  assert.equal(trolley.removed, undefined);
  assert.equal(p.varbits.get(964), 1); assert.equal(p.varbits.get(965), 2);
});
test('Garden: a failed trolley spawn does not consume the trolley or hide the statue', () => {
  const { h, p, tick } = loadingFixture(); h.api.spawnNpc = () => null;
  h.itemOnObject(p, I.TROLLEY, 9251, 3231, 3217); tick(14);
  assert.equal(p.inventory.getAmount(I.TROLLEY), 1);
  assert.equal(p.varbits.get(964) ?? 0, 0); assert.equal(p.varbits.get(965) ?? 0, 0);
});

test('Garden: relog between harvest and reminder retains and delivers the pending notice once',()=>{
  for(const scenario of scenarios.slice(1)){
    const {h,p,patch}=cropFixture(scenario);
    (h.events['farming:harvested']??[]).forEach(fn=>fn({player:p,crop:scenario.crop,patch}));
    p.farmingPatches=[];h.logout(p);h.login(p);
    const tick=()=>{for(const task of [...h.tasks])if(task.isRunning())task.tick();};
    tick();tick();assert.equal(p.varbits.get(scenario.bit),2);
    assert.equal(p.messages.filter(line=>line.includes('Perhaps I should check')).length,1);
    tick();assert.equal(p.messages.filter(line=>line.includes('Perhaps I should check')).length,1);
  }
});
