// Run: node --test tests/boss-timed-event.test.cjs
// Leagues' timed boss kills hear `boss:timed` { player, boss, ticks } from the Zulrah and Vorkath fights, the same
// fight length their speed Combat Achievements use.
const assert = require("node:assert/strict");
const { test } = require("node:test");

const events = [];
let cycle = 1000;
const core = { World: { getProcessCycle: () => cycle }, Skill: { PRAYER: 5 } };
const api = {
  core,
  emitCustomEvent: (name, payload) => events.push([name, payload]),
  onPlayerDealtDamage() {},
  persistAttribute() {},
};
const attributes = new Map();
const messages = [];
const player = {
  getSkillManager: () => ({ getCurrentLevel: () => 70 }),
  getAttribute: (key) => attributes.get(key),
  setAttribute: (key, value) => attributes.set(key, value),
  sendMessage: (text) => messages.push(text),
};
const timed = () => events.filter(([name]) => name === "boss:timed").map(([, event]) => [event.boss, event.ticks]);

test("Vorkath's kill carries live's fight ticks, from her awake form to her death animation", () => {
  const Vorkath = require("../plugins/bosses/vorkath/CombatAchievements.Vorkath");
  Vorkath.attach(api);
  Vorkath.woke(player);
  cycle += 56 + 7 + 6; // live's 56-tick fight (rec 1851), after the 7-tick wake and the 6-tick death
  Vorkath.killed(player);
  assert.deepEqual(timed(), [["Vorkath", 56]]);
  // The same ticks make her "Fight duration" line (live: 0.6 s a tick, to the nearest second).
  assert.deepEqual(messages, ["Fight duration: <col=ff0000>0:34</col> (new personal best)"]);
  Vorkath.woke(player);
  cycle += 60 + 7 + 6;
  Vorkath.killed(player);
  assert.equal(messages[1], "Fight duration: <col=ff0000>0:36</col>. Personal best: 0:34");
});

test("Zulrah's kill carries the fight's ticks, on or off a Slayer task", () => {
  events.length = 0;
  const Shared = require("../plugins/bosses/zulrah/Shared.Zulrah");
  Shared.bind(api);
  const Zulrah = require("../plugins/bosses/zulrah/CombatAchievements.Zulrah");
  // The kill also asks for the blow that ended it (Snake Rebound); none is recorded here.
  const zulrah = { getCombat: () => ({ getHitQueue: () => ({ getLastAppliedHit: () => null }) }) };
  Zulrah.killed(player, { avoidableDamage: true, zulrah }, 3, 88);
  assert.deepEqual(timed(), [["Zulrah", 88]]);
});
