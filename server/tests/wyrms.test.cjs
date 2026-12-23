// Run after `yarn build`: node --test tests/wyrms.test.cjs
// Wyrms and wyrmlings in combat (plugins/npcs/Wyrms.plugin.js, docs/wyrms.md).
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { Location } = require("../dist/game/model/Location");
const { PluginManager } = require("../dist/plugins/PluginManager");

const sent = [];
/** A PendingHit stand-in that "rolled" its NPC's full max hit. */
class FakeHit {
  constructor(attacker, target, method, delay) {
    Object.assign(this, { attacker, target, method, delay, damage: attacker.getCurrentDefinition().getMaxHit(), type: method.type() });
  }
  getTotalDamage() { return this.damage; }
  setTotalDamage(value) { this.damage = value; }
  changeRolls(change) { this.damage = Math.floor(change(this.damage)); }
}

const real = PluginManager.getCoreApi();
const core = {
  ...real,
  PendingHit: FakeHit,
  Projectile: { createProjectile: (...args) => ({ sendProjectile: () => sent.push(args) }), ticksToLand: real.Projectile.ticksToLand },
};
const providers = [];
const Wyrms = require("../plugins/npcs/Wyrms.plugin");

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
  new NpcDefinitionLoader().load();
  Wyrms.register({ core, registerNpcCombatMethodProvider: (ids, ctor) => providers.push({ ids, ctor }) });
});

const providerFor = (id) => providers.find((entry) => entry.ids.includes(id)).ctor;

function mobile(id, x, y, size = 1, z = 0) {
  const shown = [];
  return {
    shown,
    getLocation: () => new Location(x, y, z),
    getSize: () => size,
    getCurrentDefinition: () => real.NpcDefinition.forId(id),
    performAnimation: (animation) => shown.push(`anim ${animation.getId()}`),
    performGraphic: (graphic) => shown.push(`gfx ${graphic.getId()}`),
  };
}

test("wyrms and wyrmlings each get their combat method, for both forms", () => {
  assert.deepEqual(providers.map((entry) => entry.ids), [[8610, 8611], [10398, 10399], [12584, 12585], [13031, 13032, 16296, 16297]]);
});

test("beside means touching the footprint along an edge, not diagonally", () => {
  const { beside } = Wyrms._test;
  const wyrm = mobile(8611, 10, 10, 3); // covers 10..12
  assert.ok(beside(wyrm, mobile(0, 13, 11)));
  assert.ok(beside(wyrm, mobile(0, 11, 9)));
  assert.ok(!beside(wyrm, mobile(0, 13, 13)), "diagonal");
  assert.ok(!beside(wyrm, mobile(0, 15, 11)), "two tiles off");
});

test("a wyrm casts from a distance (Wiki), without walking in, and melees when beside", () => {
  const Method = providerFor(8611);
  const wyrm = mobile(8611, 10, 10, 3);
  const far = mobile(0, 18, 11);

  const method = new Method();
  assert.equal(method.type(), real.CombatType.MAGIC, "magic reach until an attack starts");
  assert.equal(method.attackDistance(wyrm), 10);
  sent.length = 0;
  method.start(wyrm, far);
  assert.deepEqual(wyrm.shown, ["anim 8271"], "wyrm_attack_magic");
  assert.equal(sent[0][2], 1634, "wyrm_range_proj");
  const [magicHit] = method.hits(wyrm, far);
  assert.equal(magicHit.damage, 13, "magic max hit 13");
  method.handleAfterHitEffects({ getCombatType: () => real.CombatType.MAGIC, isAccurate: () => true, getTarget: () => far });
  assert.deepEqual(far.shown, ["gfx 1635"], "wyrm_range_impact");

  const close = mobile(0, 13, 11);
  const melee = new Method();
  melee.start(wyrm, close);
  assert.equal(melee.type(), real.CombatType.MELEE);
  assert.equal(wyrm.shown.at(-1), "anim 8270", "wyrm_attack_melee");
  const [meleeHit] = melee.hits(wyrm, close);
  assert.equal(meleeHit.delay, 1);
  assert.equal(meleeHit.damage, 10, "the 13 roll scaled to melee's 10");
});

test("a wyrm's magic hits as its projectile lands, at each range (#1862)", () => {
  const Method = providerFor(8611);
  const wyrm = mobile(8611, 10, 10, 3);
  for (const [x, end, ticks] of [[14, 58, 2], [15, 61, 3], [8, 52, 2], [7, 55, 2], [21, 79, 3]]) {
    const target = mobile(0, x, 10);
    const method = new Method();
    sent.length = 0;
    method.start(wyrm, target);
    assert.deepEqual(sent[0].slice(3), [30, end, 37.5, 16], "recorded: start 30, end 46 + 3 a tile from its south-west tile, heights 150 and 64 as sent");
    assert.equal(method.hits(wyrm, target)[0].delay, ticks, `${Math.abs(x - 10)} tiles from its south-west tile: the tick it lands`);
  }
});

test("a wyrm's magic timing stays finite across floors and matches the horizontal shot distance", () => {
  const Method = providerFor(8611);
  const wyrm = mobile(8611, 10, 10, 3, 0);
  const target = mobile(0, 14, 10, 1, 1);
  const method = new Method();
  sent.length = 0;
  method.start(wyrm, target);
  assert.equal(sent[0][4], 58, "46 base cycles plus four horizontal tiles");
  assert.equal(method.hits(wyrm, target)[0].delay, 2, "the hit waits for the finite projectile flight");
});

test("wyrms make the wyrmlings' captured hit sound, which isn't a rise sound", () => {
  const captured = require("../data/definitions/npc-combat-sounds.json").npcs["13032"].hit;
  for (const id of [8610, 8611, 10398, 10399, 12584, 12585]) {
    assert.deepEqual([[real.NpcDefinition.forId(id).getHitSound(), 0]], captured, `${id}`);
  }
  const families = require("../data/definitions/dormant-npcs.json").families.filter((family) => /Wyrm/.test(family.name));
  assert.equal(families.length, 3);
  for (const family of families) assert.equal(family.revealSound, undefined, `${family.name}: a rise without a hit is silent`);
});

test("a wyrmling only melees, up to 5", () => {
  const Method = providerFor(16296);
  const wyrmling = mobile(16296, 10, 10, 2);
  const method = new Method();
  assert.equal(method.type(), real.CombatType.MELEE);
  assert.equal(method.attackDistance(wyrmling), 1);
  method.start(wyrmling, mobile(0, 12, 10));
  assert.deepEqual(wyrmling.shown, ["anim 8270"]);
  assert.equal(method.hits(wyrmling, mobile(0, 12, 10))[0].damage, 5);
});

test("their block and death animations are the cache's, not guessed ones", () => {
  for (const id of [8610, 8611, 10398, 10399, 12584, 12585, 13031, 13032, 16296, 16297]) {
    const definition = real.NpcDefinition.forId(id);
    assert.equal(definition.getDefenceAnim(), -1, `${id} doesn't block`);
    assert.equal(definition.getDeathAnim(), 8272, `${id} wyrm_death`);
  }
});

test("a superior Shadow Wyrm casts its own projectile, and melees up to the Wiki's max hit", () => {
  for (const [id, magicMax, meleeMax] of [[10399, 25, 28], [12585, 37, 41]]) {
    const Method = providerFor(id);
    const wyrm = mobile(id, 10, 10, 5);
    const far = mobile(0, 20, 11);
    const magic = new Method();
    sent.length = 0;
    magic.start(wyrm, far);
    assert.equal(sent[0][2], 1814, "superior_wyrm_range_proj");
    assert.equal(magic.hits(wyrm, far)[0].damage, magicMax);
    const close = mobile(0, 15, 11);
    const melee = new Method();
    melee.start(wyrm, close);
    assert.equal(melee.hits(wyrm, close)[0].damage, meleeMax);
    assert.deepEqual(wyrm.shown, ["anim 8271", "anim 8270"]);
  }
});

test("magic-capable wyrms play their own melee/magic attack sounds while wyrmlings delegate to NpcCombatSounds", () => {
  const playerTarget = (x, y) => {
    const heard = [];
    const self = {
      heard,
      getLocation: () => new Location(x, y, 0),
      getSize: () => 1,
      isPlayer: () => true,
      getAsPlayer: () => self,
      isRegistered: () => true,
      isUnwatchedBot: () => false,
      getPacketSender: () => ({ sendSoundEffect: (id, _loops, delay) => heard.push([id, delay]) }),
    };
    return self;
  };
  for (const [id, size, closeX, farX] of [[8611, 3, 13, 18], [10399, 5, 15, 20], [12585, 5, 15, 20]]) {
    const Method = providerFor(id);
    const wyrm = mobile(id, 10, 10, size);
    const close = playerTarget(closeX, 11);
    const melee = new Method();
    assert.equal(melee.playsOwnAttackSound(), true, `${id} playsOwnAttackSound`);
    melee.start(wyrm, close);
    assert.deepEqual(close.heard, [[4085, 0]], `${id} melee attack sound`);

    const far = playerTarget(farX, 11);
    const magic = new Method();
    magic.start(wyrm, far);
    assert.deepEqual(far.heard, [[4085, 5], [1965, 20]], `${id} magic attack sounds`);
  }
  for (const id of [13031, 13032, 16296, 16297]) {
    const Method = providerFor(id);
    const wyrmling = mobile(id, 10, 10, 2);
    const target = playerTarget(12, 10);
    const method = new Method();
    assert.equal(method.playsOwnAttackSound(), false, `wyrmling ${id} does not play own attack sound`);
    method.start(wyrmling, target);
    assert.deepEqual(target.heard, [], `wyrmling ${id} sends no plugin attack sound`);
  }

  // sendSounds safely no-ops for an NPC target, a logged-out player, or a target missing isRegistered.
  const Method = providerFor(8611);
  const wyrm = mobile(8611, 10, 10, 3);
  const npcTarget = { ...playerTarget(13, 11), isPlayer: () => false };
  new Method().start(wyrm, npcTarget);
  assert.deepEqual(npcTarget.heard, [], "NPC target receives no private synth sound");

  const loggedOut = { ...playerTarget(18, 11), isRegistered: () => false };
  new Method().start(wyrm, loggedOut);
  assert.deepEqual(loggedOut.heard, [], "logged-out player receives no private synth sound");

  const unregistered = playerTarget(13, 11);
  delete unregistered.isRegistered;
  new Method().start(wyrm, unregistered);
  assert.deepEqual(unregistered.heard, [], "target without isRegistered receives no private synth sound");
});
