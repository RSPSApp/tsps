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
  const hooks = { buttons: new Map(), custom: new Map(), objects: [], itemOnObjects: [], areas: [], deaths: [], logins: [], logouts: [], variants: [], npcs: new Map() };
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
    onInterfaceActionButton(id, fn) { hooks.buttons.set(id, fn); },
    onPlayerLogin(fn) { hooks.logins.push(fn); },
    onPlayerLogout(fn) { hooks.logouts.push(fn); },
    onCustomEvent(name, fn) { const list = hooks.custom.get(name) ?? []; list.push(fn); hooks.custom.set(name, list); },
    emitCustomEvent(name, event) { for (const fn of hooks.custom.get(name) ?? []) fn(event); },
    spawnNpc(def) {
      const npc = { def, getId: () => def.id, getContentId: () => def.id, getOwner: () => def.owner,
        isRegistered: () => !npc.removed, getLocation: () => new core.Location(def.x, def.y, def.z ?? 0),
        moveTo(tile) { npc.tile = tile; npc.jumps = (npc.jumps ?? 0) + 1; },
        teleportInView(tile) { npc.tile = tile; (npc.walked ??= []).push([tile.getX(), tile.getY()]); },
        getMovementQueue: () => ({ addFirstStep() {}, addCheckpoint() {} }),
        forceChat(text) { npc.chat = text; }, performAnimation(animation) { npc.animation = animation?.id; (npc.animations ??= []).push(animation?.id); },
        performGraphic() {}, setPositionToFace(tile) { npc.faced = tile; }, setArea() {}, getArea: () => null };
      spawned.push(npc); return npc;
    },
    removeNpc(npc) { npc.removed = true; },
    getItemOnGroundManager() {
      return {
        registerLocation(owner, item) { ground.push({ owner: owner.getUsername(), getItem: () => item }); },
        ownedBy: (username) => ground.filter((entry) => entry.owner === username),
      };
    },
  }, { get(target, key) { return target[key] ?? (() => {}); } });
  require('../plugins/quests/quests/HauntedMine.Quest')(api);
  const quest = runtime.getRegisteredQuests().filter((entry) => entry.key === 'haunted_mine').at(-1);
  const attrs = new Map(), inventory = new Map(), varbits = new Map(), messages = [], sounds = [], animations = [], packets = [];
  let location = new core.Location(2807, 4496, 0), dying = false;
  const sender = new Proxy({
    sendVarbit(id, value) { varbits.set(id, value); return sender; },
    sendSoundEffect(id) { sounds.push(id); return sender; },
    sendSound(id) { sounds.push(id); return sender; },
    sendConfig() { return sender; }, sendInterfaceRemoval() { return sender; }, sendJingle() { return sender; },
    sendSubInterface(...args) { packets.push(['panel', ...args]); return sender; },
    sendCameraMoveTo() { packets.push(['camera']); return sender; },
    sendCameraReset() { packets.push(['reset']); return sender; },
    sendObject() { packets.push(['object']); return sender; },
  }, { get(target, key) { return target[key] ?? (() => sender); } });
  const player = {
    getAttribute: (key) => attrs.get(key), setAttribute(key, value) { attrs.set(key, value); },
    getPacketSender: () => sender, sendMessage(text) { messages.push(text); },
    performAnimation(animation) { animations.push(animation.getId?.() ?? animation.id); },
    getInventory: () => ({ getAmount: (id) => inventory.get(id) ?? 0, contains: (id) => (inventory.get(id) ?? 0) > 0,
      adds(id, n = 1) { inventory.set(id, (inventory.get(id) ?? 0) + n); },
      add(id, n = 1) { inventory.set(id, (inventory.get(id) ?? 0) + n); },
      deleteNumber(id, n) { inventory.set(id, Math.max(0, (inventory.get(id) ?? 0) - n)); },
      getFreeSlots: () => freeSlots }),
    getUsername: () => 'Valve',
    getSkillManager: () => ({ getCurrentLevel: () => 99, getMaxLevel: () => 99, addExperiences() {} }),
    getLocation: () => location, moveTo() {}, isDyingReturn: () => dying, getHitpoints: () => (dying ? 0 : 99),
    getDialogueManager: () => ({ reset() {}, isActive: () => false, startDialogues() {} }),
    isPlayer: () => true, getAsPlayer: () => player, isNpc: () => false, isRegistered: () => true, isPlayerBot: () => false,
  };
  return { api, hooks, quest, attrs, inventory, spawned, tasks, varbits, player, core, messages, sounds, animations, ground, packets,
    setLocation(x, y, z = 0) { location = new core.Location(x, y, z); },
    setDying(value) { dying = value; },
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
  // rsprox rev 243 Haunted Mine run: fades at +3, +9, +11, +13, +16, +18 and +26 of the spawn.
  const fades = [];
  for (let tick = 1; tick <= 20; tick++) {
    const before = ghost.animations.length;
    h.tick(1);
    assert.equal(ghost.walked.length, tick, 'one tile a tick');
    if (ghost.animations.length > before) fades.push([tick, ghost.animation]);
  }
  assert.equal(ghost.jumps ?? 0, 0, 'never a plain teleport: that takes the ghost out of view each tick');
  assert.deepEqual(ghost.walked[0], [2802, 4515]);
  assert.deepEqual([ghost.tile.getX(), ghost.tile.getY()], [2807, 4496], 'captured 20 moves to the valve');
  assert.deepEqual(fades, [[3, 5794], [9, 5795], [11, 5794], [13, 5795], [16, 5794], [18, 5795]]);
  assert.equal(ghost.animation, 5795, 'faded in as it reaches the valve');
  h.tick(1);
  assert.deepEqual([ghost.faced.getX(), ghost.faced.getY()], [2808, 4496], 'faces the valve at +21');
  h.tick(2);
  assert.equal(h.varbits.get(2394), 1, 'valve still open at +23');
  h.tick(1);
  assert.equal(h.varbits.get(2394), 0, 'the valve squeaks shut at +24');
  h.tick(2);
  assert.equal(ghost.animation, 5794, 'fades out at +26');
  assert.equal(ghost.removed, undefined);
  h.tick(2);
  assert.equal(ghost.removed, true, 'gone at +28');
});

// rsprox rev 243 Haunted Mine run, ticks 1475-1476.
test('captured: reaching for the key makes it hop a tile north off the crate and back the tick after', () => {
  const h = setupQuest();
  h.quest.setStage(h.player, 7);
  const hops = [];
  const key = { isRegistered: () => true, getSpawnPosition: () => new h.core.Location(2788, 4455, 0),
    getLocation: () => new h.core.Location(2788, 4456, 0), // mid-hop for someone else: the crate is still its rest
    teleportInView(tile) { hops.push([tile.getX(), tile.getY()]); }, moveTo() { hops.push('jump'); } };
  h.hooks.npcs.get('Innocent-looking key').Take({ player: h.player, npcId: 3619, npc: key });
  assert.deepEqual(hops, [], 'nothing until the dialogue reaches the float step');
  const event = h.action('gGSELk');
  assert.equal(event.handled, true);
  assert.ok(h.animations.includes(832), 'human_pickuptable');
  assert.ok(h.sounds.includes(432), 'ghast_appear');
  assert.deepEqual(hops, [[2788, 4456]]);
  // The key is shared: a logout in that tick must not leave it off the crate for everyone.
  for (const fn of h.hooks.logouts) fn({ player: h.player });
  h.tick(1);
  assert.deepEqual(hops, [[2788, 4456], [2788, 4455]]);
  // The float step with no key reached for (a replayed dialogue) moves nothing.
  h.action('gGSELk'); h.tick(1);
  assert.equal(hops.length, 2);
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

/** Lever masks for each cart outcome, from the track graph the plugin uses. */
function leverMask(kind) {
  const { cartOutcome, LEVER_JUNCTION_VARBITS } = require('../plugins/quests/hauntedmine/Track.HauntedMine');
  const junctions = Object.keys(LEVER_JUNCTION_VARBITS);
  for (let pick = 0; pick < 1 << junctions.length; pick++) {
    const setting = (junction) => (pick & (1 << junctions.indexOf(junction)) ? 1 : 0);
    if (cartOutcome(setting).kind !== kind) continue;
    return junctions.reduce((mask, junction) => (setting(junction) ? mask | (1 << (LEVER_JUNCTION_VARBITS[junction] - 2385)) : mask), 0);
  }
  throw new Error(`no lever setting gives ${kind}`);
}

function startCartRun(kind) {
  const h = setupQuest();
  h.quest.setStage(h.player, 1);
  h.player.setAttribute('quest.haunted_mine.bits', 1 << 7);
  h.player.setAttribute('haunted-mine:levers', leverMask(kind));
  h.setLocation(2769, 4522);
  h.hooks.buttons.get((144 << 16) | 155)({ player: h.player });
  assert.ok(h.spawned.length > 0, 'the start cart rolls');
  return h;
}

for (const kind of ['success', 'sink', 'returned']) {
  for (const leaveAfter of [1, 5]) {
    test(`a ${kind} cart run is cancelled by teleporting away ${leaveAfter} tick(s) in: no mine camera or panel follows`, () => {
      const h = startCartRun(kind);
      h.tick(leaveAfter);
      h.setLocation(3222, 3218);
      const left = h.packets.length, spawned = h.spawned.length, messages = h.messages.length;
      h.tick(30);
      const after = h.packets.slice(left);
      assert.deepEqual(after.filter(([type]) => type !== 'reset'), [], 'no camera, panel or loc after leaving');
      assert.ok(after.some(([type]) => type === 'reset'), 'the camera is given back');
      assert.equal(h.spawned.length, spawned, 'no second cart');
      assert.equal(h.messages.length, messages, 'no outcome message');
      for (const varbit of [2518, 2519, 2525, 2520, 2521, 2522, 2523, 2524]) assert.ok(!h.varbits.get(varbit), `varbit ${varbit} cleared`);
      h.setLocation(2769, 4522);
      h.hooks.buttons.get((144 << 16) | 155)({ player: h.player });
      assert.ok(h.spawned.length > spawned, 'a new run can start');
    });
  }
  test(`a ${kind} cart run that stays reopens the points panel`, () => {
    const h = startCartRun(kind);
    h.tick(30);
    assert.ok(h.packets.some(([type]) => type === 'panel'));
  });
}

test('the panel does not reopen after the cart-moved line if the player left before continuing it', () => {
  const h = startCartRun('success');
  h.player.setAttribute('quest.haunted_mine.bits', (1 << 7) | 1); // puzzle started, fungus in the start cart
  let request = null;
  h.api.onCustomEvent('npc-dialogue:line', (line) => { if (line.after) request = line; });
  h.tick(30);
  assert.equal(h.player.getAttribute('quest.haunted_mine.bits') & 1, 0, 'the fungus moved to the end cart');
  assert.ok(request, 'the cart-moved line played');
  h.setLocation(3222, 3218);
  const left = h.packets.length;
  assert.equal(typeof request.after, 'function', 'the line is the cart-moved one');
  request.after();
  h.tick(2);
  assert.deepEqual(h.packets.slice(left).filter(([type]) => type === 'panel'), []);
});

for (const kind of ['success', 'sink', 'returned']) {
  for (const dieAfter of [1, 5]) {
    test(`a ${kind} cart run ends for a player who starts dying ${dieAfter} tick(s) in, on the same tile`, () => {
      const h = startCartRun(kind);
      h.tick(dieAfter);
      h.setDying(true); // the death animation keeps them registered on the run's own tile
      const left = h.packets.length, spawned = h.spawned.length, messages = h.messages.length;
      h.tick(4);
      const after = h.packets.slice(left);
      assert.deepEqual(after.filter(([type]) => type !== 'reset'), [], 'no camera, panel or loc while dying');
      assert.ok(after.some(([type]) => type === 'reset'), 'the camera is given back');
      assert.equal(h.spawned.length, spawned, 'no second cart');
      assert.equal(h.messages.length, messages, 'no outcome message');
      h.setDying(false); // respawned
      h.tick(30);
      assert.deepEqual(h.packets.slice(left).filter(([type]) => type !== 'reset'), [], 'nothing after respawn either');
    });
  }
  test(`player:death-held ends a ${kind} cart run at once`, () => {
    const h = startCartRun(kind);
    h.tick(2);
    const left = h.packets.length;
    h.api.emitCustomEvent('player:death-held', { player: h.player, killer: null });
    assert.ok(h.packets.slice(left).some(([type]) => type === 'reset'), 'cleaned up on the dying event');
    h.tick(30);
    assert.deepEqual(h.packets.slice(left).filter(([type]) => type !== 'reset'), []);
  });
}

test('player:death-held drops a pending panel reopen after the cart-moved line', () => {
  const h = startCartRun('success');
  h.player.setAttribute('quest.haunted_mine.bits', (1 << 7) | 1);
  let request = null;
  h.api.onCustomEvent('npc-dialogue:line', (line) => { if (line.after) request = line; });
  h.tick(30);
  assert.ok(request, 'the cart-moved line played');
  h.api.emitCustomEvent('player:death-held', { player: h.player, killer: null });
  h.setDying(true);
  const left = h.packets.length;
  request.after();
  h.tick(2);
  assert.deepEqual(h.packets.slice(left).filter(([type]) => type === 'panel'), []);
});

test('captured (3063 ticks 3095, 3098): turning the open valve says it is already open', () => {
  const h = setupQuest();
  h.quest.setStage(h.player, 3);
  h.player.setAttribute('quest.haunted_mine.bits', (1 << 2) | (1 << 3)); // key used, valve open
  const sounds = h.sounds.length;
  assert.equal(h.object(4924, 2808, 4496).handled, true);
  assert.equal(h.messages.at(-1), 'The valve is already open.');
  assert.equal(h.sounds.length, sounds, 'no squeak');
  assert.equal(h.varbits.get(2394), undefined, 'no varbit');
});

test('captured (1768 ticks 5235, 5240): searching an empty cart says so', () => {
  const h = setupQuest();
  h.quest.setStage(h.player, 3);
  h.player.setAttribute('quest.haunted_mine.bits', 1 << 7);
  for (const [x, y] of [[2778, 4506], [2774, 4537]]) {
    assert.equal(h.object(4974, x, y).handled, true);
    assert.equal(h.messages.at(-1), 'The cart is empty.');
  }
});

test('a stage-9 player with the key who slipped through the crystal door can still cut the outcrop', () => {
  const h = setupQuest();
  h.quest.setStage(h.player, 9);
  h.player.setAttribute('quest.haunted_mine.bits', 0);
  h.inventory.set(h.core.ItemIdentifiers.CHISEL, 1);
  h.object(4926, 2787, 4428);
  assert.equal(h.quest.getStage(h.player), 9, 'without the key: still stage 9');
  h.inventory.set(h.core.ItemIdentifiers.CRYSTAL_MINE_KEY, 1);
  assert.equal(h.object(4926, 2787, 4428).handled, true);
  assert.equal(h.quest.getStage(h.player), 10, 'past the door with the key: stage 10');
});

test('logging out before the descent soaks the tinderbox still soaks it', () => {
  const h = setupQuest();
  const { TINDERBOX, DAMP_TINDERBOX, GLOWING_FUNGUS } = h.core.ItemIdentifiers;
  h.quest.setStage(h.player, 3);
  h.player.setAttribute('quest.haunted_mine.bits', (1 << 2) | (1 << 3));
  h.inventory.set(TINDERBOX, 1);
  h.inventory.set(GLOWING_FUNGUS, 1);
  h.player.getMovementQueue = () => ({ reset() {}, addCheckpoint() {} });
  assert.equal(h.object(4937, 2807, 4494).handled, true);
  assert.equal(h.quest.getStage(h.player), 5, 'the first descent');
  assert.equal(h.inventory.get(TINDERBOX), 1, 'still dry for a few ticks');
  for (const fn of h.hooks.logouts) fn({ player: h.player });
  assert.equal(h.inventory.get(TINDERBOX), 0);
  assert.equal(h.inventory.get(DAMP_TINDERBOX), 1);
  h.tick(10);
  assert.equal(h.inventory.get(DAMP_TINDERBOX), 1, 'soaked once');
});
