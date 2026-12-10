// Run after yarn build: node --test tests/hunter-net-traps.test.cjs
// Net traps on young trees: the closing, caught and failed loc covers both tiles from the south-west one, a catch
// plays 739 with the trapping sound at the net, Reset's timing, the dismantle sound's delay, no animation reset,
// and a collapsed trap's combined item on the net tile.
const assert = require('node:assert/strict');
const { before, afterEach, test } = require('node:test');
const path = require('node:path');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const C = require('../plugins/skills/hunter/Context.Hunter');
const SkillingTimer = require('../plugins/skills/SkillingTimer');
const { H } = C;
const Traps = require('../plugins/skills/hunter/Traps.Hunter');
const Runtime = require('../plugins/skills/hunter/Runtime.Hunter');
let core, index = 9300, areaSounds = [], objects = [], drops = [];
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PluginManager.getCoreApi();
  H.data = require('../plugins/skills/hunter/Data.Hunter').build(core);
  H.api = { emitCustomEvent() {} };
  // Isolate the map and the world's fan-out; the actor, inventory, locs, timers and trap logic are real.
  H.core = { ...core,
    MapObjects: { exists: object => objects.includes(object), getType: () => null }, RegionManager: { blocked: () => false },
    ObjectManager: { register(object) { objects.push(object); }, deregister(object) { objects = objects.filter(o => o !== object); } },
    ItemOnGroundManager: { registerLocation(_player, item, location) { drops.push([item.getId(), location]); }, deregister() {} },
    Sounds: { playAreaSound: options => areaSounds.push(options) },
    World: { ...core.World, getRemovedObjects: () => [], getNearbyNpcsForUpdate: () => [], getNearbyPlayersForUpdate: () => [] },
  };
});
afterEach(() => { H.traps.clear(); H.actions.clear(); H.players.clear(); H.reserved.clear(); H.hidden.clear();
  areaSounds = []; objects = []; drops = []; });

const loc = name => core.CacheDefinitions.getLocId(name);
const name = object => core.CacheDefinitions.getLocNames().get(object.getId());
const xy = at => [at.getX(), at.getY()];

function actor(t, level = 99) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(index++); p.setUsername('nettrap' + p.getIndex()); p.setRegistered(true);
  p.needsPlacement = false;
  p.getSkillManager().setCurrentLevels(core.Skill.HUNTER, level).setMaxLevel(core.Skill.HUNTER, level);
  const spam = [], sounds = [], animations = [], events = [], typed = [], messages = [];
  const sender = p.getPacketSender();
  t.mock.method(sender, 'sendMessage', text => { messages.push(String(text)); return sender; });
  t.mock.method(sender, 'sendTypedMessage', (type, text) => { typed.push([type, text]); if (type === core.ChatType.SPAM) { spam.push(text); events.push([H.tick, text]); } return sender; });
  t.mock.method(sender, 'sendSound', (id, _loops, delay) => { sounds.push([id, delay]); return sender; });
  t.mock.method(sender, 'sendObjectAnimation', () => { events.push([H.tick, 'loc_anim']); return sender; });
  t.mock.method(sender, 'sendClientScript', () => sender);
  t.mock.method(p, 'performAnimation', animation => { animations.push(animation.getId()); events.push([H.tick, `seq ${animation.getId()}`]); });
  return { p, spam, sounds, animations, events, typed, messages };
}

function tick() { H.tick++; SkillingTimer.step('hunter'); C.processActions(); Traps.process(); }

/** A young swamp tree at (x, y) facing `face`, with the player two tiles south; sets the trap and returns it. */
function setTrap(t, face, x = 3548, y = 3437, level = 99) {
  const f = actor(t, level);
  const tree = new core.GameObject(loc('hunting_sapling_up_swamp'), new core.Location(x, y, 0), 10, face, null);
  objects.push(tree);
  f.p.setLocation(new core.Location(x, y - 2, 0));
  f.p.getInventory().adds(core.ItemIdentifiers.NET_TRAP, 1);
  assert.equal(Traps.build({ player: f.p, object: tree, objectId: tree.getId() }), true);
  for (let i = 0; i < 3 && !H.traps.size; i++) tick();
  const trap = [...H.traps][0];
  assert.ok(trap, 'net trap stands');
  return { ...f, tree, trap };
}

function lizard(at) {
  return { getId: () => core.NpcIdentifiers.SWAMP_LIZARD, getLocation: () => at, getPrivateArea: () => null, isRegistered: () => true,
    isVisible: () => true, getHitpoints: () => 10, isDyingFunction: () => false, setVisible() {},
    getCombat: () => ({ getTarget: () => null, getAttacker: () => null, reset() {} }),
    getMovementQueue: () => ({ reset() {}, isMovementBlocked: () => false, setBlockMovement() {} }) };
}

/** Puts a swamp lizard on the net and lets the trap try for it; `success` picks the roll. */
function spring(t, trap, success) {
  const roll = t.mock.method(Math, 'random', () => success ? 0 : 0.9999);
  trap.npc = lizard(trap.location); trap.state = 'luring'; trap.luredAt = H.tick;
  H.reserved.set(trap.npc, trap);
  areaSounds = [];
  Traps.process();
  roll.mock.restore();
}

test('a set net trap keeps the set tree on its tile and the net beside it', t => {
  const { trap } = setTrap(t, 1);
  assert.deepEqual(trap.objects.map(o => [name(o), ...xy(o.getLocation())]),
    [['hunting_sapling_set_swamp', 3548, 3437], ['hunting_sapling_net_set_swamp', 3549, 3437]]);
});

test('a catch shows one catching loc on the south-west tile, then the full trap there', t => {
  // Face 1: the net is east of the tree, so the tree's tile is the south-west one.
  const { trap } = setTrap(t, 1);
  spring(t, trap, true);
  assert.deepEqual(trap.objects.map(o => [name(o), ...xy(o.getLocation())]), [['hunting_sapling_catching_green', 3548, 3437]]);
  assert.equal(objects.some(o => name(o) === 'hunting_sapling_set_swamp'), false, 'no set tree beside it');
  tick(); tick();
  assert.equal(trap.state, 'caught');
  assert.deepEqual(trap.objects.map(o => [name(o), ...xy(o.getLocation())]), [['hunting_sapling_full_green', 3548, 3437]]);
});

test('a miss on a west-facing net shows the failing loc, then the reset tree and net', t => {
  // Face 3: the net is west of the tree, so the net's tile is the south-west one.
  const { trap } = setTrap(t, 3, 1479, 3099, 29);
  spring(t, trap, false);
  assert.deepEqual(trap.objects.map(o => [name(o), ...xy(o.getLocation())]), [['hunting_sapling_failing_swamp', 1478, 3099]]);
  tick(); tick();
  assert.equal(trap.state, 'failed');
  assert.deepEqual(trap.objects.map(o => [name(o), ...xy(o.getLocation())]),
    [['hunting_sapling_up_reset_swamp', 1479, 3099], ['hunting_sapling_net_reset_swamp', 1478, 3099]]);
});

test('Dismantle on a failed net trap hands back one combined item (issues 6669 and 7612)', t => {
  const { p, trap, spam } = setTrap(t, 3, 1479, 3099, 29);
  spring(t, trap, false);
  tick(); tick();
  tick(); tick();
  assert.equal(H.traps.size, 1, 'the failed trap waits to be cleared');
  assert.equal(p.getInventory().contains(core.ItemIdentifiers.ROPE), false);
  assert.equal(Traps.dismantle({ player: p, object: trap.objects[0] }), true);
  tick(); tick(); tick();
  assert.equal(H.traps.size, 0);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.NET_TRAP), 1, 'combined trap back');
  assert.equal(p.getInventory().contains(core.ItemIdentifiers.ROPE), false, 'no unpacking into rope');
  assert.equal(p.getInventory().contains(core.ItemIdentifiers.SMALL_FISHING_NET), false, 'no unpacking into net');
  assert.deepEqual(spam.slice(1), ['You dismantle the trap.'], 'only the dismantle line, no catch');
  assert.deepEqual(drops, []);
});

test('Reset on a failed net trap sets the trap again from the same combined item (issues 6669 and 7612)', t => {
  const { p, trap } = setTrap(t, 3, 1479, 3099, 29);
  spring(t, trap, false);
  tick(); tick();
  assert.equal(Traps.reset({ player: p, object: trap.objects.at(-1) }), true);
  for (let i = 0; i < 12 && ![...H.traps].some(entry => entry !== trap && entry.state === 'idle'); i++) tick();
  const again = [...H.traps].find(entry => entry !== trap);
  assert.ok(again, 'a new trap stands');
  assert.equal(again.state, 'idle');
  assert.equal(p.getInventory().contains(core.ItemIdentifiers.NET_TRAP), false, 'item used by the new trap');
  assert.equal(p.getInventory().contains(core.ItemIdentifiers.ROPE), false, 'no rope created');
});

test('a failed net trap nobody clears collapses after its minute, leaving the combined item on the net tile', t => {
  const { trap, tree } = setTrap(t, 3, 1479, 3099, 29);
  spring(t, trap, false);
  tick(); tick();
  assert.equal(trap.expires - H.tick, 100);
  H.tick = trap.expires;
  Traps.process();
  assert.equal(H.traps.size, 0);
  assert.deepEqual(drops.map(([id, at]) => [id, ...xy(at)]),
    [[core.ItemIdentifiers.NET_TRAP, 1478, 3099]]);
  assert.deepEqual(objects, [tree], 'the young tree is back');
});

test('a catch plays 739 then 2652 at the net tile; a miss plays 2652 on the failing loc and the net tile', t => {
  const { trap } = setTrap(t, 3, 1479, 3099);
  spring(t, trap, true);
  assert.deepEqual(areaSounds.map(s => [s.soundId, s.x, s.y, s.radius]), [[739, 1478, 3099, 5], [2652, 1478, 3099, 5]]);
  H.traps.clear(); objects = [];
  const other = setTrap(t, 1, 3548, 3437, 29);
  spring(t, other.trap, false);
  // Net east of the tree: the failing loc stands on the tree's tile, so 2652 plays there and at the net.
  assert.deepEqual(areaSounds.map(s => [s.soundId, s.x, s.y]), [[2652, 3548, 3437], [2652, 3549, 3437]]);
  H.traps.clear(); objects = [];
  const west = setTrap(t, 3, 1479, 3099, 29);
  spring(t, west.trap, false);
  // Net west of the tree: the failing loc is on the net tile, and 2652 plays once.
  assert.deepEqual(areaSounds.map(s => [s.soundId, s.x, s.y]), [[2652, 1478, 3099]]);
});

test('Reset of a full net: setting loc 4 ticks after the dismantle, animation, sound and line a tick later, the trap a tick after', t => {
  const { p, trap, events } = setTrap(t, 1);
  spring(t, trap, true);
  tick(); tick();
  events.length = 0;
  areaSounds = [];
  const start = H.tick;
  const soundTicks = new Map();
  H.core.Sounds = { playAreaSound: options => { areaSounds.push(options); if (!soundTicks.has(options.soundId)) soundTicks.set(options.soundId, H.tick); } };
  t.after(() => { H.core.Sounds = { playAreaSound: options => areaSounds.push(options) }; });
  assert.equal(Traps.reset({ player: p, object: trap.objects[0] }), true);
  let setting = null, stood = null;
  for (let i = 1; i <= 10 && stood === null; i++) {
    tick();
    if (setting === null && objects.some(o => name(o) === 'hunting_sapling_setting_swamp')) setting = H.tick;
    if ([...H.traps].some(entry => entry !== trap && entry.state === 'idle')) stood = H.tick;
  }
  const at = text => events.find(([, entry]) => entry === text)?.[0];
  const dismantled = at('You dismantle the trap.');
  assert.equal(dismantled - start, 2);
  assert.equal(setting - dismantled, 4, 'setting loc');
  assert.equal(at('You begin setting up a trap.') - dismantled, 5, 'set-up line');
  assert.equal(at('seq 5215') - dismantled, 5, 'set-up animation');
  assert.equal(at('loc_anim') - dismantled, 5, 'setting loc animation');
  assert.equal(soundTicks.get(2644) - dismantled, 5, 'set-up sound');
  assert.equal(stood - dismantled, 6, 'set trap');
});

test("the dismantle sound is 25 cycles late only on a full net trap", t => {
  const { p, trap, sounds } = setTrap(t, 1);
  Traps.dismantle({ player: p, object: trap.objects.at(-1) });
  assert.deepEqual(sounds.filter(([id]) => id === 2632), [[2632, 0]]);
  tick(); tick();
  H.traps.clear(); objects = [];
  const other = setTrap(t, 1);
  spring(t, other.trap, true);
  tick(); tick();
  Traps.check({ player: other.p, object: other.trap.objects[0] });
  assert.deepEqual(other.sounds.filter(([id]) => id === 2632), [[2632, 25]]);
});

test('setting up and dismantling a net trap end without an animation reset', t => {
  const { p, trap, animations } = setTrap(t, 1);
  assert.deepEqual(animations, [5215]);
  Traps.dismantle({ player: p, object: trap.objects.at(-1) });
  tick(); tick(); tick();
  assert.equal(H.traps.size, 0);
  assert.deepEqual(animations, [5215, 5207]);
});

test("a collapsed net trap leaves its combined item on the net tile", t => {
  const { trap, tree } = setTrap(t, 1);
  H.tick = trap.expires;
  Traps.process();
  assert.deepEqual(drops.map(([id, at]) => [id, ...xy(at)]),
    [[core.ItemIdentifiers.NET_TRAP, 3549, 3437]]);
  assert.deepEqual(objects, [tree], 'the young tree is back');
});


function itemTree(t, level = 99, colour = 'swamp') {
  const f = actor(t, level);
  const tree = new core.GameObject(loc(`hunting_sapling_up_${colour}`), new core.Location(3548, 3437, 0), 10, 1, null);
  objects.push(tree);
  f.p.setLocation(new core.Location(3548, 3438, 0));
  return { ...f, tree };
}

function useNet(f, itemId = core.ItemIdentifiers.NET_TRAP) {
  const event = { player: f.p, itemId, object: f.tree, objectId: f.tree.getId(), handled: false };
  Runtime.objectUse(event);
  return event;
}

test('the net trap item sets a young tree through the existing item-on-object dispatcher', t => {
  const f = itemTree(t);
  const I = core.ItemIdentifiers;
  f.p.getInventory().adds(I.NET_TRAP, 2);
  const event = useNet(f);
  assert.equal(f.p.getInventory().getAmount(I.NET_TRAP), 2, 'not consumed until the setup commits');
  for (let i = 0; i < 4; i++) tick();
  assert.equal(H.traps.size, 1, 'net item reached the normal setup producer');
  assert.equal(event.handled, true);
  assert.equal(f.p.getInventory().getAmount(I.NET_TRAP), 1, 'exactly one from the stack');
  assert.equal(f.p.getInventory().contains(I.ROPE), false);
  const trap = [...H.traps][0];
  Traps.dismantle({ player: f.p, object: trap.objects[0] });
  for (let i = 0; i < 3; i++) tick();
  assert.equal(f.p.getInventory().getAmount(I.NET_TRAP), 2, 'the same reusable item returns');
});

test('net item setup supports all five saplings and preserves level requirements', t => {
  const I = core.ItemIdentifiers;
  for (const [colour, level] of [['swamp', 29], ['orange', 47], ['red', 59], ['black', 67], ['mountain', 79]]) {
    const f = itemTree(t, level - 1, colour);
    f.p.getInventory().adds(I.NET_TRAP, 1);
    useNet(f); for (let i = 0; i < 4; i++) tick();
    assert.equal(H.traps.size, 0, `${colour}: below level`);
    assert.equal(f.p.getInventory().getAmount(I.NET_TRAP), 1);
    f.p.getSkillManager().setCurrentLevels(core.Skill.HUNTER, level).setMaxLevel(core.Skill.HUNTER, level);
    useNet(f); for (let i = 0; i < 4; i++) tick();
    const trap = [...H.traps][0]; assert.ok(trap, `${colour}: at level`);
    Traps.cleanup({ player: f.p });
    assert.equal(drops.at(-1)[0], I.NET_TRAP, 'cleanup returns the combined item');
    assert.equal(H.traps.size, 0);
    objects = [];
  }
});

test('net item setup refuses wrong items, missing materials, stale trees and cancelled actions without consuming', t => {
  const I = core.ItemIdentifiers;
  const f = itemTree(t);
  f.p.getInventory().adds(I.NET_TRAP, 2);
  assert.equal(useNet(f, I.NET_TRAP_2).handled, false, 'placeholder is not a usable trap');
  assert.equal(H.actions.size, 0);
  useNet(f);
  f.p.setLocation(f.p.getLocation().clone().add(1, 0));
  tick(); tick();
  assert.equal(H.traps.size, 0);
  assert.equal(f.p.getInventory().getAmount(I.NET_TRAP), 2, 'moving cancels before debit');
  objects = []; useNet(f);
  for (let i = 0; i < 4; i++) tick();
  assert.equal(H.traps.size, 0, 'stale tree fails the commit recheck');
  assert.equal(f.p.getInventory().getAmount(I.NET_TRAP), 2);
  f.p.getInventory().deleteNumber(I.NET_TRAP, 2);
  objects.push(f.tree);
  Traps.build({ player: f.p, object: f.tree, objectId: f.tree.getId() });
  for (let i = 0; i < 4; i++) tick();
  assert.equal(H.traps.size, 0, 'no net or component pair means no setup');
});

test('repeated net use cannot duplicate setup and another owner cannot retrieve it', t => {
  const I = core.ItemIdentifiers;
  const f = itemTree(t);
  f.p.getInventory().adds(I.NET_TRAP, 3);
  useNet(f); useNet(f);
  for (let i = 0; i < 4; i++) tick();
  assert.equal(H.traps.size, 1);
  assert.equal(f.p.getInventory().getAmount(I.NET_TRAP), 2);
  const trap = [...H.traps][0];
  const other = actor(t); other.p.setLocation(f.p.getLocation());
  Traps.dismantle({ player: other.p, object: trap.objects[0] });
  for (let i = 0; i < 4; i++) tick();
  assert.equal(H.traps.size, 1);
  assert.equal(other.p.getInventory().getAmount(I.NET_TRAP), 0);
});

test('combining rope and small net in either order requires 29 Hunter, keeps inputs on refusal and gives no XP', t => {
  const I = core.ItemIdentifiers;
  for (const reverse of [false, true]) {
    const f = actor(t, 28); const inv = f.p.getInventory();
    inv.adds(I.ROPE, 1).adds(I.SMALL_FISHING_NET, 1);
    const event = { player: f.p, usedItemId: reverse ? I.ROPE : I.SMALL_FISHING_NET,
      usedWithItemId: reverse ? I.SMALL_FISHING_NET : I.ROPE, handled: false };
    Runtime.itemUse({ ...event, handled: false });
    assert.equal(inv.getAmount(I.ROPE), 1); assert.equal(inv.getAmount(I.NET_TRAP), 0);
    f.p.getSkillManager().setCurrentLevels(core.Skill.HUNTER, 29).setMaxLevel(core.Skill.HUNTER, 29);
    const xp = f.p.getSkillManager().getExperience(core.Skill.HUNTER);
    Runtime.itemUse({ ...event, handled: false });
    assert.equal(inv.getAmount(I.NET_TRAP), 1); assert.equal(inv.getAmount(I.ROPE), 0); assert.equal(inv.getAmount(I.SMALL_FISHING_NET), 0);
    assert.equal(f.p.getSkillManager().getExperience(core.Skill.HUNTER), xp);
    Runtime.itemUse({ ...event, handled: false });
    assert.equal(inv.getAmount(I.NET_TRAP), 1, 'replayed action with no components gives nothing');
  }
});

test('a full bag refuses retrieval without losing the trap, and an existing stack accepts it', t => {
  const I = core.ItemIdentifiers;
  for (const stack of [1, 2]) {
    const f = itemTree(t); const inv = f.p.getInventory();
    inv.adds(I.NET_TRAP, stack); useNet(f);
    for (let i = 0; i < 4; i++) tick();
    const trap = [...H.traps][0]; assert.ok(trap);
    inv.adds(I.LOBSTER, stack === 1 ? 28 : 27);
    assert.equal(inv.isFull(), true);
    Traps.dismantle({ player: f.p, object: trap.objects[0] });
    for (let i = 0; i < 3; i++) tick();
    if (stack === 1) {
      assert.equal(H.traps.size, 1); assert.equal(inv.getAmount(I.NET_TRAP), 0);
      inv.deleteNumber(I.LOBSTER, 1);
      Traps.dismantle({ player: f.p, object: trap.objects[0] });
      for (let i = 0; i < 3; i++) tick();
    }
    assert.equal(H.traps.size, 0);
    assert.equal(inv.getAmount(I.NET_TRAP), stack);
    objects = [];
  }
});

test('net-item traps keep the existing level count limit and return the item on private-area departure', t => {
  const I = core.ItemIdentifiers;
  const f = itemTree(t, 29); f.p.getInventory().adds(I.NET_TRAP, 3);
  for (let i = 0; i < 3; i++) {
    const tree = new core.GameObject(loc('hunting_sapling_up_swamp'), new core.Location(3547 + i, 3437, 0), 10, 1, null);
    objects.push(tree); useNet({ ...f, tree });
    for (let n = 0; n < 4; n++) tick();
  }
  assert.equal(H.traps.size, 2, 'level 29 permits two traps');
  assert.equal(f.p.getInventory().getAmount(I.NET_TRAP), 1, 'rejected third setup keeps its item');
  t.mock.method(f.p, 'getPrivateArea', () => ({}));
  Traps.process();
  assert.equal(H.traps.size, 0);
  assert.equal(f.p.getInventory().getAmount(I.NET_TRAP), 3, 'both inaccessible traps recovered');
});

test('combining in a full bag uses the freed component slots and never unpacks a net trap', t => {
  const f = actor(t, 29); const I = core.ItemIdentifiers; const inv = f.p.getInventory();
  inv.adds(I.ROPE, 1).adds(I.SMALL_FISHING_NET, 1).adds(I.LOBSTER, 26);
  assert.equal(inv.isFull(), true);
  Runtime.itemUse({ player: f.p, usedItemId: I.ROPE, usedWithItemId: I.SMALL_FISHING_NET });
  assert.equal(inv.getAmount(I.NET_TRAP), 1); assert.equal(inv.getAmount(I.LOBSTER), 26);
  assert.equal(inv.getAmount(I.ROPE), 0); assert.equal(inv.getAmount(I.SMALL_FISHING_NET), 0);
  const unpack = { player: f.p, usedItemId: I.NET_TRAP, usedWithItemId: I.KNIFE, handled: false };
  Runtime.itemUse(unpack);
  assert.equal(unpack.handled, false); assert.equal(inv.getAmount(I.NET_TRAP), 1);
});


// PR7661 feedback: the October2026 item replaced, rather than supplemented, component setup.
test('feedback7661: separate rope and net cannot Set-trap or mint a combined item', t => {
  const f = itemTree(t, 29), I = core.ItemIdentifiers, inv = f.p.getInventory();
  inv.adds(I.ROPE, 1).adds(I.SMALL_FISHING_NET, 1);
  assert.equal(Traps.build({ player: f.p, object: f.tree, objectId: f.tree.getId() }), true);
  for (let i = 0; i < 5; i++) tick();
  assert.equal(H.traps.size, 0, 'components cannot skip the new-item combine step');
  assert.equal(inv.getAmount(I.ROPE), 1); assert.equal(inv.getAmount(I.SMALL_FISHING_NET), 1);
  assert.equal(inv.getAmount(I.NET_TRAP), 0);
  for (const input of [I.ROPE, I.SMALL_FISHING_NET]) {
    assert.equal(useNet(f, input).handled, false, 'a component item-on-tree is not a Net trap');
    for (let i = 0; i < 4; i++) tick();
    assert.equal(H.traps.size, 0);
  }
});

for (const reverse of [false, true]) test(`feedback7661: free-to-play combine refuses both levels before debit (${reverse ? 'net-on-rope' : 'rope-on-net'})`, t => {
  const I = core.ItemIdentifiers;
  assert.equal(core.CacheDefinitions.getItem(I.NET_TRAP).isMembers, true, 'the output is the real members item');
  t.mock.method(core.WorldDefinition, 'isMembersWorld', () => false);
  for (const hunter of [29, 28]) {
    const f = actor(t, hunter), inv = f.p.getInventory();
    inv.adds(I.ROPE, 1).adds(I.SMALL_FISHING_NET, 1);
    const before = f.p.getSkillManager().getExperience(core.Skill.HUNTER);
    const event = { player: f.p, usedItemId: reverse ? I.SMALL_FISHING_NET : I.ROPE,
      usedWithItemId: reverse ? I.ROPE : I.SMALL_FISHING_NET, handled: false };
    Runtime.itemUse(event);
    assert.equal(event.handled, true);
    assert.equal(inv.getAmount(I.NET_TRAP), 0, 'free-to-play cannot produce the members item');
    assert.equal(inv.getAmount(I.ROPE), 1); assert.equal(inv.getAmount(I.SMALL_FISHING_NET), 1);
    assert.equal(f.p.getSkillManager().getExperience(core.Skill.HUNTER), before);
    assert.ok(f.typed.some(([type, text]) => type === 4 && text === "To use this item please login to a members' server."));
    assert.equal(f.messages.some(text => /level 29 Hunter/.test(text)), false, 'membership refusal precedes the level check');
  }
});
