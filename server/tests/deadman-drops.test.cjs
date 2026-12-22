// Run after `yarn build`: node --test tests/deadman-drops.test.cjs
// Warriors' Guild defender rates on a Deadman world.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const attach = require("../plugins/modes/deadman/Drops.DeadmanMode");

function handler(enabled) {
  let listener = null;
  attach({ getPluginConfig: () => enabled, onCustomEvent: (name, fn) => { if (name === "drops:chance") listener = fn; } });
  return listener;
}
const rulesFor = (listener, profile, source = "Cyclops") => {
  const rules = [];
  listener({ player: { getProfile: () => profile }, source, rules });
  return rules;
};

test("a Deadman character's cyclopes drop defenders twice as often; nothing else changes", () => {
  const listener = handler(true);
  const [rule] = rulesFor(listener, "deadman");
  assert.equal(rule.multiplier, 2);
  assert.ok(rule.pattern.test("Rune defender") && rule.pattern.test("Dragon defender"));
  assert.deepEqual(rulesFor(listener, "main"), []);
  assert.deepEqual(rulesFor(listener, "deadman", "Moons of Peril"), []);
  assert.equal(handler(false), null, "an ordinary world attaches nothing");
});
