"use strict";

// The PvP fighter's eating rules (bot-scripts/pvp-fighter/Eat.BotScripts.js), without a game: the decision is
// a pure function of what the fighter sees (its hitpoints, the biggest hit it has taken, its profile).
// docs/agents/pvp-behaviour.md, point 4 (tick-eating).

const assert = require("node:assert/strict");
const { test } = require("node:test");
const Eat = require("../plugins/bots/bot-scripts/pvp-fighter/Eat.BotScripts");
const { profileOf } = require("../plugins/bots/bot-scripts/pvp-fighter/Profiles.BotScripts");

const veteran = profileOf("veteran");
const novice = profileOf("novice");

test("it eats below its profile's line and not above it", () => {
  const line = Eat.eatThreshold(99, veteran.eatAtHpRatio, false);
  assert.equal(Eat.decide({ hp: line, maxHp: 99, profile: veteran, attacked: false, biggestHit: 0 }).eat, true);
  assert.equal(Eat.decide({ hp: line + 1, maxHp: 99, profile: veteran, attacked: false, biggestHit: 0 }).eat, false);
});

test("a veteran tick-eats when a hit as big as the biggest it took would kill it", () => {
  const hp = Eat.eatThreshold(99, veteran.eatAtHpRatio, false) + 5;
  const decision = Eat.decide({ hp, maxHp: 99, profile: veteran, attacked: true, biggestHit: hp, roll: 0 });
  assert.equal(decision.tickEat, true);
  assert.equal(decision.eat, true);
  assert.equal(decision.critical, true);
  // Not when the roll misses its tick-eat chance, nor when nobody is hitting it.
  assert.equal(Eat.decide({ hp, maxHp: 99, profile: veteran, attacked: true, biggestHit: hp, roll: 0.9999 }).eat, false);
  assert.equal(Eat.decide({ hp, maxHp: 99, profile: veteran, attacked: false, biggestHit: hp, roll: 0 }).eat, false);
});

test("a novice never tick-eats", () => {
  const hp = Eat.eatThreshold(99, novice.eatAtHpRatio, false) + 5;
  assert.equal(Eat.decide({ hp, maxHp: 99, profile: novice, attacked: true, biggestHit: hp, roll: 0 }).tickEat, false);
});

test("free-to-play eats at its fixed line", () => {
  assert.equal(Eat.eatThreshold(99, veteran.eatAtHpRatio, true), Eat.F2P_EAT_AT);
  assert.equal(Eat.decide({ hp: Eat.F2P_EAT_AT, maxHp: 99, profile: veteran, f2p: true, attacked: true, biggestHit: 50, roll: 0 }).tickEat, false);
});

test("it remembers the biggest hit of the fight it is in, and forgets it out of combat", () => {
  const state = {};
  Eat.noteHit(state, 99, true);
  Eat.noteHit(state, 80, true);
  assert.equal(Eat.noteHit(state, 75, true), 19);
  assert.equal(Eat.noteHit(state, 75, false), 0);
});

test("between two bites it keeps its karambwan until it is in danger", () => {
  const SHARK = 385, KARAMBWAN = 3144;
  const Gear = require("../plugins/bots/bot-scripts/pvp-fighter/Gear.BotScripts");
  const line = Eat.eatThreshold(99, veteran.eatAtHpRatio, false);
  const eats = ({ hp, pack, foodCooldown }) => {
    const eaten = [];
    const use = Gear.use;
    Gear.use = (_sdk, slot) => { eaten.push(pack[slot].id); return true; };
    const sdk = {
      client: {
        read: { self: () => ({}), level: () => hp, maxLevel: () => 99, attacker: () => ({}), target: () => ({}), inventory: () => pack },
        queries: { onCooldown: (_me, name) => name === "food" && foodCooldown },
      },
      data: { server: {
        isFood: () => true, isComboFood: (id) => id === KARAMBWAN, eatDelay: () => 3,
        foodBite: (id) => ({ food: { heal: id === KARAMBWAN ? 18 : 20 }, bite: 0 }),
      } },
    };
    try { Eat.eat(sdk, {}, { ...veteran, comboEatChance: 0 }, { nowMs: 0 }); } finally { Gear.use = use; }
    return eaten;
  };
  const both = [{ id: KARAMBWAN }, { id: SHARK }];
  assert.deepEqual(eats({ hp: line, pack: both, foodCooldown: false }), [SHARK]);
  assert.deepEqual(eats({ hp: line, pack: both, foodCooldown: true }), [], "waits for its next shark");
  assert.deepEqual(eats({ hp: 10, pack: both, foodCooldown: true }), [KARAMBWAN], "low: eats it at once");
  assert.deepEqual(eats({ hp: line, pack: [{ id: KARAMBWAN }], foodCooldown: false }), [KARAMBWAN], "nothing else left");
});
