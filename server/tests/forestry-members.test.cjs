// Run after `yarn build`: node --test tests/forestry-members.test.cjs
//
// Forestry's members events against the rsprox recordings (and the Wiki for rewards): Pheasant
// Control, Poachers and the Enchantment Ritual.
const assert = require('node:assert/strict');
const { test, before, beforeEach } = require('node:test');

const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { RegionManager } = require('../dist/game/collision/RegionManager');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { TaskManager } = require('../dist/game/task/TaskManager');
const { Location } = require('../dist/game/model/Location');

let Spawns, Pheasant, Poachers, Ritual, Common, hooks, core;

before(() => {
  CachePipeline.initialize();
  RegionManager.init();
  core = PluginManager.getCoreApi();
  hooks = { objects: new Map(), npcs: new Map(), prompts: [] };
  const api = {
    core,
    persistAttribute() {},
    onNpcDialogueVariant() {},
    onNpcDialogueCondition() {},
    onItemOnNpc() {},
    onObjectInteraction: (name, actions) => { if (typeof name !== 'function') for (const [op, fn] of Object.entries(actions)) hooks.objects.set(`${name}:${op}`, fn); },
    onNpcInteraction: (name, actions) => { if (typeof name !== 'function') for (const [op, fn] of Object.entries(actions)) hooks.npcs.set(`${name}:${op}`, fn); },
    onCustomEvent() {},
    onPlayerLogout() {},
    onItemAction() {},
    onPlayerLogin() {},
    emitCustomEvent(name, payload) { forestryEvents.push([name, payload]); },
    sendMultiChatboxPrompt: (player, title, ...args) => hooks.prompts.push(args),
  };
  const Woodcutting = require('../plugins/skills/Woodcutting.plugin');
  Woodcutting.isWoodcuttingActive = () => false;
  Woodcutting.stopWoodcutting = () => {};
  require('../plugins/minigames/Forestry.plugin').register(api);
  require('../plugins/minigames/ForestryMembers.plugin').register(api);
  Spawns = require('../plugins/minigames/forestry/Spawns.Forestry');
  Pheasant = require('../plugins/minigames/forestry/Pheasant.Forestry');
  Poachers = require('../plugins/minigames/forestry/Poachers.Forestry');
  Ritual = require('../plugins/minigames/forestry/Ritual.Forestry');
  Common = require('../plugins/minigames/forestry/Common.Forestry');
});

let random;
beforeEach(() => {
  random = Math.random;
  ticks(260);
  for (const event of [...Spawns.active]) Spawns.active.delete(event);
  Spawns.quiet.length = 0;
  hooks.prompts.length = 0;
});

function container() {
  const slots = [];
  return {
    slots,
    add(item) { const slot = slots.find((s) => s.id === item.getId()); if (slot) slot.amount += item.getAmount(); else slots.push({ id: item.getId(), amount: item.getAmount() }); },
    delete(id, amount = 1) { const slot = slots.find((s) => s.id === id && s.amount > 0); if (slot) slot.amount -= amount; },
    contains: (id) => slots.some((s) => s.id === id && s.amount > 0),
    getAmount: (id) => slots.filter((s) => s.id === id).reduce((sum, s) => sum + s.amount, 0),
    getFreeSlots: () => 20,
    getAddableAmount: (item) => item.getAmount(),
    full() {},
  };
}

let index = 0;
function fakePlayer({ at = new Location(3085, 3233, 0), level = 70 } = {}) {
  const id = ++index;
  const timers = new Map();
  const attributes = new Map();
  const p = {
    location: at, messages: [], spam: [], sounds: [], anims: [], xp: {}, chats: [], graphics: [], inventory: container(),
    getIndex: () => id, getUsername: () => `Tester${id}`, getDisplayName: () => `Tester${id}`, isPlayer: () => true, isRegistered: () => true,
    getLocation: () => p.location,
    getAttribute: (key) => attributes.get(key), setAttribute: (key, value) => attributes.set(key, value),
    getInventory: () => p.inventory,
    getEquipment: () => ({ contains: () => false }),
    sendMessage: (m) => p.messages.push(m),
    performAnimation: (a) => p.anims.push(a.getId()),
    performGraphic: (g) => p.graphics.push(g.getId()),
    setPositionToFace() {},
    getMovementQueue: () => ({ reset() {} }),
    getTimers: () => ({ registers: (key, ticks) => timers.set(key, ticks), has: (key) => (timers.get(key) ?? 0) > 0 }),
    unstun: () => timers.clear(),
    getSkillManager: () => ({
      addExperience: (skill, amount) => { const n = String(skill.getName?.() ?? skill); p.xp[n] = (p.xp[n] ?? 0) + amount; },
      getCurrentLevel: () => level, getMaxLevel: () => level,
    }),
    getDialogueManager: () => ({ startDialogues: (chain) => p.chats.push(chain), reset() {} }),
    getPacketSender() {
      const sender = {
        sendTypedMessage: (type, text) => { p.spam.push(text); return sender; },
        sendSoundEffect: (id) => { p.sounds.push(id); return sender; },
        sendAreaSound: () => sender, sendGraphic: () => sender, sendObjectAnimation: () => sender,
      };
      return sender;
    },
  };
  return p;
}

function ticks(count) {
  for (let i = 0; i < count; i++) TaskManager.process();
}

const WILLOW = { id: 10833, x: 3083, y: 3237 };
function startEvent(kind, players) {
  const object = new core.GameObject(WILLOW.id, new Location(WILLOW.x, WILLOW.y, 0), 10, 0, null);
  return Spawns.spawn({ object, location: object.getLocation().clone(), name: 'Willow tree', size: 2 }, players, kind);
}

const bark = (p) => p.inventory.getAmount(28134);
const xp = (p, skill) => p.xp[skill] ?? p.xp[skill.toUpperCase()] ?? 0;
const lines = (chain) => [...chain.dialogues.values()].map((d) => d.text).filter(Boolean);

// ------------------------------------------------------------------ pheasant control

function retrieve(player, nest) {
  return hooks.objects.get('Pheasant Nest:Retrieve-egg')({ player, object: nest.object });
}

const forestryEvents = [];

test('pheasants: the forester, three birds on four nests; the egg the tick after the reach, one at a time', () => {
  const p = fakePlayer();
  const event = startEvent('pheasant', [p]);
  assert.equal(event.forester.getId(), 12536);
  assert.equal(event.nests.length, 4);
  assert.equal(event.pheasants.length, 3);
  assert.equal(event.nests.filter((n) => n.occupied).length, 3);
  const empty = event.nests.find((n) => !n.occupied);
  assert.equal(empty.object.getId(), 49937);
  Math.random = () => 0.9;
  retrieve(p, empty);
  assert.deepEqual(p.anims.slice(-1), [827]);
  assert.equal(p.inventory.getAmount(28661), 0, 'the reach first');
  ticks(1);
  Math.random = random;
  assert.equal(p.inventory.getAmount(28661), 1);
  assert.equal(p.spam.at(-1), 'You collect a pheasant egg.');
  assert.deepEqual(p.sounds, [7542]);
  retrieve(p, empty);
  assert.equal(p.messages.at(-1), 'You should hand in the egg you have before collecting another.');
});

test('taking from an occupied nest gives its egg and is not itself an immediate stun (1104 tick 7445)', () => {
  const p = fakePlayer();
  const event = startEvent('pheasant', [p]);
  const occupied = event.nests.find((n) => n.occupied);
  retrieve(p, occupied);
  ticks(1);
  assert.equal(p.inventory.getAmount(28661), 1);
  assert.equal(p.messages.length, 0, 'no attack from the retrieve');
  assert.deepEqual(p.sounds, [7542]);
  assert.deepEqual(p.anims, [827]);
});

test('a landing pheasant attacks 3 ticks later, only players still next to the nest; the occupied form waits with it', (t) => {
  const p = fakePlayer();
  const q = fakePlayer();
  // Beside the nests in x/y but a floor up: the landing must not reach across planes.
  const above = fakePlayer();
  const event = startEvent('pheasant', [p, q, above]);
  t.mock.method(core.World, 'getPlayers', () => [p, q, above]);

  const empty = event.nests.find((n) => !n.occupied);
  p.location = new Location(empty.at.getX() + 1, empty.at.getY(), 0);
  q.location = new Location(empty.at.getX() + 1, empty.at.getY(), 0);
  above.location = new Location(empty.at.getX() + 1, empty.at.getY(), 1);
  ticks(1); // first flight, on the event tick
  assert.equal(empty.incoming, true);
  ticks(5); // land
  assert.equal(empty.incoming, false);
  assert.equal(empty.occupied, false, 'the occupied form comes at land + 3');
  assert.equal(p.messages.length, 0, 'nothing on the landing tick');
  ticks(2); // land + 2
  assert.equal(p.messages.length, 0);
  q.location = new Location(empty.at.getX() + 3, empty.at.getY(), 0);
  ticks(1); // land + 3
  assert.equal(empty.occupied, true);
  assert.equal(p.messages.at(-1), "The nest's inhabitant attacks you.");
  assert.deepEqual(p.anims.slice(-1), [397], 'the player block animation');
  assert.deepEqual(p.graphics, [245]);
  assert.deepEqual(p.sounds, [7532, 2727, 2727], 'no egg: bird sound then the two stun sounds');
  ticks(1);
  assert.equal(p.spam.at(-1), "You've been stunned!");
  assert.equal(q.messages.length, 0, 'moved away before the attack');
  assert.equal(above.messages.length, 0, 'a player on another plane is not stunned');
});

test('a player who steps next to the nest on the landing tick is attacked 3 ticks later', (t) => {
  const p = fakePlayer();
  const event = startEvent('pheasant', [p]);
  t.mock.method(core.World, 'getPlayers', () => [p]);
  const empty = event.nests.find((n) => !n.occupied);
  p.location = new Location(empty.at.getX() + 3, empty.at.getY(), 0);
  ticks(1); // launch
  ticks(5); // land
  p.location = new Location(empty.at.getX() + 1, empty.at.getY(), 0);
  ticks(3); // land + 3
  assert.equal(p.messages.at(-1), "The nest's inhabitant attacks you.");
});

test('a pheasant flies every 20 ticks: first a tick in, land 5 later, occupied 3 after', (t) => {
  const p = fakePlayer();
  const event = startEvent('pheasant', [p]);
  t.mock.method(core.World, 'getPlayers', () => [p]);
  const empty = event.nests.find((n) => !n.occupied);
  p.location = new Location(empty.at.getX() + 1, empty.at.getY(), 0);

  ticks(1);
  assert.equal(empty.incoming, true, 'the first flight starts a tick in');
  ticks(5);
  assert.equal(empty.incoming, false);
  assert.equal(empty.occupied, false, 'landed, not occupied yet');
  ticks(3);
  assert.equal(empty.occupied, true);
  assert.equal(p.messages.at(-1), "The nest's inhabitant attacks you.");
  ticks(12); // elapsed 21: the next launch is 20 after the first
  assert.ok(event.nests.some((n) => n.incoming), 'the next flight starts at +20');
});

test('a golden pheasant egg rolls once per retrieved egg and is recorded in the collection log', () => {
  const p = fakePlayer();
  const event = startEvent('pheasant', [p]);
  const empty = event.nests.find((n) => !n.occupied);
  Math.random = () => 0; // feather and the 1/1,500 golden egg
  retrieve(p, empty);
  ticks(1);
  assert.equal(p.inventory.getAmount(28663), 1);
  assert.equal(p.messages.at(-1), '<col=ef1020>You feel a connection to the pheasants as if one wishes to travel with you...</col>');
  assert.ok(forestryEvents.some(([name, e]) => name === 'collection-log:obtain' && e.itemId === 28663), 'collection log');
  assert.equal(p.getAttribute('forestry:pheasant-golden-roll'), true, 'the one roll for this egg is spent');
  Math.random = random;
});

test('a golden pheasant egg roll stays spent until an egg is handed in', () => {
  const p = fakePlayer();
  const event = startEvent('pheasant', [p]);
  Math.random = () => 0;
  retrieve(p, event.nests.find((n) => !n.occupied));
  ticks(1);
  assert.equal(p.inventory.getAmount(28663), 1);
  p.inventory.delete(28661, 1); // the player destroys the regular egg, as the Wiki warns
  const occupied = event.nests.find((n) => n.occupied);
  retrieve(p, occupied);
  ticks(1);
  assert.equal(p.inventory.getAmount(28663), 1, 'no second roll');
  hooks.npcs.get('Freaky Forester:Talk-to')({ player: p, npc: event.forester });
  retrieve(p, occupied);
  ticks(1);
  assert.equal(p.getAttribute('forestry:pheasant-golden-roll'), true);
  assert.equal(p.inventory.getAmount(28663), 2, 'a roll after the hand-in');
  event.handedIn?.clear();
  Math.random = random;
});

test('Common.give drops a reward under the player when the pack is full and still records it', (t) => {
  const p = fakePlayer();
  p.inventory.getAddableAmount = () => 0;
  let dropped = null;
  t.mock.method(core.ItemOnGroundManager, 'registerLocation', (_player, item) => { dropped = item; });
  assert.equal(Common.give(p, 28663, 1), 1);
  assert.equal(dropped?.getId(), 28663);
  assert.ok(forestryEvents.some(([name, e]) => name === 'collection-log:obtain' && e.itemId === 28663), 'collection log either way');
});

test('taking an egg as the pheasant comes down is allowed; the attack follows the landing', (t) => {
  const p = fakePlayer();
  const event = startEvent('pheasant', [p]);
  t.mock.method(core.World, 'getPlayers', () => [p]);
  const empty = event.nests.find((n) => !n.occupied);
  p.location = new Location(empty.at.getX() + 1, empty.at.getY(), 0);
  ticks(1); // launch
  retrieve(p, empty);
  ticks(1);
  assert.equal(p.inventory.getAmount(28661), 1, 'the egg comes while the bird is in the air');
  assert.ok(!p.messages.some((line) => line.includes("attacks you")), 'not attacked while the bird is airborne');
  ticks(4); // land
  assert.equal(p.inventory.getAmount(28661), 1);
  ticks(3); // land + 3
  assert.equal(p.messages.at(-1), "The nest's inhabitant attacks you, causing you to drop all your pheasant eggs.");
  assert.equal(p.inventory.getAmount(28661), 0);
  assert.deepEqual(p.sounds.slice(-2), [2727, 2727], 'with an egg there is no 7532');
});

test('the hand-in pays bark and XP; ineligible pays 1 XP; the end at 200 ticks', () => {
  const p = fakePlayer({ level: 80 });
  const late = fakePlayer();
  const event = startEvent('pheasant', [p]);
  for (const player of [p, late]) {
    player.inventory.add(new core.Item(28661, 1));
    event.eggTakers.add(player);
    hooks.npcs.get('Freaky Forester:Talk-to')({ player, npc: event.forester });
    assert.deepEqual(lines(player.chats.at(-1)), ['I have an egg for you.']);
    assert.equal(player.inventory.getAmount(28661), 0);
  }
  assert.ok(bark(p) === 8 || bark(p) === 9);
  assert.ok(xp(p, 'Woodcutting') >= 80 && xp(p, 'Woodcutting') <= 96);
  assert.equal(xp(p, 'Thieving'), 40);
  assert.equal(bark(late), 0);
  assert.equal(xp(late, 'Woodcutting'), 1);
  const completed = () => forestryEvents.filter(([name, e]) => name === 'forestry:event-completed' && e.event === 'pheasant').map(([, e]) => e.player);
  assert.deepEqual(completed(), [], 'not on the hand-in');

  hooks.npcs.get('Freaky Forester:Talk-to')({ player: p, npc: event.forester });
  assert.deepEqual(lines(p.chats.at(-1)), ["Hello, what's going on?", `Hey, ${p.getUsername()}, can you help me with some pheasants?`]);
  ticks(199);
  assert.equal(Pheasant.events.has(event), true);
  ticks(1);
  assert.equal(Pheasant.events.has(event), false);
  assert.equal(Spawns.active.has(event), false);
  // forestry:event-completed at the end, for the eligible player who handed in (a league's pheasant task).
  assert.deepEqual(completed(), [p]);
});

// ------------------------------------------------------------------ poachers

const disarm = (player, trap) => hooks.npcs.get('<col=00ffff>Fox trap</col>:Disarm')({ player, npc: trap.npc });

/** Records the area sounds and tile graphics the units send (fake players aren't in the World). */
function recordEffects() {
  const Common = require('../plugins/minigames/forestry/Common.Forestry');
  const { areaSound, tileGraphic } = Common;
  const log = { area: [], tile: [] };
  Common.areaSound = (at, id, radius = 10, delay = 0) => log.area.push({ at: at.clone(), id, radius, delay });
  Common.tileGraphic = (at, id) => log.tile.push({ at: at.clone(), id });
  log.restore = () => Object.assign(Common, { areaSound, tileGraphic });
  return log;
}

/** The fox walks onto the trap (npcs don't move in this harness). */
const foxOnto = (event, trap) => event.fox.setLocation(trap.at.clone());

test('poachers: spawn sounds; a trap 2 ticks after the arm seq, on the poacher\'s tile, with map_anim 2343 and sound 2386', () => {
  const effects = recordEffects();
  try {
    const p = fakePlayer({ level: 70 });
    Math.random = () => 0;
    const event = startEvent('poachers', [p]);
    Math.random = random;
    assert.equal(event.fox.getId(), 12559);
    assert.deepEqual(event.poachers.map((n) => n.getId()), [12553, 12554, 12555]);
    assert.deepEqual(effects.area.filter((s) => s.at.equals(event.fox.getLocation())).map((s) => [s.id, s.radius]), [[1930, 5], [7530, 5]]);
    for (const npc of event.poachers) {
      assert.deepEqual(effects.area.filter((s) => s.at.equals(npc.getLocation())).map((s) => [s.id, s.delay]), [[1930, 0], [7540, 25]]);
    }
    ticks(4);
    assert.equal(event.set, 1, 'the first trap is armed 4-8 ticks in');
    assert.equal(event.poachers.filter((npc) => npc.getAnimation().getId() === 10554).length, 1, 'with the arm seq');
    assert.equal(event.traps.size, 0, 'not yet down');
    ticks(1);
    assert.equal(event.traps.size, 0);
    ticks(1);
    assert.equal(event.traps.size, 1);
    const [trap] = event.traps;
    assert.ok(event.poachers.some((npc) => npc.getLocation().equals(trap.at)), "on a poacher's tile");
    assert.deepEqual(effects.tile.filter((g) => g.at.equals(trap.at)).map((g) => g.id), [2343]);
    assert.deepEqual(effects.area.filter((s) => s.at.equals(trap.at) && s.id === 2386).map((s) => s.radius), [7]);
  } finally {
    effects.restore();
  }
});

test('Disarm takes 9 ticks: synth 2387 at the start and end, the trap seq and a complaint a tick before, the end line as spam', () => {
  const p = fakePlayer({ level: 70 });
  Math.random = () => 0;
  const event = startEvent('poachers', [p]);
  ticks(6);
  Math.random = random;
  const [trap] = event.traps;
  disarm(p, trap);
  assert.equal(p.spam.at(-1), 'You start disarming the trap...');
  assert.equal(p.anims.at(-1), 10551);
  assert.deepEqual(p.sounds, [2387]);
  foxOnto(event, trap);
  ticks(7);
  assert.equal(event.traps.has(trap), true, "the fox on it doesn't spring it while it's disarmed");
  ticks(1);
  assert.equal(trap.npc.getAnimation().getId(), 10557);
  assert.ok(['Oi, leave those traps alone!', "Hey, don't touch that!", "Hey, you're not a fox!"].some((line) => event.poachers.some((npc) => npc.getForcedChat() === line)), 'a poacher grumbles');
  assert.equal(event.traps.has(trap), true);
  assert.equal(p.spam.includes('You successfully disarm the trap.'), false);
  ticks(1);
  assert.equal(event.traps.has(trap), false);
  assert.equal(p.spam.at(-1), 'You successfully disarm the trap.');
  assert.equal(p.messages.includes('You successfully disarm the trap.'), false, 'spam, not a game message');
  assert.equal(p.anims.at(-1), 10552);
  assert.deepEqual(p.sounds, [2387, 2387]);
  ticks(1);
  assert.equal(bark(p), 11);
  assert.equal(xp(p, 'Woodcutting'), 105);
  assert.equal(xp(p, 'Hunter'), 35);
});

test('several players can disarm the same trap; the first to finish removes it', () => {
  const p = fakePlayer({ level: 70 });
  const q = fakePlayer({ level: 70 });
  Math.random = () => 0;
  const event = startEvent('poachers', [p, q]);
  ticks(6);
  Math.random = random;
  const [trap] = event.traps;
  disarm(p, trap);
  disarm(q, trap);
  assert.equal(p.spam.at(-1), 'You start disarming the trap...');
  assert.equal(q.spam.at(-1), 'You start disarming the trap...', 'the second player is not refused');
  assert.equal(trap.disarmers.size, 2);
  ticks(9);
  assert.equal(event.traps.has(trap), false);
  ticks(1);
  assert.equal(bark(p), 11);
  assert.equal(bark(q), 0, 'the trap is gone before the other action finishes');
  assert.equal(Poachers.sessions.has(q), false, 'the second action ends with the trap');
});

test('a trap springs when the fox has stood on it 2 ticks: sounds 7541 and 2387 a tick later, gone after 2', () => {
  const effects = recordEffects();
  try {
    const p = fakePlayer();
    Math.random = () => 0;
    const event = startEvent('poachers', [p]);
    ticks(6);
    Math.random = random;
    const [trap] = event.traps;
    ticks(10);
    assert.equal(event.traps.has(trap), true, 'no timer: it waits for the fox');
    foxOnto(event, trap);
    effects.area.length = 0;
    ticks(2);
    assert.equal(event.traps.has(trap), true);
    ticks(1);
    assert.equal(event.traps.has(trap), false, 'sprung');
    assert.equal(trap.npc.getAnimation().getId(), 10556);
    assert.equal(event.fox.getAnimation().getId(), 6569);
    assert.ok(event.foxHp === 66 || event.foxHp === 67);
    const at = () => effects.area.filter((s) => s.at.equals(trap.at)).map((s) => [s.id, s.radius]);
    assert.deepEqual(at(), []);
    ticks(1);
    assert.deepEqual(at(), [[7541, 10], [2387, 10]]);
  } finally {
    effects.restore();
  }
});

test('left alone, three sprung traps lose the fox', () => {
  const p = fakePlayer();
  const event = startEvent('poachers', [p]);
  for (let i = 0; i < 200 && Poachers.events.has(event); i++) {
    const [oldest] = event.traps;
    if (oldest) foxOnto(event, oldest);
    ticks(1);
  }
  assert.equal(Poachers.events.has(event), false);
  assert.ok(event.foxHp <= 0, 'lost before the end');
  assert.equal(p.messages.at(-1), "<col=ff3045>Unfortunately you weren't able to save the fox from the poachers...</col>");
});

test('saving the fox: synth 7531 and the line, the gift a tick later for a disarmer who was there; none for a late one', () => {
  const effects = recordEffects();
  try {
    const p = fakePlayer({ level: 99 });
    const late = fakePlayer();
    const event = startEvent('poachers', [p]);
    let turn = 0;
    for (let i = 0; i < 200 && Poachers.events.has(event); i++) {
      for (const trap of event.traps) {
        if (trap.disarmers.size === 0) disarm(turn++ % 2 ? late : p, trap);
      }
      const [oldest] = event.traps;
      if (oldest) foxOnto(event, oldest);
      ticks(1);
    }
    assert.ok(event.foxHp > 0);
    assert.ok(p.messages.includes("<col=3366ff>Well done, you've saved the fox from the poachers! The fox has left you a gift...</col>"));
    assert.equal(p.sounds.at(-1), 7531);
    assert.ok(!p.messages.includes("You've been awarded <col=3366ff>160 Anima-infused bark</col>."), 'the lump comes a tick later');
    assert.deepEqual(effects.area.filter((s) => s.at.equals(event.site.location)).map((s) => [s.id, s.radius, s.delay]), [[7538, 7, 0], [2386, 7, 50]]);
    assert.deepEqual(effects.tile.filter((g) => g.id === 2369).length, 1);
    ticks(1);
    assert.ok(p.messages.includes("You've been awarded <col=3366ff>160 Anima-infused bark</col>."));
    assert.ok(late.messages.includes("<col=3366ff>Well done, you've saved the fox from the poachers!</col>"));
    assert.equal(bark(late), 0);
  } finally {
    effects.restore();
  }
});

test('the fox whistle: 1/30 for a disarmer at the save, in the pack, and in the collection log', () => {
  const p = fakePlayer();
  const event = startEvent('poachers', [p]);
  event.disarmers.add(p);
  Math.random = () => 0;
  Poachers.end(event, true);
  assert.equal(p.inventory.getAmount(28626), 1);
  assert.ok(p.messages.includes('<col=ef1020>You feel a connection to the fox as if it wishes to travel with you...</col>'));
  assert.ok(forestryEvents.some(([name, e]) => name === 'collection-log:obtain' && e.itemId === 28626), 'collection log');
  Math.random = random;
});

// ------------------------------------------------------------------ enchantment ritual

test('the circles: exactly one whose colour and shape are both unique', () => {
  for (let i = 0; i < 50; i++) {
    const { odd, others } = Ritual.pickCircles();
    const all = [odd, ...others];
    const unique = all.filter(([c, s]) => all.filter(([c2]) => c2 === c).length === 1 && all.filter(([, s2]) => s2 === s).length === 1);
    assert.deepEqual(unique, [odd]);
  }
});

test('the circles: two pairs beside the odd one, of every recorded layout', () => {
  // The four others by [shapes, colours]: 07fdcaff41544ba8920c20d654e7f47c t3396 is 2 by 2, t3456 2 by 3, t3366 3 by 2.
  const seen = new Set();
  for (let i = 0; i < 2000; i++) {
    const { odd, others } = Ritual.pickCircles();
    const shapes = others.map(([, s]) => s), colours = others.map(([c]) => c);
    assert.equal(new Set([odd, ...others].map(String)).size, 5, 'five different circles');
    for (const value of [...odd, ...shapes, ...colours]) assert.ok(value >= 0 && value <= 3);
    const pairs = (list) => list.every((v) => list.filter((w) => w === v).length === 2);
    assert.ok(pairs(shapes) || pairs(colours), JSON.stringify(others));
    seen.add(`${new Set(shapes).size}x${new Set(colours).size}`);
  }
  assert.deepEqual([...seen].sort(), ['2x2', '2x3', '3x2']);
});

test('the circles lie within three tiles of the tree, wherever the Dryad stands (07fdcaff41544ba8920c20d654e7f47c t3366)', () => {
  for (let round = 0; round < 10; round++) {
    const event = startEvent('ritual', [fakePlayer()]);
    for (let step = 0; step < 8; step++) {
      assert.equal(event.circles.length, 5);
      for (const { at } of event.circles) {
        const [dx, dy] = [at.getX() - WILLOW.x, at.getY() - WILLOW.y];
        assert.ok(dx >= -3 && dx <= 4 && dy >= -3 && dy <= 4, `${dx},${dy} from a 2x2 tree`);
        assert.ok(!at.equals(event.dryad.getLocation()), 'not under her');
      }
      ticks(30);
    }
    Spawns.quiet.length = 0;
  }
});

const SPOTANIMS = [[2583, 2584, 2585, 2586], [2587, 2588, 2589, 2590], [2591, 2592, 2593, 2594], [2595, 2596, 2597, 2598]];
const fill = (npc) => npc.getHeadbars().find((bar) => bar.id === 17)?.fill;

test('the ritual: stand on the odd circle as the step closes; eight steps, then the gift', () => {
  const effects = recordEffects();
  try {
    const p = fakePlayer({ level: 80 });
    const event = startEvent('ritual', [p]);
    assert.equal(event.dryad.getId(), 12519);
    assert.equal(event.circles.length, 5);
    assert.deepEqual(effects.area.map((s) => [s.id, s.radius]), [[7540, 5], [7549, 5]], 'at the Dryad, then the circles');
    assert.ok(effects.area[0].at.equals(event.dryad.getLocation()));
    assert.ok(effects.area[1].at.equals(event.site.location), 'the circles sound at the tree');
    const fills = [];
    for (let step = 0; step < 8; step++) {
      assert.deepEqual(effects.tile.map((g) => g.id).sort(), event.circles.map((c) => SPOTANIMS[c.shape][c.colour]).sort(), "each circle's spotanim");
      effects.tile.length = 0;
      ticks(5);
      assert.equal(fill(event.dryad), [0, 8, 15, 23, 30, 37, 45, 52][step], 'resent every 5 ticks');
      ticks(15);
      const odd = event.odd;
      p.location = odd.at.clone();
      ticks(7);
      assert.equal(event.steps.get(p), step + 1);
      assert.equal(p.graphics.at(-1), SPOTANIMS[odd.shape][odd.colour]);
      assert.equal(p.sounds.at(-1), 7535);
      fills.push(fill(event.dryad));
      ticks(3);
    }
    assert.deepEqual(fills, [8, 15, 23, 30, 37, 45, 52, 60]);
    assert.equal(Ritual.events.has(event), false);
    assert.equal(p.sounds.at(-1), 7531);
    assert.deepEqual(effects.area.filter((s) => s.at.equals(event.dryad.getLocation())).map((s) => s.id), [7540, 7540], 'as she comes and as she goes');
  } finally {
    effects.restore();
  }
});

test('the ritual end pays the gift', () => {
  const p = fakePlayer({ level: 80 });
  const event = startEvent('ritual', [p]);
  for (let step = 0; step < 8; step++) {
    ticks(20);
    p.location = event.odd.at.clone();
    ticks(10);
  }
  assert.equal(Ritual.events.has(event), false);
  assert.ok(p.messages.includes('<col=3366ff>Well done, you completed 8 steps of the ritual! The Dryad has left you a gift...</col>'));
  assert.ok(p.messages.includes("You've been awarded <col=3366ff>143 Anima-infused bark</col>."));
  assert.ok(bark(p) >= 143 + 8 * 20);
  assert.equal(Math.round(xp(p, 'Woodcutting')), 8 * (2 * 80 + 60) + (2 * 8 * 80 + 55));
  assert.ok(forestryEvents.some(([name, e]) => name === 'forestry:event-completed' && e.player === p && e.event === 'ritual'), 'forestry:event-completed "ritual"');
});

test('the petal garland: 1/30 after at least one step, for a player eligible for the full gift', () => {
  const p = fakePlayer({ level: 80 });
  const event = startEvent('ritual', [p]);
  event.steps.set(p, 1);
  Math.random = () => 0;
  Ritual.end(event);
  assert.equal(p.inventory.getAmount(28655), 1);
  assert.ok(p.messages.includes('The Dryad also hands you a Petal garland.'));
  assert.ok(forestryEvents.some(([name, e]) => name === 'collection-log:obtain' && e.itemId === 28655), 'collection log');

  const none = fakePlayer({ level: 80 });
  const skipped = startEvent('ritual', [none]);
  skipped.steps.set(none, 0);
  Math.random = () => 0;
  Ritual.end(skipped);
  assert.equal(none.inventory.getAmount(28655), 0, 'no step, no roll');
  Math.random = random;
});

test('Talk-to: chatquiz1 / chathap2 heads; "Sure, How can I help?" goes straight to her explanation', () => {
  const p = fakePlayer();
  const event = startEvent('ritual', [p]);
  hooks.npcs.get('Dryad:Talk-to')({ player: p, npc: event.dryad });
  const chain = p.chats.at(-1);
  assert.deepEqual(lines(chain), ["Hello, what's going on?", 'Greetings, I am trying to rejuvenate the forests with a ritual. Would you like to help?']);
  assert.deepEqual([...chain.dialogues.values()].filter((d) => d.text).map((d) => d.expression), [554, 568]);
  const end = [...chain.dialogues.values()].at(-1);
  end.action.execute();
  const [, , yes, sure] = hooks.prompts.at(-1);
  assert.equal(yes, 'Sure, How can I help?');
  sure();
  assert.deepEqual(lines(p.chats.at(-1)), ['If you could help block the odd ritual circles by standing on them, I will be able to power up the ritual.']);
  assert.deepEqual([...p.chats.at(-1).dialogues.values()].filter((d) => d.text).map((d) => d.expression), [568]);
});

test('off the odd circle, a step is missed', () => {
  const p = fakePlayer();
  const event = startEvent('ritual', [p]);
  const wrong = event.circles.find((c) => c !== event.odd);
  p.location = wrong.at.clone();
  ticks(27);
  assert.equal(event.steps.get(p) ?? 0, 0);
  assert.equal(bark(p), 0);
});

// ------------------------------------------------------------------ review fixes

test("switching traps mid-disarm frees the first to spring", () => {
  const p = fakePlayer();
  // Pinned rolls: traps down at ticks 6 and 18, and no fox on them, so two stand at tick 24.
  Math.random = () => 0;
  const event = startEvent('poachers', [p]);
  ticks(24);
  Math.random = random;
  assert.equal(event.traps.size, 2);
  const [a, b] = event.traps;
  disarm(p, a);
  disarm(p, b);
  assert.equal(a.disarmers.has(p), false);
  assert.equal(b.disarmers.has(p), true);
  assert.equal(a.disarmers.size, 0, 'the first trap is free to spring again');
  const other = fakePlayer();
  disarm(other, a);
  assert.equal(Poachers.sessions.get(other).trap, a, 'someone else can take it on');
  assert.equal(a.disarmers.has(other), true);
});

test("an egg from another pheasant event isn't taken", () => {
  const p = fakePlayer();
  const event = startEvent('pheasant', [p]);
  p.inventory.add(new core.Item(28661, 1));
  hooks.npcs.get('Freaky Forester:Talk-to')({ player: p, npc: event.forester });
  assert.equal(p.inventory.getAmount(28661), 1, 'kept: not one of these nests');
  assert.equal(bark(p), 0);
});

test("a ritual that can't place its circles ends instead of wedging", () => {
  const p = fakePlayer();
  const event = startEvent('ritual', [p]);
  const Common = require('../plugins/minigames/forestry/Common.Forestry');
  const freeTiles = Common.freeTiles;
  Common.freeTiles = () => [];
  ticks(30);
  Common.freeTiles = freeTiles;
  assert.equal(Ritual.events.has(event), false);
  assert.equal(Spawns.active.has(event), false);
});

// ------------------------------------------------------------------ placement (#3872)

test('every event puts its npcs and locs where a player can walk to them from the tree (#3872)', () => {
  // The Draynor willow is on the river bank: walkable() lets through water and the rocks out in
  // it to the south-west, where sapling piles and the pheasant forester used to land.
  const Common = require('../plugins/minigames/forestry/Common.Forestry');
  const { placeLoc, spawnNpc } = Common;
  const placed = [];
  Common.placeLoc = (id, at, face) => { placed.push({ kind: 'loc', at: at.clone() }); return placeLoc(id, at, face); };
  Common.spawnNpc = (id, at, ...rest) => { placed.push({ kind: 'npc', at: at.clone() }); return spawnNpc(id, at, ...rest); };
  const routes = new core.RsmodRouteFinding();
  // Where the willow's chopper stands, east of the 2x2 trunk.
  const from = { level: 0, srcX: WILLOW.x + 2, srcY: WILLOW.y, srcSize: 1, privateArea: null };
  // A player can walk onto the tile itself: event locs (piles, nests, roots, rainbows) don't block
  // it, and rainbows and ritual circles are stood on. The sapling on the tree's own tile is the
  // one thing that isn't walked to.
  const onTree = ({ at }) => at.getX() === WILLOW.x && at.getY() === WILLOW.y;
  const reaches = ({ at }) => routes.findRoute({
    ...from, destX: at.getX(), destY: at.getY(), destWidth: 1, destLength: 1,
    locAngle: 0, locShape: -1, moveNear: false, maxWaypoints: 25,
  }).success;
  const site = { tree: null, location: new Location(WILLOW.x, WILLOW.y, 0), size: 2 };
  const water = new Location(WILLOW.x - 5, WILLOW.y - 3, 0);
  try {
    assert.ok(Common.walkable(water.getX(), water.getY(), 0), 'the river tile passes the old walkable() check');
    assert.ok(!Common.reachableTiles(site).has(`${water.getX()},${water.getY()}`), 'but is not reachable from the tree');
    const kinds = [...Spawns.EVENT_TYPES.keys()];
    for (const name of ['sapling', 'pheasant', 'roots', 'flowering', 'entlings', 'beehive', 'leprechaun', 'poachers', 'ritual']) assert.ok(kinds.includes(name), name);
    for (const kind of kinds) {
      for (let round = 0; round < 6; round++) {
        placed.length = 0;
        const event = startEvent(kind, [fakePlayer({ at: new Location(from.srcX, from.srcY, 0) })]); // chopping beside it
        assert.ok(event, `${kind} started`);
        ticks(60); // later placements: ritual circles, rainbows, root waves, regrown bushes
        assert.ok(placed.length > 0, `${kind} placed something`);
        for (const thing of placed.filter((t) => !onTree(t))) assert.ok(reaches(thing), `${kind}: ${thing.kind} at ${thing.at.getX()},${thing.at.getY()} can't be walked to`);
        ticks(420);
        for (const event of [...Spawns.active]) Spawns.active.delete(event);
        Spawns.quiet.length = 0;
        Spawns.heldTrees.clear();
      }
    }
  } finally {
    Common.placeLoc = placeLoc;
    Common.spawnNpc = spawnNpc;
  }
});
