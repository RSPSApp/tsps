// Run after `yarn build`: node --test tests/killerwatt.test.cjs
// Killerwatt hits against insulated boots (plugins/npcs/Killerwatt.plugin.js, docs/killerwatt.md).
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { ItemIdentifiers } = require("../dist/util/ItemIdentifiers");
const { NpcDefinition } = require("../dist/game/definition/NpcDefinition");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { Player } = require("../dist/game/entity/impl/player/Player");
const Killerwatt = require("../plugins/npcs/Killerwatt.plugin");

let core;
let handler = null;
let attackOption = null;
let logoutHandler = null;
const providers = [];
const areas = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  new NpcDefinitionLoader().load();
  Killerwatt.register({
    core,
    onCombatHitDamage: (fn) => { if (!handler) handler = fn; },
    onNpcAttackOption: (fn) => { attackOption = fn; },
    onPlayerProcess: () => {},
    onNpcDeath: () => {},
    onPlayerLogout: (fn) => { logoutHandler = fn; },
    onPlayerDeath: () => {},
    registerArea: (area) => areas.push(area),
    registerNpcCombatMethodProvider: (ids, ctor, options) => providers.push({ ids, ctor, options }),
  });
});

const npc = (name, maxHits = []) => ({ isNpc: () => true, getCurrentDefinition: () => ({ getName: () => name, getMaxHits: () => maxHits }) });
const killerwattIds = () => {
  const ids = [];
  for (let id = 0; id < CacheDefinitions.getCounts().npcs; id++) {
    if (CacheDefinitions.getNpc(id)?.name === "Killerwatt") ids.push(id);
  }
  return ids;
};
const real = (definition) => ({ isNpc: () => true, getCurrentDefinition: () => definition });
const wearing = (itemId) => {
  const player = {
    isPlayer: () => true,
    getAsPlayer: () => player,
    getEquipment: () => ({ get: (slot) => (slot === core.Equipment.FEET_SLOT && itemId ? new core.Item(itemId) : null) }),
  };
  return player;
};
const hit = (attacker, target, combatType, accurate = true) => {
  const damage = { value: 8, setDamage(v) { this.value = v; } };
  handler({ attacker, target, combatType, damage, accurate });
  return damage.value;
};
const peak = (attacker, target, combatType) => {
  let top = 0;
  for (let i = 0; i < 4000; i++) top = Math.max(top, hit(attacker, target, combatType));
  return top;
};

test("without insulated boots a Killerwatt's melee and ranged hits reach 15", () => {
  assert.equal(peak(npc("Killerwatt"), wearing(null), core.CombatType.MELEE), 15);
  assert.equal(peak(npc("Killerwatt"), wearing(null), core.CombatType.RANGED), 15);
});

test("insulated boots cap a Killerwatt's melee at 6 and leave its ranged roll alone", () => {
  const boots = wearing(ItemIdentifiers.INSULATED_BOOTS);
  assert.equal(peak(npc("Killerwatt"), boots, core.CombatType.MELEE), 6);
  assert.equal(hit(npc("Killerwatt"), boots, core.CombatType.RANGED), 8);
});

test("splashes and other monsters are untouched", () => {
  assert.equal(hit(npc("Killerwatt"), wearing(null), core.CombatType.MELEE, false), 8);
  assert.equal(hit(npc("Goblin"), wearing(null), core.CombatType.MELEE), 8);
});

test("the Killerwatt definitions expose the Wiki's labelled max hits from npc-max-hits.json", () => {
  const ids = killerwattIds();
  assert.ok(ids.length >= 2, `cache Killerwatts: ${ids}`);
  for (const id of ids) {
    const definition = NpcDefinition.forId(id);
    assert.equal(definition.getMaxHit(), 8, "the dump's single max hit is unchanged");
    assert.deepEqual(definition.getMaxHits().map(({ value, label, maxHit }) => ({ value, label, maxHit })), [
      { value: "8", label: "Ranged", maxHit: 8 },
      { value: "6", label: "Melee", maxHit: 6 },
      { value: "15", label: "Ranged/Melee; without insulated boots", maxHit: 15 },
    ], `Killerwatt ${id}`);
    assert.equal(peak(real(definition), wearing(ItemIdentifiers.INSULATED_BOOTS), core.CombatType.MELEE), 6);
    assert.equal(peak(real(definition), wearing(null), core.CombatType.MELEE), 15);
  }
});

test("the maxima follow the labelled entries, not constants in the plugin", () => {
  const listed = [
    { value: "8", label: "Ranged", maxHit: 8 },
    { value: "4", label: "Melee", maxHit: 4 },
    { value: "11", label: "Ranged/Melee; without insulated boots", maxHit: 11 },
  ];
  assert.equal(peak(npc("Killerwatt", listed), wearing(ItemIdentifiers.INSULATED_BOOTS), core.CombatType.MELEE), 4);
  assert.equal(peak(npc("Killerwatt", listed), wearing(null), core.CombatType.RANGED), 11);
});

test("the loader keeps only a record under the NPC's own cache name", () => {
  const read = (record, name) => {
    const definition = new NpcDefinition();
    NpcDefinitionLoader.applyMaxHits(definition, name, record);
    return definition.getMaxHits();
  };
  const record = { name: "Killerwatt", max_hits: [{ value: "6", label: "Melee", max_hit: 6 }, { value: "?", label: null, max_hit: null }] };
  assert.deepEqual(read(record, "Killerwatt"), [{ value: "6", label: "Melee", maxHit: 6 }, { value: "?", label: null, maxHit: null }]);
  assert.deepEqual(read(record, "Goblin"), [], "another cache name is not this NPC");
  assert.deepEqual(read(undefined, "Killerwatt"), []);
});

function idleNpc() {
  let id = Killerwatt._test.IDLE_KILLERWATT;
  let target = null;
  const graphics = [];
  const location = { getX: () => 0, getY: () => 0, getZ: () => 0, getDistance: (other) => other?.getDistance?.() ?? 0 };
  const flags = new Set();
  const combat = {
    getTarget: () => target,
    attack: (who) => { target = who; },
    reset: () => { target = null; },
  };
  const self = {
    graphics,
    flags,
    getId: () => id,
    getCurrentDefinition: () => ({ getId: () => id, getName: () => "Killerwatt", getProjectileId: () => -1 }),
    getNpcTransformationId: () => (id === Killerwatt._test.IDLE_KILLERWATT ? -1 : id),
    setNpcTransformationId: (next) => { id = next; return self; },
    setFlag: (flag) => flags.add(flag),
    removeFlag: (flag) => flags.delete(flag),
    performGraphic: (graphic) => { graphics.push(graphic.getId?.() ?? graphic); return self; },
    performAnimation: () => self,
    getCombat: () => combat,
    getLocation: () => location,
    getSize: () => 1,
    isNpc: () => true,
    getAsNpc: () => self,
  };
  return self;
}

function fakePlayer(name = "P") {
  let combatTarget = null;
  const self = {
    isPlayer: () => true,
    getAsPlayer: () => self,
    getDisplayName: () => name,
    isRegistered: () => true,
    getHitpoints: () => 99,
    getLocation: () => ({ getZ: () => 0 }),
    getCombat: () => ({
      getTarget: () => combatTarget,
      attack: (who) => { combatTarget = who; },
      reset: () => { combatTarget = null; },
    }),
    setCombatTarget: (who) => { combatTarget = who; },
  };
  return self;
}

function allowAttacks(fn) {
  const permission = core.CombatFactory.canAttackPermission;
  core.CombatFactory.canAttackPermission = () => core.CanAttackResponse.CAN_ATTACK;
  try { return fn(); }
  finally { core.CombatFactory.canAttackPermission = permission; }
}

test("clicking the idle ball grows the biped form with the cache transform graphic", () => {
  const npc = idleNpc();
  assert.equal(Killerwatt._test.wake(npc), true);
  assert.equal(npc.getCurrentDefinition().getId(), Killerwatt._test.ATTACKING_KILLERWATT);
  assert.deepEqual(npc.graphics, [Killerwatt._test.TRANSFORM_GRAPHIC]);
  assert.equal(Killerwatt._test.wake(npc), false, "already awake");
});

test("a melee attack click starts the chase and hostility; a ranged one does not", () => {
  const melee = fakePlayer("Melee");
  const first = idleNpc();
  const getMethod = core.CombatFactory.getMethod;
  core.CombatFactory.getMethod = () => ({ type: () => core.CombatType.MELEE });
  try { allowAttacks(() => attackOption({ player: melee, npc: first })); }
  finally { core.CombatFactory.getMethod = getMethod; }
  assert.equal(first.getCurrentDefinition().getId(), Killerwatt._test.ATTACKING_KILLERWATT);
  assert.equal(first.getCombat().getTarget(), melee, "the click makes it hostile");
  assert.equal(Killerwatt._test.chase.get(first), melee);

  const second = idleNpc();
  const far = fakePlayer("Far");
  far.getLocation = () => ({ getX: () => 5, getY: () => 0, getZ: () => 0 });
  const restore = core.CombatFactory.getMethod;
  core.CombatFactory.getMethod = () => ({ type: () => core.CombatType.RANGED });
  try { allowAttacks(() => attackOption({ player: far, npc: second })); }
  finally { core.CombatFactory.getMethod = restore; }
  assert.equal(second.getCurrentDefinition().getId(), Killerwatt._test.ATTACKING_KILLERWATT);
  assert.equal(second.getCombat().getTarget(), far);
  assert.equal(Killerwatt._test.chase.has(second), false, "a ranged attack does not start the chase");
});

test("diagonal tiles are not melee reach", () => {
  const npc = idleNpc();
  const at = (x, y) => ({ getLocation: () => ({ getX: () => x, getY: () => y, getZ: () => 0 }), getSize: () => 1 });
  assert.equal(Killerwatt._test.adjacent(npc, at(1, 1)), false, "a corner touch is not melee");
  assert.equal(Killerwatt._test.adjacent(npc, at(1, 0)), true);
});

test("a hit that lands without a click still wakes the idle form and starts the chase", () => {
  const npc = idleNpc();
  const player = fakePlayer("Hit");
  Killerwatt._test.wakeOnHit({ attacker: player, target: npc, combatType: core.CombatType.MELEE });
  assert.equal(npc.getCurrentDefinition().getId(), Killerwatt._test.ATTACKING_KILLERWATT);
  assert.equal(Killerwatt._test.chase.get(npc), player);
  assert.equal(Killerwatt._test.playerHits.get(npc), player);
});

test("the attacking form's method is registered, attacks every 2 ticks, and closes in only while chasing", () => {
  assert.ok(providers.some(({ ids }) => ids.includes(Killerwatt._test.ATTACKING_KILLERWATT)));
  const method = new (Killerwatt._test.combatMethod())();
  assert.equal(method.attackSpeed(), Killerwatt._test.ATTACK_SPEED);
  assert.equal(method.type(), core.CombatType.MELEE);
  const npc = idleNpc();
  const player = fakePlayer("Chase");
  npc.getCombat().attack(player);
  assert.equal(method.attackDistance(npc), Killerwatt._test.RANGED_DISTANCE);
  Killerwatt._test.chase.set(npc, player);
  assert.equal(method.attackDistance(npc), 1);
  Killerwatt._test.chase.delete(npc);
  assert.equal(method.attackDistance(npc), Killerwatt._test.RANGED_DISTANCE);
});

test("a chase belongs to the player who started it and ends when they leave", () => {
  const method = new (Killerwatt._test.combatMethod())();
  const npc = idleNpc();
  const first = fakePlayer("First"), second = fakePlayer("Second");
  npc.getCombat().attack(second);
  Killerwatt._test.chase.set(npc, first);
  assert.equal(method.attackDistance(npc), Killerwatt._test.RANGED_DISTANCE,
    "another player does not inherit the first player's chase");

  npc.getCombat().attack(first);
  Killerwatt._test.chase.set(npc, first);
  first.isRegistered = () => false;
  assert.equal(method.attackDistance(npc), Killerwatt._test.RANGED_DISTANCE);
  assert.equal(Killerwatt._test.chase.has(npc), false, "the stale owner is dropped");
});

test("leaving the plane ends the chase; an idle killerwatt is cleared by the area process", () => {
  const area = areas[0];
  const npc = idleNpc();
  const player = fakePlayer("Leaver");
  Killerwatt._test.wakeOnHit({ attacker: player, target: npc, combatType: core.CombatType.MELEE });
  npc.getCombat().attack(player);
  Killerwatt._test.meleeOnly.set(npc, player);
  area.postLeave(player, false);
  assert.equal(Killerwatt._test.chase.has(npc), false);
  assert.equal(Killerwatt._test.meleeOnly.has(npc), false);
  assert.equal(npc.getCombat().getTarget(), null);

  const idle = idleNpc();
  Killerwatt._test.chase.set(idle, player);
  area.process(idle);
  assert.equal(Killerwatt._test.chase.has(idle), false, "no target means no chase");
});

test("logging out drops the chase and melee-only state for that player", () => {
  const npc = idleNpc();
  const player = fakePlayer("Leaver");
  Killerwatt._test.wakeOnHit({ attacker: player, target: npc, combatType: core.CombatType.MELEE });
  npc.getCombat().attack(player);
  Killerwatt._test.meleeOnly.set(npc, player);
  assert.equal(Killerwatt._test.chase.get(npc), player);
  logoutHandler({ player });
  assert.equal(Killerwatt._test.chase.has(npc), false);
  assert.equal(Killerwatt._test.meleeOnly.has(npc), false);
});

test("the melee break is melee-only; a normal fight where the player still targets it is not", () => {
  const method = new (Killerwatt._test.combatMethod())();
  const breakNpc = idleNpc();
  const breaker = fakePlayer("Breaker");
  breakNpc.getCombat().attack(breaker);
  Killerwatt._test.chase.set(breakNpc, breaker);
  method.start(breakNpc, breaker);
  assert.equal(method.ranged, false, "it attacks before the player did, so it stays on melee");
  assert.equal(Killerwatt._test.meleeOnly.get(breakNpc), breaker);

  const normal = idleNpc();
  const fighter = fakePlayer("Fighter");
  fighter.getLocation = () => ({ getX: () => 1, getY: () => 0, getZ: () => 0 });
  normal.getCombat().attack(fighter);
  fighter.setCombatTarget(normal);
  Killerwatt._test.chase.set(normal, fighter);
  const random = Math.random;
  Math.random = () => 0.9; // adjacent: pick melee rather than the 50/50 cast
  try { method.start(normal, fighter); } finally { Math.random = random; }
  assert.equal(Killerwatt._test.meleeOnly.has(normal), false, "a normal melee fight keeps the 50/50");

  const walked = idleNpc();
  const walker = fakePlayer("Walker");
  walked.getCombat().attack(walker);
  walker.setCombatTarget(null); // the player's walk click cleared their combat target
  Killerwatt._test.chase.set(walked, walker);
  method.start(walked, walker);
  assert.equal(Killerwatt._test.meleeOnly.get(walked), walker, "walking away is the melee break");
});
