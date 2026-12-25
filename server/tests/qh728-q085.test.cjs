// Olaf's Quest (q085) source-contract regression.
// From server/: node --test tests/qh728-q085.test.cjs
//
// Handler-contract test for the talking parts: which page each stage opens, lost
// items coming back, stage gates and rewards on a full pack. The timed scenes, the
// cavern and the puzzles are checked in the real engine, tick by tick against the
// recordings, in olafs-quest-capture.test.cjs.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

require('node:test').before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(
    require('node:path').resolve(__dirname, '..'));
});
const { PluginManager } = require('../dist/plugins/PluginManager');
const runtime = require('../plugins/quests/QuestRuntime');

const core = PluginManager.getCoreApi();
const transcripts = [];
runtime.startTranscript = (api, player, npcId, page, variant) => {
  transcripts.push({ npcId, page, variant });
  return true;
};
const register = require('../plugins/quests/quests/OlafsQuest.Quest');

const N = core.NpcIdentifiers;
const I = core.ItemIdentifiers;
const O = core.ObjectIdentifiers;
const PAGE = "Olaf's Quest";
const OLAF = N.OLAF_HRADSON;
const VOLF = N.VOLF_OLAFSON;
const INGRID = N.INGRID_HRADSON;
const STAGE_VARBIT = 3534;
const START_LINE = 'Wow, you must have pretty good eyes to be able to see a single tree from the water during a heavy storm.';
const GIVE_INGRID_LINE = 'Certainly! Here it is. He sends his best wishes along with it.';
const VOLF_THANKS_LINE = 'Wait! Here, take this. I was going to have it for my lunch, but I suppose you can have it in payment.';

function setup() {
  transcripts.length = 0;
  let trialsComplete = true;
  const attributes = new Map();
  const items = new Map();
  const varbits = new Map();
  const messages = [];
  const spawned = [];
  const ground = [];
  const dropped = [];
  const xp = [];
  const calls = [];
  let location = new core.Location(2748, 3732, 0);
  let freeSlots = 28;
  const STACKABLE = new Set([I.COINS]);

  const slots = (id, amount) => (STACKABLE.has(id) ? 1 : amount);
  function addItem(id, amount) {
    const held = items.get(id) ?? 0;
    const required = held > 0 && STACKABLE.has(id) ? 0 : slots(id, amount);
    if (required > freeSlots) {
      messages.push('Not enough space in your inventory.');
      return false;
    }
    freeSlots -= required;
    items.set(id, held + amount);
    return true;
  }
  function deleteItem(id, amount) {
    const held = items.get(id) ?? 0;
    const removed = Math.min(held, amount);
    if (removed <= 0) return true;
    const next = held - removed;
    if (next <= 0) {
      items.delete(id);
      freeSlots += slots(id, removed);
    } else {
      items.set(id, next);
      if (!STACKABLE.has(id)) freeSlots += removed;
    }
    return true;
  }

  const inventory = {
    getAmount: (id) => items.get(id) ?? 0,
    contains: (id) => (items.get(id) ?? 0) > 0,
    adds: (id, amount = 1) => addItem(id, amount),
    deleteNumber: deleteItem,
    isFull: () => freeSlots <= 0,
    getFreeSlots: () => freeSlots,
    getItems: () => [],
    forceAdd(player, item) {
      const id = item.getId?.() ?? item.id;
      const amount = item.getAmount?.() ?? item.amount;
      const held = items.get(id) ?? 0;
      const required = held > 0 && STACKABLE.has(id) ? 0 : slots(id, amount);
      if (freeSlots <= 0 && !(held > 0 && STACKABLE.has(id))) {
        dropped.push({ id, amount });
        return;
      }
      if (required > freeSlots && !STACKABLE.has(id)) {
        const carried = Math.max(0, freeSlots);
        if (carried > 0) {
          freeSlots = 0;
          items.set(id, held + carried);
        }
        return;
      }
      freeSlots -= required;
      items.set(id, held + amount);
    },
  };

  const sender = new Proxy({
    sendVarbit(id, value) { varbits.set(id, value); calls.push(['sendVarbit', id, value]); return sender; },
    sendConfig(id, value) { varbits.set(id, value); calls.push(['sendConfig', id, value]); return sender; },
    sendInterface(id) { calls.push(['sendInterface', id]); return sender; },
    sendChatboxInterface(id) { calls.push(['sendChatboxInterface', id]); return sender; },
    closeInterface(id) { calls.push(['closeInterface', id]); return sender; },
    sendInterfaceRemoval() { calls.push(['sendInterfaceRemoval']); return sender; },
    sendInterfaceModel(uid, itemId, zoom) { calls.push(['sendInterfaceModel', uid, itemId, zoom]); return sender; },
    sendInterfaceRawModel(uid, modelId) { calls.push(['sendInterfaceRawModel', uid, modelId]); return sender; },
    sendInterfaceFlagsRange(uid, from, to, flags) { calls.push(['sendInterfaceFlagsRange', uid, from, to, flags]); return sender; },
    sendInterfaceAnimation(uid, animationId) { calls.push(['sendInterfaceAnimation', uid, animationId]); return sender; },
    sendClientScript(scriptId, ...args) { calls.push(['sendClientScript', scriptId, ...args]); return sender; },
    getVarbit(id) { return varbits.get(id) ?? 0; },
    getVarp(id) { return varbits.get(id) ?? 0; },
  }, { get(target, prop) { return prop in target ? target[prop] : () => sender; } });

  const player = {
    getUsername: () => 'qh728-q085',
    getAttribute: (key) => attributes.get(key),
    setAttribute(key, value) { attributes.set(key, value); },
    getInventory: () => inventory,
    getEquipment: () => ({ getItems: () => [], getAmount: () => 0 }),
    getBanks: () => [],
    getPacketSender: () => sender,
    getSkillManager: () => ({
      getCurrentLevel: () => 99,
      getMaxLevel: () => 99,
      getCombatLevel: () => 99,
      addExperiences(skill, amount) { xp.push([skill, amount]); },
    }),
    getDialogueManager: () => ({ isActive: () => false, getOwner: () => undefined, reset() {} }),
    getLocation: () => location,
    moveTo(value) { location = new core.Location(value.getX(), value.getY(), value.getZ()); },
    performAnimation() {},
    getPrivateArea: () => null,
    isPlayerBot: () => false,
    isRegistered: () => true,
    isPlayer: () => true,
    sendMessage(message) { messages.push(message); },
  };

  const custom = new Map();
  const variantHooks = [];
  const conditionHooks = [];
  const actionHooks = [];
  const choiceHooks = [];
  const lineHooks = [];
  const objectHooks = new Map();
  const itemOnObjectHooks = [];
  const itemActionHooks = new Map();
  const deathHooks = [];
  const loginHooks = [];
  const logoutHooks = [];
  const interfaceButtonHooks = [];

  const api = new Proxy({
    core: { ...core, ObjectDefinition: { forPlayer: (id) => ({ id }) } },
    persistAttribute() {},
    onCustomEvent(name, fn) {
      if (!custom.has(name)) custom.set(name, []);
      custom.get(name).push(fn);
    },
    emitCustomEvent(name, event) {
      if (name === 'quest:is-complete' && event?.key === 'fremennik_trials') event.complete = trialsComplete;
      for (const fn of custom.get(name) ?? []) fn(event);
    },
    onNpcDialogueVariant(fn) { variantHooks.push(fn); },
    onNpcDialogueCondition(fn) { conditionHooks.push(fn); },
    onItemOnObject(fn) { itemOnObjectHooks.push(fn); },
    onItemAction(name, actions) { itemActionHooks.set(name, { ...(itemActionHooks.get(name) ?? {}), ...actions }); },
    onObjectInteraction(first, second) {
      if (typeof first === 'string') objectHooks.set(first, second);
    },
    onNpcDeath(fn) { deathHooks.push(fn); },
    onPlayerLogin(fn) { loginHooks.push(fn); },
    onPlayerLogout(fn) { logoutHooks.push(fn); },
    onInterfaceActionButton(buttonIds, handler) {
      interfaceButtonHooks.push({ ids: new Set(Array.isArray(buttonIds) ? buttonIds : [buttonIds]), handler });
    },
    spawnNpc(def) {
      const npc = {
        def,
        getId: () => def.id,
        getContentId: () => def.id,
        getOwner: () => def.owner,
        getLocation: () => new core.Location(def.x, def.y, def.z),
        isRegistered: () => true,
      };
      spawned.push(npc);
      return npc;
    },
    removeNpc(npc) {
      const index = spawned.indexOf(npc);
      if (index >= 0) spawned.splice(index, 1);
    },
    getWorld: () => ({ getNpcs: () => [] }),
    getItemOnGroundManager: () => ({
      ownedBy: () => [],
      registerLocation(_player, item, tile) { ground.push({ id: item.getId(), tile }); },
      getGroundItem() { return null; },
    }),
  }, {
    get(target, prop) { return prop in target ? target[prop] : () => undefined; },
  });

  register(api);
  const quest = runtime.getRegisteredQuests().findLast((entry) => entry.key === 'olafs_quest');

  const variant = (npcId) => {
    for (const fn of variantHooks) {
      const result = fn({ player, npcId, definition: { getId: () => npcId }, pages: [{ page: PAGE }] });
      if (result) return typeof result === 'string' ? result : result.variant;
    }
    return null;
  };
  const action = (stepId, npcId = OLAF) => {
    const event = { player, npcId, stepId, definition: { getId: () => npcId }, playing: { page: PAGE }, text: '', handled: false, end: false };
    api.emitCustomEvent('npc-dialogue:action', event);
    return event;
  };
  const line = (text, npcId = OLAF) => {
    const event = { player, npcId, text, step: { npc: text }, playing: { page: PAGE } };
    api.emitCustomEvent('npc-dialogue:line', event);
    event.before?.();
    return event;
  };
  const object = (name, option, objectId, loc = location, definitionId = objectId) => {
    const actions = objectHooks.get(name);
    const event = {
      player, objectId, location: loc, clickType: 1, handled: false,
      definition: { getId: () => definitionId, getName: () => name, getInteractions: () => [option], getActions: () => [option] },
    };
    if (actions?.[option] && actions[option](event) !== false) event.handled = true;
    return event;
  };
  const itemOnObject = (itemId, objectId, name = 'Object', loc = location) => {
    const event = {
      player, itemId, objectId, location: loc, handled: false,
      definition: { getId: () => objectId, getName: () => name, getInteractions: () => [], getActions: () => [] },
    };
    for (const fn of itemOnObjectHooks) fn(event);
    return event;
  };
  const itemAction = (name, option, itemId) => {
    const event = { player, itemId, handled: false };
    if (itemActionHooks.get(name)?.[option]?.(event) !== false) event.handled = true;
    return event;
  };
  const interfaceClick = (uid, action = 1) => {
    const event = {
      player, buttonId: uid, action, groupId: uid >>> 16, childId: uid & 0xffff, handled: false,
    };
    for (const hook of interfaceButtonHooks) {
      if (!hook.ids.has(uid)) continue;
      if (hook.handler(event) !== false) event.handled = true;
      if (event.handled) break;
    }
    return event;
  };
  const click = (group, component, action = 1) => interfaceClick((group << 16) | component, action);
  const death = (npcId, npc = { getOwner: () => player, getId: () => npcId, getLocation: () => location }) => {
    const event = { killer: player, npc, npcId, location: { x: location.getX(), y: location.getY(), z: location.getZ() } };
    for (const fn of deathHooks) fn(event);
    return event;
  };
  const login = () => {
    for (const fn of loginHooks) fn({ player });
    for (const fn of custom.get('player:bootstrap-complete') ?? []) fn({ player });
  };
  const logout = () => {
    for (const fn of logoutHooks) fn({ player });
  };
  const give = (id, amount = 1) => {
    assert.equal(addItem(id, amount), true, `fixture item ${id} did not fit`);
  };
  return {
    api, player, quest, items, varbits, messages, spawned, ground, dropped, xp, calls, transcripts,
    variant, action, line, object, itemOnObject, itemAction, death, login, logout, give, click, interfaceClick,
    setTrials(value) { trialsComplete = value; },
    stage: () => quest.getStage(player),
    setStage: (value) => quest.setStage(player, value),
    setFreeSlots(value) { freeSlots = value; },
    setLocation(x, y, z = 0) { location = new core.Location(x, y, z); },
    location: () => location,
    journal: () => quest.buildJournal(player, quest),
  };
}

test('fresh stage 0 start requires The Fremennik Trials and Olaf\'s "Wow" line advances to stage 10', () => {
  const h = setup();
  assert.equal(h.stage(), 0);
  h.setTrials(false);
  assert.equal(h.variant(OLAF), 'starting-off-if-the-fremennik-trials-has-not-been-completed');
  h.setTrials(true);
  assert.equal(h.variant(OLAF), 'starting-off-if-the-fremennik-trials-has-been-completed');
  assert.equal(h.stage(), 0, 'selecting the start variant does not itself start the quest');
  h.line(START_LINE);
  assert.equal(h.stage(), 10);
  assert.equal(h.varbits.get(STAGE_VARBIT), 10, 'the start line writes canonical varbit 3534 = 10');
});

test('out-of-order and pre-quest interactions are rejected', () => {
  const h = setup();
  // Not started: cave objects and skeleton deaths do nothing.
  h.death(N.SKELETON_FREMENNIK);
  assert.equal(h.ground.length, 0);
  assert.equal(h.object('Picture wall', 'Search', O.PICTURE_WALL, new core.Location(2707, 10147, 0)).handled, false);
  assert.equal(h.object('Chest', 'Open', O.CHEST_54, new core.Location(2740, 10164, 0)).handled, false);
  const gate = { player: h.player, objectId: O.GATE_163, definition: { id: O.GATE_163 }, handled: false };
  h.api.emitCustomEvent('door:toggle', gate);
  assert.equal(gate.handled, false);

  // Started but not yet delivering: no carving means the "again" dialogue, not a delivery.
  h.line(START_LINE);
  h.setStage(20);
  assert.equal(h.variant(INGRID), 'delivering-the-presents-ingrid-s-present-talking-to-ingrid-again');
  assert.equal(h.variant(VOLF), 'delivering-the-presents-volf-s-present-talking-to-volf-again');

  // A stale sibling bit does not re-open the delivery hand-out.
  h.line(VOLF_THANKS_LINE, VOLF);
  assert.equal(h.items.get(I.SHARK) ?? 0, 0);
});

test('lost map is reclaimable from Olaf at stage 60', () => {
  const h = setup();
  h.line(START_LINE);
  h.setStage(60);
  assert.equal(h.variant(OLAF), 'talking-to-olaf-after-the-presents-have-been-delivered-talking-to-olaf-again-after-getting-sven-s-last-map-reclaiming-back-the-map-if-lost');
  h.action('ScOeTx');
  assert.equal(h.items.get(I.SVENS_LAST_MAP), 1);
});

test('banked carvings, planks and map are owned rather than replaced as lost', () => {
  const h = setup();
  const banked = new Map();
  h.player.getBanks = () => [{ getAmount: (id) => banked.get(id) ?? 0 }];

  h.setStage(20);
  banked.set(I.CRUDE_CARVING, 1);
  banked.set(I.CRUDER_CARVING, 1);
  h.variant(OLAF);
  assert.equal(h.items.get(I.CRUDE_CARVING) ?? 0, 0);
  assert.equal(h.items.get(I.CRUDER_CARVING) ?? 0, 0);

  h.setStage(40);
  banked.set(I.DAMP_PLANKS, 1);
  h.variant(OLAF);
  assert.equal(h.items.get(I.DAMP_PLANKS) ?? 0, 0);

  h.setStage(60);
  banked.set(I.SVENS_LAST_MAP, 1);
  assert.ok(!h.variant(OLAF).includes('reclaiming-back-the-map-if-lost'));
  h.action('ScOeTx'); // A stale reclaim action must also respect the banked copy.
  assert.equal(h.items.get(I.SVENS_LAST_MAP) ?? 0, 0);
});

test('a lost carving is reissued by Olaf until that present is delivered', () => {
  const h = setup();
  h.line(START_LINE);
  h.setStage(20);

  // Both carvings were lost/destroyed before delivery: talking to Olaf restores them.
  assert.equal(h.variant(OLAF), 'delivering-the-presents-talking-to-olaf-again');
  assert.equal(h.items.get(I.CRUDE_CARVING), 1, 'crude carving is reissued by Olaf');
  assert.equal(h.items.get(I.CRUDER_CARVING), 1, 'cruder carving is reissued by Olaf');

  // Once a carving is delivered, Olaf must not reissue that one.
  h.line(GIVE_INGRID_LINE, INGRID);
  assert.equal(h.items.get(I.CRUDE_CARVING) ?? 0, 0);
  h.variant(OLAF);
  assert.equal(h.items.get(I.CRUDE_CARVING) ?? 0, 0, 'a delivered carving is not reissued');
  assert.equal(h.items.get(I.CRUDER_CARVING), 1, 'the undelivered carving is still held');
});


test('completion rewards drop at the player instead of vanishing when the bag is full', () => {
  const h = setup();
  h.line(START_LINE);
  h.setStage(70);
  // Fill every slot before the final hand-in.
  while (h.player.getInventory().getFreeSlots() > 0) h.give(I.BONES, 1);
  assert.equal(h.player.getInventory().isFull(), true);

  h.quest.complete(h.player);
  assert.equal(h.stage(), 80);
  assert.equal(h.dropped.filter((entry) => entry.id === I.RUBY).reduce((sum, entry) => sum + entry.amount, 0), 4,
    'the three onReward rubies and the runtime reward ruby all drop');
  assert.ok(h.dropped.some((entry) => entry.id === I.COINS && entry.amount === 20000), 'coins drop');
});

test('completion preserves all four ruby rewards with one or two free slots', () => {
  for (const freeSlots of [1, 2]) {
    const h = setup();
    h.setStage(70);
    h.setFreeSlots(freeSlots);

    h.quest.complete(h.player);

    const carried = h.items.get(I.RUBY) ?? 0;
    const dropped = h.dropped
      .filter((entry) => entry.id === I.RUBY)
      .reduce((sum, entry) => sum + entry.amount, 0);
    assert.equal(carried + dropped, 4, `all rubies are accounted for with ${freeSlots} free slots`);
  }
});

test('lost damp planks are reissued by Olaf until the fire is lit', () => {
  const h = setup();
  h.line(START_LINE);
  h.setStage(40);
  assert.equal(h.items.get(I.DAMP_PLANKS) ?? 0, 0);
  assert.equal(h.variant(OLAF), 'talking-to-olaf-after-the-presents-have-been-delivered-talking-to-olaf-again-if-the-fire-has-not-lighten-up');
  assert.equal(h.items.get(I.DAMP_PLANKS), 1, 'Olaf reissues damp planks');

  // Once the fire is lit the planks are not reissued.
  h.setStage(50);
  h.items.delete(I.DAMP_PLANKS);
  h.variant(OLAF);
  assert.equal(h.items.get(I.DAMP_PLANKS) ?? 0, 0, 'lit fire does not reissue planks');
});
