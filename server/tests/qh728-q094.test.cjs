// From server/: node --test tests/qh728-q094.test.cjs (after yarn build).
// Focused Recipe for Disaster contracts: fresh start through the banquet opening,
// all eight rescue hand-ins, the Culinaromancer finale, and the scoped fixes for
// the Amik token drop, Wise Old Man ownership, goblin slop recovery, the Awowogei
// snake pit, and Traiborn's lost-ingredient recovery.
const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const path = require('node:path');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
const { RegionManager } = require('../dist/game/collision/RegionManager');
const runtime = require('../plugins/quests/QuestRuntime');
const core = PluginManager.getCoreApi();
const noop = () => {};

// Register only the quests this audit reads instead of the whole Quests.plugin
// list, so an unrelated in-flight quest source cannot make this scoped test fail.
const TEST_QUEST_MODULES = [
  'RecipeForDisaster',
  'CooksAssistant', 'FishingContest', 'GoblinDiplomacy', 'BigChompyBirdHunting',
  'Biohazard', 'DemonSlayer', 'MurderMystery', 'NatureSpirit', 'WitchsHouse',
  'GertrudesCat', 'ShadowOfTheStorm', 'MonkeyMadnessI', 'FamilyCrest', 'HeroesQuest',
  'LostCity', 'MerlinsCrystal', 'ShieldOfArrav', 'DragonSlayer', 'ShiloVillage',
  'JunglePotion', 'DruidicRitual', 'UndergroundPass', 'PlagueCity', 'WaterfallQuest',
  'DesertTreasureI', 'HorrorFromTheDeep', 'LegendsQuest', 'OneSmallFavour',
];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  new NpcDefinitionLoader().load();
  RegionManager.init();
});

/** What a real sender's getVarbit answers: the last value sent, else 0. */
const varbitReader = (log) => (id) =>
  log.findLast(([method, varbitId]) => method === 'sendVarbit' && varbitId === id)?.[2] ?? 0;

function makePlayer() {
  const attrs = new Map();
  const items = new Map();
  const equipment = new Map();
  const messages = [];
  const moves = [];
  const xp = new Map();
  const log = [];
  let full = false;
  let location = new core.Location(3209, 3215, 0);
  let area = null;
  const inventory = {
    getAmount: id => items.get(id) ?? 0,
    contains: id => (items.get(id) ?? 0) > 0,
    adds: (id, amount = 1) => {
      if (!items.has(id) && inventory.getFreeSlots() <= 0) {
        messages.push('Not enough space in your inventory.');
        return false;
      }
      items.set(id, (items.get(id) ?? 0) + amount);
      return true;
    },
    deleteNumber: (id, amount = 1) => {
      items.set(id, Math.max(0, (items.get(id) ?? 0) - amount));
      return true;
    },
    getFreeSlots: () => (full ? 0 : 28 - [...items.values()].filter(amount => amount > 0).length),
    isFull: () => full || inventory.getFreeSlots() <= 0,
    // Slots stand for item ids here: a slot swap moves one of the old id to the new one.
    getSlotForItemId: id => ((items.get(id) ?? 0) > 0 ? id : -1),
    setItem: (slot, item) => {
      if (slot >= 0) items.set(slot, Math.max(0, (items.get(slot) ?? 0) - 1));
      if (item.getId() >= 0) items.set(item.getId(), (items.get(item.getId()) ?? 0) + 1);
      return inventory;
    },
    refreshItems: () => inventory,
    getItems: () => [...items.entries()].filter(([, amount]) => amount > 0)
      .map(([id, amount]) => ({ getId: () => id, getAmount: () => amount, getDefinition: () => ({ getWeight: () => 0 }) })),
  };
  const sender = new Proxy({ getVarbit: varbitReader(log) }, { get: (target, prop) => target[prop] ?? ((...args) => { log.push([String(prop), ...args]); return sender; }) });
  const skillManager = {
    getCurrentLevel: skill => xp.get(`level:${skill}`) ?? 99,
    getMaxLevel: skill => xp.get(`level:${skill}`) ?? 99,
    getExperience: skill => xp.get(`xp:${skill}`) ?? 0,
    addExperience: (skill, amount) => xp.set(`xp:${skill}`, (xp.get(`xp:${skill}`) ?? 0) + amount),
    addExperiences: (skill, amount) => xp.set(`xp:${skill}`, (xp.get(`xp:${skill}`) ?? 0) + amount),
    setCurrentLevelCombat: (skill, value) => xp.set(`level:${skill}`, value),
  };
  return {
    attrs, items, equipment, messages, moves, log, xp,
    setFull(value) { full = value; },
    setLocation(x, y, z = 0) { location = new core.Location(x, y, z); },
    getAttribute: key => attrs.get(key),
    setAttribute: (key, value) => attrs.set(key, value),
    getInventory: () => inventory,
    getBanks: () => [],
    getEquipment: () => ({ getAmount: id => ([...equipment.values()].includes(id) ? 1 : 0), get: slot => {
      const id = equipment.get(slot);
      return id === undefined ? null : { getId: () => id };
    } }),
    getSkillManager: () => skillManager,
    getUsername: () => 'rfd-test', getDisplayName: () => 'rfd-test',
    getPrivateArea: () => null,
    getPacketSender: () => sender,
    getDialogueManager: () => ({ isActive: () => false, getCurrent: () => null, startDialogues: noop, handleResume: noop, reset: noop }),
    getLocation: () => location,
    getArea: () => area,
    setArea: next => { area = next; },
    getPrayerActive: () => [],
    getAsPlayer() { return this; },
    moveTo: next => { location = next; moves.push([next.getX(), next.getY(), next.getZ()]); },
    performAnimation: noop,
    sendMessage: text => messages.push(text),
    setRunEnergy: noop,
    setSpecialPercentage: noop,
    isRegistered: () => true,
    isPlayer: () => true,
  };
}

function harness() {
  const events = {}, variants = [], conditions = [], npcInteraction = [];
  const itemOnItem = [], itemOnNpc = [], itemOnObject = [];
  const objectInteraction = [], npcDeath = [], custom = {}, buttons = [], beforeObject = [];
  const spawned = [], ground = [], transcripts = [], transcriptCalls = [];
  const groundPickup = [], itemActions = [];
  const coreApi = Object.create(core);
  Object.defineProperty(coreApi, 'Boundary', { value: class Boundary {
    constructor(...values) { this.values = values; }
  } });
  Object.defineProperty(coreApi, 'PrivateArea', { value: class PrivateArea {
    constructor(boundaries) { this.boundaries = boundaries; this.members = new Set(); this.destroyed = false; }
    enter(mobile) { this.members.add(mobile); mobile.setArea?.(this); }
    leave(mobile) { this.members.delete(mobile); mobile.setArea?.(null); if (!this.members.size) this.destroyed = true; }
    hasMember(mobile) { return this.members.has(mobile); }
    isDestroyed() { return this.destroyed; }
    getTemplateObjects() { return []; }
  } });
  Object.defineProperty(coreApi, 'ItemOnGroundManager', { value: class extends core.ItemOnGroundManager {
    static registerLocation(player, item, position) {
      const floorItem = super.registerLocation(player, item, position);
      ground.push([player, item, position, floorItem]);
      return floorItem;
    }
  } });
  Object.defineProperty(coreApi, 'PrayerHandler', { value: { deactivatePrayers: noop } });
  const api = new Proxy({
    core: coreApi,
    persistAttribute: noop,
    onNpcDialogueVariant: handler => variants.push(handler),
    onNpcDialogueCondition: handler => conditions.push(handler),
    onItemOnItem: handler => itemOnItem.push(handler),
    onItemOnNpc: handler => itemOnNpc.push(handler),
    onItemOnObject: handler => itemOnObject.push(handler),
    onObjectInteraction: (...args) => objectInteraction.push(args),
    onNpcInteraction: (...args) => npcInteraction.push(args),
    onNpcDeath: handler => npcDeath.push(handler),
    onInterfaceActionClick: handler => buttons.push(handler),
    onBeforeObjectInteraction: handler => beforeObject.push(handler),
    onGroundItemPickup: handler => groundPickup.push(handler),
    onItemAction: (name, actions) => itemActions.push([name, actions]),
    onPlayerLogin: noop,
    onPlayerLogout: noop,
    onCustomEvent: (key, handler) => (custom[key] ??= []).push(handler),
    emitCustomEvent: (key, event) => (custom[key] ??= []).forEach(handler => handler(event)),
    sendMultiChatboxPrompt: (player, title, ...pairs) => {
      player.prompt = { title, options: pairs.filter((_, index) => index % 2 === 0), pairs };
      return true;
    },
    spawnNpc: definition => {
      let area = null;
      let transform = definition.id;
      const npc = {
        definition,
        getId: () => transform,
        getLocation: () => new coreApi.Location(definition.x ?? 1900, definition.y ?? 5355, definition.z ?? 0),
        getArea: () => area,
        setArea: next => { area = next; },
        setNpcTransformationId: id => { transform = id; },
        getCombat: () => ({ getLastAttack: () => ({ reset: noop }) }),
        getSize: () => 1,
        isNpc: () => true,
        isRegistered: () => true,
      };
      spawned.push(npc);
      return npc;
    },
    getItemOnGroundManager: () => ({ register: (...args) => ground.push(args) }),
  }, { get: (target, key) => target[key] ?? noop });
  const originalStartTranscript = runtime.startTranscript;
  runtime.startTranscript = (...args) => {
    transcriptCalls.push(args);
    transcripts.push(args.slice(3, 5));
    return true;
  };
  for (const moduleName of TEST_QUEST_MODULES) {
    require(`../plugins/quests/quests/${moduleName}.Quest`)(api);
  }
  const quest = runtime.getRegisteredQuests().findLast(entry => entry.key === 'recipe_for_disaster');
  return { api, core: coreApi, quest, events, variants, conditions, npcInteraction,
    itemOnItem, itemOnNpc, itemOnObject, objectInteraction, npcDeath, custom, spawned, ground, buttons, beforeObject,
    groundPickup, itemActions, transcripts, transcriptCalls, realStartTranscript: originalStartTranscript,
    restoreTranscripts: () => {
      runtime.startTranscript = originalStartTranscript;
      for (const [, , , floorItem] of ground) {
        const index = core.World.getItems().indexOf(floorItem);
        if (index !== -1) core.World.getItems().splice(index, 1);
      }
    } };
}

function completeQuest(h, player, key) {
  const entry = runtime.getRegisteredQuests().findLast(quest => quest.key === key);
  assert.ok(entry, `missing prerequisite quest ${key}`);
  entry.setStage(player, entry.completionValue);
}

function custom(h, name) {
  return h.custom[name] ?? [];
}

function findStepById(steps, id, found = []) {
  for (const step of steps ?? []) {
    if (!step || typeof step !== 'object') continue;
    if (step.id === id) found.push(step);
    findStepById(step.steps, id, found);
    for (const option of step.options ?? []) findStepById(option.steps, id, found);
  }
  return found;
}

function importedVariant(h, page, variant) {
  return runtime.loadTranscripts(h.api)[page].variants[variant];
}

function importedConditionText(h, page, variant, stepId) {
  const node = findStepById(importedVariant(h, page, variant), stepId)[0];
  assert.ok(node, `${page}/${variant} condition ${stepId}`);
  return node.text;
}

function assertLatestVarbit(player, id, expected, message = '') {
  const writes = player.log.filter(([method, varbitId]) => method === 'sendVarbit' && varbitId === id);
  assert.ok(writes.length, `varbit ${id} was sent`);
  assert.equal(writes.at(-1)[2], expected, message || `varbit ${id}`);
}

// Registers real quest sources into the real PluginManager NPC-interaction hooks,
// matching production registration order. Only NPC hooks are needed for the
// Rantz ownership regression.
function registerRealNpcHooks(names) {
  const beforeInteraction = PluginManager.npcInteractionHooks.length;
  const beforeVariant = PluginManager.npcDialogueVariantHooks.length;
  const api = new Proxy({ core }, { get(target, key) {
    if (key in target) return target[key];
    if (key === 'persistAttribute') return noop;
    if (key === 'onNpcDialogueVariant') return handler => PluginManager.npcDialogueVariantHooks.push({ pluginName: 'qh728-q094', handler });
    if (key === 'onNpcInteraction') return (...args) => {
      const [name, actions] = args;
      if (typeof name === 'function') {
        PluginManager.npcInteractionHooks.push({ pluginName: 'qh728-q094', handler: name });
        return;
      }
      for (const [action, handler] of Object.entries(actions ?? {})) {
        PluginManager.npcInteractionHooks.push({ pluginName: 'qh728-q094', handler: event => {
          if (event.handled || event.definition?.getName?.() !== name) return;
          if (event.definition.getActions?.()[event.clickType - 1] !== action) return;
          if (handler(event) !== false) event.handled = true;
        } });
      }
    };
    if (key === 'spawnNpc') return definition => ({ definition, getId: () => definition.id, isRegistered: () => true });
    return () => noop;
  } });
  for (const name of names) require(`../plugins/quests/quests/${name}.Quest`)(api);
  return { cleanup() {
    PluginManager.npcInteractionHooks.length = beforeInteraction;
    PluginManager.npcDialogueVariantHooks.length = beforeVariant;
  } };
}

function dialoguePlayer() {
  const { DialogueManager } = require('../dist/game/model/dialogues/DialogueManager');
  const p = makePlayer();
  p.manager = new DialogueManager(p);
  p.getDialogueManager = () => p.manager;
  const packet = new Proxy({
    getVarbit: varbitReader(p.log),
    sendInterfaceRemoval() { p.manager.reset(); p.prompt = null; return packet; },
  }, { get: (target, key) => target[key] ?? ((...args) => { p.log.push([String(key), ...args]); return packet; }) });
  p.getPacketSender = () => packet;
  return p;
}

function withHarnessConditions(h, fn) {
  const original = PluginManager.emitNpcDialogueCondition;
  PluginManager.emitNpcDialogueCondition = event => {
    for (const handler of h.conditions) {
      const answer = handler(event);
      if (typeof answer === 'boolean') return answer;
    }
    return null;
  };
  try {
    return fn();
  } finally {
    PluginManager.emitNpcDialogueCondition = original;
  }
}

/** Inspecting a frozen guest: Aris's rescue conversation for that guest. */
function arisInspect(h, page, variant) {
  return (event) => {
    runtime.startTranscript(h.api, event.player, event.npcId, page, variant);
    event.handled = true;
    return true;
  };
}

function runRegisteredTranscript(h, player, npcId, handler, choice = 'Ask about helping the Lumbridge Guide.') {
  const choices = Array.isArray(choice) ? choice : [choice];
  const texts = [];
  runtime.startTranscript = (...args) => {
    h.transcriptCalls.push(args);
    return h.realStartTranscript(...args);
  };
  const event = { player, npcId, clickType: 1, definition: { getActions: () => ['Talk-to'] }, handled: false };
  withHarnessConditions(h, () => {
    // Entry conditions are evaluated when the transcript starts, before the first advance.
    assert.equal(handler(event), true);
    assert.equal(event.handled, true);
    for (let step = 0; step < 300 && (player.manager.getCurrent() || player.prompt); step++) {
      if (player.prompt) {
        const prompt = player.prompt;
        const wanted = typeof choice === 'function' ? choice(prompt.options, texts)
          : choices.find(option => prompt.options.includes(option));
        assert.ok(wanted, `missing choice ${choices.join(' / ')} in ${JSON.stringify(prompt.options)} after ${JSON.stringify(texts)}`);
        const index = prompt.options.indexOf(wanted);
        player.prompt = null;
        prompt.pairs[index * 2 + 1]();
        continue;
      }
      const current = player.manager.getCurrent();
      const text = current?.getText?.();
      if (text) texts.push(text);
      player.manager.advance();
    }
  });
  return texts;
}

function runImportedVariant(h, player, npcId, page, variant, choices = []) {
  const handler = event => {
    assert.equal(runtime.startTranscript(h.api, event.player, npcId, page, variant), true,
      `imported transcript exists: ${page}/${variant}`);
    event.handled = true;
    return true;
  };
  return runRegisteredTranscript(h, player, npcId, handler, choices);
}

test('fresh stage 0 starts, makes the dirty blast and opens the banquet', () => {
  const h = harness();
  try {
    const p = makePlayer();
    completeQuest(h, p, 'cooks_assistant');
    assert.deepEqual(h.variants.find(handler => handler.name === 'selectVariant')({ player: p, npcId: core.NpcIdentifiers.COOK,
      pages: [{ page: "Recipe for Disaster/Another Cook's Quest" }] }),
    { page: "Recipe for Disaster/Another Cook's Quest", variant: 'starting-out' });

    custom(h, 'npc-dialogue:hook').forEach(handler => handler({ player: p, npcId: core.NpcIdentifiers.COOK,
      hook: 'quest:recipe-for-disaster:start' }));
    assert.equal(h.quest.getStage(p), 0, '"Yes." alone does not start it yet');
    const coinsLine = { player: p, npcId: core.NpcIdentifiers.COOK,
      text: 'I have given you 100 coins to cover any expenses you may incur, feel free to keep the change.' };
    custom(h, 'npc-dialogue:line').forEach(handler => handler(coinsLine));
    assert.equal(h.quest.getStage(p), 0, 'nothing until the 100-coins line shows');
    coinsLine.before();
    assert.equal(h.quest.getStage(p), 1);
    assert.match(p.messages.at(-1) ?? '', /^You've started a new quest: <col=[0-9a-f]+>Recipe for Disaster<\/col>$/,
      'the start message (RFD-Start capture tick 218)');
    assert.equal(p.items.get(core.ItemIdentifiers.COINS), 100);

    p.items.set(core.ItemIdentifiers.FRUIT_BLAST, 1);
    p.items.set(core.ItemIdentifiers.ASHES, 1);
    const dirty = { player: p, stepId: 'kMq9sJ', action: 'receive', handled: false };
    custom(h, 'npc-dialogue:action').forEach(handler => handler(dirty));
    assert.equal(dirty.handled, true);
    assert.equal(p.items.get(core.ItemIdentifiers.FRUIT_BLAST) ?? 0, 0);
    assert.equal(p.items.get(core.ItemIdentifiers.ASHES) ?? 0, 0);
    assert.equal(p.items.get(core.ItemIdentifiers.DIRTY_BLAST), 1);

    for (const id of [core.ItemIdentifiers.EYE_OF_NEWT, core.ItemIdentifiers.GREENMANS_ALE,
      core.ItemIdentifiers.ROTTEN_TOMATO, core.ItemIdentifiers.DIRTY_BLAST]) p.items.set(id, 1);
    const opening = { player: p, stepId: '5j7eiW', handled: false };
    custom(h, 'npc-dialogue:action').forEach(handler => handler(opening));
    assert.equal(h.quest.getStage(p), 4);
    assert.equal(p.attrs.get('quest.points'), 1);
    for (const id of [core.ItemIdentifiers.EYE_OF_NEWT, core.ItemIdentifiers.GREENMANS_ALE,
      core.ItemIdentifiers.ROTTEN_TOMATO, core.ItemIdentifiers.DIRTY_BLAST]) assert.equal(p.items.get(id) ?? 0, 0);
  } finally {
    h.restoreTranscripts();
  }
});

test('fresh RFD replay sends the incomplete main varbit value', () => {
  const h = harness();
  try {
    const p = makePlayer();
    runtime.sendQuestVarps({ player: p });
    assert.ok(p.log.some(([method, id, value]) => method === 'sendVarbit' && id === 1850 && value === 0),
      'fresh stage zero must not appear as completed to Quest Helper');
  } finally {
    h.restoreTranscripts();
  }
});

test('Mountain Dwarf QH milestones follow canonical accepted dialogue and replay', () => {
  const h = harness();
  try {
    const p = dialoguePlayer();
    h.quest.setStage(p, 4);
    completeQuest(h, p, 'fishing_contest');
    const sync = custom(h, 'player:bootstrap-complete').find(handler => handler.name === 'syncQuestState'
      && handler.toString().includes('syncRescueQuestVarbits'));
    assert.ok(sync);
    sync({ player: p });
    assertLatestVarbit(p, 1892, 0);

    const aris = arisInspect(h, 'Recipe for Disaster/Freeing the Mountain Dwarf', 'starting-out-inspecting-the-dwarf');
    const arisLines = runRegisteredTranscript(h, p, core.NpcIdentifiers.ARIS_3, aris, 'none');
    assert.ok(arisLines.some(text => text.includes('His fondness for rock cakes could prove key in')),
      JSON.stringify(arisLines));
    assertLatestVarbit(p, 1892, 10);

    p.items.set(core.ItemIdentifiers.CHOCOLATE_BAR, 1);
    p.items.set(core.ItemIdentifiers.COINS, 50);
    const dwarfTalk = h.npcInteraction.find(([target]) => typeof target === 'function'
      && target.name === 'handleDwarfNpc')?.[0];
    assert.ok(dwarfTalk);
    runRegisteredTranscript(h, p, core.NpcIdentifiers.EMILY, dwarfTalk, [
      'What can you tell me about dwarves and ale?',
      'I could offer you some in return, how about 100 gold?',
      'Sorry, that chocolate is mine.',
      'Goodbye.',
    ]);
    assertLatestVarbit(p, 1892, 10, 'declining bartender barter leaves its milestone unchanged');
    assert.equal(p.items.get(core.ItemIdentifiers.CHOCOLATE_BAR), 1);
    assert.equal(p.items.get(core.ItemIdentifiers.COINS), 50);
    h.api.emitCustomEvent('npc-dialogue:line', { player: p, npcId: core.NpcIdentifiers.EMILY,
      text: 'Mmmmm... the secret is in the gold. Drop a gold coin into asgarnian ale and you\'ll get this weird golden ale that the dwarves seem to love, I think they\'re genetically attracted to gold.' });
    // RFD-MountainDwarf tick 464: the barmaid's secret is hundred_dwarf_beer alone; the stage waits for Rohak.
    assertLatestVarbit(p, 1892, 10);
    assertLatestVarbit(p, 1891, 1);
    assertLatestVarbit(p, 1890, 0);
    const delusional = { player: p, npcId: 6254,
      text: 'You\'re delusional. Never would old Rohak give away his special recipe, not for all the golden nectar from the Rising Sun!' };
    h.api.emitCustomEvent('npc-dialogue:line', delusional);
    assertLatestVarbit(p, 1892, 10, 'not before the line shows');
    delusional.before();
    // Tick 839: stage 20 and Rohak's name (multi_dad 1) with his first refusal.
    assertLatestVarbit(p, 1892, 20);
    assertLatestVarbit(p, 1890, 1);

    p.setAttribute('recipe-for-disaster:dwarf-state', 16 | 0x100 | 4);
    const rohakEvent = { player: p, npcId: core.NpcIdentifiers.ROHAK, clickType: 1,
      definition: { getActions: () => ['Talk-to'] }, handled: false };
    // Selecting Rohak's conversation alone cannot advance the helper before its canonical price line.
    const originalStartTranscript = runtime.startTranscript;
    runtime.startTranscript = () => true;
    assert.equal(dwarfTalk(rohakEvent), true);
    runtime.startTranscript = originalStartTranscript;
    assertLatestVarbit(p, 1892, 20);

    runRegisteredTranscript(h, p, core.NpcIdentifiers.ROHAK, dwarfTalk);
    assertLatestVarbit(p, 1892, 30);
    p.items.set(core.ItemIdentifiers.COINS, 100);
    runRegisteredTranscript(h, p, core.NpcIdentifiers.ROHAK, dwarfTalk);
    assertLatestVarbit(p, 1892, 40);

    const action = custom(h, 'npc-dialogue:action').find(handler => handler.name === 'handleAction');
    assertLatestVarbit(p, 1890, 1, 'paying alone does not sit Rohak down: his next sobering step does (tick 1089)');
    const wpCexm = { player: p, npcId: core.NpcIdentifiers.ROHAK, stepId: 'wpCexm', handled: false,
      pages: [{ page: 'Recipe for Disaster/Freeing the Mountain Dwarf' }] };
    action(wpCexm);
    assertLatestVarbit(p, 1892, 50);
    // Tick 1129: the hot cake is put on Rohak's table, with a game message and a statement box.
    assert.ok(h.ground.some(([, item, position]) => item.getId() === core.ItemIdentifiers.DWARVEN_ROCK_CAKE
      && position.getX() === 2867 && position.getY() === 9875), 'hot cake on the table');
    assert.equal(p.items.get(core.ItemIdentifiers.DWARVEN_ROCK_CAKE) ?? 0, 0, 'not into the pack');
    assert.ok(p.messages.includes('Rohak places the cake on the table.'));
    assert.equal(wpCexm.box?.statement, true);
    p.items.set(core.ItemIdentifiers.DWARVEN_ROCK_CAKE_2, 1);
    const handIn = h.itemOnNpc.find(handler => handler.name === 'rescueByItem');
    handIn({ player: p, npcId: core.NpcIdentifiers.MOUNTAIN_DWARF,
      itemId: core.ItemIdentifiers.DWARVEN_ROCK_CAKE_2, handled: false });
    assertLatestVarbit(p, 1892, 60);
    assertLatestVarbit(p, 1858, 0, '100dwarfvisible clears with the rescue');
    assertLatestVarbit(p, 1852, 0, 'the tally waits for the scroll to close');
    // Tick 1301: the subquest's own scroll, and Aris's line only once it closes, with the count filled in.
    assert.ok(p.log.some(([method, text]) => method === 'sendString' && text === 'You have freed the Mountain Dwarf!'));
    assert.ok(!p.messages.includes('You have freed the Mountain Dwarf.'));
    const finishes = () => h.transcriptCalls.filter(args => args[4] === 'finishing-up-freeing-the-dwarf');
    const before = finishes().length;
    custom(h, 'interface:closed').forEach(handler => handler({ player: p, interfaceId: 153 }));
    assert.equal(finishes().length, before + 1);
    assertLatestVarbit(p, 1852, 1, 'tick 1309: the tally counts the dwarf');
    const finish = finishes().at(-1);
    assert.match(JSON.stringify(finish[5]?.([{ npc: 'You only have [number] council members left to protect!' }])), /You only have 7 council/);
    sync({ player: p });
    assertLatestVarbit(p, 1892, 60);
    assertLatestVarbit(p, 1890, 2);
  } finally {
    h.restoreTranscripts();
  }
});

test('Mountain Dwarf items follow RFD-MountainDwarf: golden ale, the ales, the table cake and Rohak after', () => {
  const h = harness();
  try {
    const p = dialoguePlayer();
    h.quest.setStage(p, 4);
    // Ticks 530-537: a coin into Asgarnian ale, its message and sound.
    p.items.set(core.ItemIdentifiers.COINS, 10);
    p.items.set(core.ItemIdentifiers.ASGARNIAN_ALE, 1);
    const coinOnAle = { player: p, usedItemId: core.ItemIdentifiers.COINS, usedItemSlot: 0,
      usedWithItemId: core.ItemIdentifiers.ASGARNIAN_ALE, usedWithItemSlot: 1, handled: false };
    h.itemOnItem.find(handler => handler.name === 'handleDwarfItems')(coinOnAle);
    assert.equal(coinOnAle.handled, true);
    assert.equal(p.items.get(core.ItemIdentifiers.COINS), 9);
    assert.equal(p.items.get(core.ItemIdentifiers.ASGOLDIAN_ALE), 1);
    assert.ok(p.messages.includes('You drop a coin into the ale and watch it dissolve.'));
    assert.ok(p.log.some(([method, id]) => method === 'sendSound' && id === 1015));
    // Tick 632: Drink refuses.
    const drink = h.itemActions.find(([name]) => name === 'Asgoldian ale')?.[1]?.Drink;
    drink({ player: p });
    assert.ok(p.messages.includes("I don't think I'd like gold in beer thanks. Leave it for the dwarves."));

    // Ticks 976-1018: an ale box for the first, a drunk message for the second and third.
    p.setAttribute('recipe-for-disaster:dwarf-state', 0x100);
    p.items.set(core.ItemIdentifiers.ASGOLDIAN_ALE, 4);
    const action = custom(h, 'npc-dialogue:action').find(handler => handler.name === 'handleAction');
    const pages = [{ page: 'Recipe for Disaster/Freeing the Mountain Dwarf' }];
    const first = { player: p, npcId: 6254, stepId: 'dqFo5Y', kind: 'message', handled: false, pages };
    action(first);
    assert.deepEqual(first.box?.items, [core.ItemIdentifiers.ASGOLDIAN_ALE]);
    assertLatestVarbit(p, 1893, 1);
    const aleLine = custom(h, 'npc-dialogue:line').find(handler => handler.name === 'handleDwarfAleLine');
    const playing = { page: 'Recipe for Disaster/Freeing the Mountain Dwarf' };
    // Ticks 994-1008: the ale goes as his line shows, not as the talk is laid out; he looks drunker once it is continued.
    for (let n = 2; n <= 4; n++) {
      const line = { player: p, npcId: 6254, text: "Don't mind if I do!", playing };
      aleLine(line);
      assertLatestVarbit(p, 1893, n - 1);
      line.before();
      assertLatestVarbit(p, 1893, n);
      line.after?.();
    }
    assert.deepEqual(p.messages.filter(text => /looks a (bit|little more) drunk/.test(text)),
      ['Rohak the dwarf looks a bit drunk.', 'Rohak the dwarf looks a little more drunk.']);
    assertLatestVarbit(p, 1893, 4);
    assert.equal(p.items.get(core.ItemIdentifiers.ASGOLDIAN_ALE), 0);
    assertLatestVarbit(p, 1890, 1, 'still sober Rohak until the beers box closes');
    // Ticks 1009-1018: fade out, the box 2 ticks later with no continue, drunk Rohak as it fades in (6), done at 9.
    const stall = [];
    p.getCombat = () => ({ holdFullStall: () => stall.push('hold'), releaseFullStall: () => stall.push('release') });
    p.delayFor = (ticks) => stall.push(ticks);
    const beers = { player: p, npcId: 6254, stepId: 'mP-U6j', kind: 'message', handled: false, pages };
    action(beers);
    assert.deepEqual(beers.box, { statement: true, delayTicks: 2, holdTicks: 7, advance: true });
    const fades = () => p.log.filter(([method, , group]) => method === 'mountSubInterface' && group === 174)
      .map(([, , , , options]) => options.postScripts[0].args);
    assert.deepEqual(fades(), [[0, 255, 0, 0, 50]]);
    const closeAsked = { player: p, handled: false };
    custom(h, 'interface:close').forEach(handler => handler(closeAsked));
    assert.equal(closeAsked.handled, true, 'Esc cannot end the scene');
    const clickTab = ([groupId, buttonNum, childId = 0]) => {
      const click = { player: p, packet: { type: 'widget_action', groupId, childId, widgetId: (groupId << 16) | childId, buttonNum }, handled: false };
      custom(h, 'player:widget-action').forEach(handler => handler(click));
      return click.handled;
    };
    assert.deepEqual([[387, 1], [218, 1], [149, 7], [399, 2], [76, 1], [149, 10], [160, 1], [593, 5], [182, 8], [116, 1, 32], [134, 1, 4]].map(clickTab),
      [true, true, true, true, true, false, false, false, false, false, true],
      'worn items stay on (tick 1017), no spell, Drop, quest list row or minigame; Examine, orbs, styles, logout and All Settings work, but its close waits');
    const mayTeleport = () => {
      const teleport = { player: p, allow: null };
      custom(h, 'teleport:can-start').forEach(handler => handler(teleport));
      return teleport.allow;
    };
    assert.equal(mayTeleport(), false, 'no teleport, from the Grouping tab or anywhere');
    for (let tick = 0; tick < 5; tick++) core.TaskManager.process();
    assertLatestVarbit(p, 1890, 1, 'still standing behind the black screen');
    core.TaskManager.process();
    assertLatestVarbit(p, 1890, 2, 'drunk Rohak at his table (tick 1015)');
    assert.deepEqual(fades().at(-1), [0, 0, 0, 255, 50]);
    assert.ok(!p.messages.includes('Rohak the dwarf looks very drunk.'));
    for (let tick = 0; tick < 3; tick++) core.TaskManager.process();
    assert.ok(p.messages.includes('Rohak the dwarf looks very drunk.'));
    assert.deepEqual(stall, ['hold', 9, 'release']);
    assert.equal(mayTeleport(), null, 'free to go once the scene is over');

    // rsprox 3250 ticks 7266-7278: the reach (827, sound 1014) on the pickup tick, the cake taken a tick later. Bare
    // hands then juggle it for 11 ticks, held in place, and are burnt for 2 above 3 Hitpoints; it drops on the tile
    // they juggled on.
    const take = h.groundPickup.find(handler => handler.name === 'takeDwarfCake');
    const tableCake = () => h.core.ItemOnGroundManager.registerLocation(p, new core.Item(core.ItemIdentifiers.DWARVEN_ROCK_CAKE, 1),
      new core.Location(2867, 9875, 0), null, { goesGlobal: false, despawnDelay: 50 });
    const pickup = (groundItem) => ({ player: p, groundItem, groundItemId: core.ItemIdentifiers.DWARVEN_ROCK_CAKE,
      location: { x: 2867, y: 9875, z: 0 }, handled: false });
    const hits = [], stalls = [], delays = [], anims = [];
    p.getCombat = () => ({
      getHitQueue: () => ({ addPendingDamage: (list) => hits.push(...list) }),
      holdFullStall: (holds) => stalls.push(['hold', holds]),
      releaseFullStall: () => stalls.push(['release']),
    });
    p.delayFor = (ticks) => delays.push(ticks);
    p.performAnimation = (animation) => anims.push(animation.getId?.() ?? animation.id ?? animation);
    p.getHitpointsAfterPendingDamage = () => 10;
    p.setLocation(2866, 9875);
    const juggled = tableCake();
    const bare = pickup(juggled);
    take(bare);
    assert.equal(bare.handled, true);
    assert.deepEqual(anims, [827], 'human_pickupfloor on the pickup tick');
    assert.ok(p.log.some(([method, id]) => method === 'sendSound' && id === 1014));
    assert.equal(juggled.isPendingRemoval(), false, 'still on the table on the pickup tick');
    assert.deepEqual([stalls, delays], [[['hold', true]], [12]], 'held for the reach and the juggle');
    take(pickup(juggled));
    assert.deepEqual(anims, [827], 'a second click while it is taken does nothing');
    core.TaskManager.process();
    assert.equal(juggled.isPendingRemoval(), true, 'off the table a tick later');
    assert.deepEqual(anims, [827, 3399]);
    assert.ok(p.log.some(([method, id]) => method === 'sendSound' && id === 1016));
    assert.ok(!p.messages.some(text => text.startsWith('Ow! Ow!')));
    p.setLocation(2858, 9870); // wherever the player is put, the cake falls where it was juggled
    const manager = h.core.ItemOnGroundManager, register = manager.registerLocation;
    const drops = [];
    manager.registerLocation = (...args) => { const made = register.apply(manager, args); drops.push([args, made]); return made; };
    try {
      for (let tick = 0; tick < 11; tick++) core.TaskManager.process();
    } finally {
      manager.registerLocation = register;
    }
    assert.equal(drops.length, 1);
    const [[, dropItem, dropAt, , dropOptions], dropped] = drops[0];
    assert.deepEqual([dropItem.getId(), dropAt.getX(), dropAt.getY(), dropOptions.despawnDelay],
      [core.ItemIdentifiers.DWARVEN_ROCK_CAKE, 2866, 9875, 50], 'dropped on the juggling tile');
    manager.deregister(dropped);
    assert.deepEqual(stalls.at(-1), ['release']);
    assert.ok(p.messages.includes("Ow! Ow! That's hot!<br>You burn your hands on the hot rock cake then drop it."));
    assert.equal(hits.length, 1);
    assert.ok(p.log.some(([method, id, , delay]) => method === 'sendSound' && id === 521 && delay === 20));
    assert.equal(p.items.get(core.ItemIdentifiers.DWARVEN_ROCK_CAKE) ?? 0, 0);

    // rsprox 3250 ticks 7285-7286: other gloves take the dropped cake from the floor a tick after the reach, hot,
    // with a sizzle and no hold.
    p.equipment.set(core.Equipment.HANDS_SLOT, core.ItemIdentifiers.LEATHER_GLOVES);
    stalls.length = 0;
    const sizzled = { ...pickup(tableCake()), location: { x: 2866, y: 9875, z: 0 } };
    take(sizzled);
    assert.equal(sizzled.handled, true);
    assert.equal(p.items.get(core.ItemIdentifiers.DWARVEN_ROCK_CAKE) ?? 0, 0);
    core.TaskManager.process();
    assert.equal(p.items.get(core.ItemIdentifiers.DWARVEN_ROCK_CAKE), 1);
    assert.ok(p.messages.includes('Your gloves sizzle with the heat from the hot rock cake.'));
    assert.deepEqual(stalls, []);
    p.items.delete(core.ItemIdentifiers.DWARVEN_ROCK_CAKE);

    // Gloves and space are asked again when the cake is taken: a pack filled or gloves taken off in the pickup tick
    // leave it on the table, to be taken again.
    const floor = tableCake();
    p.equipment.set(core.Equipment.HANDS_SLOT, core.ItemIdentifiers.ICE_GLOVES);
    const messagesBefore = p.messages.length;
    take(pickup(floor));
    p.setFull(true);
    core.TaskManager.process();
    p.setFull(false);
    take(pickup(floor));
    p.equipment.delete(core.Equipment.HANDS_SLOT);
    core.TaskManager.process();
    assert.equal(floor.isPendingRemoval(), false, 'still on the table');
    assert.equal(p.items.get(core.ItemIdentifiers.DWARVEN_ROCK_CAKE_2) ?? 0, 0);
    assert.equal(p.messages.length, messagesBefore);

    // Ticks 1152-1153: ice gloves cool the table cake as it is taken.
    p.equipment.set(core.Equipment.HANDS_SLOT, core.ItemIdentifiers.ICE_GLOVES);
    const gloved = pickup(floor);
    take(gloved);
    core.TaskManager.process();
    assert.equal(gloved.handled, true);
    assert.equal(p.items.get(core.ItemIdentifiers.DWARVEN_ROCK_CAKE_2), 1);
    assert.ok(p.messages.includes('Your ice gloves cool the hot rock cake as you pick it up.'));
    assert.equal(floor.isPendingRemoval(), true, 'taken off the table');

    // Ticks 1531-1582: Rohak's own talk once the dwarf is freed, and a bought cake.
    p.setAttribute('recipe-for-disaster:rescues', 1);
    const rohak = h.npcInteraction.find(([target]) => typeof target === 'function'
      && target.name === 'handleRohakAfterRescue')?.[0];
    const before = h.transcriptCalls.length;
    const talk = { player: p, npcId: 6255, clickType: 1, definition: { getActions: () => ['Talk-to'] }, handled: false };
    assert.equal(rohak(talk), true);
    assert.deepEqual(h.transcriptCalls.slice(before).map(args => args.slice(3, 5)),
      [['Rohak', 'after-the-recipe-for-disaster-subquest']]);
    p.items.set(core.ItemIdentifiers.COINS, 150);
    const rohakPages = [{ page: 'Rohak' }];
    action({ player: p, npcId: 6255, stepId: 'XpQQHh', handled: false, pages: rohakPages });
    assert.equal(p.items.get(core.ItemIdentifiers.COINS), 50);
    const box = { player: p, npcId: 6255, stepId: 'WKEEcw', kind: 'message', handled: false, pages: rohakPages };
    action(box);
    assert.deepEqual(box.box?.items, [core.ItemIdentifiers.DWARVEN_ROCK_CAKE, 1001]);

    // Found in play: the barmaids' 3-coin ale menu, and Rohak's lost-cake check as the talk reports him (4812).
    const answer = h.conditions.find(handler => handler.name === 'answerCondition');
    p.items.set(core.ItemIdentifiers.COINS, 3);
    assert.equal(answer({ player: p, npcId: core.NpcIdentifiers.KAYLEE, stepId: 'xXhGTs', text: 'If the player has 3 or more coins:', pages }), true);
    assert.equal(answer({ player: p, npcId: core.NpcIdentifiers.KAYLEE, stepId: 'RQ9XtY', text: 'If the player does not have 3 or more coins:', pages }), false);
    p.items.delete(core.ItemIdentifiers.DWARVEN_ROCK_CAKE);
    p.items.delete(core.ItemIdentifiers.DWARVEN_ROCK_CAKE_2);
    assert.equal(answer({ player: p, npcId: core.NpcIdentifiers.ROHAK_2, stepId: 'NYvt8V', text: 'If the player still has the rock cake', pages }), false);
    assert.equal(answer({ player: p, npcId: core.NpcIdentifiers.ROHAK_2, stepId: 'Gznnkq', text: 'If the player has lost the rock cake', pages }), true);

    // The remake's "same as above" (GHjqha) plays the first bake's end: the cake on the table and Rohak's line.
    p.setAttribute('recipe-for-disaster:rescues', 0);
    p.setAttribute('recipe-for-disaster:dwarf-state', 0x100 | 0x200 | 0x400 | 0x800);
    const dwarfTalk = h.npcInteraction.find(([target, options]) => target === 'Rohak' && options?.['Talk-to']?.name === 'handleDwarfNpc')?.[1]['Talk-to'];
    const remakeFrom = h.transcriptCalls.length;
    dwarfTalk({ player: p, npcId: core.NpcIdentifiers.ROHAK_2, clickType: 1, definition: { getActions: () => ['Talk-to'], getName: () => 'Rohak' }, handled: false });
    const [, , , , remakeVariant, remakeSelect] = h.transcriptCalls[remakeFrom];
    assert.equal(remakeVariant, 'getting-the-recipe-talking-to-rohak-after-he-has-made-the-rock-cake');
    const remakeSteps = remakeSelect(importedVariant(h, 'Recipe for Disaster/Freeing the Mountain Dwarf', remakeVariant));
    const flat = JSON.stringify(remakeSteps);
    assert.ok(!flat.includes('"GHjqha"'));
    assert.ok(flat.indexOf('"ALTCu0"') < flat.indexOf('"wpCexm"'));
  } finally {
    h.restoreTranscripts();
  }
});

test('Mountain Dwarf bake: the Rohak talked to moves to his fire and cooks for 21 ticks (#8301)', () => {
  const h = harness();
  try {
    const p = dialoguePlayer();
    h.quest.setStage(p, 4);
    p.setAttribute('recipe-for-disaster:dwarf-stage', 40);
    p.setAttribute('recipe-for-disaster:dwarf-state', 0x100 | 0x200 | 0x400 | 16);
    const moves = [];
    const npc = {
      setMobileInteraction: mobile => moves.push(['facing', mobile]),
      teleportInView: tile => moves.push(['teleport', tile.getX(), tile.getY()]),
      faceTile: tile => moves.push(['face', tile.getX(), tile.getY()]),
      performAnimation: animation => moves.push(['seq', animation.getId()]),
      getMovementQueue: () => queue,
    };
    let rooted = false;
    const queue = { reset: () => queue, setBlockMovement: value => { rooted = value; return queue; } };
    const stall = [];
    p.getCombat = () => ({ holdFullStall: () => stall.push('hold'), releaseFullStall: () => stall.push('release') });
    p.delayFor = (ticks) => stall.push(ticks);
    for (const id of ['BOWL_OF_WATER', 'EGG', 'POT_OF_FLOUR', 'BUCKET_OF_MILK']) p.items.set(core.ItemIdentifiers[id], 1);
    // The Talk-to itself hands its NPC to the talk: without it he never cooked.
    const from = h.transcriptCalls.length;
    const talk = h.npcInteraction.find(([target, options]) => target === 'Rohak' && options?.['Talk-to']?.name === 'handleDwarfNpc')[1]['Talk-to'];
    talk({ player: p, npc, npcId: core.NpcIdentifiers.ROHAK_2, clickType: 1, definition: { getActions: () => ['Talk-to'], getName: () => 'Rohak' }, handled: false });
    assert.equal(h.transcriptCalls[from][6], npc);

    const action = custom(h, 'npc-dialogue:action').find(handler => handler.name === 'handleAction');
    const step = { player: p, npc: h.transcriptCalls[from][6], npcId: core.NpcIdentifiers.ROHAK_2, stepId: 'v6k1zE', kind: 'message', handled: false,
      pages: [{ page: 'Recipe for Disaster/Freeing the Mountain Dwarf' }] };
    action(step);
    assert.deepEqual([step.box.items, step.box.pauseTicks], [[core.ItemIdentifiers.EGG], 21]);
    step.after();
    assert.deepEqual(moves, [['facing', null], ['teleport', 2866, 9875]], 'tick 1108');
    const run = ticks => { for (let tick = 0; tick < ticks; tick++) core.TaskManager.process(); };
    run(2);
    assert.equal(moves.length, 2);
    run(1);
    assert.deepEqual(moves.slice(2), [['face', 2865, 9875], ['seq', 3398]], 'tick 1111');
    assert.ok(p.log.some(([method, id]) => method === 'sendSound' && id === 1017));
    run(17);
    assert.deepEqual(moves.at(-1), ['face', 2867, 9875], 'tick 1128: he turns to the table');
    assert.deepEqual(stall, ['hold', 21]);
    assert.equal(rooted, true, 'he stays at his fire, not walking back to his table');
    assert.equal(p.items.get(core.ItemIdentifiers.EGG), 1, 'the ingredients go with the cake (tick 1129)');
    run(1);
    assert.deepEqual(stall, ['hold', 21, 'release']);
    assert.equal(rooted, false);
    // Two players' bakes overlap: the first one's end leaves him to the second.
    step.after();
    run(10);
    step.after();
    run(11);
    assert.equal(rooted, true);
    run(10);
    assert.equal(rooted, false);
  } finally {
    h.restoreTranscripts();
  }
});

test('Rohak sobers 100 ticks after his first ale, once the chat is closed, paid or not (#8301)', () => {
  const h = harness();
  const { World } = core;
  const realCycle = World.getProcessCycle;
  let cycle = 1000;
  World.getProcessCycle = () => cycle;
  try {
    const p = dialoguePlayer();
    let blocked = false;
    p.hasBlockingInterface = () => blocked;
    h.quest.setStage(p, 4);
    p.setAttribute('recipe-for-disaster:dwarf-stage', 20);
    p.setAttribute('recipe-for-disaster:dwarf-state', 0x100 | 16);
    p.items.set(core.ItemIdentifiers.ASGOLDIAN_ALE, 1);
    const action = custom(h, 'npc-dialogue:action').find(handler => handler.name === 'handleAction');
    action({ player: p, npcId: 6254, stepId: 'dqFo5Y', kind: 'message', handled: false,
      pages: [{ page: 'Recipe for Disaster/Freeing the Mountain Dwarf' }] });
    p.setAttribute('recipe-for-disaster:dwarf-state', 0x1000 | 0x100 | 16 | 4);
    const to = target => { while (cycle < target) { cycle++; core.TaskManager.process(); } };
    to(1070);
    const deal = { player: p, npcId: 6255, text: "Fer you! Anyfin'! Fer a price of course!" };
    h.api.emitCustomEvent('npc-dialogue:line', deal);
    deal.before();
    assertLatestVarbit(p, 1892, 30);
    assertLatestVarbit(p, 1890, 1, 'he stands for the deal (tick 1046)');
    blocked = true;
    to(1110);
    assertLatestVarbit(p, 1893, 4, 'due at 1100, but the chat is open');
    blocked = false;
    to(1111);
    assertLatestVarbit(p, 1893, 3);
    assertLatestVarbit(p, 1890, 2, 'drunk at his table again before any fee');
    to(1210);
    assertLatestVarbit(p, 1893, 3);
    to(1211);
    assertLatestVarbit(p, 1893, 2);
    to(1411);
    assertLatestVarbit(p, 1893, 0);
  } finally {
    World.getProcessCycle = realCycle;
    h.restoreTranscripts();
  }
});

test('Rohak sobers before the deal too, and closed talks pick up where they were (#8301)', () => {
  const h = harness();
  const { World } = core;
  const realCycle = World.getProcessCycle;
  let cycle = 1000;
  World.getProcessCycle = () => cycle;
  try {
    const p = dialoguePlayer();
    p.hasBlockingInterface = () => false;
    h.quest.setStage(p, 4);
    p.setAttribute('recipe-for-disaster:dwarf-stage', 20);
    p.setAttribute('recipe-for-disaster:dwarf-state', 0x100 | 16);
    p.items.set(core.ItemIdentifiers.ASGOLDIAN_ALE, 1);
    const state = () => Number(p.getAttribute('recipe-for-disaster:dwarf-state'));
    const pages = [{ page: 'Recipe for Disaster/Freeing the Mountain Dwarf' }];
    const action = custom(h, 'npc-dialogue:action').find(handler => handler.name === 'handleAction');
    const to = target => { while (cycle < target) { cycle++; core.TaskManager.process(); } };
    action({ player: p, npcId: 6254, stepId: 'dqFo5Y', kind: 'message', handled: false, pages });
    to(1099);
    assert.equal(state() & 7, 1);
    to(1100);
    assert.equal(state() & 7, 0, 'one ale wears off without a deal');

    // A step due while he drinks the rest waits for the scene.
    p.items.set(core.ItemIdentifiers.ASGOLDIAN_ALE, 1);
    action({ player: p, npcId: 6254, stepId: 'dqFo5Y', kind: 'message', handled: false, pages });
    to(1195);
    p.setAttribute('recipe-for-disaster:dwarf-state', 0x100 | 16 | 4);
    p.getCombat = () => ({ holdFullStall() {}, releaseFullStall() {} });
    p.delayFor = () => {};
    action({ player: p, npcId: 6254, stepId: 'mP-U6j', kind: 'message', handled: false, pages });
    to(1203);
    assert.equal(state() & 0x1007, 0x1004, 'still four ales in him');
    to(1206);
    assert.equal(state() & 0x1007, 3);

    // Closed on the fourth ale's line: the next talk finds him drunk at his table.
    const talkTo = h.npcInteraction.find(([target, options]) => target === 'Rohak' && options?.['Talk-to']?.name === 'handleDwarfNpc')[1]['Talk-to'];
    const talk = () => {
      talkTo({ player: p, npcId: 6254, clickType: 1, definition: { getActions: () => ['Talk-to'], getName: () => 'Rohak' }, handled: false });
      return h.transcriptCalls.at(-1)[4];
    };
    p.setAttribute('recipe-for-disaster:dwarf-state', 0x100 | 16 | 4);
    talk();
    assert.equal(state() & 0x1000, 0x1000);
    assertLatestVarbit(p, 1890, 2);

    // Closed on "You hand over 100 gold.": paid, and not asked again.
    p.setAttribute('recipe-for-disaster:dwarf-stage', 30);
    p.setAttribute('recipe-for-disaster:dwarf-state', 0x300 | 16 | 3);
    p.items.set(core.ItemIdentifiers.COINS, 1000);
    action({ player: p, npcId: 6255, stepId: 'f9I7o9', kind: 'message', handled: false, pages });
    assert.equal(p.items.get(core.ItemIdentifiers.COINS), 900);
    assertLatestVarbit(p, 1892, 20, 'the stage waits for the next line');
    assert.equal(talk(), 'getting-the-recipe-talking-to-rohak-again');
    assertLatestVarbit(p, 1892, 40);
  } finally {
    World.getProcessCycle = realCycle;
    h.restoreTranscripts();
  }
});

test('Rohak looks a little more sober at three ales, seen from nearby, and old saves keep his name (#8301)', () => {
  const { World } = core;
  const realCycle = World.getProcessCycle;
  let cycle = 1000;
  World.getProcessCycle = () => cycle;
  try {
    for (const [x, y, seen] of [[2866, 9877, true], [3222, 3218, false]]) {
      const h = harness();
      try {
        const p = dialoguePlayer();
        p.hasBlockingInterface = () => false;
        p.getLocation = () => new core.Location(x, y, 0);
        h.quest.setStage(p, 4);
        // A save from before the stage was stored: only the ales.
        p.setAttribute('recipe-for-disaster:dwarf-state', 4);
        custom(h, 'player:bootstrap-complete').forEach(handler => handler({ player: p }));
        const sober = () => p.messages.filter(text => text === 'Rohak the dwarf looks a little more sober.').length;
        const start = cycle;
        const to = target => { while (cycle < start + target) { cycle++; core.TaskManager.process(); } };
        to(100);
        assertLatestVarbit(p, 1893, 3);
        assert.equal(sober(), 0, '4 to 3 is silent (tick 755)');
        to(200);
        assertLatestVarbit(p, 1893, 2);
        assert.equal(sober(), seen ? 1 : 0, 'tick 855');
        to(400);
        assert.equal(sober(), seen ? 1 : 0);
        assertLatestVarbit(p, 1893, 0);
        assertLatestVarbit(p, 1892, 20, 'not back to the start');
        assertLatestVarbit(p, 1890, 1, 'still Rohak, not "An old Dwarf"');
      } finally {
        h.restoreTranscripts();
      }
    }
  } finally {
    World.getProcessCycle = realCycle;
  }
});

test("a rescue's level-ups wait for its scroll and Aris's line (#8301)", () => {
  const h = harness();
  try {
    const p = dialoguePlayer();
    h.quest.setStage(p, 4);
    completeQuest(h, p, 'fishing_contest');
    const held = () => {
      const request = { player: p, hold: false };
      h.api.emitCustomEvent('skill-level-up:hold', request);
      return request.hold;
    };
    assert.equal(held(), false);
    // The level-up fires while the reward is paid, before the scroll opens.
    const skills = p.getSkillManager();
    const during = [];
    p.getSkillManager = () => new Proxy(skills, { get: (target, key) => key === 'addExperiences'
      ? (...args) => { during.push(held()); return target.addExperiences?.(...args); } : target[key] });
    p.items.set(core.ItemIdentifiers.DWARVEN_ROCK_CAKE_2, 1);
    h.itemOnNpc.find(handler => handler.name === 'rescueByItem')({ player: p, npcId: core.NpcIdentifiers.MOUNTAIN_DWARF,
      itemId: core.ItemIdentifiers.DWARVEN_ROCK_CAKE_2, handled: false });
    assert.deepEqual(during, [true, true], 'Cooking and Slayer');
    assert.equal(held(), true, 'the scroll is up');
    custom(h, 'interface:closed').forEach(handler => handler({ player: p, interfaceId: 153 }));
    assert.equal(h.transcriptCalls.at(-1)[4], 'finishing-up-freeing-the-dwarf');
    assert.equal(held(), false, "Aris's own talk holds them from here");
  } finally {
    h.restoreTranscripts();
  }
});

test("Rohak's two forms wander one tile around his table, as 31 recordings have him", () => {
  const spawns = require('../data/definitions/npc-spawns.json');
  const list = (Array.isArray(spawns) ? spawns : spawns.spawns).filter(({ id }) => id === 6254 || id === 6255);
  assert.deepEqual(list.map(({ id, x, y, wanderRadius }) => [id, x, y, wanderRadius]), [[6254, 2865, 9876, 1], [6255, 2865, 9877, 1]]);
});

test("the generals' asking-around menus follow the RFD-GoblinGenerals capture", () => {
  const h = harness();
  const p = dialoguePlayer();
  h.quest.setStage(p, 4);
  completeQuest(h, p, 'goblin_diplomacy');
  p.setAttribute('recipe-for-disaster:goblin-stage', 5);
  const talk = h.npcInteraction.find(([name, actions]) => name === 'General Wartface'
    && actions?.['Talk-to']?.name === 'handleGoblinVillageTalk')?.[1]?.['Talk-to'];
  assert.ok(talk);
  const menus = [];
  const pick = wanted => options => (menus.push(options), options.find(option => wanted.includes(option)));
  runRegisteredTranscript(h, p, core.NpcIdentifiers.GENERAL_WARTFACE, talk,
    pick(['Can I ask about what food you like?', 'Market research.']));
  // Recording 1003228 ticks 549 and 583: both questions on the first menu; tick 555: three answers after "What? Why?".
  assert.deepEqual(menus[0], ['Can I ask about what food you like?', 'So how is life for the goblins?']);
  assert.deepEqual(menus[1], ["I need to save you from the Culinaromancer's spell.", 'Market research.', 'Erm... no particular reason.']);

  menus.length = 0;
  const texts = runRegisteredTranscript(h, p, core.NpcIdentifiers.GENERAL_WARTFACE, talk, pick(['So how is life for the goblins?']));
  assert.equal(menus.length, 1, 'asked from the first menu');
  assert.ok(texts.includes('So how is life for the goblins?'));
  assert.ok(h.transcriptCalls.some(([, , , page, variant]) => page === 'General Wartface'
    && variant === 'standard-dialogue-talking-to-general-bentnoze-or-general-wartface'), "it plays the general's standard dialogue (tick 583)");
});

test('Goblin rescue QH milestones follow canonical dialogue and action boundaries', () => {
  // The explosion scene builds a copy of the kitchen and walks real mobiles; a recorder stands in for it here.
  const cookFile = require.resolve('../plugins/quests/quests/GoblinCook.RecipeForDisaster');
  const savedCook = require.cache[cookFile];
  const played = new Set();
  let explode = null;
  require.cache[cookFile] = { id: cookFile, filename: cookFile, loaded: true,
    exports: (_, { onCharcoal, onExplosion }) => (explode = onExplosion, {
      play: player => { played.add(player); onCharcoal(player); },
      playing: player => played.has(player),
      ladder: () => false,
      recover: () => {},
    }) };
  const h = harness();
  if (savedCook) require.cache[cookFile] = savedCook; else delete require.cache[cookFile];
  try {
    const p = dialoguePlayer();
    h.quest.setStage(p, 4);
    // Past the opening feast, so the frozen council (100*visible) is up.
    p.setAttribute('recipe-for-disaster:feast-seen', true);
    completeQuest(h, p, 'goblin_diplomacy');
    const sync = custom(h, 'player:bootstrap-complete').find(handler => handler.name === 'syncQuestState'
      && handler.toString().includes('syncRescueQuestVarbits'));
    sync({ player: p });
    assertLatestVarbit(p, 1867, 0);

    const aris = arisInspect(h, 'Recipe for Disaster/Freeing the Goblin generals', 'starting-out-inspecting-the-goblin-generals');
    runRegisteredTranscript(h, p, core.NpcIdentifiers.ARIS_3, aris, 'none');
    assertLatestVarbit(p, 1867, 5);

    const goblinCook = h.npcInteraction.find(([name, actions]) => name === 'Goblin Cook'
      && actions?.['Talk-to']?.name === 'handleGoblinCook')?.[1]?.['Talk-to'];
    assert.ok(goblinCook);
    runRegisteredTranscript(h, p, core.NpcIdentifiers.GOBLIN_COOK, goblinCook,
      ['I need your help...', 'What do you need? Maybe I can get it for you.']);
    assertLatestVarbit(p, 1867, 10);

    p.items.set(core.ItemIdentifiers.CHARCOAL, 1);
    const action = custom(h, 'npc-dialogue:action').find(handler => handler.name === 'handleAction');
    const gather = { player: p, npcId: core.NpcIdentifiers.GOBLIN_COOK, stepId: 'fASNA-', handled: false };
    action(gather);
    assert.equal(gather.end, true, 'the conversation ends where live plays the explosion scene');
    assertLatestVarbit(p, 1867, 15);
    assertLatestVarbit(p, 1868, 0, 'the explosion varbit waits for the cauldron to go up');
    assert.equal(p.items.get(core.ItemIdentifiers.CHARCOAL) ?? 0, 0);
    assert.ok(played.has(p), 'the explosion scene starts');
    explode(p);
    assertLatestVarbit(p, 1868, 2, 'the cauldron goes up 55 ticks into the scene (tick 919)');
    played.delete(p);
    sync({ player: p });
    assertLatestVarbit(p, 1868, 2, 'a relog after the scene has started comes back after the explosion');

    runRegisteredTranscript(h, p, core.NpcIdentifiers.GOBLIN_COOK_3, goblinCook, 'I need your help...');
    assertLatestVarbit(p, 1867, 30);
    sync({ player: p });
    assertLatestVarbit(p, 1867, 30, 'the accepted recipe milestone replays after bootstrap');
    assertLatestVarbit(p, 1859, 1, 'the generals stay frozen at the table until the hand-in');

    p.items.set(core.ItemIdentifiers.DYED_ORANGE, 1);
    p.items.set(core.ItemIdentifiers.SOGGY_BREAD, 1);
    p.items.set(core.ItemIdentifiers.SPICY_MAGGOTS, 1);
    const box = { player: p, npcId: core.NpcIdentifiers.GOBLIN_COOK_3, stepId: 'PfpaeX', kind: 'message', handled: false };
    action(box);
    assertLatestVarbit(p, 1867, 35);
    assert.deepEqual(box.box?.items, [core.ItemIdentifiers.SLOP_OF_COMPROMISE], 'the slop is shown in an item box');
    p.items.set(core.ItemIdentifiers.SLOP_OF_COMPROMISE, 1);
    const finishes = [];
    runtime.startTranscript = (...args) => { finishes.push(args[4]); return true; };
    const handIn = h.itemOnNpc.find(handler => handler.name === 'rescueByItem');
    handIn({ player: p, npcId: core.NpcIdentifiers.GENERAL_WARTFACE_5,
      itemId: core.ItemIdentifiers.SLOP_OF_COMPROMISE, handled: false });
    assertLatestVarbit(p, 1867, 40);
    assertLatestVarbit(p, 1859, 0, 'the frozen generals go with the hand-in');
    // RFD-GoblinGenerals ticks 1431-1439: the scroll first; the tally and Aris's count once it is closed.
    const scroll = (153 << 16);
    assert.ok(p.log.some(([method, id]) => method === 'sendInterface' && id === 153), 'the completion scroll opens');
    assert.ok(p.log.some(([method, text, uid]) => method === 'sendString' && text === 'You have freed the Goblin Generals!' && uid === (scroll | 4)));
    assert.ok(p.log.some(([method, uid, item, zoom]) => method === 'sendItemOnInterfaces' && uid === (scroll | 5)
      && item === core.ItemIdentifiers.SLOP_OF_COMPROMISE && zoom === 400), 'the slop at its recorded zoom');
    assert.deepEqual(finishes, [], 'Aris waits for the scroll');
    sync({ player: p });
    assertLatestVarbit(p, 1852, 0, 'the tally holds the new rescue while the scroll is open');
    custom(h, 'interface:closed').forEach(handler => handler({ player: p, interfaceId: 153 }));
    assertLatestVarbit(p, 1852, 1, 'the tally counts the generals once the scroll is closed');
    assert.deepEqual(finishes, ['finishing-up-freeing-the-goblin-generals']);
    sync({ player: p });
    assertLatestVarbit(p, 1867, 40);
  } finally {
    h.restoreTranscripts();
  }
});

test('Evil Dave QH milestones follow his canonical conversation and stew result', () => {
  const h = harness();
  try {
    const p = dialoguePlayer();
    h.quest.setStage(p, 4);
    completeQuest(h, p, 'gertrudes_cat');
    completeQuest(h, p, 'shadow_of_the_storm');
    const sync = custom(h, 'player:bootstrap-complete').find(handler => handler.name === 'syncQuestState'
      && handler.toString().includes('syncRescueQuestVarbits'));
    sync({ player: p });
    assertLatestVarbit(p, 1878, 0);

    const aris = arisInspect(h, 'Recipe for Disaster/Freeing Evil Dave', 'starting-out-inspecting-evil-dave');
    runRegisteredTranscript(h, p, core.NpcIdentifiers.ARIS_3, aris, 'none');
    assertLatestVarbit(p, 1878, 1);

    const daveTalk = h.npcInteraction.find(([target]) => typeof target === 'function'
      && target.name === 'handleDaveTalk')?.[0];
    assert.ok(daveTalk);
    // Live's first menu has no See you later. (RFD-EvilDave capture tick 790); Nice basement! leads to it.
    runRegisteredTranscript(h, p, core.NpcIdentifiers.EVIL_DAVE_3, daveTalk, ['See you later.', 'Nice basement!']);
    assertLatestVarbit(p, 1878, 1, 'closing the conversation before disclosure leaves the stage unchanged');
    const disclosure = {
      player: p, npcId: core.NpcIdentifiers.EVIL_DAVE_3,
      text: 'Well it tasted like the stews my mum makes. She puts these spices in them. But it was like she\'d got the amounts totally right this time.',
    };
    custom(h, 'npc-dialogue:line').find(handler => handler.name === 'handleDaveMilestoneLine')(disclosure);
    assertLatestVarbit(p, 1878, 1, 'the stage moves as the player continues past the line (capture tick 840), not as it shows');
    disclosure.after();
    assertLatestVarbit(p, 1878, 2, 'only reaching the canonical recipe disclosure advances Dave');
    const recipe = p.getAttribute('recipe-for-disaster:evil-dave-recipe');
    assert.ok(recipe && ['red', 'yellow', 'brown', 'orange'].every(color => recipe[color] >= 1 && recipe[color] <= 3));

    const dorisTalk = h.npcInteraction.find(([name, actions]) => name === 'Doris'
      && actions?.['Talk-to']?.name === 'handleDorisTalk')?.[1]?.['Talk-to'];
    assert.ok(dorisTalk);
    runRegisteredTranscript(h, p, core.NpcIdentifiers.DORIS, dorisTalk);
    assertLatestVarbit(p, 1878, 3, 'the accepted Doris hell-rat line advances Dave');

    p.setAttribute('recipe-for-disaster:evil-dave-stew', { doses: { ...recipe } });
    p.items.set(core.ItemIdentifiers.SPICY_STEW, 1);
    const taste = h.itemOnNpc.find(handler => handler.name === 'handleDaveStewTaste');
    assert.ok(taste);
    const tasted = runRegisteredTranscript(h, p, core.NpcIdentifiers.EVIL_DAVE_3, event => {
      taste({ player: p, npcId: core.NpcIdentifiers.EVIL_DAVE_3, itemId: core.ItemIdentifiers.SPICY_STEW, slot: 0, handled: false });
      event.handled = true;
      return true;
    }, []);
    assert.ok(tasted.includes('Now I just have to go back in time and give it to your earlier self!'));
    assertLatestVarbit(p, 1878, 4, 'a matching stew advances past the player\'s time-travel line (capture tick 3246)');
    assert.equal(p.items.get(core.ItemIdentifiers.SPICY_STEW), 1, 'Dave does not eat the right stew');
    for (const [color, current, target] of [['red',1879,1883],['yellow',1880,1884],['brown',1881,1885],['orange',1882,1886]]) {
      assertLatestVarbit(p, current, recipe[color]);
      assertLatestVarbit(p, target, recipe[color]);
    }
    sync({ player: p });
    assertLatestVarbit(p, 1878, 4, 'Dave progress and recipe varbits replay after bootstrap');
  } finally {
    h.restoreTranscripts();
  }
});

test('Lumbridge Guide progress follows Aris, Traiborn, the enchantments, the cake and the hand-in (RFD-LumbridgeGuide)', () => {
  const h = harness();
  try {
    const p = dialoguePlayer();
    h.quest.setStage(p, 4);
    // Past the opening feast, so the frozen council (100*visible) is up.
    p.setAttribute('recipe-for-disaster:feast-seen', true);
    const sync = custom(h, 'player:bootstrap-complete').find(handler => handler.name === 'syncQuestState'
      && handler.toString().includes('syncRescueQuestVarbits'));
    sync({ player: p });
    assertLatestVarbit(p, 1896, 0);
    assertLatestVarbit(p, 1861, 1, 'the frozen Guide shows once the opening is done');

    const aris = (event) => {
      runtime.startTranscript(h.api, event.player, event.npcId,
        'Recipe for Disaster/Freeing the Lumbridge Guide', 'starting-out-inspecting-the-lumbridge-guide');
      event.handled = true;
      return true;
    };
    const guideLine = h.custom['npc-dialogue:line'].find(handler => handler.name === 'handleGuideMilestoneLine');
    guideLine({ player: p, npcId: core.NpcIdentifiers.ARIS_3, text: "Okay, thanks, I'll get right on it!",
      pages: [{ page: 'Recipe for Disaster/Freeing Mountain Dwarf', variants: ['starting-out'] }] });
    assertLatestVarbit(p, 1896, 0, 'the shared Aris line from another rescue does not advance the Guide');
    const arisLines = runRegisteredTranscript(h, p, core.NpcIdentifiers.ARIS_3, aris,
      "Yes, I'm sure I can make a cake.");
    assert.ok(arisLines.some(text => text.includes('speak with Traiborn')));
    assertLatestVarbit(p, 1896, 1);

    const traiborn = h.npcInteraction.find(([name, actions]) => name === 'Wizard Traiborn'
      && actions?.['Talk-to']?.name === 'handleTraiborn')?.[1]?.['Talk-to'];
    assert.ok(traiborn);
    const traibornLines = runRegisteredTranscript(h, p, core.NpcIdentifiers.WIZARD_TRAIBORN,
      traiborn, 'Ask about helping the Lumbridge Guide.');
    assert.equal(traibornLines[0], 'Ello young thingummywut.');
    assert.ok(traibornLines.includes('An eggy peggy, some floury woury and some milky wilky.'), JSON.stringify(traibornLines));
    assert.equal(traibornLines.at(-1), '...Thanks.');
    assertLatestVarbit(p, 1896, 2);

    // These legacy saved flags prove all three canonical enchantments were earned.
    p.setAttribute('recipe-for-disaster:guide-state', 7);
    sync({ player: p });
    assertLatestVarbit(p, 1896, 3);
    assertLatestVarbit(p, 1894, 1);
    assertLatestVarbit(p, 1897, 1);
    assertLatestVarbit(p, 1898, 1);

    // Tick 1995: the castle range bakes it at once, in its slot; the tin comes back with 60 Cooking XP.
    p.items.set(core.ItemIdentifiers.RAW_GUIDE_CAKE, 1);
    const bake = h.itemOnObject.find(handler => handler.name === 'handleRangeItem');
    assert.ok(bake);
    const elsewhere = { player: p, itemId: core.ItemIdentifiers.RAW_GUIDE_CAKE, objectId: core.ObjectIdentifiers.RANGE, handled: false };
    bake(elsewhere);
    assert.equal(elsewhere.handled, false, 'only the Lumbridge Castle range bakes the Cake of Guidance');
    const cook = h.beforeObject.find(handler => handler.name === 'handleRangeOp');
    const op = { player: p, objectId: 114, clickType: 1, object: { getLocation: () => p.getLocation() },
      definition: { getActions: () => ['Cook'] }, handled: false };
    cook(op);
    assert.equal(op.handled, true);
    assertLatestVarbit(p, 1896, 4);
    assert.equal(p.items.get(core.ItemIdentifiers.CAKE_OF_GUIDANCE), 1);
    assert.equal(p.items.get(core.ItemIdentifiers.RAW_GUIDE_CAKE), 0);
    assert.equal(p.items.get(core.ItemIdentifiers.CAKE_TIN), 1);
    assert.equal(p.xp.get(`xp:${core.Skill.COOKING}`), 60);
    assert.ok(p.log.some(([method, type, text]) => method === 'sendTypedMessage' && type === 105
      && text === 'You successfully bake a Cake of Guidance.'));

    for (const key of ['big_chompy_bird_hunting', 'biohazard', 'demon_slayer', 'murder_mystery',
      'nature_spirit', 'witchs_house']) completeQuest(h, p, key);
    const handIn = h.itemOnNpc.find(handler => handler.name === 'rescueByItem');
    handIn({ player: p, npcId: core.NpcIdentifiers.LUMBRIDGE_GUIDE_4,
      itemId: core.ItemIdentifiers.CAKE_OF_GUIDANCE, handled: false });
    assertLatestVarbit(p, 1896, 5);
    // Tick 2403: the quiz varbits clear with the rescue, and the scroll opens.
    for (const id of [1861, 1894, 1897, 1898, 1899, 1903]) assertLatestVarbit(p, id, 0);
    assert.ok(p.log.some(([method, text]) => method === 'sendString' && text === 'You have freed the Lumbridge Guide!'));
    // The cake model at zoom 400, sent once.
    assert.deepEqual(p.log.filter(([method, uid]) => method === 'sendItemOnInterfaces' && uid === ((153 << 16) | 5)),
      [['sendItemOnInterfaces', (153 << 16) | 5, core.ItemIdentifiers.CAKE_OF_GUIDANCE, 400]]);
    sync({ player: p });
    assertLatestVarbit(p, 1896, 5);
  } finally {
    h.restoreTranscripts();
  }
});

test('a knife on bread is left to the steak sandwich menu for someone who knows it (rsprox 1636)', () => {
  const h = harness();
  const p = makePlayer();
  const { BREAD, KNIFE, BREADCRUMBS } = core.ItemIdentifiers;
  try {
    const slice = h.itemOnItem.find(handler => handler.name === 'handlePirateFoodItems');
    const use = (usedItemId = KNIFE, usedWithItemId = BREAD) => {
      p.items.set(BREAD, 1);
      p.items.set(BREADCRUMBS, 0);
      const event = { player: p, usedItemId, usedWithItemId, handled: false };
      slice(event);
      return [event.handled, p.items.get(BREADCRUMBS)];
    };
    h.quest.setStage(p, 4);
    assert.deepEqual(use(), [true, 1], 'freeing Pirate Pete, the sandwich unknown');
    h.api.onCustomEvent('below-ice-mountain:knows-sandwich', request => { request.known = true; });
    assert.deepEqual(use(), [false, 0], 'Below Ice Mountain asks which to make');
    assert.deepEqual(use(BREAD, KNIFE), [true, 1], 'bread used on the knife stays the breadcrumbs, with Murphy\'s line');
  } finally {
    h.restoreTranscripts();
  }
});
test('Pirate Pete QH stages and verified underwater varbits follow the rescue route', () => {
  const h = harness();
  const p = makePlayer();
  try {
    h.quest.setStage(p, 4);
    const sync = custom(h, 'player:bootstrap-complete').find(handler => handler.name === 'syncQuestState'
      && handler.toString().includes('syncRescueQuestVarbits'));
    sync({ player: p });
    assertLatestVarbit(p, 1895, 0);
    assertLatestVarbit(p, 1875, 0);

    // RFD-PiratePete: each stage moves when its line is continued (the line's `after`), not when it is built.
    const line = (npcId, text) => {
      const event = { player: p, npcId, text };
      for (const handler of custom(h, 'npc-dialogue:line')) handler(event);
      assertLatestVarbit(p, 1895, Number(p.getAttribute('recipe-for-disaster:pirate-stage')) || 0);
      event.after?.();
    };
    line(core.NpcIdentifiers.COOK, 'Apparently you need Ground Cod, Ground Kelp, Ground Giant Crab Meat and Breadcrumbs.');
    assertLatestVarbit(p, 1895, 20);
    line(core.NpcIdentifiers.COOK, 'Well, if you use a pestle and mortar on a raw cod that will grind it up nicely.');
    assertLatestVarbit(p, 1877, 1);
    line(core.NpcIdentifiers.MURPHY, 'Well, I guess some people will do anything for a bit of fresh seafood.');
    assertLatestVarbit(p, 1895, 30);

    p.items.set(core.ItemIdentifiers.EMPTY_FISHBOWL, 1);
    const action = custom(h, 'npc-dialogue:action').find(handler => handler.name === 'handleAction');
    action({ player: p, npcId: core.NpcIdentifiers.MURPHY, pages: [{ page: 'Recipe for Disaster/Freeing Pirate Pete' }],
      stepId: 'FY6rCP', handled: false });
    assertLatestVarbit(p, 1895, 40);

    line(core.NpcIdentifiers.NUNG, 'You do dis, den maybe Nung let you swaps da big crunchy claws.');
    assertLatestVarbit(p, 1895, 50);
    p.items.set(core.ItemIdentifiers.MUDSKIPPER_HIDE, 5);
    line(core.NpcIdentifiers.NUNG, 'Silly round head fishy done good!  Gimme!');
    assertLatestVarbit(p, 1895, 60);
    assertLatestVarbit(p, 1875, 5);
    assert.equal(p.items.get(core.ItemIdentifiers.MUDSKIPPER_HIDE), 0, 'every hide goes at once');
    line(core.NpcIdentifiers.NUNG, 'Yeah, sounds it.');
    assertLatestVarbit(p, 1895, 70);
    p.items.set(core.ItemIdentifiers.NEEDLE, 1);
    p.items.set(core.ItemIdentifiers.BRONZE_WIRE, 3);
    line(core.NpcIdentifiers.NUNG, 'Nung thinks this is a useful fishy he finds. Gimme!');
    assertLatestVarbit(p, 1895, 80);
    assert.equal(p.items.get(core.ItemIdentifiers.BRONZE_WIRE), 0);
    sync({ player: p });
    assertLatestVarbit(p, 1895, 80, 'intermediate progress and auxiliary facts replay at login');
  } finally {
    h.restoreTranscripts();
  }
});

test('Skrach QH milestones require the imported accepted Rantz choices and replay after relog', () => {
  const h = harness();
  const p = dialoguePlayer();
  const declined = dialoguePlayer();
  try {
    h.quest.setStage(p, 4);
    h.quest.setStage(declined, 4);
    const sync = custom(h, 'player:bootstrap-complete').find(handler => handler.name === 'syncQuestState'
      && handler.toString().includes('syncRescueQuestVarbits'));
    assert.ok(sync);
    sync({ player: p });
    assertLatestVarbit(p, 1904, 0);
    sync({ player: declined });
    runImportedVariant(h, declined, core.NpcIdentifiers.ARIS_3,
      'Recipe for Disaster/Freeing Skrach Uglogwee', 'starting-off-inspecting-skrach-uglogwee',
      ['Nah, leave that Ogre in the frozen dimension!']);
    assertLatestVarbit(declined, 1904, 0, 'declining the imported route leaves the milestone at its prior value');

    runImportedVariant(h, p, core.NpcIdentifiers.ARIS_3,
      'Recipe for Disaster/Freeing Skrach Uglogwee', 'starting-off-inspecting-skrach-uglogwee',
      ['Yes, I\'m sure I can get some Jubbly Chompy.', 'Oh Ok then, I guess I\'ll talk to Rantz.']);
    assertLatestVarbit(p, 1904, 10, 'the accepted Aris branch advances to the first Rantz step');
    assertLatestVarbit(p, 1905, 0, 'Rantz by the tree only shows once he is helped (capture: 1905 with 30)');
    sync({ player: p });
    assertLatestVarbit(p, 1904, 10, 'the accepted step persists across login replay');

    runImportedVariant(h, p, 1470,
      'Recipe for Disaster/Freeing Skrach Uglogwee', 'ranting-with-rantz-talking-to-rantz',
      ['I\'m trying to free Skrach, can you help?', 'No way am I doing that!']);
    assertLatestVarbit(p, 1904, 20, 'Rantz explaining Skrach is its own step (capture tick 547)');
    runImportedVariant(h, p, 1470,
      'Recipe for Disaster/Freeing Skrach Uglogwee', 'ranting-with-rantz-talking-to-rantz-after-refusing-to-help-him',
      ['Actually, I don\'t need to talk to you...sorry.']);
    assertLatestVarbit(p, 1904, 20, 'closing the follow-up dialogue does not erase or advance a milestone');
    runImportedVariant(h, p, 1470,
      'Recipe for Disaster/Freeing Skrach Uglogwee', 'ranting-with-rantz-talking-to-rantz',
      ['I\'m trying to free Skrach, can you help?', 'Ok, I\'ll do it.']);
    assertLatestVarbit(p, 1904, 30, 'Rantz acceptance is 30 (capture tick 582)');
    assertLatestVarbit(p, 1905, 1, 'Rantz by the tree shows from 30');
    assertLatestVarbit(p, 1908, 0, 'the boat only comes with the chompy (capture: 1908 with 100)');

    // The rest of varp 684 follows the progress (capture ticks 663-1073).
    for (const [progress, expected] of [[50, { 1906: 2, 1907: 0, 1908: 0 }], [60, { 1906: 3 }], [70, { 1906: 4 }],
      [80, { 1906: 4, 1907: 1 }], [90, { 1906: 5, 1908: 0 }], [100, { 1906: 5, 1907: 1, 1908: 1 }]]) {
      p.attrs.set('recipe-for-disaster:skrach-progress', progress);
      sync({ player: p });
      for (const [varbit, value] of Object.entries(expected)) assertLatestVarbit(p, Number(varbit), value, `${varbit} at ${progress}`);
    }
    const line = custom(h, 'npc-dialogue:line').find(handler => handler.name === 'dialogueLine');
    const toadLine = { player: p, npcId: 6259, text: "Ok then you's creature...you's use da big blowers on da fatsie toady." };
    line(toadLine);
    assertLatestVarbit(p, 1904, 100, 'not as the chain is built');
    toadLine.before();
    assertLatestVarbit(p, 1904, 110, 'Rantz explaining the balloon toad is 110 (capture tick 1306)');

    // The free ride: the flag once the boat lands at the Feldip Hills (capture tick 1073).
    h.api.onCustomEvent('ferries:travel', (request) => {
      request.handled = true;
      custom(h, 'ferries:departed').forEach((handler) => handler({ player: request.player, route: request.route }));
    });
    const action = custom(h, 'npc-dialogue:action').find(handler => handler.name === 'dialogueAction');
    const ride = { player: p, npcId: core.NpcIdentifiers.OGRE_BOAT, stepId: 'tOD_lg', handled: false };
    action(ride);
    assert.equal(ride.handled, true);
    assert.ok(p.messages.includes('You accept a free ride from Fycie and Bugs on the makeshift boat.'));
    custom(h, 'ferries:arrived').forEach((handler) => handler({ player: p, route: 'ogre-boat-feldip' }));
    assertLatestVarbit(p, 1909, 1, 'the free ride records the cache free-ride flag');
  } finally {
    h.restoreTranscripts();
  }
});

test('Sir Amik QH varbit advances at the imported Aris clue and Cook recipe boundaries', () => {
  const h = harness();
  const p = dialoguePlayer();
  try {
    h.quest.setStage(p, 4);
    const sync = custom(h, 'player:bootstrap-complete').find(handler => handler.name === 'syncQuestState'
      && handler.toString().includes('syncRescueQuestVarbits'));
    sync({ player: p });
    assertLatestVarbit(p, 1910, 0);

    runImportedVariant(h, p, core.NpcIdentifiers.ARIS_3,
      'Recipe for Disaster/Freeing Sir Amik Varze', 'starting-out-inspecting-sir-amik-varze');
    assertLatestVarbit(p, 1910, 5, 'the imported inspection explanation advances to the Cook step');

    runImportedVariant(h, p, core.NpcIdentifiers.COOK,
      'Recipe for Disaster/Freeing Sir Amik Varze', 'starting-out-talking-to-the-cook',
      ['Protecting the Dwarf', 'More...']);
    assertLatestVarbit(p, 1910, 5, 'opening a different rescue recipe does not advance Sir Amik');
    runImportedVariant(h, p, core.NpcIdentifiers.COOK,
      'Recipe for Disaster/Freeing Sir Amik Varze', 'starting-out-talking-to-the-cook',
      ['Protecting Sir Amik Varze', 'More...']);
    assertLatestVarbit(p, 1910, 10, 'the exact Sir Amik recipe branch reaches the later QH route');
    sync({ player: p });
    assertLatestVarbit(p, 1910, 10, 'the Cook milestone persists across login replay');
  } finally {
    h.restoreTranscripts();
  }
});

test('Awowogei QH stages follow imported dialogue and earned meal items', () => {
  const h = harness();
  const p = dialoguePlayer();
  const itemId = core.ItemIdentifiers;
  const random = Math.random;
  try {
    h.quest.setStage(p, 4);
    const sync = custom(h, 'player:bootstrap-complete').find(handler => handler.name === 'syncQuestState'
      && handler.toString().includes('syncRescueQuestVarbits'));
    sync({ player: p });
    assertLatestVarbit(p, 1914, 0);

    // RFD-KingAwowogei: 5 on Aris's inspect line (tick 44), 10 once the King has refused (562), 20 once
    // the monkeys have told the recipe (701).
    runImportedVariant(h, p, core.NpcIdentifiers.ARIS_3,
      'Recipe for Disaster/Freeing King Awowogei', 'starting-out-inspecting-king-awowogei');
    assertLatestVarbit(p, 1914, 5);
    runImportedVariant(h, p, core.NpcIdentifiers.AWOWOGEI,
      'Recipe for Disaster/Freeing King Awowogei', 'ape-atoll-king-awowogei');
    assertLatestVarbit(p, 1914, 10);
    p.equipment.set(core.Equipment.AMULET_SLOT, itemId.MSPEAK_AMULET);
    const talk = h.npcInteraction.find(([name]) => name === 'Mizaru')?.[1]?.['Talk-to'];
    assert.ok(talk);
    runRegisteredTranscript(h, p, core.NpcIdentifiers.MIZARU, talk,
      ['Who are you?', 'So What exactly are you doing here?', "That's all for the moment."]);
    assertLatestVarbit(p, 1914, 20);

    // Ticks 706-906: a Talk-to with the ordinary banana, then the nuts, plays each showing; both are kept.
    p.items.set(itemId.BANANA, 1);
    p.items.set(itemId.MONKEY_NUTS, 1);
    runRegisteredTranscript(h, p, core.NpcIdentifiers.MIZARU, talk);
    assertLatestVarbit(p, 1915, 10);
    runRegisteredTranscript(h, p, core.NpcIdentifiers.MIZARU, talk);
    assertLatestVarbit(p, 1916, 10);
    assertLatestVarbit(p, 1914, 20);
    assert.deepEqual([p.items.get(itemId.BANANA), p.items.get(itemId.MONKEY_NUTS)], [1, 1]);

    const death = h.npcDeath.find(handler => handler.name === 'handleBigSnakeDeath');
    death({ killer: p, npcId: core.NpcIdentifiers.BIG_SNAKE });
    assertLatestVarbit(p, 1917, 10, 'the source-named snake fact survives independently of inventory');
    assert.ok(h.ground.some(([, item]) => item.getId() === itemId.SNAKE_CORPSE), 'the corpse drops on the ground (tick 3884)');
    p.items.set(itemId.SNAKE_CORPSE, 1);
    p.items.set(itemId.SLICED_RED_BANANA, 1);
    const items = h.itemOnItem.find(handler => handler.name === 'handleAwowogeiItems');
    items({ player: p, usedItemId: itemId.SNAKE_CORPSE, usedWithItemId: itemId.SLICED_RED_BANANA, handled: false });
    assertLatestVarbit(p, 1914, 20, 'one ingredient alone does not complete the recipe');
    p.items.set(itemId.TCHIKI_NUT_PASTE, 1);
    items({ player: p, usedItemId: itemId.SNAKE_CORPSE, usedWithItemId: itemId.SLICED_RED_BANANA, handled: false });
    assertLatestVarbit(p, 1914, 30);

    p.equipment.set(core.Equipment.WEAPON_SLOT, itemId.ZOMBIE_MONKEY_GREEGREE);
    p.setLocation(3055, 5484, 0);
    const roast = h.objectInteraction.find(([handler]) => handler.name === 'handleAwowogeiObjects')?.[0];
    const roastEvent = { player: p, objectId: 16077, itemId: itemId.RAW_STUFFED_SNAKE,
      object: { getDefinition: () => ({ getName: () => 'Hot rocks', getExamine: () => 'Hot cooking rocks' }) }, handled: false };
    Math.random = () => 0;
    roast(roastEvent);
    assert.equal(roastEvent.handled, true);
    for (let tick = 0; tick < 4; tick++) core.TaskManager.process();
    assertLatestVarbit(p, 1914, 40);
    sync({ player: p });
    assertLatestVarbit(p, 1914, 40, 'prepared-dish progress is durable across login replay');
  } finally {
    Math.random = random;
    h.restoreTranscripts();
  }
});

test('all eight rescue hand-ins reach the Culinaromancer portal', () => {
  const h = harness();
  try {
    const p = makePlayer();
    h.quest.setStage(p, 4);
    p.attrs.set('quest.points', 167);
    for (const key of ['fishing_contest', 'goblin_diplomacy', 'big_chompy_bird_hunting', 'biohazard',
      'demon_slayer', 'murder_mystery', 'nature_spirit', 'witchs_house', 'gertrudes_cat',
      'shadow_of_the_storm', 'monkey_madness_i', 'family_crest', 'heroes_quest', 'lost_city',
      'merlins_crystal', 'shield_of_arrav', 'dragon_slayer_i', 'shilo_village', 'jungle_potion',
      'druidic_ritual', 'underground_pass', 'plague_city', 'waterfall_quest', 'desert_treasure_i',
      'horror_from_the_deep']) completeQuest(h, p, key);
    runtime.getRegisteredQuests().findLast(entry => entry.key === 'legends_quest')?.setStage(p, 5);

    const handIn = h.itemOnNpc.find(handler => handler.name === 'rescueByItem');
    assert.ok(handIn);
    const ids = core.ItemIdentifiers;
    p.equipment.set(core.Equipment.AMULET_SLOT, ids.MSPEAK_AMULET);
    p.attrs.set('recipe-for-disaster:evil-dave-recipe', { red: 1, orange: 1, brown: 1, yellow: 1 });
    p.attrs.set('recipe-for-disaster:evil-dave-stew', { doses: { red: 1, orange: 1, brown: 1, yellow: 1 } });
    p.attrs.set('recipe-for-disaster:evil-dave-state', 4);
    const legs = [
      [core.NpcIdentifiers.MOUNTAIN_DWARF, ids.DWARVEN_ROCK_CAKE_2, 1],
      [core.NpcIdentifiers.GENERAL_WARTFACE_5, ids.SLOP_OF_COMPROMISE, 2],
      [core.NpcIdentifiers.PIRATE_PETE_3, ids.COOKED_FISHCAKE, 4],
      [core.NpcIdentifiers.LUMBRIDGE_GUIDE_4, ids.CAKE_OF_GUIDANCE, 8],
      [core.NpcIdentifiers.EVIL_DAVE_3, ids.SPICY_STEW, 16],
      [core.NpcIdentifiers.SKRACH_UGLOGWEE, ids.COOKED_JUBBLY, 32],
      [core.NpcIdentifiers.SIR_AMIK_VARZE_3, ids.BRULEE_SUPREME, 64],
      [core.NpcIdentifiers.AWOWOGEI, ids.STUFFED_SNAKE, 128],
    ];
    let flags = 0;
    const rescueKeys = [
      'mountain-dwarf', 'goblins', 'pirate-pete', 'lumbridge-guide',
      'evil-dave', 'skrach-uglogwee', 'sir-amik', 'king-awowogei',
    ];
    const rescueVarbits = [
      [1892, 60], [1867, 40], [1895, 110], [1896, 5],
      [1878, 5], [1904, 170], [1910, 20], [1914, 50],
    ];
    const incomplete = { player: p, rescue: 'king-awowogei', complete: false };
    h.api.emitCustomEvent('recipe-for-disaster:rescue-status', incomplete);
    assert.equal(incomplete.complete, false, 'unrescued member remains incomplete');
    for (const [npcId, itemId, flag] of legs) {
      p.items.set(itemId, 1);
      const event = { player: p, npcId, itemId, handled: false };
      handIn(event);
      assert.equal(event.handled, true, `hand-in for flag ${flag}`);
      assert.equal(p.items.get(itemId) ?? 0, 0, `item consumed for flag ${flag}`);
      flags |= flag;
      assert.equal(Number(p.attrs.get('recipe-for-disaster:rescues')), flags);
      const index = Math.log2(flag);
      assert.ok(p.log.some(([method, varbit, value]) => method === 'sendVarbit'
        && varbit === rescueVarbits[index][0] && value === rescueVarbits[index][1]),
      `QH rescue varbit for ${rescueKeys[index]} reaches its completion endpoint`);
      const query = { player: p, rescue: rescueKeys[index], complete: false };
      h.api.emitCustomEvent('recipe-for-disaster:rescue-status', query);
      assert.equal(query.complete, true, `public rescue query reports ${rescueKeys[index]}`);
    }
    assert.equal(flags, 255);
    assert.equal(p.attrs.get('quest.points'), 175);

    // RFD-Finish: the finale starts at the dining room's own portal loc (12354 at 3209,3218); its fights, Aris's call back
    // and the completion are played in a real world in tests/rfd-culinaromancer-finale.test.cjs.
    const portal = h.objectInteraction.find(([handler]) => typeof handler === 'function' && handler.name === 'usePortal')?.[0];
    assert.ok(portal, 'the finale portal handler is registered');
    const elsewhere = { player: p, objectId: 12354, location: { x: 3000, y: 3000, z: 0 }, handled: false };
    assert.equal(portal(elsewhere), false, 'another copy of the loc is not the finale portal');
    const oldPortal = { player: p, objectId: core.ObjectIdentifiers.PORTAL, location: { x: 3209, y: 3218, z: 0 }, handled: false };
    assert.equal(portal(oldPortal), false, 'main\'s old global Portal (4150) is gone');
    p.attrs.set('quest.points', 174);
    const short = { player: p, objectId: 12354, location: { x: 3209, y: 3218, z: 0 }, handled: false };
    assert.equal(portal(short), true);
    assert.equal(short.handled, true, 'the portal refuses a player short of the requirements');
    p.attrs.set('quest.points', 175);
    assert.equal(h.quest.getStage(p), 4, 'all eight rescue flags alone cannot complete RFD');
  } finally {
    h.restoreTranscripts();
  }
});

test('RFD Rantz yields to Big Chompy until the Skrach prerequisite is complete', () => {
  const h = harness();
  try {
    const p = makePlayer();
    h.quest.setStage(p, 4);
    const rantz = h.npcInteraction.find(([name, actions]) => name === 'Rantz'
      && actions?.['Talk-to']?.name === 'rantzTalk')?.[1]?.['Talk-to'];
    assert.ok(rantz);
    const event = { player: p, npcId: core.NpcIdentifiers.RANTZ, clickType: 1,
      definition: { getActions: () => ['Talk-to'] }, handled: false };
    assert.equal(rantz(event), false, 'RFD does not own Rantz before Big Chompy');
    assert.equal(event.handled, false);
    const chompyVariants = h.variants.filter(handler => handler.name === 'selectVariant')
      .map(handler => handler({ player: p, npcId: core.NpcIdentifiers.RANTZ, pages: [] }))
      .filter(Boolean);
    assert.ok(chompyVariants.some(choice => choice.page === 'Big Chompy Bird Hunting'),
      'the generic Big Chompy Rantz variant remains selectable');

    completeQuest(h, p, 'big_chompy_bird_hunting');
    const early = { player: p, npcId: core.NpcIdentifiers.RANTZ, clickType: 1,
      definition: { getActions: () => ['Talk-to'] }, handled: false };
    assert.equal(rantz(early), false, 'before Aris sends the player (1904 10), Rantz stays with Big Chompy');
    p.attrs.set('recipe-for-disaster:skrach-progress', 10);
    const rfd = { player: p, npcId: core.NpcIdentifiers.RANTZ, clickType: 1,
      definition: { getActions: () => ['Talk-to'] }, handled: false };
    assert.equal(rantz(rfd), true, 'RFD claims Rantz in its canonical rescue window');
    assert.equal(rfd.handled, true);
    assert.deepEqual(h.transcriptCalls.at(-1).slice(3, 5),
      ['Recipe for Disaster/Freeing Skrach Uglogwee', 'ranting-with-rantz-talking-to-rantz']);
  } finally {
    h.restoreTranscripts();
  }
});

test('Amik black dragon drops the token with its loot, and 1912 is set as it is picked up (RFD-SirAmikVarze 1493-1499)', () => {
  const h = harness();
  try {
    const p = makePlayer();
    h.quest.setStage(p, 4);
    p.attrs.set('recipe-for-disaster:amik-state', 1);
    p.setLocation(2461, 4367, 0);
    const verdict = (itemId) => {
      const request = { player: p, npc: {}, npcId: core.NpcIdentifiers.BLACK_DRAGON, itemId, allowed: undefined };
      h.custom['npc-drops:quest-item'].forEach(handler => handler(request));
      return request.allowed;
    };
    assert.equal(verdict(core.ItemIdentifiers.DRAGON_TOKEN), true, 'the lair dragon table drops the token');
    const death = h.npcDeath.find(handler => handler.name === 'handleAmikCombatDrop');
    death({ killer: p, npc: { getId: () => core.NpcIdentifiers.BLACK_DRAGON }, npcId: core.NpcIdentifiers.BLACK_DRAGON });
    assert.equal(p.items.get(core.ItemIdentifiers.DRAGON_TOKEN) ?? 0, 0, 'the kill itself gives nothing');
    assert.equal(h.ground.length, 0);

    const pickup = h.groundPickup.find(handler => handler.name === 'handleAmikPickup');
    p.setFull(true);
    pickup({ player: p, groundItemId: core.ItemIdentifiers.DRAGON_TOKEN, handled: false });
    assert.notEqual(p.attrs.get('recipe-for-disaster:amik-dragon-drop'), true, 'a full bag picks nothing up');
    p.setFull(false);
    pickup({ player: p, groundItemId: core.ItemIdentifiers.DRAGON_TOKEN, handled: false });
    assertLatestVarbit(p, 1912, 1, 'chickenquest_dragon_drop on pickup');
    pickup({ player: p, groundItemId: core.ItemIdentifiers.EVIL_CHICKENS_EGG, handled: false });
    assertLatestVarbit(p, 1913, 1, 'chickenquest_chicken_dead on the egg\'s pickup');

    p.items.set(core.ItemIdentifiers.DRAGON_TOKEN, 1);
    assert.equal(verdict(core.ItemIdentifiers.DRAGON_TOKEN), false, 'no second token while one is owned');
    p.setLocation(2900, 9800, 0);
    p.items.delete(core.ItemIdentifiers.DRAGON_TOKEN);
    assert.equal(verdict(core.ItemIdentifiers.DRAGON_TOKEN), false, 'not outside the lair');
    assert.equal(verdict(core.ItemIdentifiers.EVIL_CHICKENS_EGG), true, 'the egg follows the subquest');
  } finally {
    h.restoreTranscripts();
  }
});

test('imported Murphy fishbowl branch grants the diving gear through registered dispatch', () => {
  const h = harness();
  try {
    const p = makePlayer();
    h.quest.setStage(p, 4);
    p.attrs.set('recipe-for-disaster:pirate-state', 1);
    p.items.set(core.ItemIdentifiers.EMPTY_FISHBOWL, 1);
    const murphy = h.npcInteraction.find(([name]) => name === 'Murphy')?.[1]?.['Talk-to'];
    assert.ok(murphy);
    const event = { player: p, npcId: core.NpcIdentifiers.MURPHY, clickType: 1,
      definition: { getActions: () => ['Talk-to'] }, handled: false };
    assert.equal(murphy(event), true);
    assert.equal(event.handled, true);
    const call = h.transcriptCalls.at(-1);
    const page = 'Recipe for Disaster/Freeing Pirate Pete';
    const variant = 'asking-about-giant-crabs-talking-to-murphy-again';
    assert.deepEqual(call.slice(3, 5), [page, variant]);
    const raw = importedVariant(h, page, variant);
    assert.ok(!JSON.stringify(raw).includes('2UA9Sd'), 'the current import no longer has the obsolete marker');
    const importedNode = findStepById(raw, 'FY6rCP')[0];
    assert.ok(importedNode, 'the imported variant carries the FY6rCP node');
    assert.equal(importedNode.type, 'message');
    assert.match(importedNode.text, /attaches some tubes/);
    assert.equal(call.length, 5, 'the canonical transcript tree is used unchanged');
    const answer = h.conditions.find(handler => handler.name === 'answerCondition');
    const pages = [{ page }];
    assert.equal(answer({ player: p, npcId: core.NpcIdentifiers.MURPHY,
      text: 'If the player has a fishbowl:', pages }), true);
    p.items.delete(core.ItemIdentifiers.EMPTY_FISHBOWL);
    assert.equal(answer({ player: p, npcId: core.NpcIdentifiers.MURPHY,
      text: 'If the player has a fishbowl:', pages }), false);
    p.items.set(core.ItemIdentifiers.EMPTY_FISHBOWL, 1);
    const action = h.custom['npc-dialogue:action'].find(handler => handler.name === 'handleAction');
    assert.ok(action);
    const fit = { player: p, npcId: core.NpcIdentifiers.MURPHY, pages: [{ page }], stepId: 'FY6rCP', handled: false };
    action(fit);
    assert.equal(p.items.get(core.ItemIdentifiers.EMPTY_FISHBOWL) ?? 0, 0);
    assert.equal(p.items.get(core.ItemIdentifiers.DIVING_APPARATUS), 1);
    assert.equal(p.items.get(core.ItemIdentifiers.FISHBOWL_HELMET), 1);
    assert.equal(Number(p.attrs.get('recipe-for-disaster:pirate-state')) & 2, 2);

    const full = makePlayer();
    h.quest.setStage(full, 4);
    full.attrs.set('recipe-for-disaster:pirate-state', 1);
    full.items.set(core.ItemIdentifiers.EMPTY_FISHBOWL, 1);
    full.setFull(true);
    const blocked = { player: full, npcId: core.NpcIdentifiers.MURPHY, pages: [{ page }], stepId: 'FY6rCP', handled: false };
    action(blocked);
    assert.equal(blocked.handled, true);
    assert.equal(blocked.end, true);
    assert.equal(full.items.get(core.ItemIdentifiers.EMPTY_FISHBOWL), 1, 'fishbowl preserved without space');
    assert.equal(full.items.get(core.ItemIdentifiers.DIVING_APPARATUS) ?? 0, 0);
  } finally {
    h.restoreTranscripts();
  }
});

test('imported Murphy lost-gear branches restore each item independently without a fishbowl', () => {
  const h = harness();
  try {
    const p = makePlayer();
    h.quest.setStage(p, 4);
    p.attrs.set('recipe-for-disaster:pirate-state', 3);
    const murphy = h.npcInteraction.find(([name]) => name === 'Murphy')?.[1]?.['Talk-to'];
    const answer = h.conditions.find(handler => handler.name === 'answerCondition');
    const line = h.custom['npc-dialogue:line'].find(handler => handler.name === 'handleMurphyGearReceipt');
    assert.ok(murphy && answer && line);
    const page = 'Recipe for Disaster/Freeing Pirate Pete';
    const variant = 'asking-about-giant-crabs-talking-to-murphy-again-again';
    const pages = [{ page }];
    const lostHelmet = importedConditionText(h, page, variant, 'quMxI5');
    const lostApparatus = importedConditionText(h, page, variant, 'JH1Rzn');
    const fullHelmet = importedConditionText(h, page, variant, '2hAlI1');
    const fullApparatus = importedConditionText(h, page, variant, '0EUWB6');
    const branch = () => {
      h.transcriptCalls.length = 0;
      const event = { player: p, npcId: core.NpcIdentifiers.MURPHY, clickType: 1,
        definition: { getActions: () => ['Talk-to'] }, handled: false };
      assert.equal(murphy(event), true);
      assert.equal(event.handled, true);
      const call = h.transcriptCalls.at(-1);
      assert.deepEqual(call.slice(3, 5), [page, variant]);
      return importedVariant(h, page, variant);
    };
    const ask = text => answer({ player: p, npcId: core.NpcIdentifiers.MURPHY, text, pages });
    const dispatch = text => {
      const event = { player: p, npcId: core.NpcIdentifiers.MURPHY, pages, text, handled: false };
      line(event);
      return event;
    };
    const stage = h.quest.getStage(p);

    // Lost helmet only: apparatus is still held, and no fishbowl is needed.
    p.items.set(core.ItemIdentifiers.DIVING_APPARATUS, 1);
    branch();
    assert.equal(ask(lostHelmet), true);
    assert.equal(ask(lostApparatus), false);
    assert.equal(ask(fullHelmet), false);
    dispatch("Sure, here you go. Try not to lose this one, I'm not a very good glassblower.");
    assert.equal(p.items.get(core.ItemIdentifiers.FISHBOWL_HELMET), 1);
    assert.equal(p.items.get(core.ItemIdentifiers.DIVING_APPARATUS), 1);
    assert.equal(p.items.get(core.ItemIdentifiers.EMPTY_FISHBOWL) ?? 0, 0);
    assert.equal(h.quest.getStage(p), stage);
    assert.equal(Number(p.attrs.get('recipe-for-disaster:rescues')) || 0, 0);

    // Full bag: no item, no stage/flag change, and the same branch works later.
    p.items.delete(core.ItemIdentifiers.FISHBOWL_HELMET);
    p.setFull(true);
    assert.equal(ask(fullHelmet), true);
    dispatch("Sure, here you go. Try not to lose this one, I'm not a very good glassblower.");
    assert.equal(p.items.get(core.ItemIdentifiers.FISHBOWL_HELMET) ?? 0, 0);
    assert.equal(h.quest.getStage(p), stage);
    p.setFull(false);
    dispatch("Sure, here you go. Try not to lose this one, I'm not a very good glassblower.");
    assert.equal(p.items.get(core.ItemIdentifiers.FISHBOWL_HELMET), 1);

    // Lost apparatus only: helmet is still held, no fishbowl is consumed.
    p.items.delete(core.ItemIdentifiers.DIVING_APPARATUS);
    branch();
    assert.equal(ask(lostHelmet), false);
    assert.equal(ask(lostApparatus), true);
    assert.equal(ask(fullApparatus), false);
    dispatch('Here, have this one. Only dropped once!');
    assert.equal(p.items.get(core.ItemIdentifiers.DIVING_APPARATUS), 1);
    assert.equal(p.items.get(core.ItemIdentifiers.FISHBOWL_HELMET), 1);
    assert.equal(p.items.get(core.ItemIdentifiers.EMPTY_FISHBOWL) ?? 0, 0);

    // Full bag on the apparatus branch is equally retryable.
    p.items.delete(core.ItemIdentifiers.DIVING_APPARATUS);
    p.setFull(true);
    assert.equal(ask(fullApparatus), true);
    dispatch('Here, have this one. Only dropped once!');
    assert.equal(p.items.get(core.ItemIdentifiers.DIVING_APPARATUS) ?? 0, 0);
    assert.equal(h.quest.getStage(p), stage);
    p.setFull(false);
    dispatch('Here, have this one. Only dropped once!');
    assert.equal(p.items.get(core.ItemIdentifiers.DIVING_APPARATUS), 1);
    assert.equal(h.quest.getStage(p), stage);
    assert.equal(Number(p.attrs.get('recipe-for-disaster:rescues')) || 0, 0);
  } finally {
    h.restoreTranscripts();
  }
});

test('real imported Murphy run grants gear from FY6rCP and leaves the no-fishbowl branch alone', () => {
  const h = harness();
  try {
    const murphy = h.npcInteraction.find(([name]) => name === 'Murphy')?.[1]?.['Talk-to'];
    assert.ok(murphy);
    const choice = ['Talk about Recipe for Disaster.', 'Not just yet.'];

    const p = dialoguePlayer();
    h.quest.setStage(p, 4);
    p.attrs.set('recipe-for-disaster:pirate-state', 1);
    p.items.set(core.ItemIdentifiers.EMPTY_FISHBOWL, 1);
    // RFD-PiratePete: an item box with the helmet, not a chat message.
    const gearTexts = runRegisteredTranscript(h, p, core.NpcIdentifiers.MURPHY, murphy, choice);
    assert.ok(gearTexts.some(text => text.includes('Murphy attaches some tubes')), JSON.stringify(gearTexts));
    assert.equal(p.items.get(core.ItemIdentifiers.EMPTY_FISHBOWL) ?? 0, 0);
    assert.equal(p.items.get(core.ItemIdentifiers.DIVING_APPARATUS), 1);
    assert.equal(p.items.get(core.ItemIdentifiers.FISHBOWL_HELMET), 1);
    assert.equal(Number(p.attrs.get('recipe-for-disaster:pirate-state')) & 2, 2);
    assert.equal(h.quest.getStage(p), 4);

    const noFishbowl = dialoguePlayer();
    h.quest.setStage(noFishbowl, 4);
    noFishbowl.attrs.set('recipe-for-disaster:pirate-state', 1);
    const noFishbowlTexts = runRegisteredTranscript(h, noFishbowl, core.NpcIdentifiers.MURPHY, murphy, choice);
    assert.ok(noFishbowlTexts.some(text => text.includes('whenever you want me to get you some diving')),
      JSON.stringify(noFishbowlTexts));
    assert.ok(!noFishbowl.messages.some(text => text.includes('Murphy attaches some tubes')));
    assert.equal(noFishbowl.items.get(core.ItemIdentifiers.DIVING_APPARATUS) ?? 0, 0);
    assert.equal(noFishbowl.items.get(core.ItemIdentifiers.FISHBOWL_HELMET) ?? 0, 0);
    assert.equal(Number(noFishbowl.attrs.get('recipe-for-disaster:pirate-state')), 1);

    const full = dialoguePlayer();
    h.quest.setStage(full, 4);
    full.attrs.set('recipe-for-disaster:pirate-state', 1);
    full.items.set(core.ItemIdentifiers.EMPTY_FISHBOWL, 1);
    full.setFull(true);
    runRegisteredTranscript(h, full, core.NpcIdentifiers.MURPHY, murphy, choice);
    assert.ok(full.messages.some(text => text.includes('Make room and bring Murphy a fishbowl')), JSON.stringify(full.messages));
    assert.equal(full.items.get(core.ItemIdentifiers.EMPTY_FISHBOWL), 1, 'fishbowl is kept when the bag is full');
    assert.equal(full.items.get(core.ItemIdentifiers.DIVING_APPARATUS) ?? 0, 0);
    assert.equal(full.items.get(core.ItemIdentifiers.FISHBOWL_HELMET) ?? 0, 0);
    assert.equal(Number(full.attrs.get('recipe-for-disaster:pirate-state')), 1);
    assert.equal(h.quest.getStage(full), 4);
  } finally {
    h.restoreTranscripts();
  }
});

test('the Wise Old Man briefing replays after cancel and claims only its accepted boundary', () => {
  const h = harness();
  try {
    const p = dialoguePlayer();
    h.quest.setStage(p, 4);
    p.attrs.set('recipe-for-disaster:amik-state', 1);
    const wise = h.npcInteraction.find(([name]) => name === 'Wise Old Man')?.[1]?.['Talk-to'];
    assert.ok(wise);
    const variant = h.variants.find(handler => handler.name === 'selectVariant');
    const pages = [{ page: 'Recipe for Disaster/Freeing Sir Amik Varze' }];
    assert.deepEqual(variant({ player: p, npcId: core.NpcIdentifiers.WISE_OLD_MAN, pages }), {
      page: 'Recipe for Disaster/Freeing Sir Amik Varze',
      variant: 'finding-the-lair-talking-to-the-wise-old-man',
    });
    runtime.startTranscript = (...args) => {
      h.transcriptCalls.push(args);
      return h.realStartTranscript(...args);
    };
    const event = { player: p, npcId: core.NpcIdentifiers.WISE_OLD_MAN, clickType: 1,
      definition: { getActions: () => ['Talk-to'] }, handled: false };
    assert.equal(wise(event), true);
    assert.equal(event.handled, true);
    assert.deepEqual(h.transcriptCalls.at(-1).slice(3, 5), ['Recipe for Disaster/Freeing Sir Amik Varze',
      'finding-the-lair-talking-to-the-wise-old-man']);
    assert.equal(p.attrs.get('recipe-for-disaster:amik-wom-briefed'), undefined,
      'opening the conversation does not consume the briefing');
    const cancelBriefing = () => {
      p.getPacketSender().sendInterfaceRemoval();
      custom(h, 'interface:closed').forEach(handler => handler({ player: p }));
    };
    cancelBriefing();
    const reopened = { player: p, npcId: core.NpcIdentifiers.WISE_OLD_MAN, clickType: 1,
      definition: { getActions: () => ['Talk-to'] }, handled: false };
    assert.equal(wise(reopened), true, 'cancel leaves the accepted briefing available');
    assert.ok(p.manager.getCurrent(), 'reopening starts the imported transcript again');
    cancelBriefing();
    runRegisteredTranscript(h, p, core.NpcIdentifiers.WISE_OLD_MAN, wise,
      ['Could I have some free stuff, please?', 'Ok, what do you want me to do?']);
    assert.equal(p.attrs.get('recipe-for-disaster:amik-wom-briefed'), undefined,
      'the repeated text in the different free-stuff branch is not the accepted briefing');
    runRegisteredTranscript(h, p, core.NpcIdentifiers.WISE_OLD_MAN, wise,
      'Is there anything I can do for you?');
    assert.equal(p.attrs.get('recipe-for-disaster:amik-wom-briefed'), undefined,
      'the unrelated jobs option is not the Evil Chicken briefing');
    const lines = runRegisteredTranscript(h, p, core.NpcIdentifiers.WISE_OLD_MAN, wise,
      ["I'd just like to ask you something.", 'Strange beasts', 'The Evil Chicken', 'Thanks, maybe some other time.']);
    assert.ok(lines.some(text => text.includes('very powerful creatures to guard his lair.')), JSON.stringify(lines));
    assert.equal(p.attrs.get('recipe-for-disaster:amik-wom-briefed'), 1);
    const later = { player: p, npcId: core.NpcIdentifiers.WISE_OLD_MAN, clickType: 1,
      definition: { getActions: () => ['Talk-to'] }, handled: false };
    assert.equal(wise(later), false, 'later quest hooks can use the Wise Old Man after the brief');
    assert.equal(later.handled, false);
    assert.equal(variant({ player: p, npcId: core.NpcIdentifiers.WISE_OLD_MAN, pages }), null);
  } finally {
    h.restoreTranscripts();
  }
});

test('goblin slop can be recovered after the first one is lost', () => {
  const h = harness();
  try {
    const p = makePlayer();
    h.quest.setStage(p, 4);
    p.attrs.set('recipe-for-disaster:goblin-state', 6);
    const page = 'Recipe for Disaster/Freeing the Goblin generals';
    const variant = 'finishing-up-talking-to-the-burnt-goblin-cook-after-receiving-the-slop-of-compromise';
    const answer = h.conditions.find(handler => handler.name === 'answerCondition');
    const pages = [{ page }];
    const still = importedConditionText(h, page, variant, 'B1T4-s');
    const lost = importedConditionText(h, page, variant, 'wBHjhm');
    assert.equal(answer({ player: p, npcId: core.NpcIdentifiers.GOBLIN_COOK, text: still, pages }), false);
    assert.equal(answer({ player: p, npcId: core.NpcIdentifiers.GOBLIN_COOK, text: lost, pages }), true,
      'an empty inventory naturally selects the lost-slop branch');
    assert.deepEqual(h.variants.find(handler => handler.name === 'selectVariant')({ player: p, npcId: core.NpcIdentifiers.GOBLIN_COOK,
      pages }), { page, variant });
    const receive = { player: p, npcId: core.NpcIdentifiers.GOBLIN_COOK, stepId: 'oV__ZZ', kind: 'message', handled: false };
    custom(h, 'npc-dialogue:action').forEach(handler => handler(receive));
    assert.equal(receive.handled, true);
    assert.deepEqual(receive.box?.items, [core.ItemIdentifiers.SLOP_OF_COMPROMISE], 'the new slop is shown in an item box');
    assert.equal(p.items.get(core.ItemIdentifiers.SLOP_OF_COMPROMISE), 1);
    assert.equal(Number(p.attrs.get('recipe-for-disaster:goblin-state')) & 4, 4);
    assert.equal(answer({ player: p, npcId: core.NpcIdentifiers.GOBLIN_COOK, text: still, pages }), true);
    assert.equal(answer({ player: p, npcId: core.NpcIdentifiers.GOBLIN_COOK, text: lost, pages }), false);
  } finally {
    h.restoreTranscripts();
  }
});

test('the Awowogei snake pit entrance moves the player and the rope exit climbs them out', () => {
  const h = harness();
  try {
    const p = makePlayer();
    h.quest.setStage(p, 4);
    p.setLocation(2922, 2720, 0);
    const handler = h.objectInteraction.find(([name]) => typeof name === 'function' && name.name === 'handleAwowogeiSnakePit')?.[0];
    assert.ok(handler);
    const enter = { player: p, objectId: core.ObjectIdentifiers.PIT_3, clickType: 1,
      definition: { getActions: () => ['Enter'] }, handled: false };
    assert.equal(handler(enter), true);
    assert.equal(enter.handled, true);
    // RFD-KingAwowogei ticks 3817-3821: the warning menu first, then the pit at 3023,5488.
    const [, , , , variant, select] = h.transcriptCalls.at(-1);
    assert.equal(variant, 'ape-atoll-snake-dungeon');
    const steps = select(runtime.getTranscript?.('Recipe for Disaster/Freeing King Awowogei', 'ape-atoll-snake-dungeon')
      ?? [{ type: 'action', text: 'The player enters the dungeon.', id: '4To5Fe' }]);
    assert.ok(JSON.stringify(steps).includes('recipe-for-disaster:awowogei-snake-pit'));
    const action = custom(h, 'npc-dialogue:action').find(handler => handler.name === 'handleAwowogeiAction');
    const entering = { player: p, action: 'recipe-for-disaster:awowogei-snake-pit', handled: false };
    action(entering);
    assert.equal(entering.handled, true);
    assert.deepEqual(p.moves.at(-1), [3023, 5488, 0]);
    p.setLocation(3024, 5489, 0);
    // The exit is Ladders' rope climb (#5846): animation, then the move and the box on arrival.
    const climbs = [];
    h.api.onCustomEvent('ladders:climbUp', event => climbs.push(event));
    const exit = { player: p, objectId: core.ObjectIdentifiers.ROPE_21, clickType: 1,
      definition: { getActions: () => ['Climb'] }, handled: false };
    assert.equal(handler(exit), true);
    assert.equal(exit.handled, true);
    assert.equal(climbs.length, 1);
    assert.equal(climbs[0].player, p);
    const to = climbs[0].destination;
    assert.deepEqual([to.getX(), to.getY(), to.getZ()], [2922, 2720, 0], 'tick 3960');
    assert.deepEqual(p.moves.at(-1), [3023, 5488, 0], 'no instant move');
    assert.equal(typeof climbs[0].onArrival, 'function');
  } finally {
    h.restoreTranscripts();
  }
});

/** Plays on from an open line or menu, as runRegisteredTranscript does once its handler has run. */
function continueTalk(player, choices, texts = []) {
  for (let step = 0; step < 300 && (player.manager.getCurrent() || player.prompt); step++) {
    if (player.prompt) {
      const prompt = player.prompt;
      const wanted = typeof choices === 'function' ? choices(prompt.options, texts)
        : choices.find(option => prompt.options.includes(option));
      assert.ok(wanted, `missing choice in ${JSON.stringify(prompt.options)} after ${JSON.stringify(texts)}`);
      player.prompt = null;
      prompt.pairs[prompt.options.indexOf(wanted) * 2 + 1]();
      continue;
    }
    const text = player.manager.getCurrent()?.getText?.();
    if (text) texts.push(text);
    player.manager.advance();
  }
  return texts;
}

function guideTraiborn(h) {
  const traiborn = h.npcInteraction.find(([name]) => name === 'Wizard Traiborn')?.[1]?.['Talk-to'];
  assert.ok(traiborn);
  return traiborn;
}

function guidePlayer(h, { state = 0, stage = 2, items = [] } = {}) {
  const p = dialoguePlayer();
  h.quest.setStage(p, 4);
  p.attrs.set('recipe-for-disaster:guide-state', state);
  p.attrs.set('recipe-for-disaster:guide-stage', stage);
  for (const id of items) p.items.set(id, 1);
  return p;
}

const GUIDE_ASK = 'Ask about helping the Lumbridge Guide.';

test('Traiborn replaces lost enchanted ingredients one exchange at a time (RFD-LumbridgeGuide ticks 1874-1914, 2147-2158)', () => {
  const h = harness();
  try {
    const traiborn = guideTraiborn(h);
    const ids = core.ItemIdentifiers;
    const given = 7 | 8;

    const milk = guidePlayer(h, { state: given, stage: 3, items: [ids.ENCHANTED_EGG, ids.ENCHANTED_FLOUR] });
    const milkTexts = runRegisteredTranscript(h, milk, core.NpcIdentifiers.WIZARD_TRAIBORN, traiborn, GUIDE_ASK);
    assert.deepEqual(milkTexts.slice(1, 5), ['What should I be doing now?', 'Sleeping?', 'No I mean in regards to making the cake.', 'Ah, bake it!']);
    assert.ok(milkTexts.includes('I lost the milk!'), JSON.stringify(milkTexts));
    assert.ok(!milkTexts.includes('I lost the flour!'), 'only the lost ingredient is replaced');
    assert.equal(milkTexts.at(-1), 'Thank you.', 'one replacement is thanked for');
    assert.equal(milk.items.get(ids.ENCHANTED_MILK), 1);

    const kept = guidePlayer(h, { state: given, stage: 3, items: [ids.ENCHANTED_EGG, ids.ENCHANTED_FLOUR, ids.ENCHANTED_MILK] });
    const keptTexts = runRegisteredTranscript(h, kept, core.NpcIdentifiers.WIZARD_TRAIBORN, traiborn, GUIDE_ASK);
    assert.ok(!keptTexts.some(text => text.startsWith('I lost')));
    assert.equal(keptTexts.at(-1), 'Thank you.');

    // The raw mix holds all three: nothing is lost.
    const mixed = guidePlayer(h, { state: given, stage: 3, items: [ids.RAW_GUIDE_CAKE] });
    assert.ok(!runRegisteredTranscript(h, mixed, core.NpcIdentifiers.WIZARD_TRAIBORN, traiborn, GUIDE_ASK)
      .some(text => text.startsWith('I lost')));

    // Tick 2147: the cake lost after baking brings all three back, with no thanks at the end.
    const cake = guidePlayer(h, { state: given, stage: 4 });
    const cakeTexts = runRegisteredTranscript(h, cake, core.NpcIdentifiers.WIZARD_TRAIBORN, traiborn, GUIDE_ASK);
    assert.deepEqual(cakeTexts.slice(1, 3), ['I made the cake... but I lost it.', "Oopsy daisy! You'll have to make another one!"]);
    assert.deepEqual(cakeTexts.filter(text => text.startsWith('I lost')), ['I lost the egg!', 'I lost the flour!', 'I lost the milk!']);
    assert.ok(!cakeTexts.includes('Thank you.'));
    for (const id of [ids.ENCHANTED_EGG, ids.ENCHANTED_FLOUR, ids.ENCHANTED_MILK]) assert.equal(cake.items.get(id), 1);

    const baked = guidePlayer(h, { state: given, stage: 4, items: [ids.CAKE_OF_GUIDANCE] });
    assert.equal(runRegisteredTranscript(h, baked, core.NpcIdentifiers.WIZARD_TRAIBORN, traiborn, GUIDE_ASK).at(-1), 'Who knows!?');
  } finally {
    h.restoreTranscripts();
  }
});

test('Traiborn offers the egg first, and Maybe later leaves it (RFD-LumbridgeGuide ticks 674-681)', () => {
  const h = harness();
  try {
    const ids = core.ItemIdentifiers;
    const p = guidePlayer(h, { items: [ids.EGG, ids.BUCKET_OF_MILK, ids.POT_OF_FLOUR] });
    const texts = runRegisteredTranscript(h, p, core.NpcIdentifiers.WIZARD_TRAIBORN, guideTraiborn(h), [GUIDE_ASK, 'Maybe later.']);
    assert.deepEqual(texts.slice(1, 4), ['Hi!', 'Brought any ingredients?', 'Yes, an egg!']);
    assert.deepEqual(texts.slice(-3), ['Maybe later.', 'Okie dokey, watch out for evil cows.', 'Erm, okay.']);
    assert.equal(p.items.get(ids.EGG), 1);

    const empty = guidePlayer(h, { state: 1 });
    const missing = runRegisteredTranscript(h, empty, core.NpcIdentifiers.WIZARD_TRAIBORN, guideTraiborn(h), GUIDE_ASK);
    assert.ok(missing.includes('A pot of flour.') && missing.includes('A bucket of milk.'));
    assert.ok(!missing.includes('An egg.'), 'Traiborn lists only what is still to be enchanted');
  } finally {
    h.restoreTranscripts();
  }
});

test('Traiborn milk quiz: three right answers in a row, a wrong one starts again (RFD-LumbridgeGuide ticks 1529-1625)', () => {
  const h = harness();
  try {
    const ids = core.ItemIdentifiers;
    const { QUESTIONS } = require('../plugins/quests/quests/LumbridgeGuide.RecipeForDisaster');
    // Each question by its text: the first answer given is wrong, then No thanks.
    const asked = (texts) => QUESTIONS.find(q => q.text === texts.at(-1));
    const pickWith = (right) => (options, texts) => {
      for (const fixed of [GUIDE_ASK, 'No thanks.', "Okay. I'm ready!"]) if (options.includes(fixed)) return fixed;
      const q = asked(texts);
      assert.ok(q, `a known question before ${JSON.stringify(options)}`);
      return q.options[right ? q.answer : (q.answer + 1) % q.options.length];
    };
    const miss = guidePlayer(h, { items: [ids.BUCKET_OF_MILK] });
    const missTexts = runRegisteredTranscript(h, miss, core.NpcIdentifiers.WIZARD_TRAIBORN, guideTraiborn(h), pickWith(false));
    assert.ok(missTexts.includes("That's not right. You'll have to start again."));
    assert.equal(miss.items.get(ids.BUCKET_OF_MILK), 1);
    assert.equal(miss.attrs.get('recipe-for-disaster:guide-quiz').tot, 0);

    // Ticks 1536-1539: a retry plays the player's line, then the rules with track 577, then question 1.
    const retry = guidePlayer(h, { items: [ids.BUCKET_OF_MILK] });
    let missed = false;
    const retryTexts = runRegisteredTranscript(h, retry, core.NpcIdentifiers.WIZARD_TRAIBORN, guideTraiborn(h), (options, texts) => {
      for (const fixed of [GUIDE_ASK, "Okay. I'm ready!"]) if (options.includes(fixed)) return fixed;
      const q = asked(texts);
      assert.ok(q);
      const right = missed;
      missed = true;
      return q.options[right ? q.answer : (q.answer + 1) % q.options.length];
    });
    const wrongAt = retryTexts.indexOf("That's not right. You'll have to start again.");
    assert.ok(wrongAt > 0);
    assert.equal(retryTexts[wrongAt + 1], "Okay. I'm ready!");
    assert.ok(retryTexts[wrongAt + 2].startsWith('Okay. You must answer 3 general questions'), JSON.stringify(retryTexts.slice(wrongAt, wrongAt + 4)));
    assert.equal(retryTexts[wrongAt + 3], '--- Question 1 ---');
    assert.equal(retry.attrs.get('recipe-for-disaster:guide-state') & 2, 2, 'three right after the retry enchant the milk');

    const p = guidePlayer(h, { items: [ids.BUCKET_OF_MILK] });
    const texts = runRegisteredTranscript(h, p, core.NpcIdentifiers.WIZARD_TRAIBORN, guideTraiborn(h), pickWith(true));
    for (const line of ['Correct! Good job! Two more to go.', 'Correct! Well done. One more to go.',
      "Correct! Well done. That's all three answered!", "That's correct.", '....Close enough. The milk has now been enchanted!']) {
      assert.ok(texts.includes(line), `${line} in ${JSON.stringify(texts)}`);
    }
    assert.equal(texts.at(-1), 'How dare you! Now get me the next ingredient! I will hold onto the Enchanted Milk for you until you need it.');
    assert.equal(p.items.get(ids.BUCKET_OF_MILK), 0);
    assert.equal(p.items.get(ids.ENCHANTED_MILK) ?? 0, 0, 'Traiborn keeps it until all three are enchanted');
    assert.equal(p.attrs.get('recipe-for-disaster:guide-state') & 2, 2);
    assertLatestVarbit(p, 1898, 1);
    assertLatestVarbit(p, 1902, 0);
    assertLatestVarbit(p, 1903, 2);
    assert.ok(p.log.some(([method, id]) => method === 'sendSong' && id === 577), 'the quiz track plays');
  } finally {
    h.restoreTranscripts();
  }
});

test('Traiborn flour quiz shows each item set and the last enchantment hands out all three (RFD-LumbridgeGuide ticks 1648-1858)', () => {
  const h = harness();
  try {
    const ids = core.ItemIdentifiers;
    const { SETS } = require('../plugins/quests/quests/LumbridgeGuide.RecipeForDisaster');
    const answer = (options, texts) => {
      const set = SETS.find(entry => entry.text === texts.at(-1));
      assert.ok(set, `a known set question before ${JSON.stringify(options)}`);
      return set.options[set.answer];
    };
    const p = guidePlayer(h, { state: 1 | 2, items: [ids.POT_OF_FLOUR] });
    const texts = runRegisteredTranscript(h, p, core.NpcIdentifiers.WIZARD_TRAIBORN, guideTraiborn(h), [GUIDE_ASK, 'Quiz me!']);
    assert.ok(texts.at(-1).startsWith('For enchanting this item you will be shown a selection of items'));
    for (let round = 0; round < 3; round++) {
      assert.ok(p.log.some(([method, id]) => method === 'sendInterface' && id === 264), 'the item set is shown');
      const button = { player: p, buttonId: (264 << 16) | 24, groupId: 264, childId: 24, handled: false };
      for (const handler of h.buttons) handler(button);
      assert.equal(button.handled, true);
      continueTalk(p, answer, texts);
    }
    for (const line of ["That's correct - onto the second set!", 'Correct - and now the third and final set:',
      'We shall make a wizard of you yet. I will hold onto the enchanted flour for you until you need it.',
      "So I've enchanted all three ingredients now?"]) {
      assert.ok(texts.includes(line), `${line} in ${JSON.stringify(texts)}`);
    }
    assert.equal(texts.at(-1), 'Thank you.');
    assert.equal(p.items.get(ids.POT_OF_FLOUR), 0);
    for (const id of [ids.ENCHANTED_EGG, ids.ENCHANTED_FLOUR, ids.ENCHANTED_MILK]) assert.equal(p.items.get(id), 1);
    assertLatestVarbit(p, 1896, 3);
    assertLatestVarbit(p, 1897, 1);
    assertLatestVarbit(p, 1899, 1);
  } finally {
    h.restoreTranscripts();
  }
});

test('an enchanted ingredient on the cake tin makes the raw mix (RFD-LumbridgeGuide tick 1945)', () => {
  const h = harness();
  try {
    const ids = core.ItemIdentifiers;
    const p = makePlayer();
    h.quest.setStage(p, 4);
    for (const id of [ids.ENCHANTED_EGG, ids.ENCHANTED_FLOUR, ids.ENCHANTED_MILK, ids.CAKE_TIN]) p.items.set(id, 1);
    const mix = h.itemOnItem.find(handler => handler.name === 'handleMix');
    const event = { player: p, usedItemId: ids.ENCHANTED_MILK, usedWithItemId: ids.CAKE_TIN, handled: false };
    mix(event);
    assert.equal(event.handled, true);
    for (const [id, amount] of [[ids.POT, 1], [ids.RAW_GUIDE_CAKE, 1], [ids.BUCKET, 1], [ids.CAKE_TIN, 0],
      [ids.ENCHANTED_EGG, 0], [ids.ENCHANTED_FLOUR, 0], [ids.ENCHANTED_MILK, 0]]) assert.equal(p.items.get(id) ?? 0, amount, `item ${id}`);
    assert.deepEqual(p.messages, ['You made an uncooked Cake of Guidance mix!']);
  } finally {
    h.restoreTranscripts();
  }
});

/** A pack with real slots (28), for the slot order the recording shows. */
function slotPack(p, layout) {
  const slots = Array(28).fill(-1);
  for (const [slot, id] of Object.entries(layout)) slots[Number(slot)] = id;
  const pack = {
    slots,
    getAmount: id => slots.filter(slot => slot === id).length,
    contains: id => slots.includes(id),
    getFreeSlots: () => slots.filter(slot => slot === -1).length,
    isFull: () => !slots.includes(-1),
    getSlotForItemId: id => slots.indexOf(id),
    adds: (id) => {
      const free = slots.indexOf(-1);
      if (free < 0) { p.messages.push('Not enough space in your inventory.'); return pack; }
      slots[free] = id;
      return pack;
    },
    deleteNumber: (id) => {
      const at = slots.indexOf(id);
      if (at >= 0) slots[at] = -1;
      return pack;
    },
    refreshItems: () => pack,
    getItems: () => slots.filter(id => id >= 0).map(id => ({ getId: () => id, getAmount: () => 1, getDefinition: () => ({ getWeight: () => 0 }) })),
  };
  p.getInventory = () => pack;
  return pack;
}

/** The flour quiz up to its first item set. */
function flourToDisplay(h, p) {
  const texts = runRegisteredTranscript(h, p, core.NpcIdentifiers.WIZARD_TRAIBORN, guideTraiborn(h), [GUIDE_ASK, 'Quiz me!']);
  assert.ok(texts.at(-1).startsWith('For enchanting this item you will be shown a selection of items'));
  return texts;
}

function pressSetButton(h, p) {
  const button = { player: p, buttonId: (264 << 16) | 24, groupId: 264, childId: 24, handled: false };
  for (const handler of h.buttons) handler(button);
  return button.handled;
}

test('closing the flour item set without its button ends the quiz (RFD-LumbridgeGuide ticks 1711, 1726)', () => {
  const h = harness();
  try {
    const ids = core.ItemIdentifiers;
    const p = guidePlayer(h, { state: 1 | 2, items: [ids.POT_OF_FLOUR] });
    p.getSession = () => ({ getCurrentMusicTrack: () => 85 });
    // One set already right: the Wiki's Escape "will reset that portion of the test".
    p.attrs.set('recipe-for-disaster:guide-quiz', { tot: 1, q1: 3, q2: 0, last: 3 });
    flourToDisplay(h, p);
    assertLatestVarbit(p, 6719, 2);
    const from = p.log.length;
    for (const handler of h.custom['interface:closed']) handler({ player: p, interfaceId: 264 });
    assertLatestVarbit(p, 6719, 0);
    assert.ok(!p.manager.getCurrent(), 'no question follows');
    assert.equal(p.prompt ?? null, null);
    assert.ok(p.log.slice(from).some(([method, id]) => method === 'sendSong' && id === 85), 'the area track comes back');
    assert.equal(pressSetButton(h, p), false, 'the quiz is over: Traiborn must be asked again');
    assert.equal(p.attrs.get('recipe-for-disaster:guide-quiz').tot, 0, 'the count starts again');
    assertLatestVarbit(p, 1902, 0);
    assert.equal(p.items.get(ids.POT_OF_FLOUR), 1);
  } finally {
    h.restoreTranscripts();
  }
});

test('a wrong flour answer goes back to the area track, and the retry repeats the rules (RFD-LumbridgeGuide ticks 1705-1710)', () => {
  const h = harness();
  try {
    const ids = core.ItemIdentifiers;
    const { SETS } = require('../plugins/quests/quests/LumbridgeGuide.RecipeForDisaster');
    const p = guidePlayer(h, { state: 1 | 2, items: [ids.POT_OF_FLOUR] });
    p.getSession = () => ({ getCurrentMusicTrack: () => 85 });
    const texts = flourToDisplay(h, p);
    assert.equal(pressSetButton(h, p), true);
    const wrongPick = (options, seen) => {
      const set = SETS.find(entry => entry.text === seen.at(-1));
      return set ? set.options[(set.answer + 1) % set.options.length] : 'Quiz me!';
    };
    let afterWrong = -1;
    const pickOnce = (options, seen) => {
      if (afterWrong < 0 && options.includes('Quiz me!')) afterWrong = p.log.length;
      return wrongPick(options, seen);
    };
    continueTalk(p, pickOnce, texts);
    assert.ok(texts.includes("Sorry, that's not right. You'll have to start again."));
    const wrongAt = p.log.findLastIndex(([method, id]) => method === 'sendSound' && id === 1031);
    assert.ok(wrongAt >= 0);
    assert.ok(p.log.slice(wrongAt).some(([method, id]) => method === 'sendSong' && id === 85), 'the area track');
    assert.ok(texts.at(-1).startsWith('For enchanting this item you will be shown a selection of items'), 'the rules again');
  } finally {
    h.restoreTranscripts();
  }
});

test('a quiz won without its raw ingredient enchants nothing (review of #8167, finding 3)', () => {
  const h = harness();
  try {
    const ids = core.ItemIdentifiers;
    const { SETS, QUESTIONS } = require('../plugins/quests/quests/LumbridgeGuide.RecipeForDisaster');

    // Flour: the pot goes during the last item set.
    const p = guidePlayer(h, { state: 1 | 2, items: [ids.POT_OF_FLOUR] });
    const texts = flourToDisplay(h, p);
    const right = (options, seen) => {
      const set = SETS.find(entry => entry.text === seen.at(-1));
      assert.ok(set);
      return set.options[set.answer];
    };
    for (let round = 0; round < 3; round++) {
      if (round === 2) p.items.set(ids.POT_OF_FLOUR, 0);
      assert.equal(pressSetButton(h, p), true);
      continueTalk(p, right, texts);
    }
    assert.ok(!texts.includes("That's correct."), JSON.stringify(texts.slice(-3)));
    assert.equal(p.attrs.get('recipe-for-disaster:guide-state'), 1 | 2);
    for (const id of [ids.ENCHANTED_EGG, ids.ENCHANTED_FLOUR, ids.ENCHANTED_MILK]) assert.equal(p.items.get(id) ?? 0, 0);
    assert.equal(pressSetButton(h, p), false, 'the quiz is over');

    // Milk: the bucket goes before the third answer; no win sting.
    const m = guidePlayer(h, { items: [ids.BUCKET_OF_MILK] });
    let answered = 0;
    const milkTexts = runRegisteredTranscript(h, m, core.NpcIdentifiers.WIZARD_TRAIBORN, guideTraiborn(h), (options, seen) => {
      for (const fixed of [GUIDE_ASK, "Okay. I'm ready!"]) if (options.includes(fixed)) return fixed;
      const q = QUESTIONS.find(entry => entry.text === seen.at(-1));
      assert.ok(q);
      if (++answered === 3) m.items.set(ids.BUCKET_OF_MILK, 0);
      return q.options[q.answer];
    });
    assert.ok(milkTexts.includes("Correct! Well done. That's all three answered!"));
    assert.ok(!milkTexts.includes("That's correct."));
    assert.equal(m.attrs.get('recipe-for-disaster:guide-state') & 2, 0);
    assert.ok(!m.log.some(([method, id]) => method === 'sendJingle' && id === 113), 'no win sting');
  } finally {
    h.restoreTranscripts();
  }
});

test('another quiz starts its count from nothing (review of #8167, finding 4)', () => {
  const h = harness();
  try {
    const ids = core.ItemIdentifiers;
    const { QUESTIONS } = require('../plugins/quests/quests/LumbridgeGuide.RecipeForDisaster');
    const p = guidePlayer(h, { items: [ids.BUCKET_OF_MILK] });
    p.attrs.set('recipe-for-disaster:guide-quiz', { tot: 2, q1: 8, q2: 10, last: 1 });
    const texts = runRegisteredTranscript(h, p, core.NpcIdentifiers.WIZARD_TRAIBORN, guideTraiborn(h), (options, seen) => {
      for (const fixed of [GUIDE_ASK, "Okay. I'm ready!"]) if (options.includes(fixed)) return fixed;
      const q = QUESTIONS.find(entry => entry.text === seen.at(-1));
      assert.ok(q);
      return q.options[q.answer];
    });
    assert.deepEqual(texts.filter(text => text.startsWith('--- Question')),
      ['--- Question 1 ---', '--- Question 2 ---', '--- Question 3 ---']);
    assert.ok(texts.includes('Correct! Good job! Two more to go.'));
  } finally {
    h.restoreTranscripts();
  }
});

test('the mix and the bake take the recorded slots, and a full pack keeps the tin (RFD-LumbridgeGuide ticks 1945, 2161, 1995, 2201)', () => {
  const h = harness();
  try {
    const ids = core.ItemIdentifiers;
    const mix = h.itemOnItem.find(handler => handler.name === 'handleMix');
    // Tick 1945: egg 7, flour 8, milk 9, tin 10. Tick 2161: egg 7, tin 8, flour 9, milk 10.
    for (const layout of [{ 7: ids.ENCHANTED_EGG, 8: ids.ENCHANTED_FLOUR, 9: ids.ENCHANTED_MILK, 10: ids.CAKE_TIN },
      { 7: ids.ENCHANTED_EGG, 8: ids.CAKE_TIN, 9: ids.ENCHANTED_FLOUR, 10: ids.ENCHANTED_MILK }]) {
      const p = makePlayer();
      h.quest.setStage(p, 4);
      const filler = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map(slot => [slot, ids.COINS]));
      const pack = slotPack(p, { ...filler, ...layout });
      const event = { player: p, usedItemId: ids.ENCHANTED_MILK, usedWithItemId: ids.CAKE_TIN, handled: false };
      mix(event);
      assert.equal(event.handled, true);
      assert.deepEqual(pack.slots.slice(7, 11), [ids.POT, ids.RAW_GUIDE_CAKE, ids.BUCKET, -1]);
    }

    // Ticks 1995/2201: the pot dropped from slot 7, the raw cake in 8: cake 7, tin 8.
    const cook = h.itemOnObject.find(handler => handler.name === 'handleRangeItem');
    const counts = [];
    h.api.onCustomEvent('cooking:count', event => counts.push(event));
    const p = makePlayer();
    h.quest.setStage(p, 4);
    const filler = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map(slot => [slot, ids.COINS]));
    const pack = slotPack(p, { ...filler, 8: ids.RAW_GUIDE_CAKE, 9: ids.BUCKET });
    const bake = { player: p, itemId: ids.RAW_GUIDE_CAKE, objectId: 114, handled: false };
    cook(bake);
    assert.equal(bake.handled, true);
    assert.deepEqual(pack.slots.slice(7, 10), [ids.CAKE_OF_GUIDANCE, ids.CAKE_TIN, ids.BUCKET]);
    assert.equal(counts.length, 1, 'cooking_success_count goes up');
    assert.equal(counts[0].burnt, false);

    // A full pack: refused before the animation, nothing lost.
    const full = makePlayer();
    h.quest.setStage(full, 4);
    const fullPack = slotPack(full, Object.fromEntries(Array.from({ length: 28 }, (_, slot) => [slot, slot === 3 ? ids.RAW_GUIDE_CAKE : ids.COINS])));
    const refused = { player: full, itemId: ids.RAW_GUIDE_CAKE, objectId: 114, handled: false };
    cook(refused);
    assert.equal(refused.handled, true);
    assert.equal(fullPack.slots[3], ids.RAW_GUIDE_CAKE);
    assert.ok(!full.log.some(([method]) => method === 'performAnimation'));
    assert.deepEqual(full.messages, ["You don't have enough inventory space."]);
    assert.equal(counts.length, 1);
  } finally {
    h.restoreTranscripts();
  }
});

test('Rantz ownership: OSF stages win, including after Skrach starts, and RFD resumes after', () => {
  const h = harness();
  const hooks = registerRealNpcHooks(['RecipeForDisaster', 'BigChompyBirdHunting', 'OneSmallFavour']);
  try {
    const p = makePlayer();
    h.quest.setStage(p, 4);
    const osf = runtime.getRegisteredQuests().findLast(entry => entry.key === 'one_small_favour');
    assert.ok(osf);
    const osfPage = 'One Small Favour';
    const event = () => ({ player: p, npc: { getId: () => 1470 }, npcId: 1470, clickType: 1,
      definition: { getId: () => 1470, getName: () => 'Rantz', getActions: () => ['Talk-to'] }, handled: false });
    const cases = [
      // Live varp 416: Tindel's ask (110), Rantz's (115), the lights switched on (130), the comfy mattress (135).
      [110, 'the-various-favours-are-asked-asking-rantz-the-ogre-for-a-mattress'],
      [115, 'the-various-favours-are-asked-asking-rantz-the-ogre-for-a-mattress-returning-to-rantz-without-completing-the-favour'],
      [130, 'heading-back-to-complete-the-favours-rantz-after-helping-with-the-gnome-glider'],
      [135, 'heading-back-to-complete-the-favours-rantz-after-losing-the-comfy-mattress'],
    ];

    // Big Chompy is incomplete; the canonical One Small Favour Rantz transcript
    // still owns its own stages (the wiki page offers no combined Big Chompy menu).
    for (const [stage, variant] of cases) {
      osf.setStage(p, stage);
      p.attrs.delete('recipe-for-disaster:skrach-state');
      h.transcriptCalls.length = 0;
      assert.equal(PluginManager.emitNpcInteraction(event()), true, `OSF stage ${stage} is handled`);
      assert.deepEqual(h.transcriptCalls.at(-1).slice(3, 5), [osfPage, variant]);
      assert.ok(!h.transcriptCalls.some(call => String(call[3]).startsWith('Recipe for Disaster')),
        `RFD does not claim Rantz at OSF stage ${stage}`);
    }

    // When OSF leaves its Rantz stages while Big Chompy is still incomplete, no
    // named hook claims Rantz and Big Chompy's generic variant remains selectable.
    osf.setStage(p, 140);
    const left = event();
    h.transcriptCalls.length = 0;
    assert.equal(PluginManager.emitNpcInteraction(left), false);
    assert.equal(left.handled, false);
    assert.equal(h.transcriptCalls.length, 0);
    const chompy = PluginManager.emitNpcDialogueVariant({
      player: p, npcId: 1470, pages: [{ page: 'Big Chompy Bird Hunting', variants: [] }],
    });
    assert.deepEqual(chompy, { page: 'Big Chompy Bird Hunting', variant: 'starting-off' },
      'the generic Big Chompy Rantz selector is reachable after OSF leaves');

    completeQuest(h, p, 'big_chompy_bird_hunting');

    // After Skrach is accepted, OSF still owns its mandatory Rantz stages.
    osf.setStage(p, 110);
    p.attrs.set('recipe-for-disaster:skrach-state', 1);
    h.transcriptCalls.length = 0;
    assert.equal(PluginManager.emitNpcInteraction(event()), true);
    assert.deepEqual(h.transcriptCalls.at(-1).slice(3, 5), [osfPage, cases[0][1]],
      'OSF wins at stage 110 even with RFD Skrach started');

    // OSF leaves the stage: RFD resumes its own Skrach dialogue.
    osf.setStage(p, 140);
    h.transcriptCalls.length = 0;
    assert.equal(PluginManager.emitNpcInteraction(event()), true);
    assert.deepEqual(h.transcriptCalls.at(-1).slice(3, 5),
      ['Recipe for Disaster/Freeing Skrach Uglogwee', 'ranting-with-rantz-talking-to-rantz-near-his-cave-after-agreeing-to-help-him'],
      'RFD resumes after OSF advances');

    p.attrs.delete('recipe-for-disaster:skrach-state');
    p.attrs.set('recipe-for-disaster:skrach-progress', 10);
    osf.setStage(p, osf.completionValue);
    h.transcriptCalls.length = 0;
    assert.equal(PluginManager.emitNpcInteraction(event()), true);
    assert.deepEqual(h.transcriptCalls.at(-1).slice(3, 5),
      ['Recipe for Disaster/Freeing Skrach Uglogwee', 'ranting-with-rantz-talking-to-rantz']);
  } finally {
    hooks.cleanup();
    h.restoreTranscripts();
  }
});

test('Inspecting Pirate Pete and King Awowogei sets their first stage as the live inspect does', () => {
  const h = harness();
  const p = dialoguePlayer();
  try {
    h.quest.setStage(p, 4);
    const sync = custom(h, 'player:bootstrap-complete').find(handler => handler.name === 'syncQuestState'
      && handler.toString().includes('syncRescueQuestVarbits'));
    sync({ player: p });
    assertLatestVarbit(p, 1895, 0);
    assertLatestVarbit(p, 1914, 0);
    // RFD-Start capture: 1895 0 -> 10 and 1914 0 -> 5 as each inspect conversation ends.
    runImportedVariant(h, p, core.NpcIdentifiers.ARIS_3,
      'Recipe for Disaster/Freeing Pirate Pete', 'starting-out-inspecting-pirate-pete');
    assertLatestVarbit(p, 1895, 10);
    runImportedVariant(h, p, core.NpcIdentifiers.ARIS_3,
      'Recipe for Disaster/Freeing King Awowogei', 'starting-out-inspecting-king-awowogei');
    assertLatestVarbit(p, 1914, 5);
    sync({ player: p });
    assertLatestVarbit(p, 1895, 10, 'the inspect stages persist across login replay');
    assertLatestVarbit(p, 1914, 5);
  } finally {
    h.restoreTranscripts();
  }
});

test('the Cook\'s time-bubble talk plays once and sets hundred_timebubble_exposition', () => {
  const h = harness();
  const p = dialoguePlayer();
  try {
    h.quest.setStage(p, 4);
    p.setAttribute('recipe-for-disaster:feast-seen', true);
    const sync = custom(h, 'player:bootstrap-complete').find(handler => handler.name === 'syncQuestState'
      && handler.toString().includes('syncRescueQuestVarbits'));
    sync({ player: p });
    assertLatestVarbit(p, 1854, 0);
    const page = "Recipe for Disaster/Another Cook's Quest";
    const first = runImportedVariant(h, p, core.NpcIdentifiers.COOK, page, 'recipe-for-success', ['Defeating the Culinaromancer', 'More...']);
    assert.ok(first.some(text => text.includes("time-bubble thing")), JSON.stringify(first.slice(0, 12)));
    assertLatestVarbit(p, 1854, 1, 'set on "So... I don\'t suppose you can remember..." (capture tick 1248)');
    const again = runImportedVariant(h, p, core.NpcIdentifiers.COOK, page, 'recipe-for-success', ['Defeating the Culinaromancer', 'More...']);
    assert.ok(!again.some(text => text.includes('time-bubble thing')), 'the first-time talk does not repeat');
    sync({ player: p });
    assertLatestVarbit(p, 1854, 1);
  } finally {
    h.restoreTranscripts();
  }
});

test('with Pirate Pete inspected, the first talk after the feast is still the Cook\'s time-bubble talk', () => {
  // RFD-Start: Pirate Pete inspected at tick 1006, then the Cook's first-time lines at 1242 and the pirate's recap
  // from the menu at 1256. The pirate page's own copy of the talk has no first-time lines.
  const h = harness();
  const p = dialoguePlayer();
  try {
    h.quest.setStage(p, 4);
    p.setAttribute('recipe-for-disaster:feast-seen', true);
    p.setAttribute('recipe-for-disaster:pirate-state', 16);
    const select = h.variants.find(handler => handler.name === 'selectVariant');
    const pages = [{ page: "Recipe for Disaster/Another Cook's Quest" }, { page: 'Recipe for Disaster/Freeing Pirate Pete' }];
    assert.deepEqual(select({ player: p, npcId: core.NpcIdentifiers.COOK, pages }),
      { page: "Recipe for Disaster/Another Cook's Quest", variant: 'recipe-for-success' });
    const first = runImportedVariant(h, p, core.NpcIdentifiers.COOK, "Recipe for Disaster/Another Cook's Quest", 'recipe-for-success',
      ['Protecting the Pirate', 'Where do I get Breadcrumbs?', 'Thanks!', 'More...']);
    assert.ok(first.includes('With the foods, and that big portal thingy, and everything!'), JSON.stringify(first.slice(0, 8)));
    assert.equal(p.getAttribute('recipe-for-disaster:timebubble-exposition'), true);
    // Later talks open the same menu; his recipe and ingredients are in rfd-cook-advice.test.cjs.
    assert.deepEqual(select({ player: p, npcId: core.NpcIdentifiers.COOK, pages }),
      { page: "Recipe for Disaster/Another Cook's Quest", variant: 'recipe-for-success' });
  } finally {
    h.restoreTranscripts();
  }
});

test('the Cook\'s "go and see the feast" line brings live\'s game message as it shows', () => {
  const h = harness();
  try {
    const p = dialoguePlayer();
    h.quest.setStage(p, 4);
    const event = { player: p, npcId: core.NpcIdentifiers.COOK,
      text: 'You absolutely MUST go through into the dining room just there and see the feast I have prepared.' };
    custom(h, 'npc-dialogue:line').forEach(handler => handler(event));
    assert.ok(!p.messages.some(m => m.startsWith('Honestly')), 'nothing until the line is shown');
    event.before();
    assert.equal(p.messages.at(-1), "Honestly, you must go and look at the amazing feast that's been prepared!",
      'RFD-Start capture tick 364');
  } finally {
    h.restoreTranscripts();
  }
});
