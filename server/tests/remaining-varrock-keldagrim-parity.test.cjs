// From server/: node --test tests/remaining-varrock-keldagrim-parity.test.cjs (after yarn build).
// Route source: pinned Quest Helper (Zoinkwiz/quest-helper 06da90f) DefenderOfVarrock and
// TheGiantDwarf, plus the recorded transcript variants in npc-dialogues.json.
const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const path = require('node:path');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { DialogueManager } = require('../dist/game/model/dialogues/DialogueManager');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
const runtime = require('../plugins/quests/QuestRuntime');
const freeToAct = require('./free-to-act.cjs');
const { ItemOnGroundManager } = require('../dist/game/entity/impl/grounditem/ItemOnGroundManager');
const { Inventory } = require('../dist/game/model/container/impl/Inventory');
const { TaskManager } = require('../dist/game/task/TaskManager');
const { World } = require('../dist/game/World');
const core = PluginManager.getCoreApi();
const I = core.ItemIdentifiers, N = core.NpcIdentifiers, O = core.ObjectIdentifiers;
let nextIndex = 1;
const noop = () => {};
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  new NpcDefinitionLoader().load();
  require('../plugins/items/ItemDefinitionLoader.plugin').register({ log() {}, onPlayerLogin() {}, registerContentEndpoint() {} });
});

function harness(name) {
  const hooks = {}, events = {}, tasks = [], npcs = [], removed = [], ground = [], objects = [], npcActions = new Map(), namedObjects = new Map(), itemActions = new Map(), completedQuests = new Set(), worldItems = [];
  function registerGround(p, item, position) {
    const object = {
      removed: false,
      getItem: () => item,
      getOwner: () => p.getUsername(),
      getPosition: () => position,
      isPendingRemoval: () => object.removed,
    };
    worldItems.push(object);
    ground.push([p, item, position]);
    return object;
  }
  const api = new Proxy({
    core: {
      ...core,
      World: { ...core.World, getNpcsNear: () => npcs, getNpcs: () => npcs },
      TaskManager: {
        submit(task) { task.setRunning(true); tasks.push(task); },
        cancelTasks(key) { tasks.filter(task => task.key === key).forEach(task => task.stop()); },
      },
      ObjectManager: {
        register: object => objects.push(object), deregister: object => { const i = objects.indexOf(object); if (i >= 0) objects.splice(i, 1); },
        // The loc it gives way to is the map's own, which this list doesn't hold.
        replaceInPlace: outgoing => { const i = objects.indexOf(outgoing); if (i >= 0) objects.splice(i, 1); },
      },
      MapObjects: { ...core.MapObjects, get: () => null },
    },
    persistAttribute: noop,
    onItemAction: (target, actions) => {
      if (typeof target === 'function') (hooks.onItemAction ??= []).push(target);
      else itemActions.set(target, actions);
    },
    onNpcInteraction: (target, actions) => {
      if (typeof target === 'function') (hooks.onNpcInteraction ??= []).push(target);
      else npcActions.set(target, actions);
    },
    onNpcsInteraction: (names, actions) => {
      for (const name of names) npcActions.set(name, actions);
    },
    onCustomEvent: (key, fn) => (events[key] ??= []).push(fn),
    emitCustomEvent: (key, event) => {
      if (key === "quest:is-complete") event.complete = completedQuests.has(event.key);
      else if (key === "quest:is-started") event.started = completedQuests.has(event.key);
      else (events[key] ?? []).forEach(fn => fn(event));
    },
    getObjectManager: () => ({ register: object => objects.push(object), deregister: object => { const i = objects.indexOf(object); if (i >= 0) objects.splice(i, 1); } }),
    registerArea: area => (hooks.registerArea ??= []).push(area),
    getTaskManager: () => ({ submit: task => { task.setRunning(true); tasks.push(task); }, cancelTasks: noop }),
    onObjectInteraction: (target, actions) => {
      if (typeof target === 'function') (hooks.onObjectInteraction ??= []).push(target);
      else namedObjects.set(target, actions);
    },
    getItemOnGroundManager: () => ({
      registerLocation: (p, item, position) => registerGround(p, item, position),
      registerNonGlobals: (p, item, position) => { registerGround(p, item, position); },
      ownedBy: (name) => worldItems.filter((object) => !object.removed && object.getOwner() === name),
      deregister: (object) => {
        const index = worldItems.indexOf(object);
        if (index >= 0) worldItems.splice(index, 1);
        object.removed = true;
      },
    }),
    getWorld: () => ({ getItems: () => worldItems.filter(object => !object.removed) }),
    sendMultiChatboxPrompt(p, title, ...pairs) {
      p.prompt = { title, options: pairs.filter((_, i) => i % 2 === 0), pairs };
      return true;
    },
    spawnNpc(definition) {
      const location = new core.Location(definition.x, definition.y, definition.z);
      let at = location, following = null, area = null;
      // A walk is recorded and lands on its tile at once: the mock has no movement processing.
      const queue = { reset() { return queue; }, size: () => 0, addCheckpoint(to) { npc.walks.push(to); at = to; return queue; } };
      const index = 100 + npcs.length;
      const npc = {
        ...definition, getId: () => definition.id, getLocation: () => at, isRegistered: () => !npc.removed, remove: noop,
        moveTo: to => { at = to; }, setFollowing: target => { following = target; }, getFollowing: () => following,
        setMobileInteraction: noop, setPositionToFace: to => { npc.faces = to; }, getIndex: () => index,
        walks: [], animations: [], graphics: [], said: [], flags: new Map(),
        performGraphic: graphic => { npc.graphics.push(graphic?.getId?.() ?? graphic?.id); },
        performAnimation: animation => { npc.animations.push(animation?.getId?.()); },
        setNpcTransformationId: id => { npc.transformed = id; },
        getArea: () => area, getPrivateArea: () => area, setArea: value => { area = value; },
        isNpc: () => true, isPlayer: () => false, getAsNpc: () => npc, getMovementQueue: () => queue,
        setScriptedMovement: value => { npc.scripted = value; }, setFlag: (flag, on = true) => { npc.flags.set(flag, on); },
        setMovementSteps: steps => { npc.movementSteps = steps; }, forceChat: text => { npc.said.push(text); },
      };
      npcs.push(npc);
      return npc;
    },
    removeNpc: npc => { npc.removed = true; removed.push(npc); },
  }, { get: (target, key) => target[key] ?? ((...args) => (hooks[key] ??= []).push(args.find(x => typeof x === 'function'))) });
  for (const questName of (Array.isArray(name) ? name : [name])) {
    const loaded = questName.includes('/') ? require(`../plugins/${questName}`) : require(`../plugins/quests/quests/${questName}.Quest`);
    (typeof loaded === 'function' ? loaded : loaded.register)(api);
  }
  PluginManager.emitNpcDialogueCondition = event => {
    for (const fn of hooks.onNpcDialogueCondition ?? []) { const answer = fn(event); if (answer !== null && answer !== undefined) return answer; }
    return null;
  };
  const h = {
    api, hooks, events, tasks, npcs, removed, ground, objects, npcActions, namedObjects, itemActions, completedQuests, worldItems,
    quest: Array.isArray(name) ? runtime.getRegisteredQuests().find(q => q.key === 'defender_of_varrock') : runtime.getRegisteredQuests().at(-1),
    quests: runtime.getRegisteredQuests(),
    emit: (name, event) => (events[name] ?? []).forEach(fn => fn(event)),
    line(p, npcId, text) { const event = { player: p, npcId, text }; h.emit('npc-dialogue:line', event); return event; },
    action(p, npcId, stepId) {
      const event = { player: p, npcId, stepId, startedOn: p.getLocation().clone() };
      if (name === 'GiantDwarf') h.emit('npc-dialogue:line', { ...event, text: '' });
      h.emit('npc-dialogue:action', event);
      return event;
    },
    tick(count) { while (count-- > 0) [...tasks].forEach(task => task.tick()); },
    choose(p, text) {
      const prompt = p.prompt; assert.ok(prompt, `no menu for ${text}`);
      const index = prompt.options.findIndex(label => label === text);
      assert.ok(index >= 0, `missing ${text} in ${prompt.options}`);
      p.prompt = null; prompt.pairs[index * 2 + 1]();
    },
    continueUntil(p, predicate, limit = 120) {
      while (!predicate()) {
        assert.ok(limit-- > 0, `dialogue stalled at ${p.text}`);
        assert.ok(p.manager.getCurrent(), `dialogue ended at ${p.text}`);
        p.manager.advance();
      }
    },
    variant(p, npcId) {
      const choice = (hooks.onNpcDialogueVariant ?? []).map(fn => fn({ player: p, npcId })).find(Boolean);
      assert.ok(choice);
      runtime.startTranscript(api, p, npcId, name === 'GiantDwarf' ? 'The Giant Dwarf' : name, choice);
      return choice;
    },
    object(p, objectId, option = 'Inspect', x = 0, y = 0) {
      const event = { player: p, objectId, option, definition: { getId: () => objectId, getInteractions: () => [option] }, location: { x, y, z: 0 }, handled: false };
      for (const fn of hooks.onObjectInteraction ?? []) { fn(event); if (event.handled) break; }
      return event;
    },
  };
  return h;
}

function player() {
  const attrs = new Map(), items = new Map(), configs = new Map(), varbits = new Map(), log = [], xp = [], levels = new Map();
  let location = new core.Location(3210, 3220, 0);
  const inv = {
    getAmount: id => items.get(id) ?? 0,
    contains: id => (items.get(id) ?? 0) > 0,
    getFreeSlots: () => (p.full ? 0 : 28),
    isFull: () => Boolean(p.full),
    getItems: () => [...items].filter(([, amount]) => amount > 0).map(([id, amount]) => ({ getId: () => id, getAmount: () => amount, getDefinition: () => core.ItemDefinition.forId(id) })),
    getSlotForItemId(id) { return this.getItems().findIndex(item => item.getId() === id); },
    deleteAtSlot(slot, amount = 1) { this.deleteNumber(this.getItems()[slot].getId(), amount); },
    adds(id, amount) { items.set(id, (items.get(id) ?? 0) + amount); },
    getAddableAmount(item) { return item.getAmount(); },
    add(item) { this.adds(item.getId(), item.getAmount()); },
    deleteNumber(id, amount) { assert.ok((items.get(id) ?? 0) >= amount, `missing item ${id}`); items.set(id, items.get(id) - amount); },
    refreshItems: noop,
  };
  const packet = new Proxy({
    sendConfig(id, value) { configs.set(id, value); return packet; },
    sendVarbit(id, value) { varbits.set(id, value); return packet; },
    getVarp(id) { return configs.get(id); },
    getChatboxGroupId() { return -1; },
    withChatboxOwner(owner, present) { present(); return packet; },
    hasInputPrompt: () => false,
    getOpenSubInterfaces: () => [],
    getInterruptibleInterfaceOpens: () => 0,
    sendString(text, uid) { if ([6, 3, 2].some(child => [217, 231, 229, 193].some(group => uid === (group << 16 | child)))) p.text = text; log.push(['text', uid, text]); return packet; },
    sendInterfaceRemoval() { p.manager.reset(); p.prompt = null; return packet; },
  }, { get: (t, key) => t[key] ?? ((...args) => { log.push([key, ...args]); return packet; }) });
  const p = {
    attrs, items, configs, varbits, log, xp, levels, messages: [], prompt: null, text: '', index: nextIndex++,
    getAttribute: key => attrs.get(key), setAttribute: (key, value) => attrs.set(key, value),
    getInventory: () => inv,
    getBanks: () => [{ getAmount: id => p.bank?.get(id) ?? 0 }],
    getCarriedWeightGrams: () => inv.getItems().reduce((sum, item) => sum + core.ItemDefinition.forId(item.getId()).getWeight() * item.getAmount(), 0),
    getEquipment: () => ({ getItems: () => [], get: () => null, getAmount: () => 0, refreshItems: noop }),
    getPacketSender: () => packet, getDialogueManager: () => p.manager,
    getSkillManager: () => ({
      addExperiences: (skill, amount) => xp.push([skill.getIndex(), amount]),
      getCurrentLevel: skill => levels.get(skill.getIndex()) ?? 99,
      getMaxLevel: skill => levels.get(skill.getIndex()) ?? 99,
    }),
    getMovementQueue: () => ({ size() { return 0; }, reset() { return this; }, setBlockMovement() { return this; }, getBlockMovementGeneration: () => 0 }),
    getForceMovement: () => null,
    getLocation: () => location, moveTo: to => { location = to; },
    getArea: () => null, getPrivateArea: () => null, setArea: noop, getIndex: () => p.index, getSpellbook: () => p.spellbook ?? core.MagicSpellbook.NORMAL, getWeapon: () => ({ getCategory: () => 0 }),
    isPlayer: () => true, isNpc: () => false, getAsPlayer: () => p, isRegistered: () => true, getHitpoints: () => 99, performAnimation: animation => (p.animations ??= []).push(animation.getId()),
    getUsername: () => p.username ?? 'Parity', getDisplayName: () => p.username ?? 'Parity', getAppearance: () => ({ isMale: () => true }),
    setPositionToFace: noop, forceChat: noop, sendMessage: text => p.messages.push(text),
  };
  p.manager = new DialogueManager(p);
  return freeToAct(p);
}

// ---------------------------------------------------------------- Giant Dwarf

function giantDwarfRequirements(p, overrides = {}) {
  const levels = { CRAFTING: 12, FIREMAKING: 16, MAGIC: 33, THIEVING: 14, ...overrides };
  for (const [skill, level] of Object.entries(levels)) p.levels.set(core.Skill[skill].getIndex(), level);
  p.spellbook = core.MagicSpellbook.NORMAL;
}

test('Giant Dwarf start moves the boat ride to Blasidar and refuses to rewind', () => {
  const h = harness('GiantDwarf'), p = player();
  giantDwarfRequirements(p);
  assert.equal(h.variant(p, N.DWARVEN_BOATMAN_3), 'starting-off-talking-to-dwarven-boatman');
  h.emit('npc-dialogue:choice', { player: p, npcId: N.DWARVEN_BOATMAN_3, option: 'Yes.' });
  assert.equal(h.quest.getStage(p), 5);
  p.log.length = 0;
  h.action(p, N.DWARVEN_BOATMAN_3, 'TWPrRb');
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [3210, 3220],
    'a completion action without an active boat scene must not teleport');
  // This harness does not run the boat scene; exercise its explicit Skip option.
  h.action(p, N.DWARVEN_BOATMAN_3, 'rbNSPj');
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [2827, 10214], 'the boat arrives at the Black Guard');
  h.emit('npc-dialogue:choice', { player: p, npcId: N.DWARVEN_BOATMAN_3, option: 'Yes, I will do this.' });
  assert.equal(h.quest.getStage(p), 10);
  assert.equal(h.variant(p, N.BLASIDAR_THE_SCULPTOR), 'starting-off-talking-to-blasidar-the-sculptor');
  h.emit('npc-dialogue:choice', { player: p, npcId: N.BLASIDAR_THE_SCULPTOR, option: 'Yes, I will do this.' });
  assert.equal(h.quest.getStage(p), 20);
  h.emit('npc-dialogue:choice', { player: p, npcId: N.DWARVEN_BOATMAN_3, option: 'Yes.' });
  assert.equal(h.quest.getStage(p), 20, 'the start choice must not rewind progress');
});

// These two exchanges carry the same item objects and slots across a held scene.
function exchangePlayer() {
  const p = player(), inventory = p.getInventory(), copies = new Map();
  inventory.getItems = () => [...p.items].map(([id, amount]) => {
    if (!copies.has(id)) copies.set(id, { getId: () => id, getAmount: () => p.items.get(id) });
    return copies.get(id);
  });
  inventory.getSlotForItemId = id => inventory.getItems().findIndex(item => item.getId() === id && item.getAmount() > 0);
  p.getCarriedWeightGrams = () => 0;
  p.getForceMovementGeneration = () => 0;
  const queue = p.getMovementQueue();
  queue.isMovementBlocked = () => false;
  p.getMovementQueue = () => queue;
  let mount;
  Object.assign(p.getPacketSender(), {
    getSubInterfaceAt: () => mount, mountSubInterface: () => (mount = {}),
    watchCamera: () => () => true, getBusyWrites: () => 0, getMinimapStateWrites: () => 0,
    isBusyModal: () => false, getVarbit: id => p.varbits.get(id) ?? 0,
  });
  return p;
}

test('Giant Dwarf clothes chain requires the book, fuel and 200 coins without eating them early', t => {
  const h = harness('GiantDwarf'), p = exchangePlayer();
  h.quest.setStage(p, 20);
  h.emit('npc-dialogue:choice', { player: p, npcId: N.VERMUNDI, option: "Yes, I'm looking for some special clothes." });
  h.emit('npc-dialogue:choice', { player: p, npcId: N.LIBRARIAN, option: "Do you know anything about King Alvis' clothes?" });
  const shelf = h.object(p, O.BOOKCASE_19, 'Climb');
  assert.equal(shelf.handled, true);
  assert.equal(p.items.get(I.BOOK_ON_COSTUMES), 1);
  h.action(p, N.VERMUNDI, 'pJyVnt');
  assert.equal(p.items.get(I.BOOK_ON_COSTUMES), 0);
  assert.equal(p.varbits.get(584), 1);
  h.line(p, N.VERMUNDI, "I only have one small problem, you see... I've run out of fuel for my spinning machine.").after();
  const machine = id => {
    const itemSlot = p.getInventory().getSlotForItemId(id), item = p.getInventory().getItems()[itemSlot];
    for (const fn of h.hooks.onItemOnObject) fn({ player: p, itemId: id, itemSlot, item, objectId: O.SPINNING_MACHINE });
  };
  p.items.set(I.COAL, 1);
  p.items.set(I.TINDERBOX, 1);
  machine(I.COAL);
  assert.equal(p.attrs.get('quest.giant_dwarf.machine'), undefined, 'coal without logs must not fuel the machine');
  p.items.set(I.LOGS, 1);
  machine(I.COAL);
  h.tick(2);
  assert.equal(p.attrs.get('quest.giant_dwarf.machine'), 1);
  t.mock.method(Math, 'random', () => 0);
  p.levels.set(core.Skill.FIREMAKING.getIndex(), 15);
  machine(I.TINDERBOX);
  h.tick(20);
  assert.ok(p.messages.includes('...but fail miserably.'));
  assert.notEqual(p.attrs.get('quest.giant_dwarf.machine'), 2, 'Firemaking 15 must not light the machine');
  p.levels.set(core.Skill.FIREMAKING.getIndex(), 16);
  machine(I.TINDERBOX);
  h.tick(20);
  assert.equal(p.attrs.get('quest.giant_dwarf.machine'), 2);
  h.action(p, N.VERMUNDI, 'xcf363');
  assert.equal(p.items.get(I.EXQUISITE_CLOTHES), undefined, 'no clothes without payment');
  p.items.set(I.COINS, 200);
  h.action(p, N.VERMUNDI, 'xcf363');
  assert.equal(p.items.get(I.COINS), 0);
  assert.equal(p.items.get(I.EXQUISITE_CLOTHES), 1);
});

function fullGiantDwarfInventory(p, coins) {
  const inventory = new Inventory(p);
  inventory.resetItems();
  for (let i = 0; i < 28 - 1; i++) inventory.adds(I.BONES, 1);
  inventory.adds(I.COINS, coins);
  p.getInventory = () => inventory;
  return inventory;
}

test('Giant Dwarf clothes purchase keeps coins when a full bag leaves no room for the clothes', () => {
  const h = harness('GiantDwarf'), p = player();
  const inventory = fullGiantDwarfInventory(p, 201);
  assert.equal(inventory.getFreeSlots(), 0);
  h.action(p, N.VERMUNDI, 'xcf363');
  assert.equal(inventory.getAmount(I.COINS), 201, 'the fee must not be taken without room for the clothes');
  assert.equal(inventory.getAmount(I.EXQUISITE_CLOTHES), 0);
  assert.notEqual(p.attrs.get('quest.giant_dwarf.clothes'), 5);
  assert.ok(p.messages.includes("You couldn't hold all those items."));

  inventory.deleteNumber(I.BONES, 1);
  h.action(p, N.VERMUNDI, 'xcf363');
  assert.equal(inventory.getAmount(I.COINS), 1);
  assert.equal(inventory.getAmount(I.EXQUISITE_CLOTHES), 1);
  assert.equal(p.attrs.get('quest.giant_dwarf.clothes'), 5);

  h.action(p, N.VERMUNDI, 'xcf363');
  assert.equal(inventory.getAmount(I.COINS), 1, 'a retry must not take another fee');
  assert.equal(inventory.getAmount(I.EXQUISITE_CLOTHES), 1, 'a retry must not duplicate the clothes');
});

test('Giant Dwarf clothes purchase still succeeds when exactly 200 coins free a slot', () => {
  const h = harness('GiantDwarf'), p = player();
  const inventory = fullGiantDwarfInventory(p, 200);
  assert.equal(inventory.getFreeSlots(), 0);
  h.action(p, N.VERMUNDI, 'xcf363');
  assert.equal(inventory.getAmount(I.COINS), 0);
  assert.equal(inventory.getAmount(I.EXQUISITE_CLOTHES), 1);
  assert.equal(p.attrs.get('quest.giant_dwarf.clothes'), 5);
});

test('Giant Dwarf boots need Thieving, support Telekinetic Grab and combine once', () => {
  const h = harness('GiantDwarf'), p = player();
  h.quest.setStage(p, 20);
  h.emit('npc-dialogue:choice', { player: p, npcId: N.SARO, option: "Yes, I'm looking for a pair of special boots." });
  h.api.core.World.getPlayers = () => new Map([[p.getIndex(), p]]);
  p.getInterfaceId = () => -1;
  const pickup = id => { const event = { player: p, groundItemId: id, location: { x: 2838, y: 10220, z: 0 }, handled: false }; (h.hooks.onGroundItemPickup ?? []).forEach(fn => fn(event)); return event; };
  p.levels.set(core.Skill.THIEVING.getIndex(), 13);
  const blocked = pickup(I.LEFT_BOOT);
  assert.equal(blocked.handled, true);
  assert.ok(p.messages.some(message => message.includes('Thieving level of 14')));
  p.levels.set(core.Skill.THIEVING.getIndex(), 14);
  assert.equal(pickup(I.LEFT_BOOT).handled, false);
  p.items.set(I.LEFT_BOOT, 1);
  p.items.set(I.RIGHT_BOOT, 1);
  h.emit('magic:telekinetic-grab', { player: p, itemId: I.RIGHT_BOOT });
  h.tick(1); // the pair is made on the tick after the grab
  // Wiki (Left boot): with both boots they turn into the pair by themselves.
  assert.equal(p.items.get(I.LEFT_BOOT), 0);
  assert.equal(p.items.get(I.RIGHT_BOOT), 0);
  assert.equal(p.items.get(I.EXQUISITE_BOOTS), 1);
  assert.equal(p.varbits.get(2782), 1);
});

test('Giant Dwarf start rejects missing skills and a non-standard spellbook', () => {
  const h = harness('GiantDwarf'), p = player();
  giantDwarfRequirements(p, { CRAFTING: 11 });
  h.variant(p, N.DWARVEN_BOATMAN_3);
  h.emit('npc-dialogue:choice', { player: p, npcId: N.DWARVEN_BOATMAN_3, option: 'Yes.' });
  assert.equal(h.quest.getStage(p), 0);
  assert.ok(p.messages.some(message => message.includes('12 Crafting')));
  giantDwarfRequirements(p);
  p.spellbook = core.MagicSpellbook.ANCIENT;
  h.emit('npc-dialogue:choice', { player: p, npcId: N.DWARVEN_BOATMAN_3, option: 'Yes.' });
  assert.equal(h.quest.getStage(p), 0);
  assert.ok(p.messages.some(message => message.includes('standard spellbook')));
  p.spellbook = core.MagicSpellbook.NORMAL;
  h.emit('npc-dialogue:choice', { player: p, npcId: N.DWARVEN_BOATMAN_3, option: 'Yes.' });
  assert.equal(h.quest.getStage(p), 5);
});

test('Giant Dwarf telegrab hands back early, duplicate and spotted grabs so the boot stays reclaimable', () => {
  const h = harness('GiantDwarf'), p = player();
  const grab = () => { p.items.set(I.RIGHT_BOOT, (p.items.get(I.RIGHT_BOOT) ?? 0) + 1); h.emit('magic:telekinetic-grab', { player: p, itemId: I.RIGHT_BOOT }); };
  grab();
  assert.equal(p.items.get(I.RIGHT_BOOT), 0, 'the pre-quest grab is removed');
  assert.equal(h.ground.length, 1, 'the pre-quest boot is put back on the ground');
  h.quest.setStage(p, 20);
  h.emit('npc-dialogue:choice', { player: p, npcId: N.SARO, option: "Yes, I'm looking for a pair of special boots." });
  // He starts his round looking north, towards the boot's table from here.
  const dromund = h.api.spawnNpc({ id: N.DROMUND, x: 2835, y: 10225, z: 0 });
  {
    grab();
    assert.equal(p.items.get(I.RIGHT_BOOT), 0, 'Dromund takes a spotted boot back');
    assert.equal(h.ground.length, 2, 'a spotted grab restores the ground item');
    dromund.moveTo(new core.Location(2840, 10227, 0)); // past it
    grab();
    assert.equal(p.items.get(I.RIGHT_BOOT), 1, 'an unseen grab keeps one boot');
    assert.equal(h.ground.length, 2, 'a successful grab does not duplicate the ground item');
    grab();
    assert.equal(p.items.get(I.RIGHT_BOOT), 1, 'a second grab cannot duplicate the boot');
    assert.equal(h.ground.length, 3, 'the duplicate is restored to the ground');
  }
});

test('Giant Dwarf axe needs sapphires, iron and the full model hand-in', () => {
  const h = harness('GiantDwarf'), p = exchangePlayer();
  h.quest.setStage(p, 20);
  h.line(p, N.SANTIRI, "I will entrust you with King Alvis' battleaxe.");
  assert.equal(p.items.get(I.DWARVEN_BATTLEAXE), undefined, 'not before his talk is over');
  h.line(p, N.SANTIRI, 'Thank you. I will not disappoint you.').after();
  assert.equal(p.items.get(I.DWARVEN_BATTLEAXE), 1);
  const useSapphires = () => (h.hooks.onItemOnItem ?? []).forEach(fn => fn({
    player: p, usedItemId: I.SAPPHIRE, usedWithItemId: I.DWARVEN_BATTLEAXE,
    usedItem: p.getInventory().getItems()[p.getInventory().getSlotForItemId(I.SAPPHIRE)],
    usedWithItem: p.getInventory().getItems()[p.getInventory().getSlotForItemId(I.DWARVEN_BATTLEAXE)],
    usedItemSlot: p.getInventory().getSlotForItemId(I.SAPPHIRE), usedWithItemSlot: p.getInventory().getSlotForItemId(I.DWARVEN_BATTLEAXE),
  }));
  p.levels.set(core.Skill.CRAFTING.getIndex(), 11);
  useSapphires();
  assert.equal(p.items.get(I.DWARVEN_BATTLEAXE), 1);
  p.levels.set(core.Skill.CRAFTING.getIndex(), 12);
  p.items.set(I.SAPPHIRE, 2);
  useSapphires();
  assert.equal(p.items.get(I.DWARVEN_BATTLEAXE), 1);
  p.items.set(I.SAPPHIRE, 3);
  useSapphires();
  assert.equal(p.items.get(I.DWARVEN_BATTLEAXE_3), 1);
  assert.equal(p.items.get(I.SAPPHIRE), 0);
  p.items.set(I.IRON_BAR, 1);
  assert.equal(h.action(p, N.THURGO, 'zNGGt4').end, true, 'no repair before his pie');
  p.attrs.set('quest.giant_dwarf.pie', true);
  let resumed = false;
  h.action(p, N.THURGO, 'zNGGt4').wait(() => { resumed = true; });
  assert.equal(p.items.get(I.IRON_BAR), 1, 'not until the screen has gone dark');
  h.tick(5);
  assert.equal(resumed, true);
  assert.equal(p.items.get(I.DWARVEN_BATTLEAXE_4), 1);
  assert.equal(p.items.get(I.IRON_BAR), 0);
  for (const [step, item] of [['n9xSMg', I.EXQUISITE_CLOTHES], ['LnIhkv', I.EXQUISITE_BOOTS], ['JeBfp-', I.DWARVEN_BATTLEAXE_4]]) {
    p.items.set(item, 1);
    h.action(p, N.RIKI_THE_SCULPTORS_MODEL, step);
    assert.equal(p.items.get(item), 0);
  }
  assert.equal(p.attrs.get('quest.giant_dwarf.model'), 7);
  assert.equal(p.varbits.get(576), 7);
});

test('Giant Dwarf consortium tasks, joining and the meeting reward exactly once', () => {
  const h = harness('GiantDwarf'), p = player();
  h.quest.setStage(p, 30);
  const secretary = N.PURPLE_PEWTER_SECRETARY;
  const talk = (npcId, actions = ['Talk-to']) => (h.hooks.onNpcInteraction ?? []).forEach(fn => fn({ player: p, npcId, clickType: 1, definition: { getActions: () => actions } }));
  talk(secretary);
  assert.equal(p.attrs.get('quest.giant_dwarf.company'), undefined, 'company is chosen when a task is taken');
  h.line(p, secretary, 'We need 3 copper ore in the next [number] minutes.');
  h.emit('npc-dialogue:choice', { player: p, npcId: secretary, option: "I'll take it." });
  assert.equal(p.attrs.get('quest.giant_dwarf.company'), 1);
  assert.equal(p.attrs.get('quest.giant_dwarf.task-active'), true);
  const ore = Number(p.attrs.get('quest.giant_dwarf.task-item'));
  const amount = Number(p.attrs.get('quest.giant_dwarf.task-amount'));
  p.items.set(ore, amount);
  h.line(p, secretary, "I've completed your task! Here is your ore!");
  assert.equal(p.attrs.get('quest.giant_dwarf.points'), 20);
  assert.equal(p.items.get(ore), 0);
  p.attrs.set('quest.giant_dwarf.points', 100);
  h.emit('npc-dialogue:choice', { player: p, npcId: N.PURPLE_PEWTER_DIRECTOR_3, option: "I'd like to officially join your company." });
  assert.equal(p.attrs.get('quest.giant_dwarf.joined'), true);
  h.emit('npc-dialogue:choice', { player: p, npcId: N.PURPLE_PEWTER_DIRECTOR_3, option: 'Yes! Long live the [company name]!' });
  assert.equal(h.quest.getStage(p), 40);
  assert.equal(h.variant(p, N.COMMANDER_VELDABAN), 'art-by-committee-talking-to-commander-veldaban');
  h.action(p, N.COMMANDER_VELDABAN, 'lEFN0h');
  assert.equal(h.quest.getStage(p), 50);
  assert.deepEqual(p.xp.map(([id]) => id).sort(), [core.Skill.CRAFTING.getIndex(), core.Skill.FIREMAKING.getIndex(), core.Skill.MAGIC.getIndex(), core.Skill.MINING.getIndex(), core.Skill.SMITHING.getIndex(), core.Skill.THIEVING.getIndex()].sort());
  h.action(p, N.COMMANDER_VELDABAN, 'lEFN0h');
  assert.equal(p.xp.length, 6, 'completion reward must not repeat');
});

function takeOreTask(h, p, secretary) {
  h.line(p, secretary, 'We need 3 copper ore in the next [number] minutes.');
  h.emit('npc-dialogue:choice', { player: p, npcId: secretary, option: "I'll take it." });
  assert.equal(p.attrs.get('quest.giant_dwarf.task-active'), true);
}

function secretaryTalk(h, p, name, npcId) {
  const event = { player: p, npcId, clickType: 1, handled: false, definition: { getName: () => name, getActions: () => ['Talk-to'] } };
  h.npcActions.get(name)['Talk-to'](event);
  return event;
}

test('Giant Dwarf consortium task: the Wiki time limit, then a silent fail with the -2 on the next talk', () => {
  const h = harness('GiantDwarf'), p = player();
  h.quest.setStage(p, 30);
  const secretary = N.PURPLE_PEWTER_SECRETARY;
  const before = Date.now();
  takeOreTask(h, p, secretary);
  const amount = Number(p.attrs.get('quest.giant_dwarf.task-amount'));
  const deadline = Number(p.attrs.get('giant-dwarf:task-deadline'));
  // Wiki: ore tasks 10 minutes plus an extra minute per item requested.
  assert.ok(deadline >= before + (10 + amount) * 60_000 && deadline <= Date.now() + (10 + amount) * 60_000, 'ore time limit');
  p.attrs.set('quest.giant_dwarf.points', 50);
  secretaryTalk(h, p, 'Purple Pewter Secretary', secretary);
  assert.equal(p.attrs.get('quest.giant_dwarf.task-active'), true, 'still in time: kept');
  p.manager.reset();
  p.attrs.set('giant-dwarf:task-deadline', Date.now() - 1);
  const messages = p.messages.length;
  secretaryTalk(h, p, 'Purple Pewter Secretary', secretary);
  assert.equal(p.attrs.get('quest.giant_dwarf.task-active'), false, 'timed out: cleared');
  assert.equal(Number(p.attrs.get('quest.giant_dwarf.task-amount')), 0);
  assert.equal(p.attrs.get('quest.giant_dwarf.points'), 48, 'failing costs 2 points');
  assert.equal(p.messages.length, messages, 'no message');
});

test('Giant Dwarf consortium: talking to a secretary of another company with a task cancels it (-2 to the old company) and switches', () => {
  const h = harness('GiantDwarf'), p = player();
  h.quest.setStage(p, 30);
  takeOreTask(h, p, N.PURPLE_PEWTER_SECRETARY);
  p.attrs.set('quest.giant_dwarf.points', 50);
  const event = secretaryTalk(h, p, 'Yellow Fortune Secretary', N.YELLOW_FORTUNE_SECRETARY);
  assert.equal(event.handled, true, 'the other secretary talks');
  assert.equal(p.attrs.get('quest.giant_dwarf.company'), 2, 'switched');
  assert.equal(p.attrs.get('quest.giant_dwarf.task-active'), false, 'the old task is cancelled');
  assert.equal(p.attrs.get('giant-dwarf:company-points')[1], 48, 'the old company keeps its score less 2');
  assert.equal(p.attrs.get('quest.giant_dwarf.points'), 0, 'the new company starts from its own score');
});

test('Giant Dwarf current Reldo, grams weight gate and director dispatch use registered hooks', () => {
  const h = harness('GiantDwarf'), p = player();
  h.quest.setStage(p, 20);
  p.attrs.set('quest.giant_dwarf.axe-librarian', true);
  const reldo = h.hooks.onNpcDialogueVariant.map(fn => fn({ player: p, npcId: 22428 })).find(Boolean);
  assert.equal(reldo, 'an-axe-fit-for-a-king-talking-to-reldo-with-the-knight-s-sword-incomplete', 'current Varrock Reldo id is dispatched');

  p.attrs.set('quest.giant_dwarf.librarian', true);
  for (const [id, amount] of [[1511,1],[453,1],[2351,1],[1607,3],[2325,1],[590,1]]) p.items.set(id, amount);
  const drain = () => { for (let i = 0; i < 30 && p.manager.getCurrent(); i++) p.manager.advance(); };
  h.object(p, 6092, 'Climb', 2859, 10228); drain();
  assert.equal(p.items.get(I.BOOK_ON_COSTUMES), 1, 'ordinary under-30kg supplies allow the book');

  const heavy = player();
  h.quest.setStage(heavy, 20);
  heavy.attrs.set('quest.giant_dwarf.librarian', true);
  heavy.items.set(2359, 25); // mithril bars, over 30kg in cache grams
  h.object(heavy, 6092, 'Climb', 2859, 10228);
  for (let i = 0; i < 30 && heavy.manager.getCurrent(); i++) heavy.manager.advance();
  assert.equal(heavy.items.get(I.BOOK_ON_COSTUMES), undefined);
  assert.match(heavy.text, /flimsy/);

});

test('Giant Dwarf director named dispatch handles company3 tasks and join, and defers inactive/other companies', () => {
  const h = harness('GiantDwarf');
  const directorEvent = (p) => ({
    player: p, npc: { getContentId: () => N.BLUE_OPAL_DIRECTOR_2 },
    npcId: N.BLUE_OPAL_DIRECTOR_2, clickType: 1, handled: false,
    definition: { getName: () => 'Blue Opal Director', getActions: () => ['Talk-to'] },
  });
  const talk = h.npcActions.get('Blue Opal Director')['Talk-to'];

  const inactive = player(); h.quest.setStage(inactive, 20); inactive.attrs.set('quest.giant_dwarf.company', 3);
  const inactiveEvent = directorEvent(inactive);
  talk(inactiveEvent);
  assert.equal(inactiveEvent.handled, false, 'inactive stage defers to normal dialogue');

  const other = player(); h.quest.setStage(other, 30); other.attrs.set('quest.giant_dwarf.company', 2); other.attrs.set('quest.giant_dwarf.points', 80);
  const otherEvent = directorEvent(other);
  talk(otherEvent);
  assert.equal(otherEvent.handled, false, 'a different company director defers');

  const task = player(); h.quest.setStage(task, 30);
  task.attrs.set('quest.giant_dwarf.company', 3);
  task.attrs.set('quest.giant_dwarf.points', 80);
  const taskEvent = directorEvent(task);
  talk(taskEvent);
  assert.equal(taskEvent.handled, true);
  h.continueUntil(task, () => Boolean(task.prompt));
  h.choose(task, 'Do you have any more tasks for me?');
  h.continueUntil(task, () => Boolean(task.prompt));
  h.choose(task, "I'll take it.");
  assert.equal(task.attrs.get('quest.giant_dwarf.task-active'), true, 'director task accepted');
  const itemId = Number(task.attrs.get('quest.giant_dwarf.task-item'));
  const amount = Number(task.attrs.get('quest.giant_dwarf.task-amount'));
  task.items.set(itemId, amount);
  h.line(task, N.BLUE_OPAL_DIRECTOR_2, "I've completed your task! Here are your bars!");
  assert.equal(task.attrs.get('quest.giant_dwarf.points'), 92);
  const invitation = 'Have you ever considered joining the [company name], [player name]? You would truly make a marvelous member.';
  assert.equal(h.line(task, N.BLUE_OPAL_DIRECTOR_2, invitation).skip, true, 'no invitation the director would then refuse');
  task.attrs.set('quest.giant_dwarf.points', 100);
  assert.notEqual(h.line(task, N.BLUE_OPAL_DIRECTOR_2, invitation).skip, true, 'invited at 100 points');

  const join = player(); h.quest.setStage(join, 30);
  join.attrs.set('quest.giant_dwarf.company', 3);
  join.attrs.set('quest.giant_dwarf.points', 100);
  const joinEvent = directorEvent(join);
  talk(joinEvent);
  h.continueUntil(join, () => Boolean(join.prompt));
  h.choose(join, "I'd like to officially join your company.");
  h.continueUntil(join, () => Boolean(join.prompt));
  assert.equal(join.attrs.get('quest.giant_dwarf.joined'), true, 'director join is recorded');
  h.choose(join, 'Blasidar the sculptor has sent me.');
  h.continueUntil(join, () => Boolean(join.prompt));
  h.choose(join, 'I would support you.');
  h.continueUntil(join, () => Boolean(join.prompt));
  h.choose(join, 'Yes! Long live the Blue Opal!');
  h.continueUntil(join, () => h.quest.getStage(join) === 40);
  assert.equal(h.quest.getStage(join), 40, 'director support advances to the meeting stage');
});

test('Giant Dwarf declined Veldaban task can be accepted on the next talk', () => {
  const h = harness('GiantDwarf'), p = player();
  h.quest.setStage(p, 5);
  const veldaban = h.npcActions.get('Commander Veldaban')['Talk-to'];
  const event = { player: p, npcId: N.COMMANDER_VELDABAN, clickType: 1, definition: { getActions: () => ['Talk-to'] }, handled: false };
  assert.equal(veldaban(event), true);
  assert.equal(event.handled, true);
  h.continueUntil(p, () => Boolean(p.prompt));
  h.choose(p, 'Yes, I will do this.');
  assert.equal(h.quest.getStage(p), 10);
});

// --------------------------------------------------------- Defender of Varrock

const DOV_PLANT_START = 50662;
const DOV_BOULDER = 50664;
const DOV_PLANT_KEY = 50669;
const DOV_BUSH_SOUTH = 50670;
const DOV_BUSH_GATE = 50667;
const DOV_BUSH_EAST = 50668;
const DOV_TRAPDOOR = 50689;
const DOV_GATE_1 = O.GATE_290, DOV_GATE_2 = O.GATE_291;
const DOV_BALCONY_1 = O.BALCONY, DOV_BALCONY_2 = O.BALCONY_5;
const ARRAV_LINE = "I'm sorry, he calls to me";
const DOV_FOLLOWING = 'defender-of-varrock:elias-following';
const BALCONY_LINE = "Very well. I'll meet you in the palace";

function defenderRequirements(h, p, { missingQuest, smithing = 55, hunter = 52 } = {}) {
  p.levels.set(core.Skill.SMITHING.getIndex(), smithing);
  p.levels.set(core.Skill.HUNTER.getIndex(), hunter);
  for (const key of ['temple_of_ikov', 'below_ice_mountain', 'family_crest', 'garden_of_tranquillity', 'what_lies_below', 'romeo_and_juliet', 'demon_slayer']) h.completedQuests.add(key);
  h.completedQuests.add('shield_of_arrav');
  p.attrs.set('shield-of-arrav.gang', 2);
  if (missingQuest) h.completedQuests.delete(missingQuest);
}

// ---- Defender of Varrock fixtures (issue 7614: the base as a private copy, cutscenes in QuestScenes) ----
const DOV_SCENES = require('../plugins/quests/data/defender-of-varrock-scenes.json');
const DOV_BITS = 'quest.defender_of_varrock.bits', DOV_SCHEMA = 'defender-of-varrock:schema', DOV_EXIT = 'defender-of-varrock:scene-exit';
const DOV_BIT = { ENTERED: 1 << 0, GATE_1: 1 << 1, GATE_2: 1 << 2, BALCONY_1: 1 << 3, BALCONY_2: 1 << 4, UNLOCKED: 1 << 7 };
const DOV_TRAIL = [9659, 9660, 9661, 9662, 9663, 9664];
const DOV_CLUES = [[50094, 3280, 3516], [50084, 3260, 3514], [50094, 3269, 3480], [50096, 3293, 3463], [50090, 3325, 3470], [50092, 3349, 3495]];
const DOV_INSPECT_SEQ = 5216, DOV_INSPECT_TICKS = 2;
const DOV_BASE_AREA = 'defender-of-varrock-base scene';

/**
 * The Defender mock player: the shared mock plus what a private copy and a cutscene call (its area, a readable movement
 * block and targetability, the walk the Dream Theatre makes). Its save is on the current schema unless a test says otherwise.
 */
function dovPlayer() {
  const p = player();
  let area = null;
  const queue = {
    size: () => 0, reset() { return queue; }, handleRegionChange: noop,
    setBlockMovement(on) { p.blocked = on; return queue; }, isBlockMovement: () => p.blocked === true, isMovementBlocked: () => p.blocked === true,
    addCheckpoint(to) { p.walks.push(to); p.moveTo(to); return queue; },
  };
  Object.assign(p, {
    blocked: false, untargetable: false, online: true, walks: [],
    getArea: () => area, getPrivateArea: () => area, setArea: value => { area = value; },
    setLocation: to => p.moveTo(to), getMovementQueue: () => queue,
    setUntargetable: on => { p.untargetable = on; }, setWalkOnly: (_key, on) => { p.walkOnly = on; },
    setNpcViewDistance: value => { p.npcViewDistance = value; },
    getCombat: () => ({ clearInteraction: noop, reset: noop }),
    isRegistered: () => p.online, performGraphic: noop,
  });
  p.attrs.set(DOV_SCHEMA, 4);
  return p;
}

/** The quest in the mock api; every player made with `h.player()` is logged out of any copy when the test ends (its slot). */
function dov(t, name = 'DefenderOfVarrock') {
  const h = harness(name), made = [];
  h.player = () => { const p = dovPlayer(); made.push(p); return p; };
  t.after(() => {
    for (const p of made) if (p.getArea()) logout(h, p);
    // A copy queues the mock NPCs it still held for the real world's removal; nothing here processes that queue.
    const queue = World.getRemoveNPCQueue();
    for (let i = queue.length - 1; i >= 0; i--) if (h.npcs.includes(queue[i])) queue.splice(i, 1);
  });
  return h;
}
const hookNamed = (list, name) => { const fn = (list ?? []).find(f => f.name === name); assert.ok(fn, `no ${name} hook`); return fn; };
/** Every login hook in registration order: QuestScenes' recover, then the quest's handleLogin, as PluginManager runs them. */
function login(h, p) { p.online = true; for (const fn of h.hooks.onPlayerLogin ?? []) fn({ player: p }); }
/** Player.onLogout's order: the area is left (logout), the logout hooks run, the player's tasks are cancelled. */
function logout(h, p) {
  const area = p.getArea();
  if (area) area.leave(p, true);
  for (const fn of h.hooks.onPlayerLogout ?? []) fn({ player: p });
  h.api.core.TaskManager.cancelTasks(p);
  // The session ends: its chatbox goes with the Player object (a login builds a new one).
  p.manager.reset();
  p.prompt = null;
  p.online = false;
}
/** A move that is not a walk (a respawn, a teleport): AreaManager.process then finds the player outside their area. */
function moveOut(p, x, y, z = 0) {
  p.moveTo(new core.Location(x, y, z));
  const area = p.getArea();
  if (area && !area.contains(p.getLocation())) area.leave(p, false);
}
/** A position as the real-map tile it stands for (a copy's tiles are offset). */
function src(p, location = p.getLocation()) {
  const area = p.getArea();
  const tile = area?.toSource && area.contains(location) ? area.toSource(location) : location;
  return [tile.getX(), tile.getY(), tile.getZ()];
}
const srcXY = (p, location) => src(p, location).slice(0, 2);
const baseArea = p => (p.getArea()?.getName?.() === DOV_BASE_AREA ? p.getArea() : null);
/** The quest's own "is a cutscene playing" answer: its world-input guard refuses clicks exactly while one is. */
function inScene(h, p) {
  const event = { player: p, packet: { type: 'object_option' }, handled: false };
  hookNamed(h.events['player:world-input'], 'hold')(event);
  return event.handled;
}
/** Continue as the client's click does (DialogueManager.handleResume): a held line cannot be continued. */
function cont(p) {
  const current = p.manager.getCurrent();
  if (!current || (current instanceof core.ActionDialogue && current.isSelfAdvancing())) return false;
  p.manager.advance();
  return true;
}
/** Plays the running cutscene to its end: every line is continued as it shows, the clock runs in between. */
function playScene(h, p, until = () => !inScene(h, p), cap = 600) {
  let continued = 0;
  while (!until()) {
    assert.ok(cap-- > 0, `the scene stalled at "${p.text}"`);
    if (cont(p)) continued++; else h.tick(1);
  }
  return continued;
}
/** Runs the clock until a line the player can continue is up. */
function untilLine(h, p, cap = 80) {
  while (!(p.manager.getCurrent() && !(p.manager.getCurrent() instanceof core.ActionDialogue))) { assert.ok(cap-- > 0, 'no line came up'); h.tick(1); }
}
/** Open on a mist gate as Doors.plugin.js asks it (door:toggle); `handled` false leaves the gate to Doors. */
function toggleGate(h, p, objectId) {
  const [x, y] = objectId === DOV_GATE_1 ? [3536, 4571] : [3540, 4597];
  const request = { player: p, objectId, location: { x, y, z: 0 }, handled: false };
  h.emit('door:toggle', request);
  return request;
}
/** Inspect on a trail clue, and the two ticks the player bends over it. */
function inspectClue(h, p, [id, x, y]) {
  const event = h.object(p, id, 'Inspect', x, y);
  h.tick(DOV_INSPECT_TICKS);
  return event;
}
/** Down the open trapdoor at `stage` (14 or later): into the player's own copy of the base. */
function intoBase(h, p, stage, bits = 0) {
  h.quest.setStage(p, stage);
  p.attrs.set(DOV_BITS, (Number(p.attrs.get(DOV_BITS)) || 0) | DOV_BIT.ENTERED | DOV_BIT.UNLOCKED | bits);
  p.moveTo(new core.Location(3342, 3515, 0));
  h.object(p, DOV_TRAPDOOR, 'Enter', 3343, 3515);
  assert.ok(baseArea(p), 'the trapdoor opens the copy');
  return p.getArea();
}
/** Everything the player was told since the last call: game messages and chatbox text. */
function told(p) {
  const from = p.toldFrom ?? [0, 0];
  p.toldFrom = [p.messages.length, p.log.length];
  return [...p.messages.slice(from[0]), ...p.log.slice(from[1]).flatMap(row => row.slice(1).filter(value => typeof value === 'string'))].join(' | ');
}
const sceneNpcs = (h, p) => h.npcs.filter(npc => !npc.removed && npc.owner === p && npc.id !== DOV_FOLLOWER);
const camera = (p, kind) => { const row = p.log.filter(entry => entry[0] === kind).at(-1); return row ? [...srcXY(p, new core.Location(row[1], row[2], 0)), row[3]] : null; };

test('Defender of Varrock starts through Elias and keeps the talking trail order', (t) => {
  const h = dov(t), p = h.player();
  p.attrs.delete(DOV_SCHEMA);
  defenderRequirements(h, p);
  const elias = h.npcActions.get('Elias White')['Talk-to'];
  assert.equal(elias({ player: p, npcId: N.ELIAS_WHITE, npc: { getLocation: () => new core.Location(3283, 3501, 0) } }), true);
  h.continueUntil(p, () => Boolean(p.prompt));
  h.choose(p, 'Yes.');
  assert.equal(h.quest.getStage(p), 2);
  assert.equal(p.attrs.get(DOV_SCHEMA), 4, 'a new start is on the current schema');
  h.action(p, N.ELIAS_WHITE, 'SH3bFy');
  assert.equal(h.quest.getStage(p), 4);
  const inspect = (id, x, y) => inspectClue(h, p, [id, x, y]);
  assert.equal(inspect(50094, 3280, 3516).handled, true, 'initial plant child id');
  assert.equal(h.quest.getStage(p), 6);
  inspect(50090, 3325, 3470);
  assert.equal(h.quest.getStage(p), 6, 'a later clue must not skip the trail');
  inspect(50084, 3260, 3514);
  inspect(50094, 3269, 3480); // same child id, key-plant tile
  inspect(50096, 3293, 3463);
  assert.equal(h.quest.getStage(p), 8, 'fourth clue');
  inspect(50090, 3325, 3470);
  inspect(50092, 3349, 3495);
  assert.equal(h.quest.getStage(p), 10, 'all six clues are needed before the trapdoor');
  for (const bit of DOV_TRAIL) assert.equal(p.varbits.get(bit), 1);
});

test('Defender of Varrock clue Inspect bends over it (seq 5216) and answers two ticks later; a second click meanwhile is ignored', (t) => {
  const h = dov(t), p = h.player();
  h.quest.setStage(p, 4);
  p.attrs.set(DOV_FOLLOWING, 1);
  const [plant, rocks] = DOV_CLUES;
  const first = h.object(p, plant[0], 'Inspect', plant[1], plant[2]);
  assert.equal(first.handled, true);
  assert.deepEqual(p.animations, [DOV_INSPECT_SEQ], 'recording ticks 258, 276: hunting_searching_bushes');
  assert.equal(h.quest.getStage(p), 4, 'nothing lands on the click');
  assert.equal(p.varbits.get(DOV_TRAIL[0]), undefined);
  assert.equal(p.manager.getCurrent(), undefined, 'and nothing is said yet');
  // A second click inside the two ticks (the same clue, then the next one) neither animates nor queues an answer.
  h.tick(1);
  assert.equal(h.object(p, plant[0], 'Inspect', plant[1], plant[2]).handled, true, 'the click is still the quest\'s');
  assert.equal(h.object(p, rocks[0], 'Inspect', rocks[1], rocks[2]).handled, true);
  assert.deepEqual(p.animations, [DOV_INSPECT_SEQ], 'no second animation');
  assert.equal(h.quest.getStage(p), 4, 'one tick is too early');
  h.tick(1);
  assert.equal(h.quest.getStage(p), 6, 'the answer lands two ticks after the click');
  assert.equal(p.varbits.get(DOV_TRAIL[0]), 1);
  assert.ok(p.manager.getCurrent(), 'with its conversation');
  h.tick(4);
  assert.equal(h.quest.getStage(p), 6, 'the ignored clicks left nothing behind');
  assert.equal(p.varbits.get(DOV_TRAIL[1]), undefined, 'the rocks clicked meanwhile were not inspected');
  // The guard is over with the answer: the next clue can be inspected.
  p.manager.reset();
  inspectClue(h, p, rocks);
  assert.deepEqual(p.animations, [DOV_INSPECT_SEQ, DOV_INSPECT_SEQ]);
  assert.equal(p.varbits.get(DOV_TRAIL[1]), 1);
  // Outside the trail's stages the click is taken but nothing plays.
  const early = h.player();
  h.quest.setStage(early, 2);
  assert.equal(h.object(early, plant[0], 'Inspect', plant[1], plant[2]).handled, true);
  assert.deepEqual(early.animations ?? [], [], 'no inspection before Elias follows');
  // A stage that moved on inside the two ticks (the base entered) drops the answer.
  const moved = h.player();
  h.quest.setStage(moved, 4);
  h.object(moved, plant[0], 'Inspect', plant[1], plant[2]);
  h.quest.setStage(moved, 14);
  h.tick(2);
  assert.equal(moved.varbits.get(DOV_TRAIL[0]), undefined);
  assert.equal(moved.manager.getCurrent(), undefined);
});

test('Defender of Varrock clue Inspect works again after the player\'s tasks were cancelled mid-inspection', (t) => {
  const h = dov(t), p = h.player();
  h.quest.setStage(p, 4);
  p.attrs.set(DOV_FOLLOWING, 1);
  h.object(p, DOV_CLUES[0][0], 'Inspect', DOV_CLUES[0][1], DOV_CLUES[0][2]);
  h.tick(1);
  h.api.core.TaskManager.cancelTasks(p); // what another system's cancelTasks(player) does
  h.tick(4);
  inspectClue(h, p, DOV_CLUES[0]);
  assert.equal(p.varbits.get(DOV_TRAIL[0]), 1, 'the clue can still be inspected');
});

const DOV_CENSUS = 50116;
const DOV_CENSUS_INTERFACE = 245;
const DOV_CENSUS_NEXT = (DOV_CENSUS_INTERFACE << 16) | 9;

test('Defender of Varrock census opens group 245 and pages the captured varbit', (t) => {
  const h = dov(t), p = h.player();
  h.quest.setStage(p, 44);
  h.object(p, DOV_CENSUS, 'Read', 3214, 3497);
  assert.equal(h.quest.getStage(p), 46, 'reading the census moves the list stage to the candidates');
  assert.equal(p.varbits.get(9668), 1, 'dov_read_census is set when the book opens');
  assert.ok(p.log.some(([name, id]) => name === 'sendInterface' && id === DOV_CENSUS_INTERFACE),
    'the census book interface is opened');

  for (let page = 1; page <= 5; page++) {
    for (const handler of h.hooks.onInterfaceActionButton ?? []) handler({ player: p, buttonId: DOV_CENSUS_NEXT });
    assert.equal(p.varbits.get(9667), page, `capture 1636 pages dov_censuspage to ${page}`);
  }
  for (const handler of h.hooks.onInterfaceActionButton ?? []) handler({ player: p, buttonId: DOV_CENSUS_NEXT });
  assert.equal(p.varbits.get(9667), 5, 'the page counter stops at five');

  p.varbits.delete(9667);
  login(h, p);
  assert.equal(p.varbits.get(9667), 5, 'login restores the census page');
});

test('Defender of Varrock List of elders: Read opens interface 203 and is what moves 42 to 44, once', (t) => {
  const h = dov(t);
  const read = h.itemActions.get('List of elders')?.Read;
  assert.equal(typeof read, 'function', 'the list has a Read option');
  const opened = p => p.log.filter(row => row[0] === 'sendInterface' && row[1] === 203).length;
  const page = p => p.log.filter(row => row[0] === 'text' && row[1] === ((203 << 16) | 2)).map(row => row[2]);

  // Recording ticks 3746-3751: finding the list leaves the stage; reading it is 44.
  const p = h.player();
  h.quest.setStage(p, 42);
  h.action(p, N.RELDO, 'jiqhlV');
  assert.equal(p.items.get(I.LIST_OF_ELDERS), 1, 'the scrolls hand over the list');
  assert.equal(h.quest.getStage(p), 42, 'finding it moves nothing');
  h.action(p, N.RELDO, 'jiqhlV');
  assert.equal(p.items.get(I.LIST_OF_ELDERS), 1, 'and never a second copy');
  let changes = 0;
  (h.events['quest:stage-changed'] ??= []).push(event => { if (event.player === p) changes++; });
  assert.equal(read({ player: p, itemId: I.LIST_OF_ELDERS }), true);
  assert.equal(opened(p), 1, 'trail_cluetext (203) opens');
  assert.equal(page(p).length, 1, 'with the text on component 2');
  assert.match(page(p)[0], /Council of Avarrocka.*Tarrlo Remanis.*Khom Prysin.*Dathero Raispher.*Marv Halen.*Ramone Ravitz.*Laris Gontamue/);
  assert.equal(h.quest.getStage(p), 44);
  read({ player: p, itemId: I.LIST_OF_ELDERS });
  assert.equal(opened(p), 2, 'it can be read again');
  assert.equal(h.quest.getStage(p), 44, 'and the stage moves once');
  h.quest.setStage(p, 46);
  read({ player: p, itemId: I.LIST_OF_ELDERS });
  assert.equal(h.quest.getStage(p), 46, 'a later stage is never wound back');

  // Below 40 (a list kept from another run, or handed over) the page opens and the quest stays.
  for (const stage of [0, 2, 38]) {
    const early = h.player();
    h.quest.setStage(early, stage);
    assert.equal(read({ player: early, itemId: I.LIST_OF_ELDERS }), true);
    assert.equal(opened(early), 1);
    assert.equal(h.quest.getStage(early), stage, `no stage change at ${stage}`);
  }
  // At 40 (Rovin's shield in hand, Reldo not asked yet) the scrolls can already be searched, and reading is 44.
  const shield = h.player();
  h.quest.setStage(shield, 40);
  read({ player: shield, itemId: I.LIST_OF_ELDERS });
  assert.equal(h.quest.getStage(shield), 44);
  // A finished quest keeps its list readable and its stage.
  const done = h.player();
  h.quest.setStage(done, 56);
  read({ player: done, itemId: I.LIST_OF_ELDERS });
  assert.equal(opened(done), 1);
  assert.equal(h.quest.getStage(done), 56);
});

test('Defender of Varrock trapdoor is gated by all six child-loc clues and enters the base once', (t) => {
  const h = dov(t), p = h.player();
  h.quest.setStage(p, 6);
  assert.equal(h.object(p, DOV_TRAPDOOR, 'Open', 3343, 3515).handled, true);
  assert.ok(p.messages.some(message => message.includes('reason to go down there')));
  for (const clue of DOV_CLUES.slice(0, 5)) { inspectClue(h, p, clue); p.manager.reset(); }
  assert.equal(h.quest.getStage(p), 8);
  p.messages.length = 0;
  h.object(p, DOV_TRAPDOOR, 'Open', 3343, 3515);
  assert.ok(p.messages.some(message => message.includes('reason to go down there')), 'five clues are not enough');
  inspectClue(h, p, DOV_CLUES[5]);
  p.manager.reset();
  assert.equal(h.quest.getStage(p), 10);
  p.attrs.set('quest.defender_of_varrock.key', 'player');
  p.items.set(I.GRUBBY_KEY_4, 1);
  h.object(p, DOV_TRAPDOOR, 'Open', 3343, 3515);
  h.continueUntil(p, () => !p.manager.getCurrent());
  assert.equal(p.items.get(I.GRUBBY_KEY_4), 1, 'without Elias following, the trapdoor is not opened');
  assert.equal(h.quest.getStage(p), 10);
  p.attrs.set(DOV_FOLLOWING, 1);
  p.moveTo(new core.Location(3342, 3515, 0));
  h.object(p, DOV_TRAPDOOR, 'Open', 3343, 3515);
  h.continueUntil(p, () => Boolean(p.prompt));
  assert.equal(p.items.get(I.GRUBBY_KEY_4), 0, 'the trapdoor consumes the grubby key once');
  assert.equal(p.getArea(), null, 'nothing is opened before the answer');
  h.choose(p, "Let's do it.");
  h.continueUntil(p, () => !p.manager.getCurrent());
  h.tick(1);
  assert.equal(h.quest.getStage(p), 14);
  assert.equal(p.varbits.get(9658), 2, 'Elias waits at the base landing (elias_white_vis 2)');
  assert.equal(p.attrs.get(DOV_BITS) & DOV_BIT.UNLOCKED, DOV_BIT.UNLOCKED, 'unlock flag persisted');
  const first = baseArea(p);
  assert.ok(first, 'the base is the player\'s own copy');
  assert.ok(!(p.getLocation().getX() >= 3490 && p.getLocation().getX() <= 3620), 'not on the real map\'s base');
  assert.deepEqual(src(p), [3560, 4552, 0], 'recording tick 429: the trapdoor lands on 3560,4552');
  assert.deepEqual(p.attrs.get(DOV_EXIT), [3342, 3515, 0], 'a server stop in the copy comes back by the trapdoor');
  h.tick(1);
  assert.equal(h.quest.getStage(p), 14, 'base entry is not repeated');
  hookNamed(h.hooks.onZoneEnter, 'handleBaseEnter')({ player: p });
  assert.equal(p.getArea(), first, 'a zone event inside the copy opens no second one');
  // Logging out in the copy saves the player by the trapdoor; nothing of the copy is left.
  logout(h, p);
  assert.equal(first.isDestroyed(), true);
  assert.equal(p.getArea(), null);
  assert.deepEqual(at(p), [3342, 3515, 0], 'saved on the surface, beside the trapdoor');
  assert.equal(p.attrs.get(DOV_EXIT), null);
  assert.equal(h.npcs.filter(npc => !npc.removed && npc.owner === p).length, 0, 'none of the copy\'s people outlive it');
  login(h, p);
  assert.equal(h.quest.getStage(p), 14, 'relog preserves the base checkpoint');
  assert.deepEqual(at(p), [3342, 3515, 0]);
  assert.equal(p.getArea(), null, 'login on the surface opens no copy');
  h.object(p, DOV_TRAPDOOR, 'Enter', 3343, 3515);
  assert.equal(h.quest.getStage(p), 14, 're-entering the open trapdoor keeps stage 14');
  assert.ok(baseArea(p) && baseArea(p) !== first, 'and opens a new copy');
  assert.deepEqual(src(p), [3560, 4552, 0]);
  h.tick(1);
  assert.ok(p.text.includes('Fascinating'), 'Elias\'s entry lines play again until they are finished (stage 14)');
});

test('Defender of Varrock trapdoor refuses a keyless full trail, recovers the key, and honors Elias', (t) => {
  const h = dov(t), p = h.player();
  h.quest.setStage(p, 10);
  for (const bit of DOV_TRAIL) p.attrs.set(`quest.defender_of_varrock.trail.${bit}`, 1);
  p.attrs.set(DOV_FOLLOWING, 1);
  p.moveTo(new core.Location(3342, 3515, 0));
  h.object(p, DOV_TRAPDOOR, 'Open', 3343, 3515);
  assert.ok(!p.manager.getCurrent(), 'no key means no Let us do it dialogue');
  assert.equal(h.quest.getStage(p), 10, 'live sets 12 with the unlock box, not the click');
  assert.ok(p.messages.some(message => message.includes('grubby key')));
  p.moveTo(new core.Location(3560, 4551, 0));
  hookNamed(h.hooks.onZoneEnter, 'handleBaseEnter')({ player: p });
  assert.equal(h.quest.getStage(p), 12, 'a keyless zone teleport cannot unlock the base either');
  assert.equal((Number(p.attrs.get(DOV_BITS)) || 0) & DOV_BIT.ENTERED, 0, 'nor enter it');
  assert.equal(p.getArea(), null, 'and no copy is opened for it');
  p.moveTo(new core.Location(3342, 3515, 0));

  // Genuine recovery: re-search the key plant (the fourth clue); its transcript action hands the key back.
  inspectClue(h, p, DOV_CLUES[3]);
  for (let i = 0; i < 30 && p.manager.getCurrent(); i++) p.manager.advance();
  assert.equal(p.items.get(I.GRUBBY_KEY_4), 1);
  assert.equal(p.attrs.get('quest.defender_of_varrock.key'), 'player');
  h.object(p, DOV_TRAPDOOR, 'Open', 3343, 3515);
  h.continueUntil(p, () => Boolean(p.prompt));
  assert.equal(p.items.get(I.GRUBBY_KEY_4), 0, 'unlocking consumes the recovered key');
  h.choose(p, "Let's do it.");
  h.continueUntil(p, () => !p.manager.getCurrent());
  h.tick(1);
  assert.equal(h.quest.getStage(p), 14);
  assert.ok(baseArea(p));

  const elias = h.player();
  h.quest.setStage(elias, 12);
  for (const bit of DOV_TRAIL) elias.attrs.set(`quest.defender_of_varrock.trail.${bit}`, 1);
  elias.attrs.set('quest.defender_of_varrock.key', 'elias');
  elias.attrs.set(DOV_FOLLOWING, 1);
  elias.moveTo(new core.Location(3342, 3515, 0));
  h.object(elias, DOV_TRAPDOOR, 'Open', 3343, 3515);
  h.continueUntil(elias, () => Boolean(elias.prompt));
  h.choose(elias, "Let's do it.");
  h.continueUntil(elias, () => !elias.manager.getCurrent());
  h.tick(1);
  assert.equal(h.quest.getStage(elias), 14, 'Elias holding the key is enough');
  assert.equal(elias.items.get(I.GRUBBY_KEY_4), undefined);
  assert.ok(baseArea(elias) && baseArea(elias) !== baseArea(p), 'each player has their own copy');
});

test('Defender of Varrock forged stale trapdoor choice cannot descend without the key', (t) => {
  const h = dov(t), p = h.player();
  h.quest.setStage(p, 12);
  for (const bit of DOV_TRAIL) p.attrs.set(`quest.defender_of_varrock.trail.${bit}`, 1);
  p.attrs.set('quest.defender_of_varrock.key', 'player');
  p.items.set(I.GRUBBY_KEY_4, 1);
  p.attrs.set(DOV_FOLLOWING, 1);
  p.moveTo(new core.Location(3342, 3515, 0));
  h.object(p, DOV_TRAPDOOR, 'Open', 3343, 3515);
  // Simulate a forged/stale menu selection before the unlock action: drop the key.
  p.items.set(I.GRUBBY_KEY_4, 0);
  p.attrs.set('quest.defender_of_varrock.key', '');
  h.emit('npc-dialogue:choice', { player: p, npcId: N.ELIAS_WHITE, option: "Let's do it." });
  h.tick(2);
  assert.equal(h.quest.getStage(p), 12);
  assert.equal(p.getArea(), null, 'no copy of the base is opened');
  assert.deepEqual(at(p), [3342, 3515, 0]);
});

test('Defender of Varrock persisted unlock flag allows keyless re-entry after relog', (t) => {
  const h = dov(t), p = h.player();
  h.quest.setStage(p, 12);
  for (const bit of DOV_TRAIL) p.attrs.set(`quest.defender_of_varrock.trail.${bit}`, 1);
  p.attrs.set(DOV_BITS, DOV_BIT.UNLOCKED);
  p.attrs.set(DOV_FOLLOWING, 1);
  login(h, p);
  p.moveTo(new core.Location(3342, 3515, 0));
  h.object(p, DOV_TRAPDOOR, 'Enter', 3343, 3515);
  h.continueUntil(p, () => Boolean(p.prompt));
  assert.ok(p.text.includes('shall we go in'), 'the open trapdoor asks with Elias following');
  h.choose(p, "Let's do it.");
  h.continueUntil(p, () => !p.manager.getCurrent());
  h.tick(1);
  assert.equal(h.quest.getStage(p), 14, 'the persisted unlock flag needs no key');
  assert.ok(baseArea(p));
  assert.deepEqual(src(p), [3560, 4552, 0]);
});

test('Defender of Varrock base-zone entry unlocks only a fully inspected trail', (t) => {
  const h = dov(t), p = h.player();
  const zoneEnter = hookNamed(h.hooks.onZoneEnter, 'handleBaseEnter');
  h.quest.setStage(p, 10);
  p.moveTo(new core.Location(3560, 4551, 0));
  zoneEnter({ player: p });
  assert.equal(h.quest.getStage(p), 10, 'an incomplete trail cannot unlock the base');
  assert.equal((Number(p.attrs.get(DOV_BITS)) || 0) & DOV_BIT.ENTERED, 0);
  assert.equal(p.getArea(), null);

  const q = h.player();
  h.quest.setStage(q, 4);
  q.attrs.set(DOV_FOLLOWING, 1);
  for (const clue of DOV_CLUES) { inspectClue(h, q, clue); finishDialogue(h, q); q.manager.reset(); }
  assert.equal(h.quest.getStage(q), 10);
  assert.equal(q.items.get(I.GRUBBY_KEY_4), 1, 'the fourth clue gave the key');
  q.moveTo(new core.Location(3560, 4551, 0));
  zoneEnter({ player: q });
  assert.equal(h.quest.getStage(q), 14, 'the full trail unlocks base entry even when Curse teleports first');
  assert.ok(baseArea(q), 'and the base is the player\'s own copy');
  assert.deepEqual(src(q), [3560, 4552, 0]);

  // Back down by a way that is not the quest's (after a first descent): into a copy, on the same tile.
  const back = h.player();
  h.quest.setStage(back, 20);
  back.attrs.set(DOV_BITS, DOV_BIT.ENTERED | DOV_BIT.UNLOCKED | DOV_BIT.BALCONY_1 | DOV_BIT.GATE_1);
  back.moveTo(new core.Location(3550, 4560, 0));
  zoneEnter({ player: back });
  assert.ok(baseArea(back));
  assert.deepEqual(src(back), [3550, 4560, 0], 'the same tile, in the copy');
  assert.equal(h.quest.getStage(back), 20);

  // From the second balcony's end (28) the base is the real map's: no copy.
  for (const stage of [28, 40, 56]) {
    const real = h.player();
    h.quest.setStage(real, stage);
    real.attrs.set(DOV_BITS, DOV_BIT.ENTERED | DOV_BIT.UNLOCKED);
    real.moveTo(new core.Location(3550, 4560, 0));
    zoneEnter({ player: real });
    assert.equal(real.getArea(), null, `stage ${stage} stays on the real map`);
    assert.deepEqual(at(real), [3550, 4560, 0]);
  }
});

test('Defender has the eight captured single bottle floor spawns in the copy and gates return empties', (t) => {
  const h = dov(t);
  const sources = (p) => h.worldItems.filter(item => !item.removed && item.getOwner() === p.getUsername() && item.getItem().getId() === I.BOTTLE);
  const tiles = (p) => sources(p).map(item => srcXY(p, item.getPosition())).sort();
  const p = h.player();
  h.quest.setStage(p, 18);
  login(h, p);
  assert.equal(sources(p).length, 0, 'nothing is seeded on the real map any more');
  const area = intoBase(h, p, 18, DOV_BIT.BALCONY_1);
  assert.equal(sources(p).length, 8, 'capture 1636 has eight single-bottle spawns');
  assert.deepEqual(tiles(p), [[3531,4600],[3534,4595],[3536,4600],[3537,4572],[3540,4569],[3542,4569],[3544,4573],[3547,4568]].sort());
  assert.deepEqual(tiles(p), DOV_SCENES.base.bottles.map(([x, y]) => [x, y]).sort(), 'the data file\'s tiles');
  assert.ok(sources(p).every(item => area.contains(item.getPosition())), 'they lie in the copy, not on the real map');
  assert.ok(sources(p).every(item => item.staticSpawn === true && item.respawnTimer === 4 && item.getItem().getAmount() === 1),
    'single bottles that come back four ticks after being taken');

  // The four-tick respawn owns a taken bottle: nothing restocks it early.
  h.api.getItemOnGroundManager().deregister(sources(p)[0]);
  hookNamed(h.hooks.onZoneEnter, 'handleBaseEnter')({ player: p });
  login(h, p);
  assert.equal(sources(p).length, 7, 'no forced early restock while the respawn timer would run');

  // No invented three-owned cap: banked bottles or a full inventory change nothing.
  p.bank = new Map([[I.BOTTLE, 3]]);
  p.full = true;
  h.emit('ladders:climb', { player: p, objectId: O.LADDER_445, handled: false, location: {} });
  assert.equal(sources(p).length, 0, 'the bottles go with the copy');
  intoBase(h, p, 18);
  assert.equal(sources(p).length, 8, 'a new copy has its eight again, not sixteen');
  p.full = false;

  const other = h.player(); other.username = 'Other';
  intoBase(h, other, 18, DOV_BIT.BALCONY_1);
  assert.equal(sources(other).length, 8);
  assert.equal(sources(p).length, 8);
  assert.notEqual(sources(other)[0].getOwner(), sources(p)[0].getOwner());
  assert.ok(sources(other).every(item => !p.getArea().contains(item.getPosition())), 'each copy has its own');

  // A logout takes them too.
  logout(h, other);
  assert.equal(sources(other).length, 0);
  assert.equal(sources(p).length, 8);

  // Capture 1636: both gates return the three empties to the inventory.
  p.items.set(I.BOTTLE_OF_MIST, 3);
  assert.equal(toggleGate(h, p, DOV_GATE_1).handled, false);
  assert.equal(p.items.get(I.BOTTLE_OF_MIST), 0);
  assert.equal(p.items.get(I.BOTTLE), 3, 'gate 1 returns the empties');

  const second = h.player();
  intoBase(h, second, 24, DOV_BIT.BALCONY_1 | DOV_BIT.GATE_1);
  second.items.set(I.BOTTLE_OF_MIST, 3);
  assert.equal(toggleGate(h, second, DOV_GATE_2).handled, false);
  assert.equal(second.items.get(I.BOTTLE_OF_MIST), 0);
  assert.equal(second.items.get(I.BOTTLE), 3, 'gate 2 returns the empties too');
});

test('Defender mist gates: no mist is refused, three bottles are taken once, and the Open is then left to Doors', (t) => {
  const h = dov(t);
  const sounds = p => p.log.filter(row => row[0] === 'sendSound').map(row => row[1]);
  for (const [gate, ready, taken, bit, wrong] of [[DOV_GATE_1, 18, 20, DOV_BIT.GATE_1, 16], [DOV_GATE_2, 24, 26, DOV_BIT.GATE_2, 22]]) {
    const label = gate === DOV_GATE_1 ? 'gate 1' : 'gate 2';
    const p = h.player();
    intoBase(h, p, ready, DOV_BIT.BALCONY_1 | (gate === DOV_GATE_2 ? DOV_BIT.GATE_1 : 0));
    p.manager.reset();
    const where = src(p);

    // Without the mist the gate stays shut: the quest claims the toggle and says why.
    for (const mist of [0, 1, 2]) {
      p.items.set(I.BOTTLE_OF_MIST, mist);
      p.manager.reset(); told(p);
      assert.equal(toggleGate(h, p, gate).handled, true, `${label}: ${mist} bottles of mist are refused`);
      assert.ok(told(p).includes(mist ? 'but it remains locked. Perhaps more are needed.' : 'The gate is locked.'), 'with the gate\'s own line');
      assert.equal(h.quest.getStage(p), ready);
      assert.equal(p.items.get(I.BOTTLE_OF_MIST), mist, 'and nothing is taken');
      assert.equal(p.attrs.get(DOV_BITS) & bit, 0);
    }
    assert.deepEqual(sounds(p), []);

    // Three full bottles: the gate takes the mist (stage, empties, sound 2419) and the toggle is left unhandled, so
    // Doors.plugin.js opens it as a pass-through gate. The quest moves nobody across.
    p.items.set(I.BOTTLE_OF_MIST, 3);
    p.items.set(I.BOTTLE, 0);
    p.manager.reset(); told(p);
    const first = toggleGate(h, p, gate);
    assert.equal(first.handled, false, `${label}: the first use with the mist is left to Doors`);
    assert.ok(told(p).includes('The gate absorbs the mist from the bottles you\'re carrying, unlocking in the process.'));
    assert.equal(h.quest.getStage(p), taken, 'recording ticks 1612, 1938: the stage moves as the mist is absorbed');
    assert.equal(p.items.get(I.BOTTLE_OF_MIST), 0);
    assert.equal(p.items.get(I.BOTTLE), 3, 'the three empties come back');
    assert.equal(p.attrs.get(DOV_BITS) & bit, bit);
    assert.deepEqual(sounds(p), [2419], 'the unlock sound, once');
    assert.deepEqual(src(p), where, 'no teleport across: the walk is Doors\'s');

    // Afterwards the gate costs nothing and is never claimed again.
    p.manager.reset(); told(p);
    const again = toggleGate(h, p, gate);
    assert.equal(again.handled, false, `${label}: later uses are Doors's too`);
    assert.equal(told(p), '', 'with nothing said');
    assert.equal(p.items.get(I.BOTTLE), 3);
    assert.deepEqual(sounds(p), [2419]);
    assert.equal(h.quest.getStage(p), taken);

    // The wrong stage for this gate is refused whatever is carried.
    const early = h.player();
    intoBase(h, early, wrong, gate === DOV_GATE_2 ? DOV_BIT.BALCONY_1 | DOV_BIT.GATE_1 : 0);
    early.manager.reset();
    early.items.set(I.BOTTLE_OF_MIST, 3);
    assert.equal(toggleGate(h, early, gate).handled, true, `${label} at stage ${wrong} stays shut`);
    assert.equal(early.items.get(I.BOTTLE_OF_MIST), 3);
    assert.equal(h.quest.getStage(early), wrong);
  }
  // A request someone else already answered is not touched, and other doors are not the quest's.
  const p = h.player();
  intoBase(h, p, 18, DOV_BIT.BALCONY_1);
  p.items.set(I.BOTTLE_OF_MIST, 3);
  const taken = { player: p, objectId: DOV_GATE_1, handled: true };
  h.emit('door:toggle', taken);
  assert.equal(h.quest.getStage(p), 18, 'an already handled request takes no mist');
  const other = { player: p, objectId: O.DOOR_80, handled: false };
  h.emit('door:toggle', other);
  assert.equal(other.handled, false);
  // The base's north-east door is locked for good.
  const locked = { player: p, objectId: 50152, handled: false };
  h.emit('door:toggle', locked);
  assert.equal(locked.handled, true);
});

test('Defender gates are left to Doors from either side after the first pass', (t) => {
  const h = dov(t), p = h.player();
  intoBase(h, p, 24, DOV_BIT.BALCONY_1 | DOV_BIT.GATE_1 | DOV_BIT.GATE_2);
  p.manager.reset();
  const area = p.getArea();
  for (const [gate, west, east] of [[DOV_GATE_1, [3535, 4571], [3537, 4571]], [DOV_GATE_2, [3539, 4597], [3541, 4597]]]) {
    for (const [x, y] of [west, east]) {
      p.moveTo(area.sourceTile(x, y, 0));
      const request = toggleGate(h, p, gate);
      assert.equal(request.handled, false, `gate ${gate} from ${x},${y} is opened by Doors`);
      assert.deepEqual(srcXY(p), [x, y], 'the quest does not move the player');
      assert.equal(p.manager.getCurrent(), undefined, 'and says nothing');
    }
  }
  h.tick(4);
  assert.equal(inScene(h, p), false, 'Arrav\'s scene is over at 24: the first gate starts nothing');
  assert.equal(h.quest.getStage(p), 24);
});

test('real PathFinder routes gate 1 west to gate 2 west and back to the bottle floor', () => {
  core.RegionManager.loadMapFiles(3535, 4597);
  const route = (sx, sy, dx, dy) => {
    const location = new core.Location(sx, sy, 0);
    const movement = {
      reset() { return this; }, setRoute() { return this; }, setPathX() { return this; },
      setPathY() { return this; }, addCheckpoint() { return this; }, syncDestinationFlagToRoute() { return this; },
    };
    const mobile = {
      getLocation: () => location, getSize: () => 1, getPrivateArea: () => null,
      isPlayer: () => false, getAsPlayer: () => null, getMovementQueue: () => movement,
    };
    return core.PathFinder.calculateRoute(mobile, 1, dx, dy, 0, 0, 0, 0, true);
  };
  assert.ok(route(3535, 4571, 3535, 4597) > 0, 'gate 1 west landing connects to gate 2 west approach');
  assert.ok(route(3539, 4571, 3537, 4572) > 0, 'repeat gate 1 east side reaches the bottle floor');
  assert.ok(route(3535, 4597, 3544, 4598) > 0, 'gate 2 west approach connects through the door');
});

test('real ItemOnGroundManager respawns a captured bottle after four ticks', () => {
  const username = 'BottleOwner';
  const position = new core.Location(3537, 4572, 0);
  const items = new Map();
  const inventory = {
    getFreeSlots: () => (globalThis.__full ? 0 : 28),
    getItems: () => [...items].map(([id, amount]) => new core.Item(id, amount)),
    getAmount: id => items.get(id) ?? 0,
    contains: id => (items.get(id) ?? 0) > 0,
    addItem: item => items.set(item.getId(), (items.get(item.getId()) ?? 0) + item.getAmount()),
    full() {},
  };
  const packet = new Proxy({}, { get: () => () => packet });
  const realPlayer = {
    username, getUsername: () => username, getDisplayName: () => username, isPlayerBot: () => false,
    getLocation: () => position, getPrivateArea: () => null,
    getInventory: () => inventory, getMovementQueue: () => ({ reset() {} }), getSize: () => 1,
    getLastItemPickup: () => ({ reset() {} }), getSession: () => ({ getChannel: () => ({ readyState: 1 }) }),
    getPacketSender: () => packet, sendMessage: () => {}, isPlayer: () => true,
    getAsPlayer() { return this; }, getAttribute: () => undefined,
  };
  const ours = () => World.getItems().filter(item => item.getOwner() === username && item.getItem().getId() === I.BOTTLE);
  const tick = () => { ItemOnGroundManager.process(); TaskManager.process(); };
  const source = ItemOnGroundManager.registerLocation(realPlayer, new core.Item(I.BOTTLE, 1), position.clone());
  source.staticSpawn = true;
  source.respawnTimer = 4;
  ItemOnGroundManager.pickup(realPlayer, source);
  assert.equal(items.get(I.BOTTLE), 1, 'normal pickup gives one bottle');
  assert.equal(ours()[0].isPendingRemoval(), true);
  tick();
  assert.equal(ours().length, 0);
  for (let i = 0; i < 2; i++) tick();
  assert.equal(ours().length, 0, 'not before the fourth tick');
  tick();
  assert.equal(ours().length, 1, 'the picked bottle respawns on the four-tick task');
  assert.equal(ours()[0].getItem().getAmount(), 1);
  assert.equal(ours()[0].getLocation?.()?.getX?.(), undefined);
  assert.equal(ours()[0].getPosition().getX(), 3537);
  assert.equal(ours()[0].getPosition().getY(), 4572);
  assert.equal(ours()[0].getOwner(), username);
  const respawned = ours()[0];
  ItemOnGroundManager.pickup(realPlayer, respawned);
  tick();
  for (let i = 0; i < 4; i++) tick();
  assert.equal(ours().length, 1, 'repeated pickup respawns indefinitely');

  const blocked = ItemOnGroundManager.registerLocation(realPlayer, new core.Item(I.BOTTLE, 1), new core.Location(3531, 4600, 0));
  blocked.staticSpawn = true; blocked.respawnTimer = 4;
  globalThis.__full = true;
  ItemOnGroundManager.pickup(realPlayer, blocked);
  assert.ok(World.getItems().includes(blocked), 'a full inventory does not consume the ground bottle');
  globalThis.__full = false;
  ItemOnGroundManager.deregister(blocked);
  tick();
  for (const item of [...ours()]) { ItemOnGroundManager.deregister(item); tick(); }
});

test('Camdozaal golems rise per owner, keep canonical drops and disintegrate when left', () => {
  const h = harness('npcs/CamdozaalGolems.plugin');
  const bounds = h.hooks.registerArea[0].getBoundaries()[0];
  assert.equal(bounds.inside(new core.Location(3017, 5784, 0)), true);
  assert.equal(bounds.inside(new core.Location(3100, 5784, 0)), false, 'area does not claim unrelated underground regions');
  assert.equal(bounds.inside(new core.Location(3017, 5784, 1)), false);
  const rubbleDefinition = core.NpcDefinition.forId(10690);
  const golemDefinition = core.NpcDefinition.forId(10689);
  assert.equal(rubbleDefinition.getName(), '<col=00ffff>Rubble</col>');
  assert.equal(rubbleDefinition.getActions()[0], 'Awaken');
  assert.ok(golemDefinition.getActions().includes('Attack'));
  core.RegionManager.loadMapFiles(3017, 5784);
  assert.equal(core.RegionManager.blocked(new core.Location(3017, 5784, 0), null), false);

  function rubble(x, y, rubbleId = 10690) {
    let transformation = -1;
    let hitpoints = rubbleDefinition.getHitpoints();
    let owner = null;
    let location = new core.Location(x, y, 0);
    const state = { movementResets: 0, combatResets: 0, registered: true };
    const npc = {
      ...state,
      getNpcTransformationId: () => transformation,
      setNpcTransformationId(id) { transformation = id; return npc; },
      getCurrentDefinition: () => core.NpcDefinition.forId(transformation !== -1 ? transformation : rubbleId),
      getContentId: () => transformation !== -1 ? transformation : rubbleId,
      getId: () => transformation !== -1 ? transformation : rubbleId,
      getRealId: () => rubbleId,
      getMaxHitpoints() { return this.getCurrentDefinition().getHitpoints(); },
      getHitpoints: () => hitpoints,
      setHitpoints(value) { hitpoints = value; return npc; },
      getOwner: () => owner,
      setOwner(value) { owner = value; return npc; },
      getLocation: () => location,
      moveTo(to) { location = to; return npc; },
      setMaxHitpoints: () => npc,
      performAnimation: () => npc,
      getMovementQueue: () => ({ reset() { npc.movementResets++; }, setBlockMovement() {} }),
      getCombat: () => ({ reset() { npc.combatResets++; }, attack(target) { npc.target = target; }, clearDamageMap() {} }),
      isRegistered: () => npc.registered,
    };
    return npc;
  }

  const awaken = h.npcActions.get('<col=00ffff>Rubble</col>')['Awaken'];
  const invoke = (p, npc) => awaken({ player: p, npcId: 10690, npc, definition: rubbleDefinition, clickType: 1 });
  const p1 = player(); p1.username = 'One'; p1.moveTo(new core.Location(3022, 5782, 0));
  const p2 = player(); p2.username = 'Two'; p2.moveTo(new core.Location(3022, 5782, 0));
  const one = rubble(3017, 5784), two = rubble(3015, 5806);
  const area = h.hooks.registerArea[0];
  const { RISE_TICKS, DISINTEGRATE_DISTANCE } = require('../plugins/npcs/CamdozaalGolems.plugin')._test;
  const wait = (p, ticks) => { for (let i = 0; i < ticks; i++) area.process(p); };
  invoke(p1, one); invoke(p2, two);
  wait(p1, RISE_TICKS - 1); wait(p2, RISE_TICKS - 1);
  assert.equal(one.getNpcTransformationId(), -1, 'still rubble while the golem rises');
  wait(p1, 1); wait(p2, 1);
  assert.equal(one.target, p1, 'the risen golem goes for whoever woke it');
  assert.equal(one.getNpcTransformationId(), 10689);
  assert.equal(two.getNpcTransformationId(), 10689, 'two players may own different golems concurrently');
  assert.equal(one.getOwner(), p1);
  assert.equal(two.getOwner(), p2);
  assert.equal(one.getHitpoints(), golemDefinition.getHitpoints());
  assert.equal(two.getHitpoints(), golemDefinition.getHitpoints());

  const third = rubble(3023, 5775);
  invoke(p1, third);
  assert.equal(third.getNpcTransformationId(), -1, 'same player cannot awaken a second golem');
  assert.ok(p1.messages.some(text => text.includes('already in combat with a golem')));
  const p3 = player(); p3.username = 'Three';
  invoke(p3, one);
  assert.equal(one.getOwner(), p1, 'another player cannot steal the same owned golem');

  // Free-to-play worlds: only Chaos golems are members-only (Wiki infoboxes). Chaos rubble (10690) is refused and stays
  // rubble; Flawed rubble (10696) awakens.
  const wasMembers = core.WorldDefinition.isMembersWorld;
  core.WorldDefinition.isMembersWorld = () => false;
  try {
    const f2p = player(); f2p.username = 'F2P'; f2p.moveTo(new core.Location(3022, 5782, 0));
    const chaosRubble = rubble(3017, 5790, 10690), flawedRubble = rubble(3019, 5792, 10696);
    invoke(f2p, chaosRubble);
    assert.ok(f2p.messages.some(text => text.includes("members' world")), 'Chaos rubble is refused on a free-to-play world');
    assert.equal(require('../plugins/npcs/CamdozaalGolems.plugin')._test.stateByPlayer.has(f2p), false, 'nothing was awakened');
    invoke(f2p, flawedRubble);
    assert.equal(require('../plugins/npcs/CamdozaalGolems.plugin')._test.stateByPlayer.has(f2p), true, 'Flawed rubble awakens on a free-to-play world');
    h.hooks.onPlayerLogout[0]({ player: f2p });
  } finally { core.WorldDefinition.isMembersWorld = wasMembers; }

  // Canonical npc-drops: Chaos core is tertiary 2/15, not guaranteed and not quest-gated.
  const drops = require('../plugins/npcs/NpcDrops.plugin').__internals;
  drops.loadDrops();
  const table10689 = drops.tablesByNpc.get(10689)[0];
  const table10690 = drops.tablesByNpc.get(10690)[0];
  assert.equal(table10689, table10690);
  assert.equal(table10689.entries.some(entry => entry.item_id === I.CHAOS_CORE), false);
  const coreEntry = table10689.tertiary.find(entry => entry.item_id === I.CHAOS_CORE);
  assert.equal(coreEntry.weight, 2);
  assert.equal(coreEntry.out_of, 15);
  const originalRandom = Math.random;
  try {
    Math.random = () => 0;
    assert.ok(drops.rollTable(table10689, {}, one).some(drop => drop.itemId === I.CHAOS_CORE));
    Math.random = () => 0.9999;
    assert.equal(drops.rollTable(table10690, {}, two).some(drop => drop.itemId === I.CHAOS_CORE), false);
  } finally { Math.random = originalRandom; }

  // Death releases the golem for the normal NPC respawn, with no quest grant.
  h.hooks.onNpcDeath[0]({ npcId: 10689, npc: one });
  assert.equal(one.getOwner(), null, 'normal world rubble owner is cleared');
  assert.equal(h.worldItems.some(item => item.getItem().getId() === I.CHAOS_CORE), false);

  // Leaving the ruins: the golem dies with no killer, once.
  area.postLeave(p2, false);
  assert.equal(two.getHitpoints(), 0);
  assert.equal(two.getOwner(), null);
  const resets = [two.movementResets, two.combatResets];
  area.postLeave(p2, false);
  assert.deepEqual([two.movementResets, two.combatResets], resets, 'it disintegrates only once');

  // Logging out while it is still rising: it settles back as rubble.
  const three = rubble(3023, 5775);
  invoke(p1, three);
  h.hooks.onPlayerLogout[0]({ player: p1 });
  assert.equal(three.getNpcTransformationId(), -1);
  assert.equal(three.getOwner(), null);

  // The same rubble wakes again; walking far away disintegrates the golem.
  invoke(p1, three);
  wait(p1, RISE_TICKS);
  assert.equal(three.getNpcTransformationId(), 10689);
  p1.moveTo(new core.Location(three.getLocation().getX() + DISINTEGRATE_DISTANCE + 1, three.getLocation().getY(), 0));
  wait(p1, 1);
  assert.equal(three.getHitpoints(), 0);
});

for (const [label, gang] of [['Phoenix Gang', 1], ['Black Arm Gang', 2], ['legacy save without a gang flag', undefined]]) {
  test(`Defender of Varrock starts after Shield of Arrav for ${label}`, () => {
    const h = harness('DefenderOfVarrock'), p = player();
    defenderRequirements(h, p);
    if (gang === undefined) p.attrs.delete('shield-of-arrav.gang');
    else p.attrs.set('shield-of-arrav.gang', gang);
    const elias = h.npcActions.get('Elias White')['Talk-to'];
    elias({ player: p, npcId: N.ELIAS_WHITE, npc: { getLocation: () => new core.Location(3283, 3501, 0) } });
    h.continueUntil(p, () => Boolean(p.prompt));
    assert.equal(h.quest.getStage(p), 0, 'the offer alone must not start the quest');
    h.choose(p, 'Yes.');
    assert.equal(h.quest.getStage(p), 2);
    assert.equal(p.attrs.get('shield-of-arrav.gang'), gang, 'starting never changes the gang');
  });
}

for (const missing of ['shield_of_arrav', 'temple_of_ikov', 'below_ice_mountain', 'family_crest',
  'garden_of_tranquillity', 'what_lies_below', 'romeo_and_juliet', 'demon_slayer', 'smithing', 'hunter']) {
  test(`Defender of Varrock still refuses when ${missing} is missing`, () => {
    const h = harness('DefenderOfVarrock'), p = player();
    defenderRequirements(h, p, { missingQuest: missing, smithing: missing === 'smithing' ? 54 : 55,
      hunter: missing === 'hunter' ? 51 : 52 });
    // Even an established Black Arm membership does not substitute for quest completion.
    const elias = h.npcActions.get('Elias White')['Talk-to'];
    elias({ player: p, npcId: N.ELIAS_WHITE, npc: { getLocation: () => new core.Location(3283, 3501, 0) } });
    while (p.manager.getCurrent()) p.manager.advance();
    assert.equal(h.quest.getStage(p), 0);
    assert.ok(p.text.includes('not in need'));
    assert.equal(p.prompt, null, 'no start offer without every prerequisite');
  });
}

test('Defender and Curse of Arrav share the placed trapdoor without skipping the key route', (t) => {
  const h = dov(t, ['CurseOfArrav', 'DefenderOfVarrock']), p = h.player();
  h.quest.setStage(p, 6);
  for (const clue of DOV_CLUES) { inspectClue(h, p, clue); p.manager.reset(); }
  assert.equal(h.quest.getStage(p), 10);
  p.attrs.set('quest.defender_of_varrock.key', 'player');
  p.items.set(I.GRUBBY_KEY_4, 1);
  p.attrs.set(DOV_FOLLOWING, 1);
  p.moveTo(new core.Location(3342, 3515, 0));
  const opened = h.object(p, DOV_TRAPDOOR, 'Open', 3343, 3515);
  assert.equal(opened.handled, true);
  h.continueUntil(p, () => Boolean(p.prompt));
  assert.equal(p.items.get(I.GRUBBY_KEY_4), 0, 'Defender, not Curse, consumes the key');
  h.choose(p, "Let's do it.");
  h.continueUntil(p, () => !p.manager.getCurrent());
  h.tick(1);
  assert.equal(h.quest.getStage(p), 14);
  assert.ok(baseArea(p), 'Defender\'s descent is into the player\'s own copy');
  assert.deepEqual(src(p), [3560, 4552, 0]);

  const inactive = h.player();
  const curse = h.quests.find(q => q.key === 'curse_of_arrav');
  curse.setStage(inactive, 20);
  const curseOpen = h.object(inactive, DOV_TRAPDOOR, 'Open', 3343, 3515);
  assert.equal(curseOpen.handled, true, 'Curse still owns the trapdoor when Defender is inactive');

  const done = h.player();
  h.quest.setStage(done, 56);
  curse.setStage(done, 20);
  const curseDone = h.object(done, DOV_TRAPDOOR, 'Open', 3343, 3515);
  assert.equal(curseDone.handled, true, 'Curse resumes ownership after Defender completion');
});

test('real Mining task yields normal Barronite deposit XP/message and canonical shards outcome', () => {
  const Mining = require('../plugins/skills/Mining.plugin');
  const rockTable = Mining.ROCKS.find(rock => rock.objectName === 'Barronite rocks');
  assert.equal(rockTable.level, 14);
  assert.equal(rockTable.xp, 32);
  assert.equal(rockTable.respawnTicks, 100);
  assert.deepEqual(rockTable.objectIds, [41547, 41548, 41549, 41550]);
  assert.deepEqual(rockTable.chance, [80, 100], 'Wiki Barronite rocks skilling success chart');
  assert.deepEqual(rockTable.outcomes.map(outcome => [outcome.itemId, outcome.weight, outcome.xp]), [
    [I.BARRONITE_SHARDS, 76, 16],
    [I.BARRONITE_DEPOSIT, 24, 32],
  ]);

  const h = harness('skills/Mining.plugin');
  const p = player();
  p.moveTo(new core.Location(2941, 5809, 0));
  p.items.set(I.BRONZE_PICKAXE, 1);
  const rockObject = {
    getId: () => 41547, getLocation: () => new core.Location(2941, 5810, 0),
    getType: () => 10, getFace: () => 0, getPrivateArea: () => null,
    isWithinInteractionDistance: () => true,
  };
  const {
    MapObjects,
  } = require('../dist/game/entity/impl/object/MapObjects');
  const originalGet = MapObjects.get;
  const originalRandom = Math.random;
  try {
    MapObjects.get = () => rockObject;
    // gem pre-roll 0 (miss), success roll 0 (hit), outcome roll 0.8 -> deposit (76..99), quantity roll 0.
    const rolls = [0, 0, 0.8, 0];
    Math.random = () => rolls.shift() ?? 0;
    h.namedObjects.get('Barronite rocks').Mine({
      player: p, object: rockObject,
      definition: { getName: () => 'Barronite rocks' }, handled: false,
    });
    for (let i = 0; i < 20 && !p.items.get(I.BARRONITE_DEPOSIT); i++) h.tick(1);
    // Barronite keeps standing through its ores and runs out on its own 33-tick timer.
    // Mining also submits Cam Torum's water cycle (CalcifiedWater.Mining.js).
    assert.ok(h.tasks.some(task => task.constructor.name === 'MiningTask'), 'mining task submitted');
    assert.equal(h.tasks.filter(task => task.constructor.name === 'RockRespawnTask').length, 0, 'no respawn task yet');
    assert.equal(p.items.get(I.BARRONITE_DEPOSIT), 1);
    assert.equal(p.items.get(I.BARRONITE_SHARDS), undefined);
    assert.ok(p.log.some(([key, , text]) => key === 'sendTypedMessage' && text === 'You manage to mine a barronite deposit.'),
      'the ore line is spam');
    assert.deepEqual(p.xp.at(-1), [core.Skill.MINING.getIndex(), 32]);
  } finally {
    MapObjects.get = originalGet;
    Math.random = originalRandom;
  }
});

const DOV_VIS = 9658, DOV_FOLLOWER = 12754, DOV_ROVIN = 12627, DOV_RELDO = 12626;
const DOV_CUTSCENE_STATUS = 542, DOV_MINIMAP_STATE = 6719;
const at = p => [p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()];
/** Emits a dialogue line as the runtime does and runs its display/continue hooks. */
function say(h, p, npcId, text) {
  const event = h.line(p, npcId, text);
  event.before?.();
  event.after?.();
  return event;
}
function finishDialogue(h, p, limit = 200) {
  for (let i = 0; i < limit && p.manager.getCurrent(); i++) {
    if (p.prompt) return;
    p.manager.advance();
  }
}
const follower = (h, p) => h.npcs.find(npc => npc.id === DOV_FOLLOWER && npc.owner === p && !npc.removed) ?? null;
const castNpc = (h, p, id) => sceneNpcs(h, p).filter(npc => npc.id === id);
const fades = p => p.log.filter(row => row[0] === 'mountSubInterface' && row[2] === 174).map(row => row[4].postScripts[0].args);
const tints = p => p.log.filter(row => row[0] === 'sendSubInterface' && row[2] === 174).map(row => row[4].postScripts[0].args);
const songs = p => p.log.filter(row => row[0] === 'sendSong').map(row => row[1]);
const soundIds = p => p.log.filter(row => row[0] === 'sendSound').map(row => row[1]);
/** The controls a cutscene takes: all given back, and none of its people left. */
function assertReleased(h, p, message) {
  assert.equal(inScene(h, p), false, `${message}: world clicks go through`);
  assert.equal(p.blocked, false, `${message}: movement`);
  assert.equal(p.untargetable, false, `${message}: targetable again`);
  assert.equal(p.varbits.get(DOV_CUTSCENE_STATUS) ?? 0, 0, `${message}: cutscene_status`);
  assert.equal(p.varbits.get(DOV_MINIMAP_STATE) ?? 0, 0, `${message}: the minimap`);
}
function assertHeld(h, p, message) {
  assert.equal(inScene(h, p), true, `${message}: world clicks are refused`);
  assert.equal(p.blocked, true, `${message}: movement is blocked`);
  assert.equal(p.untargetable, true, `${message}: nothing attacks the player`);
}

test('Defender of Varrock shows Elias through elias_white_vis and spawns his follower', (t) => {
  const h = dov(t), p = h.player();
  h.quest.setStage(p, 4);
  p.attrs.set(DOV_FOLLOWING, 1);
  login(h, p);
  assert.equal(p.varbits.get(DOV_VIS), 1, 'following: varbit 9658 is 1');
  const elias = follower(h, p);
  assert.ok(elias, 'the follower 12754 is spawned');
  assert.equal(elias.owner, p);
  assert.equal(elias.ownerOnly, true);
  assert.equal(elias.getFollowing(), p);
  assert.equal(elias.movementSteps, 2, 'he runs to keep up, as the recording\'s follower does');
  assert.equal(p.configs.get(447) >>> 16, DOV_FOLLOWER, 'varp 447 names the follower');
  login(h, p);
  assert.equal(h.npcs.filter(npc => npc.id === DOV_FOLLOWER && !npc.removed).length, 1, 'a second login pass spawns no second follower');

  // The follower's own "I need to do something else." sends Elias back to the inn.
  const talk = h.npcActions.get('Elias White')['Talk-to'];
  assert.equal(talk({ player: p, npcId: N.ELIAS_WHITE, npc: elias }), true);
  h.emit('npc-dialogue:choice', { player: p, npcId: N.ELIAS_WHITE_2, option: 'I need to do something else.' });
  p.manager.reset();
  h.tick(1);
  assert.equal(p.attrs.get(DOV_FOLLOWING), 0);
  assert.equal(p.varbits.get(DOV_VIS), 0, 'back at the Jolly Boar Inn');
  assert.equal(elias.removed, true);
  assert.equal(p.configs.get(447), -1, 'the follower slot is emptied');

  // The inn Elias resolves from 6958 and plays the re-talk that starts the follow again.
  assert.equal(talk({ player: p, npcId: N.ELIAS_WHITE, npc: { getLocation: () => new core.Location(3283, 3501, 0) } }), true);
  h.action(p, N.ELIAS_WHITE, 'SH3bFy');
  assert.equal(p.varbits.get(DOV_VIS), 1);

  for (const [stage, vis] of [[14, 2], [18, 7], [28, 3], [30, 4], [52, 4], [54, 5]]) {
    h.quest.setStage(p, stage);
    assert.equal(p.varbits.get(DOV_VIS), vis, `stage ${stage} shows vis ${vis}`);
  }
  assert.equal(h.npcs.filter(npc => npc.id === DOV_FOLLOWER && !npc.removed).length, 0, 'no follower once Elias has gone');
  // A logout takes the follower with it.
  const out = h.player();
  h.quest.setStage(out, 4);
  out.attrs.set(DOV_FOLLOWING, 1);
  login(h, out);
  assert.ok(follower(h, out));
  logout(h, out);
  assert.equal(follower(h, out), null);
  assert.equal(out.attrs.get(DOV_FOLLOWING), 1, 'on the trail he follows again at the next login');
});

test('Defender of Varrock base entry: Elias waits at the landing, then follows from his line', (t) => {
  const h = dov(t), p = h.player();
  h.quest.setStage(p, 12);
  p.attrs.set(DOV_FOLLOWING, 1);
  p.attrs.set(DOV_BITS, DOV_BIT.UNLOCKED);
  for (const bit of DOV_TRAIL) p.attrs.set(`quest.defender_of_varrock.trail.${bit}`, 1);
  h.emit('npc-dialogue:choice', { player: p, npcId: N.ELIAS_WHITE_2, option: "Let's do it." });
  login(h, p);
  const surface = follower(h, p);
  assert.ok(surface, 'he follows on the surface');
  p.moveTo(new core.Location(3342, 3515, 0));
  h.object(p, DOV_TRAPDOOR, 'Enter', 3343, 3515);
  h.continueUntil(p, () => Boolean(p.prompt));
  h.choose(p, "Let's do it.");
  finishDialogue(h, p);
  h.tick(1);
  assert.ok(baseArea(p), 'the base is a private copy');
  assert.deepEqual(src(p), [3560, 4552, 0], 'recording: the trapdoor lands on 3560,4552');
  assert.equal(h.quest.getStage(p), 14);
  assert.equal(p.varbits.get(DOV_VIS), 2, 'Elias at the landing');
  assert.equal(surface.removed, true, 'the surface follower is not dragged into the copy');
  assert.equal(follower(h, p), null);
  const landing = castNpc(h, p, 12750);
  assert.equal(landing.length, 1, 'the copy has its own Elias (dov_elias_white_base)');
  assert.deepEqual(src(p, landing[0].getLocation()), DOV_SCENES.base.elias.at);
  assert.equal(landing[0].getArea(), p.getArea());
  h.tick(1);
  assert.ok(p.text.includes('Fascinating'), 'the entry lines play');
  // The entry cut short: his spot in the copy reads as the real map's, and his entry lines play again.
  p.manager.reset();
  const talk = h.npcActions.get('Elias White')['Talk-to'];
  assert.equal(talk({ player: p, npcId: N.ELIAS_WHITE, npc: landing[0] }), true, 'the copy\'s Elias is the base\'s Elias');
  assert.ok(p.text.includes('Fascinating'));
  say(h, p, N.ELIAS_WHITE_2, "Then let's look around and find out!");
  assert.equal(h.quest.getStage(p), 16);
  assert.equal(p.varbits.get(DOV_VIS), 1, 'he follows once the entry lines are over');
  const inside = follower(h, p);
  assert.ok(inside, 'a follower of the copy');
  assert.equal(inside.getArea(), p.getArea(), 'who stands in the copy with the player');
  assert.ok(p.getArea().contains(inside.getLocation()));
  assert.equal(inside.movementSteps, 2);
  assert.equal(inside.getFollowing(), p);

  // Out by the ladder before the first balcony: Elias stays at his spot by the ladder.
  const climbs = [];
  (h.events['ladders:climbUp'] ??= []).push(event => climbs.push(event));
  const copy = p.getArea();
  const request = { player: p, objectId: O.LADDER_445, handled: false, location: {} };
  h.emit('ladders:climb', request);
  assert.equal(request.handled, true);
  assert.equal(copy.isDestroyed(), true, 'the copy ends with the climb');
  assert.equal(p.getArea(), null);
  assert.deepEqual(at(p), [3560, 4552, 0], 'the climb starts from the real map\'s ladder');
  assert.equal(climbs.length, 1);
  assert.deepEqual([climbs[0].destination.getX(), climbs[0].destination.getY(), climbs[0].destination.getZ()], [3342, 3515, 0]);
  assert.equal(inside.removed, true);
  assert.equal(Number(p.attrs.get(DOV_FOLLOWING)), 0);
  assert.equal(p.varbits.get(DOV_VIS), 2, 'he is back at his base spot');
  assert.equal(p.attrs.get(DOV_EXIT), null);
  assert.equal(sceneNpcs(h, p).length, 0);
  assert.equal(h.quest.getStage(p), 16);
});

test('Defender of Varrock base copy: Elias, the ranks, the wanderers, multi-combat and the forty-tick respawn', (t) => {
  const h = dov(t), p = h.player();
  const B = DOV_SCENES.base;
  const area = intoBase(h, p, 18, DOV_BIT.BALCONY_1);
  p.manager.reset();
  // The copy: 12 x 8 chunks from chunk 440,568 (source tiles 3520-3615, 4544-4607), every plane.
  assert.ok(area instanceof core.TemplatedInstanceArea);
  assert.equal(area.widthChunks, 12); assert.equal(area.heightChunks, 8);
  for (const z of [0, 3]) {
    assert.deepEqual(area.getChunk(z, 0, 0), { sourceChunkX: 440, sourceChunkY: 568, sourcePlane: z, rotation: 0 });
    assert.deepEqual(area.getChunk(z, 11, 7), { sourceChunkX: 451, sourceChunkY: 575, sourcePlane: z, rotation: 0 });
  }
  assert.deepEqual(srcXY(p, area.tile(0, 0, 0)), [3520, 4544]);
  assert.deepEqual(srcXY(p, area.tile(95, 63, 0)), [3615, 4607]);
  assert.ok(area.getBaseX() >= 8192, 'outside the real map');
  assert.equal(area.getMusicTrack(p), B.music);
  assert.equal(area.isMulti(), true, 'multiway_indicator 1 (tick 429)');
  assert.equal(area.canTeleport(), null, 'teleports are left to the normal checks: the base is an ordinary dungeon');

  const people = sceneNpcs(h, p);
  assert.ok(people.every(npc => npc.ownerOnly === true && npc.getArea() === area && area.contains(npc.getLocation()) && npc.__skipDefaultRespawn === true));
  const where = npc => [npc.id, ...srcXY(p, npc.getLocation())];
  const byTile = (a, b) => a[1] - b[1] || a[2] - b[2];
  const ranks = people.filter(npc => npc.__dovFormation), wanderers = people.filter(npc => npc.__dovZombie);
  assert.equal(B.formation.length, 18); assert.equal(B.zombies.length, 17);
  assert.deepEqual(ranks.map(where).sort(byTile), [...B.formation].sort(byTile), 'eighteen drawn up below the balconies');
  assert.deepEqual(wanderers.map(where).sort(byTile), [...B.zombies].sort(byTile), 'seventeen in the side rooms');
  assert.ok(ranks.every(npc => npc.wanderRadius === 0), 'the ranks stand still');
  assert.ok(ranks.every(npc => { const [x, y] = srcXY(p, npc.getLocation()); return srcXY(p, npc.faces).join() === [x, y - 1].join(); }), 'facing south');
  assert.ok(wanderers.every(npc => npc.wanderRadius > 0), 'the others wander');
  assert.ok(!wanderers.some(npc => { const [x, y] = srcXY(p, npc.getLocation()); return Math.abs(x - 3560) <= 6 && Math.abs(y - 4552) <= 6; }), 'none by the ladder');
  assert.deepEqual(castNpc(h, p, B.elias.id).map(where), [[B.elias.id, 3560, 4551]]);
  assert.equal(people.length, 1 + 18 + 17, 'nobody else at stage 18');
  assert.equal(h.npcs.filter(npc => !npc.removed && npc.owner !== p).length, 0, 'and nobody is spawned on the real map');

  // The ranks cannot be attacked (live hides their options) and attack nobody; the wanderers fight as usual.
  for (const rank of ranks) {
    assert.equal(area.canAttack(p, rank), false);
    assert.equal(area.canAttack(rank, p), false);
    assert.equal(area.npcAggression(p, rank), false);
  }
  for (const wanderer of wanderers) {
    assert.equal(area.canAttack(p, wanderer), null, 'left to the normal combat checks');
    assert.equal(area.canAttack(wanderer, p), null);
    assert.equal(area.npcAggression(p, wanderer), null);
  }
  assert.equal(area.canAttack(p, castNpc(h, p, B.elias.id)[0]), false, 'Elias is not a target');

  // A wanderer's death: it is back on its recorded tile forty ticks later (the Wiki's respawn time), once.
  const death = hookNamed(h.hooks.onNpcDeath, 'handleNpcDeath');
  const victim = wanderers[3], spec = where(victim);
  death({ npcId: victim.id, killer: p, npc: victim });
  h.api.removeNpc(victim);
  assert.equal(B.respawnTicks, 40);
  h.tick(B.respawnTicks - 1);
  assert.equal(sceneNpcs(h, p).filter(npc => npc.__dovZombie).length, 16, 'not before the fortieth tick');
  h.tick(1);
  const back = sceneNpcs(h, p).filter(npc => npc.__dovZombie && !wanderers.includes(npc));
  assert.equal(back.length, 1, 'one zombie is back');
  assert.deepEqual(where(back[0]), spec, 'on its own tile, the same zombie');
  assert.equal(area.canAttack(p, back[0]), null);
  h.tick(80);
  assert.equal(sceneNpcs(h, p).filter(npc => npc.__dovZombie).length, 17, 'and it is not spawned twice');
  // The mist it leaves (stage 18-25) is the copy's own loc on the tile it died on.
  const mist = h.objects.filter(object => object.getId() === 50690);
  assert.equal(mist.length, 1);
  assert.deepEqual(srcXY(p, mist[0].getLocation()), spec.slice(1));
  assert.equal(mist[0].getPrivateArea(), area);
  assert.ok(p.messages.includes('A strange red mist rises from the dying zombie.'));
  // A respawn pending when the copy ends dies with it.
  death({ npcId: wanderers[5].id, killer: p, npc: wanderers[5] });
  h.api.removeNpc(wanderers[5]);
  logout(h, p);
  const before = h.npcs.length;
  h.tick(B.respawnTicks + 5);
  assert.equal(h.npcs.length, before, 'no zombie is spawned for a copy that is gone');
  assert.equal(sceneNpcs(h, p).length, 0);

  // Who stands below the balconies follows the quest (ticks 429, 554, 1649, 2019).
  const S = B.sharathteerk, Z = B.zemouregal;
  for (const [stage, expected] of [
    [14, [[S.id, S.early[0], S.early[1]]]], [16, [[S.id, S.early[0], S.early[1]]]], [18, []], [22, []],
    [24, [[Z.id, Z.late[0], Z.late[1]], [S.id, S.late[0], S.late[1]]]], [26, [[Z.id, Z.late[0], Z.late[1]], [S.id, S.late[0], S.late[1]]]],
  ]) {
    const q = h.player();
    intoBase(h, q, stage);
    const named = sceneNpcs(h, q).filter(npc => npc.id === S.id || npc.id === Z.id).map(npc => [npc.id, ...srcXY(q, npc.getLocation())]);
    assert.deepEqual(named.sort(byTile), [...expected].sort(byTile), `stage ${stage}`);
    assert.ok(sceneNpcs(h, q).filter(npc => npc.id === S.id || npc.id === Z.id).every(npc => q.getArea().canAttack(q, npc) === false));
    assert.equal(sceneNpcs(h, q).length, 36 + expected.length);
    logout(h, q);
  }
});

test('Defender of Varrock mist: a zombie killed in the copy leaves it between 18 and the second gate, and a bottle takes it', (t) => {
  const h = dov(t);
  const death = hookNamed(h.hooks.onNpcDeath, 'handleNpcDeath');
  const useOn = hookNamed(h.hooks.onItemOnObject, 'handleItemOnObject');
  const mists = () => h.objects.filter(object => object.getId() === 50690);
  for (const [stage, leaves] of [[14, false], [16, false], [18, true], [20, true], [24, true], [26, false]]) {
    const p = h.player();
    intoBase(h, p, stage);
    const zombie = sceneNpcs(h, p).find(npc => npc.__dovZombie);
    const count = mists().length;
    death({ npcId: zombie.id, killer: p, npc: zombie });
    assert.equal(mists().length - count, leaves ? 1 : 0, `stage ${stage}`);
    logout(h, p);
  }
  const p = h.player();
  const area = intoBase(h, p, 18, DOV_BIT.BALCONY_1);
  const zombies = sceneNpcs(h, p).filter(npc => npc.__dovZombie);
  // Someone else's kill, or one with no killer, leaves this player nothing.
  const count = mists().length;
  death({ npcId: zombies[0].id, killer: null, npc: zombies[0] });
  death({ npcId: zombies[0].id, killer: h.player(), npc: zombies[0] });
  assert.equal(mists().length, count);
  for (const zombie of zombies.slice(0, 4)) death({ npcId: zombie.id, killer: p, npc: zombie });
  const own = mists().filter(object => object.getPrivateArea() === area);
  assert.equal(own.length, 4, 'one mist a kill');
  // Bottles: none, then one at a time up to the three a gate takes.
  const use = (object, itemId = I.BOTTLE) => { const event = { player: p, object, objectId: 50146, itemId, location: {}, handled: false }; useOn(event); return event; };
  assert.equal(use(own[0]).handled, true);
  assert.ok(p.messages.includes('You need an empty bottle to collect the mist.'));
  assert.ok(h.objects.includes(own[0]), 'the mist stays');
  p.items.set(I.BOTTLE, 4);
  for (let i = 0; i < 3; i++) {
    use(own[i]);
    assert.equal(p.items.get(I.BOTTLE_OF_MIST), i + 1);
    assert.equal(p.items.get(I.BOTTLE), 3 - i);
    assert.ok(!h.objects.includes(own[i]), 'a filled mist source is removed');
  }
  use(own[3]);
  assert.equal(p.items.get(I.BOTTLE_OF_MIST), 3, 'three is enough');
  assert.ok(p.messages.includes('You already have enough bottles of mist.'));
  assert.ok(h.objects.includes(own[3]));
  assert.equal(use(own[3], I.GRUBBY_KEY_4).handled, true, 'another item on the mist does nothing');
  assert.equal(p.items.get(I.BOTTLE_OF_MIST), 3);
});

test('Defender of Varrock first balcony cutscene: the recorded choreography, stage 18, and the controls back', (t) => {
  const h = dov(t), p = h.player();
  const D = DOV_SCENES.balcony1;
  p.attrs.set(DOV_FOLLOWING, 1);
  for (const bit of DOV_TRAIL) p.attrs.set(`quest.defender_of_varrock.trail.${bit}`, 1);
  const area = intoBase(h, p, 16);
  p.manager.reset();
  const tile = ([x, y]) => [x, y];
  const elias = follower(h, p);
  assert.ok(elias, 'Elias follows in the copy');
  const sharathteerk = castNpc(h, p, 12617)[0];
  p.moveTo(area.sourceTile(3564, 4569, 0));
  assert.equal(h.object(p, DOV_BALCONY_1, 'Look-over').handled, true);
  // Tick 453: the fade out; the follower gives way to the scene's own Elias; the player is held.
  assertHeld(h, p, 'from the click');
  assert.equal(elias.removed, true, 'the follower is removed before the scene');
  assert.equal(follower(h, p), null);
  assert.deepEqual(fades(p).at(-1), [0, 255, 0, 0, 50], 'fade out');
  assert.equal(p.varbits.get(DOV_CUTSCENE_STATUS), undefined, 'the cutscene state comes two ticks later');
  assert.equal(h.object(p, DOV_BALCONY_1, 'Look-over').handled, true, 'a second click is taken and starts nothing');
  h.tick(2);
  assert.equal(p.varbits.get(DOV_CUTSCENE_STATUS), 1);
  assert.equal(p.varbits.get(DOV_MINIMAP_STATE), 2, 'the minimap is off, as live hides it (tick 453)');
  assert.equal(p.varbits.get(core.CacheDefinitions.getVarbitId('fov_clamp')), 3);
  assert.equal(p.npcViewDistance, 32);
  assert.deepEqual(src(p), D.stand, 'the scene stands the player where the recording does');
  const cast = id => { const found = castNpc(h, p, id); assert.equal(found.length, 1, `one ${id}`); return found[0]; };
  const sceneElias = cast(D.elias.id), zemouregal = cast(D.zemouregal.id), arrav = cast(D.arrav.id);
  assert.deepEqual(src(p, sceneElias.getLocation()), D.elias.at);
  assert.deepEqual(src(p, zemouregal.getLocation()), D.zemouregal.at);
  assert.deepEqual(src(p, arrav.getLocation()), D.arrav.at);
  assert.ok([sceneElias, zemouregal, arrav].every(npc => npc.scripted === true), 'they walk recorded tiles');
  assert.equal(h.objects.filter(object => object.getPrivateArea() === area && D.locs.some(loc => loc.id === object.getId())).length, D.locs.length, 'the view\'s own locs');
  h.tick(1);
  assert.deepEqual(camera(p, 'sendCameraMoveTo'), D.camera.move, 'first balcony camera');
  assert.deepEqual(camera(p, 'sendCameraLookAt'), D.camera.look);
  h.tick(1);
  assert.deepEqual(fades(p).at(-1), [0, 0, 0, 255, 50], 'fade in at tick 4');
  assert.deepEqual(zemouregal.walks.map(to => srcXY(p, to)), D.zemouregal.walk.map(tile), 'Zemouregal walks over to Sharathteerk (455-461)');
  assert.equal(p.manager.getCurrent(), undefined);
  h.tick(8);
  assert.equal(p.manager.getCurrent(), undefined, 'no line before tick 13');
  h.tick(1);
  assert.ok(cont(p), 'the first line, thirteen ticks in');
  // Lines 2-6; continuing "Besides, Lucien isn't the only one..." walks Arrav up, and the next line waits five ticks.
  for (let i = 1; i <= 5; i++) assert.ok(cont(p), `line ${i + 1}`);
  assert.deepEqual(arrav.walks.map(to => srcXY(p, to)), [tile(D.arrav.walk)], 'Arrav walks up (501-505)');
  h.tick(1);
  assert.deepEqual(srcXY(p, zemouregal.faces), tile(D.arrav.walk), 'both Mahjarrat turn to him');
  assert.deepEqual(srcXY(p, sharathteerk.faces), tile(D.arrav.walk));
  h.tick(3);
  assert.equal(p.manager.getCurrent(), undefined);
  h.tick(1);
  for (let i = 6; i <= 8; i++) assert.ok(cont(p), `line ${i + 1}`);
  // "I see it's just as I suspected.": the camera turns to Elias (516).
  assert.ok(p.text.startsWith("I see it's just as I suspected."), p.text);
  assert.deepEqual(camera(p, 'sendCameraMoveTo'), D.eliasCamera.move, 'recording tick 516: the second camera');
  assert.deepEqual(camera(p, 'sendCameraLookAt'), D.eliasCamera.look);
  for (let i = 9; i <= 12; i++) assert.ok(cont(p), `line ${i + 1}`);
  assert.ok(p.text.startsWith(BALCONY_LINE), p.text);
  assert.equal(h.quest.getStage(p), 16, 'the stage waits for the last line');
  assert.ok(cont(p), 'the fourteenth and last line');
  // The end: the stage with the fade out, the state off two ticks later, the fade in two after that.
  assert.equal(h.quest.getStage(p), 18);
  assert.equal(p.attrs.get(DOV_BITS) & DOV_BIT.BALCONY_1, DOV_BIT.BALCONY_1);
  assert.equal(p.varbits.get(DOV_VIS), 7, 'Elias has left for Varrock');
  for (const bit of DOV_TRAIL) assert.equal(p.varbits.get(bit), 0, `trail varbit ${bit} clears at 18`);
  assert.equal(Number(p.attrs.get(DOV_FOLLOWING)), 0);
  assert.deepEqual(fades(p).at(-1), [0, 255, 0, 0, 50]);
  assertHeld(h, p, 'until the fade has closed');
  h.tick(2);
  assertReleased(h, p, 'two ticks after the last line');
  assert.equal(p.varbits.get(core.CacheDefinitions.getVarbitId('fov_clamp')), 0);
  assert.equal(p.npcViewDistance, null);
  assert.ok(p.log.some(row => row[0] === 'sendTabInterface'), 'the side tabs are back');
  assert.ok([sceneElias, zemouregal, arrav, sharathteerk].every(npc => npc.removed), 'the cast has gone, Sharathteerk with it (tick 554)');
  assert.equal(sceneNpcs(h, p).length, 36, 'the base keeps its own people');
  assert.equal(follower(h, p), null, 'and Elias does not follow any more');
  assert.equal(h.objects.filter(object => D.locs.some(loc => loc.id === object.getId())).length, 0, 'the view\'s locs are gone');
  assert.deepEqual(src(p), D.stand);
  h.tick(2);
  assert.deepEqual(fades(p).at(-1), [0, 0, 0, 255, 50], 'fade in');
  assert.equal(baseArea(p), area, 'the copy plays on');
  // It plays once.
  told(p);
  h.object(p, DOV_BALCONY_1, 'Look-over');
  assert.equal(inScene(h, p), false);
  assert.ok(told(p).includes("There doesn't seem to be a lot going on down there."));
  assert.equal(h.quest.getStage(p), 18);
});

test('Defender of Varrock Arrav at the first gate: stage 22 as it starts, 24 as it ends, then the two Mahjarrat below the second balcony', (t) => {
  const h = dov(t), p = h.player();
  const D = DOV_SCENES.arrav;
  const area = intoBase(h, p, 18, DOV_BIT.BALCONY_1);
  p.manager.reset();
  p.items.set(I.BOTTLE_OF_MIST, 3);
  p.moveTo(area.sourceTile(3537, 4571, 0));
  assert.equal(toggleGate(h, p, DOV_GATE_1).handled, false);
  assert.equal(h.quest.getStage(p), 20, 'the gate absorbing the mist is 20 (recording tick 1612)');
  assert.equal(inScene(h, p), false, 'the gate opens first');
  h.tick(1);
  assert.equal(inScene(h, p), false);
  h.tick(1);
  assertHeld(h, p, 'two ticks after the gate (1615)');
  assert.equal(h.quest.getStage(p), 20);
  assert.equal(castNpc(h, p, D.arrav.id).length, 0);
  h.tick(2);
  assert.equal(h.quest.getStage(p), 22, 'Arrav\'s scene is 22');
  assert.deepEqual(src(p), D.stand);
  const arrav = castNpc(h, p, D.arrav.id);
  assert.equal(arrav.length, 1, 'one Arrav');
  assert.deepEqual(src(p, arrav[0].getLocation()), D.arrav.at);
  h.tick(1);
  assert.deepEqual(camera(p, 'sendCameraMoveTo'), D.camera.move);
  assert.deepEqual(camera(p, 'sendCameraLookAt'), D.camera.look);
  h.tick(1);
  assert.deepEqual(arrav[0].walks.map(to => srcXY(p, to)), [D.arrav.walk], 'he walks up to the gate (1618-1622)');
  h.tick(4);
  assert.equal(p.manager.getCurrent(), undefined, 'no line before tick 9');
  h.tick(1);
  for (let i = 0; i < 7; i++) assert.ok(cont(p), `line ${i + 1}`);
  assert.ok(p.text.startsWith(ARRAV_LINE), p.text);
  assert.ok(cont(p), 'the eighth and last line');
  assert.deepEqual(arrav[0].walks.slice(1).map(to => srcXY(p, to)), D.arrav.leave, 'and away again');
  assert.equal(h.quest.getStage(p), 22);
  h.tick(2);
  assert.equal(h.quest.getStage(p), 24, 'its end is 24');
  assertHeld(h, p, 'through the fade');
  h.tick(2);
  assertReleased(h, p, 'after Arrav');
  assert.equal(arrav[0].removed, true);
  const B = DOV_SCENES.base;
  assert.deepEqual(castNpc(h, p, B.zemouregal.id).map(npc => srcXY(p, npc.getLocation())), [B.zemouregal.late.slice(0, 2)], 'Zemouregal below the second balcony (1649)');
  assert.deepEqual(castNpc(h, p, B.sharathteerk.id).map(npc => srcXY(p, npc.getLocation())), [B.sharathteerk.late.slice(0, 2)]);
  assert.equal(sceneNpcs(h, p).length, 38);
  // The gate starts nothing more.
  toggleGate(h, p, DOV_GATE_1);
  h.tick(4);
  assert.equal(inScene(h, p), false);
  assert.equal(castNpc(h, p, D.arrav.id).length, 0);
});

test('Defender of Varrock second balcony cutscene ends at 28, and the ladder then leaves the copy for good', (t) => {
  const h = dov(t), p = h.player();
  const D = DOV_SCENES.balcony2, B = DOV_SCENES.base;
  const area = intoBase(h, p, 24, DOV_BIT.BALCONY_1 | DOV_BIT.GATE_1);
  p.manager.reset();
  // Before the second gate the balcony shows nothing.
  told(p);
  h.object(p, DOV_BALCONY_2, 'Look-over');
  assert.equal(inScene(h, p), false);
  assert.ok(told(p).includes("There doesn't seem to be a lot going on down there."));
  p.manager.reset();
  p.items.set(I.BOTTLE_OF_MIST, 3);
  assert.equal(toggleGate(h, p, DOV_GATE_2).handled, false);
  assert.equal(h.quest.getStage(p), 26);
  p.manager.reset();
  h.tick(4);
  assert.equal(inScene(h, p), false, 'the second gate starts no scene of its own');
  assert.equal(h.object(p, DOV_BALCONY_2, 'Look-over').handled, true);
  assertHeld(h, p, 'from the click');
  h.tick(2);
  assert.deepEqual(src(p), D.stand);
  assert.equal(p.varbits.get(DOV_CUTSCENE_STATUS), 1);
  assert.equal(h.objects.filter(object => object.getPrivateArea() === area && D.locs.some(loc => loc.id === object.getId())).length, D.locs.length);
  h.tick(1);
  assert.deepEqual(camera(p, 'sendCameraMoveTo'), D.camera.move, 'second balcony camera');
  assert.deepEqual(camera(p, 'sendCameraLookAt'), D.camera.look);
  h.tick(2);
  assert.equal(p.manager.getCurrent(), undefined, 'no line before tick 6');
  h.tick(1);
  const before = songs(p).length;
  for (let i = 0; i < 7; i++) assert.ok(cont(p), `line ${i + 1}`);
  assert.deepEqual(songs(p).slice(before), [D.silence], 'the track stops for Zemouregal\'s last line (2012)');
  assert.ok(cont(p));
  assert.equal(area.getMusicTrack(p), B.music, 'and is back for the player\'s');
  assert.equal(h.quest.getStage(p), 26);
  assert.ok(cont(p), 'the ninth and last line');
  assert.equal(h.quest.getStage(p), 28, 'the second balcony sends the player to Varrock');
  assert.equal(p.attrs.get(DOV_BITS) & DOV_BIT.BALCONY_2, DOV_BIT.BALCONY_2);
  assert.equal(p.varbits.get(DOV_VIS), 3, 'Elias waits in the palace');
  h.tick(2);
  assertReleased(h, p, 'after the second balcony');
  assert.equal(castNpc(h, p, B.zemouregal.id).length + castNpc(h, p, B.sharathteerk.id).length, 0, 'the two Mahjarrat have gone (2019)');
  assert.equal(h.objects.filter(object => D.locs.some(loc => loc.id === object.getId())).length, 0);
  // Wiki: "Looking over the second balcony ends the instance".
  assert.equal(area.isDestroyed(), true, 'the copy ends with the second balcony\'s cutscene');
  assert.equal(baseArea(p), null);
  assert.deepEqual(at(p), D.stand, 'the player stands on the real map\'s balcony tile');
  assert.equal(h.npcs.filter(npc => !npc.removed && npc.owner === p).length, 0, 'none of the copy\'s people outlive it');
  h.tick(2);
  told(p);
  h.object(p, DOV_BALCONY_2, 'Look-over');
  assert.equal(inScene(h, p), false, 'it plays once');
  p.manager.reset();
  h.emit('ladders:climb', { player: p, objectId: O.LADDER_445, handled: false, location: {} });
  assert.equal(h.quest.getStage(p), 28, 'the ladder moves nothing on');
  assert.equal(p.getArea(), null);
  assert.equal(area.isDestroyed(), true);
  // From 28 the base is the real map's: neither the trapdoor nor the zone opens a copy.
  hookNamed(h.hooks.onZoneEnter, 'handleBaseEnter')({ player: p });
  assert.equal(p.getArea(), null);
  p.moveTo(new core.Location(3342, 3515, 0));
  h.object(p, DOV_TRAPDOOR, 'Enter', 3343, 3515);
  assert.equal(p.getArea(), null);
  assert.deepEqual(at(p), [3560, 4552, 0], 'the trapdoor lands on the real map');
});

test('Defender of Varrock balcony scenes, mist bottles and the two gates, end to end in the copy', (t) => {
  const h = dov(t), p = h.player();
  p.attrs.set(DOV_FOLLOWING, 1);
  for (const bit of DOV_TRAIL) p.attrs.set(`quest.defender_of_varrock.trail.${bit}`, 1);
  const area = intoBase(h, p, 16);
  p.manager.reset();
  p.moveTo(area.sourceTile(3564, 4569, 0));
  h.object(p, DOV_BALCONY_1, 'Look-over');
  assert.equal(playScene(h, p), DOV_SCENES.balcony1.lines.length, 'every line of the first balcony is continued');
  assert.equal(h.quest.getStage(p), 18);
  assert.equal(h.worldItems.filter(item => !item.removed && item.getItem().getId() === I.BOTTLE).length, 8, 'the captured eight bottle spawns are present');

  const zombie = sceneNpcs(h, p).find(npc => npc.__dovZombie);
  hookNamed(h.hooks.onNpcDeath, 'handleNpcDeath')({ npcId: zombie.id, killer: p, npc: zombie });
  const mist = h.objects.find(object => object.getId() === 50690);
  assert.ok(mist, 'the dying zombie leaves a red-mist object');
  p.items.set(I.BOTTLE, 1);
  hookNamed(h.hooks.onItemOnObject, 'handleItemOnObject')({ player: p, object: mist, objectId: 50146, itemId: I.BOTTLE, location: {} });
  assert.equal(p.items.get(I.BOTTLE_OF_MIST), 1);
  assert.ok(!h.objects.includes(mist), 'a filled mist source is removed');
  p.moveTo(area.sourceTile(3537, 4571, 0));
  assert.equal(toggleGate(h, p, DOV_GATE_1).handled, true);
  p.manager.reset();
  assert.equal(h.quest.getStage(p), 18, 'one mist is not enough');
  p.items.set(I.BOTTLE_OF_MIST, 3);
  assert.equal(toggleGate(h, p, DOV_GATE_1).handled, false);
  h.tick(2);
  assert.equal(playScene(h, p), DOV_SCENES.arrav.lines.length);
  assert.equal(h.quest.getStage(p), 24);
  assert.equal(p.items.get(I.BOTTLE), 3, 'gate 1 returns the empty bottles for the second gate');
  p.items.set(I.BOTTLE_OF_MIST, 3);
  p.moveTo(area.sourceTile(3539, 4597, 0));
  assert.equal(toggleGate(h, p, DOV_GATE_2).handled, false);
  p.manager.reset();
  assert.equal(h.quest.getStage(p), 26);
  h.object(p, DOV_BALCONY_2, 'Look-over');
  assert.equal(playScene(h, p), DOV_SCENES.balcony2.lines.length);
  assert.equal(h.quest.getStage(p), 28, 'the second balcony sends the player to Varrock');
  assert.equal(p.varbits.get(DOV_VIS), 3, 'Elias waits in the palace');
  assertReleased(h, p, 'at the end');
  h.emit('ladders:climb', { player: p, objectId: O.LADDER_445, handled: false, location: {} });
  assert.equal(h.quest.getStage(p), 28, 'the ladder moves nothing on');
  assert.equal(p.getArea(), null);
});

const srcOf = (area, location) => { const tile = area.toSource(location); return [tile.getX(), tile.getY()]; };
const dreamArea = p => (p.getArea()?.getName?.() === 'defender-of-varrock-dream scene' ? p.getArea() : null);
const finaleArea = p => (p.getArea()?.getName?.() === 'defender-of-varrock-finale scene' ? p.getArea() : null);
const useOnForge = (h, p) => hookNamed(h.hooks.onItemOnObject, 'handleItemOnObject')({ player: p, itemId: I.IMBUED_BARRONITE, objectId: 41411, definition: { getId: () => O.SACRED_FORGE } });
/** "(Cutscene begins.)" at Dimintheis, and the tick its chat takes to close. */
function startFinale(h, p, stepId = 'eUroT0') {
  h.action(p, N.DIMINTHEIS, stepId);
  h.tick(1);
}

test('Defender of Varrock palace, Ramarno, the Dream Theatre and the invaded palace', (t) => {
  const h = dov(t), p = h.player();
  const D = DOV_SCENES.dream, Z = D.zemouregal;
  h.quest.setStage(p, 28);
  const elias = h.npcActions.get('Elias White')['Talk-to'];
  assert.equal(elias({ player: p, npcId: N.ELIAS_WHITE, npc: { getLocation: () => new core.Location(3209, 3476, 0) } }), true);
  p.moveTo(new core.Location(3210, 3476, 0));
  h.action(p, N.ELIAS_WHITE, 'BebI-p');
  h.tick(2);
  assert.equal(h.quest.getStage(p), 28, 'the move is three ticks behind the fade (2102-2105)');
  assert.deepEqual(at(p), [3210, 3476, 0]);
  h.tick(1);
  assert.equal(h.quest.getStage(p), 30);
  assert.deepEqual(at(p), [3203, 3495, 2], 'the fade puts the player upstairs');
  assert.equal(p.varbits.get(DOV_VIS), 4);
  say(h, p, N.ELIAS_WHITE, 'Not quite. There are still a few out there, including one in Camdozaal. Ramarno is his name.');
  assert.equal(h.quest.getStage(p), 32);
  p.manager.reset();
  const ramarno = h.npcActions.get('Ramarno')['Talk-to'];
  assert.equal(ramarno({ player: p, npcId: N.RAMARNO_2 }), true);
  p.manager.reset();
  assert.equal(h.quest.getStage(p), 32, 'Ramarno must explain the barronite first');
  say(h, p, N.RAMARNO_2, 'Head to the mines and mine yourself a barronite deposit. Once you have that, imbue it using the core of a chaos golem.');
  assert.equal(h.quest.getStage(p), 34);
  p.items.set(I.BARRONITE_DEPOSIT, 1);
  p.items.set(I.CHAOS_CORE, 1);
  hookNamed(h.hooks.onItemOnItem, 'handleItemOnItem')({ player: p, usedItemId: I.CHAOS_CORE, usedWithItemId: I.BARRONITE_DEPOSIT });
  assert.equal(p.items.get(I.IMBUED_BARRONITE), 1);
  p.manager.reset();
  h.tick(6);

  // The Dream Theatre (3059-3140): its own copy, the walk up to Arrav under the blue tint, Zemouregal in his place.
  p.moveTo(new core.Location(2957, 5809, 0));
  useOnForge(h, p);
  assert.equal(p.items.get(I.IMBUED_BARRONITE), 1, 'the barronite is spent when the dream ends, not as it starts');
  assertHeld(h, p, 'from the forge');
  assert.deepEqual(fades(p).at(-1), [0, 255, 0, 0, 50]);
  assert.equal(p.getArea(), null, 'the copy opens behind the fade');
  useOnForge(h, p);
  h.tick(2);
  const area = dreamArea(p);
  assert.ok(area instanceof core.TemplatedInstanceArea, 'the theatre is a private copy');
  assert.equal(area.widthChunks, 8); assert.equal(area.heightChunks, 8);
  assert.deepEqual(area.getChunk(1, 0, 0), { sourceChunkX: 256, sourceChunkY: 664, sourcePlane: 1, rotation: 0 });
  assert.equal(area.getMusicTrack(p), D.music);
  assert.equal(area.canTeleport(), false, 'no teleport out of a dream');
  assert.deepEqual(src(p), D.stand, 'the Dream Theatre, on plane 1');
  assert.deepEqual(p.attrs.get(DOV_EXIT), D.exit);
  assert.equal(p.varbits.get(DOV_CUTSCENE_STATUS), 1);
  const arrav = castNpc(h, p, D.arrav.id);
  assert.equal(arrav.length, 1, 'one dream, one Arrav (a second use of the forge started nothing)');
  assert.deepEqual(src(p, arrav[0].getLocation()), D.arrav.at);
  h.tick(2);
  assert.deepEqual(camera(p, 'sendCameraMoveTo'), D.camera.move, 'forge dream camera');
  assert.deepEqual(camera(p, 'sendCameraLookAt'), D.camera.look);
  assert.deepEqual(p.walks.map(to => src(p, to)), [D.walk], 'the player walks up to Arrav (3063-3070)');
  assert.equal(p.walkOnly, true);
  assert.equal(p.blocked, false, 'the walk is the scene\'s own');
  assert.equal(inScene(h, p), true, 'and clicks are refused all the while');
  h.tick(1);
  assert.deepEqual(tints(p).at(-1), D.tint.in, 'the blue tint (script 948 0,0,5461,180,110)');
  h.tick(6);
  assert.equal(p.manager.getCurrent(), undefined, 'no line before the walk is over');
  h.tick(1);
  assert.equal(p.walkOnly, false);
  assert.equal(p.blocked, true);
  for (let i = 0; i < 10; i++) assert.ok(cont(p), `line ${i + 1}`);
  assert.equal(castNpc(h, p, Z.id).length, 0);
  assert.ok(cont(p), 'Arrav\'s last line');
  // 3116-3118: Arrav fades and Zemouregal stands in his place two ticks before he speaks.
  const zemouregal = castNpc(h, p, Z.id);
  assert.equal(zemouregal.length, 1);
  assert.deepEqual(src(p, zemouregal[0].getLocation()), Z.at);
  assert.deepEqual(zemouregal[0].graphics, [Z.spotanim]);
  assert.deepEqual(zemouregal[0].animations, [Z.appear]);
  assert.deepEqual(arrav[0].animations, [D.arrav.vanish]);
  assert.ok(p.log.some(row => row[0] === 'sendJingle' && row[1] === D.jingle), 'dream jingle 304');
  assert.equal(area.getMusicTrack(p), D.zemouregalMusic, 'his song follows the jingle (rsprox 226/1636 t3492)');
  assert.ok(soundIds(p).includes(Z.appearSound));
  assert.equal(p.manager.getCurrent(), undefined);
  h.tick(2);
  assert.equal(arrav[0].removed, true);
  assert.equal(zemouregal[0].transformed, Z.active);
  assert.ok(cont(p)); assert.ok(cont(p), 'Zemouregal\'s two lines');
  assert.deepEqual(zemouregal[0].animations, [Z.appear, Z.leave], 'he leaves the same way');
  assert.ok(soundIds(p).includes(Z.leaveSound));
  h.tick(2);
  assert.equal(zemouregal[0].removed, true);
  assert.equal(h.quest.getStage(p), 34);
  assert.equal(p.items.get(I.IMBUED_BARRONITE), 1);
  h.tick(1);
  assert.equal(h.quest.getStage(p), 36, 'the dream\'s end is 36');
  assert.equal(p.items.get(I.IMBUED_BARRONITE), 0, 'and spends the barronite');
  assert.deepEqual(tints(p).at(-1), D.tint.out);
  assertHeld(h, p, 'until the theatre is left');
  h.tick(2);
  assert.deepEqual(at(p), [2958, 5809, 0], 'back in Camdozaal');
  assert.equal(p.getArea(), null);
  assert.equal(area.isDestroyed(), true);
  assert.equal(p.attrs.get(DOV_EXIT), null);
  assertReleased(h, p, 'out of the dream');
  assert.equal(sceneNpcs(h, p).length, 0);
  assert.equal(p.manager.getCurrent(), undefined, 'Ramarno waits for the fade');
  h.tick(4);
  assert.ok(p.manager.getCurrent(), 'Ramarno\'s question follows once the fade has cleared');
  // The forge does nothing more.
  p.manager.reset();
  p.items.set(I.IMBUED_BARRONITE, 1);
  useOnForge(h, p);
  assert.equal(inScene(h, p), false);
  h.tick(3);
  assert.equal(p.getArea(), null);

  // Walking north into the palace grounds moves the player into the invaded copy.
  p.moveTo(new core.Location(3213, 3442, 0));
  hookNamed(h.hooks.onZoneEnter, 'enterRealZone')({ player: p });
  h.tick(3);
  assert.deepEqual(at(p), [3917, 4914, 0], 'the same tile plus (704, 1472)');
  assert.equal(h.quest.getStage(p), 38);
  assert.ok(p.text.includes('Oh this is not good'), 'the arrival line');
  p.manager.reset();
  const rovin = h.npcActions.get('Captain Rovin')['Talk-to'];
  assert.equal(rovin({ player: p, npcId: DOV_ROVIN }), true);
  p.manager.reset();
  h.action(p, N.CAPTAIN_ROVIN, 'dC8HMf');
  assert.equal(h.quest.getStage(p), 40);
  assert.equal(p.items.get(I.SHIELD_OF_ARRAV), 1);
  p.moveTo(new core.Location(3918, 4906, 0));
  hookNamed(h.hooks.onZoneExit, 'leaveCopy')({ player: p });
  h.tick(3);
  assert.deepEqual(at(p), [3214, 3434, 0], 'walking south leaves the invasion');
});

test('Defender of Varrock "You head upstairs with Elias." and "Elias departs." are statement boxes held while the screen fades', (t) => {
  const h = dov(t);
  // Recording ticks 2102-2106: the box without its continue, the fade out, the move three ticks on, the fade in a tick later.
  const up = h.player();
  h.quest.setStage(up, 28);
  up.moveTo(new core.Location(3210, 3476, 0));
  const upstairs = h.action(up, N.ELIAS_WHITE, 'BebI-p');
  assert.deepEqual(upstairs.box, { statement: true, holdTicks: 4 }, 'a statement box that cannot be continued for four ticks');
  assert.deepEqual(fades(up), [[0, 255, 0, 0, 50]], 'the screen fades out with the box');
  h.tick(2);
  assert.equal(h.quest.getStage(up), 28);
  h.tick(1);
  assert.equal(h.quest.getStage(up), 30);
  assert.deepEqual(at(up), [3203, 3495, 2]);
  assert.equal(fades(up).length, 1, 'still dark as the player is moved');
  h.tick(1);
  assert.deepEqual(fades(up), [[0, 255, 0, 0, 50], [0, 0, 0, 255, 50]], 'the fade in comes with the continue, four ticks on');
  // The hand-out boxes do not replace it.
  const typed = { player: up, npcId: N.ELIAS_WHITE, stepId: 'BebI-p', kind: 'message', text: 'You head upstairs with Elias.' };
  h.emit('npc-dialogue:action', typed);
  assert.deepEqual(typed.box, { statement: true, holdTicks: 4 });

  // Recording ticks 4297-4301: "Elias departs." the same way, and 54 behind the fade.
  const departs = h.player();
  h.quest.setStage(departs, 52);
  const gone = h.action(departs, N.CAPTAIN_ROVIN, 'QJMciX');
  assert.deepEqual(gone.box, { statement: true, holdTicks: 4 });
  assert.deepEqual(fades(departs), [[0, 255, 0, 0, 50]]);
  assert.equal(h.quest.getStage(departs), 52);
  assert.equal(departs.varbits.get(DOV_VIS), 4, 'Elias is still there as the screen goes dark');
  h.tick(3);
  assert.equal(h.quest.getStage(departs), 54);
  assert.equal(departs.varbits.get(DOV_VIS), 5, 'and gone behind it');
  h.tick(1);
  assert.equal(fades(departs).length, 2);

  // Played through the runtime: the line after the box cannot be reached while the screen is dark (issue 7614 point 10).
  const p = h.player();
  h.quest.setStage(p, 52);
  p.moveTo(new core.Location(3203, 3495, 2));
  assert.equal(h.npcActions.get('Captain Rovin')['Talk-to']({ player: p, npcId: N.CAPTAIN_ROVIN }), true);
  for (let i = 0; i < 60 && h.quest.getStage(p) === 52 && fades(p).length === 0; i++) cont(p);
  assert.equal(fades(p).length, 1, 'the conversation reaches "Elias departs."');
  assert.ok(p.text.includes('Elias departs.'), p.text);
  const shown = p.text;
  for (let i = 0; i < 5; i++) cont(p);
  assert.equal(p.text, shown, 'the box holds its continue while the screen is dark');
  assert.equal(h.quest.isComplete(p), false);
  h.tick(4);
  assert.equal(h.quest.getStage(p), 54);
  for (let i = 0; i < 60 && !h.quest.isComplete(p); i++) { if (!cont(p)) h.tick(1); }
  assert.equal(h.quest.isComplete(p), true, 'and the quest completes after it');
});

test('Defender of Varrock migrates old stage values once and never repeats rewards', (t) => {
  const h = dov(t);
  for (const [schema, from, to, bits = 0] of [[0, 42, 44], [0, 34, 36], [3, 16, 18], [3, 30, 32], [3, 32, 34], [3, 34, 36], [3, 42, 42],
    [3, 26, 28, 1 << 4], [3, 26, 26], [4, 16, 16], [4, 30, 30], [4, 42, 42]]) {
    const p = h.player();
    h.quest.setStage(p, from);
    if (bits) p.attrs.set(DOV_BITS, bits);
    p.attrs.set(DOV_SCHEMA, schema);
    login(h, p);
    assert.equal(h.quest.getStage(p), to, `schema ${schema} stage ${from} -> ${to}`);
    assert.equal(Number(p.attrs.get(DOV_SCHEMA)), 4);
    login(h, p);
    assert.equal(h.quest.getStage(p), to, 'a migrated save is not moved again');
  }
  // 44 was "the list is in hand" and is now "the list is read": a migrated 0/42 save that never held the list is not
  // stuck. The census takes it on, and the scrolls still hand out the list it lacks.
  const listless = h.player();
  h.quest.setStage(listless, 42);
  listless.attrs.set(DOV_SCHEMA, 0);
  login(h, listless);
  assert.equal(h.quest.getStage(listless), 44);
  assert.equal(listless.items.get(I.LIST_OF_ELDERS), undefined);
  h.object(listless, O.SCROLLS_5, 'Search');
  h.continueUntil(listless, () => Boolean(listless.items.get(I.LIST_OF_ELDERS)));
  assert.equal(listless.items.get(I.LIST_OF_ELDERS), 1, 'the scrolls still give the list at 44');
  assert.equal(h.quest.getStage(listless), 44);
  listless.manager.reset();
  listless.items.delete(I.LIST_OF_ELDERS);
  h.object(listless, O.VARROCK_CENSUS, 'Read');
  assert.equal(h.quest.getStage(listless), 46, 'and the census moves a 44 on without the item');

  const finished = h.player();
  h.quest.setStage(finished, 56);
  finished.attrs.set(DOV_SCHEMA, 0);
  login(h, finished);
  assert.equal(h.quest.getStage(finished), 56);
  assert.equal(finished.xp.length, 0, 'a completed relog cannot grant the reward again');
  // A save from the early stage-12 gate keeps moving: its trail is completed, never rewound.
  const early = h.player();
  h.quest.setStage(early, 12);
  early.attrs.set(DOV_SCHEMA, 0);
  login(h, early);
  assert.equal(h.quest.getStage(early), 12);
  for (const bit of DOV_TRAIL) assert.equal(early.varbits.get(bit), 1);
});

test('Defender of Varrock relog: a save on the real map\'s base gets its copy, a server stop inside a copy comes back at its exit', (t) => {
  const h = dov(t);
  // A save from before the base was a copy, logged out on the real map's base (stage 14-27): its copy, on the same tile.
  const old = h.player();
  h.quest.setStage(old, 20);
  old.attrs.set(DOV_BITS, DOV_BIT.ENTERED | DOV_BIT.UNLOCKED | DOV_BIT.BALCONY_1 | DOV_BIT.GATE_1);
  old.moveTo(new core.Location(3540, 4580, 0));
  login(h, old);
  assert.ok(baseArea(old), 'the base is the player\'s own copy from login');
  assert.deepEqual(src(old), [3540, 4580, 0], 'on the tile they logged out on');
  assert.equal(sceneNpcs(h, old).length, 36);
  assert.deepEqual(old.attrs.get(DOV_EXIT), [3342, 3515, 0]);
  login(h, old);
  assert.equal(h.npcs.filter(npc => !npc.removed && npc.owner === old).length, 36, 'a second login pass does not double the copy\'s people');
  // An old-schema save there is migrated first (16 was the first balcony's end), then gets its copy.
  const schema3 = h.player();
  h.quest.setStage(schema3, 16);
  schema3.attrs.set(DOV_SCHEMA, 3);
  schema3.attrs.set(DOV_FOLLOWING, 1);
  schema3.attrs.set(DOV_BITS, DOV_BIT.ENTERED | DOV_BIT.UNLOCKED | DOV_BIT.BALCONY_1);
  schema3.moveTo(new core.Location(3563, 4570, 0));
  login(h, schema3);
  assert.equal(h.quest.getStage(schema3), 18);
  assert.ok(baseArea(schema3));
  assert.equal(Number(schema3.attrs.get(DOV_FOLLOWING)), 0, 'Elias follows in the base only inside its copy');
  assert.equal(follower(h, schema3), null);
  assert.equal(castNpc(h, schema3, 12617).length, 0, 'cast for the stage the save now has');
  // From 28, before the quest and after it the base is the real map's.
  for (const stage of [0, 28, 44, 56]) {
    const real = h.player();
    h.quest.setStage(real, stage);
    real.attrs.set(DOV_BITS, DOV_BIT.ENTERED | DOV_BIT.UNLOCKED);
    real.moveTo(new core.Location(3540, 4580, 0));
    login(h, real);
    assert.equal(real.getArea(), null, `stage ${stage}`);
    assert.deepEqual(at(real), [3540, 4580, 0]);
  }

  // A server stop mid-copy: the save holds a copy's tile and the exit; login puts the player on the real map.
  for (const [stage, exit] of [[20, [3342, 3515, 0]], [34, [2958, 5809, 0]], [50, [3203, 3495, 2]]]) {
    const stopped = h.player();
    h.quest.setStage(stopped, stage);
    stopped.attrs.set(DOV_BITS, DOV_BIT.ENTERED | DOV_BIT.UNLOCKED);
    stopped.attrs.set(DOV_EXIT, exit);
    stopped.attrs.set(DOV_FOLLOWING, 1);
    stopped.moveTo(new core.Location(8232, 1608, exit[2] === 2 ? 0 : exit[2]));
    login(h, stopped);
    assert.deepEqual(at(stopped), exit, `stage ${stage}: back at the scene's exit`);
    assert.equal(stopped.attrs.get(DOV_EXIT), null);
    assert.equal(stopped.getArea(), null, 'no copy is opened for a player on the surface');
    assert.equal(h.quest.getStage(stopped), stage);
    assert.equal(sceneNpcs(h, stopped).length, 0);
  }
  // The login hooks: QuestScenes' recover is registered before the quest's own, so the exit is restored first.
  assert.deepEqual(h.hooks.onPlayerLogin.map(fn => fn.name).filter(name => name === 'recover' || name === 'handleLogin'), ['recover', 'handleLogin']);
});

test('Defender of Varrock library list, census, descendant, finale and single completion', (t) => {
  const h = dov(t), p = h.player();
  const D = DOV_SCENES.finale;
  h.quest.setStage(p, 40);
  p.moveTo(new core.Location(3914, 4968, 0));
  const reldo = h.npcActions.get('Reldo')['Talk-to'];
  assert.equal(reldo({ player: p, npcId: DOV_RELDO }), true);
  finishDialogue(h, p);
  assert.equal(h.quest.getStage(p), 42, 'Reldo points at the scrolls but does not hand over the list');
  p.full = true;
  h.object(p, O.SCROLLS_5, 'Search');
  assert.equal(p.items.get(I.LIST_OF_ELDERS), undefined);
  assert.equal(h.quest.getStage(p), 42, 'a full inventory leaves the scrolls retryable');
  p.full = false;
  p.manager.reset();
  h.object(p, O.SCROLLS_5, 'Search');
  h.continueUntil(p, () => Boolean(p.items.get(I.LIST_OF_ELDERS)));
  assert.equal(h.quest.getStage(p), 42, 'recording ticks 3746-3751: the quest moves on when the list is read, not when it is found');
  p.manager.reset();
  h.object(p, O.VARROCK_CENSUS, 'Read');
  assert.equal(h.quest.getStage(p), 42, 'the census does not move an unread list on');
  assert.equal(h.itemActions.get('List of elders').Read({ player: p, itemId: I.LIST_OF_ELDERS }), true);
  assert.equal(h.quest.getStage(p), 44);
  h.object(p, O.VARROCK_CENSUS, 'Read');
  assert.equal(h.quest.getStage(p), 46);
  p.attrs.set('quest.defender_of_varrock.descendant', 'horvik');
  const conditionStep = { prysin: 'DZqAWt', aeonisig: 'eyo5lV', horvik: '1UENq_', romeo: 'PKPnSn', haig: 'vGNLNb' };
  for (const key of Object.keys(conditionStep)) {
    assert.equal(hookNamed(h.hooks.onNpcDialogueCondition, 'answerCondition')({ player: p, stepId: conditionStep[key] }), key === 'horvik');
  }
  // A wrong candidate is struck off the journal's list on their last line; the stage stays.
  const romeo = h.npcActions.get('Romeo')['Talk-to'];
  assert.equal(romeo({ player: p, npcId: N.ROMEO }), true);
  h.continueUntil(p, () => p.text.includes('nothing happens'));
  assert.equal(p.varbits.get(9673), undefined, 'not on the shield box (recording tick 4021 is the last line)');
  finishDialogue(h, p);
  assert.equal(h.quest.getStage(p), 46);
  assert.equal(p.varbits.get(9673), 1);
  p.manager.reset();
  assert.equal(romeo({ player: p, npcId: N.ROMEO }), false, 'asked again, Romeo has his ordinary talk');
  const page = h.quest.buildJournal ? h.quest.buildJournal(p, h.quest) : null;
  if (page) assert.ok(page.includes('<str>Romeo</str>') && page.includes('<col=800000>Horvik</col>'), 'the checklist strikes Romeo only');
  assert.equal(h.npcActions.get('Horvik')['Talk-to']({ player: p, npcId: N.HORVIK }), true);
  h.continueUntil(p, () => Boolean(p.prompt));
  h.choose(p, 'I need your help with a shield.');
  h.continueUntil(p, () => p.text.includes('Fitzharmon'));
  assert.equal(h.quest.getStage(p), 46, 'the Fitzharmon line moves the stage once continued');
  finishDialogue(h, p);
  assert.equal(h.quest.getStage(p), 48);

  // Recording tick 4208: the shield passed to Dimintheis answers with spotanim 2656 on him and sound 6847.
  p.items.set(I.SHIELD_OF_ARRAV, 1);
  p.moveTo(new core.Location(3280, 3402, 0));
  // Through Talk-to, so the NPC talked to has to reach the dialogue's action for the spotanim.
  const dimintheisNpc = { graphics: [], performGraphic(graphic) { this.graphics.push(graphic.id); } };
  p.manager.reset();
  assert.equal(h.npcActions.get('Dimintheis')['Talk-to']({ player: p, npcId: N.DIMINTHEIS, npc: dimintheisNpc }), true);
  for (let menus = 0; menus < 4 && h.quest.getStage(p) < 50; menus++) {
    h.continueUntil(p, () => Boolean(p.prompt) || h.quest.getStage(p) >= 50);
    if (!p.prompt) break;
    h.choose(p, p.prompt.options.find(label => label.includes('zombie invasion')) ?? 'Other');
  }
  h.continueUntil(p, () => h.quest.getStage(p) >= 50);
  assert.equal(p.items.get(I.SHIELD_OF_ARRAV), 0, 'the shield is passed to Dimintheis');
  assert.equal(h.quest.getStage(p), 50);
  assert.deepEqual(dimintheisNpc.graphics, [2656], 'dov_dimintheis_receive_shield_spotanim on Dimintheis');
  assert.deepEqual(soundIds(p).filter(id => id === 6847), [6847]);
  h.action(p, N.DIMINTHEIS, 'eRxQvK');
  assert.equal(h.quest.getStage(p), 50, 'the step without its NPC (a replayed line) still stands');
  p.manager.reset();

  // The army's end (4216-4284): a copy of the invaded palace, three cuts of lightning, six lines at the broken wall.
  startFinale(h, p);
  assertHeld(h, p, 'from Dimintheis');
  assert.deepEqual(at(p), [3280, 3402, 0], 'the copy opens behind the fade');
  h.tick(2);
  const area = finaleArea(p);
  assert.ok(area instanceof core.TemplatedInstanceArea, 'the finale is a private copy');
  assert.equal(area.widthChunks, 13); assert.equal(area.heightChunks, 13);
  assert.deepEqual(area.getChunk(0, 0, 0), { sourceChunkX: 484, sourceChunkY: 612, sourcePlane: 0, rotation: 0 });
  assert.equal(area.getMusicTrack(p), D.music);
  assert.deepEqual(src(p), D.stand, 'the finale stands the player in the invaded grounds');
  assert.deepEqual(p.attrs.get(DOV_EXIT), D.earlyExit, 'a finale cut short comes back at Dimintheis');
  assert.equal(p.varbits.get(DOV_CUTSCENE_STATUS), 1);
  const dimintheis = castNpc(h, p, D.dimintheis.id)[0];
  assert.ok(dimintheis, 'Dimintheis is the scene actor');
  assert.deepEqual(src(p, dimintheis.getLocation()), D.dimintheis.at);
  const cameraFrom = p.log.length;
  const seen = new Set(), zombieIds = new Set(D.cuts.flatMap(cut => cut.zombies.map(([id]) => id)));
  const lines = playScene(h, p, () => {
    for (const npc of sceneNpcs(h, p)) seen.add(npc);
    return !inScene(h, p);
  });
  assert.equal(lines, 6, 'only Zemouregal and Sharathteerk\'s six lines are click-to-continue; the three shouts are held');
  const tileOf = row => { const tile = area.toSource(new core.Location(row[1], row[2], 0)); return [tile.getX(), tile.getY(), row[3]]; };
  const rows = kind => p.log.slice(cameraFrom).filter(row => row[0] === kind).map(tileOf);
  assert.deepEqual(rows('sendCameraMoveTo'), [...D.cuts.map(cut => cut.camera.move), D.wallCamera.move], 'the three captured cuts and the wall');
  assert.deepEqual(rows('sendCameraLookAt'), [...D.cuts.map(cut => cut.camera.look), D.wallCamera.look]);
  assert.deepEqual(rows('sendCameraMoveTo').map(row => row.slice(0, 2)), [[3925, 4938], [3924, 4946], [3937, 4953], [3915, 4996]]);
  const transcript = require('../data/definitions/npc-dialogues.json')['Defender of Varrock'].variants['the-true-descendant-defeating-the-zombie-army']
    .filter(step => step.type === 'line').map(step => step.text);
  const actor = id => [...seen].filter(npc => npc.id === id);
  assert.deepEqual(dimintheis.said, [transcript[0], transcript[0]], 'Dimintheis shouts his line as the shield is raised');
  assert.deepEqual(dimintheis.animations, [D.dimintheis.anim]);
  assert.deepEqual(actor(D.monk.id)[0].said, [transcript[1], transcript[1], transcript[2], transcript[2]], 'the freed monk');
  assert.deepEqual(actor(D.ellamaria.id)[0].said, [transcript[3], transcript[3]], 'the queen');
  assert.equal(actor(D.zemouregal.id).length, 1); assert.equal(actor(D.sharathteerk.id).length, 1);
  const zombies = [...seen].filter(npc => zombieIds.has(npc.id));
  assert.deepEqual(zombies.map(npc => [npc.id, ...srcOf(area, npc.getLocation())]).sort(), D.cuts.flatMap(cut => cut.zombies.map(([id, x, y]) => [id, x, y])).sort(),
    'the ten zombies the lightning takes, on their recorded tiles');
  const lightning = h.objects.filter(object => object.getPrivateArea() === area && object.getId() >= 50108 && object.getId() <= 50111);
  assert.equal(lightning.length, D.cuts.reduce((sum, cut) => sum + cut.lightning.length, 0), 'chain lightning (locs 50108-50111)');
  assert.equal(soundIds(p).filter(id => id === D.lightningSound).length, 3, 'one strike a cut');
  assert.deepEqual(tints(p).slice(0, 2), [D.tint.in, D.tint.out], 'the red tint, in and out');
  assert.ok([...seen].every(npc => npc.removed), 'nobody of the scene is left');
  assert.equal(h.quest.getStage(p), 52);
  assert.deepEqual(at(p), [3203, 3495, 2], 'the army gone, the player is upstairs in the palace');
  assert.equal(p.getArea(), null);
  assert.equal(area.isDestroyed(), true);
  assert.equal(p.attrs.get(DOV_EXIT), null);
  assertReleased(h, p, 'after the finale');
  assert.equal(p.manager.getCurrent(), undefined, 'Rovin waits for the fade');
  h.tick(5);
  assert.ok(p.text.includes('shield worked better'), 'Rovin speaks without a click');
  // "Elias departs." holds its continue behind the fade; then the quest completes, once.
  for (let i = 0; i < 80 && !h.quest.isComplete(p); i++) { if (!cont(p)) h.tick(1); }
  assert.equal(h.quest.isComplete(p), true);
  assert.equal(h.quest.getStage(p), 56);
  assert.equal(p.varbits.get(DOV_VIS), 5);
  assert.deepEqual(p.xp.map(([id]) => id).sort(), [core.Skill.HUNTER.getIndex(), core.Skill.SMITHING.getIndex()].sort());
  h.action(p, N.CAPTAIN_ROVIN, '_NZz-1');
  assert.equal(p.xp.length, 2, 'completion reward must not repeat');
  // Nothing starts the finale again.
  startFinale(h, p);
  h.tick(4);
  assert.equal(inScene(h, p), false);
  assert.equal(p.getArea(), null);
});

test('Defender of Varrock shows hand-outs as item boxes and candidates stay open at 48', (t) => {
  const h = dov(t), p = h.player();
  h.quest.setStage(p, 46);
  const box = (text) => { const event = { player: p, npcId: 0, kind: 'message', text }; h.emit('npc-dialogue:action', event); return event.box; };
  // Capture 1636: interface 193 with the item (ticks 322, 402, 3607, 3746, 3863-4208).
  assert.deepEqual(box('While inspecting the plant, you find a key.'), { items: [I.GRUBBY_KEY_4] });
  assert.deepEqual(box('You unlock the trapdoor using the key you found.'), { items: [I.GRUBBY_KEY_4] });
  assert.deepEqual(box('Captain Rovin gives you the Shield of Arrav.'), { items: [I.SHIELD_OF_ARRAV] });
  assert.deepEqual(box('You find a fragment of a document that might be of use.'), { items: [I.LIST_OF_ELDERS] });
  assert.deepEqual(box('You pass the shield to Horvik, but nothing happens.'), { items: [I.SHIELD_OF_ARRAV] });
  assert.equal(box('The bush has been disturbed recently. Something came this way.'), undefined, 'trail lines stay chat messages');
  // Prysin's Fitzharmon line sets 48 (tick 3918); Horvik and Haig still take the shield (4097, 4136).
  h.quest.setStage(p, 48);
  assert.equal(h.npcActions.get('Horvik')['Talk-to']({ player: p, npcId: 2882 }), true);
  h.quest.setStage(p, 50);
  assert.equal(h.npcActions.get('Horvik')['Talk-to']({ player: p, npcId: 2882 }), false);
});

test('Defender of Varrock first balcony left by a logout: the player is by the trapdoor and the scene plays again', (t) => {
  const h = dov(t), p = h.player();
  p.attrs.set(DOV_FOLLOWING, 1);
  for (const bit of DOV_TRAIL) p.attrs.set(`quest.defender_of_varrock.trail.${bit}`, 1);
  const first = intoBase(h, p, 16);
  p.manager.reset();
  p.moveTo(first.sourceTile(3564, 4569, 0));
  h.object(p, DOV_BALCONY_1, 'Look-over');
  untilLine(h, p);
  for (let i = 0; i < 4; i++) cont(p);
  assertHeld(h, p, 'mid-scene');
  const cast = sceneNpcs(h, p);
  logout(h, p);
  assert.equal(first.isDestroyed(), true);
  assert.deepEqual(at(p), [3342, 3515, 0], 'saved by the trapdoor');
  assert.equal(p.attrs.get(DOV_EXIT), null);
  assert.ok(cast.every(npc => npc.removed), 'the cast and the base\'s people are gone');
  assert.equal(h.quest.getStage(p), 16, 'the stage waits for the scene\'s last line');
  assert.equal(p.attrs.get(DOV_BITS) & DOV_BIT.BALCONY_1, 0);
  assert.equal(p.blocked, false, 'the controls are released for the save');
  assert.equal(p.untargetable, false);
  // Nothing of the scene keeps running for the offline player.
  const spawned = h.npcs.length, said = p.log.length;
  h.tick(40);
  assert.equal(h.npcs.length, spawned);
  assert.equal(p.manager.getCurrent(), undefined);
  assert.equal(p.log.slice(said).filter(row => row[0] === 'sendCameraMoveTo').length, 0);

  login(h, p);
  assert.equal(inScene(h, p), false);
  assert.equal(h.quest.getStage(p), 16);
  assert.equal(p.varbits.get(DOV_VIS), 2, 'Elias is back at his spot by the ladder');
  for (const bit of DOV_TRAIL) assert.equal(p.varbits.get(bit), 1, 'the trail is still shown');
  const second = intoBase(h, p, 16);
  p.manager.reset();
  assert.equal(castNpc(h, p, 12617).length, 1, 'Sharathteerk is below the balcony again');
  p.moveTo(second.sourceTile(3564, 4569, 0));
  h.object(p, DOV_BALCONY_1, 'Look-over');
  assertHeld(h, p, 'the first balcony plays again');
  assert.equal(playScene(h, p), 14);
  assert.equal(h.quest.getStage(p), 18);
  assertReleased(h, p, 'at its end');
});

test('Defender of Varrock cutscene refuses to have its chat closed and plays on to its end', (t) => {
  const h = dov(t), p = h.player();
  const area = intoBase(h, p, 16);
  p.manager.reset();
  p.moveTo(area.sourceTile(3564, 4569, 0));
  h.object(p, DOV_BALCONY_1, 'Look-over');
  untilLine(h, p);
  const close = { player: p, handled: false };
  h.emit('interface:close', close);
  assert.equal(close.handled, true, 'Escape and the close button are claimed while a scene plays');
  h.tick(20);
  assertHeld(h, p, 'the scene kept its line');
  playScene(h, p);
  assert.equal(h.quest.getStage(p), 18, 'and it still ends');
  // Outside a scene the close is nobody's.
  const free = { player: p, handled: false };
  h.emit('interface:close', free);
  assert.equal(free.handled, false);
});

test('Defender of Varrock gates open without mist once the quest is complete, and stay shut for a player without it', (t) => {
  const h = dov(t), done = h.player(), never = h.player();
  h.quest.setStage(done, 56);
  assert.equal(h.quest.isComplete(done), true);
  for (const gate of [DOV_GATE_1, DOV_GATE_2]) {
    assert.equal(toggleGate(h, done, gate).handled, false, 'left to Doors (Wiki: no more mist after the quest)');
    assert.equal(toggleGate(h, never, gate).handled, true, 'not started: refused');
  }
  assert.equal(done.manager.getCurrent(), undefined, 'and nothing is said');
});

test('Defender of Varrock Arrav scene cut short plays again from the first gate', (t) => {
  const h = dov(t), p = h.player();
  const first = intoBase(h, p, 18, DOV_BIT.BALCONY_1);
  p.manager.reset();
  p.items.set(I.BOTTLE_OF_MIST, 3);
  p.moveTo(first.sourceTile(3537, 4571, 0));
  assert.equal(toggleGate(h, p, DOV_GATE_1).handled, false);
  assert.equal(h.quest.getStage(p), 20, 'the gate absorbing the mist is 20 (recording tick 1612)');
  h.tick(4);
  assert.equal(h.quest.getStage(p), 22);
  assert.equal(castNpc(h, p, N.ARRAV).length, 1);
  untilLine(h, p);
  cont(p);
  logout(h, p); // the scene is cut short
  assert.deepEqual(at(p), [3342, 3515, 0]);
  assert.equal(sceneNpcs(h, p).length, 0);
  assert.equal(h.quest.getStage(p), 22);
  h.tick(20);
  login(h, p);
  assert.equal(inScene(h, p), false);
  const second = intoBase(h, p, 22);
  p.manager.reset();
  assert.equal(castNpc(h, p, 12614).length, 0, 'nobody below the second balcony before Arrav\'s scene has ended');
  p.moveTo(second.sourceTile(3537, 4571, 0));
  const again = toggleGate(h, p, DOV_GATE_1);
  assert.equal(again.handled, false, 'the gate opens for nothing the second time');
  assert.equal(p.items.get(I.BOTTLE), 3, 'the empties were returned once');
  assert.equal(p.items.get(I.BOTTLE_OF_MIST), 0);
  h.tick(4);
  assert.equal(castNpc(h, p, N.ARRAV).length, 1, 'the gate plays Arrav again');
  assert.equal(playScene(h, p), DOV_SCENES.arrav.lines.length);
  assert.equal(h.quest.getStage(p), 24);
  assertReleased(h, p, 'after the replay');
  p.items.set(I.BOTTLE_OF_MIST, 3);
  p.moveTo(second.sourceTile(3539, 4597, 0));
  assert.equal(toggleGate(h, p, DOV_GATE_2).handled, false);
  assert.equal(h.quest.getStage(p), 26, 'gate 2 moves the stage as it takes the mist too');

  // Cut short between the gate and the scene's start (stage 20): the gate starts it as well.
  const early = h.player();
  const copy = intoBase(h, early, 18, DOV_BIT.BALCONY_1);
  early.manager.reset();
  early.items.set(I.BOTTLE_OF_MIST, 3);
  toggleGate(h, early, DOV_GATE_1);
  h.tick(1);
  logout(h, early);
  assert.equal(copy.isDestroyed(), true);
  h.tick(10);
  assert.equal(h.quest.getStage(early), 20);
  assert.equal(inScene(h, early), false, 'no scene starts for a player who has gone');
  login(h, early);
  intoBase(h, early, 20);
  early.manager.reset();
  assert.equal(toggleGate(h, early, DOV_GATE_1).handled, false);
  h.tick(2);
  assert.equal(playScene(h, early), DOV_SCENES.arrav.lines.length);
  assert.equal(h.quest.getStage(early), 24);
});

test('Defender of Varrock briefing, dream and finale can each be left and played again', (t) => {
  const h = dov(t), p = h.player();
  // Rovin's briefing cut short at 30 plays again from his first line.
  h.quest.setStage(p, 30);
  p.moveTo(new core.Location(3203, 3495, 2));
  const rovin = h.npcActions.get('Captain Rovin')['Talk-to'];
  assert.equal(rovin({ player: p, npcId: N.CAPTAIN_ROVIN }), true);
  assert.ok(p.text.startsWith('About time, adventurer.'));
  h.continueUntil(p, () => p.text.startsWith('Not quite.'));
  finishDialogue(h, p);
  assert.equal(h.quest.getStage(p), 32, 'the replayed briefing reaches 32');
  p.manager.reset();
  h.tick(6);

  // The dream left by a logout returns the player to the forge with the barronite.
  h.quest.setStage(p, 34);
  p.items.set(I.IMBUED_BARRONITE, 1);
  p.moveTo(new core.Location(2957, 5809, 0));
  useOnForge(h, p);
  h.tick(2);
  const dream = dreamArea(p);
  assert.deepEqual(src(p), DOV_SCENES.dream.stand);
  untilLine(h, p);
  for (let i = 0; i < 5; i++) cont(p);
  logout(h, p);
  assert.equal(dream.isDestroyed(), true);
  assert.deepEqual(at(p), [2958, 5809, 0], 'saved at the forge');
  assert.equal(p.items.get(I.IMBUED_BARRONITE), 1, 'the barronite is kept');
  assert.equal(h.quest.getStage(p), 34);
  assert.equal(p.blocked, false);
  assert.equal(p.walkOnly, false);
  assert.equal(sceneNpcs(h, p).length, 0);
  h.tick(30);
  assert.equal(p.manager.getCurrent(), undefined, 'nothing of the dream plays on');
  login(h, p);
  assert.deepEqual(at(p), [2958, 5809, 0]);
  assert.equal(inScene(h, p), false);
  useOnForge(h, p);
  assertHeld(h, p, 'the forge starts the dream again');
  playScene(h, p);
  assert.equal(h.quest.getStage(p), 36);
  assert.equal(p.items.get(I.IMBUED_BARRONITE), 0);
  assert.deepEqual(at(p), [2958, 5809, 0]);
  assertReleased(h, p, 'after the replayed dream');
  h.tick(6);
  p.manager.reset();
  // ... a logout before the theatre has opened (the fade's two ticks) leaves nothing running.
  const early = h.player();
  h.quest.setStage(early, 34);
  early.items.set(I.IMBUED_BARRONITE, 1);
  early.moveTo(new core.Location(2957, 5809, 0));
  useOnForge(h, early);
  h.tick(1);
  logout(h, early);
  h.tick(10);
  assert.equal(early.getArea(), null, 'no theatre opens for a player who has gone');
  assert.equal(inScene(h, early), false);
  assert.deepEqual(at(early), [2957, 5809, 0]);
  // ... and a save from before the theatre was a copy, logged out in the real one, comes back at the forge.
  const old = h.player();
  h.quest.setStage(old, 34);
  old.moveTo(new core.Location(2081, 5344, 1));
  login(h, old);
  assert.deepEqual(at(old), [2958, 5809, 0]);

  // The finale left by a logout: the player is upstairs in the palace, and Dimintheis starts it again.
  h.quest.setStage(p, 50);
  p.moveTo(new core.Location(3280, 3402, 0));
  startFinale(h, p);
  h.tick(2);
  const finale = finaleArea(p);
  assert.deepEqual(src(p), DOV_SCENES.finale.stand);
  h.tick(20);
  logout(h, p);
  assert.equal(finale.isDestroyed(), true);
  assert.deepEqual(at(p), DOV_SCENES.finale.earlyExit, 'saved at Dimintheis, who starts it again');
  assert.equal(h.quest.getStage(p), 50);
  assert.equal(p.untargetable, false);
  assert.equal(sceneNpcs(h, p).length, 0);
  h.tick(60);
  assert.equal(h.quest.getStage(p), 50, 'the offline scene does not finish itself');
  login(h, p);
  assert.equal(inScene(h, p), false);
  p.moveTo(new core.Location(3280, 3402, 0));
  assert.equal(h.npcActions.get('Dimintheis')['Talk-to']({ player: p, npcId: N.DIMINTHEIS }), true, 'Dimintheis starts it again');
  // "(Cutscene begins.)" of his second conversation (step 8eNIJz).
  startFinale(h, p, '8eNIJz');
  assertHeld(h, p, 'the finale plays again');
  assert.equal(playScene(h, p), 6);
  assert.equal(h.quest.getStage(p), 52);
  assert.deepEqual(at(p), DOV_SCENES.finale.exit);
});

test('Defender of Varrock scenes refuse world clicks and run the gate once; a death in the base ends its copy', (t) => {
  const h = dov(t), p = h.player();
  const worldInput = type => {
    const event = { player: p, packet: { type }, handled: false };
    h.api.emitCustomEvent('player:world-input', event);
    return event.handled;
  };
  // A click on gate 1 during Arrav's scene is refused before it can close the chat.
  const area = intoBase(h, p, 18, DOV_BIT.BALCONY_1);
  p.manager.reset();
  p.items.set(I.BOTTLE_OF_MIST, 3);
  p.moveTo(area.sourceTile(3537, 4571, 0));
  assert.equal(worldInput('object_option'), false, 'no scene, the click goes through');
  toggleGate(h, p, DOV_GATE_1);
  // A second and a third toggle before the scene has started: the mist is taken once and the scene plays once.
  toggleGate(h, p, DOV_GATE_1);
  h.tick(1);
  toggleGate(h, p, DOV_GATE_1);
  assert.equal(p.items.get(I.BOTTLE), 3);
  h.tick(3);
  assert.equal(h.quest.getStage(p), 22);
  h.tick(4);
  assert.equal(castNpc(h, p, N.ARRAV).length, 1, 'one Arrav, one scene');
  assert.equal(worldInput('object_option'), true, 'an object click in the scene is refused');
  assert.equal(worldInput('npc_option'), true);
  assert.equal(worldInput('move'), true);
  // The gate itself stays shut for the scene's length, and the balconies start nothing.
  assert.equal(toggleGate(h, p, DOV_GATE_1).handled, true, 'no gate opens during a cutscene');
  assert.equal(h.object(p, DOV_BALCONY_2, 'Look-over').handled, true);
  assert.equal(castNpc(h, p, N.ARRAV).length, 1);
  // Another player's clicks are their own.
  const other = h.player();
  const theirs = { player: other, packet: { type: 'move' }, handled: false };
  h.api.emitCustomEvent('player:world-input', theirs);
  assert.equal(theirs.handled, false);
  playScene(h, p);
  assert.equal(h.quest.getStage(p), 24);
  assert.equal(worldInput('object_option'), false, 'the scene over, clicks go through again');

  // A death in the copy (the respawn moves the player out): the copy ends, the grave is by the trapdoor.
  const grave = { player: p, tile: null };
  hookNamed(h.events['gravestones:grave-location'], 'graveAtExit')(grave);
  assert.deepEqual(grave.tile, { x: 3342, y: 3515, z: 0 }, 'a grave is never left in a copy that is about to go');
  moveOut(p, 3222, 3218);
  assert.equal(area.isDestroyed(), true);
  assert.equal(p.getArea(), null);
  assert.deepEqual(at(p), [3222, 3218, 0], 'the player stays where they respawned');
  assert.equal(sceneNpcs(h, p).length, 0);
  assert.equal(p.attrs.get(DOV_EXIT), null);
  assert.equal(h.quest.getStage(p), 24);
  assertReleased(h, p, 'after the death');
  const none = { player: p, tile: null };
  hookNamed(h.events['gravestones:grave-location'], 'graveAtExit')(none);
  assert.equal(none.tile, null, 'outside a copy the grave is where the player died');

  // A death during a base cutscene (the first balcony): everything the scene took is given back at the respawn.
  const q = h.player();
  q.attrs.set(DOV_FOLLOWING, 1);
  const copy = intoBase(h, q, 16);
  q.manager.reset();
  q.moveTo(copy.sourceTile(3564, 4569, 0));
  h.object(q, DOV_BALCONY_1, 'Look-over');
  untilLine(h, q);
  cont(q);
  moveOut(q, 3222, 3218);
  assert.deepEqual(at(q), [3222, 3218, 0]);
  assertReleased(h, q, 'a death mid-scene');
  assert.equal(q.manager.getCurrent(), undefined, 'its line is closed');
  assert.equal(sceneNpcs(h, q).length, 0);
  assert.equal(follower(h, q), null);
  assert.equal(Number(q.attrs.get(DOV_FOLLOWING)), 0);
  assert.equal(q.varbits.get(DOV_VIS), 2, 'Elias is back by the ladder');
  assert.equal(h.quest.getStage(q), 16);
  h.tick(40);
  assert.deepEqual(at(q), [3222, 3218, 0], 'and nothing of the scene moves them later');
  assert.equal(q.manager.getCurrent(), undefined);
  // The scene is there again on the next visit.
  const next = intoBase(h, q, 16);
  q.manager.reset();
  q.moveTo(next.sourceTile(3564, 4569, 0));
  h.object(q, DOV_BALCONY_1, 'Look-over');
  assert.equal(playScene(h, q), 14);
  assert.equal(h.quest.getStage(q), 18);
});

test('Defender of Varrock death in the dream or the finale leaves the player where they respawned', (t) => {
  const h = dov(t), p = h.player();
  h.quest.setStage(p, 34);
  p.items.set(I.IMBUED_BARRONITE, 1);
  p.moveTo(new core.Location(2957, 5809, 0));
  useOnForge(h, p);
  h.tick(2);
  untilLine(h, p);
  moveOut(p, 3222, 3218); // respawned
  h.tick(6);
  assertReleased(h, p, 'after the death');
  assert.equal(p.items.get(I.IMBUED_BARRONITE), 1);
  assert.equal(h.quest.getStage(p), 34);
  assert.deepEqual(at(p), [3222, 3218, 0], 'not moved to the forge after the respawn');

  // ... and in the finale.
  h.quest.setStage(p, 50);
  p.moveTo(new core.Location(3280, 3402, 0));
  startFinale(h, p);
  h.tick(6);
  assert.ok(finaleArea(p));
  moveOut(p, 3222, 3218);
  h.tick(10);
  assert.equal(h.quest.getStage(p), 50);
  assert.deepEqual(at(p), [3222, 3218, 0], 'not moved to the palace after the respawn');
});

test('Defender of Varrock finds the key at the fourth clue, as both recordings do', (t) => {
  const h = dov(t), p = h.player();
  h.quest.setStage(p, 4);
  p.attrs.set(DOV_FOLLOWING, 1);
  const inspect = (clue) => { p.manager.reset(); inspectClue(h, p, clue); finishDialogue(h, p); };
  inspect(DOV_CLUES[0]);
  inspect(DOV_CLUES[1]);
  told(p);
  inspect(DOV_CLUES[2]);
  const third = told(p);
  assert.ok(third.includes('The plant has been disturbed recently.'), third);
  assert.ok(!third.includes('Footprints'), 'only the plant message (ticks 302)');
  assert.equal(p.items.get(I.GRUBBY_KEY_4), undefined, 'no key at the third clue');
  assert.equal(h.quest.getStage(p), 6);
  inspect(DOV_CLUES[3]);
  assert.equal(p.items.get(I.GRUBBY_KEY_4), 1, 'the key at the fourth (tick 322)');
  assert.equal(h.quest.getStage(p), 8);
});

test('Defender of Varrock login, base exit, census back page and asked candidates', (t) => {
  const h = dov(t);
  // A save from the end of the dream that logged out in the invaded palace arrives on login.
  const late = h.player();
  h.quest.setStage(late, 36);
  late.moveTo(new core.Location(3917, 4914, 0));
  login(h, late);
  h.tick(1);
  assert.equal(h.quest.getStage(late), 38);

  // Elias doesn't follow out of the base before the first balcony, whichever way the copy is left.
  for (const leave of ['ladder', 'teleport', 'logout']) {
    const base = h.player();
    base.attrs.set(DOV_FOLLOWING, 1);
    const copy = intoBase(h, base, 16);
    base.manager.reset();
    assert.ok(follower(h, base), 'he follows inside the copy');
    if (leave === 'ladder') h.emit('ladders:climb', { player: base, objectId: O.LADDER_445, handled: false, location: {} });
    else if (leave === 'teleport') moveOut(base, 3222, 3218);
    else logout(h, base);
    assert.equal(copy.isDestroyed(), true, leave);
    assert.equal(follower(h, base), null, `${leave}: the follower is gone`);
    assert.equal(Number(base.attrs.get(DOV_FOLLOWING)), 0);
    if (leave === 'logout') login(h, base);
    assert.equal(base.varbits.get(DOV_VIS), 2, `${leave}: he is back at his base spot`);
    assert.equal(h.quest.getStage(base), 16);
  }
  // On the trail (before the base) leaving the tracking area still sends him back to the inn.
  const trail = h.player();
  h.quest.setStage(trail, 6);
  trail.attrs.set(DOV_FOLLOWING, 1);
  hookNamed(h.hooks.onZoneExit, 'handleTrackingExit')({ player: trail });
  assert.equal(Number(trail.attrs.get(DOV_FOLLOWING)), 0);
  assert.equal(trail.varbits.get(DOV_VIS), 0);
  // The trapdoor's drop into the copy is not leaving the trail.
  const drop = h.player();
  drop.attrs.set(DOV_FOLLOWING, 1);
  intoBase(h, drop, 16);
  hookNamed(h.hooks.onZoneExit, 'handleTrackingExit')({ player: drop });
  assert.equal(Number(drop.attrs.get(DOV_FOLLOWING)), 1);

  // "Previous page" turns back, down to page 1.
  const census = h.player();
  h.quest.setStage(census, 46);
  census.attrs.set('quest.defender_of_varrock.census-page', 2);
  const press = (child) => { for (const handler of h.hooks.onInterfaceActionButton ?? []) handler({ player: census, buttonId: (DOV_CENSUS_INTERFACE << 16) | child }); };
  press(8);
  assert.equal(census.varbits.get(9667), 1);
  press(8);
  assert.equal(census.varbits.get(9667), 1);

  // A candidate asked already gets no shield conversation.
  const asked = h.player();
  h.quest.setStage(asked, 46);
  asked.attrs.set(DOV_BITS, (1 << 8) | (1 << 11));
  assert.equal(h.npcActions.get('Horvik')['Talk-to']({ player: asked, npcId: N.HORVIK }), false, 'Horvik talks as usual');
  assert.equal(h.npcActions.get('King Roald')['Talk-to']({ player: asked, npcId: 12621 }), true);
  assert.ok(!asked.text.includes('Well I might have a solution'), 'Roald does not hear the shield pitch again');
});
