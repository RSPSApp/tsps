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
const providers = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  new NpcDefinitionLoader().load();
  Killerwatt.register({
    core,
    onCombatHitDamage: (fn) => { if (!handler) handler = fn; },
    onNpcAttackOption: (fn) => { attackOption = fn; },
    onNpcDeath: () => {},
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
  const graphics = [];
  const location = { getX: () => 0, getY: () => 0, getZ: () => 0 };
  const self = {
    graphics,
    getCurrentDefinition: () => ({ getId: () => id, getName: () => "Killerwatt" }),
    getNpcTransformationId: () => (id === Killerwatt._test.IDLE_KILLERWATT ? -1 : id),
    setNpcTransformationId: (next) => { id = next; return self; },
    performGraphic: (graphic) => { graphics.push(graphic.getId?.() ?? graphic); return self; },
    performAnimation: () => self,
    getLocation: () => location,
    getSize: () => 1,
    isNpc: () => true,
    getAsNpc: () => self,
  };
  return self;
}

test("clicking the idle ball grows the biped form with the cache transform graphic", () => {
  const npc = idleNpc();
  assert.equal(Killerwatt._test.wake(npc), true);
  assert.equal(npc.getCurrentDefinition().getId(), Killerwatt._test.ATTACKING_KILLERWATT);
  assert.deepEqual(npc.graphics, [Killerwatt._test.TRANSFORM_GRAPHIC]);
  assert.equal(Killerwatt._test.wake(npc), false, "already awake");
});

test("a melee attack click forces the melee chase; a ranged one does not", () => {
  const melee = new Player(null);
  const first = idleNpc();
  attackOption({ player: melee, npc: first });
  assert.equal(first.getCurrentDefinition().getId(), Killerwatt._test.ATTACKING_KILLERWATT);
  assert.equal(Killerwatt._test.forcedMelee.has(first), true);
  // A later melee click on the already-armed form still starts the chase.
  Killerwatt._test.forcedMelee.delete(first);
  attackOption({ player: melee, npc: first });
  assert.equal(Killerwatt._test.forcedMelee.has(first), true, "an armed form can still be forced by a melee click");

  const second = idleNpc();
  const far = { getLocation: () => ({ getX: () => 5, getY: () => 0, getZ: () => 0 }), getSize: () => 1 };
  const getMethod = core.CombatFactory.getMethod;
  core.CombatFactory.getMethod = () => ({ type: () => core.CombatType.RANGED });
  try {
    attackOption({ player: far, npc: second });
  } finally {
    core.CombatFactory.getMethod = getMethod;
  }
  assert.equal(second.getCurrentDefinition().getId(), Killerwatt._test.ATTACKING_KILLERWATT);
  assert.equal(Killerwatt._test.forcedMelee.has(second), false, "a ranged attack does not force the chase");
});

test("diagonal tiles are not melee reach", () => {
  const npc = idleNpc();
  const at = (x, y) => ({ getLocation: () => ({ getX: () => x, getY: () => y, getZ: () => 0 }), getSize: () => 1 });
  assert.equal(Killerwatt._test.adjacent(npc, at(1, 1)), false, "a corner touch is not melee");
  assert.equal(Killerwatt._test.adjacent(npc, at(1, 0)), true);
});

test("a hit that lands without a click still wakes the idle form", () => {
  const npc = idleNpc();
  Killerwatt._test.wakeOnHit({ attacker: new Player(null), target: npc, combatType: core.CombatType.MELEE });
  assert.equal(npc.getCurrentDefinition().getId(), Killerwatt._test.ATTACKING_KILLERWATT);
  assert.equal(Killerwatt._test.forcedMelee.has(npc), true);
});

test("the attacking form's method is registered, attacks every 2 ticks, and closes in only when forced", () => {
  assert.ok(providers.some(({ ids }) => ids.includes(Killerwatt._test.ATTACKING_KILLERWATT)));
  const method = new (Killerwatt._test.combatMethod())();
  assert.equal(method.attackSpeed(), Killerwatt._test.ATTACK_SPEED);
  assert.equal(method.type(), core.CombatType.MELEE);
  const npc = idleNpc();
  assert.equal(method.attackDistance(npc), Killerwatt._test.RANGED_DISTANCE);
  Killerwatt._test.forcedMelee.add(npc);
  assert.equal(method.attackDistance(npc), 1);
  method.onCombatEnded?.(npc);
  assert.equal(Killerwatt._test.forcedMelee.has(npc), true, "the chase ends on death or leaving, not combat end");
});
