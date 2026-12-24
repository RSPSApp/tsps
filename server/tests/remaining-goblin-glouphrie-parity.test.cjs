// From server/: node --test tests/remaining-goblin-glouphrie-parity.test.cjs (after yarn build).
// Route and stage values cross-checked against RuneLite Quest Helper pinned 06da90f9
// (LandOfTheGoblins.java and thepathofglouphrie/) and cache varbits 13599 / 15288.
const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const path = require('node:path');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { DialogueManager } = require('../dist/game/model/dialogues/DialogueManager');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { ObjectDefinition } = require('../dist/game/definition/ObjectDefinition');
const { MapObjects } = require('../dist/game/entity/impl/object/MapObjects');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
const runtime = require('../plugins/quests/QuestRuntime');
const { createQuestScenes } = require('../plugins/quests/QuestScenes');
const core = PluginManager.getCoreApi();
const I = core.ItemIdentifiers, N = core.NpcIdentifiers;
let nextIndex = 1;
const noop = () => {};
// Oaknock's machine asks these four numbers in the tests below: a red square to unlock it, then 16, 30 and 48.
const EYES_NUMBERS = ['quest.the_eyes_of_glouphrie.numbers', 4 | (16 << 6) | (30 << 12) | (48 << 18)];
/** The side panel's cell for an inventory slot: it holds the discs alone, in slot order. */
const discCell = (inventory, slot) => inventory.getItems().slice(0, slot).filter((item) => item.getId() >= 9597 && item.getId() <= 9624).length;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  new NpcDefinitionLoader().load();
  core.RegionManager.init();
});

const withSideTabs = require('./side-tabs-stand-in.cjs');

test('shared scene controls publish and clear the cinematic marker in step with 542', () => {
  const scenes = createQuestScenes({ core });
  const varbits = new Map();
  const hides = [];
  const tabs = { closeSubInterface() { return this; }, sendTabInterface() { return this; }, sendGameframeTabSetup() { return this; }, sendString() { return this; } };
  const player = () => withSideTabs({
    getMovementQueue: () => ({ reset() { return this; }, setBlockMovement() {} }),
    setUntargetable() {},
    getPacketSender: () => ({
      ...tabs, sendVarbit(id, value) { varbits.set(id, value); return this; },
      sendHideNpcOps(hidden) { hides.push(['npc', hidden]); return this; },
      sendHideObjOps(hidden) { hides.push(['obj', hidden]); return this; },
    }),
  });
  const other = new Map();
  const otherHides = [];
  const otherPlayer = withSideTabs({
    getMovementQueue: () => ({ reset() { return this; }, setBlockMovement() {} }),
    setUntargetable() {},
    getPacketSender: () => ({
      ...tabs, sendVarbit(id, value) { other.set(id, value); return this; },
      sendHideNpcOps(hidden) { otherHides.push(['npc', hidden]); return this; },
      sendHideObjOps(hidden) { otherHides.push(['obj', hidden]); return this; },
    }),
  });

  const p = player();
  scenes.controls(p, true, true);
  assert.equal(varbits.get(542), 1, 'cinematic sets cutscene_status');
  assert.equal(varbits.get(12139), 1, 'cinematic sets the shared QH marker');
  assert.deepEqual(hides, [['npc', true], ['obj', true]], 'cinematic hides NPC and ground-item ops in the same tick');

  varbits.clear();
  hides.length = 0;
  scenes.controls(p, true);
  assert.equal(varbits.has(542), false, 'non-cinematic controls do not mark a cutscene');
  assert.equal(varbits.has(12139), false, 'non-cinematic controls do not mark a cutscene');
  assert.deepEqual(hides, [], 'non-cinematic controls leave the hide flags alone');

  scenes.controls(p, false);
  assert.equal(varbits.get(542), 0, 'controls off clears cutscene_status');
  assert.equal(varbits.get(12139), 0, 'controls off clears the shared QH marker');
  assert.deepEqual(hides, [['npc', false], ['obj', false]], 'controls off restores NPC and ground-item ops');

  scenes.controls(otherPlayer, true, true);
  assert.equal(other.get(542), 1);
  assert.equal(other.get(12139), 1);
  assert.equal(varbits.get(542), 0, 'another player does not change the first marker');
  assert.equal(varbits.get(12139), 0, 'another player does not change the first marker');
  assert.deepEqual(otherHides, [['npc', true], ['obj', true]]);
});

test('singing bowl Inspect stays on the near rim or routes to the captured approach tile', () => {
  const h = harness('EyesOfGlouphrie');
  const p = player();
  p.moveTo(new core.Location(2391, 9816, 0));
  const route = h.hooks.onObjectRoute.find((fn) => fn.name === 'routeBowlInspect');
  const event = {
    player: p,
    objectId: core.ObjectIdentifiers.SINGING_BOWL,
    clickType: 1,
    object: new core.GameObject(core.ObjectIdentifiers.SINGING_BOWL, new core.Location(2388, 9813, 0), 10, 0),
  };
  route(event);
  assert.deepEqual(event.destination, { x: 2391, y: 9816, z: 0 });

  delete event.destination;
  event.clickType = 2;
  route(event);
  assert.equal(event.destination, undefined, 'Sing-crystal keeps its ordinary route');

  event.clickType = 1;
  p.moveTo(new core.Location(2392, 9817, 0));
  route(event);
  assert.deepEqual(event.destination, { x: 2388, y: 9817, z: 0 }, 'distant Inspect routes to the north rim');
});

function harness(pluginName, options = {}) {
  const pluginNames = Array.isArray(pluginName) ? pluginName : [pluginName];
  const hooks = {}, events = {}, tasks = [], npcs = [], removed = [], npcActions = new Map(), objectActions = new Map(), areas = [];
  const api = new Proxy(
    {
      core: {
        ...core,
        World: { ...core.World, getNpcs: () => npcs },
        TaskManager: {
          submit(task) { task.setRunning(true); tasks.push(task); },
          cancelTasks(key) { tasks.filter((task) => task.key === key).forEach((task) => task.stop()); },
        },
        ...(options.realObjects ? {} : { ObjectManager: options.objectManager ?? { register: noop, deregister: noop, objectsAt: () => [] } }),
      },
      persistAttribute: noop,
      registerArea: (area) => areas.push(area),
      onNpcInteraction: (nameOrHandler, actions) => {
        if (typeof nameOrHandler === 'function') {
          (hooks.onNpcInteraction ??= []).push(nameOrHandler);
          return;
        }
        npcActions.set(nameOrHandler, actions);
        (hooks.onNpcInteraction ??= []).push(...Object.values(actions ?? {}));
      },
      onObjectInteraction: (nameOrHandler, actions) => {
        const handlers = typeof nameOrHandler === 'function' ? [nameOrHandler] : Object.values(actions ?? {});
        if (typeof nameOrHandler === 'string') objectActions.set(nameOrHandler, actions ?? {});
        (hooks.onObjectInteraction ??= []).push(...handlers);
      },
      onCustomEvent: (key, fn) => (events[key] ??= []).push(fn),
      emitCustomEvent: (key, event) => (events[key] ?? []).forEach((fn) => fn(event)),
      sendMultiChatboxPrompt(p, title, ...pairs) {
        p.prompt = { title, options: pairs.filter((_, index) => index % 2 === 0), pairs };
        return true;
      },
      spawnNpc(definition) {
        let location = new core.Location(definition.x, definition.y, definition.z);
        const npc = {
          ...definition,
          index: nextIndex++,
          moved: [],
          getId: () => definition.id,
          getIndex: () => npc.index,
          getLocation: () => location,
          moveTo: (to) => { location = to; },
          exactMove: (to) => { location = to; },
          following: null,
          getFollowing: () => npc.following,
          setFollowing: (who) => { npc.following = who; },
          setMobileInteraction: noop,
          getOwner: () => definition.owner,
          setAttribute: (key, value) => { npc[key] = value; },
          getAttribute: (key) => npc[key],
          isNpc: () => true,
          isRegistered: () => !npc.removed,
        };
        npcs.push(npc);
        return npc;
      },
      removeNpc: (npc) => { npc.removed = true; removed.push(npc); },
    },
    { get: (target, key) => target[key] ?? ((...args) => (hooks[key] ??= []).push(args.find((arg) => typeof arg === 'function'))) }
  );
  const registeredBefore = runtime.getRegisteredQuests().length;
  for (const name of pluginNames) require(`../plugins/quests/quests/${name}.Quest`)(api);
  const registered = runtime.getRegisteredQuests().slice(registeredBefore);
  const quest = registered.at(-1);
  const h = {
    api, hooks, events, tasks, npcs, removed, npcActions, objectActions, areas, quest,
    quests: new Map(registered.map((entry) => [entry.key, entry])),
    emit: (name, event) => (events[name] ?? []).forEach((fn) => fn(event)),
    variant(p, npcId) {
      for (const fn of hooks.onNpcDialogueVariant ?? []) {
        const result = fn({ player: p, npcId });
        if (result !== null && result !== undefined) return result;
      }
      return null;
    },
    line(p, npcId, text) {
      const event = { player: p, npcId, text };
      h.emit('npc-dialogue:line', event);
      return event;
    },
    action(p, npcId, stepId) {
      const event = { player: p, npcId, stepId };
      h.emit('npc-dialogue:action', event);
      return event;
    },
    objectOption(p, objectId, option, at = { x: 2390, y: 9826, z: 0 }) {
      const definition = ObjectDefinition.forPlayer(objectId, p);
      const clickType = (definition?.getInteractions() ?? []).indexOf(option) + 1;
      const event = {
        player: p,
        objectId,
        clickType,
        option: option.toLowerCase(),
        definition,
        location: at,
        object: new core.GameObject(objectId, new core.Location(at.x, at.y, at.z ?? 0), 10, 0),
        handled: false,
      };
      if (clickType < 1) return event;
      const handler = objectActions.get(definition?.getName())?.[option];
      if (typeof handler === 'function' && handler(event) !== false) event.handled = true;
      return event;
    },
    choice(p, npcId, option) {
      const event = { player: p, npcId, option };
      h.emit('npc-dialogue:choice', event);
      return event;
    },
    object(p, id, x, y, clickType = 1, labels = []) {
      const first = x !== undefined ? x : 1647;
      const second = y !== undefined ? y : 4841;
      const event = {
        player: p,
        objectId: id,
        clickType,
        definition: { getActions: () => labels, getInteractions: () => labels },
        location: new core.Location(first, second, 0),
        object: new core.GameObject(id, new core.Location(first, second, 0), 10, 0),
        handled: false,
      };
      for (const fn of hooks.onObjectInteraction ?? []) {
        fn(event);
        if (event.handled) break;
      }
      return event;
    },
    zone(p) { for (const fn of hooks.onZoneEnter ?? []) fn({ player: p }); },
    login(p) { for (const fn of hooks.onPlayerLogin ?? []) fn({ player: p }); },
    tick(count) { while (count-- > 0) [...tasks].forEach((task) => task.tick()); },
    complete(key) {
      (events['quest:is-complete'] ??= []).push((event) => {
        if (event.key === key) event.complete = true;
      });
    },
  };
  return h;
}

function player(overrides = {}) {
  const attrs = new Map(), items = new Map(), varbits = new Map(), messages = [], xp = [], equipment = [], log = [];
  let location = new core.Location(3210, 3220, 0);
  const flags = new Set();
  const movementQueue = {
    points: [],
    size() { return movementQueue.points.length; },
    reset() { movementQueue.points.length = 0; return movementQueue; },
    setBlockMovement(value) { p.blocked = value; return movementQueue; },
    getBlockMovementGeneration: () => 0,
    addSteps(step) { movementQueue.points.length = 0; p.moveTo(step); return movementQueue; },
  };
  const p = {
    attrs, items, varbits, messages, xp, equipment, log, flags,
    skills: { 1: 99, 6: 99, 10: 99, 11: 99, 15: 99, 16: 99, 17: 99, 18: 99, 19: 99, 20: 99, 21: 99 },
    getAttribute: (key) => attrs.get(key),
    setAttribute: (key, value) => attrs.set(key, value),
    hasFlag: (flag) => flags.has(flag),
    setFlag: (flag, enabled = true) => { if (enabled) flags.add(flag); else flags.delete(flag); return p; },
    removeFlag: (flag) => { flags.delete(flag); return p; },
    getLocation: () => location,
    moveTo: (to) => { location = to; },
    getInventory: () => ({
      getAmount: (id) => items.get(id) ?? 0,
      getItems: () => Array.from({ length: 28 }, (_, slot) => {
        const [id, amount] = [...items.entries()].filter(([, count]) => count > 0)[slot] ?? [-1, 0];
        return new core.Item(id, amount);
      }),
      getFreeSlots: () => 28,
      isFull: () => false,
      adds: (id, amount = 1) => items.set(id, (items.get(id) ?? 0) + amount),
      deleteAtSlot: (slot, amount = 1) => {
        const [id] = [...items.entries()].filter(([, count]) => count > 0)[slot] ?? [-1, 0];
        assert.notEqual(id, -1, `missing item in inventory slot ${slot}`);
        assert.ok((items.get(id) ?? 0) >= amount, `missing item ${id}`);
        items.set(id, (items.get(id) ?? 0) - amount);
      },
      deleteNumber: (id, amount = 1) => {
        assert.ok((items.get(id) ?? 0) >= amount, `missing item ${id}`);
        items.set(id, (items.get(id) ?? 0) - amount);
      },
    }),
    getEquipment: () => ({ getItems: () => equipment, get: () => null }),
    getCombat: () => ({ reset: noop }),
    getHitpoints: () => 10,
    getMovementQueue: () => movementQueue,
    setUntargetable: (value) => { p.untargetable = value; },
    setNpcTransformationId: (id) => { p.transformId = id; },
    getUpdateFlag: () => ({ flag: () => {} }),
    performGraphic: noop,
    performAnimation: noop,
    getAppearance: () => ({ getLook: () => new Array(13).fill(0) }),
    getPacketSender: () => {
      const packet = new Proxy({
        sendVarbit: (id, value) => { varbits.set(id, value); return packet; },
        getVarbit: (id) => varbits.get(id) ?? 0,
        getVarp: (id) => varbits.get(id) ?? 0,
        sendConfig: (id, value) => { varbits.set(id, value); return packet; },
        sendSubInterface: (...args) => { log.push(['sendSubInterface', ...args]); return packet; },
        mountSubInterface: (...args) => { log.push(['sendSubInterface', ...args]); return {}; },
        sendInterface: (...args) => { log.push(['sendInterface', ...args]); return packet; },
        closeSubInterface: (...args) => { log.push(['closeSubInterface', ...args]); return packet; },
        sendCameraMoveTo: (...args) => { log.push(['sendCameraMoveTo', ...args]); return packet; },
        sendCameraLookAt: (...args) => { log.push(['sendCameraLookAt', ...args]); return packet; },
        sendCameraReset: (...args) => { log.push(['sendCameraReset', ...args]); return packet; },
        sendInterfaceRemoval: (...args) => { log.push(['sendInterfaceRemoval', ...args]); return packet; },
      }, { get: (target, key) => target[key] ?? (() => packet) });
      return packet;
    },
    getDialogueManager: () => p.manager,
    getSkillManager: () => ({
      getMaxLevel: (skill) => p.skills[skill.getIndex?.() ?? skill] ?? 99,
      getExperience: () => 0,
      addExperiences: (skill, amount) => xp.push([skill.getIndex?.() ?? skill, amount]),
    }),
    getUsername: () => 'Parity', getDisplayName: () => 'Parity',
    isDyingReturn: () => false,
    getInterfaceId: () => log.findLast(([name]) => name === 'sendInterface')?.[1] ?? -1,
    isPlayer: () => true,
    isNpc: () => false,
    isRegistered: () => true,
    sendMessage: (text) => messages.push(text),
    ...overrides,
  };
  p.attrs.set('land-of-the-goblins:migration', 3);
  p.attrs.set('the-path-of-glouphrie:migration', 2);
  p.manager = new DialogueManager(p);
  return withSideTabs(p);
}

function object(h, p, id, x = 1647, y = 4841) {
  const event = { player: p, objectId: id, location: { x, y, z: 0 }, object: new core.GameObject(id, new core.Location(x, y, 0), 10, 0) };
  (h.hooks.onObjectInteraction ?? []).forEach((fn) => fn(event));
  return event;
}

function npcInteraction(h, p, npcId, clickType, definition) {
  return npcInteractionWith(h, p, h.npcs.find((n) => n.getId?.() === npcId), clickType, definition);
}

function npcInteractionWith(h, p, npc, clickType, definition) {
  const event = { player: p, npcId: npc?.getId?.(), clickType, definition, npc };
  (h.hooks.onNpcInteraction ?? []).forEach((fn) => fn(event));
  return event;
}

function actions(labels) {
  return { getActions: () => labels };
}

// --- Land of the Goblins ---------------------------------------------------

test('LOTG start requires only Another Slice of H.A.M. and Fishing Contest plus skills', () => {
  const h = harness('LandOfTheGoblins');
  const p = player();
  h.complete('another_slice_of_ham');
  h.emit('npc-dialogue:hook', { player: p, npcId: N.GRUBFOOT_8, hook: 'quest:land-of-the-goblins:start' });
  assert.equal(h.quest.getStage(p), 0);
  assert.match(p.messages.at(-1), /Fishing Contest/);

  h.complete('fishing_contest');
  p.skills[16] = 37;
  h.emit('npc-dialogue:hook', { player: p, npcId: N.GRUBFOOT_8, hook: 'quest:land-of-the-goblins:start' });
  assert.equal(h.quest.getStage(p), 0);

  p.skills[16] = 38;
  h.emit('npc-dialogue:hook', { player: p, npcId: N.GRUBFOOT_8, hook: 'quest:land-of-the-goblins:start' });
  assert.equal(h.quest.getStage(p), 2);
  assert.equal(p.varbits.get(13599), 2);
});

test('LOTG early route walks 2 -> 4 -> 6 -> 8 through Zanik and Grubfoot', () => {
  const h = harness('LandOfTheGoblins');
  const p = player();
  h.quest.setStage(p, 2);

  assert.equal(h.variant(p, N.ZANIK_17), 'grubfoot-s-dream-talking-to-zanik-oldak');
  assert.equal(h.quest.getStage(p), 2, 'the first talk keeps stage 2');
  const question = { player: p, npcId: N.ZANIK_17, text: 'What was this new dream?', step: { player: 'What was this new dream?' } };
  h.emit('npc-dialogue:line', question);
  assert.equal(h.quest.getStage(p), 2, 'not before the player continues');
  question.after();
  assert.equal(h.quest.getStage(p), 4);
  assert.equal(h.variant(p, N.ZANIK_17), 'grubfoot-s-dream-talking-to-zanik-oldak-after-the-cutscene');

  h.action(p, N.ZANIK_17, 'YUdQ2P');
  assert.equal(h.quest.getStage(p), 6);
  assert.equal(h.variant(p, N.ZANIK_17), 'grubfoot-s-dream-talking-to-zanik-oldak-after-the-cutscene');

  const leaves = h.action(p, N.ZANIK_17, '5Ck1fo');
  assert.equal(h.quest.getStage(p), 8);
  assert.equal(leaves.steps?.[0]?.text, '[player name], Zanik, are you ready to leave?', 'the conversation goes on');
  assert.equal(h.variant(p, N.ZANIK_17), 'grubfoot-s-dream-talking-to-zanik-oldak-after-grubfoot-leaves');
  // The same route through the real dialogue runtime: tests/land-of-the-goblins-dream-route.test.cjs.
  // Oldak's free trip (8mebE2) and its arrival at stage 10: tests/land-of-the-goblins-oldak-trips.test.cjs.
  // The cave entrance (loc 2, mcannoncave) is LocTeleports' captured crawl to (2620, 9797), not this quest's.
  p.moveTo(new core.Location(2624, 3393, 0));
  assert.equal(object(h, p, 2).handled, undefined, 'the quest leaves the cave entrance to LocTeleports');
});

test('LOTG potion needs no equipment and the temple route reaches freed Zanik', () => {
  const h = harness('LandOfTheGoblins');
  const p = player();
  h.quest.setStage(p, 12);
  h.line(p, N.MAKEOVER_MAGE_2, 'Can you turn me into a goblin?');
  assert.equal(h.quest.getStage(p), 14);
  h.line(p, N.MAKEOVER_MAGE_2, 'You need to add some pharmakos berries to the potion.');
  assert.equal(h.quest.getStage(p), 16);

  p.equipment.push({ getId: () => I.GOBLIN_MAIL });
  const inventory = p.getInventory();
  inventory.adds(I.GOBLIN_POTION_4_, 1);
  const drink = { player: p, itemId: I.GOBLIN_POTION_4_, option: 'Drink' };
  h.hooks.onItemAction[0](drink);
  assert.equal(h.quest.getStage(p), 16);
  assert.match(p.manager.getCurrent().getText(), /^You must unequip all of your items/);

  p.equipment.length = 0;
  h.hooks.onItemAction[0]({ player: p, itemId: I.GOBLIN_POTION_4_, option: 'Drink' });
  assert.equal(h.quest.getStage(p), 16);
  assert.equal(p.varbits.get(739), undefined);
  p.varbits.clear();
  for (const fn of h.hooks.onInterfaceActionButton ?? []) fn({ player: p, buttonId: (739 << 16) | 21 });
  assert.equal(p.varbits.get(13615), 4);
  for (const fn of h.hooks.onInterfaceActionButton ?? []) fn({ player: p, buttonId: (739 << 16) | 30 });
  assert.equal(h.quest.getStage(p), 18);
  assert.equal(p.varbits.get(13612), 1);
  assert.equal(p.transformId, 11352, 'type 4 goblin appearance');
  assert.equal(p.items.get(I.GOBLIN_POTION_4_), 0, 'confirmed dose is consumed');
  assert.equal(p.items.get(I.GOBLIN_POTION_3_), 1, 'next dose is handed back');

  p.moveTo(new core.Location(2582, 9851, 0));
  h.choice(p, N.GOBLIN_GUARD_2, 'Yes, me Barak.');
  assert.equal(h.quest.getStage(p), 20);
  const intoTemple = h.line(p, N.GOBLIN_GUARD_2, 'You go into temple now, Barak.');
  h.tick(3);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [2582, 9851], 'nothing moves before the continue');
  // rsprox 1694 ticks 983-988: the continue, a step onto the stairs tile, fade, land at 3744,4305.
  // Ticks after the continue (T): face T+2, fade out T+3, land T+5, fade in T+6 (1694: 985/986/988/989).
  let t = 0;
  const seen = [];
  p.setPositionToFace = (loc) => seen.push([t, 'face', loc.getX(), loc.getY()]);
  const sender = p.getPacketSender;
  p.getPacketSender = () => new Proxy(sender(), { get: (target, key) => key === 'mountSubInterface'
    ? (...args) => { seen.push([t, String(args.at(-1)?.postScripts?.[0]?.args)]); return {}; }
    : target[key] });
  intoTemple.after();
  t = 1; h.tick(1);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [2581, 9851], 'steps onto the staircase tile');
  assert.equal(p.blocked, true, 'held on the stairs');
  for (t = 2; t <= 5; t++) h.tick(1);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [3744, 4305], 'arrives where the capture lands');
  t = 6; h.tick(1);
  assert.deepEqual(seen, [[2, 'face', 2581, 9852], [3, '0,255,0,0,50'], [6, '0,0,0,255,50']], 'captured face and fade ticks');
  assert.equal(p.flags.has('movement:ignore-clipping'), false, 'scoped walk flag is released');
  h.zone(p);
  assert.equal(h.quest.getStage(p), 22);

  object(h, p, core.ObjectIdentifiers.CRATE_284);
  assert.equal(h.quest.getStage(p), 22);
  const prisonVariant = h.variant(p, N.ZANIK_21);
  assert.equal(prisonVariant, 'the-temple-of-tribes-talking-to-zanik');
  assert.equal(h.quest.getStage(p), 24);
  h.action(p, N.ZANIK_21, 'EPc9qL');
  assert.equal(h.quest.getStage(p), 26);
});

test('LOTG potion ignores empty equipment placeholders but refuses a real worn item', () => {
  const h = harness('LandOfTheGoblins');
  const empty = player();
  h.quest.setStage(empty, 16);
  empty.equipment.push(...Array.from({ length: 14 }, () => new core.Item(-1, 0)));
  empty.items.set(I.GOBLIN_POTION_4_, 1);
  h.hooks.onItemAction[0]({ player: empty, itemId: I.GOBLIN_POTION_4_, option: 'Drink' });
  assert.equal(empty.prompt, undefined);
  for (const fn of h.hooks.onInterfaceActionButton ?? []) fn({ player: empty, buttonId: (739 << 16) | 30 });
  assert.equal(h.quest.getStage(empty), 18, 'placeholder equipment does not block the potion');

  const worn = player();
  h.quest.setStage(worn, 16);
  worn.equipment.push(new core.Item(I.GOBLIN_MAIL, 1));
  worn.items.set(I.GOBLIN_POTION_4_, 1);
  h.hooks.onItemAction[0]({ player: worn, itemId: I.GOBLIN_POTION_4_, option: 'Drink' });
  assert.match(worn.manager.getCurrent().getText(), /^You must unequip all of your items/);
  assert.equal(h.quest.getStage(worn), 16, 'a real equipped item still refuses the potion');
});

test('LOTG temple spawns and guard mail use the capture 1694 ids and tiles', () => {
  const h = harness('LandOfTheGoblins');
  const p = player();
  h.quest.setStage(p, 34);
  h.login(p);

  const tileOf = (id) => {
    const npc = h.npcs.find((entry) => entry.getId?.() === id && entry.owner === p);
    assert.ok(npc, `missing temple spawn ${id}`);
    const location = npc.getLocation();
    return [location.getX(), location.getY()];
  };
  const guards = [
    [N.GUARD_155, 3732, 4320], [N.GUARD_157, 3735, 4329], [N.GUARD_154, 3753, 4329],
    [N.GUARD_152, 3756, 4320], [N.GUARD_153, 3753, 4311], [N.GUARD_156, 3735, 4311],
  ];
  const priests = [
    [N.PRIEST_12, 3724, 4316], [N.PRIEST_16, 3724, 4332], [N.PRIEST_10, 3757, 4340],
    [N.PRIEST_6, 3760, 4319], [N.PRIEST_8, 3761, 4307], [N.PRIEST_14, 3734, 4302],
  ];
  for (const [id, x, y] of [...guards, ...priests]) assert.deepEqual(tileOf(id), [x, y]);

  const condition = h.hooks.onNpcDialogueCondition[0];
  const guardMouths = [
    [3733, 4320], [3736, 4328], [3752, 4328], [3755, 4320], [3752, 4312], [3736, 4312],
  ];
  const mailFor = (guard, mail, fromX, fromY) => {
    p.getEquipment = () => ({ get: () => ({ getId: () => mail }) });
    p.moveTo(new core.Location(fromX, fromY, 0));
    npcInteraction(h, p, guard, 2, actions(['Talk-to', 'Pass']));
    return condition({ player: p, npcId: guard, stepId: 'TTlqPM' });
  };
  const mails = [I.WHITE_GOBLIN_MAIL, I.YELLOW_GOBLIN_MAIL, I.BLACK_GOBLIN_MAIL,
    I.BLUE_GOBLIN_MAIL, I.ORANGE_GOBLIN_MAIL, I.PURPLE_GOBLIN_MAIL];
  guards.forEach(([guard], index) => {
    const [fromX, fromY] = guardMouths[index];
    assert.equal(mailFor(guard, mails[index], fromX, fromY), true, `guard ${guard} accepts its tribe's mail`);
  });
  assert.equal(mailFor(N.GUARD_155, I.BLACK_GOBLIN_MAIL, 3733, 4320), false, 'white guard rejects black mail');

  const passAt = (guard, x, y, mail) => {
    p.getEquipment = () => ({ get: () => ({ getId: () => mail }) });
    p.moveTo(new core.Location(x, y, 0));
    npcInteraction(h, p, guard, 2, actions(['Talk-to', 'Pass']));
    return [p.getLocation().getX(), p.getLocation().getY()];
  };
  const guardTos = [
    [3731, 4320], [3734, 4330], [3754, 4330], [3757, 4320], [3754, 4310], [3734, 4310],
  ];
  guards.forEach(([guard], index) => {
    const [fromX, fromY] = guardMouths[index];
    const [toX, toY] = guardTos[index];
    assert.deepEqual(passAt(guard, fromX, fromY, mails[index]), [toX, toY], `guard ${guard} pass in`);
    assert.deepEqual(passAt(guard, toX, toY, mails[index]), [fromX, fromY], `guard ${guard} pass out`);
    assert.equal(p.flags.has('movement:ignore-clipping'), false, 'scoped flag restored');
  });
  assert.deepEqual(passAt(N.GUARD_154, 3754, 4329, I.BLACK_GOBLIN_MAIL), [3752, 4328],
    'actual cardinal guard approach reverses through the black mouth');
  assert.deepEqual(passAt(N.GUARD_154, 3754, 4329, I.WHITE_GOBLIN_MAIL), [3752, 4328],
    'wrong mail from the cardinal inside approach is thrown out');
  assert.equal(condition({ player: p, npcId: N.GUARD_154, stepId: 'uDN0yd' }), true);
  assert.deepEqual(passAt(N.GUARD_154, 3752, 4329, I.WHITE_GOBLIN_MAIL), [3752, 4329],
    'wrong mail from the outside cardinal approach does not enter');
  assert.deepEqual(passAt(N.GUARD_155, 3733, 4320, I.BLACK_GOBLIN_MAIL), [3733, 4320],
    'denied entry does not move');
  assert.deepEqual(passAt(N.GUARD_155, 3731, 4320, I.BLACK_GOBLIN_MAIL), [3733, 4320],
    'wrong mail exit is thrown out');
  assert.equal(p.flags.has('movement:ignore-clipping'), false, 'scoped clipping flag is restored');

  const done = player();
  h.quest.setStage(done, 56);
  h.login(done);
  assert.ok(h.npcs.some((entry) => entry.getId?.() === N.GUARD_155 && entry.owner === done),
    'completed players still see the temple guards');
  done.getEquipment = () => ({ get: () => ({ getId: () => I.WHITE_GOBLIN_MAIL }) });
  done.moveTo(new core.Location(3733, 4320, 0));
  npcInteraction(h, done, N.GUARD_155, 2, actions(['Talk-to', 'Pass']));
  assert.deepEqual([done.getLocation().getX(), done.getLocation().getY()], [3731, 4320],
    'post-quest pass still crosses without progress');
  assert.equal(h.quest.getStage(done), 56);
});

test('LOTG temple staircase 43261 lets named goblins down and turns humans away', () => {
  const h = harness('LandOfTheGoblins');
  const stairs = (p) => object(h, p, core.ObjectIdentifiers.STAIRS_243, 2581, 9852);
  const at = (p) => [p.getLocation().getX(), p.getLocation().getY()];

  const human = player();
  h.quest.setStage(human, 34);
  h.login(human);
  human.moveTo(new core.Location(2581, 9851, 0));
  assert.equal(stairs(human).handled, true);
  assert.equal(human.manager.isActive(), true, 'a guard stops the human');
  h.tick(6);
  assert.deepEqual(at(human), [2581, 9851], 'a human stays in the cave');

  const named = () => {
    const p = player();
    h.quest.setStage(p, 34);
    p.attrs.set('quest.land_of_the_goblins.bits', (1 << 6) | (1 << 7));
    h.login(p);
    return p;
  };

  // rsprox 1694 ticks 1668-1673: on the tile, face the stairs (north), land 3 ticks after the
  // handler, fade in a tick after landing.
  const goblin = named();
  const faced = [];
  goblin.setPositionToFace = (loc) => faced.push([loc.getX(), loc.getY()]);
  const fades = [];
  const sender = goblin.getPacketSender;
  goblin.getPacketSender = () => {
    const packet = sender();
    return new Proxy(packet, { get: (target, key) => key === 'mountSubInterface'
      ? (...args) => { fades.push([tick, JSON.stringify(args.at(-1)?.postScripts?.[0]?.args)]); return {}; }
      : target[key] });
  };
  let tick = 0;
  const step = (n) => { while (n-- > 0) { h.tick(1); tick++; } };
  goblin.moveTo(new core.Location(2581, 9851, 0));
  stairs(goblin);
  step(1);
  assert.deepEqual(faced.at(-1), [2581, 9852], 'faces the staircase to the north');
  assert.equal(goblin.blocked, true, 'held for the descent');
  step(1);
  assert.deepEqual(at(goblin), [2581, 9851]);
  step(1);
  assert.deepEqual(at(goblin), [3744, 4305], 'a goblin goes down to the temple');
  assert.equal(goblin.blocked, false, 'released on landing');
  const fadeInTick = fades.find(([, args]) => args?.startsWith('[0,0'))?.[0];
  step(1);
  const fadeIn = fades.filter(([, args]) => args?.startsWith('[0,0')).map(([t]) => t);
  assert.ok(fadeIn.length === 1 && fadeIn[0] === 3 && fadeInTick === undefined, `fade-in a tick after landing (${JSON.stringify(fades)})`);

  // Walking off before the hold starts cancels the descent.
  const leaver = named();
  leaver.moveTo(new core.Location(2581, 9851, 0));
  stairs(leaver);
  for (const fn of h.hooks.onWalkRoute ?? []) fn({ player: leaver });
  leaver.moveTo(new core.Location(2581, 9846, 0));
  h.tick(6);
  assert.deepEqual(at(leaver), [2581, 9846], 'a player who walked off stays where they went');

  // The guards' line only sends a player down from beside the stairs.
  const away = named();
  away.moveTo(new core.Location(2582, 9851, 0));
  const line = h.line(away, N.GOBLIN_GUARD_2, 'You go into temple now, Barak.');
  away.moveTo(new core.Location(3222, 3218, 0));
  line.after();
  h.tick(7);
  assert.deepEqual(at(away), [3222, 3218], 'a player who teleported away is not pulled back');
});

test('LOTG guard pass restores scoped clipping on walk cancel and logout', () => {
  const h = harness('LandOfTheGoblins');
  const p = player();
  h.quest.setStage(p, 34);
  h.login(p);
  p.getEquipment = () => ({ get: () => ({ getId: () => I.WHITE_GOBLIN_MAIL }) });
  const pending = { size: () => 1, reset: () => pending, addSteps: noop, setBlockMovement: () => pending };
  p.getMovementQueue = () => pending;
  p.moveTo(new core.Location(3733, 4320, 0));
  npcInteraction(h, p, N.GUARD_155, 2, actions(['Talk-to', 'Pass']));
  assert.equal(p.flags.has('movement:ignore-clipping'), true, 'flag active while queue is pending');
  for (const fn of h.hooks.onWalkRoute ?? []) fn({ player: p });
  assert.equal(p.flags.has('movement:ignore-clipping'), false, 'walk cancel restores the flag');

  p.moveTo(new core.Location(3733, 4320, 0));
  npcInteraction(h, p, N.GUARD_155, 2, actions(['Talk-to', 'Pass']));
  assert.equal(p.flags.has('movement:ignore-clipping'), true);
  for (const fn of h.hooks.onPlayerLogout ?? []) fn({ player: p });
  assert.equal(p.flags.has('movement:ignore-clipping'), false, 'logout restores the flag');
});

test('LOTG Bighead unlocks keys and the six keys open the crypt', () => {
  const h = harness('LandOfTheGoblins');
  const p = player();
  h.quest.setStage(p, 26);
  assert.equal(h.variant(p, N.HIGH_PRIEST_BIGHEAD), 'the-temple-of-tribes-talking-to-high-priest-bighead');
  assert.equal(h.quest.getStage(p), 28);
  assert.equal(h.variant(p, N.HIGH_PRIEST_BIGHEAD), 'the-temple-of-tribes-talking-to-high-priest-bighead-2');
  h.action(p, N.HIGH_PRIEST_BIGHEAD, 'jarIa4');
  assert.equal(h.quest.getStage(p), 30);
  h.variant(p, N.HIGH_PRIEST_BIGHEAD);
  assert.equal(h.quest.getStage(p), 32);
  h.line(p, N.HIGH_PRIEST_BIGHEAD, 'Crypt door locked by six keys, kept by six tribal priests.');
  assert.equal(h.quest.getStage(p), 34);

  p.varbits.clear();
  h.login(p);
  assert.equal(p.varbits.get(13602), 0, 'whitefish knowledge stays false until Aggie explains it');
  h.line(p, N.AGGIE, 'Hemenster Whitefish?');
  assert.equal(p.varbits.get(13602), 0, 'an unrelated Aggie line does not publish knowledge');
  h.line(p, N.AGGIE, 'Anyway, if you do have something you want the dye removing from, just bring me a Hemenster Whitefish and five coins.');
  assert.equal(p.varbits.get(13602), 1, 'Aggie publishes the native whitefish knowledge bit');
  assert.equal(h.quest.getStage(p), 34, 'whitefish knowledge does not advance the quest');

  h.quest.setStage(p, 32);
  npcInteraction(h, p, N.PRIEST_12, 2, actions(['Talk-to', 'Pickpocket', null, null]));
  assert.equal(p.items.get(I.SARAGORGAK_KEY), undefined, 'keys are not stealable before Bighead explains the crypt');
  h.quest.setStage(p, 34);
  const priestKeys = [
    [N.PRIEST_12, I.SARAGORGAK_KEY, 'white'],
    [N.PRIEST_16, I.YURKOLGOKH_KEY, 'yellow'],
    [N.PRIEST_10, I.HUZAMOGAARB_KEY, 'black'],
    [N.PRIEST_6, I.EKELESHUUN_KEY, 'blue'],
    [N.PRIEST_8, I.NAROGOSHUUN_KEY, 'orange'],
    [N.PRIEST_14, I.HOROGOTHGAR_KEY, 'purple'],
  ];
  for (const [priest, key, tribe] of priestKeys) {
    npcInteraction(h, p, priest, 2, actions(['Talk-to', 'Pickpocket', null, null]));
    h.tick(1);
    assert.equal(p.items.get(key), 1, `${tribe} priest ${priest} gives its own key`);
  }
  npcInteraction(h, p, N.PRIEST_12, 2, actions(['Talk-to', 'Pickpocket', null, null]));
  assert.match(p.messages.at(-1), /already stolen/);

  const keys = [I.SARAGORGAK_KEY, I.YURKOLGOKH_KEY, I.HUZAMOGAARB_KEY, I.EKELESHUUN_KEY, I.NAROGOSHUUN_KEY, I.HOROGOTHGAR_KEY];
  for (const key of keys) p.items.set(key, 1);
  p.attrs.set('quest.land_of_the_goblins.keys', 63);
  const gate = object(h, p, core.ObjectIdentifiers.GATE_231);
  assert.equal(gate.handled, true);
  assert.equal(p.attrs.get('quest.land_of_the_goblins.bits') & (1 << 12), 1 << 12);
  assert.equal(p.getInventory().getAmount(I.SARAGORGAK_KEY), 0);
});

test('LOTG crypt ghosts advance the priest names up to Yu\'biusk', () => {
  const h = harness('LandOfTheGoblins');
  const p = player();
  h.quest.setStage(p, 38);
  p.attrs.set('quest.land_of_the_goblins.bits', 1 << 12);
  object(h, p, core.ObjectIdentifiers.GRAVE_36);
  h.line(p, N.SNOTHEAD_2, 'Snailfeet. That his name.');
  assert.equal(h.quest.getStage(p), 40);
  h.line(p, N.SNAILFEET_2, 'Mosschin.');
  assert.equal(h.quest.getStage(p), 42);
  h.line(p, N.MOSSCHIN_2, 'Redeyes.');
  assert.equal(h.quest.getStage(p), 44);
  h.line(p, N.REDEYES_2, 'Strongbones. He was a mighty high priest.');
  assert.equal(h.quest.getStage(p), 46);
  h.line(p, N.STRONGBONES_2, 'Yu\'biusk is another plane of existence.');
  assert.equal(h.quest.getStage(p), 48);
});

test('LOTG machine only runs at stage 50 and completes once through the box', () => {
  const h = harness('LandOfTheGoblins');
  const p = player();
  h.quest.setStage(p, 48);
  object(h, p, core.ObjectIdentifiers.MACHINE_20);
  assert.match(p.messages.at(-1), /not ready/);

  h.line(p, N.OLDAK, 'meet us by the fungus ring');
  assert.equal(h.quest.getStage(p), 50);
  p.varbits.clear();
  h.login(p);
  assert.equal(p.varbits.get(13618), 0, 'machine explanation is false before Oldak explains it');
  assert.equal(p.varbits.get(13611), 0, 'fairy ring is idle before activation');
  h.line(p, N.OLDAK_4, 'Ah, the machine is nearly ready.');
  assert.equal(p.varbits.get(13618), 0, 'the intro line does not publish the explanation');
  h.line(p, N.OLDAK_4, 'The inner circle has a radius of one zurg, the middle circle has a radius of two zurgs, and the outer circle has a radius of three zurgs. You will need to distribute the power in proportion to the area of each circle.');
  assert.equal(p.varbits.get(13618), 1, 'Oldak publishes the machine explanation bit');
  assert.equal(h.quest.getStage(p), 50, 'the explanation does not advance the quest');
  object(h, p, core.ObjectIdentifiers.MACHINE_20);
  assert.ok(p.log.some((row) => row[0] === 'sendSubInterface' && row[1] === ((161 << 16) | 16) && row[2] === 738), 'opens the real 738 relay');
  const press = (child) => {
    for (const fn of h.hooks.onInterfaceActionButton ?? []) fn({ player: p, buttonId: (738 << 16) | child });
  };
  for (let i = 0; i < 9; i++) press(21);
  for (let i = 0; i < 4; i++) press(23);
  press(25);
  assert.deepEqual([p.varbits.get(13603), p.varbits.get(13604), p.varbits.get(13605)], [9, 4, 1]);
  assert.deepEqual([
    p.attrs.get('land-of-the-goblins:machine-1'),
    p.attrs.get('land-of-the-goblins:machine-2'),
    p.attrs.get('land-of-the-goblins:machine-3'),
  ], [9, 4, 1], 'relay values persist for relog');
  press(38);
  assert.ok(p.log.some((row) => row[0] === 'closeSubInterface' && row[1] === ((161 << 16) | 16)));
  assert.equal(p.varbits.get(13611), 1, 'correct relay publishes the animating flag');
  assert.equal(h.quest.getStage(p), 50, 'activation does not advance the stage before arrival');
  h.action(p, N.OLDAK_4, 'UszKmx');
  assert.equal(h.quest.getStage(p), 52);
  assert.equal(p.varbits.get(13611), 2, 'arrival publishes the captured cutscene value');
  assert.ok(p.log.some((row) => row[0] === 'sendCameraMoveTo' && row[1] === 3568 && row[2] === 4366 && row[3] === 450), 'Yu\'biusk camera track');
  h.tick(10);
  assert.equal(p.varbits.get(13611), 0, 'the animating flag clears when the cutscene ends');
  assert.equal(h.quest.getStage(p), 52, 'cutscene cleanup does not advance the quest');
  h.action(p, N.ZANIK_7, 'Eh5lL0');
  assert.equal(h.quest.getStage(p), 54);
  assert.ok(p.log.some((row) => row[0] === 'sendCameraMoveTo' && row[1] === 3546 && row[2] === 4389 && row[3] === 580), 'strange-box camera track');
  const formEnded = [];
  (h.events['goblin-form:ended'] ??= []).push((event) => formEnded.push(event.player));
  h.action(p, N.OLDAK, 'dfkFWY');
  assert.equal(h.quest.getStage(p), 56);
  assert.equal(h.quest.isComplete(p), true);
  assert.ok(formEnded.includes(p), 'completion ends the goblin form, so goblin mail comes off (GoblinMail)');
  assert.equal(h.quest.complete(p), false);
  assert.deepEqual(p.xp.map((entry) => entry[1]), [8000, 8000, 8000, 8000]);
});

test('LOTG dream cutscene drives camera, fade, minimap and interruption cleanup', () => {
  const h = harness('LandOfTheGoblins');
  const p = player();
  h.quest.setStage(p, 4);
  h.action(p, N.ZANIK_17, 'zSUlVq');
  assert.ok(p.log.some((row) => row[0] === 'sendCameraMoveTo' && row[1] === 3864 && row[2] === 4369 && row[3] === 520));
  assert.ok(p.log.some((row) => row[0] === 'sendSubInterface' && row[2] === 174), 'fade overlay');
  assert.equal(p.varbits.get(6719), 2);
  assert.equal(p.varbits.get(542), 1);
  assert.equal(p.varbits.get(12139), 1, 'shared cinematic marker matches 542');
  assert.equal(h.quest.getStage(p), 4, 'the cinematic marker does not advance the quest');
  assert.equal(p.blocked, true);
  h.tick(5);
  assert.ok(p.log.some((row) => row[0] === 'sendCameraMoveTo' && row[1] === 3868 && row[2] === 4391));
  h.action(p, N.ZANIK_17, 'YUdQ2P');
  assert.ok(p.log.some((row) => row[0] === 'sendCameraReset'));
  assert.equal(p.varbits.get(6719), 0);
  assert.equal(p.varbits.get(542), 0);
  assert.equal(p.varbits.get(12139), 0, 'shared cinematic marker clears with 542');
  assert.equal(h.quest.getStage(p), 6, 'the cutscene\'s end is stage 6 (rsprox 1694 tick 509)');
  assert.equal(p.blocked, false);

  // Logging out mid-scene cancels the camera and re-enables controls.
  h.quest.setStage(p, 4);
  h.action(p, N.ZANIK_17, 'zSUlVq');
  for (const fn of h.hooks.onPlayerLogout ?? []) fn({ player: p });
  assert.equal(p.varbits.get(6719), 0);
  assert.equal(p.varbits.get(542), 0);
  assert.equal(p.varbits.get(12139), 0, 'logout clears the shared cinematic marker');
  assert.equal(h.quest.getStage(p), 4, 'logout cleanup does not advance the quest');
  assert.equal(p.blocked, false);
  const before = p.log.length;
  h.tick(8);
  assert.equal(p.log.length, before, 'cutscene timers stop on logout');
});

// --- The Path of Glouphrie ------------------------------------------------

const MONOLITH_INITIAL = [
  { size: 2, x: 2788, y: 4245 },
  { size: 2, x: 2787, y: 4253 },
  { size: 2, x: 2790, y: 4253 },
  { size: 2, x: 2787, y: 4256 },
  { size: 1, x: 2791, y: 4257 },
];

function storeroom(h, p) {
  const byIndex = (index) => h.npcs.find((entry) => entry.owner === p
    && entry.getAttribute?.('the-path-of-glouphrie:monolith') === index);
  const positions = MONOLITH_INITIAL.map((spot, index) => {
    const entry = byIndex(index);
    return entry ? [entry.getLocation().getX(), entry.getLocation().getY()] : [spot.x, spot.y];
  });
  const npc = (index) => {
    const [x, y] = positions[index];
    const entry = byIndex(index);
    return entry && entry.getLocation().getX() === x && entry.getLocation().getY() === y ? entry : undefined;
  };
  return {
    positions,
    npc,
    push(index, playerX, playerY) {
      const entry = npc(index);
      assert.ok(entry, `monolith ${index} at ${positions[index]}`);
      p.moveTo(new core.Location(playerX, playerY, 0));
      npcInteractionWith(h, p, entry, 2, actions(['Talk-to', 'Push', 'Reset']));
      const location = entry.getLocation();
      positions[index] = [location.getX(), location.getY()];
      return entry;
    },
    reset(index = 0) {
      const entry = npc(index);
      assert.ok(entry, 'monolith available for reset');
      npcInteractionWith(h, p, entry, 3, actions(['Talk-to', 'Push', 'Reset']));
      assert.ok(p.prompt?.pairs, 'reset prompt');
      p.prompt.pairs[1]();
      MONOLITH_INITIAL.forEach((spot, position) => { positions[position] = [spot.x, spot.y]; });
    },
  };
}

function chest(h, p, id, x, y) {
  const event = { player: p, objectId: id, location: { x, y, z: 0 } };
  (h.hooks.onObjectInteraction ?? []).forEach((fn) => fn(event));
}

const openShapes = (h, p, x, y) => chest(h, p, core.ObjectIdentifiers.CHEST_235, x, y);
const openKey = (h, p) => chest(h, p, core.ObjectIdentifiers.CHEST_233, 2785, 4261);
const openGolden = (h, p) => chest(h, p, core.ObjectIdentifiers.CHEST_230, 2789, 4258);

function pushQuestSequence(h, p) {
  const monoliths = storeroom(h, p);
  monoliths.push(0, 2789, 4244);
  monoliths.push(1, 2788, 4252);
  monoliths.push(3, 2786, 4255);
  monoliths.push(4, 2791, 4258);
  monoliths.push(3, 2790, 4257);
  monoliths.push(2, 2792, 4254);
  return monoliths;
}

test('POG starts at stage 2 and the storeroom puzzle reaches the machine-ready stage', () => {
  const h = harness('PathOfGlouphrie');
  const p = player();
  ['the_eyes_of_glouphrie', 'waterfall_quest', 'tree_gnome_village'].forEach((key) => h.complete(key));
  h.emit('npc-dialogue:hook', { player: p, npcId: N.KING_BOLREN, hook: 'quest:the-path-of-glouphrie:start' });
  assert.equal(h.quest.getStage(p), 2);
  assert.equal(p.varbits.get(15288), 2);

  h.line(p, N.KING_BOLREN, 'Did you have a look down in the caves?');
  assert.equal(h.quest.getStage(p), 4);
  h.choice(p, N.GOLRIE, 'I need your help with a device.');
  assert.equal(h.quest.getStage(p), 6);
  assert.equal(h.npcs.filter((entry) => entry.owner === p && [N.COL_00FFFF_BIG_MONOLITH_COL, N.COL_00FFFF_SMALL_MONOLITH_COL].includes(entry.getId?.())).length, 5);
  assert.equal(core.NpcDefinition.forId(N.COL_00FFFF_BIG_MONOLITH_COL).getSize(), 2, 'cache big monolith is 2x2');
  assert.equal(core.NpcDefinition.forId(N.COL_00FFFF_SMALL_MONOLITH_COL).getSize(), 1, 'cache small monolith is 1x1');

  object(h, p, core.ObjectIdentifiers.TUNNEL_59);
  assert.equal(h.quest.getStage(p), 8);
  object(h, p, core.ObjectIdentifiers.LECTERN_16);
  assert.equal(h.quest.getStage(p), 8);
  assert.match(p.messages.at(-1), /blocked by the monoliths/);

  const monoliths = pushQuestSequence(h, p);
  assert.deepEqual(monoliths.positions, [[2788, 4246], [2787, 4254], [2789, 4253], [2787, 4256], [2791, 4256]]);
  assert.equal(h.quest.getStage(p), 12, 'the full captured push sequence completes the puzzle');

  // The chime is made before the diary in the real route; it cannot reach 16 alone.
  p.items.set(I.CRYSTAL_CHIME_SEED, 1);
  for (const fn of h.hooks.onItemOnObject ?? []) fn({ player: p, itemId: I.CRYSTAL_CHIME_SEED, objectId: 49910 });
  assert.ok(p.items.get(I.CRYSTAL_CHIME) >= 1);
  assert.equal(h.quest.getStage(p), 12, 'chime alone does not skip the mandatory diary');

  object(h, p, core.ObjectIdentifiers.LECTERN_16);
  assert.equal(h.quest.getStage(p), 12, 'lectern opens the chapter interface first');
  assert.ok(p.log.some((row) => row[0] === 'sendInterface' && row[1] === 854), 'interface 854 opens');
  const chapter = (child) => {
    for (const fn of h.hooks.onInterfaceActionButton ?? []) fn({ player: p, buttonId: (854 << 16) | child, handled: false });
  };
  chapter(9);
  assert.equal(h.quest.getStage(p), 12, 'chapter 2 is rejected before chapter 1');
  assert.match(p.messages.at(-1), /earlier chapters/);
  chapter(5);
  assert.equal(h.quest.getStage(p), 14);
  assert.equal(p.varbits.get(15291), 1);
  assert.ok(p.log.some((row) => row[0] === 'sendCameraMoveTo' && row[1] === 2528 && row[2] === 3166 && row[3] === 480), 'diary vision camera');
  chapter(5);
  assert.match(p.messages.at(-1), /already read/);
  chapter(9);
  assert.equal(p.varbits.get(15292), 1);
  assert.equal(h.quest.getStage(p), 14, 'chime is ready but the third chapter is still missing');
  chapter(13);
  assert.equal(p.varbits.get(15293), 1);
  assert.equal(h.quest.getStage(p), 16, 'machine-ready only after all three chapters');

  openShapes(h, p, 2791, 4249);
  assert.equal(p.items.get(I.RED_SQUARE), 1);
  p.messages.length = 0;
  openShapes(h, p, 2791, 4249);
  assert.match(p.messages.at(-1), /empty/);
});

test('POG storeroom chests require the actual monolith positions and reset does not reloot', () => {
  const h = harness('PathOfGlouphrie');
  const p = player();
  h.quest.setStage(p, 6);
  h.login(p);
  const monoliths = storeroom(h, p);

  openShapes(h, p, 2791, 4249);
  assert.match(p.messages.at(-1), /monoliths block/, 'first chest needs the southern move');
  assert.equal(p.items.get(I.RED_CIRCLE), undefined);

  // Wrong side: stepping west of the southern 2x2 pushes it east, not south.
  monoliths.push(0, 2787, 4246);
  assert.deepEqual(monoliths.positions[0], [2789, 4245], 'player-side push moves it away');
  openShapes(h, p, 2791, 4249);
  assert.match(p.messages.at(-1), /monoliths block/, 'wrong position does not open the chest');
  monoliths.reset();
  assert.deepEqual(monoliths.positions, MONOLITH_INITIAL.map((spot) => [spot.x, spot.y]), 'reset restores anchors');
  openShapes(h, p, 2791, 4249);
  assert.match(p.messages.at(-1), /monoliths block/, 'reset re-locks the unlooted chest');

  monoliths.push(0, 2789, 4244);
  openShapes(h, p, 2791, 4249);
  assert.equal(p.items.get(I.RED_CIRCLE), 1, 'first chest opens after the southern move');

  openShapes(h, p, 2788, 4262);
  assert.match(p.messages.at(-1), /monoliths block/, 'second chest needs both next moves');
  monoliths.push(1, 2788, 4252);
  monoliths.push(3, 2786, 4255);
  openShapes(h, p, 2788, 4262);
  assert.equal(p.items.get(I.GREEN_SQUARE), 1, 'second chest opens after south-west and north-west east');
  openKey(h, p);
  assert.equal(p.items.get(I.CHEST_KEY_9), 1, 'first key chest follows the second shapes chest');

  openGolden(h, p);
  assert.match(p.messages.at(-1), /monoliths block/, 'golden chest still needs the small and north-west west moves');
  monoliths.push(4, 2791, 4258);
  monoliths.push(3, 2790, 4257);
  openGolden(h, p);
  assert.equal(p.items.get(I.STRONGROOM_KEY), 1, 'golden chest opens after small north and north-west west');
  assert.equal(p.items.get(I.CRYSTAL_CHIME_SEED), 1);
  openShapes(h, p, 2793, 4253);
  assert.equal(p.items.get(I.BLUE_CIRCLE), 1, 'third shapes chest follows the golden chest');
  assert.equal(h.quest.getStage(p), 10, 'third chest does not complete the gate push');

  // Blocking the north-west monolith with the south-west 2x2 must refuse the move.
  const before = [...monoliths.positions[3]];
  monoliths.push(3, 2788, 4258);
  assert.deepEqual(monoliths.positions[3], before, 'blocked push leaves the monolith in place');
  assert.match(p.messages.at(-1), /won't budge/);

  // Reset must not duplicate a looted chest or leave a stale puzzle bit behind.
  p.messages.length = 0;
  p.attrs.set('quest.the_path_of_glouphrie.bits', Number(p.attrs.get('quest.the_path_of_glouphrie.bits')) | (0b1111 << 15));
  monoliths.reset();
  const firstChestBefore = p.items.get(I.RED_CIRCLE);
  openShapes(h, p, 2791, 4249);
  assert.match(p.messages.at(-1), /empty/);
  assert.equal(p.items.get(I.RED_CIRCLE), firstChestBefore, 'reset does not re-grant a looted chest');
  assert.equal(p.attrs.get('quest.the_path_of_glouphrie.bits') & (0b1111 << 15), 0, 'no stale monolith bits');
});

test('POG monoliths stand on their owner\'s blocking locs, which move with a push', () => {
  // RSProx 1694 t2952-3007: loc 49584 (2x2) and 49586 (1x1) under the monoliths, sent again on the new tile after a push.
  const standing = new Set();
  const objectManager = { register: (object) => standing.add(object), deregister: (object) => standing.delete(object), objectsAt: () => [] };
  const h = harness('PathOfGlouphrie', { objectManager });
  const p = player();
  h.quest.setStage(p, 6);
  const locs = () => [...standing].filter((o) => o.getId() === 49584 || o.getId() === 49586)
    .map((o) => [o.getId(), o.getLocation().getX(), o.getLocation().getY(), o.getOwner() === p]).sort((a, b) => a[2] - b[2] || a[1] - b[1]);
  h.login(p);
  assert.deepEqual(locs(), [[49584, 2788, 4245, true], [49584, 2787, 4253, true], [49584, 2790, 4253, true], [49584, 2787, 4256, true], [49586, 2791, 4257, true]]);
  const monoliths = storeroom(h, p);
  monoliths.push(0, 2789, 4244);
  assert.deepEqual(locs()[0], [49584, 2788, 4246, true]);
  assert.equal(locs().length, 5, 'none is left on the old tile');
  monoliths.reset();
  assert.deepEqual(locs()[0], [49584, 2788, 4245, true]);
  for (const fn of h.hooks.onPlayerLogout ?? []) fn({ player: p });
  assert.deepEqual(locs(), [], 'gone with their owner');
});

test('POG monolith positions persist across relog and stay owner-local with blocking', () => {
  const h = harness('PathOfGlouphrie');
  const a = player();
  const b = player();
  h.quest.setStage(a, 6);
  h.quest.setStage(b, 6);
  h.login(a);
  h.login(b);
  const first = storeroom(h, a);
  first.push(0, 2789, 4244);
  assert.deepEqual(first.positions[0], [2788, 4246]);

  openShapes(h, a, 2791, 4249);
  assert.equal(a.items.get(I.RED_CIRCLE), 1, 'player A opens after their own push');
  openShapes(h, b, 2791, 4249);
  assert.match(b.messages.at(-1), /monoliths block/, 'player B is unaffected by A');

  for (const fn of h.hooks.onPlayerLogout ?? []) fn({ player: a });
  assert.ok(h.npcs.some((npc) => npc.removed && npc.owner === a), 'owner monoliths despawn on logout');
  h.login(a);
  const relog = storeroom(h, a);
  assert.deepEqual(relog.positions[0], [2788, 4246], 'saved position is restored');
  assert.equal(h.quest.getStage(a), 10);
  openShapes(h, a, 2791, 4249);
  assert.equal(a.items.get(I.RED_CIRCLE), 1, 'first chest still open after relog');

  const area = h.areas.find((candidate) => candidate.constructor.name === 'StoreroomMonolithArea');
  assert.ok(area, 'storeroom collision area registered');
  a.moveTo(new core.Location(2785, 4244, 0));
  area.postEnter(a);
  area.process(a);
  assert.deepEqual([a.getLocation().getX(), a.getLocation().getY()], [2785, 4244]);
  a.moveTo(new core.Location(2788, 4246, 0));
  area.process(a);
  assert.deepEqual([a.getLocation().getX(), a.getLocation().getY()], [2785, 4244], 'A is returned off the monolith tile');
  b.moveTo(new core.Location(2786, 4244, 0));
  area.postEnter(b);
  area.process(b);
  assert.deepEqual([b.getLocation().getX(), b.getLocation().getY()], [2786, 4244], 'B free position is untouched');
});

test('POG machine, creature and Longramble route uses the real stage values', () => {
  const h = harness('PathOfGlouphrie');
  const p = player();
  h.quest.setStage(p, 14);
  object(h, p, core.ObjectIdentifiers.YEWNOCKS_MACHINE_2);
  assert.match(p.messages.at(-1), /dormant/);

  h.quest.setStage(p, 16);
  h.action(p, N.KING_BOLRIE, 'Lv5xyo');
  assert.equal(h.quest.getStage(p), 16, 'completion cutscene needs the birds stage');

  // Open the real machine interface, read its two targets and solve with three discs.
  object(h, p, core.ObjectIdentifiers.YEWNOCKS_MACHINE_2);
  const shown = p.messages.at(-1).match(/shows (\d+) for the first slot and (\d+) for the other two/);
  assert.ok(shown, p.messages.at(-1));
  const target1 = Number(shown[1]);
  const target2 = Number(shown[2]);
  const values = [1, 3, 4, 8, 9, 16];
  let pair = null;
  for (const a of values) for (const b of values) {
    if (a !== b && a !== target1 && b !== target1 && a + b === target2) pair = [a, b];
  }
  assert.ok(pair, `no reachable disc split for ${target2}`);
  const itemByValue = new Map([[1, I.RED_CIRCLE], [3, I.RED_TRIANGLE], [4, I.RED_SQUARE], [8, I.ORANGE_SQUARE], [9, I.YELLOW_TRIANGLE], [16, I.GREEN_SQUARE]]);
  p.items.clear();
  for (const value of [target1, ...pair]) p.items.set(itemByValue.get(value), 1);
  const use = (itemId) => (h.hooks.onItemOnObject ?? []).forEach((fn) => fn({ player: p, itemId, objectId: core.ObjectIdentifiers.YEWNOCKS_MACHINE_2 }));
  for (const value of [target1, ...pair]) use(itemByValue.get(value));
  assert.equal(h.quest.getStage(p), 16, 'inserting discs does not auto-complete the puzzle');
  for (const fn of h.hooks.onInterfaceActionButton ?? []) fn({ player: p, buttonId: (848 << 16) | 26 });
  assert.equal(h.quest.getStage(p), 18);
  assert.ok(p.log.some((row) => row[0] === 'sendCameraMoveTo' && row[1] === 2390 && row[2] === 9819 && row[3] === 370), 'Dumpling reveal camera');
  const evil = h.npcs.find((npc) => npc.getId?.() === N.EVIL_CREATURE_7);
  assert.ok(evil);
  h.api.core.World.getNpcs = () => h.npcs;
  (h.hooks.onNpcDeath ?? []).forEach((fn) => fn({ npc: evil, killer: p }));
  assert.equal(h.quest.getStage(p), 20);
  h.line(p, N.KING_BOLREN, 'Thank you for dealing with that');
  assert.equal(h.quest.getStage(p), 22);
  h.choice(p, N.GIANNE_JNR_, 'I need your help finding a certain gnome.');
  assert.equal(h.quest.getStage(p), 24);
  h.line(p, N.LONGRAMBLE, 'Mr Longramble, I presume?');
  assert.equal(h.quest.getStage(p), 26);
  p.items.set(I.TANGLED_TOADS_LEGS, 1);
  h.action(p, N.LONGRAMBLE, 'fVX5us');
  assert.equal(h.quest.getStage(p), 28);
});

test('POG tree, sewer, birds and final cutscene complete at 50', () => {
  const h = harness('PathOfGlouphrie');
  const p = player();
  p.items.set(I.CRYSTAL_CHIME, 1);
  h.quest.setStage(p, 26);
  const tree = core.ObjectIdentifiers.SPIRIT_TREE_24;
  (h.hooks.onObjectInteraction ?? []).forEach((fn) => fn({ player: p, objectId: tree, location: { x: 2339, y: 3111, z: 0 } }));
  assert.equal(h.quest.getStage(p), 30);
  (h.hooks.onObjectInteraction ?? []).forEach((fn) => fn({ player: p, objectId: tree, location: { x: 2339, y: 3111, z: 0 } }));
  assert.equal(h.quest.getStage(p), 32);
  (h.hooks.onObjectInteraction ?? []).forEach((fn) => fn({ player: p, objectId: tree, location: { x: 2339, y: 3111, z: 0 } }));
  assert.equal(h.quest.getStage(p), 34);
  const useChime = () => (h.hooks.onItemOnObject ?? []).forEach((fn) => fn({ player: p, itemId: I.CRYSTAL_CHIME, objectId: tree }));
  useChime();
  assert.equal(h.quest.getStage(p), 34, 'early chime does not heal');
  assert.match(p.messages.at(-1), /hasn't finished speaking/);
  (h.hooks.onObjectInteraction ?? []).forEach((fn) => fn({ player: p, objectId: tree, location: { x: 2339, y: 3111, z: 0 } }));
  assert.equal(h.quest.getStage(p), 36);
  useChime();
  assert.equal(h.quest.getStage(p), 38, 'the chime heals the tree through its transcript');
  assert.equal(p.manager.isActive(), true, 'chime on the spirit tree starts its transcript');
  h.action(p, N.HAZELMERE, 'QJ5K9p');
  assert.equal(h.quest.getStage(p), 38);
  assert.ok(p.log.some((row) => row[0] === 'sendCameraMoveTo' && row[1] === 2339 && row[2] === 3101 && row[3] === 620), 'spirit tree scene camera');
  (h.hooks.onObjectInteraction ?? []).forEach((fn) => fn({ player: p, objectId: core.ObjectIdentifiers.SPIRIT_TREE_27, location: { x: 2339, y: 3111, z: 0 } }));
  assert.equal(h.quest.getStage(p), 40);
  (h.hooks.onObjectInteraction ?? []).forEach((fn) => fn({ player: p, objectId: core.ObjectIdentifiers.SEWER_ENTRANCE, location: { x: 2322, y: 3101, z: 0 } }));
  assert.equal(h.quest.getStage(p), 42);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()], [1472, 4238, 0], 'sewer entrance lands at the first chamber');
  const ladder = (objectId, x, y, z) => (h.hooks.onObjectInteraction ?? []).forEach((fn) => fn({ player: p, objectId, location: { x, y, z } }));
  ladder(49700, 1479, 4239, 0);
  h.tick(1);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()], [1479, 4239, 1], 'sewer ladder climbs in place');
  ladder(49701, 1479, 4239, 1);
  h.tick(1);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()], [1479, 4239, 0], 'sewer ladder descends in place');
  p.moveTo(new core.Location(1506, 4319, 1));
  h.zone(p);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()], [1507, 4324, 1], 'metal gate leads into the boss room');
  h.zone(p);
  assert.equal(h.quest.getStage(p), 44);
  for (const npc of h.npcs.filter((entry) => entry.owner === p && [N.WARPED_TERRORBIRD, N.WARPED_TERRORBIRD_2, N.WARPED_TERRORBIRD_3].includes(entry.getId?.()))) {
    (h.hooks.onNpcDeath ?? []).forEach((fn) => fn({ npc, killer: p }));
  }
  assert.equal(h.quest.getStage(p), 46);
  (h.hooks.onObjectInteraction ?? []).forEach((fn) => fn({ player: p, objectId: core.ObjectIdentifiers.HEAVY_DOOR_10, location: { x: 1521, y: 4319, z: 1 } }));
  assert.equal(h.quest.getStage(p), 46);
  assert.ok(p.log.some((row) => row[0] === 'sendCameraMoveTo' && row[1] === 1392 && row[2] === 4381 && row[3] === 420), 'final cutscene camera');
  h.action(p, N.HAZELMERE, '5N6PuB');
  assert.equal(h.quest.getStage(p), 48);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()], [2678, 3086, 1], 'final action arrives at Hazelmere');
  assert.ok(p.log.some((row) => row[0] === 'sendCameraReset'), 'final cutscene camera reset');
  h.action(p, N.HAZELMERE, 'Lv5xyo');
  assert.equal(h.quest.getStage(p), 50);
  assert.equal(h.quest.isComplete(p), true);
  assert.deepEqual(p.xp, []);
  // Four lamps are awarded once by the completion reward.
  for (const lamp of [I.MAGIC_LAMP_STRENGTH_, I.MAGIC_LAMP_SLAYER_, I.MAGIC_LAMP_THIEVING_, I.MAGIC_LAMP_MAGIC_]) {
    assert.equal(p.items.get(lamp), 1);
  }
  assert.equal(h.quest.complete(p), false);
});

test('LOTG relog restores goblin form and does not duplicate quest pickups', () => {
  const h = harness('LandOfTheGoblins');
  const p = player();
  h.quest.setStage(p, 20);
  p.attrs.set('quest.land_of_the_goblins.bits', (1 << 6) | (1 << 8) | (1 << 14) | (1 << 15));
  p.varbits.clear();
  h.login(p);
  runtime.sendQuestVarps({ player: p });
  assert.equal(p.varbits.get(13599), 20);
  assert.equal(p.varbits.get(13612), 1);
  assert.equal(p.varbits.get(13602), 1, 'relog restores native whitefish knowledge');
  assert.equal(p.varbits.get(13618), 1, 'relog restores the native machine explanation');
  assert.equal(p.varbits.get(13611), 0, 'relog never restores a stale cutscene animation');

  object(h, p, core.ObjectIdentifiers.CRATE_284);
  assert.equal(p.items.get(I.DORGESH_KAAN_SPHERE), undefined, 'already-found sphere is not re-granted');
  p.messages.length = 0;
  object(h, p, core.ObjectIdentifiers.CRATE_284);
  assert.match(p.messages.at(-1), /empty/);
});

test('POG relog keeps progress bits and rebuilds the storeroom without duplicate monoliths', () => {
  const h = harness('PathOfGlouphrie');
  const p = player();
  h.quest.setStage(p, 16);
  p.attrs.set('quest.the_path_of_glouphrie.bits', (1 << 1) | (1 << 10));
  p.varbits.clear();
  h.login(p);
  runtime.sendQuestVarps({ player: p });
  assert.equal(p.varbits.get(15288), 16);
  assert.equal(p.varbits.get(15290), 1, 'chime bowl varbit');
  assert.equal(p.varbits.get(15293), 1, 'third diary chapter varbit');
  const monolithCount = h.npcs.filter((npc) => [N.COL_00FFFF_BIG_MONOLITH_COL, N.COL_00FFFF_SMALL_MONOLITH_COL].includes(npc.getId?.())).length;
  assert.equal(monolithCount, 5);
  h.login(p);
  assert.equal(h.npcs.filter((npc) => [N.COL_00FFFF_BIG_MONOLITH_COL, N.COL_00FFFF_SMALL_MONOLITH_COL].includes(npc.getId?.())).length, 5);
});

test('POG reclaims a destroyed lamp without reissuing a rubbed lamp or paying twice', () => {
  const h = harness('PathOfGlouphrie');
  const experience = new Map();
  const p = player({
    getSkillManager: () => ({
      getMaxLevel: (skill) => p.skills[skill.getIndex?.() ?? skill] ?? 99,
      getExperience: (skill) => experience.get(skill.getIndex?.() ?? skill) ?? 0,
      addExperiences: (skill, amount) => {
        const index = skill.getIndex?.() ?? skill;
        experience.set(index, (experience.get(index) ?? 0) + amount);
        p.xp.push([index, amount]);
      },
    }),
  });
  h.login(p);
  h.quest.setStage(p, 50);
  const lamps = [I.MAGIC_LAMP_STRENGTH_, I.MAGIC_LAMP_SLAYER_, I.MAGIC_LAMP_THIEVING_, I.MAGIC_LAMP_MAGIC_];
  p.attrs.set('quest.the_path_of_glouphrie.lamps', lamps.length);
  lamps.forEach((lamp) => p.items.set(lamp, 1));

  const rub = (itemId) => {
    const slot = [...p.items.entries()].filter(([, amount]) => amount > 0).findIndex(([id]) => id === itemId);
    const event = { player: p, itemId, slot, handled: false };
    for (const handler of h.hooks.onItemFirstAction ?? []) handler(event);
    return event;
  };
  assert.equal(rub(lamps[0]).handled, true);
  assert.equal(p.items.get(lamps[0]), 0, 'rubbing consumes the lamp');
  assert.deepEqual(p.xp, [[2, 30000]], 'first use pays its reward');

  p.items.set(lamps[1], 0); // Destroy the unused Slayer lamp.
  const hasOneLamp = (h.hooks.onNpcDialogueCondition ?? []).some((condition) => condition({ player: p, stepId: '801q-d' }) === true);
  assert.equal(hasOneLamp, true, 'the missing unspent lamp is claimable');
  h.action(p, N.HAZELMERE, 'dydZII');
  assert.equal(p.items.get(lamps[0]), 0, 'the rubbed Strength lamp is not reissued');
  assert.equal(p.items.get(lamps[1]), 1, 'only the destroyed Slayer lamp is reissued');
  assert.equal(p.items.get(lamps[2]), 1);
  assert.equal(p.items.get(lamps[3]), 1);

  p.items.set(lamps[0], 1); // Simulate a stray duplicate after the first was redeemed.
  assert.equal(rub(lamps[0]).handled, true);
  assert.equal(p.items.get(lamps[0]), 1, 'a redeemed duplicate is not consumed');
  assert.deepEqual(p.xp, [[2, 30000]], 'a redeemed duplicate cannot award XP again');
});

test('POG migrates old completed saves without reissuing lamps already used or destroyed', () => {
  const h = harness('PathOfGlouphrie');
  const p = player();
  h.quest.setStage(p, 50);
  p.attrs.set('quest.the_path_of_glouphrie.lamps', 4);
  h.login(p);

  assert.equal(p.attrs.get('quest.the_path_of_glouphrie.redeemed_lamps'), 0b1111);
  const hasOneLamp = (h.hooks.onNpcDialogueCondition ?? []).some((condition) => condition({ player: p, stepId: '801q-d' }) === true);
  assert.equal(hasOneLamp, false, 'legacy missing lamps are conservatively treated as already used');
  h.action(p, N.HAZELMERE, 'HCknfU');
  h.action(p, N.HAZELMERE, 'dydZII');
  assert.equal(p.items.size, 0, 'no duplicate reward lamps are granted');

  h.login(p);
  assert.equal(p.attrs.get('quest.the_path_of_glouphrie.redeemed_lamps'), 0b1111, 'migration is stable on later logins');
});


test('LOTG migrates pre-capture stage saves without regressing or double-rewarding', () => {
  const h = harness('LandOfTheGoblins');
  const p = player();
  p.attrs.delete('land-of-the-goblins:migration');
  p.attrs.set('quest.land_of_the_goblins.stage', 15);
  h.login(p);
  assert.equal(h.quest.getStage(p), 4, 'old city stage maps to the captured Zanik-talk stage');
  assert.equal(p.attrs.get('land-of-the-goblins:migration'), 3);

  const q = player();
  q.attrs.delete('land-of-the-goblins:migration');
  q.attrs.set('quest.land_of_the_goblins.stage', 40);
  q.attrs.set('quest.land_of_the_goblins.bits', 1 << 12);
  h.login(q);
  assert.equal(h.quest.getStage(q), 38);
  assert.equal(q.attrs.get('land-of-the-goblins:migration'), 3);

  const done = player();
  done.attrs.delete('land-of-the-goblins:migration');
  done.attrs.set('quest.land_of_the_goblins.stage', 60);
  h.login(done);
  assert.equal(h.quest.getStage(done), 56);
  assert.equal(h.quest.isComplete(done), true);
  assert.deepEqual(done.xp, [], 'migration does not replay rewards');
});


const STRONGROOM_GATE = {
  id: core.ObjectIdentifiers.GATE_283,
  tile: new core.Location(2782, 4255, 0),
};

function reloadStrongroomRegion() {
  const regionId = core.RegionManager.regionIdForTile(STRONGROOM_GATE.tile.getX(), STRONGROOM_GATE.tile.getY());
  core.World.getRemovedObjects().splice(0);
  core.RegionManager.reloadRegion(regionId);
  core.RegionManager.loadMapFiles(STRONGROOM_GATE.tile.getX(), STRONGROOM_GATE.tile.getY());
  return regionId;
}

function strongroomGate() {
  return core.MapObjects.get(STRONGROOM_GATE.id, STRONGROOM_GATE.tile.clone(), null);
}

function gateBlocksMovement() {
  return !core.RegionManager.canMove(2781, 4255, 2782, 4255, 0, 1, 1, null);
}

test('POG strongroom gate opens the real map clipping for earned players after relog and restart', () => {
  let regionId = reloadStrongroomRegion();
  assert.ok(strongroomGate(), 'the shipped map has the solid gate');
  assert.equal(gateBlocksMovement(), true, 'gate blocks before it is earned');

  const h = harness('PathOfGlouphrie', { realObjects: true });
  const locked = player();
  locked.attrs.set('quest.the_path_of_glouphrie.bits', 0);
  h.quest.setStage(locked, 14);
  h.login(locked);
  assert.ok(strongroomGate(), 'a player without the gate bit does not open the shared gate');
  assert.equal(gateBlocksMovement(), true);

  const earned = player();
  earned.attrs.set('quest.the_path_of_glouphrie.bits', 1 << 2);
  h.quest.setStage(earned, 14);
  h.login(earned);
  assert.equal(strongroomGate(), null, 'earned relog removes the base-map gate');
  assert.equal(gateBlocksMovement(), false, 'actual gate clipping is gone');
  assert.ok(core.World.getRemovedObjects().some((entry) => entry.getId?.() === STRONGROOM_GATE.id));

  // Restart: the runtime map is rebuilt from cache and a fresh plugin instance starts.
  regionId = reloadStrongroomRegion();
  assert.ok(strongroomGate(), 'restart restores the base-map gate');
  assert.equal(gateBlocksMovement(), true);
  const restarted = harness('PathOfGlouphrie', { realObjects: true });
  const earnedAgain = player();
  earnedAgain.attrs.set('quest.the_path_of_glouphrie.bits', 1 << 2);
  restarted.quest.setStage(earnedAgain, 14);
  restarted.login(earnedAgain);
  assert.equal(strongroomGate(), null, 'earned login reconciles after restart');
  assert.equal(gateBlocksMovement(), false);

  // A later region reload must not put the earned-open gate back.
  regionId = reloadStrongroomRegion();
  assert.ok(strongroomGate());
  const absX = (regionId >> 8) * 64, absY = (regionId & 0xff) * 64;
  for (const fn of restarted.hooks.onRegionLoaded ?? []) fn({ regionId, absX, absY });
  assert.equal(strongroomGate(), null, 'region load reconciles the shared gate');
  assert.equal(gateBlocksMovement(), false);
});

test('POG migrates pre-capture stage saves without replaying rewards', () => {
  const h = harness('PathOfGlouphrie');
  const p = player();
  p.attrs.delete('the-path-of-glouphrie:migration');
  p.attrs.set('quest.the_path_of_glouphrie.stage', 4);
  h.login(p);
  assert.equal(h.quest.getStage(p), 14);
  assert.equal(p.attrs.get('the-path-of-glouphrie:migration'), 2);

  const q = player();
  q.attrs.delete('the-path-of-glouphrie:migration');
  q.attrs.set('quest.the_path_of_glouphrie.stage', 5);
  h.login(q);
  assert.equal(h.quest.getStage(q), 18);

  const done = player();
  done.attrs.delete('the-path-of-glouphrie:migration');
  done.attrs.set('quest.the_path_of_glouphrie.stage', 12);
  h.login(done);
  assert.equal(h.quest.getStage(done), 50);
  assert.equal(h.quest.isComplete(done), true);
  assert.equal(done.items.size, 0);
});


test('POG machine rejects wrong discs and reset returns every inserted disc', () => {
  const h = harness('PathOfGlouphrie');
  const p = player();
  h.quest.setStage(p, 16);
  p.items.set(I.RED_CIRCLE, 3);
  object(h, p, core.ObjectIdentifiers.YEWNOCKS_MACHINE_2);
  const use = () => (h.hooks.onItemOnObject ?? []).forEach((fn) => fn({ player: p, itemId: I.RED_CIRCLE, objectId: core.ObjectIdentifiers.YEWNOCKS_MACHINE_2 }));
  use(); use(); use();
  assert.equal(p.items.get(I.RED_CIRCLE), 0);
  for (const fn of h.hooks.onInterfaceActionButton ?? []) fn({ player: p, buttonId: (848 << 16) | 26 });
  assert.equal(h.quest.getStage(p), 16, 'wrong discs do not activate the machine');
  assert.match(p.messages.at(-1), /clunk/);
  for (const fn of h.hooks.onInterfaceActionButton ?? []) fn({ player: p, buttonId: (848 << 16) | 25 });
  assert.equal(p.items.get(I.RED_CIRCLE), 3, 'reset returns the inserted discs');
  assert.equal(h.quest.getStage(p), 16);
});


// rsprox_transcripts/226/01694.txt (Goblin Cave), 235/03333.txt and 241/911592.txt (Uzer): the pick is an
// objectbox with the black mushroom (zoom 400) and a mesbox chat line, not a game message.
function watchPickBox(p) {
  const boxes = [], typed = [], seqs = [];
  const sender = p.getPacketSender;
  p.getPacketSender = () => {
    const packet = sender();
    const spy = new Proxy(packet, { get: (target, key) => {
      if (key === 'sendTypedMessage') return (type, text) => { typed.push([type, text]); return spy; };
      if (key === 'sendItemOnInterfaces') return (uid, item, zoom) => { boxes.push([uid >> 16, item, zoom]); return spy; };
      if (key === 'sendString') return (text, uid) => { boxes.push([uid >> 16, text]); return spy; };
      const value = target[key];
      return typeof value === 'function' ? (...args) => { const out = value(...args); return out === packet ? spy : out; } : value;
    } });
    return spy;
  };
  p.performAnimation = (animation) => seqs.push(animation.getId());
  return {
    take: () => ({ boxes: boxes.splice(0), typed: typed.splice(0), seqs: seqs.splice(0), messages: p.messages.splice(0) }),
  };
}

function assertPickBox(seen) {
  assert.deepEqual(seen.messages, [], 'no game message');
  assert.deepEqual(seen.typed, [[core.ChatType.MESBOX, 'You pick a mushroom.']]);
  assert.deepEqual(seen.boxes, [[193, I.BLACK_MUSHROOM, 400], [193, 'You pick a mushroom.']]);
  assert.deepEqual(seen.seqs, [core.CacheDefinitions.getSeqId('human_pickuptable')]);
}

test('black mushrooms dispatch to LOTG only inside its cave and leave other placements to The Golem', () => {
  const h = harness(['LandOfTheGoblins', 'TheGolem']);
  const lotg = h.quests.get('land_of_the_goblins');
  assert.ok(lotg, 'LOTG registered alongside The Golem');
  assert.ok(h.quests.get('the_golem'), 'The Golem registered alongside LOTG');
  const p = player();
  const pick = watchPickBox(p);

  // Inactive LOTG: the Uzer placement is handled by The Golem, not claimed by LOTG.
  const uzer = h.object(p, 6311, 3495, 3088, 1, ['Pick']);
  assert.equal(uzer.handled, true);
  assert.equal(p.items.get(I.BLACK_MUSHROOM), 1);
  assertPickBox(pick.take());

  // Active LOTG outside its cave still leaves the object to The Golem.
  lotg.setStage(p, 16);
  p.items.clear();
  h.object(p, 6311, 2728, 4888, 1, ['Pick']);
  assert.equal(p.items.get(I.BLACK_MUSHROOM), 1);
  assertPickBox(pick.take());

  // Active LOTG inside the Goblin Cave claims its own mushrooms.
  p.items.clear();
  const cave = h.object(p, 6311, 2577, 9845, 1, ['Pick']);
  assert.equal(cave.handled, true);
  assert.equal(p.items.get(I.BLACK_MUSHROOM), 1);
  assertPickBox(pick.take());

  // Completed LOTG no longer owns the object; normal picking still works.
  lotg.setStage(p, 56);
  p.items.clear();
  h.object(p, 6311, 3495, 3088, 1, ['Pick']);
  assert.equal(p.items.get(I.BLACK_MUSHROOM), 1);
  assertPickBox(pick.take());
});


test('POG final cutscene logout clears camera, controls and pending timer work', () => {
  const h = harness('PathOfGlouphrie');
  const p = player();
  h.quest.setStage(p, 46);
  (h.hooks.onObjectInteraction ?? []).forEach((fn) => fn({ player: p, objectId: core.ObjectIdentifiers.HEAVY_DOOR_10, location: { x: 1521, y: 4319, z: 1 } }));
  assert.ok(p.log.some((row) => row[0] === 'sendCameraMoveTo' && row[1] === 1392 && row[2] === 4381));
  assert.equal(p.blocked, true);
  for (const fn of h.hooks.onPlayerLogout ?? []) fn({ player: p });
  assert.equal(p.blocked, false);
  assert.ok(p.log.some((row) => row[0] === 'sendCameraReset'));
  const before = p.log.length;
  h.tick(12);
  assert.equal(p.log.length, before, 'final cutscene timers stop on logout');
  // Progress survives the relog and the scene can be started again.
  h.quest.setStage(p, 46);
  h.login(p);
  assert.equal(h.quest.getStage(p), 46);
});


test('POG terrorbirds require the crystal chime to be attacked, not equipped or used', () => {
  const h = harness('PathOfGlouphrie');
  const p = player();
  assert.equal(h.hooks.onCanAttack, undefined, 'no global attack hook');
  const area = h.areas.find((candidate) => candidate.constructor.name === 'TerrorbirdArea');
  assert.ok(area, 'terrorbird rule is registered as an Area');
  const bird = { isNpc: () => true, getId: () => N.WARPED_TERRORBIRD, getOwner: () => p };
  const attack = () => area.canAttack(p, bird);
  assert.equal(attack(), false);
  assert.match(p.messages.at(-1), /crystal chime/);
  p.items.set(I.CRYSTAL_CHIME, 1);
  assert.equal(attack(), null, 'carrying the chime allows the attack');
  const otherOwnersBird = { isNpc: () => true, getId: () => N.WARPED_TERRORBIRD, getOwner: () => player() };
  assert.equal(area.canAttack(p, otherOwnersBird), null, 'another player-owned bird is not denied');
});


test('stage-2 city arrival spawns canonical Zanik in the lab and Talk-to plays the shipped opening', () => {
  const h = harness('LandOfTheGoblins');
  const p = player();
  h.quest.setStage(p, 2);
  p.moveTo(new core.Location(2747, 5374, 0));
  h.login(p);
  h.zone(p);
  const zanik = h.npcs.find((npc) => npc.getOwner?.() === p && npc.getId?.() === N.ZANIK_17);
  assert.ok(zanik, 'Zanik is spawned at stage 2 after city entry/login');
  assert.deepEqual([zanik.getLocation().getX(), zanik.getLocation().getY()], [2703, 5366]);
  h.zone(p);
  assert.equal(h.npcs.filter((npc) => npc.getOwner?.() === p && npc.getId?.() === N.ZANIK_17).length, 1,
    'login plus city-entry hooks do not duplicate Zanik');

  npcInteractionWith(h, p, zanik, 1, actions(['Talk-to']));
  const current = p.manager.getCurrent();
  assert.ok(current, 'Talk-to starts the shipped Zanik dialogue');
  assert.match(String(current.getText?.() ?? ''), /Hello, Parity!/);
  assert.equal(h.quest.getStage(p), 2, 'stage 4 waits for the dream question');
});


test('stage-32 Bighead uses the shipped questions instead of the wiki unavailable marker', () => {
  const h = harness('LandOfTheGoblins');
  const p = player();
  h.quest.setStage(p, 32);
  p.attrs.set('quest.land_of_the_goblins.bits', 0);
  const bighead = { getId: () => N.HIGH_PRIEST_BIGHEAD, getLocation: () => p.getLocation() };
  const talk = () => npcInteractionWith(h, p, bighead, 1, actions(['Talk-to']));

  talk();
  assert.ok(p.prompt, 'Bighead opens the real question menu');
  assert.ok(p.prompt.options.includes("Me want to know about Yu'biusk."));

  for (let i = 0; i < 100 && h.quest.getStage(p) < 34; i++) {
    if (p.prompt) {
      const options = p.prompt.options;
      const wanted = ["Me want to know about Yu'biusk.", "Where is Yu'biusk?", "Can I talk to old high priests?"]
        .find((text) => options.includes(text));
      assert.ok(wanted, `unexpected options: ${options.join(' | ')}`);
      const pair = p.prompt.pairs[options.indexOf(wanted) * 2 + 1];
      p.prompt = null;
      pair();
    } else if (p.manager.isActive()) {
      p.manager.advance();
    } else {
      break;
    }
  }
  assert.equal(h.quest.getStage(p), 34, 'normal options reach the six-key crypt stage');
  assert.ok(!p.messages.some((text) => /conversation isn't available/.test(text)));

  p.manager.reset();
  p.prompt = null;
  h.login(p);
  talk();
  assert.ok(p.prompt, 'post-relog Bighead still opens options');
  assert.ok(!p.messages.some((text) => /conversation isn't available/.test(text)));
});


test('LOTG lost or full-bag priest keys can be re-earned without a permanent key bit', () => {
  const h = harness('LandOfTheGoblins');
  const priest = (id) => ({ getId: () => id, getLocation: () => new core.Location(3727, 4319, 0) });
  const p = player();
  h.quest.setStage(p, 34);
  p.attrs.set('quest.land_of_the_goblins.keys', 1 << 0); // key previously stolen, item lost
  npcInteractionWith(h, p, priest(N.PRIEST_12), 2, actions(['Talk-to', 'Pickpocket']));
  h.tick(1);
  assert.equal(p.items.get(I.SARAGORGAK_KEY), 1, 'lost key is pickpocketed again');

  const full = player();
  h.quest.setStage(full, 34);
  const base = full.getInventory();
  full.getInventory = () => ({ ...base, getFreeSlots: () => 0, isFull: () => true });
  npcInteractionWith(h, full, priest(N.PRIEST_12), 2, actions(['Talk-to', 'Pickpocket']));
  assert.equal(full.items.get(I.SARAGORGAK_KEY), undefined, 'full bag gives no key');
  assert.equal(full.attrs.get('quest.land_of_the_goblins.keys') ?? 0, 0, 'full bag does not set the key bit');
  assert.match(full.messages.at(-1), /inventory space/);

  const banked = player();
  h.quest.setStage(banked, 34);
  banked.getBanks = () => [{ getAmount: (id) => (id === I.SARAGORGAK_KEY ? 1 : 0) }];
  npcInteractionWith(h, banked, priest(N.PRIEST_12), 2, actions(['Talk-to', 'Pickpocket']));
  assert.equal(banked.items.get(I.SARAGORGAK_KEY), undefined, 'banked key is not duplicated');
  assert.equal(banked.attrs.get('quest.land_of_the_goblins.keys') & 1, 1, 'bank ownership still credits the mask');
});

test('POG lost crystal chime seed is recoverable from the golden chest, respecting capacity and bank', () => {
  const h = harness('PathOfGlouphrie');
  const p = player();
  h.quest.setStage(p, 16);
  p.attrs.set('quest.the_path_of_glouphrie.bits', (1 << 11) | (1 << 24));
  p.attrs.set('the-path-of-glouphrie:monoliths', JSON.stringify([[2788,4246],[2787,4254],[2789,4253],[2787,4256],[2791,4256]]));
  openGolden(h, p);
  assert.equal(p.items.get(I.CRYSTAL_CHIME_SEED), 1, 'lost seed is recoverable from the storeroom chest');

  p.items.clear();
  const base = p.getInventory();
  p.getInventory = () => ({ ...base, getFreeSlots: () => 0, isFull: () => true });
  p.messages.length = 0;
  openGolden(h, p);
  assert.equal(p.items.get(I.CRYSTAL_CHIME_SEED), undefined, 'full bag refuses before granting');
  assert.match(p.messages.at(-1), /inventory space/);

  const banked = player();
  h.quest.setStage(banked, 16);
  banked.attrs.set('quest.the_path_of_glouphrie.bits', (1 << 11) | (1 << 24));
  banked.attrs.set('the-path-of-glouphrie:monoliths', JSON.stringify([[2788,4246],[2787,4254],[2789,4253],[2787,4256],[2791,4256]]));
  banked.getBanks = () => [{ getAmount: (id) => (id === I.CRYSTAL_CHIME ? 1 : 0) }];
  openGolden(h, banked);
  assert.equal(banked.items.get(I.CRYSTAL_CHIME_SEED), undefined, 'banked chime prevents duplicate seed');

  const held = player();
  h.quest.setStage(held, 16);
  held.attrs.set('quest.the_path_of_glouphrie.bits', (1 << 11) | (1 << 24));
  held.attrs.set('the-path-of-glouphrie:monoliths', JSON.stringify([[2788,4246],[2787,4254],[2789,4253],[2787,4256],[2791,4256]]));
  held.items.set(I.CRYSTAL_CHIME, 1);
  openGolden(h, held);
  assert.equal(held.items.get(I.CRYSTAL_CHIME_SEED), undefined, 'held chime prevents duplicate seed');
});

test('EOG Brimstail counts a banked crystal saw or seed: no second seed to hand out', () => {
  const h = harness('EyesOfGlouphrie');
  const condition = h.hooks.onNpcDialogueCondition[0];
  const text = 'If the player does not have a crystal saw or crystal seed:';
  const brimstail = core.NpcIdentifiers.BRIMSTAIL_2;
  // A real Player's bank: a banked seed, and the zero-amount placeholder withdrawing it leaves behind.
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const bankOf = (amount) => {
    const real = new Player(null);
    real.getBank(0).add(new core.Item(core.ItemIdentifiers.CRYSTAL_SAW_SEED, amount), false);
    return real.getBanks();
  };
  const banked = player({ getBanks: () => bankOf(1) });
  assert.equal(condition({ player: banked, npcId: brimstail, text }), false, 'a banked seed is owned');
  const placeholder = bankOf(0);
  assert.equal(placeholder[0].contains(core.ItemIdentifiers.CRYSTAL_SAW_SEED), true, 'control: the placeholder is in the bank');
  assert.equal(condition({ player: player({ getBanks: () => placeholder }), npcId: brimstail, text }), true,
    'a placeholder is not a seed: Brimstail offers one');
  const none = player({ getBanks: () => new Player(null).getBanks() }); // an empty real bank
  assert.equal(condition({ player: none, npcId: brimstail, text }), true, 'none owned: Brimstail offers one');
});

test('EOG Brimstail replacement discs are random non-red non-circles after all carried discs are dropped', (t) => {
  const h = harness('EyesOfGlouphrie');
  const p = player();
  const draws = [7, 9, 5, 0, 1, 2, 15, 16, 17];
  const random = t.mock.method(core.Misc, 'getRandom', (maximum) => {
    assert.equal(maximum, 17, 'the eligible pool has six colours and three non-circle shapes');
    return draws.shift();
  });
  const condition = h.hooks.onNpcDialogueCondition.find((fn) => fn.name === 'answerCondition');
  const action = (player) => h.emit('npc-dialogue:action', {
    player, npcId: N.BRIMSTAIL_2, stepId: 'zghUpW', handled: false,
  });
  const eligible = () => condition({
    player: p,
    npcId: N.BRIMSTAIL_2,
    text: 'If the player has not received the three extra discs from Brimstail:',
    stepId: 'r8Ly0u',
  });
  const discIds = [
    ...Array.from({ length: 28 }, (_, index) => 9597 + index),
  ];

  assert.equal(eligible(), true, 'the first extra-disc award is available');
  action(p);
  assert.deepEqual([p.items.get(9611), p.items.get(9614), p.items.get(9608)], [1, 1, 1]);
  p.items.set(I.RED_SQUARE, 1);
  p.items.set(I.YELLOW_TRIANGLE, 1);
  p.items.set(I.VIOLET_PENTAGON, 1);
  assert.equal(eligible(), true, 'he finds three more each time he is asked');

  for (const id of discIds) p.items.delete(id); // the guide says to drop the discs before asking again
  assert.equal(eligible(), true, 'the cache dialogue condition reopens after the carried discs are dropped');
  action(p);
  assert.deepEqual([I.ORANGE_TRIANGLE, I.ORANGE_SQUARE, I.ORANGE_PENTAGON].map((id) => p.items.get(id)), [1, 1, 1],
    'the replacement roll differs from the first bundle');

  let freeSlots = 2;
  p.getInventory = () => ({
    getAmount: (id) => p.items.get(id) ?? 0,
    getFreeSlots: () => freeSlots,
    adds: (id, amount = 1) => p.items.set(id, (p.items.get(id) ?? 0) + amount),
  });
  for (const id of discIds) p.items.delete(id);
  assert.equal(eligible(), true, 'recovery remains available when the bag is full');
  action(p);
  assert.equal(p.items.has(9611), false, 'a full bag receives no partial bundle');
  freeSlots = 3;
  action(p);
  assert.deepEqual([I.VIOLET_TRIANGLE, I.VIOLET_SQUARE, I.VIOLET_PENTAGON].map((id) => p.items.get(id)), [1, 1, 1],
    'the award can be retried after making three slots');
  assert.equal(draws.length, 0, 'full inventory and holding discs never roll or give a partial bundle');
  random.mock.restore();
});

test('EOG Brimstail can replenish discs after the stage-8 lock panel is unlocked', (t) => {
  let draw = 0;
  const random = core.Misc.getRandom;
  t.mock.method(core.Misc, 'getRandom', (max) => max === 17 ? [7, 9, 5][draw++ % 3] : random(max));
  const h = harness('EyesOfGlouphrie');
  const p = player();
  let open = -1;
  let slots = Array.from({ length: 28 }, () => new core.Item(-1, 0));
  slots[0] = new core.Item(I.RED_SQUARE, 1);
  const inventory = {
    getItems: () => slots,
    getAmount: (id) => slots.filter((item) => item.getId() === id).reduce((n, item) => n + item.getAmount(), 0),
    getFreeSlots: () => slots.filter((item) => item.getAmount() <= 0).length,
    setItems: (items) => { slots = items; },
    refreshItems: noop,
    adds: (id, amount = 1) => {
      const index = slots.findIndex((item) => item.getId() === id);
      if (index >= 0) slots[index].setAmount(slots[index].getAmount() + amount);
      else {
        const empty = slots.findIndex((item) => item.getAmount() <= 0);
        if (empty >= 0) slots[empty] = new core.Item(id, amount);
      }
    },
    deleteNumber: (id, amount = 1) => {
      const index = slots.findIndex((item) => item.getId() === id && item.getAmount() >= amount);
      assert.notEqual(index, -1, `missing item ${id}`);
      slots[index] = slots[index].getAmount() === amount
        ? new core.Item(-1, 0) : slots[index].clone().setAmount(slots[index].getAmount() - amount);
    },
  };
  const sender = new Proxy({
    sendInterface: (id) => { open = id; return sender; },
    sendInterfaceRemoval: () => { open = -1; return sender; },
    sendVarbit: (id, value) => { p.varbits.set(id, value); return sender; },
    getVarbit: (id) => p.varbits.get(id) ?? 0,
  }, { get: (target, key) => target[key] ?? (() => sender) });
  p.getInventory = () => inventory;
  p.getPacketSender = () => sender;
  p.getInterfaceId = () => open;

  const talk = () => h.npcActions.get('Brimstail')['Talk-to']({ player: p, npcId: N.BRIMSTAIL_2 });
  const chooseOption = (text) => {
    const options = p.prompt?.options ?? [];
    const index = options.indexOf(text);
    assert.notEqual(index, -1, `missing dialogue option: ${text}; got ${options.join(' | ')}`);
    const action = p.prompt.pairs[index * 2 + 1];
    p.prompt = null;
    action();
  };
  const finishReplacementBranch = () => {
    p.manager.advance(); // hello -> menu
    chooseOption("I can't work out what to do with these discs!");
    for (let i = 0; i < 12 && inventory.getAmount(I.GREEN_SQUARE) === 0; i++) p.manager.advance();
  };
  const talkOptions = () => {
    assert.equal(talk(), true);
    assert.ok(p.manager.getCurrent(), 'Talk-to starts the Brimstail transcript');
    p.manager.advance(); // hello -> native multi-chatbox menu
    assert.ok(p.prompt, 'Brimstail transcript opens its choice menu');
    return p.prompt.options;
  };

  p.setAttribute(...EYES_NUMBERS);
  h.quest.setStage(p, 8);
  const stage8Options = talkOptions();
  assert.ok(stage8Options.includes("I can't work out what to do with these discs!"),
    `stage 8 transcript options: ${stage8Options.join(' | ')}`);
  finishReplacementBranch();
  assert.deepEqual([I.GREEN_SQUARE, I.BLUE_TRIANGLE, I.YELLOW_PENTAGON].map((id) => inventory.getAmount(id)), [1, 1, 1],
    'stage 8 grants its existing three-disc bundle through the transcript action');

  const use = { player: p, itemId: I.RED_SQUARE, objectId: 17282, handled: false };
  h.hooks.onItemOnObject[0](use);
  assert.equal(use.handled, true);
  assert.equal(open, 145, 'using the red square opens the real lock panel');
  const button = (buttonId, slot, itemId) => h.hooks.onInterfaceActionButton.find((fn) => fn.name === 'machineButton')({
    player: p, buttonId, action: 1, slot, itemId, handled: false,
  });
  button(185 << 16, 0, I.RED_SQUARE);
  button((145 << 16) | 8);
  button((145 << 16) | 12);
  assert.equal(h.quest.getStage(p), 9, 'the native lock-panel button advances stage 8 -> 9');

  // Simulate dropping every cache crystal-disc item, after the real panel transition.
  for (let id = 9597; id <= 9624; id++) {
    const amount = inventory.getAmount(id);
    if (amount > 0) inventory.deleteNumber(id, amount);
  }
  assert.equal(inventory.getAmount(I.GREEN_SQUARE), 0);
  const recoveryOptions = talkOptions();
  assert.ok(recoveryOptions.includes("I think Oaknock's machine is now unlocked, what do I do now?"));
  chooseOption("I think Oaknock's machine is now unlocked, what do I do now?");
  for (let i = 0; i < 12 && inventory.getAmount(I.GREEN_SQUARE) === 0; i++) p.manager.advance();
  assert.deepEqual([I.GREEN_SQUARE, I.BLUE_TRIANGLE, I.YELLOW_PENTAGON].map((id) => inventory.getAmount(id)), [1, 1, 1],
    'stage 9 recovery reaches the existing dialogue action');
  assert.equal(h.quest.getStage(p), 9, 'the recovery does not regress puzzle progress');

  inventory.adds(I.VIOLET_PENTAGON, 2);
  p.manager.reset();
  const normalOptions = talkOptions();
  assert.ok(normalOptions.includes("I think Oaknock's machine is now unlocked, what do I do now?"),
    'with discs held, stage 9 retains its native unlocked-machine dialogue');
});

test('Eyes machine map locs keep their stage transform and login varbit in step', () => {
  const h = harness('EyesOfGlouphrie');
  const p = player();
  const machine = MapObjects.get(17282, new core.Location(2390, 9826, 0), null);
  const exchanger = MapObjects.get(17283, new core.Location(2391, 9826, 0), null);
  assert.equal(machine?.getId(), 17282);
  assert.equal(exchanger?.getId(), 17283);

  h.quest.setStage(p, 3);
  assert.equal(p.varbits.get(2502), 0);
  assert.equal(ObjectDefinition.forPlayer(machine.getId(), p).id, 17247, 'before sabotage, the map machine offers Unlock');
  h.quest.setStage(p, 4);
  assert.equal(p.varbits.get(2502), 1);
  assert.equal(ObjectDefinition.forPlayer(machine.getId(), p).id, 17246, 'sabotage changes the map machine to Repair');
  assert.equal(ObjectDefinition.forPlayer(exchanger.getId(), p).id, 17249, 'the exchanger follows the broken state');
  h.quest.setStage(p, 7);
  assert.equal(p.varbits.get(2502), 0);
  assert.equal(ObjectDefinition.forPlayer(machine.getId(), p).id, 17247, 'repair takes the map machine back to Unlock');
  h.quest.setStage(p, 9);
  assert.equal(p.varbits.get(2502), 2);
  assert.equal(ObjectDefinition.forPlayer(machine.getId(), p).id, 17245, 'unlocking the panel changes the map machine to Operate');
  assert.equal(ObjectDefinition.forPlayer(exchanger.getId(), p).id, 17248, 'repair restores the exchanger');

  p.varbits.delete(2502);
  h.login(p);
  assert.equal(p.varbits.get(2502), 2, 'login restores the state from saved quest progress');
  h.quest.setStage(p, 12);
  assert.equal(p.varbits.get(2502), 0, 'completion clears it');
  assert.equal(ObjectDefinition.forPlayer(machine.getId(), p).id, 17247);
});

test('Eyes Machine panel Inspect is the wall diagram, not the look at the machine', () => {
  const h = harness('EyesOfGlouphrie');
  const p = player();
  const inspect = h.objectOption(p, core.ObjectIdentifiers.MACHINE_PANEL, 'Inspect', { x: 2391, y: 9826, z: 0 });
  assert.equal(inspect.handled, true);
  assert.equal(p.varbits.get(2516) ?? 0, 0);
  assert.equal(p.attrs.get('quest.the_eyes_of_glouphrie.bits') ?? 0, 0);

  const outside = h.objectOption(p, core.ObjectIdentifiers.MACHINE_PANEL, 'Inspect', { x: 2450, y: 9870, z: 0 });
  assert.equal(outside.handled, false, 'outside the cave the registered Inspect action declines the click');
});

test('Eyes item-on-map dispatch follows each real machine transform and exchanger stage', () => {
  const h = harness('EyesOfGlouphrie');
  const itemOn = (p, objectId, itemId = I.RED_SQUARE) => {
    const event = { player: p, itemId, objectId, handled: false };
    h.hooks.onItemOnObject[0](event);
    return event;
  };
  for (const stage of [3, 7, 9, 10]) {
    const p = player();
    p.items.set(I.RED_SQUARE, 1);
    h.quest.setStage(p, stage);
    const event = itemOn(p, 17282);
    assert.equal(event.handled, true, `machine item use is handled at stage ${stage}`);
    assert.equal(p.items.get(I.RED_SQUARE), 1, `machine item use consumes nothing at stage ${stage}`);
    assert.equal(p.items.get(I.RED_CIRCLE) ?? 0, 0);
    assert.equal(p.items.get(I.RED_TRIANGLE) ?? 0, 0);
  }

  const p = player();
  p.items.set(I.RED_SQUARE, 1);
  h.quest.setStage(p, 4);
  const exchanger = itemOn(p, 17283);
  assert.equal(exchanger.handled, true, 'disc use on broken exchanger is routed at stage 4');
  assert.equal(p.items.get(I.RED_SQUARE), 1, 'broken exchanger does not consume the disc');
  assert.equal(p.items.get(I.RED_CIRCLE) ?? 0, 0);
  assert.equal(p.items.get(I.RED_TRIANGLE) ?? 0, 0);
});

test('Eyes machine object opens native panel and validates disc slots through cancel and activation', () => {
  const h = harness('EyesOfGlouphrie');
  const ids = [I.RED_SQUARE, I.YELLOW_TRIANGLE, I.GREEN_SQUARE, I.BLUE_TRIANGLE, I.YELLOW_PENTAGON, I.VIOLET_PENTAGON];
  let slots = Array.from({ length: 28 }, (_, i) => new core.Item(ids[i] ?? -1, i === 0 ? 2 : i < ids.length ? 1 : 0));
  const packets = [], inventory = {
    getItems: () => slots,
    getAmount: (id) => slots.filter((item) => item.getId() === id).reduce((n, item) => n + item.getAmount(), 0),
    setItems: (items) => { slots = items; },
    refreshItems: noop,
    deleteNumber: (id, amount) => {
      const slot = slots.findIndex((item) => item.getId() === id && item.getAmount() >= amount);
      slots[slot] = slots[slot].getAmount() === amount ? new core.Item(-1, 0) : slots[slot].clone().setAmount(slots[slot].getAmount() - amount);
    },
  };
  let opened = -1;
  const sender = new Proxy({
    sendInterface: (id) => { opened = id; packets.push(['open', id]); return sender; },
    sendInterfaceRemoval: () => { opened = -1; return sender; },
    sendSubInterface: (...args) => { packets.push(['sub', ...args]); return sender; },
    sendInventory: (...args) => { packets.push(['inventory', ...args]); return sender; },
    sendClientScript: (...args) => { packets.push(['script', ...args]); return sender; },
  }, { get: (target, key) => target[key] ?? (() => sender) });
  const p = player({ getInventory: () => inventory, getPacketSender: () => sender, getInterfaceId: () => opened });
  p.setAttribute(...EYES_NUMBERS);
  h.quest.setStage(p, 8);
  const objectAction = (name, id) => h.hooks.onObjectInteraction.find((fn) => fn.name === name)({ player: p, objectId: id });
  const itemOnObject = (objectId, itemId) => {
    const event = { player: p, objectId, itemId, handled: false };
    h.hooks.onItemOnObject[0](event);
    return event;
  };
  const button = (uid, slot, itemId) => {
    const event = { player: p, buttonId: uid, action: 1, slot, itemId, handled: false };
    h.hooks.onInterfaceActionButton.find((fn) => fn.name === 'machineButton')(event);
    return event;
  };
  const select = (slot) => button(185 << 16, slot, ids[slot]);
  assert.equal(itemOnObject(17282, I.RED_SQUARE).handled, true, 'red square use on the cache map machine opens the lock panel');
  assert.equal(opened, 145);
  assert.ok(packets.some((p) => p[0] === 'sub' && p[2] === 185));
  assert.ok(packets.some((p) => p[0] === 'inventory' && p[1] === 440));
  assert.ok(packets.some((p) => p[0] === 'script' && p[1] === 149));
  button((145 << 16) | 13);
  assert.equal(opened, -1, 'explicit lock close removes the interface');
  objectAction('unlockMachine', 17282);
  h.emit('interface:closed', { player: p, interfaceId: 185 });
  select(0); button((145 << 16) | 8); button((145 << 16) | 12);
  assert.equal(h.quest.getStage(p), 8, 'closing the side invalidates subsequent actions');
  objectAction('unlockMachine', 17282);
  button(185 << 16, 27, undefined); // malformed empty slot must not throw
  button(185 << 16, 0, I.BLUE_TRIANGLE); // stale packet must not select the red square
  button((145 << 16) | 8);
  button((145 << 16) | 12);
  assert.equal(h.quest.getStage(p), 8);
  objectAction('unlockMachine', 17282);
  select(0); button((145 << 16) | 8); button((145 << 16) | 12);
  assert.equal(h.quest.getStage(p), 9);
  assert.equal(inventory.getAmount(I.RED_SQUARE), 1, 'the unlocking disc stays in the machine');
  objectAction('operateMachine', 17282);
  assert.equal(opened, 189);
  button((189 << 16) | 42);
  assert.equal(opened, -1, 'explicit machine close removes the interface');
  objectAction('operateMachine', 17282);
  select(2); button((189 << 16) | 24);
  button((189 << 16) | 38);
  assert.equal(inventory.getAmount(I.GREEN_SQUARE), 1, 'cancel leaves inventory intact');
  select(2); button((189 << 16) | 24);
  select(2); button((189 << 16) | 25); // one held copy cannot fill two positions
  button((189 << 16) | 27);
  assert.equal(h.quest.getStage(p), 9);
  assert.equal(inventory.getAmount(I.GREEN_SQUARE), 1, 'incomplete row activation consumes nothing');
  objectAction('operateMachine', 17282);
  h.hooks.onPlayerLogout[0]({ player: p });
  button((189 << 16) | 39);
  assert.equal(h.quest.getStage(p), 9, 'a stale click after logout cannot activate');
  const fillPanel = () => {
    for (const [slot, child] of [[2,24], [3,25], [4,25], [0,26], [1,26], [5,26]]) {
      select(slot); button((189 << 16) | child);
    }
  };
  objectAction('operateMachine', 17282);
  fillPanel();
  h.quest.setStage(p, 8);
  button((189 << 16) | 39);
  assert.equal(opened, -1, 'stage regression closes the stale panel');
  for (const id of ids) assert.equal(inventory.getAmount(id), 1, 'stage regression consumes nothing');
  h.quest.setStage(p, 9);
  objectAction('operateMachine', 17282);
  fillPanel();
  h.quest.setStage(p, 10);
  button((189 << 16) | 39);
  assert.equal(opened, -1, 'completed stage closes the stale panel');
  for (const id of ids) assert.equal(inventory.getAmount(id), 1, 'completed stage consumes nothing');
  h.quest.setStage(p, 9);
  objectAction('operateMachine', 17282);
  fillPanel();
  const setStage = h.quest.setStage;
  h.quest.setStage = () => { throw new Error('stage failure'); };
  assert.throws(() => button((189 << 16) | 39), /stage failure/);
  for (const id of ids) assert.equal(inventory.getAmount(id), 1, 'stage failure restores inventory');
  h.quest.setStage = setStage;
  button((189 << 16) | 28);
  assert.equal(h.quest.getStage(p), 10);
  for (const id of ids) assert.equal(inventory.getAmount(id), 0, `disc ${id} consumed once`);
  button((189 << 16) | 28);
  assert.equal(h.quest.getStage(p), 10, 'a repeated activation does nothing');
  slots = Array.from({ length: 28 }, (_, i) => new core.Item(ids[i] ?? -1, i < ids.length ? 1 : 0));
  h.quest.setStage(p, 9);
  objectAction('operateMachine', 17282);
  fillPanel();
  button((189 << 16) | 39);
  assert.equal(h.quest.getStage(p), 10, 'final activation control also advances the quest');
  for (const id of ids) assert.equal(inventory.getAmount(id), 0, `final control consumes disc ${id} once`);
});

// RSProx rev 230 recording 310 t1460 and t1765: Inspect on the singing bowl opens live's mesbox.
test('singing bowl Inspect opens the crystal-bowl mesbox', () => {
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const h = harness('EyesOfGlouphrie');
  const p = new Player(null);
  p.getSession = () => ({ sendClientPacket: () => true, write() {} });
  const texts = new Map(), chatbox = [], messages = [];
  const sender = p.getPacketSender();
  const sendString = sender.sendString.bind(sender);
  sender.sendString = (text, id) => { texts.set(id, text); return sendString(text, id); };
  const sendChatbox = sender.sendChatboxInterface.bind(sender);
  sender.sendChatboxInterface = (group) => { chatbox.push(group); return sendChatbox(group); };
  const send = p.sendMessage.bind(p);
  p.sendMessage = (text, ...rest) => { messages.push(String(text)); return send(text, ...rest); };
  const inspect = h.hooks.onObjectInteraction.find((fn) => fn.name === 'inspectBowl');
  inspect({ player: p, objectId: core.ObjectIdentifiers.SINGING_BOWL, clickType: 1 });
  assert.deepEqual(chatbox, [229]);
  assert.equal(texts.get((229 << 16) | 3),
    "This is a beautiful and elegant looking crystal bowl. It is clearly of<br>elvish origin, and reminds you of a large crystal drinking glass.<br>Every now and again you're sure you can hear the bowl resonate<br>with sounds echoing around the cave, giving off a keening noise that<br>makes you think for a moment that it's calling home.");
  assert.deepEqual(messages, [], 'no game-message line');
});

test('Eyes machine native widget inputs reserve stacked copies and pay each reserved unit atomically', async (t) => {
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { ClientConnection } = require('../dist/net/NetworkBuilder');
  const { decodeClientPackets } = require('../dist/net/protocol/ClientProtocol');
  const api = PluginManager.createApi('EyesDiscStackNative');
  const spawned = [], spawnNpc = api.spawnNpc;
  api.spawnNpc = (definition) => { const npc = spawnNpc(definition); if (npc) spawned.push(npc); return npc; };
  require('../plugins/quests/quests/EyesOfGlouphrie.Quest')(api);
  const quest = runtime.getRegisteredQuests().at(-1);
  const packets = [], channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
    send: (packet) => { packets.push(packet); return true; }, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(9001); p.setUsername('oaknockstack'); p.setRegistered(true); p.setNeedsPlacement(false);
  p.setLocation(new core.Location(2390, 9825, 0));
  const connection = new ClientConnection(channel); connection.player = p;
  const inventory = p.getInventory();
  const green = I.GREEN_SQUARE, blue = I.BLUE_TRIANGLE;
  assert.ok(core.ItemDefinition.forId(green).isStackable() && core.ItemDefinition.forId(blue).isStackable());
  inventory.setItem(0, new core.Item(green, 3, { stack: 'preserve' }));
  inventory.setItem(1, new core.Item(blue, 2));
  p.setAttribute(EYES_NUMBERS[0], 16 | (16 << 6) | (30 << 12) | (48 << 18));
  quest.setStage(p, 9);
  t.after(() => {
    p.closeInterruptibleInterfaces(); p.setRegistered(false); core.TaskManager.cancelTasks(p.getIndex());
    for (const npc of spawned) api.removeNpc(npc);
  });
  const open = () => {
    p.closeInterruptibleInterfaces();
    const objectId = 17282, definition = ObjectDefinition.forPlayer(objectId, p);
    const event = { player: p, objectId, definition, clickType: definition.getInteractions().indexOf('Operate') + 1,
      option: 'operate', object: new core.GameObject(objectId, new core.Location(2390, 9826, 0), 10, 0), handled: false };
    assert.equal(PluginManager.emitObjectInteraction(event), true);
    assert.equal(p.getInterfaceId(), 189, 'ordinary Operate opens the cache machine panel');
  };
  const click = async (group, child, slot = 0xffff, itemId = 0xffff) => {
    const frame = Buffer.alloc(9); frame[0] = 23; // native IF_BUTTON1
    frame.writeInt32BE((group << 16) | child, 1); frame.writeUInt16BE(slot, 5); frame.writeUInt16BE(itemId, 7);
    const decoded = decodeClientPackets(frame);
    assert.equal(decoded.length, 1);
    await connection.dispatch(decoded); connection.processTurnPackets();
  };
  const insert = async (slot, row) => {
    await click(185, 0, slot, inventory.getItems()[slot].getId());
    await click(189, 24 + row);
  };
  open();
  await insert(0, 0);
  await insert(0, 2); await insert(0, 2); await insert(0, 2);
  assert.equal(p.getPacketSender().getVarp(854), green, 'second copy from the same stack fills another position');
  assert.equal(p.getPacketSender().getVarp(855), -1, 'one stack cannot reserve more than its three owned copies across rows');
  inventory.getItems()[0].setAmount(5);
  await insert(0, 2); await insert(1, 1); await insert(1, 1);
  assert.deepEqual([850, 851, 852, 853, 854, 855].map((id) => p.getPacketSender().getVarp(id)),
    [green, blue, blue, green, green, green]);
  const before = inventory.getItems();
  inventory.getItems()[0].setAmount(3);
  await click(189, 39);
  assert.equal(quest.getStage(p), 9, 'a reduced stack invalidates payment');
  assert.equal(inventory.getItems(), before, 'stale quantities cannot consume any stack');
  const fill = async () => {
    open();
    await insert(0, 0); await insert(0, 2); await insert(0, 2); await insert(0, 2);
    await insert(1, 1); await insert(1, 1);
  };
  inventory.getItems()[0].setAmount(5);
  await fill();
  inventory.getItems()[0].setId(I.RED_SQUARE);
  await click(189, 39);
  assert.equal(quest.getStage(p), 9, 'a changed slot id invalidates its reservations');
  assert.equal(inventory.getAmount(blue), 2);
  inventory.getItems()[0].setId(green).setAmount(5);
  await fill();
  const setStage = quest.setStage;
  quest.setStage = () => { throw new Error('stacked activation stage failure'); };
  const errors = [];
  const error = t.mock.method(console, 'error', (...args) => errors.push(args.join(' ')));
  await click(189, 39);
  quest.setStage = setStage; error.mock.restore();
  assert.ok(errors.some((line) => line.includes('stacked activation stage failure')));
  assert.equal(inventory.getItems(), before, 'failed activation restores the complete original array');
  assert.deepEqual([inventory.getAmount(green), inventory.getAmount(blue)], [5, 2]);
  await click(189, 39);
  assert.equal(quest.getStage(p), 10);
  assert.deepEqual([inventory.getAmount(green), inventory.getAmount(blue)], [1, 0], 'all six reserved units are paid once');
  assert.deepEqual(inventory.getItems()[0].getMeta(), { stack: 'preserve' });
  await click(189, 39);
  assert.equal(inventory.getAmount(green), 1, 'a repeated native activation cannot pay again');
  assert.ok(packets.length > 0, 'real PacketSender output was emitted');
});

test('Eyes exchanger native packets preview, reroll and commit a value-conserving exchange once', async (t) => {
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { ClientConnection } = require('../dist/net/NetworkBuilder');
  const { decodeClientPackets } = require('../dist/net/protocol/ClientProtocol');
  const api = PluginManager.createApi('EyesExchangerNative');
  require('../plugins/quests/quests/EyesOfGlouphrie.Quest')(api);
  const quest = runtime.getRegisteredQuests().at(-1);
  const packets = [], channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
    send: (packet) => { packets.push(packet); return true; }, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(9002); p.setUsername('oaknockexchange'); p.setRegistered(true); p.setNeedsPlacement(false);
  p.setLocation(new core.Location(2391, 9825, 0));
  const connection = new ClientConnection(channel); connection.player = p;
  const inventory = p.getInventory(), sender = p.getPacketSender(), previews = new Map();
  const sendInventory = sender.sendInventory.bind(sender);
  t.mock.method(sender, 'sendInventory', (id, size, items, group) => {
    previews.set(id, Array.from({ length: size }, (_, index) => items[index]?.id ?? -1));
    return sendInventory(id, size, items, group);
  });
  let draw = 0;
  const realRandom = core.Misc.getRandom;
  // A number picks that index (capped); null rolls for real.
  t.mock.method(core.Misc, 'getRandom', (max) => draw == null ? realRandom(max) : Math.min(max, draw));
  p.setAttribute(...EYES_NUMBERS);
  quest.setStage(p, 8);
  t.after(() => { p.closeInterruptibleInterfaces(); p.setRegistered(false); core.TaskManager.cancelTasks(p.getIndex()); });
  const open = () => {
    p.closeInterruptibleInterfaces();
    const objectId = 17283, definition = ObjectDefinition.forPlayer(objectId, p);
    assert.equal(PluginManager.emitObjectInteraction({ player: p, objectId, definition,
      clickType: definition.getInteractions().indexOf('Use') + 1, option: 'use',
      object: new core.GameObject(objectId, new core.Location(2391, 9826, 0), 10, 0), handled: false }), true);
    assert.equal(p.getInterfaceId(), 111, 'ordinary Use opens the real cache exchanger');
  };
  const click = async (group, child, slot = 0xffff, itemId = 0xffff) => {
    const frame = Buffer.alloc(9); frame[0] = 23;
    frame.writeInt32BE((group << 16) | child, 1); frame.writeUInt16BE(slot, 5); frame.writeUInt16BE(itemId, 7);
    const decoded = decodeClientPackets(frame); assert.equal(decoded.length, 1);
    await connection.dispatch(decoded); connection.processTurnPackets();
  };
  const button = (child) => click(111, child);
  const insert = async (slot) => { await click(185, 0, discCell(inventory, slot), inventory.getItems()[slot].getId()); await button(14); };
  const values = new Map(Array.from({ length: 28 }, (_, i) => [9597 + i, (Math.floor(i / 4) + 1) * [1, 3, 4, 5][i % 4]]));
  const output = () => (previews.get(439) ?? []).filter((id) => id >= 0);
  const input = () => (previews.get(438) ?? []).filter((id) => id >= 0);
  const total = (items) => items.reduce((sum, id) => sum + values.get(id), 0);
  const contents = () => inventory.getItems().map((item) => [item.getId(), item.getAmount(), item.getMeta()]);

  inventory.setItem(0, new core.Item(I.VIOLET_PENTAGON, 1));
  const original = contents();
  await click(111, 17); assert.deepEqual(contents(), original, 'forged Accept without an open session does nothing');
  open();
  await insert(0); assert.deepEqual(input(), [I.VIOLET_PENTAGON]);
  assert.deepEqual(contents(), original, 'insertion is a reservation, not a payment');
  await button(13);
  const first = output();
  assert.ok(first.length >= 1 && first.length <= 4); assert.equal(total(first), 35);
  assert.ok(!first.includes(I.YELLOW_CIRCLE));
  draw = 1; await button(13);
  assert.notDeepEqual(output(), first, 'Exchange can reroll without consuming or reinserting the input');
  assert.equal(total(output()), 35); assert.deepEqual(contents(), original);
  await button(15);
  assert.deepEqual(input(), []); assert.deepEqual(output(), []); assert.deepEqual(contents(), original);

  // Recordings 243/923400, 922103, 921319, 923583 (180 presses): more than 4 points left draws a value
  // a disc has, from half the points plus one (rounded up) to all of them; the last 1-4 points are fixed.
  const ALLOWED_9 = [[9], [8, 1], [7, 2], [6, 3]];
  inventory.setItem(0, new core.Item(I.YELLOW_TRIANGLE, 1));
  await insert(0);
  draw = null;
  const seen = new Set();
  for (let i = 0; i < 300; i++) {
    await button(13);
    const values9 = output().map((id) => values.get(id));
    assert.ok(ALLOWED_9.some((set) => JSON.stringify(set) === JSON.stringify(values9)), `recorded 9-point offers only: ${values9}`);
    assert.ok(!output().includes(I.YELLOW_CIRCLE) && !output().includes(I.RED_SQUARE));
    seen.add(JSON.stringify(output()));
  }
  // 6 is an indigo circle or an orange triangle; the rest of each pair is fixed.
  assert.deepEqual([...seen].sort(), [[I.YELLOW_TRIANGLE], [I.ORANGE_SQUARE, I.RED_CIRCLE], [I.VIOLET_CIRCLE, I.ORANGE_CIRCLE],
    [I.ORANGE_TRIANGLE, I.RED_TRIANGLE], [I.INDIGO_CIRCLE, I.RED_TRIANGLE]].map((o) => JSON.stringify(o)).sort());
  await button(15);
  // 243/923400 tick 1736: the violet pentagon's draws 24, 8, then the fixed red triangle.
  inventory.setItem(0, new core.Item(I.VIOLET_PENTAGON, 1));
  await insert(0);
  const sequence = [2, 0, 1, 0];
  t.mock.method(core.Misc, 'getRandom', (max) => Math.min(max, sequence.shift()));
  await button(13);
  assert.deepEqual(output(), [I.INDIGO_SQUARE, I.ORANGE_SQUARE, I.RED_TRIANGLE]);
  t.mock.method(core.Misc, 'getRandom', (max) => draw == null ? realRandom(max) : Math.min(max, draw));
  draw = Number.MAX_SAFE_INTEGER; await button(13);
  assert.deepEqual(output(), [I.VIOLET_PENTAGON], 'the input pentagon can come back unchanged');
  await button(15);
  draw = 0;

  // One stack can provide three physical tokens, but not a fourth or a fourth copy it does not own.
  inventory.setItem(0, new core.Item(I.RED_CIRCLE, 2));
  await insert(0); await insert(0); await insert(0);
  assert.deepEqual(input(), [I.RED_CIRCLE, I.RED_CIRCLE]);
  inventory.getItems()[0].setAmount(3); await insert(0); await insert(0);
  assert.equal(input().length, 3);
  await button(13); assert.equal(total(output()), 3);
  inventory.getItems()[0].setAmount(2);
  const stale = contents(); await button(17);
  assert.deepEqual(contents(), stale, 'a reduced stack invalidates all payment atomically');
  inventory.getItems()[0].setId(I.ORANGE_CIRCLE); await button(17);
  assert.equal(inventory.getAmount(I.ORANGE_CIRCLE), 2, 'changing the reserved slot id cannot pay');
  await button(15);

  inventory.setItem(0, new core.Item(I.INDIGO_PENTAGON, 1));
  inventory.setItem(1, new core.Item(I.RED_PENTAGON, 1));
  inventory.setItem(2, new core.Item(I.RED_CIRCLE, 1));
  open(); await insert(0); await insert(1); await insert(2);
  assert.equal(total(input()), 35, 'a third token above the 35-point cap is refused');
  await button(15); assert.deepEqual(input(), []);

  // Equal values retain all obtainable shapes, including the circles added to live in 2020.
  for (const [from, to] of [[I.RED_PENTAGON, I.BLUE_CIRCLE], [I.ORANGE_TRIANGLE, I.INDIGO_CIRCLE], [I.RED_TRIANGLE, I.RED_TRIANGLE]]) {
    inventory.setItems(Array.from({ length: 28 }, () => new core.Item(-1, 0)));
    inventory.setItem(0, new core.Item(from, 1)); open(); await insert(0);
    draw = Number.MAX_SAFE_INTEGER; await button(13);
    assert.deepEqual(output(), [to], 'equivalent shapes and an unchanged offer remain available');
    assert.ok(!output().includes(I.YELLOW_CIRCLE));
    await button(17); assert.equal(inventory.getAmount(to), 1);
  }
  inventory.setItems(Array.from({ length: 28 }, () => new core.Item(-1, 0)));

  inventory.setItem(0, new core.Item(I.VIOLET_PENTAGON, 1));
  inventory.setItem(1, new core.Item(-1, 0)); inventory.setItem(2, new core.Item(-1, 0));
  open(); await insert(0); draw = 0; await button(13);
  const offer = output(), expected = new Map();
  for (const id of offer) expected.set(id, (expected.get(id) ?? 0) + 1);
  await button(17);
  assert.equal(inventory.getAmount(I.VIOLET_PENTAGON), expected.get(I.VIOLET_PENTAGON) ?? 0);
  for (const [id, amount] of expected) assert.equal(inventory.getAmount(id), amount);
  const paid = contents(); await button(17);
  assert.deepEqual(contents(), paid, 'replayed Accept cannot give output twice');
  assert.equal(p.getInterfaceId(), -1, 'the exchanger closes as the discs come out');

  // A filled bag cannot lose input when a split needs additional distinct output stacks.
  inventory.setItems(Array.from({ length: 28 }, (_, slot) => new core.Item(slot === 0 ? I.VIOLET_PENTAGON : I.COINS, 1)));
  open(); await insert(0); await button(13);
  assert.ok(new Set(output()).size > 1, 'control: this offer needs multiple stacks');
  const full = contents(); await button(17); assert.deepEqual(contents(), full);
  assert.ok(input().length > 0 && output().length > 0, 'the refused offer remains available after making room');
  inventory.setItem(1, new core.Item(-1, 0)); inventory.setItem(2, new core.Item(-1, 0)); inventory.setItem(3, new core.Item(-1, 0));
  await button(17); assert.equal(p.getInterfaceId(), -1); assert.equal(inventory.getAmount(I.VIOLET_PENTAGON), 0);

  inventory.setItems(Array.from({ length: 28 }, () => new core.Item(-1, 0)));
  inventory.setItem(0, new core.Item(I.VIOLET_PENTAGON, 1));
  open(); await insert(0); await button(13);
  const overflowing = output()[0];
  inventory.setItem(1, new core.Item(overflowing, 2147483647));
  const overflow = contents(); await button(17);
  assert.deepEqual(contents(), overflow, 'an overflowing output stack also refuses the entire trade');

  inventory.setItems(Array.from({ length: 28 }, () => new core.Item(-1, 0)));
  inventory.setItem(0, new core.Item(I.GREEN_SQUARE, 1));
  open(); await insert(0); await button(13); const cancelled = contents();
  p.closeInterruptibleInterfaces(); await button(17); assert.deepEqual(contents(), cancelled, 'closing discards reservations and offers');
  open(); await insert(0); await button(13);
  PluginManager.emitPlayerLogout({ player: p, username: p.getUsername() });
  await button(17); assert.deepEqual(contents(), cancelled, 'logout clears the transient offer without taking the input');
  const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
  const fresh = new Player(new PlayerSession(channel));
  PlayerSave.fromPlayer(p).applyToPlayer(fresh);
  assert.deepEqual(fresh.getInventory().getItems().map((item) => [item.getId(), item.getAmount(), item.getMeta()]), cancelled,
    'relogging restores the unconsumed input without a transient preview');
  assert.equal(fresh.getInterfaceId(), -1);
  // Worst-case bundles must still complete the fixed panel without banking or dropping discs.
  inventory.setItems(Array.from({ length: 28 }, () => new core.Item(-1, 0)));
  for (const id of [I.RED_SQUARE, I.YELLOW_TRIANGLE, I.VIOLET_PENTAGON]) inventory.adds(id, 1);
  quest.setStage(p, 9);
  draw = 0;
  // This file registers the quest twice, so one event can hand out two bundles.
  for (let i = 0; i < 3 && inventory.getAmount(I.ORANGE_TRIANGLE) < 9; i++) PluginManager.emitCustomEvent('npc-dialogue:action', {
    player: p, npcId: N.BRIMSTAIL_2, stepId: 'zghUpW', handled: false,
  });
  assert.ok(inventory.getAmount(I.ORANGE_TRIANGLE) >= 9, 'low rolls can be replenished while discs are held');
  for (const desired of [[I.GREEN_SQUARE, I.ORANGE_CIRCLE], [I.BLUE_TRIANGLE, I.RED_TRIANGLE], [I.YELLOW_PENTAGON, I.RED_TRIANGLE]]) {
    open();
    const slot = inventory.getItems().findIndex((item) => item.getId() === I.ORANGE_TRIANGLE);
    for (let i = 0; i < 3; i++) await insert(slot);
    draw = null;
    let rolls = 0;
    for (; rolls < 10000; rolls++) {
      await button(13);
      if (JSON.stringify(output().sort()) === JSON.stringify(desired.slice().sort())) break;
    }
    assert.ok(rolls < 10000, 'the required equal-value offer is reachable');
    await button(17);
  }
  p.closeInterruptibleInterfaces();
  const machineId = 17282, machineDefinition = ObjectDefinition.forPlayer(machineId, p);
  PluginManager.emitObjectInteraction({ player: p, objectId: machineId, definition: machineDefinition,
    clickType: machineDefinition.getInteractions().indexOf('Operate') + 1, option: 'operate',
    object: new core.GameObject(machineId, new core.Location(2390, 9826, 0), 10, 0), handled: false });
  assert.equal(p.getInterfaceId(), 189);
  for (const [group, ids] of [[0, [I.GREEN_SQUARE]], [1, [I.BLUE_TRIANGLE, I.YELLOW_PENTAGON]],
    [2, [I.RED_SQUARE, I.YELLOW_TRIANGLE, I.VIOLET_PENTAGON]]]) {
    for (const id of ids) {
      await click(185, 0, discCell(inventory, inventory.getItems().findIndex((item) => item.getId() === id)), id);
      await click(189, 24 + group);
    }
  }
  await click(189, 39);
  assert.equal(quest.getStage(p), 10, 'low rolls finish activation through the exchanger and native panel');
  assert.ok(packets.length > 0, 'all interactions produced actual PacketSender output');
});
