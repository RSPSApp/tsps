const assert = require("node:assert/strict");
const { test } = require("node:test");
const T = require("../plugins/skills/SkillingTimer");

const tick = (...owners) => owners.forEach((owner) => T.step(owner));

test("the timer is shared across skills that count ticks on their own", () => {
  const p = {};
  tick("mining", "fishing"); // tick 1: mining counts 11, fishing 101
  T.roll(p, 15, 11); // mining rolled, next roll in 4
  assert.equal(T.readyAt(p, 101), 105, "fishing reads the same timer in its own ticks");
  tick("mining", "fishing");
  assert.equal(T.readyAt(p, 102), 105);
});

test("a delay sets the timer to 3, is not extended while positive, and a roll's own tick counts as run out", () => {
  const p = {};
  tick("a");
  T.roll(p, 5, 1);
  T.delay({ player: p, ticks: 3 });
  assert.equal(T.readyAt(p, 1), 4, "set on the roll's own tick");
  tick("a");
  T.delay({ player: p, ticks: 3 });
  assert.equal(T.readyAt(p, 2), 4, "already running: not extended");
  T.clear(p);
  assert.equal(T.readyAt(p, 2), undefined);
});

test("skill speed is independent, follows content and tool bonuses, and never skips a tick", () => {
  const { actionInterval } = require("../plugins/skills/SkillActions");
  const config = { "Mining:tickRateMultiplier": 2, "Woodcutting:tickRateMultiplier": 0.5 };
  const api = {
    getPluginConfig: (key, fallback) => config[key] ?? fallback,
    emitCustomEvent: (_, request) => { request.ticks = 5; },
  };
  const interval = name => actionInterval(api, {}, { getName: () => name }, "test", 8, 1);
  assert.equal(interval("Mining"), 2);
  assert.equal(interval("Woodcutting"), 8);
  assert.equal(interval("Crafting"), 4);
  config["Mining:tickRateMultiplier"] = 100;
  assert.equal(interval("Mining"), 1);
  for (const invalid of [0, -2, Infinity, "invalid"]) {
    config["Mining:tickRateMultiplier"] = invalid;
    assert.equal(interval("Mining"), 4);
  }
});
