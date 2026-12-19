// Run after `yarn build`: node --test tests/gelatinnoth-mother.test.cjs
// The Gelatinnoth Mother (plugins/npcs/GelatinnothMother.plugin.js): colour cycle, weakness, attack.
const assert = require("node:assert/strict");
const { test, before, afterEach } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { PluginManager } = require("../dist/plugins/PluginManager");

const real = PluginManager.getCoreApi();
const { CombatType, CombatSpells } = real;
const sent = [];
const styled = [];
const tasks = [];
class FakeHit {
  constructor(attacker, target, method, delay) {
    Object.assign(this, { attacker, target, method, delay, type: method.type() });
  }
}
const core = {
  ...real,
  PendingHit: FakeHit,
  CombatFactory: { applyStyleDamage: (hit, max) => styled.push([hit.type, max]) },
  Projectile: {
    LEGACY_MAGIC_END_BASE: real.Projectile.LEGACY_MAGIC_END_BASE,
    arrivalTicks: () => 2,
    createProjectile: (...args) => ({ sendProjectile: () => sent.push(args) }),
  },
  TaskManager: { submit: (task) => tasks.push(task) },
};
const providers = [];
const hitHooks = [];
const dealtHooks = [];
const customEvents = new Map();
const Mother = require("../plugins/npcs/GelatinnothMother.plugin");
const { PHASES, families, phaseOf, weaknessOf, enforceWeakness, changeColour, cycles } = Mother._test;

before(() => {
  Mother.register({
    core,
    registerNpcCombatMethodProvider: (ids, ctor, options) => providers.push({ ids, ctor, options }),
    onNpcHitModify: (handler, options) => hitHooks.push({ handler, options }),
    onPlayerDealtDamage: (handler) => dealtHooks.push(handler),
    onCustomEvent: (name, handler) => customEvents.set(name, handler),
  });
});

afterEach(() => {
  sent.length = 0;
  styled.length = 0;
  tasks.length = 0;
});

function mother(realId, transform = -1, { owner = null } = {}) {
  const npc = {
    realId,
    transform,
    shown: [],
    getRealId: () => npc.realId,
    getId: () => (npc.transform !== -1 ? npc.transform : npc.realId),
    setNpcTransformationId: (id) => (npc.transform = id),
    getOwner: () => owner,
    getCombat: () => ({ getTarget: () => null }),
    isRegistered: () => true,
    getHitpoints: () => 240,
    performAnimation: (animation) => npc.shown.push(animation.getId()),
  };
  return npc;
}

function hit(type, spellKey = null) {
  const h = { total: 15 };
  h.getCombatType = () => type;
  h.getSpell = () => (spellKey ? CombatSpells[spellKey] : null);
  h.setTotalDamage = (damage) => (h.total = damage);
  return h;
}

test("every quest and Nightmare Zone form fights with the one script", () => {
  assert.equal(providers.length, 1);
  assert.deepEqual([...providers[0].ids].sort((a, b) => a - b), [
    4884, 4885, 4886, 4887, 4888, 4889,
    6312, 6313, 6314, 6315, 6316, 6317,
    6373, 6374, 6375, 6376, 6377, 6378,
  ]);
  assert.equal(providers[0].options.singleton, false);
  // Checked as a player's hit is queued (before its XP) and again, before ordinary hooks, as it lands.
  assert.deepEqual(hitHooks, [{ handler: enforceWeakness, options: { stage: "base" } }]);
  assert.deepEqual(dealtHooks, [Mother._test.blockQueuedHit]);
  // Recipe for Disaster's finale starts her cycle as the Culinaromancer summons her, through this event.
  assert.equal(typeof customEvents.get("gelatinnoth-mother:start-cycle"), "function");
});

test("forms follow the cache names: air, melee, water, fire, ranged, earth", () => {
  const [quest, normal, hard] = families();
  assert.deepEqual(quest, { air: 4884, melee: 4885, water: 4886, fire: 4887, ranged: 4888, earth: 4889 });
  assert.deepEqual(normal, { air: 6373, melee: 6374, water: 6375, fire: 6376, ranged: 6377, earth: 6378 });
  assert.deepEqual(hard, { air: 6312, melee: 6313, water: 6314, fire: 6315, ranged: 6316, earth: 6317 });
});

test("she cycles white, blue, orange, brown, red, green, says each form's sound and tells her owner (RFD-Finish)", () => {
  const messages = [];
  const owner = { isPlayer: () => true, sendMessage: (text) => messages.push(text) };
  const npc = mother(4884, 4884, { owner });
  const said = [];
  npc.forceChat = (text) => said.push(text);
  const seen = [];
  for (let i = 0; i < PHASES.length; i++) {
    changeColour(npc);
    seen.push(npc.getId());
  }
  assert.deepEqual(seen, [4886, 4885, 4889, 4887, 4888, 4884]);
  assert.deepEqual(messages, ["blue", "orange", "brown", "red", "green", "white"].map((colour) => `The Gelatinnoth changes to ${colour}...`));
  assert.deepEqual(said, ["Krrrrrrk", "Chkhkhkhkhk", "Krrrrrrssssssss", "Sssssrrrkkkkkk", "Krkrkrkrkrkrkrkr", "Tktktktktktkt"]);
});

test("a Nightmare Zone mother changes within her own family", () => {
  const npc = mother(6312);
  changeColour(npc);
  assert.equal(npc.getId(), 6314);
  changeColour(npc);
  assert.equal(npc.getId(), 6313);
});

test("only her colour's weakness hurts her", () => {
  const cases = [
    [4884, hit(CombatType.MAGIC, "WIND_STRIKE"), 15],
    [4884, hit(CombatType.MAGIC, "WATER_SURGE"), 0],
    [4884, hit(CombatType.MELEE), 0],
    [4886, hit(CombatType.MAGIC, "WATER_BLAST"), 15],
    [4886, hit(CombatType.RANGED), 0],
    [4885, hit(CombatType.MELEE), 15],
    [4885, hit(CombatType.MAGIC, "FIRE_WAVE"), 0],
    [4889, hit(CombatType.MAGIC, "EARTH_BOLT"), 15],
    [4887, hit(CombatType.MAGIC, "FIRE_SURGE"), 15],
    [4887, hit(CombatType.MAGIC), 0],
    [4888, hit(CombatType.RANGED), 15],
    [4888, hit(CombatType.MELEE), 0],
    [6316, hit(CombatType.RANGED), 15],
    [6377, hit(CombatType.RANGED), 15],
    [6377, hit(CombatType.MAGIC, "WIND_SURGE"), 0],
  ];
  for (const [id, h, expected] of cases) {
    const npc = mother(id);
    enforceWeakness({ npc, hit: h });
    assert.equal(h.total, expected, `${id} ${h.getCombatType()} ${h.getSpell()?.spellId?.()}`);
  }
  assert.equal(weaknessOf(hit(CombatType.MAGIC, "WIND_BOLT")), "air");
  assert.equal(phaseOf({ getId: () => 3000, getRealId: () => 3000 }), -1);
});

test("other NPCs are untouched", () => {
  const h = hit(CombatType.MELEE);
  enforceWeakness({ npc: { getId: () => 988, getRealId: () => 988 }, hit: h });
  assert.equal(h.total, 15);
});

test("her colour cycle starts once, when she first fights", () => {
  const npc = mother(4884);
  enforceWeakness({ npc, hit: hit(CombatType.MELEE) });
  enforceWeakness({ npc, hit: hit(CombatType.MELEE) });
  assert.equal(tasks.length, 1);
  assert.ok(cycles.has(npc));
  for (let tick = 0; tick < 29; tick++) tasks[0].execute();
  assert.equal(npc.getId(), 4884);
  tasks[0].execute();
  assert.equal(npc.getId(), 4886);
});

test("each attack is one ranged and one magic hit of up to 20, with her ranged animation and shot", () => {
  const Method = providers[0].ctor;
  const npc = mother(4884);
  const player = { isPlayer: () => true };
  const attack = new Method(npc);
  assert.equal(attack.type(), CombatType.RANGED);
  attack.start(npc, player);
  assert.deepEqual(npc.shown, [1343]);
  assert.equal(sent.length, 1);
  assert.equal(sent[0][2], 599);
  const hits = attack.hits(npc, player);
  assert.deepEqual(hits.map((h) => h.type), [CombatType.RANGED, CombatType.MAGIC]);
  assert.deepEqual(hits.map((h) => h.delay), [2, 2]);
  assert.deepEqual(styled, [[CombatType.RANGED, 20], [CombatType.MAGIC, 20]]);
  assert.equal(attack.type(), CombatType.RANGED);
});
