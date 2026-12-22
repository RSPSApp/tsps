// Run after `yarn build`: node --test tests/echo-grid-items.test.cjs
// Raging Echoes' Echo weapons and armour (thunder khopesh, dogsword, Sunlight spear, Thousand-dragon ward, Sunlit
// bracers) are Grid Master's items: the same plugins serve a Raging Echoes character when no Grid Master world is up.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { ItemIdentifiers } = require("../dist/util/ItemIdentifiers");
const Weapons = require("../plugins/modes/gridmaster/Weapons.GridMaster");
const Items = require("../plugins/modes/gridmaster/Items.GridMaster");
const Equipment = require("../plugins/modes/data/league-5-echo-equipment.json");

const specials = new Map();
const core = {
  CacheDefinitions, ItemIdentifiers,
  Equipment: { WEAPON_SLOT: 3, SHIELD_SLOT: 5, HANDS_SLOT: 9 },
  CombatType: { MELEE: "melee" },
  MeleeCombatMethod: class {}, Animation: class {}, CombatSpecial: { drain() {}, getForWeaponId: () => null },
};
const events = {};
const api = { core, registerCombatSpecial: (s) => specials.set(s.id, s), onCombatHitResolved() {}, onCombatHitDamage() {}, onCustomEvent: (n, f) => { events[n] = f; }, onPlayerLogin() {} };

const wearing = (slot, id, league) => ({ league, isPlayer: () => true, getAsPlayer() { return this; }, getEquipment: () => ({ get: (s) => (s === slot ? { getId: () => id } : null) }) });

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  Weapons(api, (player) => player.league === 5);
  Items(api);
});

test("the Echo weapons are registered by their Raging Echoes ids", () => {
  assert.deepEqual(specials.get("thunder_khopesh").itemIds, [ItemIdentifiers.THUNDER_KHOPESH]);
  assert.deepEqual(specials.get("dogsword").itemIds, [ItemIdentifiers.THE_DOGSWORD]);
  assert.deepEqual(specials.get("sunlight_spear").itemIds, [ItemIdentifiers.SUNLIGHT_SPEAR]);
});

test("the khopesh's lightning serves a Raging Echoes character, not a main one", () => {
  const calls = [];
  const hit = { isAccurate: () => true, getCombatType: () => "melee", getCombatMethod: () => null };
  for (const league of [5, 0]) {
    const attacker = { league, getProfile: () => "main", getEquipment: () => ({ get: () => ({ getId: () => ItemIdentifiers.THUNDER_KHOPESH }) }) };
    Weapons.passive({ attacker, target: {}, hit }, (a) => calls.push(a.league), () => 0);
  }
  assert.deepEqual(calls, [5]);
});

test("the ward blocks poison, venom, dragonfire and disease; the bracers double healing", () => {
  const { SHIELD_SLOT, HANDS_SLOT } = core.Equipment;
  for (const kind of ["poison", "venom", "dragonfire", "disease", "chill"]) {
    const status = { kind, target: wearing(SHIELD_SLOT, ItemIdentifiers.THOUSAND_DRAGON_WARD, 5), allow: true };
    events["combat:status-apply"](status);
    assert.equal(status.allow, false, kind);
  }
  const bare = { kind: "poison", target: wearing(SHIELD_SLOT, 1, 5), allow: true };
  events["combat:status-apply"](bare);
  assert.equal(bare.allow, true);
  const heal = { player: wearing(HANDS_SLOT, ItemIdentifiers.SUNLIT_BRACERS, 5), amount: 10 };
  events["stats:heal"](heal);
  assert.equal(heal.amount, 20);
});

test("Raging Echoes' drop table lists the khopesh and ward from the King Black Dragon and the dogsword from Cerberus", () => {
  assert.deepEqual(Equipment.bosses["king-black-dragon"].map((e) => e.item), ["THUNDER_KHOPESH", "THOUSAND_DRAGON_WARD"]);
  assert.deepEqual(Equipment.bosses.cerberus.map((e) => e.item), ["THE_DOGSWORD"]);
});
