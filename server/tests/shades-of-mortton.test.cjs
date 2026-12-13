// Run after `yarn build`: node --test tests/shades-of-mortton.test.cjs
//
// Shades of Mort'ton's minigame against the rsprox recordings (232/03119: shadows rising and sinking,
// their remains; 227/01858: the catacombs' entrance, a tomb door and a chest) and the Wiki (the
// chests' loot and coins).
const assert = require('node:assert/strict');
const path = require('node:path');
const { test, before, after, describe, mock } = require('node:test');

const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { RegionManager } = require('../dist/game/collision/RegionManager');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { TaskManager } = require('../dist/game/task/TaskManager');
const { Location } = require('../dist/game/model/Location');

let Common, Shades, Catacombs, Pyres, hooks, core;

function chain(map, key, fn) {
  const prior = map.get(key);
  map.set(key, prior ? (event) => prior(event) || fn(event) : fn);
}

before(async () => {
  await CachePipeline.initialize();
  RegionManager.init();
  core = PluginManager.getCoreApi();
  hooks = { objects: new Map(), events: { emitted: [] }, npcHit: [], npcDeath: [], spawned: [] };
  const itemOnObjectFns = [];
  const logoutFns = [];
  const api = {
    core,
    persistAttribute() {},
    onItemAction: (name, actions) => { for (const [op, fn] of Object.entries(actions)) chain(hooks.objects, name + ':' + op, fn); },
    onObjectInteraction: (name, actions) => { for (const [op, fn] of Object.entries(actions)) chain(hooks.objects, `${name}:${op}`, fn); },
    onNpcHitModify: (fn) => hooks.npcHit.push(fn),
    onNpcDeath: (fn) => hooks.npcDeath.push(fn),
    onCustomEvent: (name, fn) => { hooks.events[name] = fn; },
    // As PluginManager.emitItemOnObject: every hook sees the event until one handles it.
    onItemOnObject: (fn) => {
      itemOnObjectFns.push(fn);
      hooks.itemOnObject = (event) => { for (const f of itemOnObjectFns) if (!event.handled) f(event); };
    },
    // The real PluginManager spawn and removal: a real NPC, in the real World.
    spawnNpc: (definition) => { const npc = PluginManager.spawnNpc(definition, "Shades of Mort'ton"); hooks.spawned.push(npc); return npc; },
    removeNpc: (npc) => PluginManager.removeNpc(npc),
    onPlayerLogout: (fn) => {
      logoutFns.push(fn);
      hooks.logout = (event) => { for (const f of logoutFns) f(event); };
    },
    emitCustomEvent: (name, payload) => {
      if (name === 'quest:get-stage') payload.stage = payload.player.stage ?? 0;
      else if (name === 'diary:is-complete') payload.complete = payload.diary === 'morytania' && payload.player.diaries?.has(payload.tier) === true;
      else hooks.events.emitted.push([name, payload]);
    },
  };
  require('../plugins/minigames/ShadesOfMortton.plugin').register(api);
  Common = require('../plugins/minigames/shadesofmortton/Common.ShadesOfMortton');
  Shades = require('../plugins/minigames/shadesofmortton/Shades.ShadesOfMortton');
  Catacombs = require('../plugins/minigames/shadesofmortton/Catacombs.ShadesOfMortton');
  Pyres = require('../plugins/minigames/shadesofmortton/Pyres.ShadesOfMortton');
});

function ticks(count) {
  for (let i = 0; i < count; i++) TaskManager.process();
}

function container(capacity = 28) {
  const slots = [];
  return {
    slots,
    add(item) { slots.push({ id: item.getId(), amount: item.getAmount() }); },
    forceAdd(_player, item) { this.add(item); },
    delete(id, amount = 1) { for (const s of slots) { if (s.id !== id || amount <= 0) continue; const n = Math.min(s.amount, amount); s.amount -= n; amount -= n; } },
    getAmount: (id) => slots.filter((s) => s.id === id).reduce((sum, s) => sum + s.amount, 0),
    getFreeSlots: () => capacity - slots.filter((s) => s.amount > 0).length,
    getValidItems: () => slots.filter((s) => s.amount > 0).map((s) => ({ getId: () => s.id, getAmount: () => s.amount })),
    // ItemContainer.getAddableAmount: a held stack takes up to its cap, a new one needs a slot.
    getAddableAmount(item) {
      const held = this.getAmount(item.getId());
      const stacks = core.ItemDefinition.forId(item.getId())?.isStackable?.() === true;
      if (!stacks) return Math.min(item.getAmount(), this.getFreeSlots());
      if (held > 0) return Math.min(item.getAmount(), 0x7fffffff - held);
      return this.getFreeSlots() > 0 ? item.getAmount() : 0;
    },
    refreshItems() {},
  };
}

function fakePlayer(at = new Location(3485, 3321, 0)) {
  const p = {
    location: at, messages: [], pages: [], inventory: container(), attributes: new Map(), banks: [],
    getAttribute: k => p.attributes.get(k), setAttribute: (k,v) => p.attributes.set(k,v),
    getBank: tab => p.banks[tab], getEquipment: () => ({getItems: () => [], getAmount: () => 0}),
    getLocation: () => p.location, moveTo(l) { p.location = l; },
    getInventory: () => p.inventory, sendMessage: (m) => p.messages.push(m), performAnimation() {},
    getPacketSender: () => ({ sendSound() {}, sendInterfaceRemoval() {} }),
    getDialogueManager: () => ({
      startDialogues(builder) { for (const page of builder.getDialogues().values()) if (page.getText) p.pages.push(page.getText()); },
      reset() {},
    }),
  };
  return p;
}

const key = (metal, colour) => Common.objId(`shadekey_${metal}_${colour}`);
const loc = (name, x, y, face = 0) => new core.GameObject(Common.locId(name), new Location(x, y, 0), 0, face, null);

function fakeShadow(id) {
  const npc = { id, transform: null, anims: [], target: null, hp: 38,
    getId: () => id, setNpcTransformationId(t) { npc.transform = t; }, performAnimation(a) { npc.anims.push(a.getId()); },
    getCombat: () => ({ getTarget: () => npc.target }), getHitpoints: () => npc.hp };
  return npc;
}

test('every shade drops its own remains, and only them (Loar remains from a Loar shadow or shade)', () => {
  const roll = (npcId) => { const event = { npcId, drops: [{ itemId: 526, amount: 1 }] }; hooks.events['npc-drops:roll'](event); return event.drops; };
  assert.deepEqual(roll(Common.npcId('shadeshadow_level1')), [{ itemId: Common.objId('shade_bones1'), amount: 1 }]);
  assert.deepEqual(roll(Common.npcId('shade_level3')), [{ itemId: Common.objId('shade_bones3'), amount: 1 }]);
  assert.deepEqual(roll(Common.npcId('shadeshadow_level6')), [{ itemId: Common.objId('shade_bones6'), amount: 1 }]);
});

test('a shadow rises into its shade when hit or fighting (shade_rise), and sinks back 68 ticks after its last fight', () => {
  const hit = fakeShadow(Common.npcId('shadeshadow_level1'));
  for (const fn of hooks.npcHit) fn({ npc: hit });
  assert.equal(hit.transform, Common.npcId('shade_level1'));
  assert.deepEqual(hit.anims, [1288]);
  const fighter = fakeShadow(Common.npcId('shadeshadow_level2'));
  fighter.target = {};
  Shades.watch([fighter]);
  Shades.process();
  assert.equal(fighter.transform, Common.npcId('shade_level2'), 'it rose to fight');
  fighter.target = null;
  for (let i = 0; i < 67; i++) Shades.process();
  assert.equal(fighter.transform, Common.npcId('shade_level2'));
  Shades.process();
  assert.equal(fighter.transform, -1, 'back to its shadow');
});

test("the hillside's wooden doors: refused without a key; with one, \"You use your Shade key...\" and inside 2 ticks on", () => {
  const door = loc('shadelairentrancel', 3485, 3320);
  const p = fakePlayer();
  hooks.objects.get('Wooden doors:Open')({ player: p, object: door });
  assert.ok(p.messages.includes('You need a key to open this door.'));
  p.inventory.add(new core.Item(key('bronze', 'bloodred'), 1));
  hooks.objects.get('Wooden doors:Open')({ player: p, object: door });
  assert.ok(p.messages.includes('You use your Shade key to unlock the door.'));
  ticks(2);
  assert.deepEqual([p.location.getX(), p.location.getY()], [3493, 9725]);
  assert.equal(p.inventory.getAmount(key('bronze', 'bloodred')), 1, 'the key is kept');
});

test('tomb doors: a key of the metal or better takes you through; back needs none; a lesser key is refused', () => {
  const bronze = loc('shadelair_bronzedoor', 3504, 9723, 2);
  const p = fakePlayer(new Location(3504, 9723, 0));
  p.inventory.add(new core.Item(key('steel', 'brown'), 1));
  hooks.objects.get('Solid bronze door:Open')({ player: p, object: bronze });
  assert.ok(p.messages.includes('You open the ominous tomb door.'));
  assert.deepEqual([p.location.getX(), p.location.getY()], [3505, 9723]);
  hooks.objects.get('Solid bronze door:Open')({ player: p, object: bronze });
  assert.ok(p.messages.includes('You walk back through the ominous door.'));
  assert.deepEqual([p.location.getX(), p.location.getY()], [3504, 9723]);
  const black = loc('shadelair_blackdoor', 3504, 9723, 2);
  hooks.objects.get('Solid black door:Open')({ player: p, object: black });
  assert.equal(p.messages.at(-1), 'You need a key to open this door.');
});

test("chests: another key is refused with the recorded line; its own key dissolves into treasure, coins and swamp paste", () => {
  const p = fakePlayer(new Location(3510, 9723, 0));
  p.inventory.add(new core.Item(key('bronze', 'bloodred'), 1));
  hooks.objects.get('Bronze Chest:Open')({ player: p, object: loc('shadechest_bronze_brown', 3511, 9723) });
  assert.equal(p.messages.at(-1), "You don't have the correct key.<br>You need a bronze key with a brown trim to open this chest.");
  const random = Math.random;
  Math.random = () => 0.99;
  try {
    hooks.objects.get('Bronze Chest:Open')({ player: p, object: loc('shadechest_bronze_bloodred', 3511, 9724) });
  } finally {
    Math.random = random;
  }
  assert.equal(p.inventory.getAmount(key('bronze', 'bloodred')), 0, 'the key dissolves');
  assert.equal(p.inventory.getAmount(Common.objId('swamppaste')), 10);
  assert.ok(p.inventory.getAmount(995) > 0);
  assert.match(p.pages[0], /^You find some treasure and \d+ gold coins\. The key strangely dissolves into the chest lock\.$/);
  assert.equal(p.pages[1], 'You find 10 doses of swamp paste at the bottom of the chest.');
});

test("coins are a third of what the roll leaves over the loot's value (Wiki)", () => {
  const random = Math.random;
  Math.random = () => 0;
  try {
    assert.equal(Catacombs.coinsFor('bronze', null), Math.floor(400 / 3));
    const gold = core.CacheDefinitions.getItem(2357).price;
    assert.equal(Catacombs.coinsFor('bronze', { id: 2357, amount: 1 }), Math.max(0, Math.floor((400 - gold) / 3)));
  } finally {
    Math.random = random;
  }
});

// ------------------------------------------------------------------ pyres

function burner({ stage = 85 } = {}) {
  const p = fakePlayer(new Location(3507, 3278, 0));
  Object.assign(p, {
    stage, xp: [], anims: [],
    getUsername: () => 'Burner', getPrivateArea: () => null, isRegistered: () => true,
    performAnimation: (a) => p.anims.push(a.getId()),
    getSkillManager: () => ({
      getCurrentLevel: () => 99,
      // SkillManager.addExperience keeps tenths and drops the rest: floor(x * 10 + 1e-6) / 10.
      addExperience: (skill, amount) => { p.xp.push([skill.getName(), Math.floor(amount * 10 + 1e-6) / 10]); },
    }),
  });
  return p;
}

const pyre = (name) => new core.GameObject(Common.locId(name), new Location(3507, 3276, 0), 10, 0, null);

test('a funeral pyre: logs, then remains, then Light; the fire, the experience, the Shade Spirit and the reward', () => {
  const p = burner();
  p.inventory.add(new core.Item(Common.objId('magic_logs_pyre'), 1));
  p.inventory.add(new core.Item(Common.objId('shade_bones1'), 1));
  p.inventory.add(new core.Item(Common.objId('tinderbox'), 1));
  hooks.events.emitted.length = 0;
  hooks.itemOnObject({ player: p, object: pyre('temple_pyre'), itemId: Common.objId('magic_logs_pyre'), handled: false });
  assert.ok(p.messages.includes('You put some logs on the pyre.'));
  assert.equal(p.inventory.getAmount(Common.objId('magic_logs_pyre')), 0);
  hooks.itemOnObject({ player: p, object: pyre('temple_pyre_magic'), itemId: Common.objId('shade_bones1'), handled: false });
  assert.ok(p.messages.includes("You place the shade's remains on the logs."));
  hooks.objects.get('Magic Pyre:Light')({ player: p, object: pyre('temple_pyre_bones_magic') });
  assert.ok(p.messages.includes('You attempt to light the funeral pyre.'));
  assert.equal(p.anims.at(-1), 733);
  ticks(3);
  // Wiki "Cremating shade remains": Loar remains on magic pyre logs give 35 Prayer experience (not the flat 25).
  assert.deepEqual(p.xp, [['Prayer', 35], ['Firemaking', 404.5]]);
  ticks(2 + 4 + 1);
  const names = hooks.events.emitted.map(([name]) => name).filter((name) => name.startsWith('shades-of-mortton:'));
  assert.deepEqual(names, ['shades-of-mortton:pyre-logs', 'shades-of-mortton:cremated'], 'the quest hears of both');
  const reward = hooks.events.emitted.find(([name]) => name === 'shades-of-mortton:cremated')[1].reward;
  assert.ok(reward.id === 995 || Common.keyOf(reward.id)?.metal === 'bronze', 'Loar remains give coins or a bronze key');
});

test('remains need wood good enough (Riyl: willow or better), and the quest step comes first', () => {
  const p = burner();
  p.inventory.add(new core.Item(Common.objId('logs_pyre'), 1));
  p.inventory.add(new core.Item(Common.objId('shade_bones3'), 1));
  hooks.itemOnObject({ player: p, object: pyre('temple_pyre'), itemId: Common.objId('logs_pyre'), handled: false });
  hooks.itemOnObject({ player: p, object: pyre('temple_pyre_logs'), itemId: Common.objId('shade_bones3'), handled: false });
  assert.equal(p.messages.at(-1), Common.message('weakLogs'));
  assert.equal(p.inventory.getAmount(Common.objId('shade_bones3')), 1);
  const early = burner({ stage: 60 });
  early.inventory.add(new core.Item(Common.objId('logs_pyre'), 1));
  hooks.itemOnObject({ player: early, object: new core.GameObject(Common.locId('temple_pyre'), new Location(3477, 3268, 0), 10, 0, null), itemId: Common.objId('logs_pyre'), handled: false });
  assert.equal(early.messages.at(-1), Common.message('needQuest'));
});

test('the reward (Wiki): a key from the remains\' groups, else 21% coins', () => {
  const remains = { keys: Common.data.pyres.remains.shade_bones2.keys, coins: [400, 500] };
  const random = Math.random;
  try {
    Math.random = () => 0;
    assert.equal(Common.keyOf(Pyres.rewardFor(remains).id).metal, 'bronze', 'Phrin: the 12.5% bronze group first');
    Math.random = () => 0.5;
    assert.equal(Common.keyOf(Pyres.rewardFor(remains).id).metal, 'steel');
    Math.random = () => 0.9;
    assert.equal(Pyres.rewardFor(remains).id, 995);
  } finally {
    Math.random = random;
  }
});

test('a chest without room for all its treasure (3 mithril bars, coins, paste) keeps the key and gives nothing', () => {
  const p = fakePlayer(new Location(3510, 9723, 0));
  for (let i = 0; i < 25; i++) p.inventory.add(new core.Item(1511, 1));
  p.inventory.add(new core.Item(key('bronze', 'bloodred'), 1));
  const open = () => hooks.objects.get('Bronze Chest:Open')({ player: p, object: loc('shadechest_bronze_bloodred', 3511, 9724) });
  const random = Math.random;
  Math.random = () => 0.43; // the mithril bars on the bronze table
  try {
    open();
    assert.equal(p.messages.at(-1), Common.message('noRoom'));
    assert.equal(p.inventory.getAmount(key('bronze', 'bloodred')), 1, 'the key is kept');
    assert.equal(p.inventory.getAmount(2359), 0);
    for (let i = 0; i < 3; i++) p.inventory.delete(1511, 1);
    open();
  } finally {
    Math.random = random;
  }
  assert.equal(p.inventory.getAmount(key('bronze', 'bloodred')), 0, 'with room, the key dissolves');
  assert.equal(p.inventory.getAmount(2359), 3);
  assert.ok(p.inventory.getAmount(Common.objId('swamppaste')) > 0);
});

function loaded(p, at = pyre('temple_pyre')) {
  Pyres.pyres.clear(); // the pyres earlier tests left loaded
  p.inventory.add(new core.Item(Common.objId('magic_logs_pyre'), 1));
  p.inventory.add(new core.Item(Common.objId('shade_bones1'), 1));
  p.inventory.add(new core.Item(Common.objId('tinderbox'), 1));
  hooks.itemOnObject({ player: p, object: at, itemId: Common.objId('magic_logs_pyre'), handled: false });
  hooks.itemOnObject({ player: p, object: pyre('temple_pyre_magic'), itemId: Common.objId('shade_bones1'), handled: false });
}

test('a pyre burns once: Light again while it burns is refused, and the experience comes once', () => {
  const p = burner();
  loaded(p);
  const ready = pyre('temple_pyre_bones_magic');
  hooks.objects.get('Magic Pyre:Light')({ player: p, object: ready });
  hooks.objects.get('Magic Pyre:Light')({ player: p, object: ready });
  assert.equal(p.messages.filter((m) => m === 'You attempt to light the funeral pyre.').length, 1);
  assert.equal(p.messages.at(-1), Common.message('pyreBusy'));
  ticks(3 + 2 + 4);
  assert.deepEqual(p.xp, [['Prayer', 35], ['Firemaking', 404.5]]);
  assert.equal(Pyres.pyres.size, 0, 'the pyre is free again');
});

// Wiki "Cremating shade remains" Prayer table (base column) and the Morytania Hard diary column (+50%, tenths dropped).
const WIKI_PRAYER = [
  // [pyre logs, remains, base, hard diary]
  ['logs_pyre', 'shade_bones1', 25, 37.5], ['logs_pyre', 'shade_bones2', 37.5, 56.2],
  ['oak_logs_pyre', 'shade_bones1', 33, 49.5], ['oak_logs_pyre', 'shade_bones2', 45.5, 68.2],
  ['willow_logs_pyre', 'shade_bones3', 61, 91.5], ['teak_logs_pyre', 'shade_bones3', 61.2, 91.8],
  ['arctic_pine_logs_pyre', 'shade_bones1', 33.9, 50.8], ['maple_logs_pyre', 'shade_bones2', 46.5, 69.7],
  ['mahogany_logs_pyre', 'shade_bones1', 34.3, 51.4], ['yew_logs_pyre', 'shade_bones4', 79.5, 119.2],
  ['camphor_logs_pyre', 'shade_bones2', 47.5, 71.2], ['magic_logs_pyre', 'shade_bones4', 80, 120],
  ['magic_logs_pyre', 'shade_bones5', 100, 150], ['ironwood_logs_pyre', 'shade_bones4', 80.5, 120.7],
  ['redwood_logs_pyre', 'shade_bones5', 100.5, 150.7], ['redwood_logs_pyre', 'shade_bones6', 120.5, 180.7],
  ['rosewood_logs_pyre', 'shade_bones4', 80.6, 120.9], ['rosewood_logs_pyre', 'shade_bones6', 120.5, 180.7],
];

function cremate(logs, remains, diaries = []) {
  const p = burner();
  p.diaries = new Set(diaries);
  Pyres.pyres.clear();
  p.inventory.add(new core.Item(Common.objId(logs), 1));
  p.inventory.add(new core.Item(Common.objId(remains), 1));
  p.inventory.add(new core.Item(Common.objId('tinderbox'), 1));
  const wood = logs.replace(/_logs_pyre$/, '').replace(/^logs_pyre$/, 'logs');
  hooks.itemOnObject({ player: p, object: pyre('temple_pyre'), itemId: Common.objId(logs), handled: false });
  hooks.itemOnObject({ player: p, object: pyre(`temple_pyre_${wood}`), itemId: Common.objId(remains), handled: false });
  hooks.objects.get(`${Common.core.CacheDefinitions.getObject(Common.locId(`temple_pyre_${wood}`)).name}:Light`)({ player: p, object: pyre(`temple_pyre_bones_${wood}`) });
  ticks(3 + 2 + 4 + 1);
  return p.xp;
}

test('Prayer experience depends on the remains and the log (Wiki table), and the Hard diary adds 50%', () => {
  for (const [logs, remains, base, hard] of WIKI_PRAYER) {
    assert.equal(cremate(logs, remains)[0][1], base, `${remains} on ${logs}`);
    assert.equal(cremate(logs, remains, ['hard'])[0][1], hard, `${remains} on ${logs} with the Hard diary`);
  }
});

test('the Elite Morytania diary adds 50% Firemaking experience, and the Hard one does not', () => {
  assert.deepEqual(cremate('magic_logs_pyre', 'shade_bones1', ['elite']), [['Prayer', 35], ['Firemaking', 606.7]]);
  assert.deepEqual(cremate('redwood_logs_pyre', 'shade_bones6', ['hard', 'elite']), [['Prayer', 180.7], ['Firemaking', 750]]);
  assert.deepEqual(cremate('magic_logs_pyre', 'shade_bones1', ['hard']), [['Prayer', 52.5], ['Firemaking', 404.5]]);
});

test('a burner who logs out leaves the pyre empty for the next player; a lit burn finishes at once', () => {
  const gone = burner();
  loaded(gone);
  hooks.logout({ player: gone });
  assert.equal(Pyres.pyres.size, 0);
  // Wiki (Funeral Pyre): unlit remains despawn, so an unlit pyre's logs and remains are gone with it.
  assert.equal(gone.inventory.getAmount(Common.objId('shade_bones1')), 0, 'unlit: the remains are lost');
  const next = burner();
  next.inventory.add(new core.Item(Common.objId('magic_logs_pyre'), 1));
  hooks.itemOnObject({ player: next, object: pyre('temple_pyre'), itemId: Common.objId('magic_logs_pyre'), handled: false });
  assert.ok(next.messages.includes('You put some logs on the pyre.'), 'not held for the one who left');
  hooks.logout({ player: next });
  const lit = burner();
  loaded(lit);
  hooks.objects.get('Magic Pyre:Light')({ player: lit, object: pyre('temple_pyre_bones_magic') });
  const litBefore = lit.inventory.slots.length;
  hooks.logout({ player: lit });
  assert.equal(lit.xp.length, 2, 'lit before the fire: the burn finishes at once, experience and all');
  assert.equal(lit.inventory.slots.length, litBefore + 1, 'with its reward');
  ticks(3 + 2 + 4);
  assert.equal(lit.xp.length, 2, 'nothing more of a burn given up');

  // Once the burn has paid its experience, leaving pays its reward instead (and never the remains as well).
  const burnt = burner();
  loaded(burnt);
  hooks.objects.get('Magic Pyre:Light')({ player: burnt, object: pyre('temple_pyre_bones_magic') });
  ticks(3);
  assert.equal(burnt.xp.length, 2, 'the experience is paid');
  const before = burnt.inventory.slots.length;
  hooks.events.emitted.length = 0;
  hooks.logout({ player: burnt });
  const cremated = hooks.events.emitted.filter(([name]) => name === 'shades-of-mortton:cremated');
  assert.equal(cremated.length, 1, 'the quest and diary still hear of the cremation');
  assert.deepEqual([cremated[0][1].player, cremated[0][1].remains, cremated[0][1].wood],
    [burnt, Common.objId('shade_bones1'), 'magic']);
  assert.equal(burnt.inventory.getAmount(Common.objId('shade_bones1')), 0, 'no remains back');
  assert.equal(burnt.inventory.slots.length, before + 1, 'the reward, a key or coins');
  ticks(2 + 4);
  assert.equal(burnt.inventory.slots.length, before + 1, 'and no second reward');
  assert.equal(hooks.events.emitted.filter(([name]) => name === 'shades-of-mortton:cremated').length, 1, 'nor a second cremation');
});

// A real Player (its Inventory, SkillManager and location); only the network is stubbed.
let realBurners = 0;
function realBurner() {
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const p = new Player(null);
  p.getSession = () => ({ sendClientPacket() {}, write() {} });
  p.messages = [];
  p.sendMessage = (m) => p.messages.push(m);
  p.stage = 85;
  p.setUsername(`Burner ${++realBurners}`);
  const skills = p.getSkillManager();
  for (const skill of [core.Skill.FIREMAKING, core.Skill.PRAYER]) skills.setMaxLevel(skill, 99, false).setCurrentLevel(skill, 99, false);
  p.getInventory().resetItems();
  for (const name of ['magic_logs_pyre', 'shade_bones1', 'tinderbox']) p.getInventory().add(new core.Item(Common.objId(name), 1));
  p.setLocation(new Location(3507, 3278, 0));
  p.setRegistered(true);
  return p;
}

test('a burner who dies, teleports or walks off leaves an unlit pyre empty for the next player; a lit one burns on', () => {
  Pyres.pyres.clear();
  const gone = realBurner();
  hooks.itemOnObject({ player: gone, object: pyre('temple_pyre'), itemId: Common.objId('magic_logs_pyre'), handled: false });
  hooks.itemOnObject({ player: gone, object: pyre('temple_pyre_magic'), itemId: Common.objId('shade_bones1'), handled: false });
  assert.equal(gone.getInventory().getAmount(Common.objId('shade_bones1')), 0, 'the remains are on the pyre');
  gone.setLocation(new Location(3490, 3290, 0)); // Mort'ton's streets
  ticks(5);
  assert.equal(Pyres.pyres.size, 1, 'held while the burner is still about');
  gone.setLocation(new Location(3222, 3218, 0)); // a respawn point or a teleport's end
  ticks(1);
  assert.equal(Pyres.pyres.size, 0, 'given up once they have gone');
  const next = burner();
  next.inventory.add(new core.Item(Common.objId('magic_logs_pyre'), 1));
  hooks.itemOnObject({ player: next, object: pyre('temple_pyre'), itemId: Common.objId('magic_logs_pyre'), handled: false });
  assert.ok(next.messages.includes('You put some logs on the pyre.'), 'the next player may use it');
  hooks.logout({ player: next });

  const lit = realBurner();
  hooks.itemOnObject({ player: lit, object: pyre('temple_pyre'), itemId: Common.objId('magic_logs_pyre'), handled: false });
  hooks.itemOnObject({ player: lit, object: pyre('temple_pyre_magic'), itemId: Common.objId('shade_bones1'), handled: false });
  hooks.objects.get('Magic Pyre:Light')({ player: lit, object: pyre('temple_pyre_bones_magic') });
  lit.setLocation(new Location(3222, 3218, 0));
  hooks.events.emitted.length = 0;
  ticks(3 + 2 + 4);
  assert.ok(lit.getSkillManager().getExperience(core.Skill.PRAYER) > 0, 'a lit burn still pays');
  assert.equal(hooks.events.emitted.filter(([name]) => name === 'shades-of-mortton:cremated').length, 1, 'and is cremated');
  assert.equal(Pyres.pyres.size, 0);
});

test('a coin stack at its cap keeps the key: the chest would award coins the stack cannot take', () => {
  const p = fakePlayer(new Location(3510, 9723, 0));
  p.inventory.add(new core.Item(995, 0x7fffffff));
  p.inventory.add(new core.Item(key('bronze', 'bloodred'), 1));
  const random = Math.random;
  Math.random = () => 0.99; // coins and paste
  try {
    hooks.objects.get('Bronze Chest:Open')({ player: p, object: loc('shadechest_bronze_bloodred', 3511, 9724) });
  } finally {
    Math.random = random;
  }
  assert.equal(p.messages.at(-1), Common.message('noRoom'));
  assert.equal(p.inventory.getAmount(key('bronze', 'bloodred')), 1, 'the key is kept');
  assert.equal(p.inventory.getAmount(995), 0x7fffffff);
  assert.equal(p.inventory.getAmount(Common.objId('swamppaste')), 0);
  assert.equal(p.pages.length, 0);
});

test('a spare key does not cost the room: the dissolving key always frees its own slot', () => {
  const p = fakePlayer(new Location(3510, 9723, 0));
  for (let i = 0; i < 23; i++) p.inventory.add(new core.Item(1511, 1));
  p.inventory.add(new core.Item(key('bronze', 'bloodred'), 1));
  p.inventory.add(new core.Item(key('bronze', 'bloodred'), 1));
  assert.equal(p.inventory.getFreeSlots(), 3);
  const random = Math.random;
  Math.random = () => 0.43; // 3 mithril bars and paste: 4 slots, 3 free plus the key's
  try {
    hooks.objects.get('Bronze Chest:Open')({ player: p, object: loc('shadechest_bronze_bloodred', 3511, 9724) });
  } finally {
    Math.random = random;
  }
  assert.notEqual(p.messages.at(-1), Common.message('noRoom'));
  assert.equal(p.inventory.getAmount(key('bronze', 'bloodred')), 1, 'one key dissolves, the spare stays');
  assert.equal(p.inventory.getAmount(2359), 3);
  assert.ok(p.inventory.getAmount(Common.objId('swamppaste')) > 0);
});

// ------------------------------------------------------------------ the Undead Zealot and the Altar of the Damned
// Wiki (Undead Zealot, Altar (Shade Catacombs)). No rsprox capture exists for any of it (NPC
// 10591/10592 and object 41222 searches return nothing). Still a harness: the hook registry above
// (not PluginManager's), fake players for the chest and altar, and no real combat for the zealot.
// Real: PluginManager.spawnNpc / removeNpc, a real NPC in the real World, the real cache names.

const ZEALOT = 10591;
const ZEALOT_2 = 10592;
const BLEACHED_BONES = 25422;
const ALTAR_OF_THE_DAMNED = 41222;

test('the cache names of the zealot, the bleached bones and the altar resolve to the Wiki ids', () => {
  assert.equal(Common.npcId('shades_undead_zealot_1'), ZEALOT);
  assert.equal(Common.npcId('shades_undead_zealot_2'), ZEALOT_2);
  assert.equal(Common.objId('shade_bleached_bones'), BLEACHED_BONES);
  assert.equal(Common.locId('shade_lair_temple_altar'), ALTAR_OF_THE_DAMNED);
});

function openBronzeChest(p, random) {
  p.inventory.add(new core.Item(key('bronze', 'bloodred'), 1));
  const original = Math.random;
  Math.random = () => random;
  try {
    hooks.objects.get('Bronze Chest:Open')({ player: p, object: loc('shadechest_bronze_bloodred', 3511, 9724) });
  } finally {
    Math.random = original;
  }
}

test('opening a chest raises an Undead Zealot 1 time in 20, owned by the opener alone (Wiki, Mod Ash)', () => {
  hooks.spawned.length = 0;
  const lucky = fakePlayer(new Location(3510, 9723, 0));
  openBronzeChest(lucky, 0.0499);
  assert.equal(lucky.inventory.getAmount(key('bronze', 'bloodred')), 0, 'the chest still opened');
  assert.equal(hooks.spawned.length, 1);
  const zealot = hooks.spawned[0];
  assert.ok(zealot, 'a real NPC was created');
  assert.equal(zealot.getId(), ZEALOT);
  assert.equal(zealot.getOwner(), lucky, 'only the opener may attack it');
  assert.equal(zealot.isOwnerOnly(), false, 'the Wiki does not hide it from others');
  PluginManager.removeNpc(zealot);
  const unlucky = fakePlayer(new Location(3510, 9723, 0));
  openBronzeChest(unlucky, 0.05);
  assert.equal(hooks.spawned.length, 1, 'no zealot at 1 in 20 and above');
});

test('no zealot when the chest does not open (wrong key)', () => {
  hooks.spawned.length = 0;
  const p = fakePlayer(new Location(3510, 9723, 0));
  p.inventory.add(new core.Item(key('bronze', 'brown'), 1));
  const original = Math.random;
  Math.random = () => 0;
  try {
    hooks.objects.get('Bronze Chest:Open')({ player: p, object: loc('shadechest_bronze_bloodred', 3511, 9724) });
  } finally {
    Math.random = original;
  }
  assert.equal(hooks.spawned.length, 0);
});

test('an unkilled zealot is removed when its opener logs out, and only then', () => {
  hooks.spawned.length = 0;
  const opener = fakePlayer(new Location(3510, 9723, 0));
  const other = fakePlayer(new Location(3510, 9723, 0));
  openBronzeChest(opener, 0);
  const zealot = hooks.spawned[0];
  assert.ok(zealot, 'a real NPC was created');
  assert.equal(zealot.isRegistered(), true, 'it is in the world');
  hooks.logout({ player: other });
  assert.equal(zealot.isRegistered(), true, 'another player leaving does not remove it');
  hooks.logout({ player: opener });
  assert.equal(zealot.isRegistered(), false, 'removed from the world');
  hooks.logout({ player: opener });
});

test('an Undead Zealot always drops bleached bones, and keeps its other drops', () => {
  for (const npcId of [ZEALOT, ZEALOT_2]) {
    const event = { npcId, drops: [{ itemId: 6807, amount: 1 }] };
    hooks.events['npc-drops:roll'](event);
    assert.deepEqual(event.drops, [{ itemId: 6807, amount: 1 }, { itemId: BLEACHED_BONES, amount: 1 }]);
  }
  const other = { npcId: Common.npcId('shade_level1'), drops: [] };
  hooks.events['npc-drops:roll'](other);
  assert.ok(!other.drops.some((d) => d.itemId === BLEACHED_BONES), 'a shade drops no bleached bones');
});

function prayerPlayer(current) {
  const p = burner();
  const levels = { current, max: 99 };
  p.getSkillManager = () => ({
    getCurrentLevel: () => levels.current,
    getMaxLevel: () => levels.max,
    setCurrentLevels: (skill, level) => { levels.current = level; },
    updateSkill() {},
    addExperience: (skill, amount) => { p.xp.push([skill.getName(), amount]); },
  });
  p.prayer = () => levels.current;
  return p;
}

const altar = () => new core.GameObject(ALTAR_OF_THE_DAMNED, new Location(3492, 9694, 0), 10, 0, null);
const onAltar = (p, itemId) => {
  const event = { player: p, object: altar(), objectId: ALTAR_OF_THE_DAMNED, itemId, handled: false };
  hooks.itemOnObject(event);
  return event;
};

test('bleached bones on the Altar of the Damned restore full Prayer, use up one bone and give no experience (Wiki)', () => {
  const p = prayerPlayer(10);
  p.inventory.add(new core.Item(BLEACHED_BONES, 1));
  const event = onAltar(p, BLEACHED_BONES);
  assert.equal(event.handled, true);
  assert.equal(p.prayer(), 99);
  assert.equal(p.inventory.getAmount(BLEACHED_BONES), 0);
  assert.deepEqual(p.xp, [], 'no Prayer experience');
});

test('bones dropped on the way to the altar restore nothing on arrival', () => {
  const p = prayerPlayer(10);
  const event = onAltar(p, BLEACHED_BONES);
  assert.equal(event.handled, false, 'left to the engine');
  assert.equal(p.prayer(), 10);
});

test('at full Prayer the altar leaves the event to the engine and keeps the bone', () => {
  const p = prayerPlayer(99);
  p.inventory.add(new core.Item(BLEACHED_BONES, 1));
  const event = onAltar(p, BLEACHED_BONES);
  assert.equal(event.handled, false);
  assert.equal(p.inventory.getAmount(BLEACHED_BONES), 1);
  assert.deepEqual(p.messages, []);
});

test('other bones are not taken by the Altar of the Damned', () => {
  const p = prayerPlayer(10);
  p.inventory.add(new core.Item(526, 1));
  const event = onAltar(p, 526);
  assert.equal(event.handled, false);
  assert.equal(p.prayer(), 10);
  assert.equal(p.inventory.getAmount(526), 1);
});

// Registered producer and real floor-item consumer; callbacks are dispatched directly,
// not through decoded item packets or a live client.
test('a cremation reward stays private for 500 world cycles', async t => {
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { World } = require('../dist/game/World');
  const actors=[], created=[], ownedTasks=[], ownedObjects=[], ownedNpcs=[];
  const priorItems=new Set(World.getItems()), priorObjects=new Set(World.getObjects());
  const priorNpcs=new Set([...World.getNpcs(),...World.getAddNPCQueue(),...World.getRemoveNPCQueue()]);
  const oldBots=process.env.DISABLE_PLAYER_BOTS, fakeApi=Common.api; let started=false, captureTask=false, position=null;
  t.after(() => {
    let failure;
    try {
      for (const p of actors) if (p.isRegistered()) PluginManager.emitPlayerLogout({player:p,username:p.getUsername()});
      for (const task of ownedTasks) task.stop();
      if(position && actors[0]) for(const item of World.getItems()) {
        if (!priorItems.has(item) && item.getOwner()===actors[0].getUsername() && item.getPrivateArea()===actors[0].getPrivateArea()
          && item.getPosition().getDistance(position)<=Common.data.pyres.standReach && !created.includes(item)) created.push(item);
      }
      for (const item of created) if (World.getItems().includes(item)) {
        core.ItemOnGroundManager.deregister(item); const i=World.getItems().indexOf(item); if(i>=0) World.getItems().splice(i,1);
      }
      if (position) for (const object of World.getObjects()) if (!priorObjects.has(object) && object.getLocation().equals(position) && !ownedObjects.includes(object)) ownedObjects.push(object);
      for (const object of ownedObjects) if (World.getObjects().includes(object)) core.ObjectManager.deregister(object,true);
      if(position && actors[0]) for(const npc of [...World.getNpcs(),...World.getAddNPCQueue(),...World.getRemoveNPCQueue()]) {
        if (!priorNpcs.has(npc) && npc.getId()===Common.npcId(Common.data.pyres.spirit) && npc.getLocation().equals(position)
          && npc.getPrivateArea()===actors[0].getPrivateArea() && !ownedNpcs.includes(npc)) ownedNpcs.push(npc);
      }
      for (const npc of ownedNpcs) {
        for (const queue of [World.getAddNPCQueue(),World.getRemoveNPCQueue()]) { const i=queue.indexOf(npc); if(i>=0) queue.splice(i,1); }
        if (npc.isRegistered()) World.getNpcs().remove(npc);
      }
      for (const p of actors) { core.TaskManager.cancelTasks(p); core.TaskManager.cancelTasks(p.getIndex()); if (p.isRegistered()) World.getPlayers().remove(p); }
      for (const item of created) assert.equal(World.getItems().includes(item),false);
      for (const object of ownedObjects) assert.equal(World.getObjects().includes(object),false);
      for (const npc of ownedNpcs) assert.equal(npc.isRegistered(),false);
      for (const p of actors) assert.equal(p.isRegistered(),false);
    } catch (error) { failure=error; }
    try { if (started) PluginManager.emitServerShutdown({}); }
    catch (error) { failure=failure ? new AggregateError([failure,error],'cleanup and shutdown failed') : error; }
    try { Common.init(fakeApi); }
    finally { if (oldBots===undefined) delete process.env.DISABLE_PLAYER_BOTS; else process.env.DISABLE_PLAYER_BOTS=oldBots; }
    if (failure) throw failure;
  });
  process.env.DISABLE_PLAYER_BOTS='1';
  PluginManager.loadFromDirectory(path.resolve(__dirname,'../plugins'));
  assert.notEqual(Common.api,fakeApi,'the real plugin registration replaced the fake API');
  assert.equal(Common.core.ItemOnGroundManager,core.ItemOnGroundManager);
  RegionManager.loadMapFiles(3506,3315);
  core.ObjectDefinition.init();
  new (require('../dist/game/definition/loader/impl/NpcDefinitionLoader').NpcDefinitionLoader)().load();
  started=true; PluginManager.emitServerStartup({});
  assert.equal(Pyres.pyres.size,0,'no inherited pyre is in use');
  function actor(name) {
    const channel={kind:'test',remoteAddress:'127.0.0.1',isOpen:()=>true,send:()=>true,close(){},onData(){},onError(){},onClose(){}};
    const session=new PlayerSession(channel), p=new Player(session); session.setPlayer(p);
    p.setUsername(name); p.setLongUsername(core.Misc.stringToLongBigInt(name)); assert.notEqual(p.getLongUsername(),0n);
    t.mock.method(p,'onAdd',()=>{}); t.mock.method(p,'onRemove',()=>{}); actors.push(p);
    p.setAttribute('bot-skip-persistence',true); p.setLocation(new Location(3506,3315,0));
    assert.equal(World.getPlayers().add(p),true); assert.equal(World.getPlayers().get(p.getIndex()),p);
    assert.ok(p.getIndex()>0 && p.getIndex()<2048);
    p.getSkillManager().setMaxLevels(core.Skill.HITPOINTS,99,false);
    p.getSkillManager().setExperience(core.Skill.HITPOINTS,core.SkillManager.getExperienceForLevel(99)); p.setHitpoints(99);
    p.setAutoRetaliate(false);
    p.getSkillManager().setMaxLevels(core.Skill.FIREMAKING,99,false);
    p.getSkillManager().setExperience(core.Skill.FIREMAKING,core.SkillManager.getExperienceForLevel(99));
    p.getSkillManager().setCurrentLevel(core.Skill.FIREMAKING,99,false);
    return p;
  }
  const owner=actor('pyreowner'), observer=actor('pyreobserver');
  assert.notEqual(owner.getLongUsername(),observer.getLongUsername());
  assert.equal(owner.getPrivateArea(),observer.getPrivateArea());
  const quests=require('../plugins/quests/QuestRuntime').getRegisteredQuests();
  const quest=quests.filter(q=>q.key==='shades_of_mortton').at(-1); assert.ok(quest); quest.setStage(owner,70);
  const query={player:owner,key:'shades_of_mortton'}; PluginManager.createApi('pyre-stage-check').emitCustomEvent('quest:get-stage',query); assert.ok(query.stage>=70);
  const logs=Common.objId('magic_logs_pyre'), remains=Common.objId('shade_bones5'), tinder=Common.objId('tinderbox');
  assert.equal(Common.data.pyres.rewardDespawnTicks,500,'authored reward lifetime is 500 cycles');
  for (const id of [logs,remains,tinder]) owner.getInventory().add(new core.Item(id,1),false);
  assert.ok(owner.getSkillManager().getCurrentLevel(core.Skill.FIREMAKING)>=80);
  position=new Location(3506,3315,0);
  assert.equal([...priorObjects].some(object=>object.getLocation().equals(position)),false,'test tile has no prior dynamic object');
  const empty=new core.GameObject(Common.locId('temple_pyre'),position,10,0,null);
  function useItem(object,id) {
    const slot=owner.getInventory().getSlotForItemId(id), item=owner.getInventory().get(slot);
    assert.ok(item && item.getId()===id && !item.getDefinition().isNoted());
    const at=object.getLocation();
    return PluginManager.emitItemOnObject({player:owner,object,objectId:object.getId(),item,itemId:id,itemSlot:slot,
      interfaceType:149,location:{x:at.getX(),y:at.getY(),z:at.getZ()},handled:false});
  }
  assert.equal(useItem(empty,logs),true); assert.equal(owner.getInventory().getAmount(logs),0);
  const key=`${position.getX()},${position.getY()},${position.getZ()}`; let use=Pyres.pyres.get(key); assert.ok(use);
  ownedObjects.push(use.object);
  assert.equal(useItem(use.object,remains),true); assert.equal(owner.getInventory().getAmount(remains),0);
  use=Pyres.pyres.get(key); assert.ok(use?.remains);
  const ready=use.object; ownedObjects.push(ready);
  const definition=core.ObjectDefinition.forPlayer(ready.getId(),owner), clickType=definition.getInteractions().indexOf('Light')+1;
  assert.ok(clickType>0,'the active object exposes Light'); let reward;
  assert.equal(World.getItems().some(item=>item.getOwner()===owner.getUsername()),false,'no existing owner stack can merge');
  PluginManager.createApi('pyre-reward-observer').onCustomEvent('shades-of-mortton:cremated',e=>{ if(e.player===owner) reward=e.reward; });
  const submit=core.TaskManager.submit.bind(core.TaskManager), later=Common.later;
  t.mock.method(core.TaskManager,'submit',task=>{ if(captureTask) ownedTasks.push(task); return submit(task); });
  t.mock.method(Common,'later',(delay,action)=>{ captureTask=true; try { return later(delay,action); } finally { captureTask=false; } });
  assert.equal(PluginManager.emitObjectInteraction({player:owner,object:ready,objectId:ready.getId(),definition,clickType,handled:false}),true);
  function worldTurn() {
    for (const npc of [...World.getAddNPCQueue(),...World.getRemoveNPCQueue()]) if (!priorNpcs.has(npc)
      && npc.getId()===Common.npcId(Common.data.pyres.spirit) && npc.getLocation().equals(position)
      && npc.getPrivateArea()===owner.getPrivateArea() && !ownedNpcs.includes(npc)) ownedNpcs.push(npc);
    World.process();
    for (const npc of World.getNpcs()) if (!priorNpcs.has(npc) && npc.getId()===Common.npcId(Common.data.pyres.spirit)
      && npc.getLocation().equals(position) && npc.getPrivateArea()===owner.getPrivateArea() && !ownedNpcs.includes(npc)) ownedNpcs.push(npc);
    for (const object of World.getObjects()) if (!priorObjects.has(object) && object.getLocation().equals(position) && !ownedObjects.includes(object)) ownedObjects.push(object);
  }
  for(let i=0;i<30 && !reward;i++) worldTurn();
  assert.ok(reward,'registered Light produced a cremation reward');
  const manager=core.ItemOnGroundManager, items=World.getItems();
  const ground=items.find(item=>item.getOwner()===owner.getUsername() && item.getItem().getId()===reward.id);
  assert.ok(ground,'the actual reward was registered'); created.push(ground);
  const tile=ground.getPosition(), area=owner.getPrivateArea();
  assert.equal(ground.getPrivateArea(),area); assert.ok(tile.getDistance(position)<=Common.data.pyres.standReach);
  if (!tile.equals(position)) assert.ok(core.MapObjects.get(Common.locId(Common.data.pyres.stand),tile,area),'reward is on an actual cache stand');
  const fiyr=Common.data.pyres.remains.shade_bones5;
  const allowedKeys=fiyr.keys.flatMap(([,keys])=>keys.map(name=>Common.objId(`shadekey_${name}`)));
  assert.ok(reward.id===995 || allowedKeys.includes(reward.id),'actual reward is a Fiyr coin/key result');
  if(reward.id===995) assert.ok(reward.amount>=fiyr.coins[0] && reward.amount<=fiyr.coins[1]);
  else assert.equal(reward.amount,1);
  assert.ok(reward.amount>0); assert.equal(ground.getItem().getAmount(),reward.amount);
  assert.equal(Pyres.pyres.has(key),false,'the registered burn completed and released the pyre');
  const initialAge=ground.getTick(), initialCycle=World.getProcessCycle(), agedCycle=ground.getAgedCycle();
  t.diagnostic(`pyre-reward-start ${JSON.stringify({age:initialAge,worldCycle:initialCycle,agedCycle,position:[tile.getX(),tile.getY(),tile.getZ()]})}`);
  assert.equal(manager.getGroundItem(owner.getUsername(),reward.id,tile,area),ground);
  assert.equal(manager.canSee(owner,ground),true); assert.equal(manager.canSee(observer,ground),false);
  assert.equal(manager.getGroundItem(observer.getUsername(),reward.id,tile,area),null);
  const take=manager.takeOperation(reward.id); assert.ok(take>0,'active cache exposes Take');
  assert.equal(manager.canOperate(owner,ground,take),true); assert.equal(manager.canOperate(observer,ground,take),false);
  function checkActors() {
    for(const p of [owner,observer]) {
      assert.equal(p.isRegistered(),true); assert.equal(World.getPlayers().get(p.getIndex()),p);
      assert.ok(p.getHitpoints()>0); assert.equal(p.getPrivateArea(),area); assert.equal(p.getLocation().getZ(),tile.getZ());
      assert.ok(p.getLocation().getDistance(tile)<=15); assert.equal(p.getInteractingMobile()==null,true);
    }
  }
  checkActors();
  const publicControl=manager.registerLocation(owner,new core.Item(core.ItemIdentifiers.RAKE,1),new Location(3507,3315,0),area,{public:true}); created.push(publicControl);
  assert.equal(manager.canSee(observer,publicControl),true,'observer can see an ordinary public item');
  const ordinary=manager.registerLocation(owner,new core.Item(core.ItemIdentifiers.SPADE,1),new Location(3508,3315,0),area,{goesGlobal:false}); created.push(ordinary);
  assert.equal(ordinary.getDespawnDelay(),300); assert.ok(ground.getTick()<299);
  for(let i=0;i<300 && ordinary.getTick()<299;i++) worldTurn();
  assert.equal(ordinary.getTick(),299); assert.ok(items.includes(ordinary)); worldTurn();
  assert.equal(items.includes(ordinary),false,'the ordinary 300-cycle control expired');
  assert.ok(items.includes(ground),'the cremation reward survives the ordinary expiry');
  assert.equal(ground.getDespawnDelay(),500);
  for(let i=0;i<500 && ground.getTick()<499;i++) worldTurn();
  assert.equal(ground.getTick(),499);
  assert.equal(ground.getTick()-initialAge,World.getProcessCycle()-initialCycle,'age advances once per World turn');
  assert.ok(items.includes(ground)); checkActors(); assert.equal(manager.canSee(owner,ground),true); assert.equal(manager.canSee(observer,ground),false);
  assert.equal(manager.canOperate(owner,ground,take),true); assert.equal(manager.canOperate(observer,ground,take),false);
  worldTurn(); assert.equal(ground.getTick(),500); assert.equal(items.includes(ground),false,'the reward expires at age 500');
});

test('a cremation key is asked as minigame:points (an answer is how many); coins are not asked', (t) => {
  const asked = [];
  let multiplier = 1;
  const emit = Common.api.emitCustomEvent;
  t.mock.method(Common.api, 'emitCustomEvent', function (name, payload) {
    if (name === 'minigame:points') {
      asked.push({ ...payload });
      payload.points *= multiplier;
    }
    return emit.call(this, name, payload);
  });
  const random = Math.random;
  try {
    for (const [roll, times, keys] of [[0, 1, 1], [0, 3, 3], [0.99, 3, 0]]) {
      multiplier = times;
      asked.length = 0;
      const p = burner();
      loaded(p);
      hooks.objects.get('Magic Pyre:Light')({ player: p, object: pyre('temple_pyre_bones_magic') });
      Math.random = () => roll;
      hooks.logout({ player: p });
      Math.random = random;
      const held = p.inventory.slots.filter((s) => s.amount > 0 && Common.keyOf(s.id)).reduce((sum, s) => sum + s.amount, 0);
      assert.equal(held, keys, `roll ${roll} x${times}`);
      assert.deepEqual(asked, keys ? [{ player: p, minigame: 'shades-of-mortton', points: 1 }] : []);
    }
  } finally {
    Math.random = random;
  }
});

/** Runs fn with World.getNpcsNear answering from `npcs` (radius and plane honoured) and World.getNpcs() refused. */
function withNpcsNear(World, npcs, fn) {
  const { getNpcs, getNpcsNear } = World;
  World.getNpcs = () => { throw new Error('walked every NPC slot'); };
  World.getNpcsNear = (at, radius) => npcs.filter((npc) => npc.getLocation().getZ() === at.getZ()
    && Math.max(Math.abs(npc.getLocation().getX() - at.getX()), Math.abs(npc.getLocation().getY() - at.getY())) <= radius);
  try {
    return fn();
  } finally {
    World.getNpcs = getNpcs;
    World.getNpcsNear = getNpcsNear;
  }
}

test("shadows are looked for in their two regions only, and those hold every shadow spawn", () => {
  const spawns = require('../data/definitions/npc-spawns.json');
  const ids = new Set(Common.data.shades.map(({ shadow }) => Common.npcId(shadow)));
  const keys = new Set(Common.data.shades.map(({ shadow }) => shadow));
  const shadowSpawns = spawns.filter((s) => ids.has(s.id) || keys.has(s.key));
  assert.ok(shadowSpawns.length > 0);
  const inArea = (x, y, z) => Common.data.shadowAreas.some(([x0, y0, x1, y1, az]) => az === z && x >= x0 && x <= x1 && y >= y0 && y <= y1);
  for (const s of shadowSpawns) assert.ok(inArea(s.x, s.y, s.level ?? 0), `shadow spawn at ${s.x},${s.y},${s.level} is in a shadow area`);

  const at = (shadow, x, y, index) => Object.assign(shadow, { getLocation: () => new Location(x, y, 0), getIndex: () => index });
  const catacombs = at(fakeShadow(Common.npcId('shadeshadow_level3')), 3472, 9705, 7);
  const elsewhere = at(fakeShadow(Common.npcId('shadeshadow_level3')), 3222, 3218, 3);
  catacombs.target = {};
  elsewhere.target = {};
  Shades.watch([]);
  withNpcsNear(core.World, [catacombs, elsewhere], () => Shades.process());
  assert.equal(catacombs.transform, Common.npcId('shade_level3'), 'the catacombs shadow was found and rose to fight');
  assert.equal(elsewhere.transform, null, 'one outside the areas is not watched');
  Shades.risen.delete(catacombs);
  Shades.watch([]);
});

test("shadowReach covers a shadow's wander radius and how far a fight can lead it from its spawn", () => {
  const { NpcSpawnDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcSpawnDefinitionLoader');
  const spawns = require('../data/definitions/npc-spawns.json');
  const ids = new Set(Common.data.shades.map(({ shadow }) => Common.npcId(shadow)));
  for (const s of spawns.filter((each) => ids.has(each.id))) {
    assert.ok((s.radius ?? NpcSpawnDefinitionLoader.DEFAULT_WANDER_RADIUS) <= Common.data.shadowReach, `the shadow at ${s.x},${s.y} wanders within reach`);
  }
  for (const id of ids) {
    const follow = core.NpcDefinition.forId(id).getCombatFollowDistance();
    assert.ok(follow + 1 <= Common.data.shadowReach, `shadow ${id} is walked home within reach of its spawn (follow distance ${follow})`);
  }
});

test("a real shadow that walked out of its spawn region is still found, and rises when it fights", () => {
  // Review of #6062: the Loar shadow spawned at 3489,3267 can walk south to 3489,3263, below the region (y 3264+).
  const { NPC } = require('../dist/game/entity/impl/npc/NPC');
  const { PathFinder } = require('../dist/game/model/movement/path/PathFinder');
  const { World } = core;
  RegionManager.loadMapFiles(3489, 3267);
  const LOAR_SHADOW = Common.npcId('shadeshadow_level1');
  const walkOut = () => {
    const npc = new NPC(LOAR_SHADOW, new Location(3489, 3267, 0));
    npc.getMovementCoordinator().setRadius(5);
    assert.equal(World.getNpcs().add(npc), true);
    PathFinder.calculateWalkRoute(npc, 3489, 3263);
    for (let i = 0; i < 8 && !(npc.getLocation().getY() === 3263); i++) npc.getMovementQueue().process();
    assert.deepEqual([npc.getLocation().getX(), npc.getLocation().getY()], [3489, 3263], 'it walked out of the region by its real route');
    return npc;
  };
  const fight = (npc) => {
    const target = new NPC(LOAR_SHADOW, npc.getLocation().clone().add(0, -1));
    npc.getCombat().setTarget(target);
    return () => { npc.getCombat().setTarget(null); Shades.risen.delete(npc); World.getNpcs().removes(npc); };
  };

  // Never watched before (a fresh list), found there by a refresh: the widened area holds it.
  Shades.watch([]);
  const fresh = walkOut();
  const endFresh = fight(fresh);
  try {
    Shades.process();
    assert.equal(fresh.getId(), Common.npcId('shade_level1'), 'a refresh finds it outside the region and it rises');
  } finally { endFresh(); }

  // Watched while home, then walked further than any area: still the same watched NPC.
  const home = new NPC(LOAR_SHADOW, new Location(3489, 3267, 0));
  assert.equal(World.getNpcs().add(home), true);
  Shades.watch([]);
  Shades.process();
  home.moveTo(new Location(3400, 3200, 0));
  const endHome = fight(home);
  try {
    for (let i = 0; i < 100; i++) Shades.process();
    assert.equal(home.getId(), Common.npcId('shade_level1'), 'it is kept on the list across refreshes and rises');
  } finally { endHome(); Shades.watch([]); }
});

// Silver rewards: confirmed item set/mechanics; unconditional rates are explicitly
// provisional because the Wiki's listed probabilities sum to > 1 (see docs).
const Rewards = require('../plugins/minigames/shadesofmortton/Rewards.ShadesOfMortton');
function sequence(values) {
  let index = 0;
  return () => { assert.ok(index < values.length, 'unexpected RNG draw'); return values[index++]; };
}
function silverRoll(p, values, colour = 'bloodred') {
  return Rewards.rollSilver(p, colour, sequence(values));
}

test('silver tables contain every confirmed main item, resolved from cache, with no unreachable tail', () => {
  const expected = [1245,1259,4580,1289,1391,1345,1371,1317,1301,1333,1303,
    1125,1085,1147,1111,1073,1091,1199,1123,1183,1121,1113,
    3470,12851,1643,1731,560,565,3678,1515,1513,2722].sort((a,b)=>a-b);
  for (const colour of ['bloodred','brown','crimson','black','purple']) {
    const rows = Rewards.mainRows(colour, false, true);
    assert.deepEqual(rows.map(r=>r.id).sort((a,b)=>a-b),expected);
    const total = rows.reduce((s,r)=>s+r.weight,0);
    assert.ok(Math.abs(total-152)<1e-9);
    let start = 0;
    for (const row of rows) {
      const result = silverRoll(fakePlayer(), [0.99,0.99,(start+row.weight/2)/total,0],colour);
      assert.equal(result.id,row.id,core.ItemDefinition.forId(row.id).getName());
      assert.equal(result.amount,row.min);
      start += row.weight;
    }
  }
});

test('silver colours increase fine-cloth weight and decrease both noted log weights', () => {
  const cloth=Common.objId('fine_cloth'),yew=Common.objId('yew_logs'),magic=Common.objId('magic_logs');
  for (const [i,colour] of ['bloodred','brown','crimson','black','purple'].entries()) {
    for(const wealth of [false,true]){
      const rows=Rewards.mainRows(colour,wealth,true),q=Math.min(4,i+(wealth?2:0));
      assert.equal(rows.find(r=>r.id===cloth).weight,16+q);
      assert.ok(Math.abs(rows.find(r=>r.id===yew).weight-3*(5-q)/5)<1e-9);
      assert.ok(Math.abs(rows.find(r=>r.id===magic).weight-2*(5-q)/5)<1e-9);
      assert.ok(rows.filter(r=>[yew,magic].includes(r.id)).every(r=>r.noted));
    }
  }
});

test('all charged/uncharged and imbued wealth rings count only when worn', () => {
  for (const id of [2572,11980,11982,11984,11986,11988,12785,20786,20787,20788,20789,20790]) {
    const p=fakePlayer();p.inventory.add(new core.Item(id,1));
    assert.equal(Rewards.wearingWealth(p),false);
    const items=[];items[core.Equipment.RING_SLOT]=new core.Item(id,1);
    p.getEquipment=()=>({getItems:()=>items,getAmount:()=>0});
    assert.equal(Rewards.wearingWealth(p),true);
  }
});

test('locks are the first gate, colour-specific, and wealth improves the gate', () => {
  const colours=['bloodred','brown','crimson','black','purple'];
  for(const [i,colour] of colours.entries())for(const wealth of [false,true]){
    const p=fakePlayer();
    if(wealth){const items=[];items[core.Equipment.RING_SLOT]=new core.Item(2572,1);p.getEquipment=()=>({getItems:()=>items});}
    const odds=63-i-(wealth?2:0);
    assert.equal(silverRoll(p,[(1-1e-6)/odds],colour).id,Common.objId('shades_lock_silver'));
    assert.notEqual(silverRoll(p,[1/odds,0.99,0,0],colour).id,Common.objId('shades_lock_silver'));
  }
});

test('scroll gate chooses the first book, then the corresponding runescroll after receipt', () => {
  for (const [i,book] of Rewards.BOOKS.entries()) {
    const p=fakePlayer(),value=i===0?0:0.999;
    const first=silverRoll(p,[0.99,0,value]);
    assert.equal(first.id,Common.objId(book.book));
    assert.equal(first.receivedAttribute,book.received);
    assert.equal(p.getAttribute(book.received),undefined,'a roll is not a receipt');
    p.setAttribute(book.received,true);
    assert.equal(silverRoll(p,[0.99,0,value]).id,Common.objId(book.scroll));
    p.setAttribute(book.received,false);
    p.banks[1]=container();p.banks[1].add(new core.Item(Common.objId(book.book),1));
    assert.equal(silverRoll(p,[0.99,0,value]).id,Common.objId(book.scroll),'existing bank book');
  }
});

test('clue capacity excludes the hard clue weight and resolves accepted rewards into boxes', () => {
  const emit=Common.api.emitCustomEvent;
  try {
    Common.api.emitCustomEvent=(name,q)=>{
      if(name==='treasure-trails:can-receive')q.allowed=false;
      else emit(name,q);
    };
    assert.notEqual(silverRoll(fakePlayer(),[0.99,0.99,84/150,0]).id,2722);
    Common.api.emitCustomEvent=(name,q)=>{
      if(name==='treasure-trails:can-receive')q.allowed=true;
      if(name==='treasure-trails:clue-item')q.itemId=core.ItemIdentifiers.SCROLL_BOX_HARD_;
    };
    const rows=Rewards.mainRows('bloodred',false,true),i=rows.findIndex(r=>r.id===2722);
    const before=rows.slice(0,i).reduce((s,r)=>s+r.weight,0);
    assert.equal(silverRoll(fakePlayer(),[0.99,0.99,(before+1)/152,0]).id,core.ItemIdentifiers.SCROLL_BOX_HARD_);
    assert.ok(!Rewards.mainRows('bloodred',false,false).some(r=>r.id===2722));
  } finally {Common.api.emitCustomEvent=emit;}
});

test('Flamtaer bag replaces paste only when absent from inventory, equipment and every bank tab', () => {
  const id=Common.objId('flamtaer_bag'),p=fakePlayer();
  assert.equal(Rewards.rollSecondary(p,()=>0).id,id);
  assert.equal(Rewards.rollSecondary(p,()=>0.5),null);
  p.banks[2]=container();p.banks[2].add(new core.Item(id,0));
  assert.equal(Rewards.rollSecondary(p,()=>0).id,id,'zero placeholders are not bags');
  p.banks[2].add(new core.Item(id,1));
  assert.equal(Rewards.rollSecondary(p,()=>0),null);
  p.banks=[];p.inventory.add(new core.Item(id,1));
  assert.equal(Rewards.rollSecondary(p,()=>0),null);
});

test('a successful silver chest consumes one matching key and logs locks and bag rewards', (t) => {
  const p=fakePlayer(),book=Rewards.BOOKS[0],bag=Common.objId('flamtaer_bag');
  p.inventory.add(new core.Item(key('silver','bloodred'),1));
  t.mock.method(Math,'random',()=>0); // locks gate
  const chest=loc('shadechest_silver_bloodred',3461,9694);
  hooks.objects.get('Silver Chest:Open')({player:p,object:chest});
  assert.equal(p.inventory.getAmount(key('silver','bloodred')),0);
  assert.equal(p.inventory.getAmount(Common.objId('shades_lock_silver')),1);
  assert.equal(p.inventory.getAmount(bag),1);
  assert.equal(p.inventory.getAmount(Common.objId('swamppaste')),0);
  assert.ok(hooks.events.emitted.some(([n,q])=>n==='collection-log:obtain'&&q.player===p&&q.itemId===bag));
  Catacombs.forgetZealots({player:p});
});

test('a failed silver opening keeps its key and first-book eligibility', (t) => {
  const p=fakePlayer(),book=Rewards.BOOKS[0];
  p.inventory=container(1);p.inventory.add(new core.Item(key('silver','bloodred'),1));
  // lock miss, scroll hit, swamp book; coin roll; paste; bag hit.
  t.mock.method(Math,'random',sequence([0.99,0,0,0,0,0]));
  hooks.objects.get('Silver Chest:Open')({player:p,object:loc('shadechest_silver_bloodred',3461,9694)});
  assert.equal(p.inventory.getAmount(key('silver','bloodred')),1);
  assert.equal(p.getAttribute(book.received),undefined);
  assert.equal(p.inventory.getAmount(Common.objId(book.book)),0);
  assert.equal(p.messages.at(-1),Common.message('noRoom'));
});

test('each first book awards its scroll once, with capacity and stale-item checks', () => {
  for(const book of Rewards.BOOKS){
    const p=fakePlayer(),id=Common.objId(book.book),scroll=Common.objId(book.scroll);
    const read=hooks.objects.get(core.ItemDefinition.forId(id).getName()+':Read');
    read({player:p,itemId:id,handled:false});
    assert.equal(p.inventory.getAmount(scroll),0,'not held');
    p.inventory=container(1);p.inventory.add(new core.Item(id,1));
    read({player:p,itemId:id,handled:false});
    assert.equal(p.getAttribute(book.read),undefined,'full inventory keeps eligibility');
    p.inventory=container();p.inventory.add(new core.Item(id,1));
    read({player:p,itemId:id,handled:false});read({player:p,itemId:id,handled:false});
    assert.equal(p.inventory.getAmount(scroll),1);
    assert.equal(p.inventory.getAmount(id),1,'book remains');
    assert.equal(p.getAttribute(book.received),true);
  }
});

test('receiving the first silver book commits its persisted receipt only after delivery', (t) => {
  const p=fakePlayer(),book=Rewards.BOOKS[0];
  p.inventory.add(new core.Item(key('silver','bloodred'),1));
  // Lock miss; scroll gate hit; swamp book; coin amount; paste amount; bag miss; zealot miss.
  t.mock.method(Math,'random',sequence([0.99,0,0,0,0,0.99,0.99]));
  hooks.objects.get('Silver Chest:Open')({player:p,object:loc('shadechest_silver_bloodred',3461,9694)});
  assert.equal(p.inventory.getAmount(key('silver','bloodred')),0);
  assert.equal(p.inventory.getAmount(Common.objId(book.book)),1);
  assert.equal(p.getAttribute(book.received),true);
  assert.equal(p.inventory.getAmount(Common.objId('swamppaste')),25);
});

test('silver chest noted logs deliver notes and calculate coins using the unnoted value', (t) => {
  const p=fakePlayer();p.inventory.add(new core.Item(key('silver','bloodred'),1));
  const rows=Rewards.mainRows('bloodred',false,true),id=Common.objId('yew_logs'),index=rows.findIndex(r=>r.id===id);
  const before=rows.slice(0,index).reduce((s,r)=>s+r.weight,0);
  t.mock.method(Math,'random',sequence([0.99,0.99,(before+1)/152,0.999,0,0,0.99,0.99]));
  hooks.objects.get('Silver Chest:Open')({player:p,object:loc('shadechest_silver_bloodred',3461,9694)});
  assert.equal(p.inventory.getAmount(core.ItemDefinition.forId(id).getNoteId()),10);
  assert.equal(p.inventory.getAmount(id),0);
  const worth=Common.core.CacheDefinitions.getItem(id).price*10;
  assert.equal(p.inventory.getAmount(995),Math.max(0,Math.floor((3600-worth)/3)));
});

test('silver scroll gates reflect every colour and the worn wealth modifier', () => {
  for(const [i,colour] of ['bloodred','brown','crimson','black','purple'].entries())for(const wealth of [false,true]){
    const p=fakePlayer();
    if(wealth){const items=[];items[core.Equipment.RING_SLOT]=new core.Item(2572,1);p.getEquipment=()=>({getItems:()=>items});}
    const odds=76-i-(wealth?2:0);
    assert.equal(silverRoll(p,[0.99,(1-1e-6)/odds,0],colour).id,Common.objId('shades_swamp_diary'));
    assert.notEqual(silverRoll(p,[0.99,1/odds,0,0],colour).id,Common.objId('shades_swamp_diary'));
  }
});


// Production input path for #6658: the same bronze loc id is used for the surface exit and two inner doors.
describe('native Shade Catacombs exit', () => {
  const h = require('./quest-capture-harness.cjs');
  const EXIT = { id: 4106, x: 3493, y: 9726 };
  const OUTSIDE = [3485, 3322, 0];
  const position = f => { const at = f.player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };
  before(async () => {
    h.key = 'shades_of_mortton';
    const world = require('../dist/game/definition/WorldDefinition'), read = world.readWorldConfig;
    const config = mock.method(world, 'readWorldConfig', (...args) => {
      const actual = read(...args);
      return { ...actual, plugins: { ...actual.plugins, WorldAdmin: false } };
    });
    try { await h.setup([[3493, 9725], [3485, 3320]]); } finally { config.mock.restore(); }
  });
  after(() => h.teardown());
  const actor = (t, at = [3493, 9725, 0], items = []) => h.actor(t, { at, items, done: [] });
  async function open(f, door = EXIT) {
    await h.dispatch(f, { type: 'object_option', id: door.id, x: door.x, y: door.y, clickType: 1 });
    h.ticks(f, 4);
  }

  test('leaving through the mapped exit needs no key', async t => {
    const f = actor(t);
    await open(f);
    assert.deepEqual(position(f), OUTSIDE);
  });

  for (const [x, toX] of [[3482, 3481], [3504, 3505]]) {
    test(`internal bronze door at${x},9723 retains its key gate and free return`, async t => {
      const f = actor(t, [x, 9723, 0]);
      const door = { id: EXIT.id, x, y: 9723 }, bronzeKey = Common.objId('shadekey_bronze_bloodred');
      await open(f, door);
      assert.deepEqual(position(f), [x, 9723, 0]);
      assert.ok(f.messages.some(({ text }) => text === 'You need a key to open this door.'));
      f.player.getInventory().adds(bronzeKey, 1);
      await open(f, door);
      assert.deepEqual(position(f), [toX, 9723, 0]);
      assert.equal(f.player.getInventory().getAmount(bronzeKey), 1);
      f.player.getInventory().deleteNumber(bronzeKey, 1);
      await open(f, door);
      assert.deepEqual(position(f), [x, 9723, 0]);
    });
  }

  test('a stale remote or wrong-plane exit callback cannot pull a player outside', t => {
    const f = actor(t, [3493, 9719, 0]);
    const object = h.core.MapObjects.get(EXIT.id, new Location(EXIT.x, EXIT.y, 0), null);
    const callback = () => Catacombs.tombDoor({ player: f.player, object });
    callback();
    assert.deepEqual(position(f), [3493, 9719, 0]);
    f.player.setLocation(new Location(3493, 9725, 1));
    callback();
    assert.deepEqual(position(f), [3493, 9725, 1]);
  });

  test('the actual mapped exit leads to the accessible surface, keeping the key', async t => {
    const bronzeKey = Common.objId('shadekey_bronze_bloodred');
    const f = actor(t, [3493, 9725, 0], [bronzeKey]);
    const object = h.core.MapObjects.get(EXIT.id, new Location(EXIT.x, EXIT.y, 0), null);
    assert.ok(object, 'the real cache map contains the exit');
    assert.deepEqual([object.getType(), object.getFace()], [0, 1]);
    await open(f);
    assert.deepEqual(position(f), OUTSIDE);
    assert.equal(f.player.getInventory().getAmount(bronzeKey), 1);
    assert.equal(h.core.RegionManager.getClipping(...OUTSIDE, null), 0, 'outside the wooden doors footprint');
    await h.dispatch(f, { type: 'move', worldX: 3480, worldY: 3317, modifierFlags: 0, run: false });
    h.ticks(f, 20);
    assert.deepEqual(position(f), [3480, 3317, 0], 'normal movement walks around the mound without ignoring collision');
    assert.equal(f.player.hasFlag('movement:ignore-clipping'), false);
  });
});

// Last: it loads the NPC definitions.
test("every shadow rises to fight with its shade's animations, never the human ones (issue #793)", () => {
  const { NPC } = require('../dist/game/entity/impl/npc/NPC');
  const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
  new NpcDefinitionLoader().load();
  const pairs = [[1276, 1277], [1279, 1280], [1281, 1282], [1283, 1284], [1285, 1286], [6143, 10589]];
  assert.deepEqual(Common.data.shades.map(({ shadow, shade }) => [Common.npcId(shadow), Common.npcId(shade)]), pairs);
  for (const [shadowId, shadeId] of pairs) {
    const npc = new NPC(shadowId, new Location(3489, 3267, 0));
    assert.equal(core.World.getNpcs().add(npc), true);
    const shown = [];
    npc.performAnimation = (animation) => shown.push(animation.getId());
    const roles = () => {
      const definition = npc.getCurrentDefinition();
      return [definition.getAttackAnim(), definition.getDefenceAnim(), definition.getDeathAnim()];
    };
    assert.ok(!roles().some((id) => [422, 424, 836].includes(id)), `shadow ${shadowId}`);
    npc.getCombat().setTarget(new NPC(shadowId, new Location(3489, 3266, 0)));
    Shades.watch([npc]);
    try {
      Shades.process();
      assert.equal(npc.getId(), shadeId);
      assert.deepEqual(shown, [1288], 'shade_rise');
      assert.deepEqual(roles(), [1283, 1286, 1287], `shade ${shadeId}`);
    } finally {
      npc.getCombat().setTarget(null);
      Shades.risen.delete(npc);
      core.World.getNpcs().removes(npc);
      Shades.watch([]);
    }
  }
});
