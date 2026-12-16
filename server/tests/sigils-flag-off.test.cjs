// Run after `yarn build`: node --test tests/sigils-flag-off.test.cjs
//
// Deadman sigils are Deadman-only: with DeadmanMode:enabled off (the default) the Sigils plugin registers nothing,
// so an ordinary world's sigil items keep their cache behaviour.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const Sigils = require("../plugins/items/Sigils.plugin");

function calls(enabled) {
  const seen = [];
  const api = new Proxy({ getPluginConfig: (key, fallback) => (key === "DeadmanMode:enabled" ? enabled : key === "DeadmanMode:iteration" ? "armageddon" : fallback), core: { CacheDefinitions: { getItem: () => ({ name: "Sigil" }) } } }, {
    get: (target, name) => (name in target ? target[name] : (...args) => { seen.push(String(name)); }),
  });
  Sigils.register(api);
  return seen;
}

test("flag off: the Sigils plugin registers no item action, death or destroy hook", () => {
  assert.deepEqual(calls(false), []);
});

test("control: flag on registers the item actions and the death hooks", () => {
  const seen = calls(true);
  for (const name of ["onItemAction", "onShouldKeepItemOnDeath", "onItemDropPolicy", "onCustomEvent", "onCombatHitDamage"]) assert.ok(seen.includes(name), name);
});
