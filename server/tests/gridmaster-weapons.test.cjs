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
  Location: class { constructor(x, y, z) { Object.assign(this, { x, y, z }); } },
  CombatType: { MELEE: "melee", RANGED: "ranged" },
  CombatFactory: { canAttackSecondaryTarget: () => secondary },
  HitDamage: class { constructor(damage) { this.damage = damage; } setSource() { return this; } markCreditsSource() { return this; } },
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
    getCombat: () => ({ sameFight: () => () => true, getHitQueue: () => ({ addPendingDamage: ([hit]) => hits.push([x, y, hit.damage]) }) }),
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
    DamageFormulas: { calculateMaxMeleeHit: () => 40 },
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
  assert.deepEqual(log, [["tile", 3031, 10, 10], ["sound", 6182, 30], ["target", 3031]], "the strike shows on the tile and on every victim, the target included");
  assert.equal(hits.length, 1);
});

test("the dogsword's special has its recorded animation, graphic and sound", () => {
  const log = [];
  Object.assign(core, { Animation: class { constructor(id) { this.id = id; } }, Graphic: { atHeight: (id) => id } });
  Weapons.registerSpecials({ registerCombatSpecial: (special) => specials.set(special.id, special) });
  const wielder = {
    isPlayer: () => true,
    performAnimation: (animation) => log.push(animation.id),
    performGraphic: (id) => log.push(id),
    forceChat: (text) => log.push(text),
    getPacketSender: () => ({ sendSoundEffect: (id) => log.push(id) }),
  };
  const random = Math.random;
  try {
    Math.random = () => 0.01;
    specials.get("dogsword").combatMethod.start(wielder);
    assert.deepEqual(log.splice(0), [11913, 3059, 9900]);
    Math.random = () => 0.009;
    specials.get("dogsword").combatMethod.start(wielder);
    assert.deepEqual(log, [11913, 3059, "Woof!", 652], "the rare bark");
  } finally {
    Math.random = random;
  }
});

test("Sunlight spear: stacks per attack (20 at most), Sol Slam costs 7 and hits NPCs within 3 tiles for up to the max hit plus 3% a prayer bonus", () => {
  secondary = true;
  const log = [];
  const tasks = [];
  const spear = CacheDefinitions.getObjId("weapon_of_sol");
  Object.assign(core, {
    Task: class { constructor(ticks) { this.ticks = ticks; } stop() {} },
    TaskManager: { submit: (task) => tasks.push(task) },
    DamageFormulas: { sourceMaxHit: () => 100 },
    BonusManager: { PRAYER: 3 },
    Animation: class { constructor(id) { this.id = id; } },
    Graphic: { atHeight: (id, height, delay) => ({ id, delay, valueOf: () => id }) },
  });
  const hits = [];
  const near = mobile(12, 10, hits);
  const edge = mobile(13, 12, hits);
  const far = mobile(14, 10, hits);
  const dead = Object.assign(mobile(11, 10, hits), { getHitpoints: () => 0 });
  const attributes = new Map();
  const player = {
    isPlayer: () => true, getAsPlayer() { return this; }, getProfile: () => "gridmaster",
    getAttribute: (key) => attributes.get(key), setAttribute: (key, value) => attributes.set(key, value),
    getEquipment: () => ({ get: () => ({ getId: () => spear }) }),
    getLocation: () => ({ getX: () => 10, getY: () => 10, getZ: () => 0 }),
    getLocalNpcs: () => [near, edge, far, dead],
    getCombat: () => ({ getTarget: () => null }),
    getBonusManager: () => ({ getOtherBonus: () => [0, 0, 0, 10] }),
    getPacketSender: () => ({ sendConfig: (id, value) => log.push(["varp", id, value]), sendSoundEffect: (id) => log.push(["sound", id]),
      sendGlobalGraphic: (gfx, tile) => rays.push([gfx.id, gfx.delay, tile.x, tile.y]) }),
    performAnimation: (animation) => log.push(["anim", animation.id]),
    performGraphic: (gfx) => log.push(["gfx", gfx.id]),
    sendMessage: (text) => log.push(["msg", text]),
  };
  for (let n = 0; n < 25; n++) Weapons.addStack({ attacker: player, combatType: "melee" });
  assert.equal(Weapons.stacks(player), 20);
  Weapons.addStack({ attacker: player, combatType: "ranged" });
  assert.equal(Weapons.stacks(player), 20);
  log.length = 0;
  const rays = [];
  const tasksBefore = tasks.length;
  Weapons.solSlam(player, () => 0.999);
  assert.equal(Weapons.stacks(player), 13);
  assert.deepEqual(log.slice(0, 3), [["varp", 4600, 13], ["anim", 11933], ["gfx", 3079]]);
  const id = (name) => CacheDefinitions.getSpotanimId(`league_5_shieldslam_dust_travel_${name}`);
  assert.equal(rays.length, 24, "eight rays of three tiles");
  assert.deepEqual(rays.filter((ray) => ray[0] === id("north")), [[id("north"), 30, 10, 11], [id("north"), 40, 10, 12], [id("north"), 50, 10, 13]]);
  assert.deepEqual(rays.filter((ray) => ray[0] === id("southwest")).map((ray) => ray.slice(1)), [[30, 9, 9], [40, 8, 8], [50, 7, 7]]);
  tasks.at(-1).execute();
  assert.ok(tasks.length > tasksBefore);
  assert.deepEqual(log.at(-1), ["sound", 10043]);
  assert.deepEqual(hits, [[12, 10, 130], [13, 12, 130]], "10 prayer bonus is +30%; out of reach and dead ones are spared");
  Weapons.setStacks(player, 6);
  log.length = 0;
  Weapons.solSlam(player);
  assert.deepEqual(log, [["msg", "You need 7 Sunlight stacks to do that."]]);
  Weapons.teleported({ player });
  assert.equal(Weapons.stacks(player), 0);
});
