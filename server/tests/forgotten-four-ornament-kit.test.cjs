// Ancient blood ornament kit (Wiki: awarded from the final awakened boss
// once all four are beaten awakened; a lost kit is regained from any
// awakened kill) and the Leviathan's awakened unique rate (Wiki: 3/96).
const assert = require("node:assert/strict");
const { test } = require("node:test");

const OrnamentKit = require("../plugins/bosses/ForgottenFour.OrnamentKit");
const { ITEM_ID, AWAKENED_KILLS } = OrnamentKit;

/** A looter with the given awakened kill counts and kit holdings. */
function looter(counts = {}, { inventory = 0, bank = 0 } = {}) {
  const attributes = {};
  for (const [boss, attribute] of Object.entries(AWAKENED_KILLS))
    if (counts[boss]) attributes[attribute] = counts[boss];
  return {
    getAttribute: (key) => attributes[key],
    getInventory: () => ({ getAmount: (id) => (id === ITEM_ID ? inventory : 0) }),
    getBanks: () => (bank ? [{ getAmount: (id) => (id === ITEM_ID ? bank : 0) }] : []),
  };
}

const ALL = { vardorvis: 1, duke: 1, whisperer: 1, leviathan: 1 };

test("the kit is owed on the awakened kill that completes the four, before its count lands", () => {
  // The current boss's count is still 0: the drop roll is not ordered after the count handler.
  assert.equal(OrnamentKit.owed(looter({ ...ALL, duke: 0 }), "duke", true), true);
  assert.equal(OrnamentKit.owed(looter(ALL), "leviathan", true), true, "and after, for a lost kit");
});

test("the kit is not owed while an awakened boss is unbeaten, on a normal kill, or when held", () => {
  assert.equal(OrnamentKit.owed(looter({ ...ALL, whisperer: 0 }), "leviathan", true), false);
  assert.equal(OrnamentKit.owed(looter(ALL), "leviathan", false), false, "a normal kill never re-awards it");
  assert.equal(OrnamentKit.owed(looter(ALL, { inventory: 1 }), "leviathan", true), false, "held in the inventory");
  assert.equal(OrnamentKit.owed(looter(ALL, { bank: 1 }), "leviathan", true), false, "held in the bank");
  assert.equal(OrnamentKit.owed(looter(ALL), "unknown", true), false);
});

test("the quest-item answer only speaks for the kit row", () => {
  const other = { itemId: 1234, player: looter(ALL) };
  OrnamentKit.answer(other, "duke", true);
  assert.equal(other.allowed, undefined);
  const kit = { itemId: ITEM_ID, player: looter({ ...ALL, duke: 0 }) };
  OrnamentKit.answer(kit, "duke", true);
  assert.equal(kit.allowed, true);
});

/** An api stub that records custom-event listeners and swallows the rest. */
function stubApi() {
  const listeners = new Map();
  return {
    core: {
      CombatMethod: class {},
      CombatType: { MELEE: 1, MAGIC: 2 },
      Location: class { constructor(x, y, z) { this.x = x; this.y = y; this.z = z; } },
    },
    persistAttribute() {},
    registerNpcCombatMethodProvider() {},
    onCombatHitResolved() {}, onNpcBeforeDeath() {}, onNpcDeath() {}, onPlayerLogin() {},
    onCustomEvent(name, fn) { listeners.set(name, [...(listeners.get(name) ?? []), fn]); },
    emit(name, event) { for (const fn of listeners.get(name) ?? []) fn(event); },
  };
}

test("Vardorvis answers through npc-drops:quest-item dispatch", () => {
  const Common = require("../plugins/bosses/vardorvis/Common.Vardorvis");
  const { Fight, attachFight } = require("../plugins/bosses/vardorvis/Fight.Vardorvis");
  const api = stubApi();
  Common.init(api);
  attachFight(api);
  const player = looter({ ...ALL, vardorvis: 0 });
  const boss = { setStatDrainImmune() {} };
  const fight = new Fight({ player, awakened: true, ended: false }, boss);
  boss.__vardorvisFight = fight;
  const request = { player, npc: boss, itemId: ITEM_ID, allowed: undefined };
  api.emit("npc-drops:quest-item", request);
  assert.equal(request.allowed, true, "his awakened kill completes the four");

  const normal = new Fight({ player, awakened: false, ended: false }, {});
  const normalBoss = { __vardorvisFight: normal };
  const normalRequest = { player, npc: normalBoss, itemId: ITEM_ID, allowed: undefined };
  api.emit("npc-drops:quest-item", normalRequest);
  assert.equal(normalRequest.allowed, false, "his normal kill does not");
});

test("Duke and the Whisperer answer from their fight's awakened flag", () => {
  const duke = require("../plugins/bosses/dukesucellus/Fight.DukeSucellus");
  const dukeRequest = {
    npc: { __dukeSucellusFight: { stats: { awakened: true } } },
    player: looter({ ...ALL, duke: 0 }), itemId: ITEM_ID,
  };
  duke.questItemDrop(dukeRequest);
  assert.equal(dukeRequest.allowed, true);
  const dukeNormal = {
    npc: { __dukeSucellusFight: { stats: { awakened: false } } },
    player: looter(ALL), itemId: ITEM_ID,
  };
  duke.questItemDrop(dukeNormal);
  assert.equal(dukeNormal.allowed, false);

  const whisperer = require("../plugins/bosses/whisperer/Fight.Whisperer");
  const whispererRequest = {
    npc: { __whispererFight: { awakened: true } },
    player: looter({ ...ALL, whisperer: 0 }), itemId: ITEM_ID,
  };
  whisperer.questItemDrop(whispererRequest);
  assert.equal(whispererRequest.allowed, true);
  const notHerFight = { npc: {}, player: looter(ALL), itemId: ITEM_ID };
  whisperer.questItemDrop(notHerFight);
  assert.equal(notHerFight.allowed, undefined, "another boss's npc is not hers to answer for");
});

test("the Leviathan answers through npc-drops:quest-item dispatch", () => {
  const Rewards = require("../plugins/bosses/leviathan/Rewards.Leviathan");
  const api = stubApi();
  Rewards.attach(api);
  const player = looter({ ...ALL, leviathan: 0 });
  const request = { player, npc: { __leviathanFight: { awakened: true, quest: false } }, itemId: ITEM_ID, allowed: undefined };
  api.emit("npc-drops:quest-item", request);
  assert.equal(request.allowed, true);
  const questRequest = { player, npc: { __leviathanFight: { awakened: true, quest: true } }, itemId: ITEM_ID, allowed: undefined };
  api.emit("npc-drops:quest-item", questRequest);
  assert.equal(questRequest.allowed, false, "Desert Treasure II's own fight is not an awakened kill");
});

test("an awakened Leviathan kill rolls the tradeable unique stage three times as often (3/96)", () => {
  const Rewards = require("../plugins/bosses/leviathan/Rewards.Leviathan");
  const api = stubApi();
  Rewards.attach(api);

  const awakenedRules = [];
  api.emit("npc-drops:chance", { npc: { __leviathanFight: { awakened: true, quest: false } }, rules: awakenedRules });
  assert.deepEqual(awakenedRules.map((rule) => [rule.pattern.source, rule.multiplier]), [["^tradeable_uniques$", 3]]);
  assert.ok(awakenedRules[0].pattern.test("tradeable_uniques"), "the rule matches the ordered unique stage");

  const normalRules = [];
  api.emit("npc-drops:chance", { npc: { __leviathanFight: { awakened: false, quest: false } }, rules: normalRules });
  assert.deepEqual(normalRules, [], "a normal kill rolls 1/96");

  const questRules = [];
  api.emit("npc-drops:chance", { npc: { __leviathanFight: { awakened: true, quest: true } }, rules: questRules });
  assert.deepEqual(questRules, [], "the quest fight rolls 1/96");
});
