// Tower of Life against the user's revision 242.1 RSProx capture (TowerOfLife.bin; facts and ticks in
// docs/quests/tower-of-life/README.md). From server/: node --test tests/tower-of-life-capture.test.cjs
//
// The plugin is registered through the real PluginManager hooks; stages and inventory are set directly,
// and the puzzle tests replay the capture's own button presses.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test, before } = require('node:test');
require('./helpers/clean-hook-log.cjs');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
const runtime = require('../plugins/quests/QuestRuntime');
const core = PluginManager.getCoreApi();

const N = core.NpcIdentifiers;
const I = core.ItemIdentifiers;
const O = core.ObjectIdentifiers;
const FLAGS = 'quest.tower_of_life.flags';
const SCARED = 1 << 6;
const STAGE_VARBIT = 3337;
const dialogueData = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/definitions/npc-dialogues.json'), 'utf8'));
const towerVariants = dialogueData['Tower of Life'].variants;
const normalizeText = (text) => String(text).replace(/\s+/g, ' ').trim();

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  new NpcDefinitionLoader().load();
});
const transcriptCalls = [];
/** Called as a transcript starts, while its context (The Guns' drink) is set. */
let onTranscript = null;
const realStartTranscript = runtime.startTranscript;
runtime.startTranscript = (_api, _player, npcId, page, variant) => {
  transcriptCalls.push({ npcId, page, variant });
  onTranscript?.();
  return true;
};

const TEST_PLUGIN = 'TowerOfLifeCaptureTest';
const MIND_BAR_GROUP = 508;
const OVERLAY_HUD_UID = (161 << 16) | 8;

// Register through the real PluginManager hooks so every assertion below goes through
// the same dispatch path as the server. The previous test's hooks are removed first.
function clearTestHooks() {
  for (const name of [
    'npcDialogueVariantHooks', 'npcDialogueConditionHooks', 'npcInteractionHooks',
    'itemOnNpcHooks', 'loginHooks', 'interfaceActionClickHooks',
  ]) {
    const hooks = PluginManager[name];
    if (!Array.isArray(hooks)) continue;
    for (let index = hooks.length - 1; index >= 0; index--) {
      if (hooks[index]?.pluginName === TEST_PLUGIN) hooks.splice(index, 1);
    }
  }
  for (const [name, hooks] of PluginManager.customEventHooks) {
    const kept = hooks.filter((hook) => hook?.pluginName !== TEST_PLUGIN);
    if (kept.length) PluginManager.customEventHooks.set(name, kept);
    else PluginManager.customEventHooks.delete(name);
  }
}

function setup(options = {}) {
  clearTestHooks();
  transcriptCalls.length = 0;
  const tasks = [];
  const questCore = {
    ...core,
    CountdownTask: class { constructor(key, ticks, callback) { this.key = key; this.ticks = ticks; this.callback = callback; } },
    TaskManager: {
      submit(task) { tasks.push(task); },
      cancelTasks(key) { for (let i = tasks.length - 1; i >= 0; i--) if (tasks[i].key === key) tasks.splice(i, 1); },
    },
  };
  const custom = new Map();
  const emitted = [];
  const persistedAttributes = new Map();
  const variants = [];
  const conditions = [];
  const objects = new Map();
  const npcInteractions = [];
  const npcOptions = new Map();
  const itemOnNpc = [];
  const zoneEnter = [];
  const interfaceButtons = [];
  const addCustom = (name, handler) => {
    const list = custom.get(name) ?? [];
    list.push(handler);
    custom.set(name, list);
    const hooks = PluginManager.customEventHooks.get(name) ?? [];
    hooks.push({ pluginName: TEST_PLUGIN, handler });
    PluginManager.customEventHooks.set(name, hooks);
  };
  const customInterfaces = new Map();
  const api = new Proxy({
    registerCustomInterface(definition) { customInterfaces.set(definition.groupId, definition); },
    core: questCore,
    persistAttribute(key, defaultValue) { persistedAttributes.set(key, defaultValue); },
    onNpcDialogueVariant(handler) {
      variants.push(handler);
      PluginManager.npcDialogueVariantHooks.push({ pluginName: TEST_PLUGIN, handler });
    },
    onNpcDialogueCondition(handler) {
      conditions.push(handler);
      PluginManager.npcDialogueConditionHooks.push({ pluginName: TEST_PLUGIN, handler });
    },
    onCustomEvent(name, handler) { addCustom(name, handler); },
    emitCustomEvent(name, event) {
      emitted.push({ name, event });
      PluginManager.emitCustomEvent(name, event);
    },
    onNpcInteraction(handler, actions) {
      if (typeof handler === 'string') {
        npcOptions.set(handler, actions);
        return;
      }
      npcInteractions.push(handler);
      PluginManager.npcInteractionHooks.push({ pluginName: TEST_PLUGIN, handler });
    },
    onItemOnNpc(handler) {
      itemOnNpc.push(handler);
      PluginManager.itemOnNpcHooks.push({ pluginName: TEST_PLUGIN, handler });
    },
    onObjectInteraction(name, actions) { objects.set(name, actions); },
    onZoneEnter(_zone, handler) { zoneEnter.push(handler); },
    onPlayerLogin(handler) {
      PluginManager.loginHooks.push({ pluginName: TEST_PLUGIN, handler });
    },
    onInterfaceActionButton(buttonIds, handler) {
      const ids = new Set(Array.isArray(buttonIds) ? buttonIds : [buttonIds]);
      interfaceButtons.push({ buttonIds: [...ids], handler });
      PluginManager.interfaceActionClickHooks.push({ pluginName: TEST_PLUGIN, handler: (event) => {
        if (event.handled || !ids.has(event.buttonId)) return;
        if (handler(event) !== false) event.handled = true;
      } });
    },
  }, { get(target, key) { return key in target ? target[key] : () => {}; } });
  require('../plugins/quests/quests/TowerOfLife.Quest')(api);
  const quest = runtime.getRegisteredQuests().filter((entry) => entry.key === 'tower_of_life').at(-1);

  const attributes = new Map();
  const items = new Map();
  const equipment = new Map();
  const banked = new Map();
  const varbits = new Map();
  const messages = [];
  const xp = [];
  const rawModels = [];
  const positions = [];
  const subInterfaces = new Map();
  const subInterfaceSends = [];
  const fades = [];
  let cameraResets = 0;
  let full = false;
  let interfaceId = -1;
  let location = new core.Location(2649, 3225, 0);
  let area = null;

  const inventory = {
    getAmount: (id) => items.get(id) ?? 0,
    adds(id, amount = 1) {
      if (full && !items.has(id)) {
        messages.push("You don't have enough inventory space.");
        return false;
      }
      items.set(id, (items.get(id) ?? 0) + amount);
      return true;
    },
    forceAdd(_player, item) {
      items.set(item.getId(), (items.get(item.getId()) ?? 0) + item.getAmount());
      return true;
    },
    deleteNumber(id, amount = 1) {
      items.set(id, Math.max(0, (items.get(id) ?? 0) - amount));
      return true;
    },
    getFreeSlots: () => (full ? 0 : 28),
    getAddableAmount: () => (full ? 0 : 1),
    isFull: () => full,
    refreshItems() {},
  };

  const sender = new Proxy({
    sendVarbit(id, value) { varbits.set(id, value); return sender; },
    sendInterface(group) { interfaceId = group; return sender; },
    sendInterfaceRemoval() { interfaceId = -1; return sender; },
    sendSubInterface(targetUid, group, type = 1) {
      subInterfaces.set(group, { targetUid, type });
      subInterfaceSends.push([targetUid, group, type]);
      return sender;
    },
    closeSubInterface(targetUid) {
      for (const [group, mounted] of subInterfaces) {
        if (mounted.targetUid === targetUid) subInterfaces.delete(group);
      }
      return sender;
    },
    sendInterfaceDisplayState() { return sender; },
    // Script 948's args: [0, 255, 0, 0, cycles] fades out, [0, 0, 0, 255, cycles] fades in.
    mountSubInterface(_uid, group, _type, options) {
      if (group === 174) fades.push(options.postScripts[0].args[1] === 255 ? 'out' : 'in');
      return {};
    },
    sendCameraReset() { cameraResets++; return sender; },
    sendInterfaceRawModel(uid, model) { rawModels.push([uid, model, interfaceId]); return sender; },
    sendInterfacePosition(uid, x, y) { positions.push([uid, x, y]); return sender; },
    sendString() { return sender; },
    getChatboxGroupId: () => -1, getChatboxOwner: () => undefined,
  }, { get(target, key) { return key in target ? target[key] : () => sender; } });

  const statements = [];
  const animations = [];
  const dialogueManager = {
    isActive: () => false, getOwner: () => undefined, getCurrent: () => null, reset() {},
    startDialogues(chain) {
      for (const entry of [...chain.getDialogues().values()].sort((a, b) => a.getIndex() - b.getIndex())) {
        if (typeof entry.getText === 'function') statements.push(String(entry.getText()));
      }
    },
  };
  const player = {
    performAnimation: (animation) => animations.push(animation.getId?.() ?? animation.id ?? animation),
    performGraphic() {},
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getInventory: () => inventory,
    getEquipment: () => ({
      get: (slot) => equipment.get(slot) ?? null,
      getAmount: (id) => [...equipment.values()].filter((item) => item?.getId?.() === id).length,
      refreshItems() {},
    }),
    // Bank tab 0, for Bank.owns.
    getBanks: () => [{ getAmount: (id) => banked.get(id) ?? 0 }],
    getMovementQueue() { return { reset() { return this; }, setBlockMovement() { return this; } }; },
    setUntargetable() {},
    // An instance scene's area bookkeeping (the creation's copy of the tower).
    getArea: () => area, setArea: (next) => { area = next; },
    isPlayer: () => true, isNpc: () => false, getIndex: () => 1, getAsPlayer() { return player; },
    setPositionToFace() {}, setLocation: (next) => { location = next; },
    getSpellbook: () => ({ getInterfaceId: () => 218 }), getWeapon: () => ({ getCategory: () => 0 }),
    getPacketSender: () => sender,
    getInterfaceId: () => interfaceId,
    getDialogueManager: () => dialogueManager,
    getSkillManager: () => ({
      getCurrentLevel: () => options.constructionLevel ?? 99,
      getMaxLevel: () => options.constructionLevel ?? 99,
      addExperiences: (skill, amount) => xp.push([skill, amount]),
    }),
    getLocation: () => location,
    moveTo: (next) => { location = next; },
    getUsername: () => 'tower-of-life-capture',
    sendMessage: (message) => messages.push(message),
    isRegistered: () => true,
  };

  const action = (stepId, extra = {}) => {
    const event = { player, stepId, handled: false, ...extra };
    PluginManager.emitCustomEvent('npc-dialogue:action', event);
    return event;
  };
  const selectVariant = (npcId, npc = null) =>
    PluginManager.emitNpcDialogueVariant({ player, npcId, npc });
  const objectAction = (name, option, event) => {
    const handler = objects.get(name)?.[option];
    if (!handler) return null;
    const payload = { player, handled: false, ...event };
    handler(payload);
    return payload;
  };
  const npcInteraction = (npcId, clickType, npc = null) => {
    const event = {
      player,
      npc: npc ?? { getLocation: () => location, getContentId: () => npcId },
      npcId,
      clickType,
      handled: false,
    };
    PluginManager.emitNpcInteraction(event);
    return event.handled ? event : null;
  };
  const login = () => PluginManager.emitPlayerLogin({ player });
  /** The delays of the tasks queued now, in queue order. */
  // A scene's look at its own chat, asked anew each tick, stays queued.
  const steps = () => tasks.filter((task) => !task.key?.watch);
  const queuedTicks = () => steps().map((task) => task.ticks);
  const flushTasks = () => {
    for (let next = steps()[0]; next; next = steps()[0]) {
      tasks.splice(tasks.indexOf(next), 1);
      next.callback();
    }
  };
  const closeInterface = () => {
    const closed = interfaceId;
    interfaceId = -1;
    PluginManager.emitCustomEvent('interface:closed', { player, interfaceId: closed });
  };
  const interfaceAction = (buttonId) => {
    const event = { player, buttonId, action: 1, handled: false };
    PluginManager.emitInterfaceActionClick(event);
    return event;
  };

  return {
    npcOption: (name, option, event = {}) => { const payload = { player, handled: false, ...event }; npcOptions.get(name)?.[option]?.(payload); return payload; },
    quest, player, statements, animations, attributes, items, banked, equipment, varbits, messages, xp, rawModels, positions, emitted, transcriptCalls, custom, itemOnNpc, conditions,
    persistedAttributes,
    interfaceButtons, subInterfaces, subInterfaceSends, customInterfaces, action, selectVariant, objectAction, npcInteraction, login, closeInterface, interfaceAction, flushTasks, queuedTicks,
    getInterfaceId: () => interfaceId,
    fades, cameraResets: () => cameraResets,
    mindBarOpen: () => subInterfaces.has(MIND_BAR_GROUP),
    modelFor: (uid) => rawModels.filter(([target]) => target === uid).at(-1)?.[1],
    positionFor: (uid) => positions.filter(([target]) => target === uid).at(-1)?.slice(1),
    equipOutfit() {
      equipment.set(core.Equipment.HEAD_SLOT, { getId: () => I.HARD_HAT });
      equipment.set(core.Equipment.BODY_SLOT, { getId: () => I.BUILDERS_SHIRT });
      equipment.set(core.Equipment.LEG_SLOT, { getId: () => I.BUILDERS_TROUSERS });
      equipment.set(core.Equipment.FEET_SLOT, { getId: () => I.BUILDERS_BOOTS });
    },
    setFull(value) { full = value; },
    setLocation(x, y, z = 0) { location = new core.Location(x, y, z); },
  };
}


const STAGE = 'quest.tower_of_life.stage';
const SCALE = 'quest.tower_of_life.stage-scale';
const ui = (group, child) => (group << 16) | child;
/** The capture's presses, run-length: [component, count] (ticks 1593-1666, 2006-2185, 2443-2574). */
const PRESSURE_PRESSES = [[130, 2], [133, 6], [134, 7], [133, 2], [132, 7], [134, 4], [135, 5], [131, 4], [130, 3], [129, 4], [128, 2], [129, 4], [136, 2], [141, 2], [131, 1], [136, 1], [130, 2], [131, 3], [133, 4], [141, 1], [135, 4], [134, 1], [135, 2]];
const PIPE_PRESSES = [[11, 1], [17, 2], [19, 2], [21, 2], [23, 2], [15, 8], [17, 12], [19, 4], [21, 21], [13, 1], [15, 8], [17, 27], [19, 3], [17, 1], [21, 13], [11, 1], [10, 1], [15, 4], [23, 1], [21, 3], [23, 4], [17, 34], [21, 1], [9, 1], [15, 6], [17, 31], [21, 4], [19, 1], [21, 6], [12, 1], [15, 4], [17, 26], [23, 11]];
const CAGE_PRESSES = [[44, 1], [52, 1], [41, 1], [44, 1], [49, 1], [52, 1], [49, 1], [26, 3], [29, 3], [52, 1], [32, 1], [41, 1], [52, 2], [32, 1], [41, 1], [32, 1], [41, 1], [52, 1], [32, 1], [29, 1], [44, 3], [52, 3], [32, 1], [44, 1], [52, 1], [32, 1], [41, 1], [52, 1], [32, 1], [29, 1], [41, 1], [32, 1], [41, 1], [52, 1], [32, 1], [41, 1], [52, 2], [32, 1], [41, 1], [52, 3], [32, 1], [44, 1], [52, 1], [32, 1], [44, 1], [52, 2], [32, 1], [29, 1], [41, 1], [52, 1], [32, 1], [41, 1], [52, 1], [32, 1], [44, 1], [52, 1], [32, 1]];

function at(h, stage) {
  h.attributes.set(SCALE, 1);
  h.attributes.set(STAGE, stage);
}
function press(h, group, presses) {
  for (const [child, count] of presses) for (let i = 0; i < count; i++) h.interfaceAction(ui(group, child));
}
function line(h, npcId, text) {
  const request = { player: h.player, npcId, text, skip: false };
  PluginManager.emitCustomEvent('npc-dialogue:line', request);
  return request;
}
/** The line shown and continued: what it does then comes with neither its event nor its chain's build. */
function played(h, npcId, text) {
  const request = line(h, npcId, text);
  request.before?.();
  request.after?.();
}
const tally = (list, text) => list.filter((entry) => entry === text).length;

test('stages are tol_prog values, moved on the lines the capture moves them on (ticks 378, 460, 1130, 2955, 3291)', () => {
  const h = setup();
  at(h, 0);
  PluginManager.emitCustomEvent('npc-dialogue:hook', { player: h.player, npcId: N.EFFIGY, hook: 'quest:tower-of-life:start' });
  played(h, N.EFFIGY, 'Sure, why not.');
  assert.equal(h.quest.getStage(h.player), 2);
  assert.equal(h.varbits.get(STAGE_VARBIT), 2);
  played(h, N.BONAFIDO, 'Only builders are allowed in there, like.');
  assert.equal(h.quest.getStage(h.player), 2);
  played(h, N.BONAFIDO, "Okay. Come to me kitted out like a builder - hard hat, some boots, scruffy trousers and shirt - and I'll let ya try out ta be one ov us.");
  assert.equal(h.quest.getStage(h.player), 4);
  played(h, N.BONAFIDO, "Cosmic! I canna see no reason why ya can't go in t'tower now.");
  assert.equal(h.quest.getStage(h.player), 6);
  at(h, 11);
  played(h, N.EFFIGY, 'Good on you! I knew you would help us!');
  assert.equal(h.quest.getStage(h.player), 12);
  at(h, 14);
  played(h, N.HOMUNCULUS_2, 'Easy. You run down and I watching from here. I surprise right moment.');
  assert.equal(h.quest.getStage(h.player), 16);
  assert.equal(h.varbits.get(STAGE_VARBIT), 16);
});

test('the tower door asks for permission first, and the first way in is tol_prog 8 (ticks 294, 1289)', () => {
  const h = setup();
  at(h, 2);
  h.setLocation(2649, 3226, 0);
  const refused = { player: h.player, objectId: O.TOWER_DOOR, location: { x: 2649, y: 3225, z: 0 }, handled: false };
  PluginManager.emitCustomEvent('door:toggle', refused);
  assert.equal(refused.handled, true);
  assert.deepEqual(h.statements, ["You're going to need permission to enter this building."]);
  at(h, 6);
  h.equipOutfit();
  const pass = { player: h.player, objectId: O.TOWER_DOOR, location: { x: 2649, y: 3225, z: 0 }, handled: false };
  PluginManager.emitCustomEvent('door:toggle', pass);
  assert.equal(pass.handled, false, 'the door lets the builder through');
  assert.equal(h.quest.getStage(h.player), 8);
  h.flushTasks();
  assert.ok(h.transcriptCalls.some((call) => call.variant === 'unfinished-work-entering-the-tower-of-life'));
});

test('talk routing follows the capture by stage', () => {
  const h = setup();
  const pick = (npcId) => {
    const value = h.selectVariant(npcId);
    return typeof value === 'object' && value ? value.variant : value;
  };
  at(h, 0);
  assert.equal(pick(N.BONAFIDO), 'standard-dialogue-before-tower-of-life');
  assert.equal(pick(N.GUMMY), 'standard-dialogue-before-tower-of-life');
  at(h, 2);
  assert.equal(pick(N.BONAFIDO), 'getting-started-speaking-with-bonafido-the-head-builder');
  at(h, 4);
  assert.equal(pick(N.BLACK_EYE), 'accessing-the-tower-obtaining-hard-hat');
  assert.equal(pick(N.THE_GUNS), 'accessing-the-tower-obtaining-builder-s-shirt');
  h.items.set(I.BUILDERS_SHIRT, 1);
  assert.equal(pick(N.THE_GUNS), 'standard-dialogue-after-tower-of-life', 'tick 722: his own page once the shirt is had');
  at(h, 6);
  h.equipOutfit();
  assert.equal(pick(N.EFFIGY), 'getting-started-the-builders-on-strike-talking-to-effigy-again', 'tick 1187: "Guess what!"');
  assert.equal(pick(N.BLACK_EYE), 'standard-dialogue-after-tower-of-life', 'tick 1141');
  assert.equal(pick(N.GUMMY), 'standard-dialogue-after-tower-of-life', 'tick 1145');
  at(h, 11);
  assert.equal(pick(N.EFFIGY), 'finished-work-confronting-the-alchemists-effigy');
  at(h, 12);
  assert.equal(pick(N.EFFIGY), 'finished-work-confronting-the-alchemists-effigy-talking-to-effigy-again', 'tick 2960');
  assert.equal(pick(N.BONAFIDO), 'finished-work-talking-to-bonafido-again', 'tick 3018');
  assert.equal(pick(N.HOMUNCULUS_3), 'finished-work-freeing-the-homunculus-returning-to-it');
  at(h, 14);
  assert.equal(pick(N.HOMUNCULUS_3), 'finished-work-freeing-the-homunculus-leaving-and-talking-to-the-homunculus-before-helping-it', 'tick 3145');
  at(h, 17);
  assert.equal(pick(N.BONAFIDO), 'finished-work-freeing-the-homunculus-talking-to-bonafido-again', 'tick 3395');
  assert.equal(PluginManager.emitNpcDialogueVariant({ player: h.player, npcId: N.HOMUNCULUS, npc: { getLocation: () => new core.Location(3043, 4398, 0) } })?.variant
    ?? PluginManager.emitNpcDialogueVariant({ player: h.player, npcId: N.HOMUNCULUS, npc: { getLocation: () => new core.Location(3043, 4398, 0) } }),
  'finished-work-finishing-off-talking-to-the-homunculus-in-the-basement');
  at(h, 18);
  assert.equal(pick(N.BONAFIDO), 'standard-dialogue-after-tower-of-life', 'tick 3506');
});

test('crates rummage for eight ticks; crate 1 holds metal bars; no need once the machines work (ticks 1297-1314, 3047)', () => {
  const h = setup();
  at(h, 8);
  h.objectAction('Crate', 'Search', { objectId: O.CRATE_182, object: { getLocation: () => new core.Location(2647, 3223, 0) } });
  assert.deepEqual(h.animations, [5819]);
  assert.equal(h.items.get(I.METAL_BAR) ?? 0, 0);
  h.flushTasks();
  assert.equal(h.items.get(I.METAL_BAR), 1);
  assert.deepEqual(h.messages, ['You found something!']);
  assert.deepEqual(h.animations, [5819, 855]);
  for (const key of ['pressure', 'pipe', 'cage']) h.attributes.set(`quest.tower_of_life.${key}`, 2);
  h.objectAction('Crate', 'Search', { objectId: O.CRATE_189, object: { getLocation: () => new core.Location(2651, 3213, 0) } });
  assert.equal(h.messages.at(-1), 'You have no need to search the crates.');
});

test('a short machine build names the first missing material; a full one builds four ticks after the swing (ticks 2215, 2428-2432)', () => {
  const h = setup();
  at(h, 8);
  h.items.set(I.HAMMER, 1);
  h.items.set(I.SAW, 1);
  h.items.set(I.METAL_BAR, 4);
  h.items.set(I.BINDING_FLUID, 4);
  const short = h.action('Dl3PuF');
  assert.equal(short.handled, true);
  assert.deepEqual(h.statements, ['You need 5 metal bars to fix the machine.']);
  assert.equal(h.items.get(I.METAL_BAR), 4);
  h.items.set(I.METAL_BAR, 5);
  const built = h.action('Dl3PuF');
  assert.deepEqual(h.animations, [5846]);
  assert.equal(h.items.get(I.METAL_BAR), 5, 'the bars go with the progress, four ticks on');
  assert.equal(typeof built.wait, 'function');
  let resumed = false;
  built.wait(() => { resumed = true; });
  assert.equal(h.varbits.get(3340) ?? 0, 0);
  h.flushTasks();
  assert.equal(resumed, true);
  assert.equal(h.items.get(I.METAL_BAR), 0);
  assert.equal(h.varbits.get(3340), 1);
});

test('the pressure machine replays the capture: locked wheels, holes, plugs and the machine working (ticks 1590-1669)', () => {
  const h = setup();
  at(h, 8);
  h.attributes.set('quest.tower_of_life.pressure', 1);
  h.objectAction('Pressure machine', 'Fix', { objectId: O.PRESSURE_MACHINE });
  assert.equal(h.getInterfaceId(), 510);
  assert.deepEqual([3351, 3352, 3353, 3355].map((id) => h.varbits.get(id)), [3, 4, 1, 1]);
  assert.equal(h.varbits.get(7982), 1);
  press(h, 510, PRESSURE_PRESSES);
  assert.equal(tally(h.messages, "Pipe 2: The wheel won't budge. A lever will release it."), 10);
  assert.equal(tally(h.messages, "Pipe 4: The wheel won't budge. A lever will release it."), 16);
  assert.equal(tally(h.messages, "Pipe 3: There isn't enough pressure because of the hole!"), 6);
  assert.equal(tally(h.messages, "Pipe 1: There isn't enough pressure because of the hole!"), 4);
  assert.equal(tally(h.messages, "Pipe 4: There isn't enough pressure because of the hole!"), 1);
  assert.equal(tally(h.messages, "Pipe 3: You can't lower the pressure any further."), 5);
  for (const n of [1, 2, 3, 4]) assert.equal(tally(h.messages, `Pipe ${n}: The leak is blocked!`), 1);
  assert.deepEqual([3351, 3352, 3353, 3355].map((id) => h.varbits.get(id)), [5, 5, 5, 5]);
  assert.deepEqual([3347, 3348, 3349, 3350].map((id) => h.varbits.get(id)), [1, 1, 1, 1]);
  assert.equal(h.varbits.get(3338) ?? 1, 1, 'working three ticks after the last fill');
  h.flushTasks();
  assert.equal(h.varbits.get(3338), 2);
  assert.equal(h.messages.at(-1), 'The machine is working!');
  assert.deepEqual(h.statements, ['The machine is working!']);
  assert.equal(h.getInterfaceId(), -1);
});

test('the pipe machine replays the capture: 8-pixel moves, four turns and the lock within 9 pixels (ticks 2003-2189)', () => {
  const h = setup();
  at(h, 8);
  h.attributes.set('quest.tower_of_life.pipe', 1);
  h.objectAction('Pipe machine', 'Fix', { objectId: 21943 });
  assert.equal(h.getInterfaceId(), 511);
  assert.deepEqual(h.positionFor(ui(511, 10)), [356, 58]);
  assert.deepEqual(h.positionFor(ui(511, 9)), [402, 153]);
  assert.equal(h.modelFor(ui(511, 9)), 22544, 'piece 3 starts turned (its rotation-2 grey)');
  press(h, 511, PIPE_PRESSES.slice(0, 9));
  assert.deepEqual(h.positionFor(ui(511, 11)), [256, 60], 'piece 4 locks at (256,60) from (259,69), tick 2041');
  assert.equal(tally(h.messages, 'Please select a piece of pipe first.'), 1);
  press(h, 511, PIPE_PRESSES.slice(9));
  assert.equal(tally(h.messages, "You've already solved that piece!"), 1);
  assert.equal(tally(h.messages, 'Please select a piece of pipe first.'), 1, 'piece 1 stops at y 58 (ticks 2114-2115), so it locks on the last press');
  assert.deepEqual([10, 13, 9, 11, 12].map((child) => h.positionFor(ui(511, child))), [[83, 80], [126, 64], [159, 69], [256, 60], [237, 155]]);
  assert.equal(h.modelFor(ui(511, 9)), 22538);
  assert.equal(h.varbits.get(7981), 0, "tol_pipe5_rot went 1, 2, 3 and back to 0");
  assert.equal(h.varbits.get(3339) ?? 1, 1, 'working four ticks after the last lock');
  h.flushTasks();
  assert.equal(h.varbits.get(3339), 2);
  assert.equal(h.messages.at(-1), 'The machine is working!');
});

test('the cage replays the capture: wrong bars, any open slot of the side shown, and the turn before it is complete (ticks 2437-2582)', () => {
  const h = setup();
  at(h, 8);
  for (const key of ['pressure', 'pipe']) h.attributes.set(`quest.tower_of_life.${key}`, 2);
  h.attributes.set('quest.tower_of_life.cage', 1);
  h.objectAction('Cage', 'Fix', { objectId: 21941 });
  assert.equal(h.getInterfaceId(), 509);
  press(h, 509, CAGE_PRESSES);
  assert.equal(tally(h.messages, "You can't make bars smaller than that."), 1);
  assert.equal(tally(h.messages, "That's not going to work."), 4);
  assert.equal(tally(h.messages, 'You fix the part of the cage!'), 12);
  assert.equal(h.messages.at(-1), "It's complete!");
  assert.equal(h.modelFor(ui(509, 18)), 22494, 'the size-4 bar went to the second slot of side 3 first');
  h.flushTasks();
  assert.equal(h.varbits.get(3340), 2);
  assert.equal(h.varbits.get(3354), 1);
  assert.equal(h.messages.at(-1), 'The cage is complete!');
  assert.deepEqual(h.statements, ['The cage is complete!', 'The tower should be in working order now! Best go and tell Effigy!']);
});

test('the mind puzzle starts at 7, runs the questions round and ends at 0 or 14 (ticks 3094-3291)', () => {
  const h = setup();
  at(h, 12);
  const start = h.action('CrIrBk', { kind: 'message' });
  assert.equal(h.quest.getStage(h.player), 14);
  assert.equal(h.varbits.get(3358), 7);
  assert.deepEqual(start.box, { statement: true });
  assert.ok(h.mindBarOpen());
  // The capture's first talk: answer, by question, from tick 3100 on.
  const answers = [
    'Get some logs and a tinderbox.', 'Not too sure, I\'ve never seen it happen.', 'Eat, sleep, nothing that exciting.', 'Bury them.',
    "I'm not really much of a traveller, sorry.", 'People mix together ingredients in vials. The nutrients will help you.', 'Never seen one personally.',
    "Perhaps. I've never seen it myself, though.", "It's beyond me!", 'Coincidence - there is a lot of loose metal around.',
    'Try some Mining followed by Smithing.', "Don't be silly! You'd get burnt!", "Everything has a reason, even if you don't know what it is.",
    "I'm too laid back to really care, mate.", 'With the aid of 5 fire runes.',
  ];
  const ids = ['97eltZ', 'ZpSk5O', '2Dr--Z', 'yu4sTZ', 'uV-kVf', 'Qy-c4H', 'tErHx-', 'UzEfko', 'qUwTWj', 'TCOCmh', 'QHamRU', 'BGjV-n', 'VmKi9Z', 'xCAmQm', '97eltZ'];
  const seen = [];
  answers.forEach((option, i) => {
    const ask = (stepId) => h.conditions.map((handler) => handler({ player: h.player, npcId: 6155, stepId })).find((v) => v !== null && v !== undefined);
    // Only the question in turn is true: the transcript's condition run plays the first true one.
    assert.deepEqual(ids.slice(0, 14).map(ask).filter(Boolean).length, 1);
    assert.equal(ask(ids[i]), true);
    PluginManager.emitCustomEvent('npc-dialogue:choice', { player: h.player, npcId: 6155, option });
    seen.push(h.varbits.get(3358));
  });
  assert.deepEqual(seen, [8, 8, 8, 9, 9, 10, 10, 10, 10, 11, 12, 12, 13, 13, 12]);
  h.attributes.set('quest.tower_of_life.mind-align', 14);
  const fixed = h.action('yA27Qt');
  assert.equal(fixed.handled, true);
  assert.equal(fixed.end, undefined);
  assert.equal(h.mindBarOpen(), false);
  // The puzzle's camera goes with the overlay (capture tick 3284), not left on the Homunculus (#6485).
  assert.equal(h.cameraResets(), 1);
  assert.equal(line(h, N.HOMUNCULUS_3, 'I decided to root for magic.').text, 'I decided to root for logic.');
});

test('the trapdoor is locked until the scare, then opens a tick after the pull (ticks 2628, 3419-3422)', () => {
  const h = setup();
  at(h, 16);
  h.objectAction('Trapdoor', 'Open', { objectId: 21944, location: { x: 2648, y: 3212, z: 0 } });
  assert.deepEqual(h.statements, ['It seems to be locked.']);
  at(h, 17);
  h.objectAction('Trapdoor', 'Open', { objectId: 21944, location: { x: 2648, y: 3212, z: 0 } });
  assert.deepEqual(h.animations, [827]);
  assert.equal(h.varbits.get(3372) ?? 0, 0);
  h.flushTasks();
  assert.equal(h.varbits.get(3372), 1);
  // The Doors plugin asks first: the quest claims the trapdoor so it is not swung open like a door.
  const toggle = { player: h.player, objectId: 21944, location: { x: 2648, y: 3212, z: 0 }, handled: false };
  PluginManager.emitCustomEvent('door:toggle', toggle);
  assert.equal(toggle.handled, true);
  assert.equal(h.varbits.get(3372), 0, 'an open trapdoor closes');
});

test('the dungeon hand-in completes the quest and clears the puzzle varbits (tick 3442)', () => {
  const h = setup();
  at(h, 17);
  h.varbits.set(3351, 5);
  h.attributes.set('quest.tower_of_life.mind-align', 14);
  const done = h.action('mwkqoc');
  assert.equal(done.end, true);
  assert.equal(h.quest.isComplete(h.player), true);
  assert.equal(h.varbits.get(STAGE_VARBIT), 18);
  assert.equal(h.varbits.get(3351), 0);
  assert.equal(h.varbits.get(3358), 0);
});

// The pickpocket itself is the Thieving plugin's (tests/tower-of-life-boots.test.cjs plays it through the real engine);
// the quest swaps in the boots while they are due, and the boots bring the flag and the beckon line (ticks 691-692).
test("No fingers' boots: the quest swaps in the boots pickpocket while they are due, and the boots set the flag", () => {
  const h = setup();
  const builder = { key: 'builder', name: 'builder', always: [{ id: I.TRIANGLE_SANDWICH, name: 'Triangle sandwich', amount: 1 }] };
  const swap = (npcId = N.NO_FINGERS) => {
    const request = { player: h.player, npcId, target: builder };
    PluginManager.emitCustomEvent('thieving:pickpocket-target', request);
    return request.target;
  };
  const ASKED = 1 << 9;
  at(h, 4);
  assert.equal(swap(), builder, 'not yet refused');
  h.attributes.set(FLAGS, ASKED);
  const boots = swap();
  assert.equal(boots.fixedChance, 1 / 4);
  assert.equal(boots.successLine, "You pick the man's pocket...and find some boots!");
  assert.deepEqual(boots.always.map((item) => item.id), [I.BUILDERS_BOOTS]);
  assert.equal(boots.key, 'builder', 'the rest is the builder pickpocket');
  assert.equal(swap(N.BLACK_EYE), builder, 'only No fingers');
  for (const [where, own] of [['carried', () => h.items.set(I.BUILDERS_BOOTS, 1)], ['worn', () => h.equipment.set(core.Equipment.FEET_SLOT, { getId: () => I.BUILDERS_BOOTS })], ['banked', () => h.banked.set(I.BUILDERS_BOOTS, 1)]]) {
    own();
    assert.equal(swap(), builder, where);
    h.items.delete(I.BUILDERS_BOOTS); h.equipment.clear(); h.banked.clear();
  }
  at(h, 17);
  h.attributes.set(FLAGS, 0);
  assert.equal(swap(), builder, 'stage 17, not refused');
  at(h, 18);
  assert.notEqual(swap(), builder, 'after the quest: no refusal needed');
  h.banked.set(I.BUILDERS_BOOTS, 1);
  assert.equal(swap(), builder, 'after the quest, owned');
  h.banked.clear();
  at(h, 4);
  PluginManager.emitCustomEvent('thieving:looted', { player: h.player, target: 'builder', loot: [{ id: I.BUILDERS_BOOTS, amount: 1 }] });
  assert.ok((h.attributes.get(FLAGS) & (1 << 3)) !== 0, 'FLAG_BOOTS');
  assert.deepEqual(h.messages, ["Try the beckon emote while wearing an item of builders' clothing!"]);
  PluginManager.emitCustomEvent('thieving:looted', { player: h.player, target: 'builder', loot: [{ id: I.TRIANGLE_SANDWICH, amount: 1 }] });
  assert.equal(h.messages.length, 1, 'a sandwich brings no line');
});

// ::quest reset leaves the flags behind: before the outfit stage the login clears tol_nofingers_asked too, so the
// boots wait for his refusal again.
test('before the outfit stage, the login clears tol_nofingers_asked', () => {
  const h = setup();
  at(h, 0);
  h.attributes.set(FLAGS, 1 << 9);
  h.login();
  assert.equal(h.attributes.get(FLAGS) & (1 << 9), 0);
  assert.equal(h.varbits.get(3376), 0);
});

// Wiki (RuneScape:Varbit/3376): the boots need his refusal and the tower needs the boots, so past the outfit stage
// the login sets it, also on a save that got the boots before the refusal was needed.
test('past the outfit stage, the login sets tol_nofingers_asked', () => {
  for (const stage of [6, 18]) {
    const h = setup();
    at(h, stage);
    h.login();
    assert.notEqual(h.attributes.get(FLAGS) & (1 << 9), 0, `stage ${stage}`);
    assert.equal(h.varbits.get(3376), 1, `stage ${stage}`);
  }
  const h = setup();
  at(h, 4);
  h.login();
  assert.equal(h.attributes.get(FLAGS) & (1 << 9), 0, 'stage 4 waits for his refusal');
});

test('saves from before tol_prog stages move onto it once', () => {
  const cases = [[16, 0, 18], [4, 1 << 4, 8], [4, 0, 6], [6, 0, 8], [14, 1 << 6, 17], [3, 0, 4]];
  for (const [old, flags, moved] of cases) {
    const h = setup();
    h.attributes.set(STAGE, old);
    h.attributes.set(FLAGS, flags);
    h.login();
    assert.equal(h.attributes.get(STAGE), moved, `old stage ${old}`);
    h.login();
    assert.equal(h.attributes.get(STAGE), moved, 'only once');
  }
});

test("Bonafido's whistles are held message boxes with the player's emote (ticks 925-930, 946-951, 993-996)", () => {
  const h = setup();
  at(h, 4);
  const cases = [['TQBFKO', 866, 5], ['e5x7Je', 862, 5], ['Wyx8j-', 5845, 3]];
  for (const [stepId, animation, holdTicks] of cases) {
    const box = h.action(stepId, { kind: 'message' }).box;
    assert.deepEqual(box, { statement: true, holdTicks, advance: true });
    assert.equal(h.animations.at(-1), animation);
  }
  assert.equal(h.action('13wIR1').handled, true, 'the emote step plays with the box');
});

test('a builder piece lost after tol_prog 4 is handed out again until completion', () => {
  const h = setup();
  const pick = (npcId) => { const v = h.selectVariant(npcId); return typeof v === 'object' && v ? v.variant : v; };
  at(h, 8);
  assert.equal(pick(N.BLACK_EYE), 'accessing-the-tower-obtaining-hard-hat');
  assert.equal(pick(N.THE_GUNS), 'accessing-the-tower-obtaining-builder-s-shirt');
  assert.equal(pick(N.GUMMY), 'accessing-the-tower-obtaining-builder-s-trousers');
  at(h, 18);
  assert.equal(pick(N.BLACK_EYE), 'standard-dialogue-after-tower-of-life');
});

test('a second build during the four-tick wait spends nothing (review: overlapping Fix)', () => {
  const h = setup();
  at(h, 8);
  h.items.set(I.HAMMER, 1);
  h.items.set(I.SAW, 1);
  h.items.set(I.COLOURED_BALL, 8);
  h.items.set(I.METAL_SHEET, 6);
  h.items.set(I.VALVE_WHEEL, 8);
  const first = h.action('GYrrRh');
  const second = h.action('GYrrRh');
  assert.equal(second.end, true);
  assert.equal(second.wait, undefined);
  h.objectAction('Pressure machine', 'Fix', { objectId: O.PRESSURE_MACHINE });
  assert.equal(h.transcriptCalls.length, 0, 'Fix waits for the build in progress');
  first.wait(() => {});
  h.flushTasks();
  assert.deepEqual([I.COLOURED_BALL, I.METAL_SHEET, I.VALVE_WHEEL].map((id) => h.items.get(id)), [4, 3, 4]);
  assert.equal(h.varbits.get(3338), 1);
});

test('a pipe piece turned into its solved rotation on its target locks (review: lock after a turn)', () => {
  const h = setup();
  at(h, 8);
  h.attributes.set('quest.tower_of_life.pipe', 1);
  h.objectAction('Pipe machine', 'Fix', { objectId: 21943 });
  // Piece 3 starts turned twice at (402,153): left 30 and up 10 bring it to (162,73), then two turns.
  press(h, 511, [[9, 1], [17, 30], [21, 10]]);
  assert.deepEqual(h.positionFor(ui(511, 9)), [162, 73]);
  press(h, 511, [[15, 2]]);
  assert.deepEqual(h.positionFor(ui(511, 9)), [159, 69]);
  assert.equal(h.varbits.get(3343), 0, 'no longer in hand');
});

test('a slow reader of "Wait! What about-" gets the fade out before the fade in, and tol_prog 10 between (#6485; rsprox.com f82409b7009a44c5a18eb9b3e21e8fa2 ticks 2102-2104)', () => {
  const h = setup();
  at(h, 8);
  // The line event comes as the chain is built; the player then reads for as long as they like.
  const request = line(h, N.EFFIGY, 'Wait! What about-');
  h.flushTasks();
  assert.equal(h.quest.getStage(h.player), 8);
  assert.deepEqual(h.fades, []);
  request.after();
  // The fade on the continue's tick, tol_prog 10 and the fade in two after it.
  assert.deepEqual(h.fades, ['out']);
  assert.equal(request.pauseTicks, 2);
  assert.deepEqual(h.queuedTicks(), [2]);
  h.flushTasks();
  assert.equal(h.quest.getStage(h.player), 10);
  assert.deepEqual(h.fades, ['out', 'in']);
});

test('the scare plays its whole talk: the Homunculus with "Boo.", and the end only after the last line (#6485; ticks 3361-3388)', () => {
  const h = setup();
  at(h, 16);
  assert.equal(h.selectVariant(N.EFFIGY), 'finished-work-freeing-the-homunculus-effigy');
  assert.equal(h.varbits.get(542), 1);
  // The chain is built at the start: none of its lines' packets may play yet.
  const boo = line(h, N.HOMUNCULUS, 'Boo.');
  const last = line(h, N.HOMUNCULUS, 'Me look dungeon, [player name]. Please meet there.');
  h.flushTasks();
  assert.equal(h.varbits.get(3359), undefined);
  assert.equal(h.quest.getStage(h.player), 16);
  assert.equal(h.varbits.get(542), 1);
  assert.equal(h.cameraResets(), 0);
  assert.deepEqual(h.fades, []);
  boo.before();
  assert.equal(h.varbits.get(3359), 1);
  last.after();
  // The fade on the continue's tick, the end three on (rsprox.net 1002189 ticks 9672, 9675).
  assert.deepEqual(h.fades, ['out']);
  assert.equal(last.pauseTicks, 3);
  assert.deepEqual(h.queuedTicks(), [3]);
  // An Esc or a world click mid-scene keeps the chat, so the last line's continue still ends it.
  for (const name of ['interface:close', 'player:world-input']) {
    const input = { player: h.player, handled: false };
    PluginManager.emitCustomEvent(name, input);
    assert.equal(input.handled, true, name);
  }
  h.flushTasks();
  assert.equal(h.quest.getStage(h.player), 17);
  assert.equal(h.varbits.get(3359), 0);
  assert.equal(h.varbits.get(542), 0);
  assert.equal(h.cameraResets(), 1);
  assert.deepEqual(h.fades, ['out', 'in']);
  for (const name of ['interface:close', 'player:world-input']) {
    const input = { player: h.player, handled: false };
    PluginManager.emitCustomEvent(name, input);
    assert.equal(input.handled, false, name);
  }
});

test('a death mid-scare lets the scene go: input, controls and camera come back, and the scare plays again (review: death)', () => {
  const h = setup();
  at(h, 16);
  assert.equal(h.selectVariant(N.EFFIGY), 'finished-work-freeing-the-homunculus-effigy');
  line(h, N.HOMUNCULUS, 'Boo.').before();
  const last = line(h, N.HOMUNCULUS, 'Me look dungeon, [player name]. Please meet there.');
  PluginManager.emitCustomEvent('player:died', { player: h.player, killer: null, itemsLost: false });
  assert.equal(h.varbits.get(542), 0);
  assert.equal(h.varbits.get(3359), 0);
  assert.equal(h.cameraResets(), 1);
  const input = { player: h.player, handled: false };
  PluginManager.emitCustomEvent('player:world-input', input);
  assert.equal(input.handled, false);
  // A stale continue can no longer finish the old scene; the stage stays and Effigy starts it over.
  last.after();
  h.flushTasks();
  assert.equal(h.quest.getStage(h.player), 16);
  assert.deepEqual(h.fades, []);
  assert.equal(h.selectVariant(N.EFFIGY), 'finished-work-freeing-the-homunculus-effigy');
});

test('"Flee for your lives!" fades as it is continued, leaves the copy at +3 and moves tol_prog to 11 at +5 (rsprox.net 1002189 ticks 9291-9296; rsprox.com f82409b7009a44c5a18eb9b3e21e8fa2 tick 2352)', () => {
  const h = setup();
  at(h, 10);
  const climb = { player: h.player, objectId: 17974, object: { getLocation: () => new core.Location(2647, 3221, 2) }, handled: false };
  PluginManager.emitCustomEvent('ladders:climb', climb);
  assert.equal(climb.handled, true);
  h.flushTasks(); // the climb, the copy and the camera pans before the talk
  assert.equal(h.varbits.get(542), 1);
  h.fades.length = 0;
  const flee = line(h, N.EFFIGY_2, 'Flee for your lives!');
  h.flushTasks();
  assert.equal(h.quest.getStage(h.player), 10);
  assert.deepEqual(h.fades, []);
  flee.after();
  assert.deepEqual(h.fades, ['out']);
  assert.equal(flee.pauseTicks, 5);
  assert.deepEqual(h.queuedTicks(), [3, 5]);
  h.flushTasks();
  assert.equal(h.quest.getStage(h.player), 11);
  assert.deepEqual(h.fades, ['out', 'in']);
  assert.equal(h.varbits.get(542), 0);
  const at2 = h.player.getLocation();
  assert.deepEqual([at2.getX(), at2.getY(), at2.getZ()], [2648, 3221, 2]);
});

// Wiki (Transcript:'Black-eye' 15255818, "After Tower of Life"; Hard hat 15226468: "If you have destroyed or lost your
// hard hat, talk to 'Black-eye' and answer his questions"): the quiz while no hat is in the bank or inventory, then the
// hat (no beckon line on this page); his line for a banked or a carried hat otherwise. Ours: a worn hat counts as
// carried.
test("after the quest, Black-eye's page answers by where the hat is and the quiz hands out the hat again", () => {
  const h = setup();
  at(h, 18);
  assert.equal(h.selectVariant(N.BLACK_EYE), 'standard-dialogue-after-tower-of-life');
  const ask = (stepId) => h.conditions.map((handler) => handler({ player: h.player, npcId: N.BLACK_EYE, stepId })).find((v) => v !== null && v !== undefined);
  const answers = () => ['NJ3jFE', 'TCVmSy', 'ZztDpv'].map(ask);
  assert.deepEqual(answers(), [true, false, false], 'no hat');
  h.equipment.set(core.Equipment.HEAD_SLOT, { getId: () => I.HARD_HAT });
  assert.deepEqual(answers(), [false, false, true], 'worn only: counts as carried');
  h.equipment.clear();
  h.banked.set(I.HARD_HAT, 1);
  assert.deepEqual(answers(), [false, true, false], 'banked');
  h.banked.clear();
  h.items.set(I.HARD_HAT, 1);
  assert.deepEqual(answers(), [false, false, true], 'carried');
  h.items.delete(I.HARD_HAT);
  assert.equal(h.action('DD5hXm').handled, true);
  assert.equal(h.items.get(I.HARD_HAT), 1);
  assert.deepEqual(h.messages, []);
  h.action('DD5hXm');
  assert.equal(h.items.get(I.HARD_HAT), 1, 'one hat at a time');
});

// Wiki (Builder's shirt 15182925): "If you have destroyed or lost your builder's shirt, talk to 'The Guns'. He will
// tell you he wants you to go to Yanille and buy him a cheap beer and then you can get your shirt back".
test("after the quest, The Guns asks for a beer again while no shirt is owned, and a beer used on him starts it", () => {
  const h = setup();
  at(h, 18);
  const shirtTalk = { page: 'Tower of Life', variant: 'accessing-the-tower-obtaining-builder-s-shirt' };
  assert.deepEqual(h.selectVariant(N.THE_GUNS), shirtTalk, 'no shirt');
  for (const [where, own] of [['carried', () => h.items.set(I.BUILDERS_SHIRT, 1)], ['worn', () => h.equipment.set(core.Equipment.BODY_SLOT, { getId: () => I.BUILDERS_SHIRT })], ['banked', () => h.banked.set(I.BUILDERS_SHIRT, 1)]]) {
    own();
    assert.equal(h.selectVariant(N.THE_GUNS), 'standard-dialogue-after-tower-of-life', where);
    h.items.delete(I.BUILDERS_SHIRT); h.equipment.clear(); h.banked.clear();
  }
  const useBeer = () => {
    const event = { player: h.player, npcId: N.THE_GUNS, itemId: I.BEER, item: { getDefinition: () => ({ isNoted: () => false }) }, handled: false };
    for (const handler of h.itemOnNpc) handler(event);
    return event;
  };
  h.items.set(I.BEER, 1);
  assert.equal(useBeer().handled, true);
  assert.deepEqual(h.transcriptCalls.at(-1), { npcId: N.THE_GUNS, ...shirtTalk });
  h.banked.set(I.BUILDERS_SHIRT, 1);
  let again = null;
  onTranscript = () => { again = h.conditions.map((handler) => handler({ player: h.player, npcId: N.THE_GUNS, stepId: '8iScoh' })).find((v) => v !== null && v !== undefined); };
  try { useBeer(); } finally { onTranscript = null; }
  assert.equal(h.transcriptCalls.at(-1).variant, 'accessing-the-tower-obtaining-builder-s-shirt-attempting-to-give-other-beverages');
  assert.equal(again, true, 'a banked shirt: the "again" branch');
  at(h, 2);
  h.banked.clear();
  assert.equal(h.selectVariant(N.THE_GUNS), 'standard-dialogue-before-tower-of-life', 'before the outfit stage');
  useBeer();
  assert.notDeepEqual(h.transcriptCalls.at(-1), { npcId: N.THE_GUNS, ...shirtTalk }, 'no shirt talk before the outfit stage');
});

// Wiki (Builder's trousers 15182926): "search the plants to the south-east of the tower"; the lines are the quest's
// (ticks 731-815). Ours: the one-in-four rate, after the quest as during it.
test("after the quest, the plants give the trousers again while none are owned", (t) => {
  t.mock.method(Math, 'random', () => 0);
  const search = (h) => {
    h.messages.length = 0;
    h.statements.length = 0;
    const event = h.objectAction('Plant', 'Search', { objectId: O.PLANT_80 });
    h.flushTasks();
    return event;
  };
  const h = setup();
  at(h, 18);
  assert.equal(search(h).handled, true);
  assert.equal(h.items.get(I.BUILDERS_TROUSERS), 1);
  assert.deepEqual(h.messages, ['You search the plant...', "Try the beckon emote while wearing an item of builders' clothing!"]);
  assert.deepEqual(h.statements, ['Aha! You find some trousers!']);
  const owned = setup();
  at(owned, 18);
  owned.banked.set(I.BUILDERS_TROUSERS, 1);
  search(owned);
  assert.equal(owned.items.get(I.BUILDERS_TROUSERS) ?? 0, 0);
  assert.deepEqual(owned.messages, ["You already have the trousers; you don't need to get any more."], 'banked trousers count as owned');
  const early = setup();
  at(early, 2);
  search(early);
  assert.equal(early.items.get(I.BUILDERS_TROUSERS) ?? 0, 0, 'before the outfit stage');
});

// Wiki (Builder's costume 15226467: "After the quest, players may re-obtain the costume pieces by searching any crates
// on the ground floor of the Tower of Life"; Tower of Life (building) 15360136). The search plays as during the quest
// (ticks 1297-2397). Ours: one missing piece a search, in the costume enum's order (hat, shirt, trousers, boots), and
// "You have no need to search the crates." (tick 3047) once none is missing.
test("after the quest, a crate gives one missing costume piece a search, hat first, until none is missing", () => {
  const h = setup();
  at(h, 18);
  const search = () => {
    h.messages.length = 0;
    h.animations.length = 0;
    h.objectAction('Crate', 'Search', { objectId: O.CRATE_189, object: { getLocation: () => new core.Location(2651, 3213, 0) } });
    const queued = h.queuedTicks();
    h.flushTasks();
    return queued;
  };
  assert.deepEqual(search(), [8]);
  assert.deepEqual(h.animations, [5819, 855]);
  assert.deepEqual(h.messages, ['You found something!']);
  assert.equal(h.items.get(I.HARD_HAT), 1, 'the hat first, not the crate\'s binding fluid');
  assert.equal(h.items.get(I.BINDING_FLUID) ?? 0, 0);
  h.banked.set(I.BUILDERS_SHIRT, 1);
  search();
  assert.equal(h.items.get(I.BUILDERS_TROUSERS), 1, 'a banked shirt is owned: the trousers next');
  h.equipment.set(core.Equipment.FEET_SLOT, { getId: () => I.BUILDERS_BOOTS });
  assert.deepEqual(search(), []);
  assert.deepEqual(h.messages, ['You have no need to search the crates.'], 'none missing');
  at(h, 12);
  h.items.clear(); h.banked.clear(); h.equipment.clear();
  h.attributes.set('quest.tower_of_life.pressure', 0);
  search();
  assert.deepEqual(h.messages, ['You have no need to search the crates.'], 'in the quest past the machines, as before');
  at(h, 17);
  search();
  assert.deepEqual(h.messages, ['You have no need to search the crates.'], 'stage 17, nothing owned');
});

// Ours (user decision): a builder's piece counts as owned while carried, worn or banked, during the quest too, so the
// talks, the hand-outs, the journal and the login agree.
test("during the quest, a banked costume piece counts as owned by the talks, the hat's hand-out, the journal and the login", () => {
  const h = setup();
  at(h, 4);
  h.banked.set(I.HARD_HAT, 1);
  assert.deepEqual(h.selectVariant(N.BLACK_EYE), { page: 'Tower of Life', variant: 'accessing-the-tower-obtaining-hard-hat-talking-to-black-eye-again' });
  assert.equal(h.action('g0D-tI').handled, true);
  assert.equal(h.items.get(I.HARD_HAT) ?? 0, 0, 'no second hat');
  assert.ok(h.attributes.get(FLAGS) & 1, 'the hat flag set');
  at(h, 8);
  assert.equal(h.selectVariant(N.BLACK_EYE), 'standard-dialogue-after-tower-of-life');
  at(h, 4);
  h.banked.set(I.BUILDERS_TROUSERS, 1);
  assert.equal(h.selectVariant(N.GUMMY), 'standard-dialogue-after-tower-of-life', "Gummy doesn't point at the plants");
  h.banked.set(I.BUILDERS_BOOTS, 1);
  assert.deepEqual(h.selectVariant(N.NO_FINGERS), { page: 'Tower of Life', variant: 'accessing-the-tower-obtaining-builder-s-boots-talking-to-no-fingers-again' });
  h.banked.set(I.BUILDERS_SHIRT, 1);
  h.attributes.set(FLAGS, 0b1111);
  h.login();
  assert.equal(h.attributes.get(FLAGS) & 0b1111, 0b1111, 'banked pieces keep their flags');
  const journal = h.quest.buildJournal(h.player, h.quest, {}).join('\n');
  for (const words of ['A hardhat.', 'A shirt.', 'Some trousers.', 'A pair of boots.']) {
    assert.ok(journal.includes(`<str>${words}`), `${words} struck through: ${journal}`);
  }
  h.attributes.set(FLAGS, 0);
  const unflagged = h.quest.buildJournal(h.player, h.quest, {}).join('\n');
  for (const words of ['A hardhat.', 'A shirt.', 'Some trousers.', 'A pair of boots.']) {
    assert.ok(unflagged.includes(`<str>${words}`), `${words} struck through with no flag: ${unflagged}`);
  }
  h.attributes.set(FLAGS, 0b1111);
  h.banked.clear();
  h.login();
  assert.equal(h.attributes.get(FLAGS) & 0b1111, 0, 'none owned: the flags clear');
});
