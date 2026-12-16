// Run after `yarn build`: node --test tests/sigils-iterations.test.cjs
//
// Each Deadman iteration is its own ruleset: permanent has no sigils and no Skull Store; attune is Armageddon and
// Annihilation, monster drops Armageddon and earlier, the Skull Store Annihilation.
const assert = require("node:assert/strict");
const { test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const Common = require("../plugins/modes/deadman/Common.DeadmanMode");
const Sigils = require("../plugins/items/Sigils.plugin");

const config = (iteration) => (key, fallback) => (key === "DeadmanMode:enabled" ? true : key === "DeadmanMode:iteration" ? iteration : fallback);

function hooks(iteration) {
  const seen = [];
  const api = new Proxy({ getPluginConfig: config(iteration), core: { CacheDefinitions: { getItem: () => ({ name: "Sigil" }) }, CombatType: { MELEE: 0, RANGED: 1, MAGIC: 2 }, PrayerHandler: {} } }, {
    get: (target, name) => (name in target ? target[name] : () => { seen.push(String(name)); }),
  });
  Sigils.register(api);
  return seen;
}

test("permanent gets no sigil hooks at all, and no Skull Store", () => {
  assert.deepEqual(hooks("permanent"), []);
  assert.deepEqual(hooks(undefined), [], "the default iteration is permanent");
  for (const unit of ["SigilAttune", "SigilDrops", "Skull", "Points", "SigilActivated", "SigilEffects"]) assert.equal(Common.includes(unit, { getPluginConfig: config("permanent") }), false, unit);
});

test("each sigil unit loads in its own iterations only", () => {
  const expected = { SigilAttune: ["armageddon", "annihilation"], SigilDrops: ["reborn", "apocalypse", "armageddon"], Skull: ["annihilation"], Points: ["annihilation"], SigilActivated: ["armageddon", "annihilation"], SigilEffects: ["armageddon", "annihilation"] };
  for (const [unit, on] of Object.entries(expected)) {
    const got = Object.keys(Common.ITERATIONS.iterations).filter((id) => Common.includes(unit, { getPluginConfig: config(id) }));
    assert.deepEqual(got.sort(), [...on].sort(), unit);
  }
  assert.equal(hooks("annihilation").includes("onItemAction"), true);
  assert.equal(hooks("reborn").includes("onItemAction"), false, "reborn drops sigils but has no attune");
});
