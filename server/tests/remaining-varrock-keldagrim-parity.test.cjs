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
  const hooks = {}, events = {}, tasks = [], npcs = [], removed = [], ground = [], objects = [], npcActions = new Map(), namedObjects = new Map(), completedQuests = new Set(), worldItems = [];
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
      World: { ...core.World, getNpcsNear: () => npcs },
      TaskManager: {
        submit(task) { task.setRunning(true); tasks.push(task); },
        cancelTasks(key) { tasks.filter(task => task.key === key).forEach(task => task.stop()); },
      },
      ObjectManager: { register: object => objects.push(object), deregister: object => { const i = objects.indexOf(object); if (i >= 0) objects.splice(i, 1); } },
      MapObjects: { ...core.MapObjects, get: () => null },
    },
    persistAttribute: noop,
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
      let at = location, following = null;
      const npc = {
        ...definition, getId: () => definition.id, getLocation: () => at, isRegistered: () => !npc.removed, remove: noop,
        moveTo: to => { at = to; }, setFollowing: target => { following = target; }, getFollowing: () => following,
        setMobileInteraction: noop, setPositionToFace: noop, getIndex: () => 100 + npcs.length,
        performGraphic: noop, performAnimation: noop, setNpcTransformationId: noop,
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
    api, hooks, events, tasks, npcs, removed, ground, objects, npcActions, namedObjects, completedQuests, worldItems,
    quest: Array.isArray(name) ? runtime.getRegisteredQuests().find(q => q.key === 'defender_of_varrock') : runtime.getRegisteredQuests().at(-1),
    quests: runtime.getRegisteredQuests(),
    emit: (name, event) => (events[name] ?? []).forEach(fn => fn(event)),
    line(p, npcId, text) { const event = { player: p, npcId, text }; h.emit('npc-dialogue:line', event); return event; },
    action(p, npcId, stepId) { const event = { player: p, npcId, stepId }; h.emit('npc-dialogue:action', event); return event; },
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
    sendString(text, uid) { if ([6, 3, 2].some(child => [217, 231, 229, 193].some(group => uid === (group << 16 | child)))) p.text = text; log.push(['text', uid, text]); return packet; },
    sendInterfaceRemoval() { p.manager.reset(); p.prompt = null; return packet; },
  }, { get: (t, key) => t[key] ?? ((...args) => { log.push([key, ...args]); return packet; }) });
  const p = {
    attrs, items, configs, varbits, log, xp, levels, messages: [], prompt: null, text: '', index: nextIndex++,
    getAttribute: key => attrs.get(key), setAttribute: (key, value) => attrs.set(key, value),
    getInventory: () => inv,
    getBanks: () => [{ getAmount: id => p.bank?.get(id) ?? 0 }],
    getEquipment: () => ({ getItems: () => [], get: () => null, refreshItems: noop }),
    getPacketSender: () => packet, getDialogueManager: () => p.manager,
    getSkillManager: () => ({
      addExperiences: (skill, amount) => xp.push([skill.getIndex(), amount]),
      getCurrentLevel: skill => levels.get(skill.getIndex()) ?? 99,
      getMaxLevel: skill => levels.get(skill.getIndex()) ?? 99,
    }),
    getMovementQueue: () => ({ size() { return 0; }, reset() { return this; }, setBlockMovement: noop }),
    getForceMovement: () => null,
    getLocation: () => location, moveTo: to => { location = to; },
    getArea: () => null, getPrivateArea: () => null, setArea: noop, getIndex: () => p.index, getSpellbook: () => p.spellbook ?? core.MagicSpellbook.NORMAL,
    isPlayer: () => true, isNpc: () => false, getAsPlayer: () => p, isRegistered: () => true, getHitpoints: () => 99, performAnimation: animation => (p.animations ??= []).push(animation.getId()),
    getUsername: () => p.username ?? 'Parity', getDisplayName: () => p.username ?? 'Parity', getAppearance: () => ({ isMale: () => true }),
    setPositionToFace: noop, forceChat: noop, sendMessage: text => p.messages.push(text),
  };
  p.manager = new DialogueManager(p);
  return p;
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

test('Giant Dwarf clothes chain requires the book, fuel and 200 coins without eating them early', () => {
  const h = harness('GiantDwarf'), p = player();
  h.quest.setStage(p, 20);
  h.emit('npc-dialogue:choice', { player: p, npcId: N.VERMUNDI, option: "Yes, I'm looking for some special clothes." });
  h.emit('npc-dialogue:choice', { player: p, npcId: N.LIBRARIAN, option: "Do you know anything about King Alvis' clothes?" });
  const shelf = h.object(p, O.BOOKCASE_19, 'Climb');
  assert.equal(shelf.handled, true);
  h.action(p, N.LIBRARIAN, '3nitJs');
  assert.equal(p.items.get(I.BOOK_ON_COSTUMES), 1);
  h.action(p, N.VERMUNDI, 'pJyVnt');
  assert.equal(p.items.get(I.BOOK_ON_COSTUMES), 0);
  assert.equal(p.varbits.get(584), 1);
  const machine = id => (h.hooks.onItemOnObject ?? []).forEach(fn => fn({ player: p, itemId: id, objectId: O.SPINNING_MACHINE }));
  p.items.set(I.COAL, 1);
  p.items.set(I.TINDERBOX, 1);
  machine(I.COAL);
  assert.equal(p.attrs.get('quest.giant_dwarf.machine'), undefined, 'coal without logs must not fuel the machine');
  p.items.set(I.LOGS, 1);
  machine(I.COAL);
  assert.equal(p.attrs.get('quest.giant_dwarf.machine'), 1);
  p.levels.set(core.Skill.FIREMAKING.getIndex(), 15);
  machine(I.TINDERBOX);
  assert.notEqual(p.attrs.get('quest.giant_dwarf.machine'), 2, 'Firemaking 15 must not light the machine');
  p.levels.set(core.Skill.FIREMAKING.getIndex(), 16);
  machine(I.TINDERBOX);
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
  const pickup = id => { const event = { player: p, groundItemId: id, handled: false }; (h.hooks.onGroundItemPickup ?? []).forEach(fn => fn(event)); return event; };
  p.levels.set(core.Skill.THIEVING.getIndex(), 13);
  const blocked = pickup(I.LEFT_BOOT);
  assert.equal(blocked.handled, true);
  assert.ok(p.messages.some(message => message.includes('Thieving level of 14')));
  p.levels.set(core.Skill.THIEVING.getIndex(), 14);
  const originalRandom = Math.random;
  Math.random = () => 0.9;
  try {
    assert.equal(pickup(I.LEFT_BOOT).handled, false);
    p.items.set(I.LEFT_BOOT, 1);
    p.items.set(I.RIGHT_BOOT, 1);
    const grab = { player: p, itemId: I.RIGHT_BOOT };
    h.emit('magic:telekinetic-grab', grab);
    assert.equal(p.items.get(I.RIGHT_BOOT), 1, 'a successful grab keeps the boot');
  } finally { Math.random = originalRandom; }
  h.action(p, N.DROMUND, 'TtgU-I');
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
  const originalRandom = Math.random;
  try {
    Math.random = () => 0;
    grab();
    assert.equal(p.items.get(I.RIGHT_BOOT), 0, 'Dromund takes a spotted boot back');
    assert.equal(h.ground.length, 2, 'a spotted grab restores the ground item');
    Math.random = () => 0.9;
    grab();
    assert.equal(p.items.get(I.RIGHT_BOOT), 1, 'an unseen grab keeps one boot');
    assert.equal(h.ground.length, 2, 'a successful grab does not duplicate the ground item');
    grab();
    assert.equal(p.items.get(I.RIGHT_BOOT), 1, 'a second grab cannot duplicate the boot');
    assert.equal(h.ground.length, 3, 'the duplicate is restored to the ground');
  } finally { Math.random = originalRandom; }
});

test('Giant Dwarf axe needs sapphires, iron and the full model hand-in', () => {
  const h = harness('GiantDwarf'), p = player();
  h.quest.setStage(p, 20);
  h.line(p, N.SANTIRI, "I will entrust you with King Alvis' battleaxe.");
  assert.equal(p.items.get(I.DWARVEN_BATTLEAXE), 1);
  const useSapphires = () => (h.hooks.onItemOnItem ?? []).forEach(fn => fn({ player: p, usedItemId: I.SAPPHIRE, usedWithItemId: I.DWARVEN_BATTLEAXE }));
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
  h.action(p, N.THURGO, 'zNGGt4');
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
  h.action(p, N.COMMANDER_VELDABAN, 'hp1hc7');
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
  h.choose(join, 'Yes! Long live the [company name]!');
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

test('Defender of Varrock starts through Elias and keeps the talking trail order', () => {
  const h = harness('DefenderOfVarrock'), p = player();
  defenderRequirements(h, p);
  const elias = h.npcActions.get('Elias White')['Talk-to'];
  assert.equal(elias({ player: p, npcId: N.ELIAS_WHITE, npc: { getLocation: () => new core.Location(3283, 3501, 0) } }), true);
  h.continueUntil(p, () => Boolean(p.prompt));
  h.choose(p, 'Yes.');
  assert.equal(h.quest.getStage(p), 2);
  h.action(p, N.ELIAS_WHITE, 'SH3bFy');
  assert.equal(h.quest.getStage(p), 4);
  const inspect = (id, x, y) => h.object(p, id, 'Inspect', x, y);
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
  for (const bit of [9659, 9660, 9661, 9662, 9663, 9664]) assert.equal(p.varbits.get(bit), 1);
});

const DOV_CENSUS = 50116;
const DOV_CENSUS_INTERFACE = 245;
const DOV_CENSUS_NEXT = (DOV_CENSUS_INTERFACE << 16) | 9;

test('Defender of Varrock census opens group 245 and pages the captured varbit', () => {
  const h = harness('DefenderOfVarrock'), p = player();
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

  h.hooks.onPlayerLogin[0]({ player: p });
  assert.equal(p.varbits.get(9667), 5, 'login restores the census page');
});


test('Defender of Varrock trapdoor is gated by all six child-loc clues and enters the base once', () => {
  const h = harness('DefenderOfVarrock'), p = player();
  h.quest.setStage(p, 6);
  assert.equal(h.object(p, DOV_TRAPDOOR, 'Open', 3343, 3515).handled, true);
  assert.ok(p.messages.some(message => message.includes('reason to go down there')));
  for (const [id, x, y] of [[50094,3280,3516],[50084,3260,3514],[50094,3269,3480],[50096,3293,3463],[50090,3325,3470]]) {
    h.object(p, id, 'Inspect', x, y);
  }
  assert.equal(h.quest.getStage(p), 8);
  p.messages.length = 0;
  h.object(p, DOV_TRAPDOOR, 'Open', 3343, 3515);
  assert.ok(p.messages.some(message => message.includes('reason to go down there')), 'five clues are not enough');
  h.object(p, 50092, 'Inspect', 3349, 3495);
  assert.equal(h.quest.getStage(p), 10);
  p.attrs.set('quest.defender_of_varrock.key', 'player');
  p.items.set(I.GRUBBY_KEY_4, 1);
  h.object(p, DOV_TRAPDOOR, 'Open', 3343, 3515);
  h.continueUntil(p, () => !p.manager.getCurrent());
  assert.equal(p.items.get(I.GRUBBY_KEY_4), 1, 'without Elias following, the trapdoor is not opened');
  assert.equal(h.quest.getStage(p), 10);
  p.attrs.set(DOV_FOLLOWING, 1);
  h.object(p, DOV_TRAPDOOR, 'Open', 3343, 3515);
  h.continueUntil(p, () => Boolean(p.prompt));
  assert.equal(p.items.get(I.GRUBBY_KEY_4), 0, 'the trapdoor consumes the grubby key once');
  h.choose(p, "Let's do it.");
  h.continueUntil(p, () => !p.manager.getCurrent());
  h.tick(1);
  assert.equal(h.quest.getStage(p), 14);
  assert.equal(p.varbits.get(9658), 2, 'Elias waits at the base landing (elias_white_vis 2)');
  assert.equal(p.attrs.get('quest.defender_of_varrock.bits') & (1 << 7), 1 << 7, 'unlock flag persisted');
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [3560, 4552]);
  h.tick(1);
  assert.equal(h.quest.getStage(p), 14, 'base entry is not repeated on a second zone event');
  h.object(p, DOV_TRAPDOOR, 'Enter', 3343, 3515);
  assert.equal(h.quest.getStage(p), 14, 're-entering the open trapdoor keeps stage 14');
  h.hooks.onPlayerLogin[0]({ player: p });
  assert.equal(h.quest.getStage(p), 14, 'relog preserves the base checkpoint');
});

test('Defender of Varrock trapdoor refuses a keyless full trail, recovers the key, and honors Elias', () => {
  const h = harness('DefenderOfVarrock'), p = player();
  h.quest.setStage(p, 10);
  for (let i = 0; i < 6; i++) p.attrs.set(`quest.defender_of_varrock.trail.${[9659,9660,9661,9662,9663,9664][i]}`, 1);
  p.attrs.set(DOV_FOLLOWING, 1);
  p.moveTo(new core.Location(3342, 3515, 0));
  h.object(p, DOV_TRAPDOOR, 'Open', 3343, 3515);
  assert.ok(!p.manager.getCurrent(), 'no key means no Let us do it dialogue');
  assert.equal(h.quest.getStage(p), 10, 'live sets 12 with the unlock box, not the click');
  assert.ok(p.messages.some(message => message.includes('grubby key')));
  p.moveTo(new core.Location(3560, 4551, 0));
  h.hooks.onZoneEnter[0]({ player: p });
  assert.equal(h.quest.getStage(p), 12, 'a keyless zone teleport cannot unlock the base either');
  assert.equal((Number(p.attrs.get('quest.defender_of_varrock.bits')) || 0) & 1, 0, 'nor enter it');
  p.moveTo(new core.Location(3342, 3515, 0));

  // Genuine recovery: re-search the key plant (the fourth clue); its transcript action hands the key back.
  h.object(p, 50096, 'Inspect', 3293, 3463);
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

  const elias = player();
  h.quest.setStage(elias, 12);
  for (let i = 0; i < 6; i++) elias.attrs.set(`quest.defender_of_varrock.trail.${[9659,9660,9661,9662,9663,9664][i]}`, 1);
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
});

test('Defender of Varrock forged stale trapdoor choice cannot descend without the key', () => {
  const h = harness('DefenderOfVarrock'), p = player();
  h.quest.setStage(p, 12);
  for (let i = 0; i < 6; i++) p.attrs.set(`quest.defender_of_varrock.trail.${[9659,9660,9661,9662,9663,9664][i]}`, 1);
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
  assert.notDeepEqual([p.getLocation().getX(), p.getLocation().getY()], [3560, 4552]);
});

test('Defender of Varrock persisted unlock flag allows keyless re-entry after relog', () => {
  const h = harness('DefenderOfVarrock'), p = player();
  h.quest.setStage(p, 12);
  for (let i = 0; i < 6; i++) p.attrs.set(`quest.defender_of_varrock.trail.${[9659,9660,9661,9662,9663,9664][i]}`, 1);
  p.attrs.set('quest.defender_of_varrock.bits', 1 << 7);
  p.attrs.set(DOV_FOLLOWING, 1);
  h.hooks.onPlayerLogin[0]({ player: p });
  p.moveTo(new core.Location(3342, 3515, 0));
  h.object(p, DOV_TRAPDOOR, 'Enter', 3343, 3515);
  h.continueUntil(p, () => Boolean(p.prompt));
  assert.ok(p.text.includes('shall we go in'), 'the open trapdoor asks with Elias following');
  h.choose(p, "Let's do it.");
  h.continueUntil(p, () => !p.manager.getCurrent());
  h.tick(1);
  assert.equal(h.quest.getStage(p), 14, 'the persisted unlock flag needs no key');
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [3560, 4552]);
});

test('Defender of Varrock base-zone entry unlocks only a fully inspected trail', () => {
  const h = harness('DefenderOfVarrock'), p = player();
  h.quest.setStage(p, 10);
  p.moveTo(new core.Location(3560, 4551, 0));
  h.hooks.onZoneEnter[0]({ player: p });
  assert.equal(h.quest.getStage(p), 10, 'an incomplete trail cannot unlock the base');
  assert.equal(p.attrs.get('quest.defender_of_varrock.bits') & 1, 0);

  const q = player();
  h.quest.setStage(q, 6);
  for (const [id, x, y] of [[50094,3280,3516],[50084,3260,3514],[50094,3269,3480],[50096,3293,3463],[50090,3325,3470],[50092,3349,3495]]) {
    h.object(q, id, 'Inspect', x, y);
  }
  assert.equal(h.quest.getStage(q), 10);
  q.moveTo(new core.Location(3560, 4551, 0));
  h.hooks.onZoneEnter[0]({ player: q });
  assert.equal(h.quest.getStage(q), 14, 'the full trail unlocks base entry even when Curse teleports first');
  assert.deepEqual([q.getLocation().getX(), q.getLocation().getY()], [3560, 4552]);
});

test('Defender has the eight captured single bottle floor spawns and gates return empties', () => {
  const h = harness('DefenderOfVarrock');
  const sources = (p) => h.worldItems.filter(item => !item.removed && item.getOwner() === p.getUsername() && item.getItem().getId() === I.BOTTLE);
  const p = player();
  h.quest.setStage(p, 18);
  h.hooks.onPlayerLogin[0]({ player: p });
  assert.equal(sources(p).length, 8, 'capture 1636 has eight single-bottle spawns');
  assert.deepEqual(
    sources(p).map(item => [item.getPosition().getX(), item.getPosition().getY()]).sort(),
    [[3531,4600],[3534,4595],[3536,4600],[3537,4572],[3540,4569],[3542,4569],[3544,4573],[3547,4568]].sort());
  assert.ok(sources(p).every(item => item.staticSpawn === true && item.getItem().getAmount() === 1));
  h.hooks.onPlayerLogin[0]({ player: p });
  assert.equal(sources(p).length, 8, 'repeat lifecycle does not duplicate the spawns');

  // Lifecycle does not early-restock a partially picked set; the four-tick respawn owns that.
  h.api.getItemOnGroundManager().deregister(sources(p)[0]);
  h.hooks.onZoneEnter[0]({ player: p });
  assert.equal(sources(p).length, 7, 'no forced early restock while the respawn timer would run');
  for (const item of [...sources(p)]) h.api.getItemOnGroundManager().deregister(item);
  h.hooks.onPlayerLogin[0]({ player: p });
  assert.equal(sources(p).length, 8, 'a fully missing source is seeded again on lifecycle');

  // No invented three-owned cap: extra banked bottles or a full inventory do not remove spawns.
  p.bank = new Map([[I.BOTTLE, 3]]);
  p.full = true;
  h.hooks.onPlayerLogin[0]({ player: p });
  assert.equal(sources(p).length, 8);
  p.full = false;

  const other = player(); other.username = 'Other'; h.quest.setStage(other, 18);
  h.hooks.onPlayerLogin[0]({ player: other });
  assert.equal(sources(other).length, 8);
  assert.notEqual(sources(other)[0].getOwner(), sources(p)[0].getOwner());

  // Capture 1636: both gates return the three empties to the inventory.
  p.items.set(I.BOTTLE_OF_MIST, 3);
  h.object(p, DOV_GATE_1, 'Open', 3536, 4571);
  h.tick(1);
  assert.equal(p.items.get(I.BOTTLE_OF_MIST), 0);
  assert.equal(p.items.get(I.BOTTLE), 3, 'gate 1 returns the empties');

  const second = player(); h.quest.setStage(second, 24);
  second.items.set(I.BOTTLE_OF_MIST, 3);
  h.object(second, DOV_GATE_2, 'Open', 3540, 4597);
  h.tick(1);
  assert.equal(second.items.get(I.BOTTLE_OF_MIST), 0);
  assert.equal(second.items.get(I.BOTTLE), 3, 'gate 2 returns the empties too');
});

test('Defender gates cross bidirectionally from the actual side after the first pass', () => {
  const h = harness('DefenderOfVarrock'), p = player();
  h.quest.setStage(p, 24);
  p.attrs.set('quest.defender_of_varrock.bits', (1 << 0) | (1 << 1) | (1 << 2)); // entered + both gates passed
  const gate1 = () => h.object(p, DOV_GATE_1, 'Open', 3536, 4571);
  p.moveTo(new core.Location(3535, 4571, 0)); gate1();
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [3539, 4571], 'west side crosses to east');
  gate1();
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [3535, 4571], 'east side crosses to west');

  const gate2 = () => h.object(p, DOV_GATE_2, 'Open', 3540, 4597);
  p.moveTo(new core.Location(3535, 4597, 0)); gate2();
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [3544, 4598], 'gate 2 west -> east');
  gate2();
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [3535, 4597], 'gate 2 east -> west');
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

test('Defender and Curse of Arrav share the placed trapdoor without skipping the key route', () => {
  const h = harness(['CurseOfArrav', 'DefenderOfVarrock']), p = player();
  h.quest.setStage(p, 6);
  for (const [id, x, y] of [[50094,3280,3516],[50084,3260,3514],[50094,3269,3480],[50096,3293,3463],[50090,3325,3470],[50092,3349,3495]]) {
    h.object(p, id, 'Inspect', x, y);
  }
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
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [3560, 4552]);

  const inactive = player();
  const curse = h.quests.find(q => q.key === 'curse_of_arrav');
  curse.setStage(inactive, 20);
  const curseOpen = h.object(inactive, DOV_TRAPDOOR, 'Open', 3343, 3515);
  assert.equal(curseOpen.handled, true, 'Curse still owns the trapdoor when Defender is inactive');

  const done = player();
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
const at = p => [p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()];
const lastCamera = (p, kind) => p.log.filter(row => row[0] === kind).at(-1)?.slice(1, 3);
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

test('Defender of Varrock shows Elias through elias_white_vis and spawns his follower', () => {
  const h = harness('DefenderOfVarrock'), p = player();
  h.quest.setStage(p, 4);
  p.attrs.set(DOV_FOLLOWING, 1);
  h.hooks.onPlayerLogin[0]({ player: p });
  assert.equal(p.varbits.get(DOV_VIS), 1, 'following: varbit 9658 is 1');
  const follower = h.npcs.find(npc => npc.id === DOV_FOLLOWER && !npc.removed);
  assert.ok(follower, 'the follower 12754 is spawned');
  assert.equal(follower.owner, p);
  assert.equal(follower.ownerOnly, true);
  assert.equal(follower.getFollowing(), p);
  assert.equal(p.configs.get(447) >>> 16, DOV_FOLLOWER, 'varp 447 names the follower');

  // The follower's own "I need to do something else." sends Elias back to the inn.
  const elias = h.npcActions.get('Elias White')['Talk-to'];
  assert.equal(elias({ player: p, npcId: N.ELIAS_WHITE, npc: follower }), true);
  h.emit('npc-dialogue:choice', { player: p, npcId: N.ELIAS_WHITE_2, option: 'I need to do something else.' });
  p.manager.reset();
  h.tick(1);
  assert.equal(p.attrs.get(DOV_FOLLOWING), 0);
  assert.equal(p.varbits.get(DOV_VIS), 0, 'back at the Jolly Boar Inn');
  assert.equal(follower.removed, true);
  assert.equal(p.configs.get(447), -1, 'the follower slot is emptied');

  // The inn Elias resolves from 6958 and plays the re-talk that starts the follow again.
  assert.equal(elias({ player: p, npcId: N.ELIAS_WHITE, npc: { getLocation: () => new core.Location(3283, 3501, 0) } }), true);
  h.action(p, N.ELIAS_WHITE, 'SH3bFy');
  assert.equal(p.varbits.get(DOV_VIS), 1);

  for (const [stage, vis] of [[14, 2], [18, 7], [28, 3], [30, 4], [52, 4], [54, 5]]) {
    h.quest.setStage(p, stage);
    assert.equal(p.varbits.get(DOV_VIS), vis, `stage ${stage} shows vis ${vis}`);
  }
  assert.equal(h.npcs.filter(npc => npc.id === DOV_FOLLOWER && !npc.removed).length, 0, 'no follower once Elias has gone');
});

test('Defender of Varrock base entry: Elias waits at the landing, then follows from his line', () => {
  const h = harness('DefenderOfVarrock'), p = player();
  h.quest.setStage(p, 12);
  p.attrs.set(DOV_FOLLOWING, 1);
  p.attrs.set('quest.defender_of_varrock.bits', 1 << 7);
  for (const bit of [9659, 9660, 9661, 9662, 9663, 9664]) p.attrs.set(`quest.defender_of_varrock.trail.${bit}`, 1);
  h.emit('npc-dialogue:choice', { player: p, npcId: N.ELIAS_WHITE_2, option: "Let's do it." });
  h.object(p, DOV_TRAPDOOR, 'Enter', 3343, 3515);
  h.continueUntil(p, () => Boolean(p.prompt));
  h.choose(p, "Let's do it.");
  finishDialogue(h, p);
  h.tick(1);
  assert.deepEqual(at(p), [3560, 4552, 0], 'recording: the trapdoor lands on 3560,4552');
  assert.equal(h.quest.getStage(p), 14);
  assert.equal(p.varbits.get(DOV_VIS), 2, 'Elias at the landing');
  h.tick(1);
  assert.ok(p.text.includes('Fascinating'), 'the entry lines play');
  say(h, p, N.ELIAS_WHITE_2, "Then let's look around and find out!");
  assert.equal(h.quest.getStage(p), 16);
  assert.equal(p.varbits.get(DOV_VIS), 1, 'he follows once the entry lines are over');
});

test('Defender of Varrock balcony scenes, mist bottles and the two gated crossings', () => {
  const h = harness('DefenderOfVarrock'), p = player();
  h.quest.setStage(p, 16);
  p.attrs.set(DOV_FOLLOWING, 1);
  for (const bit of [9659, 9660, 9661, 9662, 9663, 9664]) p.attrs.set(`quest.defender_of_varrock.trail.${bit}`, 1);
  p.moveTo(new core.Location(3564, 4569, 0));
  h.object(p, DOV_BALCONY_1, 'Look-over');
  assert.deepEqual(at(p), [3563, 4570, 0], 'the scene stands the player where the recording does');
  assert.deepEqual(lastCamera(p, 'sendCameraMoveTo'), [3563, 4570], 'first balcony camera');
  assert.deepEqual(lastCamera(p, 'sendCameraLookAt'), [3569, 4572], 'first balcony look-at');
  const actors = h.npcs.filter(npc => !npc.removed && npc.owner === p).map(npc => npc.id).sort();
  assert.deepEqual(actors, [N.ELIAS_WHITE_2, 12617, N.ZEMOUREGAL, N.ARRAV].sort(), 'Elias, Sharathteerk, Zemouregal and Arrav');
  say(h, p, N.ELIAS_WHITE_2, "I see it's just as I suspected. Zemouregal is the one responsible for our zombie gatherings.");
  assert.deepEqual(lastCamera(p, 'sendCameraMoveTo'), [3569, 4571], 'recording tick 516: the second camera');
  say(h, p, N.ELIAS_WHITE_2, BALCONY_LINE);
  assert.equal(h.quest.getStage(p), 18);
  assert.equal(p.varbits.get(DOV_VIS), 7, 'Elias has left for Varrock');
  for (const bit of [9659, 9660, 9661, 9662, 9663, 9664]) assert.equal(p.varbits.get(bit), 0, `trail varbit ${bit} clears at 18`);
  assert.equal(h.npcs.filter(npc => !npc.removed && npc.owner === p).length, 0, 'the actors leave with the scene');
  assert.equal(h.worldItems.filter(item => !item.removed && item.getItem().getId() === I.BOTTLE).length, 8, 'the captured eight bottle spawns are present');
  h.object(p, DOV_BALCONY_1, 'Look-over');
  assert.equal(h.quest.getStage(p), 18, 'the scene plays once');
  p.manager.reset();

  h.hooks.onNpcDeath[0]({ npcId: N.ARMOURED_ZOMBIE, killer: p, npc: { getLocation: () => new core.Location(3540, 4571, 0) } });
  const mist = h.objects.find(object => object.getId() === 50690);
  assert.ok(mist, 'the dying zombie leaves a red-mist object');
  p.items.set(I.BOTTLE, 1);
  h.hooks.onItemOnObject[0]({ player: p, object: mist, objectId: 50146, itemId: I.BOTTLE, location: { x: 3540, y: 4571, z: 0 } });
  assert.equal(p.items.get(I.BOTTLE_OF_MIST), 1);
  assert.ok(!h.objects.includes(mist), 'a filled mist source is removed');
  p.moveTo(new core.Location(3537, 4571, 0));
  const gate = id => h.object(p, id, 'Open', 3536, 4571);
  gate(DOV_GATE_1);
  p.manager.reset();
  assert.equal(h.quest.getStage(p), 18, 'one mist is not enough');
  p.items.set(I.BOTTLE_OF_MIST, 3);
  gate(DOV_GATE_1);
  p.manager.reset();
  h.tick(1);
  assert.equal(h.quest.getStage(p), 22, 'the gate opens on Arrav');
  assert.deepEqual(at(p), [3535, 4571, 0], 'gate 1 crosses east -> west like the recording');
  assert.ok(h.npcs.some(npc => !npc.removed && npc.id === N.ARRAV && npc.x === 3525), 'Arrav comes up to the gate');
  say(h, p, N.ARRAV, ARRAV_LINE);
  assert.equal(h.quest.getStage(p), 24);
  assert.equal(p.items.get(I.BOTTLE), 3, 'gate 1 returns the empty bottles for the second gate');
  p.items.set(I.BOTTLE_OF_MIST, 3);
  p.moveTo(new core.Location(3535, 4597, 0));
  h.object(p, DOV_GATE_2, 'Open', 3540, 4597);
  p.manager.reset();
  h.tick(1);
  assert.equal(h.quest.getStage(p), 26);
  assert.deepEqual(at(p), [3544, 4598, 0], 'gate 2 lands on the captured east tile');
  h.object(p, DOV_BALCONY_2, 'Look-over');
  assert.deepEqual(at(p), [3562, 4592, 0]);
  assert.deepEqual(lastCamera(p, 'sendCameraMoveTo'), [3561, 4592], 'second balcony camera');
  say(h, p, N.ZEMOUREGAL, "This isn't good. I'd better get to Varrock right away!");
  assert.equal(h.quest.getStage(p), 28, 'the second balcony sends the player to Varrock');
  assert.equal(p.varbits.get(DOV_VIS), 3, 'Elias waits in the palace');
  h.emit('ladders:climb', { player: p, objectId: O.LADDER_445, handled: false, location: {} });
  assert.equal(h.quest.getStage(p), 28, 'the ladder moves nothing on');
});

test('Defender of Varrock palace, Ramarno, the Dream Theatre and the invaded palace', () => {
  const h = harness('DefenderOfVarrock'), p = player();
  h.quest.setStage(p, 28);
  const elias = h.npcActions.get('Elias White')['Talk-to'];
  assert.equal(elias({ player: p, npcId: N.ELIAS_WHITE, npc: { getLocation: () => new core.Location(3209, 3476, 0) } }), true);
  h.action(p, N.ELIAS_WHITE, 'BebI-p');
  h.tick(3);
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
  h.hooks.onItemOnItem[0]({ player: p, usedItemId: I.CHAOS_CORE, usedWithItemId: I.BARRONITE_DEPOSIT });
  assert.equal(p.items.get(I.IMBUED_BARRONITE), 1);
  p.manager.reset();
  h.hooks.onItemOnObject[0]({ player: p, itemId: I.IMBUED_BARRONITE, objectId: 41411, definition: { getId: () => O.SACRED_FORGE } });
  assert.equal(p.items.get(I.IMBUED_BARRONITE), 1, 'the barronite is spent when the dream ends, not as it starts');
  h.tick(3);
  assert.deepEqual(at(p), [2081, 5344, 1], 'the Dream Theatre');
  assert.deepEqual(lastCamera(p, 'sendCameraMoveTo'), [2081, 5344], 'forge dream camera');
  assert.ok(p.log.some(row => row[0] === 'sendJingle' && row[1] === 304), 'dream jingle 304');
  h.action(p, N.ARRAV, 'G03nAS');
  const end = h.action(p, N.ARRAV, 'f7q7yU');
  let resumed = false;
  end.wait(() => { resumed = true; });
  h.tick(3);
  assert.equal(resumed, true);
  assert.equal(h.quest.getStage(p), 36);
  assert.equal(p.items.get(I.IMBUED_BARRONITE), 0);
  assert.deepEqual(at(p), [2958, 5809, 0], 'back in Camdozaal');
  p.manager.reset();

  // Walking north into the palace grounds moves the player into the invaded copy.
  p.moveTo(new core.Location(3213, 3442, 0));
  h.hooks.onZoneEnter[1]({ player: p });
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
  h.hooks.onZoneExit[1]({ player: p });
  h.tick(3);
  assert.deepEqual(at(p), [3214, 3434, 0], 'walking south leaves the invasion');
});

test('Defender of Varrock migrates old stage values once and never repeats rewards', () => {
  const h = harness('DefenderOfVarrock');
  for (const [schema, from, to, bits = 0] of [[0, 42, 44], [0, 34, 36], [3, 16, 18], [3, 30, 32], [3, 32, 34], [3, 34, 36], [3, 42, 42],
    [3, 26, 28, 1 << 4], [3, 26, 26]]) {
    const p = player();
    h.quest.setStage(p, from);
    if (bits) p.attrs.set('quest.defender_of_varrock.bits', bits);
    p.attrs.set('defender-of-varrock:schema', schema);
    h.hooks.onPlayerLogin[0]({ player: p });
    assert.equal(h.quest.getStage(p), to, `schema ${schema} stage ${from} -> ${to}`);
    assert.equal(Number(p.attrs.get('defender-of-varrock:schema')), 4);
    h.hooks.onPlayerLogin[0]({ player: p });
    assert.equal(h.quest.getStage(p), to, 'a migrated save is not moved again');
  }
  const finished = player();
  h.quest.setStage(finished, 56);
  h.hooks.onPlayerLogin[0]({ player: finished });
  assert.equal(h.quest.getStage(finished), 56);
  assert.equal(finished.xp.length, 0, 'a completed relog cannot grant the reward again');
});

test('Defender of Varrock library list, census, descendant, finale and single completion', () => {
  const h = harness('DefenderOfVarrock'), p = player();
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
  assert.equal(h.quest.getStage(p), 44);
  p.manager.reset();
  h.object(p, O.VARROCK_CENSUS, 'Read');
  assert.equal(h.quest.getStage(p), 46);
  p.attrs.set('quest.defender_of_varrock.descendant', 'horvik');
  const conditionStep = { prysin: 'DZqAWt', aeonisig: 'eyo5lV', horvik: '1UENq_', romeo: 'PKPnSn', haig: 'vGNLNb' };
  for (const key of Object.keys(conditionStep)) {
    assert.equal(h.hooks.onNpcDialogueCondition[0]({ player: p, stepId: conditionStep[key] }), key === 'horvik');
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

  p.items.set(I.SHIELD_OF_ARRAV, 1);
  p.moveTo(new core.Location(3280, 3402, 0));
  h.action(p, N.DIMINTHEIS, 'eRxQvK');
  assert.equal(p.items.get(I.SHIELD_OF_ARRAV), 0, 'the shield is passed to Dimintheis');
  assert.equal(h.quest.getStage(p), 50);
  h.action(p, N.DIMINTHEIS, 'eUroT0');
  h.tick(1);
  h.tick(3);
  assert.deepEqual(at(p), [3920, 4951, 0], 'the finale stands the player in the invaded grounds');
  assert.ok(h.npcs.some(npc => !npc.removed && npc.id === N.DIMINTHEIS_2), 'Dimintheis is the scene actor');
  const moves = () => p.log.filter(row => row[0] === 'sendCameraMoveTo');
  const looks = () => p.log.filter(row => row[0] === 'sendCameraLookAt');
  let ended = null;
  for (let i = 0; i < 200 && p.manager.getCurrent() && !ended; i++) {
    if (h.quest.getStage(p) >= 52) ended = true;
    else p.manager.advance();
  }
  assert.deepEqual(moves().slice(-4).map(row => row.slice(1, 3)), [[3925, 4938], [3924, 4946], [3937, 4953], [3915, 4996]], 'four captured invasion cuts');
  assert.deepEqual(looks().slice(-4).map(row => row.slice(1, 3)), [[3914, 4928], [3919, 4946], [3933, 4950], [3915, 4985]], 'four captured invasion look-ats');
  h.tick(3);
  assert.equal(h.quest.getStage(p), 52);
  assert.deepEqual(at(p), [3203, 3495, 2], 'the army gone, the player is upstairs in the palace');
  assert.ok(p.text.includes('shield worked better'), 'Rovin speaks without a click');
  // "Elias departs.": the screen fades and three ticks on he is gone (54, varbit 9658 at 5).
  const departs = player();
  h.quest.setStage(departs, 52);
  h.action(departs, N.CAPTAIN_ROVIN, 'QJMciX');
  assert.equal(h.quest.getStage(departs), 52);
  h.tick(3);
  assert.equal(h.quest.getStage(departs), 54);
  assert.equal(departs.varbits.get(DOV_VIS), 5);
  finishDialogue(h, p);
  assert.equal(h.quest.isComplete(p), true);
  assert.deepEqual(p.xp.map(([id]) => id).sort(), [core.Skill.HUNTER.getIndex(), core.Skill.SMITHING.getIndex()].sort());
  h.action(p, N.CAPTAIN_ROVIN, '_NZz-1');
  assert.equal(p.xp.length, 2, 'completion reward must not repeat');
});

test('Defender of Varrock shows hand-outs as item boxes and candidates stay open at 48', () => {
  const h = harness('DefenderOfVarrock'), p = player();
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

/** A player whose movement block and targetability the test can read. */
function heldPlayer() {
  const p = player();
  p.getMovementQueue = () => ({ size() { return 0; }, reset() { return this; }, setBlockMovement(on) { p.blocked = on; } });
  p.setUntargetable = (on) => { p.untargetable = on; };
  return p;
}
const ownActors = (h, p) => h.npcs.filter(npc => !npc.removed && npc.owner === p && npc.id !== DOV_FOLLOWER);

test('Defender of Varrock scenes hold the player and wind back when their chat closes early', () => {
  const h = harness('DefenderOfVarrock'), p = heldPlayer();
  h.quest.setStage(p, 16);
  p.attrs.set(DOV_FOLLOWING, 1);
  p.moveTo(new core.Location(3564, 4569, 0));
  h.object(p, DOV_BALCONY_1, 'Look-over');
  assert.equal(p.blocked, true, 'the scene holds the player in place');
  assert.equal(p.untargetable, true);
  assert.ok(p.varbits.get(6719) === 2, 'the minimap is off, as live hides it (tick 453)');
  p.manager.reset(); // the chat's close button
  h.tick(4);
  assert.equal(p.blocked, false, 'a closed chat ends the scene');
  assert.equal(p.untargetable, false);
  assert.equal(ownActors(h, p).length, 0);
  assert.equal(h.quest.getStage(p), 16);
  h.object(p, DOV_BALCONY_1, 'Look-over');
  assert.ok(p.manager.getCurrent() && ownActors(h, p).length > 0, 'the first balcony plays again');
  say(h, p, N.ELIAS_WHITE_2, BALCONY_LINE);
  assert.equal(h.quest.getStage(p), 18);
  assert.equal(p.blocked, false);
});

test('Defender of Varrock Arrav scene cut short plays again from the first gate', () => {
  const h = harness('DefenderOfVarrock'), p = heldPlayer();
  h.quest.setStage(p, 18);
  p.attrs.set('quest.defender_of_varrock.bits', 1 | (1 << 3));
  p.items.set(I.BOTTLE_OF_MIST, 3);
  p.moveTo(new core.Location(3537, 4571, 0));
  h.object(p, DOV_GATE_1, 'Open', 3536, 4571);
  assert.equal(h.quest.getStage(p), 20, 'the gate absorbing the mist is 20 (recording tick 1612)');
  p.manager.reset();
  h.tick(1);
  assert.equal(h.quest.getStage(p), 22);
  assert.ok(ownActors(h, p).some(npc => npc.id === N.ARRAV));
  p.manager.reset(); // walked away or closed: the scene is cut short
  h.tick(4);
  assert.equal(ownActors(h, p).length, 0);
  assert.equal(h.quest.getStage(p), 22);
  h.object(p, DOV_GATE_1, 'Open', 3536, 4571);
  assert.ok(ownActors(h, p).some(npc => npc.id === N.ARRAV), 'the gate plays Arrav again');
  say(h, p, N.ARRAV, ARRAV_LINE);
  assert.equal(h.quest.getStage(p), 24);
  p.manager.reset();
  p.items.set(I.BOTTLE_OF_MIST, 3);
  p.moveTo(new core.Location(3535, 4597, 0));
  h.object(p, DOV_GATE_2, 'Open', 3540, 4597);
  assert.equal(h.quest.getStage(p), 26, 'gate 2 moves the stage as it takes the mist too');
});

test('Defender of Varrock briefing, dream and finale can each be left and played again', () => {
  const h = harness('DefenderOfVarrock'), p = heldPlayer();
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

  // The dream left early returns the player to the forge with the barronite.
  h.quest.setStage(p, 34);
  p.items.set(I.IMBUED_BARRONITE, 1);
  p.moveTo(new core.Location(2957, 5809, 0));
  h.hooks.onItemOnObject[0]({ player: p, itemId: I.IMBUED_BARRONITE, objectId: 41411, definition: { getId: () => O.SACRED_FORGE } });
  h.tick(3);
  assert.deepEqual(at(p), [2081, 5344, 1]);
  h.tick(1);
  assert.ok(p.manager.getCurrent(), 'the dream is playing');
  p.manager.reset();
  h.tick(10);
  assert.deepEqual(at(p), [2958, 5809, 0], 'back at the forge');
  assert.equal(p.items.get(I.IMBUED_BARRONITE), 1, 'the barronite is kept');
  assert.equal(h.quest.getStage(p), 34);
  assert.equal(p.blocked, false);
  // ... and a logout in the theatre comes back at the forge.
  p.attrs.set('defender-of-varrock:schema', 4);
  p.moveTo(new core.Location(2081, 5344, 1));
  h.hooks.onPlayerLogin[0]({ player: p });
  assert.deepEqual(at(p), [2958, 5809, 0]);

  // The finale left early returns the player beside Dimintheis, who starts it again.
  h.quest.setStage(p, 50);
  p.moveTo(new core.Location(3280, 3402, 0));
  h.action(p, N.DIMINTHEIS, 'eUroT0');
  h.tick(1);
  h.tick(3);
  assert.deepEqual(at(p), [3920, 4951, 0]);
  p.manager.reset();
  h.tick(10);
  assert.deepEqual(at(p), [3280, 3402, 0], 'back where the finale started');
  assert.equal(h.quest.getStage(p), 50);
  assert.equal(p.untargetable, false);
  assert.equal(h.npcActions.get('Dimintheis')['Talk-to']({ player: p, npcId: N.DIMINTHEIS }), true, 'Dimintheis starts it again');
});

test('Defender of Varrock scenes refuse world clicks, wait out a death and run the gate once', () => {
  const h = harness('DefenderOfVarrock'), p = heldPlayer();
  const worldInput = type => {
    const event = { player: p, packet: { type }, handled: false };
    h.api.emitCustomEvent('player:world-input', event);
    return event.handled;
  };
  // A click on gate 1 during Arrav's scene is refused before it can close the chat.
  h.quest.setStage(p, 18);
  p.attrs.set('quest.defender_of_varrock.bits', 1 | (1 << 3));
  p.items.set(I.BOTTLE_OF_MIST, 3);
  p.moveTo(new core.Location(3537, 4571, 0));
  assert.equal(worldInput('object_option'), false, 'no scene, the click goes through');
  h.object(p, DOV_GATE_1, 'Open', 3536, 4571);
  // A second toggle before the first's callback: the scene plays once.
  h.object(p, DOV_GATE_1, 'Open', 3536, 4571);
  p.manager.reset();
  h.tick(1);
  assert.equal(h.quest.getStage(p), 22);
  assert.equal(ownActors(h, p).filter(npc => npc.id === N.ARRAV).length, 1, 'one Arrav, one scene');
  assert.equal(worldInput('object_option'), true, 'an object click in the scene is refused');
  assert.equal(worldInput('npc_option'), true);
  say(h, p, N.ARRAV, ARRAV_LINE);
  p.manager.reset();
  h.tick(1);
  assert.equal(worldInput('object_option'), false, 'the scene over, clicks go through again');

  // Dying in the dream: the scene waits for the respawn and leaves the player there.
  h.quest.setStage(p, 34);
  p.items.set(I.IMBUED_BARRONITE, 1);
  p.moveTo(new core.Location(2957, 5809, 0));
  h.hooks.onItemOnObject[0]({ player: p, itemId: I.IMBUED_BARRONITE, objectId: 41411, definition: { getId: () => O.SACRED_FORGE } });
  h.tick(4);
  assert.ok(p.manager.getCurrent(), 'the dream is playing');
  p.getHitpoints = () => 0;
  p.manager.reset();
  h.tick(4);
  assert.equal(p.blocked, true, 'still held while dead');
  p.getHitpoints = () => 99;
  p.moveTo(new core.Location(3222, 3218, 0)); // respawned
  h.tick(6);
  assert.deepEqual(at(p), [3222, 3218, 0], 'not moved to the forge after the respawn');
  assert.equal(p.blocked, false);
  assert.equal(p.untargetable, false);
  assert.equal(p.items.get(I.IMBUED_BARRONITE), 1);

  // ... and in the finale.
  h.quest.setStage(p, 50);
  p.moveTo(new core.Location(3280, 3402, 0));
  h.action(p, N.DIMINTHEIS, 'eUroT0');
  h.tick(4);
  assert.deepEqual(at(p), [3920, 4951, 0]);
  p.moveTo(new core.Location(3222, 3218, 0));
  p.manager.reset();
  h.tick(10);
  assert.deepEqual(at(p), [3222, 3218, 0], 'not moved to Dimintheis after the respawn');
  assert.equal(p.blocked, false);
  assert.equal(h.quest.getStage(p), 50);
});

test('Defender of Varrock finds the key at the fourth clue, as both recordings do', () => {
  const h = harness('DefenderOfVarrock'), p = player();
  h.quest.setStage(p, 4);
  p.attrs.set(DOV_FOLLOWING, 1);
  const inspect = (id, x, y) => { p.manager.reset(); h.object(p, id, 'Inspect', x, y); finishDialogue(h, p); };
  inspect(50094, 3280, 3516);
  inspect(50084, 3260, 3514);
  const before = p.messages.length, logged = p.log.length;
  inspect(50094, 3269, 3480);
  const third = [...p.messages.slice(before), ...p.log.slice(logged).filter(row => row[0] === 'text').map(row => row[2])].join(' | ');
  assert.ok(third.includes('The plant has been disturbed recently.'), third);
  assert.ok(!third.includes('Footprints'), 'only the plant message (ticks 302)');
  assert.equal(p.items.get(I.GRUBBY_KEY_4), undefined, 'no key at the third clue');
  assert.equal(h.quest.getStage(p), 6);
  inspect(50096, 3293, 3463);
  assert.equal(p.items.get(I.GRUBBY_KEY_4), 1, 'the key at the fourth (tick 322)');
  assert.equal(h.quest.getStage(p), 8);
});

test('Defender of Varrock login, base exit, census back page and asked candidates', () => {
  const h = harness('DefenderOfVarrock');
  // A save from the end of the dream that logged out in the invaded palace arrives on login.
  const late = player();
  late.attrs.set('defender-of-varrock:schema', 4);
  h.quest.setStage(late, 36);
  late.moveTo(new core.Location(3917, 4914, 0));
  h.hooks.onPlayerLogin[0]({ player: late });
  h.tick(1);
  assert.equal(h.quest.getStage(late), 38);

  // Elias doesn't follow out of the base before the first balcony.
  const base = player();
  h.quest.setStage(base, 16);
  base.attrs.set(DOV_FOLLOWING, 1);
  base.moveTo(new core.Location(3222, 3218, 0));
  h.hooks.onZoneExit[2]({ player: base });
  assert.equal(Number(base.attrs.get(DOV_FOLLOWING)), 0);
  assert.equal(base.varbits.get(DOV_VIS), 2, 'he is back at his base spot');

  // "Previous page" turns back, down to page 1.
  const census = player();
  h.quest.setStage(census, 46);
  census.attrs.set('quest.defender_of_varrock.census-page', 2);
  const press = (child) => { for (const handler of h.hooks.onInterfaceActionButton ?? []) handler({ player: census, buttonId: (DOV_CENSUS_INTERFACE << 16) | child }); };
  press(8);
  assert.equal(census.varbits.get(9667), 1);
  press(8);
  assert.equal(census.varbits.get(9667), 1);

  // A candidate asked already gets no shield conversation.
  const asked = player();
  h.quest.setStage(asked, 46);
  asked.attrs.set('quest.defender_of_varrock.bits', (1 << 8) | (1 << 11));
  assert.equal(h.npcActions.get('Horvik')['Talk-to']({ player: asked, npcId: N.HORVIK }), false, 'Horvik talks as usual');
  assert.equal(h.npcActions.get('King Roald')['Talk-to']({ player: asked, npcId: 12621 }), true);
  assert.ok(!asked.text.includes('Well I might have a solution'), 'Roald does not hear the shield pitch again');
});
