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

// Whoever joins later steps after the others, as a task submitted later does.
test("the clock goes one tick a tick, and every owner reads it right once it has stepped", () => {
  const all = ["fishing", "mining", "woodcutting", "hunter", "shoal rods"];
  const turned = (by) => [...all.slice(by % all.length), ...all.slice(0, by % all.length)];
  const worlds = {
    "every skill": () => all,
    "another order each tick": (at) => turned(at),
    "Sailing off": () => all.slice(0, -1),
    "Fishing off": () => all.slice(1),
    "shoal rods alone": () => all.slice(-1),
    "shoal rods from the fourth tick on": (at) => (at < 4 ? all.slice(0, -1) : all),
    "shoal rods until the fourth tick": (at) => (at < 4 ? all : all.slice(0, -1)),
  };
  for (const [name, owners] of Object.entries(worlds)) {
    const p = {};
    tick(...owners(0));
    T.roll(p, 1010, 1000);
    for (let at = 1; at <= 10; at++) {
      for (const owner of owners(at)) {
        tick(owner);
        assert.equal(T.readyAt(p, 1000 + at), 1010, `${name}, tick ${at}, ${owner}`);
      }
    }
  }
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
