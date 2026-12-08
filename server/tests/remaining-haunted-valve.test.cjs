const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const path = require('node:path');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const runtime = require('../plugins/quests/QuestRuntime');

before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(path.resolve(__dirname, '..'));
  require('../dist/game/collision/RegionManager').RegionManager.init();
  require('../dist/game/definition/ObjectDefinition').ObjectDefinition.init();
});

const valve = { x: 2807, y: 4496, z: 0 };
const lift = { x: 2807, y: 4492, z: 0 };

function entityAt(x, y) {
  const queue = {
    points: [],
    reset() { return queue; }, setRoute() { return queue; }, setPathX() { return queue; },
    setPathY() { return queue; }, addCheckpoint(tile) { queue.points.push([tile.getX(), tile.getY()]); return queue; },
    syncDestinationFlagToRoute() { return queue; },
  };
  return {
    queue,
    isPlayer: () => false,
    getAsPlayer: () => ({ getUsername: () => '' }),
    getLocation: () => new (require('../dist/game/model/Location').Location)(x, y, 0),
    getSize: () => 1,
    getPrivateArea: () => null,
    getMovementQueue: () => queue,
  };
}

function route(from, to) {
  const entity = entityAt(from.x, from.y);
  const steps = require('../dist/game/model/movement/path/PathFinder').PathFinder.calculateRoute(
    entity, 0, to.x, to.y, 0, 0, 0, 0, false
  );
  return { steps, waypoints: entity.queue.points };
}

function setupQuest() {
  const hooks = { custom: new Map(), objects: [], itemOnObjects: [], areas: [], deaths: [], logins: [], logouts: [], variants: [], npcs: new Map() };
  const tasks = [], spawned = [], ground = [];
  let tick = 0, freeSlots = 28;
  const core = {
    ...PluginManager.getCoreApi(),
    CountdownTask: class { constructor(player, ticks, run) { Object.assign(this, { player, ticks, run }); } stop() {} },
    TaskManager: { submit(task) { task.due = tick + task.ticks; tasks.push(task); }, cancelTasks() {} },
    ObjectManager: { deregister() {} },
  };
  const api = new Proxy({
    core,
    persistAttribute() {},
    onNpcDialogueVariant(fn) { hooks.variants.push(fn); },
    onNpcDialogueCondition() {},
    onNpcInteraction(name, options) { hooks.npcs.set(name, options); },
    onObjectInteraction(fn) { hooks.objects.push(fn); },
    onItemOnObject(fn) { hooks.itemOnObjects.push(fn); },
    registerArea(area) { hooks.areas.push(area); },
    onItemAction() {},
    onNpcDeath(fn) { hooks.deaths.push(fn); },
    onCanTeleport() {},
    onPlayerLogin(fn) { hooks.logins.push(fn); },
    onPlayerLogout(fn) { hooks.logouts.push(fn); },
    onCustomEvent(name, fn) { const list = hooks.custom.get(name) ?? []; list.push(fn); hooks.custom.set(name, list); },
    emitCustomEvent(name, event) { for (const fn of hooks.custom.get(name) ?? []) fn(event); },
    spawnNpc(def) {
      const npc = { def, getId: () => def.id, getContentId: () => def.id, getOwner: () => def.owner,
        isRegistered: () => true, getLocation: () => new core.Location(def.x, def.y, def.z ?? 0),
        moveTo(tile) { npc.tile = tile; }, getMovementQueue: () => ({ addFirstStep() {} }),
        forceChat(text) { npc.chat = text; }, performAnimation(animation) { npc.animation = animation?.id; },
        performGraphic() {}, setPositionToFace() {}, setArea() {}, getArea: () => null };
      spawned.push(npc); return npc;
    },
    removeNpc() {},
    getItemOnGroundManager() {
      return {
        registerLocation(owner, item) { ground.push({ owner: owner.getUsername(), getItem: () => item }); },
        ownedBy: (username) => ground.filter((entry) => entry.owner === username),
      };
    },
  }, { get(target, key) { return target[key] ?? (() => {}); } });
  require('../plugins/quests/quests/HauntedMine.Quest')(api);
  const quest = runtime.getRegisteredQuests().filter((entry) => entry.key === 'haunted_mine').at(-1);
  const attrs = new Map(), inventory = new Map(), varbits = new Map(), messages = [], sounds = [], animations = [];
  const sender = new Proxy({
    sendVarbit(id, value) { varbits.set(id, value); return sender; },
    sendSoundEffect(id) { sounds.push(id); return sender; },
    sendSound(id) { sounds.push(id); return sender; },
    sendConfig() { return sender; }, sendInterfaceRemoval() { return sender; }, sendJingle() { return sender; },
  }, { get(target, key) { return target[key] ?? (() => sender); } });
  const player = {
    getAttribute: (key) => attrs.get(key), setAttribute(key, value) { attrs.set(key, value); },
    getPacketSender: () => sender, sendMessage(text) { messages.push(text); },
    performAnimation(animation) { animations.push(animation.getId?.() ?? animation.id); },
    getInventory: () => ({ getAmount: (id) => inventory.get(id) ?? 0,
      adds(id, n = 1) { inventory.set(id, (inventory.get(id) ?? 0) + n); },
      add(id, n = 1) { inventory.set(id, (inventory.get(id) ?? 0) + n); },
      deleteNumber(id, n) { inventory.set(id, Math.max(0, (inventory.get(id) ?? 0) - n)); },
      getFreeSlots: () => freeSlots }),
    getUsername: () => 'Valve',
    getSkillManager: () => ({ getCurrentLevel: () => 99, getMaxLevel: () => 99, addExperiences() {} }),
    getLocation: () => new core.Location(2807, 4496, 0), moveTo() {},
    getDialogueManager: () => ({ reset() {}, isActive: () => false, startDialogues() {} }),
    isPlayer: () => true, getAsPlayer: () => player, isNpc: () => false, isRegistered: () => true, isPlayerBot: () => false,
  };
  return { api, hooks, quest, attrs, inventory, spawned, tasks, varbits, player, core, messages, sounds, animations, ground,
    setFreeSlots(count) { freeSlots = count; },
    tick(count) { while (count-- > 0) { tick++; for (const task of [...tasks]) if (!task.__done && task.due <= tick) { task.__done = true; task.run(); } } },
    action(stepId, kind = 'action') { const event = { player, stepId, kind, handled: false }; api.emitCustomEvent('npc-dialogue:action', event); return event; },
    itemOnObject(itemId, objectId, x, y) { const event = { player, itemId, objectId, object: { getLocation: () => new core.Location(x, y, 0) }, handled: false }; for (const fn of hooks.itemOnObjects) fn(event); return event; },
    object(objectId, x, y) { const event = { player, objectId, object: { getLocation: () => new core.Location(x, y, 0), getType: () => 10, getFace: () => 0 }, handled: false }; for (const fn of hooks.objects) fn(event); return event; },
  };
}

test('a Zealot key dropped on a full inventory counts as picked: no second steal while it lies there', () => {
  const h = setupQuest();
  const pickpocket = h.hooks.npcs.get('Zealot').Pickpocket;
  h.quest.setStage(h.player, 2);
  h.player.setAttribute('quest.haunted_mine.bits', 0);
  const zealotsKey = h.core.ItemIdentifiers.ZEALOTS_KEY;
  h.setFreeSlots(0);

  pickpocket({ player: h.player, npcId: 3611 });
  assert.equal(h.inventory.get(zealotsKey), undefined, 'no room: the key is not in the inventory');
  assert.equal(h.ground.filter((entry) => entry.getItem().getId() === zealotsKey).length, 1, 'it drops to the ground');
  assert.deepEqual(h.animations, [881]);

  pickpocket({ player: h.player, npcId: 3611 });
  assert.deepEqual(h.animations, [881], 'no second animation');
  assert.deepEqual(h.sounds, [2581], 'no second sound');
  assert.equal(h.messages.at(-1), "I've already picked his pockets.");
  assert.equal(h.ground.length, 1, 'no second key');

  h.ground.length = 0; // despawned
  pickpocket({ player: h.player, npcId: 3611 });
  assert.deepEqual(h.animations, [881, 881], 'once it is gone the key can be stolen again');
});

test('captured valve->lift route exists under the real PathFinder and fits the ghost window', () => {
  const result = route(valve, { x: 2807, y: 4493, z: 0 });
  assert.ok(result.steps > 0, 'PathFinder finds a route around the solid lift sides');
  assert.ok(result.waypoints.length > 1, 'the route is the captured long way around');
  assert.deepEqual(result.waypoints.at(-1), [2805, 4493]);
  const runningTicks = Math.ceil(result.waypoints.length / 2);
  assert.ok(runningTicks < 41, `run distance ${runningTicks} ticks fits the captured 41-tick window`);
});

test('captured Haunted stairs that LocTeleports misses are owned with real cache ids', () => {
  const { RegionManager } = require('../dist/game/collision/RegionManager');
  const { MapObjects } = require('../dist/game/entity/impl/object/MapObjects');
  const { ObjectDefinition } = require('../dist/game/definition/ObjectDefinition');
  const h = setupQuest();
  const emitted = [];
  h.api.onCustomEvent('ladders:climbUp', (event) => emitted.push({ dir: 'up', dest: event.destination }));
  h.api.onCustomEvent('ladders:climbDown', (event) => emitted.push({ dir: 'down', dest: event.destination }));
  for (const [id, x, y, dir, dx, dy] of [
    [4971, 2746, 4436, 'down', 2811, 4454],
    [4971, 2692, 4436, 'down', 2758, 4454],
    [4973, 2812, 4452, 'up', 2750, 4437],
  ]) {
    RegionManager.loadMapFiles(x, y);
    const object = (MapObjects.mapObjects.get(MapObjects.getHash(x, y, 0)) ?? []).find((candidate) => candidate.getId() === id);
    assert.ok(object, `real cache ${id}@${x},${y}`);
    assert.ok(ObjectDefinition.forId(id).getInteractions().some((action) => String(action).toLowerCase().includes(dir)));
    const event = { player: h.player, object, objectId: id, handled: false };
    h.api.emitCustomEvent('ladders:climb', event);
    assert.equal(event.handled, true);
    const landing = emitted.at(-1);
    assert.equal(landing.dir, dir);
    assert.deepEqual([landing.dest.getX(), landing.dest.getY()], [dx, dy]);
  }
});

test('captured ghost waits for the corridor, then closes the valve as it reaches it', () => {
  const h = setupQuest();
  h.quest.setStage(h.player, 3);
  h.player.setAttribute('quest.haunted_mine.bits', 0);
  h.action('TbCdkn', 'message');
  assert.equal(h.varbits.get(2394), 1, 'valve opens');
  assert.ok(h.sounds.includes(1541), 'squeaky_valve as it opens');
  h.tick(40);
  assert.equal(h.spawned.filter((npc) => npc.getId() === 3627).length, 0, 'no ghost until the player walks the corridor');
  const corridor = h.hooks.areas.find((area) => area.constructor.name === 'GhostCorridor');
  assert.ok(corridor, 'the corridor is an Area');
  corridor.postEnter(h.player);
  const ghost = h.spawned.find((npc) => npc.getId() === 3627);
  assert.ok(ghost, 'ghost appears as the player reaches the corridor');
  assert.deepEqual([ghost.def.x, ghost.def.y], [2802, 4516]);
  assert.equal(ghost.chat, 'Ooooo Wooooo Woo');
  assert.equal(ghost.animation, 5478);
  corridor.postEnter(h.player);
  assert.equal(h.spawned.filter((npc) => npc.getId() === 3627).length, 1, 'one ghost at a time');
  h.tick(20);
  assert.deepEqual([ghost.tile.getX(), ghost.tile.getY()], [2807, 4496], 'captured 20 moves to the valve');
  assert.equal(h.varbits.get(2394), 1, 'valve still open as the ghost arrives');
  h.tick(1);
  assert.equal(h.varbits.get(2394), 0, 'the ghost turns the valve the tick after');
});

test('captured: the Zealot key unlocks the valve and stays in the inventory', () => {
  const h = setupQuest();
  const key = h.core.ItemIdentifiers.ZEALOTS_KEY;
  h.quest.setStage(h.player, 1);
  h.player.setAttribute('quest.haunted_mine.bits', 0);
  h.inventory.set(key, 1);
  const event = h.itemOnObject(key, 4924, 2808, 4496);
  assert.equal(event.handled, true);
  assert.equal(h.inventory.get(key), 1, 'key kept');
  assert.equal(h.varbits.get(2393), 1, 'liftpoweredonce set by the key');
});

test('captured: first lever pull starts the puzzle and flips only that lever afterwards', () => {
  const h = setupQuest();
  h.quest.setStage(h.player, 1);
  h.player.setAttribute('quest.haunted_mine.bits', 0);
  h.player.setAttribute('haunted-mine:levers', 0);
  h.player.setPositionToFace = () => {};
  const pull = () => h.object(4950, 2780, 4510);
  assert.equal(pull().handled, true);
  assert.equal(h.varbits.get(2384), 1, 'pointspuzzlestarted');
  const first = h.varbits.get(2385);
  assert.ok(h.sounds.includes(1612), 'points_change');
  pull();
  assert.equal(h.varbits.get(2385), first ^ 1, 'the pulled lever toggles');
  h.quest.setStage(h.player, 11);
  assert.equal(pull().handled, true, 'levers still work after the lift and the quest');
});

test('captured Zealot pickpocket plays the steal, then refuses while the key is held', () => {
  const h = setupQuest();
  const pickpocket = h.hooks.npcs.get('Zealot').Pickpocket;
  h.quest.setStage(h.player, 2);
  h.player.setAttribute('quest.haunted_mine.bits', 0);
  const zealotsKey = h.core.ItemIdentifiers.ZEALOTS_KEY;

  assert.notEqual(pickpocket({ player: h.player, npcId: 3611 }), false);
  assert.deepEqual(h.animations, [881], 'human_pickpocket (rsprox rec 3063 tick 6202)');
  assert.deepEqual(h.sounds, [2581], 'synth 2581');
  assert.deepEqual(h.messages, ["You pick the zealot's pocket and retrieve a small silvery key."]);
  assert.equal(h.inventory.get(zealotsKey), 1);

  assert.notEqual(pickpocket({ player: h.player, npcId: 3611 }), false);
  assert.deepEqual(h.animations, [881], 'no second animation (rec 3063 tick 6206)');
  assert.deepEqual(h.sounds, [2581], 'no second sound');
  assert.equal(h.messages.at(-1), "I've already picked his pockets.");
  assert.equal(h.inventory.get(zealotsKey), 1, 'no second key');
});
