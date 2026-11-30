// Run after `yarn build`: node --test tests/gridmaster-weapons.test.cjs
// The Thunder khopesh's lightning and the dogsword's combined godsword effects.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { ItemIdentifiers } = require("../dist/util/ItemIdentifiers");
const GridCommon = require("../plugins/modes/gridmaster/Common.GridMaster");
const Weapons = require("../plugins/modes/gridmaster/Weapons.GridMaster");

const specials = new Map();
const ran = [];
let secondary = true;
const core = {
  CacheDefinitions, ItemIdentifiers,
  Equipment: { WEAPON_SLOT: 3 },
  CombatType: { MELEE: "melee", RANGED: "ranged" },
  CombatFactory: { canAttackSecondaryTarget: () => secondary },
  HitDamage: class { constructor(damage) { this.damage = damage; } setSource() { return this; } },
  HitMask: { RED: 1, BLUE: 2 },
  MeleeCombatMethod: class {},
  Animation: class {},
  CombatSpecial: { drain() {}, getForWeaponId: (id) => ({ getCombatMethod: () => ({ handleAfterHitEffects: () => ran.push(id) }) }) },
};

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  GridCommon.init({ core, getPluginConfig: () => true, setWorldProfile: () => {} });
  Weapons.registerSpecials({ registerCombatSpecial: (special) => specials.set(special.id, special) });
});

test("both weapons are the grid's items, and the dogsword runs the four other godswords' effects", () => {
  assert.equal(CacheDefinitions.getItem(specials.get("thunder_khopesh").itemIds[0]).name, "Thunder khopesh");
  assert.equal(CacheDefinitions.getItem(specials.get("dogsword").itemIds[0]).name, "The dogsword");
  specials.get("dogsword").combatMethod.handleAfterHitEffects({});
  assert.deepEqual(ran, [ItemIdentifiers.BANDOS_GODSWORD, ItemIdentifiers.ZAMORAK_GODSWORD, ItemIdentifiers.SARADOMIN_GODSWORD, ItemIdentifiers.ANCIENT_GODSWORD]);
});

function mobile(x, y, hits) {
  return {
    isNpc: () => true, getHitpoints: () => 100, getSize: () => 1,
    getLocation: () => ({ getX: () => x, getY: () => y, getZ: () => 0 }),
    getCombat: () => ({ addDamage() {}, getHitQueue: () => ({ addPendingDamage: ([hit]) => hits.push([x, y, hit.damage]) }) }),
  };
}

test("the bolt strikes the 3x3 it was called to: a target that left is missed, neighbours need leave", () => {
  const hits = [];
  const target = mobile(10, 10, hits);
  const near = mobile(11, 11, hits);
  const far = mobile(12, 10, hits);
  const attacker = { getLocalNpcs: () => [target, near, far] };
  Weapons.strike(attacker, target, { x: 10, y: 10, z: 0 }, 20, () => 0.999);
  assert.deepEqual(hits, [[10, 10, 20], [11, 11, 20]]);
  hits.length = 0;
  secondary = false;
  Weapons.strike(attacker, target, { x: 13, y: 10, z: 0 }, 20, () => 0.999);
  assert.deepEqual(hits, [], "the target moved away, and the neighbour may not be splashed");
});

test("the passive: a landed ordinary melee hit with the khopesh, one time in five", () => {
  const khopesh = CacheDefinitions.getObjId("thunder_khopesh");
  const called = [];
  const attacker = { getProfile: () => "gridmaster", getEquipment: () => ({ get: () => ({ getId: () => khopesh }) }) };
  const hit = (accurate, method = {}) => ({ isAccurate: () => accurate, getCombatType: () => "melee", getCombatMethod: () => method });
  const swing = (entry, roll) => Weapons.passive({ attacker, target: {}, hit: entry }, (a, t, share) => called.push(share), () => roll);
  swing(hit(true), 0.1);
  swing(hit(true), 0.5);
  swing(hit(false), 0.1);
  swing(hit(true, specials.get("thunder_khopesh").combatMethod), 0.1);
  assert.deepEqual(called, ["passive"]);
});

test("a bolt shows the recorded charge, then three ticks later the strike on the target and its tile", () => {
  const log = [];
  const tasks = [];
  Object.assign(core, {
    Task: class { constructor(ticks) { this.ticks = ticks; } stop() {} },
    TaskManager: { submit: (task) => tasks.push(task) },
    DamageFormulas: { sourceMaxHit: () => 40 },
    Graphic: { atHeight: (id) => id },
    Location: class { constructor(x, y, z) { Object.assign(this, { x, y, z }); } },
    World: { sendLocalGraphics: (id, at) => log.push(["tile", id, at.x, at.y]) },
  });
  const attacker = {
    isRegistered: () => true, getHitpoints: () => 99, getLocalNpcs: () => [],
    getPacketSender: () => ({ sendSoundEffect: (id, loops, delay) => log.push(["sound", id, delay]) }),
  };
  const hits = [];
  const target = Object.assign(mobile(10, 10, hits), { performGraphic: (id) => log.push(["target", id]) });
  Weapons.callLightning(attacker, target, "passive");
  assert.deepEqual(log, [["target", 3032], ["sound", 6182, 0]]);
  assert.equal(tasks[0].ticks, 3);
  log.length = 0;
  tasks[0].execute();
  assert.deepEqual(log, [["target", 3031], ["tile", 3031, 10, 10], ["sound", 6182, 30]]);
  assert.equal(hits.length, 1);
});

test("the dogsword's special has its recorded animation, graphic and sound", () => {
  const log = [];
  Object.assign(core, { Animation: class { constructor(id) { this.id = id; } }, Graphic: { atHeight: (id) => id } });
  Weapons.registerSpecials({ registerCombatSpecial: (special) => specials.set(special.id, special) });
  specials.get("dogsword").combatMethod.start({
    isPlayer: () => true,
    performAnimation: (animation) => log.push(animation.id),
    performGraphic: (id) => log.push(id),
    getPacketSender: () => ({ sendSoundEffect: (id) => log.push(id) }),
  });
  assert.deepEqual(log, [11913, 3059, 9900]);
});
