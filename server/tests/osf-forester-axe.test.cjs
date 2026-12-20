// From server/: node --test tests/osf-forester-axe.test.cjs (after yarn build).
// Issue #8783: with Legends' Quest started, its forester selector claimed the Talk-to, so One Small
// Favour's "I have your sharpened axe" exchange never opened.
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
    getEquipment: () => ({ get: slot => {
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

test('Jungle forester offers the sharpened axe exchange even with Legends\' Quest started', () => {
  const hooks = registerRealNpcHooks(['LegendsQuest', 'OneSmallFavour']);
  try {
    const p = makePlayer();
    const find = key => runtime.getRegisteredQuests().findLast(entry => entry.key === key);
    const osf = find('one_small_favour');
    const legends = find('legends_quest');
    assert.ok(osf && legends);
    p.items.set(core.ItemIdentifiers.SHARPENED_AXE, 1);
    const ask = () => { const r = PluginManager.emitNpcDialogueVariant({
      player: p, npcId: core.NpcIdentifiers.JUNGLE_FORESTER,
      pages: [{ page: 'One Small Favour', variants: [] }, { page: "Legends' Quest", variants: [] }],
    }); return { variant: r?.variant ?? r }; };
    osf.setStage(p, 270);
    assert.equal(ask()?.variant, 'heading-back-to-complete-the-favours-jungle-forester-with-the-sharpened-axe');
    legends.setStage(p, 1);
    assert.equal(ask()?.variant, 'heading-back-to-complete-the-favours-jungle-forester-with-the-sharpened-axe');
    // Brian's box closed before its continue: the axe is held, the stage is still Witness (265).
    osf.setStage(p, 265);
    assert.equal(ask().variant, 'heading-back-to-complete-the-favours-jungle-forester-with-the-sharpened-axe');
    p.items.delete(core.ItemIdentifiers.SHARPENED_AXE);
    assert.notEqual(ask().variant, 'heading-back-to-complete-the-favours-jungle-forester-with-the-sharpened-axe', 'no axe, no exchange');
  } finally {
    hooks.cleanup();
  }
});
