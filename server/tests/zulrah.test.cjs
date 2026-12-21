// Run after `yarn build`: node --test tests/zulrah.test.cjs
const assert = require('node:assert/strict');
const { test, before } = require('node:test');

const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { RegionManager } = require('../dist/game/collision/RegionManager');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { TaskManager } = require('../dist/game/task/TaskManager');
const { Location } = require('../dist/game/model/Location');
const { ObjectDefinition } = require('../dist/game/definition/ObjectDefinition');
const { ItemDefinition } = require('../dist/game/definition/ItemDefinition');
const { ItemIdentifiers } = require('../dist/util/ItemIdentifiers');
const { Equipment } = require('../dist/game/model/container/impl/Equipment');
const { CombatRange } = require('../dist/game/content/combat/CombatRange');
const { MeleeCombatMethod } = require('../dist/game/content/combat/method/impl/MeleeCombatMethod');
const Shared = require('../plugins/bosses/zulrah/Shared.Zulrah');
const Rotations = require('../plugins/bosses/zulrah/Rotations.Zulrah');
const Fight = require('../plugins/bosses/zulrah/Fight.Zulrah');
const Hazards = require('../plugins/bosses/zulrah/Hazards.Zulrah');
const Shrine = require('../plugins/bosses/zulrah/Shrine.Zulrah');
const Access = require('../plugins/bosses/zulrah/Access.Zulrah');
const NpcDrops = require('../plugins/npcs/NpcDrops.plugin');

const hooks = { objects: {}, npcs: {}, prompts: [], custom: {}, attack: [], drops: [], death: [], npcDeath: [], emitted: [], questStages: new Map() };
let nextIndex = 1;

function fakeNpc(id, x, y) {
  const npc = {
    id, index: nextIndex++, location: new Location(x, y, 0), hp: 500, registered: true, anims: [], transform: -1,
    flags: new Set(), target: null, facing: null,
    getId: () => (npc.transform !== -1 ? npc.transform : id),
    getIndex: () => npc.index,
    getLocation: () => npc.location,
    getAsPlayer: () => null,
    moveTo(location) { npc.location = location; },
    getSize: () => (Shared.FORM_IDS.has(id) ? 5 : 1),
    getHitpoints: () => npc.hp,
    setHitpoints(value) { npc.hp = value; },
    isRegistered: () => npc.registered,
    isPlayer: () => false,
    isNpc: () => true,
    getAsNpc: () => npc,
    setArea() {},
    getPrivateArea: () => null,
    setFlag(flag) { npc.flags.add(flag); },
    setNpcTransformationId(value) { npc.transform = value; },
    setMobileInteraction(mobile) { npc.facing = mobile; },
    getInteractingMobile: () => npc.facing,
    performAnimation(animation) { npc.anims.push(animation.getId()); },
    getMovementQueue: () => ({ setBlockMovement() {} }),
    getCombat: () => ({
      attack(target) { npc.target = target; },
      getTarget: () => npc.target,
      setAttackDelay() {},
      getLastAttack: () => ({ reset() {} }),
      getHitQueue: () => ({ addPendingDamage: (hits) => { npc.hp -= hits.reduce((sum, hit) => sum + hit.getDamage(), 0); } }),
    }),
  };
  return npc;
}

function fakeApi() {
  return {
    core: PluginManager.getCoreApi(),
    persistAttribute() {},
    registerNpcCombatMethodProvider() {},
    onPlayerLogin() {},
    onObjectInteraction: (name, actions) => {
      if (typeof name === 'function') (hooks.objects.any ??= []).push(name);
      else hooks.objects[name] = actions;
    },
    onNpcInteraction: (name, actions) => { hooks.npcs[name] = actions; },
    onItemAction: () => {},
    onNpcDeath: (handler) => hooks.npcDeath.push(handler),
    onCustomEvent: (name, handler) => (hooks.custom[name] ??= []).push(handler),
    emitCustomEvent: (name, payload) => {
      if (name === 'quest:get-stage' && hooks.questStages.has(payload.key)) payload.stage = hooks.questStages.get(payload.key);
      hooks.emitted.push([name, payload]);
      for (const fn of hooks.custom[name] ?? []) fn(payload);
    },
    onNpcDialogueCondition: (fn) => { hooks.condition = fn; },
    onNpcHitModify() {},
    onCanAttack: (handler) => hooks.attack.push(handler),
    onPlayerDeathItemDrop: (handler) => hooks.drops.push(handler),
    onPlayerDeathDrops() {},
    onPlayerDeath: (handler) => hooks.death.push(handler),
    registerCommand() {},
    sendMultiChatboxPrompt: (player, title, ...args) => hooks.prompts.push({ player, title, args }),
    spawnNpc: ({ id, x, y }) => fakeNpc(id, x, y),
    removeNpc: (npc) => { npc.registered = false; },
  };
}

function fakeInventory() {
  const items = new Map();
  let slots = 28;
  return {
    items,
    setFreeSlots(value) { slots = value; },
    getFreeSlots: () => slots,
    contains: (id) => items.has(id),
    getAmount: (id) => items.get(id) ?? 0,
    getAddableAmount: (item) => Math.min(item.getAmount(), 2147483647 - (items.get(item.getId()) ?? 0)),
    add(item) {
      if (!items.has(item.getId())) slots--;
      items.set(item.getId(), (items.get(item.getId()) ?? 0) + item.getAmount());
    },
    delete(id, amount) { items.set(id, (items.get(id) ?? 0) - amount); },
    refreshItems() {},
  };
}

function fakePlayer() {
  const attributes = new Map();
  const varbits = new Map();
  const inventory = fakeInventory();
  const sounds = [];
  const areaSounds = [];
  const p = {
    location: new Location(2213, 3056, 0), area: null, messages: [], statements: [], damage: [], sounds, areaSounds, target: null,
    dialogueActive: true, hp: 99, inventory,
    isPlayer: () => true,
    isNpc: () => false,
    getIndex: () => 7,
    getAsPlayer: () => p,
    isRegistered: () => true,
    getLocation: () => p.location,
    getSize: () => 1,
    moveTo(location) { p.location = location; },
    getArea: () => p.area,
    setArea(area) { p.area = area; },
    getPrivateArea: () => p.area,
    getHitpoints: () => p.hp,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getInventory: () => inventory,
    sendMessage: (message) => p.messages.push(message),
    getDialogueManager: () => ({ isActive: () => p.dialogueActive, startDialogues: (chain) => p.statements.push(chain) }),
    getCombat: () => ({
      getTarget: () => p.target,
      reset() { p.target = null; },
      getHitQueue: () => ({ addPendingDamage: (hits) => p.damage.push(...hits.map((hit) => hit.getDamage())) }),
    }),
    getPacketSender() {
      const sender = {
        sendVarbit: (id, value) => { varbits.set(id, value); return sender; },
        getVarbit: (id) => varbits.get(id) ?? 0,
        getVarp: () => 0,
        sendSubInterface: () => sender,
        sendSound: (id, volume, delay) => { sounds.push({ id, volume, delay }); return sender; },
        sendAreaSound: (id, x, y, z, loops, delay, radius) => { areaSounds.push({ id, x, y, z, loops, delay, radius }); return sender; },
      };
      return sender;
    },
  };
  return p;
}

function ticks(count) {
  for (let i = 0; i < count; i++) TaskManager.process();
}

before(async () => {
  await CachePipeline.initialize();
  RegionManager.init();
  ObjectDefinition.init();
  require('../plugins/items/ItemDefinitionLoader.plugin').register({ log() {}, onPlayerLogin() {}, registerContentEndpoint() {} });
  // The Wiki's Regicide requirement: boarding fixtures have reached Port Tyras unless a test says otherwise.
  hooks.questStages.set('regicide', 15);
  const api = fakeApi();
  Access.attach(api);
  Shrine(api);
});

function meleePlayer(id, x, y) {
  const items = [];
  items[Equipment.WEAPON_SLOT] = { getId: () => id };
  const player = {
    isPlayer: () => true,
    isNpc: () => false,
    getAsPlayer: () => player,
    getLocation: () => new Location(x, y, 0),
    getSize: () => 1,
    getPrivateArea: () => null,
    getCombat: () => null,
    getEquipment: () => ({ getItems: () => items }),
    getWeapon: () => ItemDefinition.forId(id).getWeaponInterface(),
  };
  return player;
}

test('dragon, crystal and noxious halberds reach Zulrah across the actual swamp collision', () => {
  const method = new MeleeCombatMethod();
  for (const id of [ItemIdentifiers.DRAGON_HALBERD, ItemIdentifiers.CRYSTAL_HALBERD, ItemIdentifiers.NOXIOUS_HALBERD]) {
    for (const [name, { spawn }] of Object.entries(Shared.POSITION)) {
      const zulrah = fakeNpc(Shared.NPC.GREEN, spawn.x, spawn.y);
      let checked = 0;
      for (let x = spawn.x - 2; x <= spawn.x + 6; x++) {
        for (let y = spawn.y - 2; y <= spawn.y + 6; y++) {
          const distance = Math.max(0, spawn.x - x, x - (spawn.x + 4), spawn.y - y, y - (spawn.y + 4));
          if (distance < 1 || distance > 2 || (RegionManager.getClipping(x, y, 0, null) & RegionManager.BLOCKED_MASK) !== 0) continue;
          const player = meleePlayer(id, x, y);
          assert.equal(method.attackDistance(player), 2, `${id} has halberd reach`);
          assert.equal(CombatRange.canReach(player, method, zulrah), true, `${id}, ${name}, tile ${x},${y}`);
          checked++;
        }
      }
      assert.ok(checked > 0, `${name} has walkable attack tiles`);
    }
  }
});

test('extended melee crosses low obstacles but respects projectile walls, range and unknown tiles', (t) => {
  const method = new MeleeCombatMethod();
  const player = meleePlayer(ItemIdentifiers.DRAGON_HALBERD, 100, 100);
  const target = fakeNpc(Shared.NPC.SNAKELING_MELEE, 102, 100);
  let clip = 0;
  t.mock.method(RegionManager, 'getClipping', (x, y) => x === 101 && y === 100 ? clip : 0);
  assert.equal(CombatRange.canReach(player, method, target), true, 'open ground');
  clip = RegionManager.BLOCKED_TILE | 0x100;
  assert.equal(CombatRange.canReach(player, method, target), true, 'water and low solid objects');
  for (const blocked of [RegionManager.PROJECTILE_TILE_BLOCKED, RegionManager.PROJECTILE_WEST_BLOCKED,
    RegionManager.UNKNOWN, RegionManager.UNLOADED_TILE]) {
    clip = blocked;
    assert.equal(CombatRange.canReach(player, method, target), false, `blocked by ${blocked.toString(16)}`);
  }
  clip = 0;
  target.moveTo(new Location(103, 100, 0));
  assert.equal(CombatRange.canReach(player, method, target), false, 'three tiles away');
  target.moveTo(new Location(102, 100, 1));
  assert.equal(CombatRange.canReach(player, method, target), false, 'another plane');
  target.moveTo(new Location(100, 100, 0));
  assert.equal(CombatRange.canReach(player, method, target), false, 'overlapping');
});

test('ordinary melee still needs an open cardinal edge', (t) => {
  const method = new MeleeCombatMethod();
  const player = meleePlayer(ItemIdentifiers.DRAGON_SCIMITAR, 100, 100);
  const target = fakeNpc(Shared.NPC.SNAKELING_MELEE, 101, 100);
  let clip = 0;
  t.mock.method(RegionManager, 'getClipping', (x) => x === 101 ? clip : 0);
  assert.equal(method.attackDistance(player), 1);
  assert.equal(CombatRange.canReach(player, method, target), true);
  clip = 0x80;
  assert.equal(CombatRange.canReach(player, method, target), false, 'west wall blocks the shared edge');
  clip = 0;
  target.moveTo(new Location(101, 101, 0));
  assert.equal(CombatRange.canReach(player, method, target), false, 'diagonal contact');
  target.moveTo(new Location(102, 100, 0));
  assert.equal(CombatRange.canReach(player, method, target), false, 'outside ordinary melee reach');
});

// ------------------------------------------------------------------ rotations

/**
 * The Wiki's rotation overview, phase by phase: place, form and the steps' kinds and counts.
 * Rotation 4's middle green phase is 5 Ranged attacks, as both rotation-4 runs in rsprox 3276 are.
 */
const WIKI = [
  ['middle red melee', 'middle blue magic4', 'south green ranged5 S S C C S S', 'middle red melee', 'west blue magic5',
    'south green C C C S S S S', 'south blue magic5 S C S C S', 'west green jad-ranged10 C C C C', 'middle red melee'],
  ['middle red melee', 'middle blue magic4', 'west green C C C S S S S', 'south blue magic5 S S C C S S', 'middle red melee',
    'east green ranged5', 'south blue magic5 S C S C S', 'west green jad-ranged10 C C C C', 'middle red melee'],
  ['east green ranged5 S S S', 'middle red C S C S C S melee', 'west blue magic5', 'south green ranged5', 'east blue magic5',
    'middle green C C C S S S', 'west green ranged5', 'middle blue magic5 C C S S S', 'east green jad-magic10', 'middle blue S S S S'],
  ['east blue S S S S magic6', 'south green ranged4 C C', 'west blue S S S S magic4', 'middle red melee C C', 'east green ranged4',
    'south green S S S S S S C C C', 'west blue magic5 S S S S', 'middle green ranged5', 'middle blue magic4 C C C',
    'east green jad-magic8', 'middle blue S S S S'],
];

function describe(phase) {
  const steps = phase.steps.filter(([kind]) => kind !== 'wait').map(([kind, ...args]) => {
    if (kind === 'clouds') return 'C';
    if (kind === 'snakeling') return 'S';
    if (kind === 'jad') return `jad-${args[0]}${args[1]}`;
    if (kind === 'melee') return 'melee';
    return `${kind}${args[0]}`;
  });
  return [phase.at, phase.form, ...steps].join(' ');
}

test('the four rotations follow the Wiki phase by phase', () => {
  Rotations.ROTATIONS.forEach((phases, index) => {
    assert.deepEqual(phases.map(describe), WIKI[index], `rotation ${index + 1}`);
  });
  assert.equal(describe(Rotations.OPENING), 'middle green C C C C', 'the fight opens with four barrages');
  assert.equal(describe(Rotations.CLOSING), 'middle green ranged5 C C C C', 'every rotation ends with ranged and barrages');
});

test('the fight opens, runs a rotation, closes it and picks the next', () => {
  const picks = [2, 0];
  const cursor = new Rotations.PhaseCursor(() => picks.shift());
  assert.equal(cursor.next(), Rotations.OPENING);
  const rotation3 = Rotations.ROTATIONS[2];
  for (const phase of rotation3) assert.equal(cursor.next(), phase);
  assert.equal(cursor.next(), Rotations.CLOSING);
  assert.equal(cursor.next(), Rotations.ROTATIONS[0][0], 'then the next rotation from its second phase');
});

test('every cloud and snakeling reaches the shrine island', () => {
  const walkable = (x, y) => (RegionManager.getClipping(x, y, 0, null) & RegionManager.BLOCKED_MASK) === 0;
  const touches = (x, y) => [-1, 0, 1].some((dx) => [-1, 0, 1].some((dy) => walkable(x + dx, y + dy)));
  const phases = [Rotations.OPENING, Rotations.CLOSING, ...Rotations.ROTATIONS.flat()];
  for (const phase of phases) {
    for (const [kind, tiles] of phase.steps) {
      // Some of Near-Reality's tiles sit on the shore by the island's tips; a cloud there still
      // covers the tip, and a snakeling there is one of the stuck ones the Wiki mentions.
      if (kind === 'snakeling') assert.ok(touches(...tiles), `snakeling at ${tiles}`);
      if (kind === 'clouds') {
        assert.ok(touches(tiles[0], tiles[1]), `cloud at ${tiles.slice(0, 2)}`);
        assert.ok(touches(tiles[2], tiles[3]), `cloud at ${tiles.slice(2)}`);
      }
    }
  }
  assert.ok(walkable(Shared.PLAYER_START.x, Shared.PLAYER_START.y), 'the boat leaves the player on the island');
});

test('Zulrah can see the island from each of its four places', () => {
  const zulrah = { getSize: () => 5, isPlayer: () => false, getLocation: null, getPrivateArea: () => null };
  for (const [name, position] of Object.entries(Shared.POSITION)) {
    zulrah.getLocation = () => new Location(position.spawn.x, position.spawn.y, 0);
    let seen = 0;
    let total = 0;
    for (let x = 2262; x <= 2274; x++) {
      for (let y = 3068; y <= 3078; y++) {
        if ((RegionManager.getClipping(x, y, 0, null) & RegionManager.BLOCKED_MASK) !== 0) continue;
        total++;
        const player = { getLocation: () => new Location(x, y, 0), isPlayer: () => true, getSize: () => 1, getPrivateArea: () => null };
        if (RegionManager.canProjectileAttackTarget(zulrah, player)) seen++;
      }
    }
    assert.ok(seen / total > 0.6, `${name}: sees ${seen} of ${total} tiles`);
  }
});

// ------------------------------------------------------------------ the fight

function startedFight(options = {}) {
  const player = fakePlayer();
  const fight = Fight.start(player, { random: () => 0.99, ...options });
  return { player, fight };
}

test('Zulrah rises once the boat dialogue is gone, and opens with its barrages', () => {
  const { player, fight } = startedFight({ rotation: 0 });
  assert.deepEqual([player.location.getX(), player.location.getY()], [2268, 3068]);
  ticks(3);
  assert.equal(fight.zulrah, null, 'still waiting while the dialogue is open');
  const log = [];
  fight.spitClouds = (tiles) => { log.push([fight.ticks, 'clouds', tiles.join(',')]); return 3; };
  fight.attack = (style) => { log.push([fight.ticks, style]); return 3; };
  fight.aimTail = () => log.push([fight.ticks, 'aim']);
  fight.strikeTail = () => log.push([fight.ticks, 'strike']);
  player.dialogueActive = false;
  ticks(1);
  const rose = fight.ticks;
  assert.equal(fight.zulrah.getId(), Shared.NPC.GREEN);
  assert.ok(fight.zulrah.anims.includes(Fight.ANIM.SPAWN));
  assert.equal(fight.zulrah.facing, player, 'it faces the player from the start');
  assert.equal(fight.attackable, false, 'not while rising');
  fight.zulrah.facing = null;
  ticks(11);
  assert.equal(fight.attackable, true);
  assert.equal(fight.zulrah.facing, player, 'and keeps facing them until it spits');
  // rsprox (77 fights): the first barrage 11 ticks after rising, at these two tiles.
  assert.deepEqual(log[0], [rose + 11, 'clouds', '2269,3069,2272,3069'], 'first barrage 11 ticks after rising');
  ticks(9);
  assert.deepEqual(log.map((entry) => entry[0] - rose), [11, 14, 17, 20], 'a barrage every 3 ticks');
  // rsprox: dives 4 ticks after the last barrage, and is back up red in the middle 3 ticks later.
  ticks(3);
  assert.ok(!fight.zulrah.anims.includes(Fight.ANIM.DIVE), 'a run of barrages takes a tick more');
  ticks(1);
  assert.ok(fight.zulrah.anims.includes(Fight.ANIM.DIVE));
  assert.equal(fight.attackable, false, 'not under the swamp');
  ticks(2);
  assert.ok(!fight.zulrah.anims.includes(Fight.ANIM.RISE));
  ticks(1);
  assert.equal(fight.zulrah.getId(), Shared.NPC.RED, 'moved and changed');
  assert.ok(fight.zulrah.anims.includes(Fight.ANIM.RISE), 'rising on the same tick (a telejump)');
  assert.equal(fight.zulrah.facing, player, 'facing the player');
  assert.equal(fight.attackable, false, 'not until 4 ticks after rising');
  ticks(3);
  assert.deepEqual(log.slice(4).map((entry) => [entry[0] - rose, entry[1]]), [[30, 'aim']], 'the tail is aimed 3 ticks after rising');
  assert.equal(fight.attackable, false);
  ticks(1);
  assert.equal(fight.attackable, true);
  ticks(11);
  assert.deepEqual(log.slice(4).map((entry) => [entry[0] - rose, entry[1]]), [[30, 'aim'], [35, 'strike'], [37, 'aim'], [42, 'strike']],
    'rsprox: swings 7 ticks apart, each striking 5 ticks after');
  fight.end();
});

test('a run of orbs takes a tick more before the next attack; the next phase starts 6 ticks after the dive', () => {
  const { player, fight } = startedFight({ rotation: 3 });
  player.dialogueActive = false;
  ticks(1);
  const log = [];
  fight.spitClouds = () => { log.push([fight.ticks, 'C']); return 3; };
  fight.spitSnakeling = () => { log.push([fight.ticks, 'S']); return 3; };
  fight.attack = (style) => { log.push([fight.ticks, style[0]]); return 3; };
  fight.dive = () => { log.push([fight.ticks, 'dive']); return 3; };
  ticks(70);
  const rose = log[0][0] - 11;
  const phase2 = log.slice(5).map(([at, what]) => [at - rose, what]);
  // rsprox 3276/1161: rotation 4 opens east blue with four orbs at 30, 33, 36, 39 and its first
  // attack at 43, then six attacks, the dive 3 ticks after the last and the next attack 6 after that.
  assert.deepEqual(phase2.slice(0, 12), [[30, 'S'], [33, 'S'], [36, 'S'], [39, 'S'], [43, 'm'], [46, 'm'], [49, 'm'], [52, 'm'], [55, 'm'], [58, 'm'], [61, 'dive'], [67, 'r']]);
  fight.end();
});

test('the tail hits the aimed tile and its neighbours, but not two tiles away or beside a pillar', () => {
  const { player, fight } = startedFight();
  fight.zulrah = fakeNpc(Shared.NPC.RED, 2266, 3073);
  let whipped = 0;
  fight.whip = () => whipped++;
  const strikeAt = (aim, stand) => {
    player.location = new Location(...aim, 0);
    fight.aimTail();
    player.location = new Location(...stand, 0);
    fight.strikeTail();
  };
  strikeAt([2268, 3069], [2268, 3069]);
  assert.equal(whipped, 1, 'standing still');
  strikeAt([2268, 3069], [2269, 3070]);
  assert.equal(whipped, 2, 'one tile away');
  strikeAt([2268, 3069], [2270, 3069]);
  assert.equal(whipped, 2, 'two tiles away is safe (Wiki)');
  strikeAt([2264, 3072], [2264, 3072]);
  assert.equal(whipped, 2, 'the pillar safespot');
  fight.cursor.rotation = 0;
  player.location = new Location(2274, 3077, 0);
  fight.aimTail();
  fight.strikeTail(true);
  assert.equal(whipped, 2, 'rotations 1 and 2: the first swing misses the north-east tip');
  fight.strikeTail(false);
  assert.equal(whipped, 3, 'the second does not');
  fight.end();
});

test('the tail throws the player east, 2 tiles after anim 5806 and 1 after 5807 (rsprox)', () => {
  const { player, fight } = startedFight();
  fight.zulrah = fakeNpc(Shared.NPC.RED, 2266, 3073);
  // rsprox 1161/1157: (2272, 3077) to (2274, 3077) after 5806, (2273, 3077) to (2274, 3077) after 5807.
  player.location = new Location(2272, 3077, 0);
  fight.tailAnim = Fight.ANIM.TAIL_LEFT;
  let destination = fight.knockbackTile(player);
  assert.deepEqual([destination.getX(), destination.getY()], [2274, 3077]);
  player.location = new Location(2273, 3077, 0);
  fight.tailAnim = Fight.ANIM.TAIL_RIGHT;
  destination = fight.knockbackTile(player);
  assert.deepEqual([destination.getX(), destination.getY()], [2274, 3077]);
  assert.ok((RegionManager.getClipping(destination.getX(), destination.getY(), 0, null) & RegionManager.BLOCKED_MASK) === 0, 'onto the island');
  fight.end();
});

test('Zulrah cannot be attacked under the swamp, by anyone else, or with melee but a halberd', () => {
  const { player, fight } = startedFight();
  player.dialogueActive = false;
  ticks(1);
  const zulrah = fight.zulrah;
  ticks(5);
  const event = { attacker: player, target: zulrah, allow: null };
  hooks.attack.forEach((handler) => handler(event));
  assert.equal(event.allow, null, 'up and attackable');
  player.target = zulrah;
  fight.dive();
  assert.equal(player.target, null, 'combat stops');
  const diving = { attacker: player, target: zulrah, allow: null };
  hooks.attack.forEach((handler) => handler(diving));
  assert.equal(diving.allow, false);
  fight.interactAt = 0;
  const { CombatType } = PluginManager.getCoreApi();
  const melee = (reach) => ({ type: () => CombatType.MELEE, attackDistance: () => reach });
  const sword = { attacker: player, target: zulrah, method: melee(1), allow: null };
  hooks.attack.forEach((handler) => handler(sword));
  assert.equal(sword.allow, false, 'melee does not reach it');
  assert.equal(sword.message, "I can't reach that!", "the core says it on the player's attack");
  const halberd = { attacker: player, target: zulrah, method: melee(2), allow: null };
  hooks.attack.forEach((handler) => handler(halberd));
  assert.equal(halberd.allow, null, 'a halberd does (Wiki)');
  const intruder = { attacker: { ...fakePlayer() }, target: zulrah, allow: null };
  hooks.attack.forEach((handler) => handler(intruder));
  assert.equal(intruder.allow, false, 'nobody else');
  fight.end();
});

test('blue form mixes in Ranged; the Jad phase alternates from its first style', () => {
  const { fight } = startedFight({ random: () => 0.1 });
  const styles = [];
  fight.attack = (style) => { styles.push(style); return 3; };
  fight.expand(['magic', 3]).forEach((action) => action());
  assert.deepEqual(styles, ['ranged', 'ranged', 'ranged'], 'random below 0.3 is Ranged');
  styles.length = 0;
  fight.expand(['jad', 'magic', 4]).forEach((action) => action());
  assert.deepEqual(styles, ['magic', 'ranged', 'magic', 'ranged']);
  fight.end();
});

test('green form past 3 minutes mixes in Magic, mostly Ranged (Wiki; rsprox 3276 10 of 10 Ranged)', () => {
  const { fight } = startedFight();
  const styles = [];
  fight.attack = (style) => { styles.push(style); return 3; };
  fight.phase = { ...fight.phase, form: 'green' };
  fight.startedAt = fight.ticks - 299;
  fight.expand(['ranged', 2]).forEach((action) => action());
  assert.deepEqual(styles, ['ranged', 'ranged'], 'before 3 minutes it is always Ranged');
  styles.length = 0;
  fight.startedAt = fight.ticks - 300;
  fight.expand(['ranged', 1]).forEach((action) => action());
  fight.random = () => 0.89;
  fight.expand(['ranged', 1]).forEach((action) => action());
  assert.deepEqual(styles, ['magic', 'ranged'], 'random 0.9 and up is Magic');
  fight.phase = { ...fight.phase, form: 'blue' };
  fight.random = () => 0.99;
  styles.length = 0;
  fight.expand(['ranged', 1]).forEach((action) => action());
  assert.deepEqual(styles, ['ranged'], 'only the green form mixes');
  fight.end();
});

test('leaving the shrine ends the fight and takes everything with it', () => {
  const { player, fight } = startedFight();
  player.dialogueActive = false;
  ticks(1);
  const zulrah = fight.zulrah;
  const snakeling = fight.hazards.addSnakeling({ x: 2263, y: 3076 });
  fight.hazards.addCloud({ x: 2269, y: 3069 });
  fight.area.leave(player, false);
  assert.equal(fight.stage, 'ended');
  assert.equal(Fight.fightOf(player), null);
  assert.equal(zulrah.registered, false);
  assert.equal(snakeling.registered, false);
  assert.equal(fight.hazards.clouds.length, 0);
});

test('a hurt Zulrah regains 1 hitpoint every 5 ticks, in every form, paused while it dives (Wiki, User:Orion/Regen: Zulrah 5/5)', (t) => {
  const core = PluginManager.getCoreApi();
  const { player, fight } = startedFight();
  t.after(() => fight.end());
  let zulrah = null;
  fight.spawnNpc = (id, tile) => {
    zulrah = core.NPC.create(id, new Location(tile.x, tile.y, 0));
    zulrah.isRegistered = () => true;
    zulrah.setNeedsPlacement(false);
    return zulrah;
  };
  player.dialogueActive = false;
  ticks(1);
  assert.equal(fight.zulrah, zulrah, 'the real NPC rose');
  zulrah.setMobileInteraction(null);
  zulrah.setHitpoints(400);
  for (let turn = 0; turn < 4; turn++) zulrah.process();
  assert.equal(zulrah.getHitpoints(), 400, 'not before the 5th tick');
  zulrah.process();
  assert.equal(zulrah.getHitpoints(), 401);
  // Its form changes on the same NPC (resurface): the rate stays.
  zulrah.setNpcTransformationId(Shared.NPC.BLUE);
  for (let turn = 0; turn < 5; turn++) zulrah.process();
  assert.equal(zulrah.getHitpoints(), 402, 'the blue form keeps the 5-tick rate');
  // Wiki (User:Orion/Regen): its regen pauses during a phase change and does not start over.
  for (let turn = 0; turn < 3; turn++) zulrah.process();
  fight.dive();
  for (let turn = 0; turn < 12; turn++) zulrah.process();
  assert.equal(zulrah.getHitpoints(), 402, 'nothing while it is under the swamp');
  fight.resurface({ at: 'east', form: 'red' });
  zulrah.setMobileInteraction(null);
  zulrah.process();
  assert.equal(zulrah.getHitpoints(), 402, 'the clock goes on from 3, so not on the first tick back up');
  zulrah.process();
  assert.equal(zulrah.getHitpoints(), 403, 'but on the 5th tick counting the 3 before the dive');
  for (let turn = 0; turn < 5; turn++) zulrah.process();
  assert.equal(zulrah.getHitpoints(), 404, 'and every 5 ticks after');
});

test('a stat drained before a dive regains nothing for the dive itself (Wiki, User:Orion/Regen)', (t) => {
  const core = PluginManager.getCoreApi();
  const { Skill } = core;
  let cycle = 1000;
  t.mock.method(core.World, 'getProcessCycle', () => cycle);
  const { player, fight } = startedFight();
  t.after(() => fight.end());
  let zulrah = null;
  fight.spawnNpc = (id, tile) => {
    zulrah = core.NPC.create(id, new Location(tile.x, tile.y, 0));
    zulrah.isRegistered = () => true;
    zulrah.setNeedsPlacement(false);
    return zulrah;
  };
  player.dialogueActive = false;
  ticks(1);
  const base = zulrah.getMaxLevel(Skill.DEFENCE);
  zulrah.setCurrentLevels(Skill.DEFENCE, base - 20);
  cycle += 3;
  fight.dive();
  assert.equal(zulrah.isRegenerationPaused(), true);
  cycle += 30;
  assert.equal(zulrah.getCurrentLevel(Skill.DEFENCE), base - 20, 'nothing comes back under the swamp');
  fight.resurface({ at: 'east', form: 'red' });
  assert.equal(zulrah.isRegenerationPaused(), false);
  assert.equal(zulrah.getCurrentLevel(Skill.DEFENCE), base - 20, 'nor for the dive once it is back up');
  cycle += 2;
  assert.equal(zulrah.getCurrentLevel(Skill.DEFENCE), base - 19, 'the 5th tick counts the 3 before the dive');
  cycle += 5;
  assert.equal(zulrah.getCurrentLevel(Skill.DEFENCE), base - 18);
});

// ------------------------------------------------------------------ hazards

test('a cloud hurts 1-4 on its 3x3 tiles for 30 ticks', () => {
  const { player, fight } = startedFight();
  fight.hazards.addCloud({ x: 2269, y: 3069 });
  player.location = new Location(2270, 3070, 0);
  fight.hazards.tickClouds(player);
  assert.equal(player.damage.length, 1);
  assert.ok(player.damage[0] >= 1 && player.damage[0] <= 4);
  player.location = new Location(2271, 3070, 0);
  fight.hazards.tickClouds(player);
  assert.equal(player.damage.length, 1, 'two tiles from the centre is clear');
  for (let i = 0; i < 30; i++) fight.hazards.tickClouds(player);
  assert.equal(fight.hazards.clouds.length, 0, 'gone after 30 ticks');
  fight.end();
});

test('snakelings are melee or magic, attack the player, and die after 67 ticks or with Zulrah', () => {
  const { player, fight } = startedFight({ random: () => 0.1 });
  const magic = fight.hazards.addSnakeling({ x: 2263, y: 3076 });
  assert.equal(magic.getId(), Shared.NPC.SNAKELING_MAGIC);
  fight.hazards.tickSnakelings(player);
  fight.hazards.tickSnakelings(player);
  assert.equal(magic.target, null, 'still waking (rsprox: it stays put for 3 ticks)');
  fight.hazards.tickSnakelings(player);
  assert.equal(magic.target, player, 'then attacks');
  fight.random = () => 0.9;
  const melee = fight.hazards.addSnakeling({ x: 2263, y: 3073 });
  assert.equal(melee.getId(), Shared.NPC.SNAKELING_MELEE);
  for (let i = 0; i < 63; i++) fight.hazards.tickSnakelings(player);
  assert.ok(magic.hp > 0);
  fight.hazards.tickSnakelings(player);
  assert.ok(magic.hp <= 0, 'gone after 40 seconds');
  const late = fight.hazards.addSnakeling({ x: 2273, y: 3075 });
  fight.hazards.clearOnDeath();
  assert.ok(late.hp <= 0, 'dies with Zulrah');
  fight.end();
});

// ------------------------------------------------------------------ the shrine

test('hits on Zulrah above 50 become 45-50', () => {
  const { fight } = startedFight();
  const npc = fakeNpc(Shared.NPC.GREEN, 2266, 3073);
  npc.__zulrahFight = fight;
  const parts = [70, 50, 12].map((damage) => ({ damage, getDamage() { return this.damage; }, setDamage(value) { this.damage = value; } }));
  let updated = false;
  Shrine.capDamage({ npc, hit: { getHits: () => parts, updateTotalDamage: () => { updated = true; } } });
  assert.ok(parts[0].damage >= 45 && parts[0].damage <= 50);
  assert.deepEqual(parts.slice(1).map((part) => part.damage), [50, 12]);
  assert.ok(updated);
  fight.end();
});

test('a kill counts, times the fight, drops the loot under the player and leaves the scroll', () => {
  const { player, fight } = startedFight();
  player.dialogueActive = false;
  ticks(1);
  ticks(20);
  const zulrah = fight.zulrah;
  const loot = { npc: zulrah, location: zulrah.getLocation() };
  hooks.custom['npc-drops:location'].forEach((handler) => handler(loot));
  assert.ok(loot.location.equals(player.getLocation()), 'loot under the player');
  hooks.npcDeath.forEach((handler) => handler({ npc: zulrah, killer: player }));
  assert.equal(player.getAttribute(Shared.ATTR.KILLS), 1);
  assert.match(player.messages.at(-2), /Your Zulrah kill count is: <col=ff0000>1<\/col>/);
  // 20 ticks up, less the 9 the live timer lags the kill hook by: 11 ticks.
  assert.match(player.messages.at(-1), /Fight duration: <col=ff0000>0:06\.60<\/col> \(new personal best\)/);
  assert.equal(fight.teleport.getId(), Shared.OBJECT.TELEPORT);
  assert.ok(!fight.teleport.getLocation().equals(player.getLocation()), 'beside the player');
  fight.end();
});

test('Zul-Gwenwynig holds what a shrine death would drop, and the boat waits until it is collected', () => {
  const { Item } = PluginManager.getCoreApi();
  const { player, fight } = startedFight();
  player.location = new Location(2268, 3070, 0);
  const drop = (item, eligible = true) => {
    const event = { player, item, dropEligible: eligible, shouldDropItems: true, handled: false };
    hooks.drops.forEach((handler) => handler(event));
    return event.handled;
  };
  assert.equal(drop(new Item(4151, 1)), true);
  assert.equal(drop(new Item(560, 250)), true);
  assert.equal(drop(new Item(1, 1), false), false, 'what is lost anyway stays lost');
  hooks.death.forEach((handler) => handler({ player }));
  assert.match(player.messages.at(-1), /Priestess Zul-Gwenwynig has retrieved some of your items/);
  fight.end();
  player.location = new Location(2213, 3056, 0);
  hooks.prompts.length = 0;
  Shrine.quickBoard({ player });
  assert.equal(Fight.fightOf(player), null, 'the boat refuses');
  Shrine.collect({ player });
  assert.equal(player.inventory.getAmount(4151), 1);
  assert.equal(player.inventory.getAmount(560), 250);
  assert.equal(player.getAttribute(Shared.ATTR.RETRIEVAL), null);
});

test('after 50 kills reclaiming costs 100,000 coins; dying elsewhere first loses the items', () => {
  const { Item } = PluginManager.getCoreApi();
  const player = fakePlayer();
  player.setAttribute(Shared.ATTR.KILLS, 50);
  player.setAttribute(Shared.ATTR.RETRIEVAL, { items: [[4151, 1]], paid: false });
  Shrine.collect({ player });
  assert.equal(player.inventory.getAmount(4151), 0, 'no coins, no items');
  player.inventory.add(new Item(995, 150000));
  Shrine.collect({ player });
  assert.equal(player.inventory.getAmount(4151), 1);
  assert.equal(player.inventory.getAmount(995), 50000);
  player.setAttribute(Shared.ATTR.RETRIEVAL, { items: [[4151, 1]], paid: false });
  hooks.drops.forEach((handler) => handler({ player, item: new Item(995, 1), dropEligible: true, shouldDropItems: true, handled: false }));
  assert.equal(player.getAttribute(Shared.ATTR.RETRIEVAL), null, 'an unsafe death elsewhere loses them');
});

test('a second shrine death before collecting loses the first death items (Wiki: permanently lost); one death items gather', () => {
  const { Item } = PluginManager.getCoreApi();
  const { player, fight } = startedFight();
  player.location = new Location(2268, 3070, 0);
  player.setAttribute(Shared.ATTR.RETRIEVAL, { items: [[11802, 1]], paid: false }); // from an earlier death
  for (const item of [new Item(4151, 1), new Item(560, 250)]) {
    hooks.drops.forEach((handler) => handler({ player, item, dropEligible: true, shouldDropItems: true, handled: false }));
  }
  assert.deepEqual(player.getAttribute(Shared.ATTR.RETRIEVAL).items, [[4151, 1], [560, 250]], 'only this death items');
  fight.end();
});

// Wiki (Zulrah): held items are "permanently lost if the player dies an unsafe death before reclaiming them". A death
// with nothing to drop never reaches the item-drop hook, so the hold from an earlier death survived it.
test('an unsafe death with nothing to drop still loses what she held; a safe one keeps it', () => {
  const died = (player, itemsLost) => {
    hooks.death.forEach((handler) => handler({ player, itemsLost, handled: false }));
    (hooks.custom['player:died'] ?? []).forEach((handler) => handler({ player, itemsLost }));
  };
  const { player, fight } = startedFight();
  player.location = new Location(2268, 3070, 0);
  player.setAttribute(Shared.ATTR.RETRIEVAL, { items: [[11802, 1]], paid: false }); // from an earlier death
  const before = player.messages.length;
  died(player, true); // at the shrine, empty-handed
  assert.equal(player.getAttribute(Shared.ATTR.RETRIEVAL), null, 'lost at the shrine');
  assert.equal(player.messages.slice(before).some((m) => /has retrieved some of your items/.test(m)), false, 'nothing new announced');
  fight.end();

  const elsewhere = fakePlayer();
  elsewhere.setAttribute(Shared.ATTR.RETRIEVAL, { items: [[4151, 1]], paid: false });
  died(elsewhere, false); // a safe death (a minigame)
  assert.deepEqual(elsewhere.getAttribute(Shared.ATTR.RETRIEVAL).items, [[4151, 1]], 'a safe death keeps them');
  died(elsewhere, true); // an unsafe one elsewhere, empty-handed
  assert.equal(elsewhere.getAttribute(Shared.ATTR.RETRIEVAL), null, 'lost elsewhere');
});

test("a shrine death's own items stay held through the death that took them", () => {
  const { Item } = PluginManager.getCoreApi();
  const { player, fight } = startedFight();
  player.location = new Location(2268, 3070, 0);
  hooks.drops.forEach((handler) => handler({ player, item: new Item(4151, 1), dropEligible: true, shouldDropItems: true, handled: false }));
  hooks.death.forEach((handler) => handler({ player, itemsLost: true, handled: false }));
  (hooks.custom['player:died'] ?? []).forEach((handler) => handler({ player, itemsLost: true }));
  assert.deepEqual(player.getAttribute(Shared.ATTR.RETRIEVAL).items, [[4151, 1]]);
  assert.match(player.messages.at(-1), /Priestess Zul-Gwenwynig has retrieved some of your items/);
  fight.end();
});

test('the boat asks first; Quick-Board goes straight to the shrine', () => {
  const player = fakePlayer();
  player.setAttribute('zulrah:access', 3);
  hooks.prompts.length = 0;
  Shrine.board({ player });
  assert.equal(hooks.prompts.at(-1).title, "Return to Zulrah's shrine?");
  Shrine.quickBoard({ player });
  ticks(2);
  const fight = Fight.fightOf(player);
  assert.ok(fight, 'on the shrine');
  assert.ok(Shared.inShrine(player.getLocation()));
  fight.end();
});

test('the pier boat and priestess show their full options with the access varbit', () => {
  const player = fakePlayer();
  const sender = player.getPacketSender();
  assert.equal(ObjectDefinition.forPlayer(10068, player).getName(), 'Sacrificial boat');
  sender.sendVarbit(Shared.ACCESS_VARBIT, 3);
  assert.deepEqual(ObjectDefinition.forPlayer(10068, player).getInteractions().filter(Boolean), ['Board', 'Quick-Board']);
});

test('a Zul-andra teleport scroll is used up taking the player to Zul-Andra', () => {
  const { Item, TeleportHandler } = PluginManager.getCoreApi();
  const player = fakePlayer();
  player.inventory.add(new Item(12938, 4));
  const teleports = [];
  const { checkReqs, teleport } = TeleportHandler;
  TeleportHandler.checkReqs = () => true;
  TeleportHandler.teleport = (who, location, type) => teleports.push([location.getX(), location.getY(), type.getStartAnimation().getId()]);
  try {
    Shrine.readScroll({ player, itemId: 12938 });
  } finally {
    Object.assign(TeleportHandler, { checkReqs, teleport });
  }
  assert.deepEqual(teleports, [[2196, 3056, 3864]]);
  assert.equal(player.inventory.getAmount(12938), 3);
});

test('logging in on the shrine with no fight left puts the player back at the pier', () => {
  const player = fakePlayer();
  player.location = new Location(2268, 3070, 0);
  Shrine.returnFromShrine({ player });
  assert.deepEqual([player.location.getX(), player.location.getY()], [Shared.PIER.x, Shared.PIER.y]);
});

test('Zul-Gwenwynig hands held items back on Talk-to; otherwise her transcript plays', () => {
  const player = fakePlayer();
  assert.equal(Shrine.talkTo({ player }), false, 'nothing held: handed to her transcript (no dialogue plugin here to play it)');
  player.setAttribute(Shared.ATTR.RETRIEVAL, { items: [[4151, 1]], paid: false });
  assert.equal(Shrine.talkTo({ player }), true);
  assert.equal(player.statements.length, 1);
});

// ------------------------------------------------------------------ drops

test('Zulrah rolls its table twice a kill, and its scales always', () => {
  // A roll can reach the location talisman, which the plugin names through its registered API.
  NpcDrops.register({
    core: PluginManager.getCoreApi(), getItemOnGroundManager() {}, onNpcDeath() {}, registerCommand() {}, log() {},
    getPluginConfig: (_name, fallback) => fallback, onCustomEvent() {}, emitCustomEvent() {},
  });
  NpcDrops.__internals.loadDrops();
  const table = NpcDrops.__internals.tablesByNpc.get(Shared.NPC.GREEN)[0];
  assert.equal(table.rolls, 2);
  let twoRolls = 0;
  for (let i = 0; i < 200; i++) {
    const drops = NpcDrops.__internals.rollTable(table, fakePlayer(), null);
    assert.ok(drops.some((drop) => drop.itemId === 12934), 'scales every kill');
    if (drops.length >= 3) twoRolls++;
  }
  assert.ok(twoRolls > 180, `two main-table drops on most kills (${twoRolls}/200)`);
});

// ------------------------------------------------------------------ access (rsprox 234/03276)

const named = (name) => ({ getName: () => name });
/** A line as NpcDialogues emits it while building the chain; `before` runs when its page is reached. */
const line = (player, speaker, text) => {
  const request = { player, definition: named(speaker), text };
  for (const fn of hooks.custom['npc-dialogue:line'] ?? []) fn(request);
  request.before?.();
  return request;
};
const choose = (player, speaker, option) => { for (const fn of hooks.custom['npc-dialogue:choice'] ?? []) fn({ player, definition: named(speaker), option }); };

test("access starts at 0: the boat is refused with the priestess's own transcript, and the varbit is 0", () => {
  const player = fakePlayer();
  hooks.emitted.length = 0;
  assert.equal(Shrine.board({ player }), true);
  const start = hooks.emitted.find(([name]) => name === 'npc-dialogue:start');
  assert.ok(start, 'her transcript plays');
  assert.equal(start[1].variant, Access.VARIANT.priestess.board);
  assert.equal(Fight.fightOf(player) ?? null, null, 'not rowed out');
  assert.equal(Access.stageOf(player), 0);
});

test('the Port Tyras gate is checked too: before Regicide stage 10 the boat is refused past the High Priestess, never with the sailing transcript', () => {
  const player = fakePlayer();
  hooks.questStages.set('regicide', 9);
  try {
    player.setAttribute('zulrah:access', 2);
    hooks.emitted.length = 0;
    assert.equal(Shrine.quickBoard({ player }), true);
    let start = hooks.emitted.find(([name]) => name === 'npc-dialogue:start');
    assert.ok(start, 'the priestess refuses');
    assert.equal(start[1].variant, Access.VARIANT.priestess.board, 'not accepted: that transcript ends in the ritual');
    assert.equal(Fight.fightOf(player) ?? null, null, 'not rowed out');

    player.setAttribute('zulrah:access', 3);
    hooks.emitted.length = 0;
    Shrine.quickBoard({ player });
    start = hooks.emitted.find(([name]) => name === 'npc-dialogue:start');
    assert.equal(start[1].variant, Access.VARIANT.priestess.board, 'still refused past the High Priestess');
    assert.equal(Fight.fightOf(player) ?? null, null);

    // Her "Yes." menu emits the sail event directly; that must not get around the gate either.
    player.dialogueActive = false;
    for (const fn of hooks.custom[Access.SAIL_EVENT] ?? []) fn({ player });
    ticks(2);
    assert.equal(Fight.fightOf(player) ?? null, null, 'no sailing past the gate');
  } finally {
    hooks.questStages.set('regicide', 15);
  }
  Shrine.quickBoard({ player });
  ticks(2);
  const fight = Fight.fightOf(player);
  assert.ok(fight, 'with Regicide played to Port Tyras the stage-3 boat sails');
  fight.end();
});

test('the real Regicide quest allows boarding from the Port Tyras milestone (stage 10), not only on completion', () => {
  const events = new Map();
  const base = {
    core: PluginManager.getCoreApi(),
    onCustomEvent: (name, handler) => (events.get(name) ?? events.set(name, []).get(name)).push(handler),
    emitCustomEvent: (name, payload) => { for (const handler of events.get(name) ?? []) handler(payload); },
    persistAttribute() {},
  };
  const api = new Proxy(base, { get: (target, key) => (key in target ? target[key] : () => {}) });
  require('../plugins/quests/quests/Regicide.Quest')(api);
  const regicide = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find((quest) => quest.key === 'regicide');
  assert.ok(regicide, 'the real Regicide quest is registered');

  const attributes = new Map();
  let sender;
  sender = new Proxy({}, { get: (_target, key) => (key === 'getVarbit' ? () => 0 : () => sender) });
  const player = {
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getPacketSender: () => sender,
    getSkillManager: () => ({ getCurrentLevel: () => 99 }),
    getLocation: () => new Location(2303, 3214, 0),
    moveTo() {},
    sendMessage() {},
  };

  // The forest crossing into Tyras Camp (3999) sets stage 10: tests/regicide-obstacles.test.cjs plays it.
  regicide.setStage(player, 10);
  assert.equal(regicide.isComplete(player), false, 'Regicide is still unfinished');

  const previous = Shared.api();
  Shared.bind(api);
  try {
    player.setAttribute('zulrah:access', 3);
    for (const stage of [10, 12, 14, 15]) {
      regicide.setStage(player, stage);
      const query = { player, key: 'regicide', stage: 0 };
      api.emitCustomEvent('quest:get-stage', query);
      assert.equal(query.stage, stage, `the runtime answers stage ${stage}`);
      assert.equal(Access.refuseBoarding(player), false, `stage ${stage} boards`);
    }
    regicide.setStage(player, 9);
    assert.equal(Access.refuseBoarding(player), true, 'pre-milestone boarding is refused');
  } finally {
    Shared.bind(previous);
  }
});

test("the recorded lines move the stage: told 1, accepted 2, and the ritual's last line rows the player out (3)", () => {
  const player = fakePlayer();
  assert.equal(Access.chooseVariant({ player, definition: named('High Priestess Zul-Harcinqa') }), Access.VARIANT.highPriestess.first, 'first meeting: the recorded opening');
  line(player, 'High Priestess Zul-Harcinqa', 'All he asks in return is a periodic sacrifice at his sacred shrine.');
  assert.equal(Access.stageOf(player), 1);
  assert.equal(Access.chooseVariant({ player, definition: named('High Priestess Zul-Harcinqa') }), Access.VARIANT.highPriestess.before);
  line(player, 'High Priestess Zul-Harcinqa', '... and I accept. You shall be our next sacrifice. Board the boat when you are ready.');
  assert.equal(Access.stageOf(player), 2);
  assert.equal(Access.chooseVariant({ player, definition: named('High Priestess Zul-Harcinqa') }), Access.VARIANT.highPriestess.accepted);
  assert.equal(Access.chooseVariant({ player, definition: named('Priestess Zul-Gwenwynig') }), Access.VARIANT.priestess.accepted);
  line(player, 'Priestess Zul-Gwenwynig', "I shall now transport you to Zulrah's shrine and offer your life on behalf of our tribe.");
  assert.equal(Access.stageOf(player), 3);
  player.dialogueActive = true;
  ticks(6);
  assert.equal(Fight.fightOf(player) ?? null, null, 'not while her last line is still showing');
  player.dialogueActive = false;
  ticks(6);
  const fight = Fight.fightOf(player);
  assert.ok(fight, 'rowed out to the shrine once it is read');
  fight.end();
  assert.equal(Access.chooseVariant({ player, definition: named('High Priestess Zul-Harcinqa') }), Access.VARIANT.highPriestess.after);
});

test("a player who has killed Zulrah is past it; the High Priestess's kill and shrine branches answer from the save", () => {
  const player = fakePlayer();
  player.setAttribute(Shared.ATTR.KILLS, 4);
  assert.equal(Access.stageOf(player), 3);
  assert.equal(hooks.condition({ player, definition: named('High Priestess Zul-Harcinqa'), text: 'If the player has killed Zulrah:' }), true);
  const visited = fakePlayer();
  visited.setAttribute('zulrah:access', 3);
  assert.equal(hooks.condition({ player: visited, definition: named('High Priestess Zul-Harcinqa'), text: 'If the player has visited the shrine but not killed Zulrah:' }), true);
  assert.equal(hooks.condition({ player: visited, definition: named('High Priestess Zul-Harcinqa'), text: 'If the player has killed Zulrah:' }), false);
});

test('choosing "Tell me about Zulrah." is told (varbit 1) even where the transcript skips the story', () => {
  const player = fakePlayer();
  for (const fn of hooks.custom['npc-dialogue:choice'] ?? []) fn({ player, definition: named('High Priestess Zul-Harcinqa'), option: 'Tell me about Zulrah.' });
  assert.equal(Access.stageOf(player), 1);
  assert.equal(Access.chooseVariant({ player, definition: named('High Priestess Zul-Harcinqa') }), Access.VARIANT.highPriestess.before);
});

test("a stage line moves the player on only once its page is reached, not when the dialogue is built", () => {
  const player = fakePlayer();
  player.setAttribute('zulrah:access', 2);
  const request = { player, definition: named('Priestess Zul-Gwenwynig'), text: "I shall now transport you to Zulrah's shrine and offer your life on behalf of our tribe." };
  for (const fn of hooks.custom['npc-dialogue:line'] ?? []) fn(request);
  assert.equal(Access.stageOf(player), 2, 'not yet: the page is only built');
  assert.equal(typeof request.before, 'function');
  request.before();
  assert.equal(Access.stageOf(player), 3);
  ticks(6);
  Fight.fightOf(player)?.end();
});

test("stage 3: \"I've been there, but I left.\" then \"Yes.\" rows the player out; Yes elsewhere doesn't", () => {
  const player = fakePlayer();
  player.setAttribute('zulrah:access', 3);
  choose(player, 'Priestess Zul-Gwenwynig', 'Yes.');
  ticks(6);
  assert.equal(Fight.fightOf(player) ?? null, null, 'a Yes on its own is not this menu');
  choose(player, 'Priestess Zul-Gwenwynig', "I've been there, but I left.");
  choose(player, 'Priestess Zul-Gwenwynig', 'Yes.');
  player.dialogueActive = false;
  ticks(6);
  const fight = Fight.fightOf(player);
  assert.ok(fight, 'rowed back out');
  fight.end();
});

test('past the High Priestess: held retrieval items or a login on the shrine; with a kill the priestess plays her default', () => {
  const holding = fakePlayer();
  holding.setAttribute(Shared.ATTR.RETRIEVAL, { items: [[4151, 1]] });
  assert.equal(Access.stageOf(holding), 3);
  const killer = fakePlayer();
  killer.setAttribute(Shared.ATTR.KILLS, 1);
  assert.equal(Access.chooseVariant({ player: killer, definition: named('Priestess Zul-Gwenwynig') }), Access.VARIANT.priestess.killed);
  const visited = fakePlayer();
  visited.setAttribute('zulrah:access', 3);
  assert.equal(Access.chooseVariant({ player: visited, definition: named('Priestess Zul-Gwenwynig') }), Access.VARIANT.priestess.after);
});

// ------------------------------------------------------------------ normal-world rev 241 parity (rsprox 241/911521)

test('Zulrah and snakeling attacks, hazards, resurface and tail emit live rev 241 area/synth sounds without bogus cloud-expiry or magic-impact sounds', (t) => {
  const core = PluginManager.getCoreApi();
  t.mock.method(core.CombatFactory, 'duringHitRoll', () => {});
  t.mock.method(core.CombatFactory, 'applyStyleDamage', () => {});
  t.mock.method(core.CombatFactory, 'addPendingHit', () => {});
  t.mock.method(core.Projectile.prototype, 'sendProjectile', () => {});

  const { player, fight } = startedFight({ rotation: 0 });
  t.after(() => fight.end());
  player.dialogueActive = false;
  ticks(1);
  player.location = new Location(2272, 3078, 0);

  // Ranged attack: area 213 range 4 at Zulrah centre + synth 214 delay 90 (never 224).
  player.sounds.length = 0;
  player.areaSounds.length = 0;
  fight.attack('ranged');
  assert.deepEqual(player.areaSounds, [{ id: 213, x: 2268, y: 3075, z: 0, loops: 1, delay: 0, radius: 4 }]);
  assert.deepEqual(player.sounds, [{ id: 214, volume: 1, delay: 90 }]);

  // Magic attack: area 162 range 4 at Zulrah centre + synth 163 delay 90.
  player.sounds.length = 0;
  player.areaSounds.length = 0;
  fight.attack('magic');
  assert.deepEqual(player.areaSounds, [{ id: 162, x: 2268, y: 3075, z: 0, loops: 1, delay: 0, radius: 4 }]);
  assert.deepEqual(player.sounds, [{ id: 163, volume: 1, delay: 90 }]);

  // Cloud spit (area 790 range 7), cloud land (area 1930 range 4 at cloud centre), and NO sound on 30-tick expiry.
  player.sounds.length = 0;
  player.areaSounds.length = 0;
  fight.spitClouds([2269, 3069, 2272, 3069]);
  assert.deepEqual(player.areaSounds, [{ id: 790, x: 2268, y: 3075, z: 0, loops: 1, delay: 0, radius: 7 }]);
  assert.deepEqual(player.sounds, []);

  player.sounds.length = 0;
  player.areaSounds.length = 0;
  fight.hazards.addCloud({ x: 2269, y: 3069 });
  assert.deepEqual(player.areaSounds, [{ id: 1930, x: 2269, y: 3069, z: 0, loops: 1, delay: 0, radius: 4 }]);
  player.sounds.length = 0;
  player.areaSounds.length = 0;
  for (let i = 0; i <= Hazards.CLOUD.ticks; i++) fight.hazards.tickClouds(player);
  assert.equal(fight.hazards.clouds.length, 0);
  assert.deepEqual(player.sounds, [], 'no 795/796 sound on natural cloud expiry');
  assert.deepEqual(player.areaSounds, []);

  // Snakeling spit (area 788 range 7), spawn (area 797 range 3 at spawn tile), melee (synth 794), magic (area 224 range 3, NO delayed 794).
  player.sounds.length = 0;
  player.areaSounds.length = 0;
  fight.spitSnakeling([2263, 3076]);
  assert.deepEqual(player.areaSounds, [{ id: 788, x: 2268, y: 3075, z: 0, loops: 1, delay: 0, radius: 7 }]);

  player.sounds.length = 0;
  player.areaSounds.length = 0;
  fight.random = () => 0.9;
  const melee = fight.hazards.addSnakeling({ x: 2263, y: 3073 });
  assert.deepEqual(player.areaSounds, [{ id: 797, x: 2263, y: 3073, z: 0, loops: 1, delay: 0, radius: 3 }]);
  player.sounds.length = 0;
  player.areaSounds.length = 0;
  new (Hazards.MeleeSnakeling())().start(melee, player);
  assert.deepEqual(player.sounds, [{ id: 794, volume: 1, delay: 0 }]);
  assert.deepEqual(player.areaSounds, []);

  player.sounds.length = 0;
  player.areaSounds.length = 0;
  fight.random = () => 0.1;
  const magic = fight.hazards.addSnakeling({ x: 2263, y: 3076 });
  player.sounds.length = 0;
  player.areaSounds.length = 0;
  new (Hazards.MagicSnakeling())().start(magic, player);
  assert.deepEqual(player.areaSounds, [{ id: 224, x: 2263, y: 3076, z: 0, loops: 1, delay: 0, radius: 3 }]);
  assert.deepEqual(player.sounds, [], 'magic snakeling emits no delayed 794 impact sound');

  // Resurface emits area 2496 range 9 at Zulrah's pre-telejump SW tile.
  player.sounds.length = 0;
  player.areaSounds.length = 0;
  fight.resurface({ at: 'west', form: 'blue' });
  assert.deepEqual(player.areaSounds, [{ id: 2496, x: 2266, y: 3073, z: 0, loops: 1, delay: 0, radius: 9 }]);

  // Tail strike emits area 2720 range 2 beside Zulrah, not by design on the aimed tile (rsprox 241/911521,
  // 237/1161, 234/3276 (the 5807 north-west corner row is 234/3276 t8689, its only sample): aimed tile at the swing, swing anim -> sound tile; Zulrah's centre is 2268, 3075).
  const recorded = [
    [[2272, 3078], 5807, [2272, 3077]], [[2274, 3077], 5807, [2273, 3074]], [[2274, 3077], 5806, [2273, 3076]],
    [[2264, 3072], 5806, [2263, 3074]], [[2264, 3072], 5807, [2263, 3076]], [[2262, 3076], 5806, [2263, 3074]],
    [[2262, 3076], 5807, [2263, 3076]], [[2264, 3078], 5806, [2264, 3077]], [[2264, 3078], 5807, [2264, 3078]],
    [[2272, 3072], 5806, [2273, 3076]], [[2272, 3077], 5807, [2272, 3077]],
  ];
  fight.zulrah.moveTo(new Location(2266, 3073, 0));
  for (const [[ax, ay], anim, [sx, sy]] of recorded) {
    player.sounds.length = 0;
    player.areaSounds.length = 0;
    player.location = new Location(2213, 3056, 0);
    fight.tailTarget = new Location(ax, ay, 0);
    fight.tailAnim = anim;
    fight.strikeTail(false);
    assert.deepEqual(player.areaSounds, [{ id: 2720, x: sx, y: sy, z: 0, loops: 1, delay: 0, radius: 2 }], `aimed ${ax},${ay} anim ${anim}`);
  }
});

test('tail strike timing follows swing animation: 5806 strikes at +6 (+8 next aim, +9 dive) and 5807 at +5 (+7 next aim, +8 dive)', (t) => {
  const runTail = (tiles) => {
    const { player, fight } = startedFight({ rotation: 0 });
    t.after(() => fight.end());
    player.dialogueActive = false;
    ticks(1);
    const events = [];
    let swingIndex = 0;
    const origAim = fight.aimTail.bind(fight);
    fight.aimTail = () => {
      const [x, y] = tiles[Math.min(swingIndex++, tiles.length - 1)];
      player.location = new Location(x, y, 0);
      origAim();
      events.push([fight.ticks, 'aim', fight.tailAnim]);
    };
    fight.strikeTail = (first) => events.push([fight.ticks, first ? 'strike1' : 'strike2', fight.tailAnim]);
    fight.dive = () => {
      events.push([fight.ticks, 'dive']);
      fight.stage = 'won';
      return 3;
    };
    fight.beginPhase({ at: 'middle', form: 'red', steps: [['melee']] }, false);
    fight.nextAt = fight.ticks + 1;
    ticks(25);
    const start = events[0][0];
    return events.slice(0, 5).map(([tick, kind, anim]) => (anim ? [tick - start, kind, anim] : [tick - start, kind]));
  };

  // Both swings anim 5807 (west north tip): +5, +7, +12, +15.
  assert.deepEqual(runTail([[2264, 3076], [2264, 3076]]), [
    [0, 'aim', Fight.ANIM.TAIL_RIGHT],
    [5, 'strike1', Fight.ANIM.TAIL_RIGHT],
    [7, 'aim', Fight.ANIM.TAIL_RIGHT],
    [12, 'strike2', Fight.ANIM.TAIL_RIGHT],
    [15, 'dive'],
  ]);

  // Mixed 5806 then 5807 (east north tip then west north tip): +6, +8, +13, +16.
  assert.deepEqual(runTail([[2272, 3076], [2264, 3076]]), [
    [0, 'aim', Fight.ANIM.TAIL_LEFT],
    [6, 'strike1', Fight.ANIM.TAIL_LEFT],
    [8, 'aim', Fight.ANIM.TAIL_RIGHT],
    [13, 'strike2', Fight.ANIM.TAIL_RIGHT],
    [16, 'dive'],
  ]);

  // Both swings anim 5806 (east north tip): +6, +8, +14, +17.
  assert.deepEqual(runTail([[2272, 3076], [2272, 3076]]), [
    [0, 'aim', Fight.ANIM.TAIL_LEFT],
    [6, 'strike1', Fight.ANIM.TAIL_LEFT],
    [8, 'aim', Fight.ANIM.TAIL_LEFT],
    [14, 'strike2', Fight.ANIM.TAIL_LEFT],
    [17, 'dive'],
  ]);
});

test('rotation 1 phase 7 and rotation 3 phases 3, 7, 9 and 11 match live rev 241 cloud/orb tiles, order and WAIT transitions', () => {
  // Rotation 1 phase 7 (south green, index 5 in ROTATIONS[0]): WAIT between clouds and orbs, orbs (2272,3069) and (2273,3078).
  const rot1P7 = Rotations.ROTATIONS[0][5];
  assert.deepEqual(rot1P7.steps, [
    ['clouds', [2269, 3069, 2272, 3069]],
    ['clouds', [2263, 3070, 2266, 3069]],
    ['clouds', [2263, 3073, 2263, 3076]],
    ['wait', 1],
    ['snakeling', [2272, 3069]],
    ['snakeling', [2273, 3075]],
    ['snakeling', [2273, 3078]],
    ['snakeling', [2273, 3072]],
  ]);

  // Rotation 3 phase 3 (middle red, index 1 in ROTATIONS[2]): cloud (2272,3069) and pair order (2263,3073; 2263,3070).
  const rot3P3 = Rotations.ROTATIONS[2][1];
  assert.deepEqual(rot3P3.steps, [
    ['clouds', [2273, 3078, 2273, 3075]],
    ['snakeling', [2273, 3072]],
    ['clouds', [2272, 3069, 2269, 3069]],
    ['snakeling', [2266, 3069]],
    ['clouds', [2263, 3073, 2263, 3070]],
    ['snakeling', [2263, 3076]],
    ['melee'],
  ]);

  // Rotation 3 phase 7 (middle green, index 5 in ROTATIONS[2]): WAIT between clouds and orbs + live cloud pair order.
  const rot3P7 = Rotations.ROTATIONS[2][5];
  assert.deepEqual(rot3P7.steps, [
    ['clouds', [2273, 3075, 2273, 3078]],
    ['clouds', [2272, 3069, 2273, 3072]],
    ['clouds', [2269, 3069, 2266, 3069]],
    ['wait', 1],
    ['snakeling', [2263, 3070]],
    ['snakeling', [2263, 3076]],
    ['snakeling', [2263, 3073]],
  ]);

  // Rotation 3 phase 9 (middle blue, index 7 in ROTATIONS[2]): live cloud pair order, no WAIT before orbs.
  const rot3P9 = Rotations.ROTATIONS[2][7];
  assert.deepEqual(rot3P9.steps, [
    ['magic', 5],
    ['clouds', [2263, 3073, 2263, 3076]],
    ['clouds', [2266, 3069, 2263, 3070]],
    ['snakeling', [2269, 3069]],
    ['snakeling', [2272, 3069]],
    ['snakeling', [2273, 3072]],
  ]);

  // Rotation 3 phase 11 (middle blue, index 9 in ROTATIONS[2]): third orb is east shore (2273,3072), not west (2263,3072).
  const rot3P11 = Rotations.ROTATIONS[2][9];
  assert.deepEqual(rot3P11.steps, [
    ['snakeling', [2263, 3076]],
    ['snakeling', [2263, 3070]],
    ['snakeling', [2273, 3072]],
    ['snakeling', [2273, 3078]],
  ]);

  // Verify runtime WAIT scheduling (+4 ticks from last cloud to first orb, +4 to dive) on both newly-WAITed phases.
  const runPhase = (phase) => {
    const { player, fight } = startedFight({ rotation: 0 });
    player.dialogueActive = false;
    ticks(1);
    const log = [];
    fight.spitClouds = () => { log.push([fight.ticks, 'C']); return 3; };
    fight.spitSnakeling = () => { log.push([fight.ticks, 'S']); return 3; };
    fight.dive = () => { log.push([fight.ticks, 'dive']); fight.stage = 'won'; return 3; };
    fight.beginPhase(phase, false);
    const start = fight.ticks;
    fight.nextAt = start + 3;
    ticks(35);
    fight.end();
    return log.map(([tick, kind]) => [tick - start, kind]);
  };

  assert.deepEqual(runPhase(rot1P7), [[3, 'C'], [6, 'C'], [9, 'C'], [13, 'S'], [16, 'S'], [19, 'S'], [22, 'S'], [26, 'dive']]);
  assert.deepEqual(runPhase(rot3P7), [[3, 'C'], [6, 'C'], [9, 'C'], [13, 'S'], [16, 'S'], [19, 'S'], [23, 'dive']]);
});
