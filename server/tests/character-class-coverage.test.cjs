const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");
require("ts-node").register({ transpileOnly: true, project: path.join(__dirname, "../tsconfig.json") });
const { Skill } = require("../src/main/typescript/elvarg/game/model/Skill");
const { CLASSES, CLASS_ATTRIBUTE, getClass } = require("../plugins/accounts/classes/Catalog.CharacterClasses");
const attachSkilling = require("../plugins/accounts/classes/Skilling.CharacterClasses");

test("the class roster covers every core skill at least twice with unique pairs", () => {
  const skills = Skill.values().map((skill) => skill.getName().toUpperCase());
  const coverage = new Map();
  const pairs = new Set();
  for (const { name, effects } of CLASSES) {
    const pair = [...Object.keys(effects.combatXp ?? {}), ...Object.keys(effects.skillXp ?? {})].sort();
    if (pair.length === 0) continue;
    const key = pair.join("+");
    assert.ok(!pairs.has(key), `${name} repeats ${key}`);
    pairs.add(key);
    for (const skill of pair) coverage.set(skill, (coverage.get(skill) ?? 0) + 1);
  }
  assert.deepEqual([...coverage.keys()].sort(), skills.sort());
  for (const [skill, count] of coverage) assert.ok(count >= 2, `${skill} is covered by only ${count} class(es)`);
});

test("Adventurer has no class effects", () => {
  const adventurer = getClass({ getAttribute: () => "adventurer" });
  assert.equal(adventurer.name, "Adventurer");
  assert.equal(adventurer.category, null);
  assert.deepEqual(adventurer.effects, {});
  assert.deepEqual(adventurer.perks, []);
});

test("each specialized class has two different skill XP modifiers and two gameplay interactions", () => {
  for (const { id, name, effects, experience, gameplay } of CLASSES) {
    if (id === "adventurer") continue;
    const { combatXp, skillXp, ...mechanics } = effects;
    const xp = [...Object.entries(combatXp ?? {}), ...Object.entries(skillXp ?? {})];
    assert.equal(xp.length, 2, name);
    assert.equal(new Set(xp.map(([skill]) => skill)).size, 2, name);
    assert.ok(xp.every(([, multiplier]) => multiplier > 1), name);
    assert.ok(!effects.bonusItemSkill || xp.some(([skill]) => skill === effects.bonusItemSkill), name);
    assert.equal(experience.length, 2, name);
    assert.equal(gameplay.length, 2, name);
    assert.equal(new Set(gameplay).size, 2, name);
    assert.ok(Object.values(mechanics).filter((value) => typeof value === "number" && value > 0).length >= 2, name);
  }
});

test("saved Beastkeeper choices resolve to Trapper and extend ordinary Hunter traps", () => {
  const player = { getAttribute: (key) => key === CLASS_ATTRIBUTE ? "beastkeeper" : undefined };
  const hooks = new Map();
  attachSkilling({ core: {}, onCustomEvent: (name, handler) => hooks.set(name, handler) });

  assert.equal(getClass(player).name, "Trapper");
  for (const [kind, expected] of [["box", 120], ["red", 120], ["magic", 100]]) {
    const trap = { player, kind, ticks: 100 };
    hooks.get("hunter:trap-duration")(trap);
    assert.equal(trap.ticks, expected, kind);
  }
});

test("Navigator retries failed salvage in proportion to the normal odds", (t) => {
  const hooks = new Map();
  attachSkilling({ core: {}, onCustomEvent: (name, handler) => hooks.set(name, handler) });
  const player = { getAttribute: (key) => key === CLASS_ATTRIBUTE ? "navigator" : undefined };
  let roll;
  t.mock.method(Math, "random", () => roll);
  for (const successChance of [0.02, 0.1875, 0.8]) {
    const attempt = { player, successChance, recovered: false };
    roll = successChance * 0.1;
    hooks.get("sailing:salvage-miss")(attempt);
    assert.equal(attempt.recovered, false);
    roll *= 0.99;
    hooks.get("sailing:salvage-miss")(attempt);
    assert.equal(attempt.recovered, true);
  }
});
