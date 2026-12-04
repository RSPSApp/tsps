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
};
const player = { getSkillManager: () => ({ getCurrentLevel: () => 70 }) };
const timed = () => events.filter(([name]) => name === "boss:timed").map(([, event]) => [event.boss, event.ticks]);

test("Vorkath's kill carries live's fight ticks, from her awake form to her death animation", () => {
  const Vorkath = require("../plugins/bosses/vorkath/CombatAchievements.Vorkath");
  Vorkath.attach(api);
  Vorkath.woke(player);
  cycle += 56 + 7 + 6; // live's 56-tick fight (rec 1851), after the 7-tick wake and the 6-tick death
  Vorkath.killed(player);
  assert.deepEqual(timed(), [["Vorkath", 56]]);
});

test("Zulrah's kill carries the fight's ticks, on or off a Slayer task", () => {
  events.length = 0;
  const Shared = require("../plugins/bosses/zulrah/Shared.Zulrah");
  Shared.bind(api);
  const Zulrah = require("../plugins/bosses/zulrah/CombatAchievements.Zulrah");
  Zulrah.killed(player, { avoidableDamage: true }, 3, 88);
  assert.deepEqual(timed(), [["Zulrah", 88]]);
});
