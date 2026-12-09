// Run after `yarn build`: node --test tests/defender-of-varrock-cutscene-step.test.cjs
// Defender of Varrock through the real plugins, a real Player and the real map (issue 7614).
//
// - Talking to Dimintheis again before completing the cutscene reaches a "(Cutscene begins.)" action whose id is
//   8eNIJz; the plugin listened for "8eNIjz" (lower-case j), so the cutscene never started from that conversation.
//   The step is found here by its variant and text in the current npc-dialogues.json and sent through the real
//   dialogue action event.
// - Zemouregal's Base as the player's own copy (QuestScenes' TemplatedInstanceArea): entering it, a real logout
//   inside it, its ladder, its bottles and its two mist gates, which Doors.plugin.js opens as pass-through gates once
//   the quest leaves door:toggle unhandled.
//
// The mock-api tests of the quest are in remaining-varrock-keldagrim-parity.test.cjs; what is here needs the real
// tick order (World.process: tasks, then each player's clicks and area, then the zone hooks), the real
// ItemOnGroundManager or the real Doors plugin.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
process.env.DISABLE_PLAYER_BOTS = '1';
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ClientConnection } = require('../dist/net/NetworkBuilder');
const { AreaManager } = require('../dist/game/model/areas/AreaManager');
const { ItemOnGroundManager } = require('../dist/game/entity/impl/grounditem/ItemOnGroundManager');
const SCENES = require('../plugins/quests/data/defender-of-varrock-scenes.json');

const STAGE = 'quest.defender_of_varrock.stage';
const BITS = 'quest.defender_of_varrock.bits', SCHEMA = 'defender-of-varrock:schema', EXIT = 'defender-of-varrock:scene-exit';
const BIT = { ENTERED: 1 << 0, GATE_1: 1 << 1, GATE_2: 1 << 2, BALCONY_1: 1 << 3, BALCONY_2: 1 << 4, UNLOCKED: 1 << 7 };
const STAGE_LIST = 44, STAGE_CUTSCENE = 50;
const BASE_AREA = 'defender-of-varrock-base scene';
const GATE_OPEN_LEAF = 50147, INVISWALL = 38848;
const GATE_1_TILE = [3536, 4571], GATE_2_TILE = [3540, 4597];
const LADDER_FOOT = [3560, 4552, 0], SURFACE = [3342, 3515, 0];
let core, serial = 0;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins')); core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3536, 4571);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function findStep(node) {
  if (Array.isArray(node)) { for (const v of node) { const r = findStep(v); if (r) return r; } return null; }
  if (!node || typeof node !== 'object') return null;
  if (node.type === 'action' && node.text === '(Cutscene begins.)') return node;
  for (const v of Object.values(node)) { const r = findStep(v); if (r) return r; }
  return null;
}

test('the cutscene step of the second Dimintheis conversation moves the quest to the cutscene', (t) => {
  const variant = require('../data/definitions/npc-dialogues.json')['Defender of Varrock']
    .variants['the-true-descendant-talking-to-dimintheis-before-completing-the-cutscene'];
  const step = findStep(variant);
  assert.ok(step?.id, 'the step is in the generated dialogue');
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel)); p.setIndex(2710); p.setUsername('dovtest');
  p.setRegistered(true); p.setLocation(new core.Location(3212, 3474, 0)); p.needsPlacement = false;
  p.setAttribute(STAGE, STAGE_LIST);
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p); core.TaskManager.cancelTasks(p.getIndex()); });
  PM.emitCustomEvent('npc-dialogue:action', { player: p, step, text: step.text, stepId: step.id, handled: false });
  assert.equal(p.getAttribute(STAGE), STAGE_CUTSCENE);
});

// ---------------------------------------------------------------------------------------------------------------
// The base as a private copy, with real objects
// ---------------------------------------------------------------------------------------------------------------

const xyz = location => [location.getX(), location.getY(), location.getZ()];
const at = p => xyz(p.getLocation());
const baseOf = p => (p.getArea()?.getName?.() === BASE_AREA ? p.getArea() : null);
const src = (area, location) => xyz(area.toSource(location));

/** A real player in the world at `stage`, on a real-map tile, with the quest's saved bits. */
function actor(t, stage, bits, [x, y, z = 0]) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setUsername(`dovreal${++serial}`);
  p.setLongUsername(core.Misc.stringToLongBigInt(p.getUsername()));
  p.setAttribute('bot-skip-persistence', true);
  p.setLocation(new core.Location(x, y, z));
  assert.equal(core.World.getPlayers().add(p), true);
  p.needsPlacement = false;
  p.setAttribute(STAGE, stage);
  p.setAttribute(SCHEMA, 4);
  p.setAttribute(BITS, bits);
  const connection = new ClientConnection(channel); connection.player = p;
  /** World.process's order for one player: tasks, ground items, then their packets, movement, clicks and area, then the zone hooks. */
  const tick = (count = 1) => {
    for (let i = 0; i < count; i++) {
      core.World.processCycle = (core.World.processCycle + 1) & 0x7fffffff;
      core.TaskManager.process();
      ItemOnGroundManager.process();
      afterTasks();
    }
  };
  /** What the rest of a tick does for the player after the tasks have run (a click is handled in this part). */
  const afterTasks = () => {
    connection.processTurnPackets();
    const queue = p.getMovementQueue();
    queue.beginCycle(); queue.processEntityPursuit(); if (queue.hasPendingWork()) queue.process();
    core.TaskManager.processWalkTo(p.getIndex());
    if (p.isRegistered()) { AreaManager.process(p); PM.emitPlayerProcess({ player: p }); }
    // The update pass that ends the tick: a player placed this tick (moved into a copy) can walk again from the next.
    p.needsPlacement = false;
  };
  t.after(() => {
    p.getPacketSender().sendInterfaceRemoval();
    if (p.isRegistered() && p.getArea()) { try { p.onLogout(); } catch {} }
    core.TaskManager.cancelTasks(p); core.TaskManager.cancelTasks(p.getIndex());
    if (p.isRegistered()) core.World.getPlayers().removes(p);
    // Bottles of a copy that has gone (see the bottle test) are cleared so tests do not see each other's.
    for (const item of [...core.World.getItems()]) if (item.getOwner() === p.getUsername()) { item.respawnTimer = 0; item.staticSpawn = false; ItemOnGroundManager.deregister(item); }
    ItemOnGroundManager.process();
  });
  return { p, connection, tick, afterTasks };
}

/** Into the base's copy the way a descent that is not the quest's own arrives: on the real map's tile, the zone hook next. */
function enterCopy(f) {
  f.afterTasks();
  const area = baseOf(f.p);
  assert.ok(area, 'the base is the player\'s own copy');
  f.tick(2);
  assert.equal(baseOf(f.p), area, 'and stays it');
  return area;
}

function mapObject(id, x, y) {
  for (const list of core.MapObjects.mapObjects.values()) {
    for (const object of list) {
      const where = object.getLocation();
      if (object.getId() === id && where.getX() === x && where.getY() === y && where.getZ() === 0) return object;
    }
  }
  return null;
}
const click = (p, object) => PM.emitObjectInteraction({ player: p, object, objectId: object.getId(),
  location: { x: object.getLocation().getX(), y: object.getLocation().getY(), z: 0 }, clickType: 1, handled: false });
/** The copy's own ladder to the surface (the map's loc beside the tile the trapdoor drops to). */
function ladderOf(area) {
  for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) {
    const ladder = area.getTemplateObjects(area.sourceTile(LADDER_FOOT[0] + dx, LADDER_FOOT[1] + dy, 0)).find(object => object.getId() === core.ObjectIdentifiers.LADDER_445);
    if (ladder) return ladder;
  }
  throw new Error('no ladder in the copy');
}
const bottlesOf = p => core.World.getItems().filter(item => item.getOwner() === p.getUsername() && item.getItem().getId() === core.ItemIdentifiers.BOTTLE);

test('the base is a private copy with its people; a real logout inside saves the player by the trapdoor', (t) => {
  const f = actor(t, 18, BIT.ENTERED | BIT.UNLOCKED | BIT.BALCONY_1, LADDER_FOOT), { p } = f;
  const area = enterCopy(f);
  assert.ok(area instanceof core.TemplatedInstanceArea);
  assert.deepEqual(src(area, p.getLocation()), LADDER_FOOT, 'the same tile, in the copy');
  assert.ok(p.getLocation().getX() >= 8192, 'off the real map');
  assert.deepEqual(p.getAttribute(EXIT), SURFACE);
  assert.equal(area.isMulti(), true);
  const people = area.entities.filter(entity => entity.isNpc?.() === true);
  const B = SCENES.base;
  assert.equal(people.length, 1 + B.formation.length + B.zombies.length, 'Elias, the ranks and the wanderers');
  const tiles = ids => people.filter(npc => ids.some(([id, x, y]) => npc.getId() === id && src(area, npc.getLocation()).slice(0, 2).join() === [x, y].join())).length;
  assert.equal(tiles(B.formation), B.formation.length, 'the ranks on their recorded tiles');
  assert.equal(tiles(B.zombies), B.zombies.length, 'the wanderers on theirs');
  assert.equal(tiles([[B.elias.id, B.elias.at[0], B.elias.at[1]]]), 1);
  const rank = people.find(npc => npc.__dovFormation), wanderer = people.find(npc => npc.__dovZombie);
  assert.equal(area.canAttack(p, rank), false, 'the ranks cannot be attacked');
  assert.equal(area.canAttack(p, wanderer), null, 'the wanderers are ordinary targets');
  assert.deepEqual(bottlesOf(p).map(item => src(area, item.getPosition()).slice(0, 2)).sort(), [...B.bottles].sort(), 'the eight bottles lie in the copy');
  // The gates of the copy are the map's own locs, so Doors.plugin.js's family entries find them there.
  for (const [id, [x, y]] of [[core.ObjectIdentifiers.GATE_290, GATE_1_TILE], [core.ObjectIdentifiers.GATE_291, GATE_2_TILE]]) {
    assert.ok(area.getTemplateObjects(area.sourceTile(x, y, 0)).some(object => object.getId() === id), `gate ${id} stands in the copy`);
  }

  p.onLogout(); // the real logout: the copy's area leaves with logout = true
  assert.equal(area.isDestroyed(), true);
  assert.deepEqual(at(p), SURFACE, 'saved on the surface, beside the trapdoor');
  assert.equal(p.getAttribute(EXIT), null);
  assert.equal(p.getAttribute(STAGE), 18);
});

// SUSPECTED PRODUCTION BUG (Scenes.DefenderOfVarrock.js placeBottles/ended): the copy's bottles are static spawns with
// respawnTimer 4, and ItemOnGroundManager.process gives every removed item that respawns a GroundItemRespawnTask, whether
// it was taken or deregistered. Deregistering them as the copy ends (`ended`, and PrivateArea.destroy) therefore brings
// all eight back four ticks later, in a destroyed area nobody can enter, and static spawns never expire: every visit to
// the base leaves eight ground items (each holding its dead TemplatedInstanceArea) in World.getItems() for good.
test('the bottles of a copy that has gone do not come back',
  { todo: 'SUSPECTED PRODUCTION BUG: the copy\'s respawning bottles are re-registered in the destroyed area after every visit' }, (t) => {
  const f = actor(t, 18, BIT.ENTERED | BIT.UNLOCKED | BIT.BALCONY_1, LADDER_FOOT), { p } = f;
  const area = enterCopy(f);
  assert.equal(bottlesOf(p).length, 8);
  p.onLogout();
  assert.equal(area.isDestroyed(), true);
  for (let i = 0; i < 12; i++) { core.TaskManager.process(); ItemOnGroundManager.process(); }
  assert.deepEqual(bottlesOf(p).map(item => xyz(item.getPosition())), [], 'no bottle is left, or comes back, in the copy that is gone');
});

// SUSPECTED PRODUCTION BUG (DefenderOfVarrock.Quest.js handleClimbRequest -> scenes.leaveBase, with handleBaseEnter):
// leaving the copy puts the player on the real map's ladder tile, inside BASE_ZONE, and the climb itself is a task that
// moves them a tick or two later (Ladders.plugin.js climb: only while they still stand on that tile, in the same area).
// World.process runs the zone hooks right after the click, in the same tick: handleBaseEnter sees a player with the
// "entered" bit on the real base before stage 28 and opens a new copy on that tile, so the climb finds the player moved
// and gives up. Before the second balcony's cutscene (28) the ladder cannot be climbed; a full run never tries, since it
// only climbs at 28, where the base is the real map's.
test('the ladder leaves the copy for the surface before the second balcony too (stage 18)',
  { todo: 'SUSPECTED PRODUCTION BUG: the base-zone hook reopens a copy under the climb, so the ladder never climbs before stage 28' }, (t) => {
  const f = actor(t, 18, BIT.ENTERED | BIT.UNLOCKED | BIT.BALCONY_1, LADDER_FOOT), { p } = f;
  const area = enterCopy(f);
  assert.equal(click(p, ladderOf(area)), true); // Climb-up, handled in the player's part of the tick
  assert.equal(area.isDestroyed(), true, 'the copy ends with the climb');
  assert.deepEqual(at(p), LADDER_FOOT, 'the climb starts from the real map\'s ladder');
  AreaManager.process(p); PM.emitPlayerProcess({ player: p }); // the rest of that tick
  f.tick(4);
  assert.deepEqual(at(p), SURFACE, 'the player is on the surface');
  assert.equal(p.getArea(), null);
});

test('the ladder leaves the copy for the surface after the second balcony (stage 28)', (t) => {
  const f = actor(t, 26, BIT.ENTERED | BIT.UNLOCKED | BIT.BALCONY_1 | BIT.GATE_1 | BIT.GATE_2, LADDER_FOOT), { p } = f;
  const area = enterCopy(f);
  // The second balcony's cutscene has ended: the quest is at 28 and the player still stands in the copy.
  p.setAttribute(BITS, p.getAttribute(BITS) | BIT.BALCONY_2);
  p.setAttribute(STAGE, 28);
  assert.equal(click(p, ladderOf(area)), true);
  assert.equal(area.isDestroyed(), true);
  AreaManager.process(p); PM.emitPlayerProcess({ player: p });
  assert.equal(p.getArea(), null, 'no copy is opened at 28');
  f.tick(4);
  assert.deepEqual(at(p), SURFACE);
  assert.equal(p.getAttribute(STAGE), 28, 'the ladder moves nothing on');
});

// ---------------------------------------------------------------------------------------------------------------
// The mist gates: Doors.plugin.js's PASS_THROUGH_FAMILIES entries for GATE_290 and GATE_291
// ---------------------------------------------------------------------------------------------------------------

/** The gate's leaves as Doors swaps them: the closed gate, or the inviswall with dov_base_gate_open on the tile west. */
function gateState(id, [x, y]) {
  return { closed: Boolean(mapObject(id, x, y)), inviswall: Boolean(mapObject(INVISWALL, x, y)), open: Boolean(mapObject(GATE_OPEN_LEAF, x - 1, y)) };
}

test('Doors opens both mist gates as pass-through gates, from either side, once the quest leaves the toggle to it', (t) => {
  const gates = [[core.ObjectIdentifiers.GATE_290, GATE_1_TILE], [core.ObjectIdentifiers.GATE_291, GATE_2_TILE]];
  // On the real map (the base from 28 on), a player who took the mist to both gates.
  for (const [id, tile] of gates) {
    const [x, y] = tile;
    const gate = mapObject(id, x, y);
    assert.ok(gate, `gate ${id} stands on the real map at ${x},${y}`);
    for (const [from, to] of [[[x + 1, y], [x - 1, y]], [[x - 1, y], [x, y]]]) {
      const f = actor(t, 28, BIT.ENTERED | BIT.UNLOCKED | BIT.BALCONY_1 | BIT.BALCONY_2 | BIT.GATE_1 | BIT.GATE_2, from), { p } = f;
      const sounds = [];
      t.mock.method(p.getPacketSender(), 'sendSoundEffect', (...args) => { sounds.push(args[0]); return p.getPacketSender(); });
      assert.deepEqual(gateState(id, tile), { closed: true, inviswall: false, open: false });
      assert.equal(click(p, gate), true, 'Open is answered');
      assert.deepEqual(gateState(id, tile), { closed: false, inviswall: true, open: true },
        'recording ticks 1613, 1938: inviswall on the gate\'s tile, dov_base_gate_open on the tile west');
      assert.deepEqual(sounds, [71], 'sound 71, once');
      f.tick(1);
      assert.deepEqual(at(p).slice(0, 2), to, `from ${from} the opener walks across to ${to}`);
      f.tick(1);
      assert.deepEqual(gateState(id, tile), { closed: true, inviswall: false, open: false }, 'shut two ticks later');
      assert.deepEqual(at(p).slice(0, 2), to);
      assert.equal(p.getArea(), null, 'on the real map, as the base is from 28');
    }
  }
  // Without the mist (or the quest) the quest claims the toggle and the gate does not move.
  for (const [stage, bits] of [[0, 0], [18, BIT.ENTERED | BIT.UNLOCKED | BIT.BALCONY_1]]) {
    const [id, tile] = gates[0];
    const f = actor(t, stage, bits, [tile[0] + 1, tile[1]]), { p } = f;
    assert.equal(click(p, mapObject(id, tile[0], tile[1])), true);
    assert.deepEqual(gateState(id, tile), { closed: true, inviswall: false, open: false }, `stage ${stage}: the gate stays shut`);
    assert.equal(p.getMovementQueue().hasPendingWork(), false, 'and nobody is walked across');
  }
});

test('in the copy the first gate takes three bottles of mist, opens for its owner alone and lets them through', (t) => {
  const f = actor(t, 18, BIT.ENTERED | BIT.UNLOCKED | BIT.BALCONY_1, [GATE_1_TILE[0] + 1, GATE_1_TILE[1], 0]), { p } = f;
  const area = enterCopy(f);
  const [x, y] = GATE_1_TILE, I = core.ItemIdentifiers;
  const gate = area.getTemplateObjects(area.sourceTile(x, y, 0)).find(object => object.getId() === core.ObjectIdentifiers.GATE_290);
  assert.ok(gate);
  const own = () => area.getObjects().map(object => [object.getId(), ...src(area, object.getLocation()).slice(0, 2)]);
  const leaves = () => own().filter(([id]) => id === INVISWALL || id === GATE_OPEN_LEAF).sort((a, b) => a[0] - b[0]);
  // No mist: refused, nothing opens.
  assert.equal(click(p, gate), true);
  assert.deepEqual(leaves(), []);
  assert.equal(p.getAttribute(STAGE), 18);
  p.getPacketSender().sendInterfaceRemoval();
  // Three bottles: the mist is taken and Doors opens the copy's own gate.
  p.getInventory().adds(I.BOTTLE_OF_MIST, 3);
  assert.equal(click(p, gate), true);
  assert.equal(p.getAttribute(STAGE), 20);
  assert.equal(p.getInventory().getAmount(I.BOTTLE_OF_MIST), 0);
  assert.equal(p.getInventory().getAmount(I.BOTTLE), 3);
  assert.deepEqual(leaves(), [[INVISWALL, x, y], [GATE_OPEN_LEAF, x - 1, y]], 'the open leaves are the copy\'s own');
  assert.deepEqual(gateState(core.ObjectIdentifiers.GATE_290, GATE_1_TILE), { closed: true, inviswall: false, open: false }, 'the real map\'s gate is untouched');
  f.tick(1);
  assert.deepEqual(src(area, p.getLocation()).slice(0, 2), [x - 1, y], 'the opener walks through, east to west like the recording');
  assert.equal(baseOf(p), area);
  f.tick(1);
  assert.deepEqual(leaves(), [], 'and it shuts two ticks later');
});
