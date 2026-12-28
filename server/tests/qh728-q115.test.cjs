// From server/: node --test tests/qh728-q115.test.cjs (after yarn build).
// The Tourist Trap's place among other content: whose transcript each slave plays, the cache's transforms, and shared locs
// left to their owners. The quest itself is played over real packets in tests/tourist-trap-*.test.cjs.
const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const path = require('node:path');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { CacheDefinitions } = require('../dist/game/cache/CacheDefinitions');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
const { RegionManager } = require('../dist/game/collision/RegionManager');
const { DialogueManager } = require('../dist/game/model/dialogues/DialogueManager');
const { NpcDialogue } = require('../dist/game/model/dialogues/entries/impl/NpcDialogue');
const runtime = require('../plugins/quests/QuestRuntime');
const dialogueData = require('../data/definitions/npc-dialogues.json');
const dialogueIndex = require('../data/definitions/npc-dialogue-index.json');
const core = PluginManager.getCoreApi();
const noop = () => {};
const STAGE_VERSION_ATTRIBUTE = 'the-tourist-trap:stage-version';

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  new NpcDefinitionLoader().load();
  RegionManager.init();
});

function makePlayer(username = 'tourist-test') {
  const attrs = new Map();
  const items = new Map();
  const messages = [];
  const moves = [];
  const log = [];
  const xp = [];
  const varbits = new Map();
  const skillLevels = new Map();
  const equipped = new Map();
  let failAdds = false;
  let full = false;
  let location = new core.Location(3304, 3112, 0);
  const inventory = {
    getAmount: id => items.get(id) ?? 0,
    contains: id => (items.get(id) ?? 0) > 0,
    adds: (id, amount = 1) => {
      if (failAdds) return false;
      if (!items.has(id) && inventory.getFreeSlots() <= 0) {
        inventory.full();
        return false;
      }
      items.set(id, (items.get(id) ?? 0) + amount);
      return true;
    },
    forceAdd: (_player, item) => {
      items.set(item.getId(), (items.get(item.getId()) ?? 0) + item.getAmount());
    },
    deleteNumber: (id, amount = 1) => {
      items.set(id, Math.max(0, (items.get(id) ?? 0) - amount));
      return true;
    },
    getFreeSlots: () => (full ? 0 : 28 - [...items.values()].filter(amount => amount > 0).length),
    isFull: () => full || inventory.getFreeSlots() <= 0,
    full: () => messages.push('Not enough space in your inventory.'),
    getItems: () => [],
  };
  const sender = new Proxy({}, {
    get: (_target, prop) => {
      if (prop === 'getVarbit') return id => varbits.get(id) ?? 0;
      if (prop === 'sendVarbit') {
        return (id, value) => {
          varbits.set(id, value);
          log.push(['sendVarbit', id, value]);
          return sender;
        };
      }
      return (...args) => { log.push([String(prop), ...args]); return sender; };
    },
  });
  const skills = {
    getCurrentLevel: skill => skillLevels.get(skill) ?? 99,
    addExperiences: (skill, amount) => xp.push([skill, amount]),
  };
  return {
    attrs, items, messages, moves, log, xp, varbits,
    setFull(value) { full = value; },
    setFailAdds(value) { failAdds = value; },
    equip(id, slot) { equipped.set(slot, { getId: () => id }); },
    setSkillLevel(skill, level) { skillLevels.set(skill, level); },
    setLocation(x, y, z = 0) { location = new core.Location(x, y, z); },
    getAttribute: key => attrs.get(key),
    setAttribute: (key, value) => attrs.set(key, value),
    getInventory: () => inventory,
    getEquipment: () => ({ get: slot => equipped.get(slot) ?? null }),
    getSkillManager: () => skills,
    getUsername: () => username,
    getPrivateArea: () => null,
    getPacketSender: () => sender,
    getDialogueManager: () => ({ isActive: () => false, getCurrent: () => null, startDialogues: noop, handleResume: noop, reset: noop }),
    getLocation: () => location,
    moveTo: next => { location = next; moves.push([next.getX(), next.getY(), next.getZ()]); },
    performAnimation: noop,
    sendMessage: text => messages.push(text),
    getHitpoints: () => 10,
    // False once a test is over, so the guards drop a scene it started.
    online: true,
    isRegistered() { return this.online; },
  };
}

function harness() {
  const events = {}, variants = [], conditions = [], itemOnNpc = [], itemOnObject = [], itemOnItem = [];
  const deaths = [], objectActions = new Map(), npcActions = new Map(), logins = [];
  const persistedDefaults = new Map();
  const transcripts = [];
  const testCore = { ...core };
  const api = new Proxy({
    core: testCore,
    persistAttribute: (key, value) => persistedDefaults.set(key, value),
    onNpcDialogueVariant: handler => variants.push(handler),
    onNpcDialogueCondition: handler => conditions.push(handler),
    onItemOnNpc: handler => itemOnNpc.push(handler),
    onItemOnObject: handler => itemOnObject.push(handler),
    onItemOnItem: handler => itemOnItem.push(handler),
    onNpcDeath: handler => deaths.push(handler),
    onObjectInteraction: (name, actions) => {
      if (typeof name !== 'string' || !actions) throw new Error('unexpected generic object hook');
      objectActions.set(name, actions);
    },
    onNpcInteraction: (name, actions) => {
      if (typeof name !== 'string' || !actions) throw new Error('unexpected generic npc hook');
      npcActions.set(name, actions);
    },
    onPlayerLogin: handler => logins.push(handler),
    onCustomEvent: (key, handler) => (events[key] ??= []).push(handler),
    emitCustomEvent: (key, event) => (events[key] ?? []).forEach(handler => handler(event)),
  }, { get: (target, key) => target[key] ?? noop });
  const startTranscript = runtime.startTranscript;
  runtime.startTranscript = (_api, player, npcId, page, variant) => {
    transcripts.push({ player, npcId, page, variant });
    return true;
  };
  try {
    require('../plugins/quests/quests/TouristTrap.Quest')(api);
  } finally {
    runtime.startTranscript = startTranscript;
  }
  const quest = runtime.getRegisteredQuests().find(entry => entry.key === 'the_tourist_trap');
  return { events, variants, conditions, itemOnNpc, itemOnObject, itemOnItem, deaths, objectActions, npcActions, logins, persistedDefaults, transcripts, quest };
}

function action(h, event) {
  h.events['npc-dialogue:action'].forEach(handler => handler(event));
  return event;
}

function stage(h, p) {
  return h.quest.getStage(p);
}

/** A varbit the plugin never had to change still reads as 0. */
function varbit(p, id) {
  return p.varbits.get(id) ?? 0;
}

function seedStage(h, p, value) {
  p.setAttribute('quest.the_tourist_trap.stage', value);
  p.setAttribute(STAGE_VERSION_ATTRIBUTE, 2);
}

function runRegisteredTranscript(h, player, npcId) {
  const events = {};
  const npcApi = new Proxy({
    core,
    onAnyNpcInteraction: noop,
    onCustomEvent: (name, handler) => (events[name] ??= []).push(handler),
    emitCustomEvent: (name, event) => (events[name] ?? []).forEach(handler => handler(event)),
  }, { get: (target, key) => target[key] ?? noop });
  require('../plugins/npcs/NpcDialogues.plugin').register(npcApi);
  const hooks = PluginManager.npcDialogueVariantHooks;
  const before = hooks.length;
  hooks.push({ pluginName: 'qh728-q115-runner', handler: h.variants.at(-1) });
  try {
    const manager = new DialogueManager(player);
    player.getDialogueManager = () => manager;
    const request = { player, npcId, handled: false };
    events['npc-dialogue:start'].forEach(handler => handler(request));
    assert.equal(request.handled, true, `the runner resolves a transcript for ${npcId}`);
    return manager.getCurrent();
  } finally {
    hooks.length = before;
  }
}

test('the selector binds male slaves to the quest page and female slaves to their canonical page', () => {
  const h = harness();
  const p = makePlayer();
  const selector = h.variants.at(-1);
  const maleIds = [core.NpcIdentifiers.MALE_SLAVE, core.NpcIdentifiers.MALE_SLAVE_2, core.NpcIdentifiers.MALE_SLAVE_3];
  const femaleIds = [core.NpcIdentifiers.FEMALE_SLAVE, core.NpcIdentifiers.FEMALE_SLAVE_2, core.NpcIdentifiers.FEMALE_SLAVE_3];

  for (const npcId of maleIds) {
    const variant = selector({ player: p, npcId });
    assert.equal(variant, 'inside-the-camp-talking-to-male-slave-by-the-mine-door-entrance', `male ${npcId} at stage 0`);
    assert.ok(dialogueData['The Tourist Trap'].variants[variant], `male ${npcId} uses the quest page`);
  }
  for (const npcId of femaleIds) {
    const choice = selector({ player: p, npcId });
    assert.deepEqual(choice, { page: 'Female slave', variant: 'overhead-dialogue-when-spoken-to' }, `female ${npcId} at stage 0`);
    assert.ok(dialogueData['Female slave'].variants[choice.variant], `female ${npcId} uses the female page`);
    assert.ok(dialogueIndex[String(npcId)].some(entry => entry.page === 'Transcript:Female slave'));
    assert.equal(dialogueData['Female slave'].variants[choice.variant][0].npc,
      "Hey leave me alone, can't you see that I'm busy?");
  }

  seedStage(h, p, 8);
  assert.deepEqual(selector({ player: p, npcId: core.NpcIdentifiers.FEMALE_SLAVE_2 }),
    { page: 'Female slave', variant: 'overhead-dialogue-when-spoken-to' }, 'female slave at the neighbouring stage');
  p.items.set(core.ItemIdentifiers.DESERT_SHIRT, 1);
  p.items.set(core.ItemIdentifiers.DESERT_ROBE, 1);
  p.items.set(core.ItemIdentifiers.DESERT_BOOTS, 1);
  assert.equal(selector({ player: p, npcId: core.NpcIdentifiers.MALE_SLAVE_2 }),
    'inside-the-camp-talking-to-the-male-slave-after-he-offers-to-trade', 'male slave at the neighbouring stage');
});

test('the registered runner plays the female overhead transcript rather than the male quest page', () => {
  const h = harness();
  const female = makePlayer('tourist-female');
  const femaleCurrent = runRegisteredTranscript(h, female, core.NpcIdentifiers.FEMALE_SLAVE_2);
  assert.ok(!(femaleCurrent instanceof NpcDialogue), 'female slave does not start the male slave conversation');

  const male = makePlayer('tourist-male');
  const maleCurrent = runRegisteredTranscript(h, male, core.NpcIdentifiers.MALE_SLAVE_2);
  assert.ok(maleCurrent instanceof NpcDialogue, 'male slave starts a spoken line');
  assert.match(maleCurrent.getText(), /You look like a new 'recruit'/, 'male slave uses the quest transcript');
});

test('the cache transforms the quest NPCs and locs by the varbits the plugin sets', () => {
  // The cache keeps the tourist trap's characters as transform parents; the
  // real model, name and options only appear with the matching varbit.
  const barrel = CacheDefinitions.getObject(18963);
  assert.equal(barrel.transformVarbit, 2808);
  assert.deepEqual(barrel.transforms, [-1, 18962, -1], 'the winch-side barrel turns into Ana\'s barrel');
  const cart = CacheDefinitions.getObject(2682);
  assert.equal(cart.transformVarbit, 2809);
  assert.deepEqual(cart.transforms, [18958, 18959, -1], 'the flatback cart turns into the wooden cart');
  const slave = CacheDefinitions.getNpc(6232);
  assert.equal(slave.transformVarbit, 2803);
  assert.deepEqual(slave.transforms, [4632, 4633, -1], 'the camp slave becomes the escaping slave');
  const irena = CacheDefinitions.getNpc(6233);
  assert.equal(irena.transformVarbit, 2807);
  assert.deepEqual(irena.transforms, [4640, -1]);
  assert.equal(CacheDefinitions.getNpc(4636).transformVarbit, 19501);
  assert.deepEqual(CacheDefinitions.getNpc(4636).transforms, [15049, -1], 'the camp captain is Captain Siad');
  assert.equal(CacheDefinitions.getNpc(4633).name, 'Escaping slave');
});

test('the escaping slave owns his own transcript and turns back into a male slave', () => {
  const h = harness();
  const p = makePlayer();
  const selector = h.variants.at(-1);
  seedStage(h, p, 8);
  h.logins.forEach(handler => handler({ player: p }));
  assert.equal(varbit(p, 2803), 1, 'the traded slave is the escaping slave');

  const variant = selector({ player: p, npcId: core.NpcIdentifiers.ESCAPING_SLAVE });
  assert.equal(variant, 'inside-the-camp-talking-to-the-escaping-slave');
  assert.ok(dialogueData['The Tourist Trap'].variants[variant]);
  assert.ok(dialogueIndex[String(core.NpcIdentifiers.ESCAPING_SLAVE)]
    .some(entry => entry.page === 'Transcript:The Tourist Trap' && entry.variants.includes(variant)));

  action(h, { player: p, npcId: core.NpcIdentifiers.ESCAPING_SLAVE, stepId: 'nxSDg3' });
  assert.equal(varbit(p, 2803), 0, 'the caught escaping slave turns back into a male slave');
});

test('Tourist Trap registered before Tribal Totem releases the real mansion chest to its owner', () => {
  RegionManager.loadMapFiles(2638, 3324, false);
  const anchor = new core.Location(2638, 3324, 1);
  const closed = core.MapObjects.get(2709, anchor, null);
  assert.ok(closed, 'the real map supplies the mansion chest');
  assert.equal(closed.getDefinition().getName(), 'Chest');
  const arrays = ['objectInteractionHooks', 'npcDialogueVariantHooks', 'npcDialogueConditionHooks',
    'npcInteractionHooks', 'npcDeathHooks', 'itemOnNpcHooks', 'itemOnObjectHooks',
    'itemOnItemHooks', 'itemActionHooks', 'loginHooks', 'logoutHooks', 'interfaceActionClickHooks'];
  const saved = Object.fromEntries([...arrays, 'objectHooksByName', 'objectHooksById',
    'customEventHooks', 'nextObjectHookOrder'].map(key => [key, PluginManager[key]]));
  for (const key of arrays) PluginManager[key] = [];
  for (const key of ['objectHooksByName', 'objectHooksById', 'customEventHooks']) PluginManager[key] = new Map();
  PluginManager.nextObjectHookOrder = 0;
  try {
    require('../plugins/quests/quests/TouristTrap.Quest')(PluginManager.createApi('q115-real-owner'));
    require('../plugins/quests/quests/TribalTotem.Quest')(PluginManager.createApi('q118-real-owner'));
    const tribal = runtime.getRegisteredQuests().findLast(entry => entry.key === 'tribal_totem');
    const player = makePlayer('shared-chest-owner');
    player.setLocation(2639, 3324, 1);
    player.getMovementQueue = () => ({ didMovePreviousCycle: () => false }); // already beside the chest
    tribal.setStage(player, 4);
    const dispatch = (object, option) => {
      const definition = object.getDefinition();
      const clickType = definition.getInteractions().indexOf(option) + 1;
      assert.ok(clickType > 0, `${option} is an actual cache action`);
      return PluginManager.emitObjectInteraction({ player, object, objectId: object.getId(), definition,
        location: { x: 2638, y: 3324, z: 1 }, clickType, option: option.toLowerCase(), handled: false });
    };
    // The lid lifts, and shuts again after a search, a few ticks after the click.
    const ticks = () => { for (let i = 0; i < 3; i++) core.TaskManager.process(); };
    assert.equal(dispatch(closed, 'Open'), true);
    ticks();
    const opened = core.MapObjects.get(2710, anchor, null);
    assert.ok(opened, 'the later owning quest replaces2709 with actual open2710');
    assert.equal(core.MapObjects.get(2709, anchor, null), null);
    assert.equal(dispatch(opened, 'Search'), true);
    assert.equal(player.items.get(core.ItemIdentifiers.TOTEM), 1);
    ticks();
    dispatch(opened, 'Search');
    assert.equal(player.items.get(core.ItemIdentifiers.TOTEM), 1, 'normal repeat search never duplicates');

    const laterOwner = [];
    PluginManager.createApi('later-shared-owner').onObjectInteraction(event => {
      laterOwner.push(event.objectId); event.handled = true;
    });
    // Other real cache siblings exercise the same named-handler ownership rule.
    for (const [id, name, option] of [[37, 'Gate', 'Open'], [155, 'Bookcase', 'Search'],
      [255, 'Winch', 'Operate'], [1994, 'Chest', 'Open'], [2530, 'Barrel', 'Search'],
      [2668, 'Winch bucket', 'Use']]) {
      const other = new core.GameObject(id, new core.Location(0, 0, 0), 10, 0, null);
      const definition = other.getDefinition();
      assert.equal(definition.getName(), name);
      const clickType = definition.getInteractions().indexOf(option) + 1;
      assert.ok(clickType > 0);
      const before = laterOwner.length;
      PluginManager.emitObjectInteraction({ player, object: other, objectId: id, definition,
        location: { x: 0, y: 0, z: 0 }, clickType, option: option.toLowerCase(), handled: false });
      assert.equal(laterOwner.length, before + 1, `${name} ${id} reaches its later owner`);
    }

  } finally {
    const opened = core.MapObjects.get(2710, anchor, null);
    if (opened) core.ObjectManager.deregister(opened, true);
    if (!core.MapObjects.get(2709, anchor, null)) {
      core.ObjectManager.register(new core.GameObject(2709, anchor, closed.getType(), closed.getFace(), null), true);
    }
    Object.assign(PluginManager, saved);
  }
});

test('captain combat kickoff ignores other actions, actors, missing NPCs and an unstarted quest', () => {
  const h=harness(),p=makePlayer();
  const npc={isRegistered:()=>true,getCombat:()=>({attack:()=>assert.fail('must not attack')})};
  seedStage(h,p,1);
  for(const event of [
    {npcId:core.NpcIdentifiers.MERCENARY_CAPTAIN,npc,stepId:'another-action'},
    {npcId:core.NpcIdentifiers.IRENA,npc,stepId:'elFnbt'},
    {npcId:core.NpcIdentifiers.MERCENARY_CAPTAIN,stepId:'elFnbt'},
    {npcId:core.NpcIdentifiers.MERCENARY_CAPTAIN,npc:{isRegistered:()=>false},stepId:'elFnbt'},
  ])assert.notEqual(action(h,{player:p,...event}).handled,true);
  seedStage(h,p,0);
  assert.notEqual(action(h,{player:p,npcId:core.NpcIdentifiers.MERCENARY_CAPTAIN,npc,stepId:'elFnbt'}).handled,true);
  assert.equal(stage(h,p),0);
});

test('captain key auto-collection ignores other actors and an unstarted quest', () => {
  const h=harness(),p=makePlayer();
  for(const [npcId,currentStage] of [[core.NpcIdentifiers.IRENA,1],[core.NpcIdentifiers.MERCENARY_CAPTAIN,0]]) {
    seedStage(h,p,currentStage);
    const context={handledItemIds:new Set()};
    for(const fn of h.events['npc-drops:context']??[])fn({player:p,npcId,context});
    assert.equal(p.items.get(core.ItemIdentifiers.METAL_KEY)??0,0);
    assert.equal(context.handledItemIds.has(core.ItemIdentifiers.METAL_KEY),false);
  }
});
